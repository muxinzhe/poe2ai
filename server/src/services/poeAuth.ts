import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { PoeAuthStatus, PoeCharacterSummary } from '../../../shared/types.js';
import { HttpError } from '../httpError.js';
import { atomicWriteFile } from './storage.js';

export const POE_OAUTH_CLIENT_ID = 'pob';
export const POE_OAUTH_SCOPES = [
  'account:profile',
  'account:leagues',
  'account:characters',
  'account:trade',
] as const;
export const POE_OAUTH_CALLBACK_PORTS = [49082, 49083, 49084] as const;
export const POE_OAUTH_USER_AGENT = 'OAuth pob/poe2ai (contact: local)';
export const POE_AUTHORIZE_URL = 'https://www.pathofexile.com/oauth/authorize';
export const POE_TOKEN_URL = 'https://www.pathofexile.com/oauth/token';
export const POE_API_BASE_URL = 'https://api.pathofexile.com';

const TOKEN_REFRESH_SKEW_MS = 30_000;
const DEFAULT_CALLBACK_TIMEOUT_MS = 300_000;

interface StoredAuthData {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  accountName?: string;
}

interface PendingOAuthSession {
  server: http.Server;
  port: number;
  state: string;
  codeVerifier: string;
  authorizeUrl: string;
  redirectUri: string;
  timeoutTimer: NodeJS.Timeout;
}

