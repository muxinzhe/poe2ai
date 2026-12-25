import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  generateCodeChallenge,
  generateCodeVerifier,
  POE_OAUTH_CLIENT_ID,
  POE_OAUTH_SCOPES,
  POE_OAUTH_USER_AGENT,
  PoeAuthService,
} from '../src/services/poeAuth.js';

describe('PoeAuthService', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'poe2ai-auth-'));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it('computes RFC 7636 PKCE S256 code challenge correctly', () => {
    const verifier = generateCodeVerifier();
    assert.ok(verifier.length >= 43);
    const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
    assert.equal(generateCodeChallenge(verifier), expected);
  });

  it('completes OAuth callback flow, falls back across busy ports, persists auth.json, and closes listener', async () => {
    // Occupy the first port to verify fallback to the second port
    const blocker = http.createServer();
    await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', () => resolve()));
    const busyPort = (blocker.address() as { port: number }).port;
    const altPort1 = busyPort + 1;
    const altPort2 = busyPort + 2;

    const recordedCalls: Array<{ url: string; method: string; headers: Headers; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === 'string' ? init.body : '';
      recordedCalls.push({ url, method: init?.method ?? 'GET', headers, body });

      if (url.includes('/oauth/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'access-1',
            refresh_token: 'refresh-1',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/profile')) {
        return new Response(JSON.stringify({ name: 'ExileTester' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const service = new PoeAuthService({
      dataDir: tmpDir,
      fetchFn: mockFetch,
      ports: [busyPort, altPort1, altPort2],
      callbackTimeoutMs: 5_000,
    });

    try {
      const { authorizeUrl, port } = await service.startLogin();
      assert.equal(port, altPort1);

      const parsedAuthUrl = new URL(authorizeUrl);
      assert.equal(parsedAuthUrl.searchParams.get('client_id'), POE_OAUTH_CLIENT_ID);
      assert.equal(parsedAuthUrl.searchParams.get('response_type'), 'code');
      assert.equal(parsedAuthUrl.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(parsedAuthUrl.searchParams.get('scope'), POE_OAUTH_SCOPES.join(' '));
      assert.equal(parsedAuthUrl.searchParams.get('redirect_uri'), `http://localhost:${port}`);
      const state = parsedAuthUrl.searchParams.get('state')!;
      assert.ok(state.length >= 16);

      // Unrelated probe should get 404 without terminating the listener
      const probeRes = await fetch(`http://127.0.0.1:${port}/favicon.ico`);
      assert.equal(probeRes.status, 404);

      const callbackRes = await fetch(
        `http://127.0.0.1:${port}/?code=authcode-123&state=${encodeURIComponent(state)}`,
      );
      assert.equal(callbackRes.status, 200);
      const html = await callbackRes.text();
      assert.match(html, /Authentication complete/i);

      // Wait briefly for listener teardown & file persistence
      await new Promise((resolve) => setTimeout(resolve, 50));

      const status = await service.getStatus();
      assert.equal(status.authenticated, true);
      assert.equal(status.accountName, 'ExileTester');
      assert.equal(status.hasRefreshToken, true);
      assert.equal(status.oauthPending, false);

      // Verify token exchange payload and User-Agent header
      const tokenCall = recordedCalls.find((c) => c.url.includes('/oauth/token'));
      assert.ok(tokenCall);
      assert.equal(tokenCall.headers.get('user-agent'), POE_OAUTH_USER_AGENT);
      const form = new URLSearchParams(tokenCall.body);
      assert.equal(form.get('client_id'), 'pob');
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(form.get('code'), 'authcode-123');
      assert.equal(form.get('redirect_uri'), `http://localhost:${port}`);
      assert.ok(form.get('code_verifier'));

      // Verify auth.json persisted on disk
      const persisted = JSON.parse(await fs.readFile(path.join(tmpDir, 'auth.json'), 'utf8'));
      assert.equal(persisted.accessToken, 'access-1');
      assert.equal(persisted.refreshToken, 'refresh-1');
      assert.equal(persisted.accountName, 'ExileTester');

      // Verify callback listener port is closed (refuses connection)
      await assert.rejects(() => fetch(`http://127.0.0.1:${port}/`));
    } finally {
      service.dispose();
      blocker.close();
    }
  });

  it('rejects state mismatch callbacks safely', async () => {
    const service = new PoeAuthService({
      dataDir: tmpDir,
      ports: [0],
      callbackTimeoutMs: 5_000,
    });

    try {
      const { port } = await service.startLogin();
      const res = await fetch(`http://127.0.0.1:${port}/?code=abc&state=wrong-state`);
      assert.equal(res.status, 400);
      assert.match(await res.text(), /state mismatch/i);
      const status = await service.getStatus();
      assert.equal(status.authenticated, false);
      assert.equal(status.oauthPending, false);
    } finally {
      service.dispose();
    }
  });

  it('auto-refreshes expired token, fetches characters, handles 429, and logs out', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'auth.json'),
      JSON.stringify({
        accessToken: 'expired-token',
        refreshToken: 'valid-refresh',
        expiresAt: Date.now() - 10_000,
        accountName: 'Tester',
      }),
    );

    let callCount = 0;
    let return429 = false;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      callCount++;

      if (url.includes('/oauth/token')) {
        return new Response(
          JSON.stringify({
            access_token: 'fresh-token',
            refresh_token: 'fresh-refresh',
            expires_in: 3600,
          }),
          { status: 200 },
        );
      }

      if (return429) {
        return new Response('rate limited', {
          status: 429,
          headers: { 'Retry-After': '12' },
        });
      }

      assert.equal(headers.get('authorization'), 'Bearer fresh-token');
      assert.equal(headers.get('user-agent'), POE_OAUTH_USER_AGENT);

      if (url.endsWith('/character/poe2')) {
        return new Response(
          JSON.stringify({
            characters: [{ id: 'c1', name: 'MyMonk', class: 'Monk', league: 'Standard', level: 85 }],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/character/poe2/My%20Monk')) {
        return new Response(JSON.stringify({ character: { name: 'My Monk', level: 85 } }), {
          status: 200,
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const service = new PoeAuthService({ dataDir: tmpDir, fetchFn: mockFetch });
    const chars = await service.listCharacters('poe2');
    assert.equal(chars.length, 1);
    assert.equal(chars[0].name, 'MyMonk');
    assert.equal(callCount, 2); // refresh + character list

    const charDetail = await service.fetchCharacter('My Monk', 'poe2');
    assert.deepEqual(charDetail, { character: { name: 'My Monk', level: 85 } });

    return429 = true;
    await assert.rejects(() => service.listCharacters('poe2'), /429.*12 seconds/i);

    await service.logout();
    assert.equal((await service.getStatus()).authenticated, false);
  });
});