interface TokenResponseBody {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

export interface PoeAuthServiceOptions {
  dataDir: string;
  fetchFn?: typeof fetch;
  ports?: readonly number[];
  callbackTimeoutMs?: number;
  authorizeUrl?: string;
  tokenUrl?: string;
  apiBaseUrl?: string;
  userAgent?: string;
  onLog?: (message: string) => void;
}

export function generateCodeVerifier(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateCodeChallenge(verifier: string): string {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

export function generateOAuthState(): string {
  return crypto.randomBytes(16).toString('hex');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderCallbackHtml(success: boolean, heading: string, message: string, detail?: string): string {
  const accent = success ? '#4CAF50' : '#E55353';
  const detailBlock = detail ? `<code>${escapeHtml(detail)}</code>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>poe2ai - ${escapeHtml(heading)}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #121212;
      color: #f3f4f6;
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100vh;
      margin: 0;
    }
    .card {
      background: #1e1e1e;
      padding: 28px 32px;
      border-radius: 10px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      width: 90%;
      max-width: 440px;
      text-align: center;
    }
    h1 { font-size: 22px; color: ${accent}; margin: 0 0 12px; }
    p { font-size: 16px; line-height: 1.5; margin: 0 0 12px; color: #d1d5db; }
    code {
      display: inline-block;
      background: #2b1d1d;
      color: #fca5a5;
      padding: 4px 8px;
      border-radius: 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(message)}</p>
    ${detailBlock}
  </div>
</body>
</html>`;
}

function buildRateLimitMessage(response: Response): string {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    return `Path of Exile API rate limit exceeded (HTTP 429). Please retry after ${retryAfter} seconds.`;
  }
  const accountState = response.headers.get('x-rate-limit-account-state');
  if (accountState) {
    return `Path of Exile API rate limit exceeded (HTTP 429). State: ${accountState}`;
  }
  return 'Path of Exile API rate limit exceeded (HTTP 429). Please wait before retrying.';
}

export class PoeAuthService {
  private readonly authPath: string;
  private readonly fetchFn: typeof fetch;
  private readonly ports: readonly number[];
  private readonly callbackTimeoutMs: number;
  private readonly authorizeUrl: string;
  private readonly tokenUrl: string;
  private readonly apiBaseUrl: string;
  private readonly userAgent: string;
  private readonly onLog: (message: string) => void;

  private auth: StoredAuthData | null = null;
  private loaded = false;
  private pending: PendingOAuthSession | null = null;
  private refreshPromise: Promise<StoredAuthData> | null = null;

  constructor(options: PoeAuthServiceOptions) {
    this.authPath = path.join(path.resolve(options.dataDir), 'auth.json');
    this.fetchFn = options.fetchFn ?? fetch;
    this.ports = options.ports ?? POE_OAUTH_CALLBACK_PORTS;
    this.callbackTimeoutMs = options.callbackTimeoutMs ?? DEFAULT_CALLBACK_TIMEOUT_MS;
    this.authorizeUrl = options.authorizeUrl ?? POE_AUTHORIZE_URL;
    this.tokenUrl = options.tokenUrl ?? POE_TOKEN_URL;
    this.apiBaseUrl = (options.apiBaseUrl ?? POE_API_BASE_URL).replace(/\/+$/, '');
    this.userAgent = options.userAgent ?? POE_OAUTH_USER_AGENT;
    this.onLog = options.onLog ?? ((msg: string) => console.error(`[poe-auth] ${msg}`));
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const raw = await fs.readFile(this.authPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredAuthData>;
      if (
        typeof parsed.accessToken === 'string' &&
        typeof parsed.refreshToken === 'string' &&
        typeof parsed.expiresAt === 'number'
      ) {
        this.auth = {
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          expiresAt: parsed.expiresAt,
          ...(typeof parsed.accountName === 'string' ? { accountName: parsed.accountName } : {}),
        };
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        this.onLog(`Failed to read auth.json: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private async persistAuth(data: StoredAuthData): Promise<void> {
    this.auth = data;
    this.loaded = true;
    await atomicWriteFile(this.authPath, JSON.stringify(data, null, 2) + '\n');
  }

  private async clearAuth(): Promise<void> {
    this.auth = null;
    this.loaded = true;
    try {
      await fs.unlink(this.authPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }

  private closePendingSession(): void {
    const session = this.pending;
    this.pending = null;
    if (!session) return;
    clearTimeout(session.timeoutTimer);
    session.server.close();
    session.server.closeAllConnections?.();
  }

  dispose(): void {
    this.closePendingSession();
  }

  async getStatus(): Promise<PoeAuthStatus> {
    await this.ensureLoaded();
    return {
      authenticated: Boolean(this.auth?.accessToken),
      ...(this.auth?.accountName ? { accountName: this.auth.accountName } : {}),
      ...(this.auth?.expiresAt ? { expiresAt: this.auth.expiresAt } : {}),
      hasRefreshToken: Boolean(this.auth?.refreshToken),
      oauthPending: this.pending !== null,
      ...(this.pending ? { authorizeUrl: this.pending.authorizeUrl } : {}),
    };
  }

  async logout(): Promise<void> {
    this.closePendingSession();
    await this.clearAuth();
  }

  private async listenOnAvailablePort(
    handler: http.RequestListener,
  ): Promise<{ server: http.Server; port: number }> {
    let lastError: Error | null = null;

    for (const port of this.ports) {
      const server = http.createServer(handler);
      try {
        const actualPort = await new Promise<number>((resolve, reject) => {
          server.once('error', (err) => reject(err));
          server.listen(port, '127.0.0.1', () => {
            const addr = server.address();
            if (addr && typeof addr === 'object') {
              resolve(addr.port);
            } else {
              resolve(port);
            }
          });
        });
        return { server, port: actualPort };
      } catch (err) {
        server.close();
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw new HttpError(
      503,
      `Failed to bind OAuth callback listener on ports ${this.ports.join(', ')}: ${lastError?.message ?? 'unknown error'}`,
    );
  }

  async startLogin(): Promise<{ authorizeUrl: string; port: number }> {
    this.closePendingSession();

    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const state = generateOAuthState();

    const { server, port } = await this.listenOnAvailablePort((req, res) => {
      void this.handleCallbackRequest(req, res);
    });

    const redirectUri = `http://localhost:${port}`;
    const scopeParam = POE_OAUTH_SCOPES.join('%20');
    const authorizeUrl =
      `${this.authorizeUrl}?client_id=${encodeURIComponent(POE_OAUTH_CLIENT_ID)}` +
      `&response_type=code` +
      `&scope=${scopeParam}` +
      `&state=${encodeURIComponent(state)}` +
      `&code_challenge=${encodeURIComponent(codeChallenge)}` +
      `&code_challenge_method=S256` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}`;

    const timeoutTimer = setTimeout(() => {
      if (this.pending?.server === server) {
        this.onLog(`OAuth callback timed out after ${this.callbackTimeoutMs}ms`);
        this.closePendingSession();
      }
    }, this.callbackTimeoutMs);
    timeoutTimer.unref?.();

    this.pending = {
      server,
      port,
      state,
      codeVerifier,
      authorizeUrl,
      redirectUri,
      timeoutTimer,
    };

    return { authorizeUrl, port };
  }

  private sendHtml(res: http.ServerResponse, statusCode: number, html: string): void {
    res.writeHead(statusCode, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'close',
    });
    res.end(html);
  }

  private async handleCallbackRequest(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Content-Length': '0', Connection: 'close' });
      res.end();
      return;
    }

    const session = this.pending;
    if (!session) {
      this.sendHtml(
        res,
        400,
        renderCallbackHtml(false, 'No Pending Login', 'There is no active OAuth login session.'),
      );
      return;
    }

    const parsedUrl = new URL(req.url ?? '/', `http://localhost:${session.port}`);
    const code = parsedUrl.searchParams.get('code');
    const returnedState = parsedUrl.searchParams.get('state');
    const oauthError = parsedUrl.searchParams.get('error');
    const oauthErrorDesc = parsedUrl.searchParams.get('error_description');

    // Ignore unrelated local probes (e.g. favicon requests) and keep listening
    if (!code && !oauthError) {
      res.writeHead(404, { 'Content-Length': '0', Connection: 'close' });
      res.end();
      return;
    }

    if (oauthError) {
      const detail = oauthErrorDesc ? `${oauthError}: ${oauthErrorDesc}` : oauthError;
      this.sendHtml(
        res,
        400,
        renderCallbackHtml(false, 'Authentication Failed', 'Path of Exile denied or failed authorization.', detail),
      );
      this.closePendingSession();
      return;
    }

    if (!returnedState || returnedState !== session.state) {
      this.sendHtml(
        res,
        400,
        renderCallbackHtml(false, 'Authentication Failed', 'OAuth state mismatch. Please try logging in again.'),
      );
      this.closePendingSession();
      return;
    }

    try {
      const tokenData = await this.exchangeAuthorizationCode(
        code!,
        session.redirectUri,
        session.codeVerifier,
      );
      let accountName: string | undefined;
      try {
        accountName = await this.fetchAccountName(tokenData.accessToken);
      } catch (err) {
        this.onLog(`Profile fetch failed after login: ${err instanceof Error ? err.message : String(err)}`);
      }
      await this.persistAuth({
        ...tokenData,
        ...(accountName ? { accountName } : {}),
      });

      this.sendHtml(
        res,
        200,
        renderCallbackHtml(
          true,
          'Authentication Complete',
          'Authentication complete — you may close this tab.',
          accountName ? `Signed in as ${accountName}` : undefined,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.onLog(`OAuth token exchange failed: ${message}`);
      this.sendHtml(
        res,
        502,
        renderCallbackHtml(false, 'Authentication Failed', 'Could not complete token exchange with Path of Exile.', message),
      );
    } finally {
      this.closePendingSession();
    }
  }

  private async exchangeAuthorizationCode(
    code: string,
    redirectUri: string,
    codeVerifier: string,
  ): Promise<StoredAuthData> {
    const body = new URLSearchParams({
      client_id: POE_OAUTH_CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      scope: POE_OAUTH_SCOPES.join(' '),
      code_verifier: codeVerifier,
    });

    const response = await this.fetchFn(this.tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': this.userAgent,
      },
      body: body.toString(),
    });

    if (response.status === 429) {
      throw new HttpError(429, buildRateLimitMessage(response));
    }

    const data = (await response.json().catch(() => ({}))) as TokenResponseBody;
    if (!response.ok || !data.access_token || !data.refresh_token) {
      const detail = data.error_description || data.error || `HTTP ${response.status}`;
      throw new HttpError(502, `OAuth token exchange failed: ${detail}`);
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + expiresInSec * 1000,
    };
  }

  async refreshToken(): Promise<PoeAuthStatus> {
    await this.ensureLoaded();
    if (!this.auth?.refreshToken) {
      throw new HttpError(401, 'Not authenticated with Path of Exile (no refresh token).');
    }
    await this.refreshStoredToken();
    return this.getStatus();
  }

  private async refreshStoredToken(): Promise<StoredAuthData> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      const current = this.auth;
      if (!current?.refreshToken) {
        throw new HttpError(401, 'Not authenticated with Path of Exile.');
      }

      const body = new URLSearchParams({
        client_id: POE_OAUTH_CLIENT_ID,
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken,
      });

      const response = await this.fetchFn(this.tokenUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': this.userAgent,
        },
        body: body.toString(),
      });

      if (response.status === 429) {
        throw new HttpError(429, buildRateLimitMessage(response));
      }

      const data = (await response.json().catch(() => ({}))) as TokenResponseBody;
      if (!response.ok || !data.access_token) {
        if (response.status === 400 || response.status === 401) {
          await this.clearAuth();
          throw new HttpError(401, 'PoE OAuth session expired. Please log in again.');
        }
        const detail = data.error_description || data.error || `HTTP ${response.status}`;
        throw new HttpError(502, `Failed to refresh PoE OAuth token: ${detail}`);
      }

      const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 3600;
      const updated: StoredAuthData = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token || current.refreshToken,
        expiresAt: Date.now() + expiresInSec * 1000,
        ...(current.accountName ? { accountName: current.accountName } : {}),
      };
      await this.persistAuth(updated);
      return updated;
    })();

    try {
      return await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  private async ensureValidToken(): Promise<StoredAuthData> {
    await this.ensureLoaded();
    if (!this.auth?.accessToken) {
      throw new HttpError(401, 'Not authenticated with Path of Exile. Please log in first.');
    }
    if (Date.now() >= this.auth.expiresAt - TOKEN_REFRESH_SKEW_MS) {
      if (!this.auth.refreshToken) {
        await this.clearAuth();
        throw new HttpError(401, 'PoE OAuth token expired. Please log in again.');
      }
      return this.refreshStoredToken();
    }
    return this.auth;
  }

  private async apiGetJson<T>(endpoint: string, allowRetry = true): Promise<T> {
    const auth = await this.ensureValidToken();
    const response = await this.fetchFn(`${this.apiBaseUrl}${endpoint}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${auth.accessToken}`,
        'User-Agent': this.userAgent,
        Accept: 'application/json',
      },
    });

    if (response.status === 429) {
      throw new HttpError(429, buildRateLimitMessage(response));
    }

    if (response.status === 401 && allowRetry && auth.refreshToken) {
      await this.refreshStoredToken();
      return this.apiGetJson<T>(endpoint, false);
    }

    if (response.status === 401) {
      throw new HttpError(401, 'PoE API rejected authorization token. Please log in again.');
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new HttpError(
        response.status >= 400 && response.status < 500 ? response.status : 502,
        `Path of Exile API request failed (HTTP ${response.status})${text ? `: ${text.slice(0, 200)}` : ''}`,
      );
    }

    return (await response.json()) as T;
  }

  private async fetchAccountName(accessToken: string): Promise<string | undefined> {
    const response = await this.fetchFn(`${this.apiBaseUrl}/profile`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': this.userAgent,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      return undefined;
    }

    const body = (await response.json()) as { name?: string };
    return typeof body.name === 'string' && body.name.length > 0 ? body.name : undefined;
  }

  async listCharacters(realm: string = 'poe2'): Promise<PoeCharacterSummary[]> {
    const realmPath = realm === 'pc' ? '' : `/${encodeURIComponent(realm)}`;
    const body = await this.apiGetJson<{ characters?: Array<Record<string, unknown>> }>(
      `/character${realmPath}`,
    );
    const list = Array.isArray(body.characters) ? body.characters : [];
    return list.map((item) => ({
      id: String(item.id ?? item.name ?? ''),
      name: String(item.name ?? ''),
      class: String(item.class ?? 'Unknown'),
      league: String(item.league ?? ''),
      level: typeof item.level === 'number' ? item.level : 1,
      ...(typeof item.experience === 'number' ? { experience: item.experience } : {}),
      realm: String(item.realm ?? realm),
    }));
  }

  async fetchCharacter(name: string, realm: string = 'poe2'): Promise<Record<string, unknown>> {
    if (!name.trim()) {
      throw new HttpError(400, 'Character name is required');
    }
    const realmPath = realm === 'pc' ? '' : `/${encodeURIComponent(realm)}`;
    return this.apiGetJson<Record<string, unknown>>(
      `/character${realmPath}/${encodeURIComponent(name.trim())}`,
    );
  }
}
