import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import type {
  BuildState,
  CalculationSelection,
  CompareItemResult,
  GemReference,
  BuildStatsSummary,
  GemCatalogEntry,
  ItemInfo,
  PassiveTreeData,
  StatDelta,
  SupportGemOption,
  UpsertGemRequest,
} from '../../../shared/types.js';
import { resolveRepoRoot } from '../paths.js';

export interface BuildMutationResult {
  state: BuildState;
  xml: string;
}

export interface ImportBuildFileResult {
  state: BuildState;
  xml: string;
  warnings: string[];
}

export interface ExportBuildFileResult {
  json: string;
  filename: string;
  defaultDir: string;
}

export interface ImportItemWorkerResult {
  item: ItemInfo;
  equippedSlot: string;
  state: BuildState;
  before: BuildStatsSummary;
  after: BuildStatsSummary;
  delta: StatDelta;
  xml: string;
}

export interface IPobClient {
  isReady(): boolean;
  getTreeVersion(): string | null;
  start(): Promise<void>;
  close(): void;
  ping(): Promise<{ pong: true; treeVersion: string }>;
  newBuild(params?: {
    name?: string;
    classId?: number;
    ascendClassId?: number;
    level?: number;
  }): Promise<BuildMutationResult>;
  loadXml(params: { xml: string; name?: string }): Promise<BuildMutationResult>;
  importCharacterJson(params: { json: string; name?: string }): Promise<BuildMutationResult>;
  importBuildFile(params: { json: string; name?: string }): Promise<ImportBuildFileResult>;
  exportXml(): Promise<{ xml: string }>;
  exportBuildFile(params?: {
    name?: string;
    author?: string;
    description?: string;
  }): Promise<ExportBuildFileResult>;
  getState(params?: { includeXml?: boolean }): Promise<BuildState>;
  setLevel(params: { level: number }): Promise<BuildMutationResult>;
  setNotes?(params: { notes: string }): Promise<BuildMutationResult>;
  setMainSkill(params: { index: number }): Promise<BuildMutationResult>;
  togglePassive(params: { nodeId: number; allocMode?: number }): Promise<BuildMutationResult>;
  importItem(params: {
    rawText: string;
    slotName?: string;
    equip?: boolean;
  }): Promise<ImportItemWorkerResult>;
  compareItem?(params: { itemId: number; slotName?: string }): Promise<CompareItemResult>;
  equipItem(params: { itemId: number; slotName?: string }): Promise<BuildMutationResult>;
  removeItem(params: { itemId: number }): Promise<BuildMutationResult>;
  toggleSkillGroup(params: { index: number; enabled: boolean }): Promise<BuildMutationResult>;
  toggleGem(params: {
    groupIndex: number;
    gemIndex: number;
    enabled: boolean;
  }): Promise<BuildMutationResult>;
  configureCalculation(params: CalculationSelection): Promise<BuildMutationResult>;
  removeGem(params: GemReference): Promise<BuildMutationResult>;
  upsertGem?(params: UpsertGemRequest): Promise<BuildMutationResult>;
  getSupportOptions?(params: { groupIndex: number; gemIndex?: number }): Promise<SupportGemOption[]>;
  addSocketGroup(params: { pasteText: string }): Promise<BuildMutationResult>;
  getTreeData(): Promise<PassiveTreeData>;
  getGemCatalog(params?: { query?: string; limit?: number; supportOnly?: boolean }): Promise<GemCatalogEntry[]>;
}

export interface PobClientOptions {
  repoRoot?: string;
  command?: string;
  args?: string[];
  defaultTimeoutMs?: number;
  readyTimeoutMs?: number;
  spawnFn?: typeof spawn;
  onLog?: (line: string) => void;
}

interface PendingRequest {
  id: number;
  cmd: string;
  params: Record<string, unknown>;
  timeoutMs: number;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

interface WorkerMessage {
  event?: string;
  treeVersion?: string;
  id?: number;
  ok?: boolean;
  result?: unknown;
  error?: string;
}

export class PobClient implements IPobClient {
  private readonly repoRoot: string;
  private readonly command: string;
  private readonly args: string[];
  private readonly defaultTimeoutMs: number;
  private readonly readyTimeoutMs: number;
  private readonly spawnFn: typeof spawn;
  private readonly onLog: (line: string) => void;

  private proc: ChildProcessWithoutNullStreams | null = null;
  private ready = false;
  private closed = false;
  private treeVersion: string | null = null;
  private startPromise: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: Error) => void) | null = null;
  private readyTimer: NodeJS.Timeout | null = null;

  private stdoutBuffer = '';
  private stderrBuffer = '';
  private nextId = 1;
  private readonly queue: PendingRequest[] = [];
  private activeRequest: PendingRequest | null = null;
  private activeTimer: NodeJS.Timeout | null = null;

  constructor(options: PobClientOptions = {}) {
    this.repoRoot = options.repoRoot ?? resolveRepoRoot();
    this.command = options.command ?? path.join(this.repoRoot, 'scripts', 'run_headless.sh');
    this.args = options.args ?? ['engine/worker.lua'];
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30_000;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 60_000;
    this.spawnFn = options.spawnFn ?? spawn;
    this.onLog = options.onLog ?? ((line: string) => console.error(`[pob-engine] ${line}`));
  }

  isReady(): boolean {
    return this.ready && this.proc !== null;
  }

  getTreeVersion(): string | null {
    return this.treeVersion;
  }

  async start(): Promise<void> {
    if (this.closed) {
      throw new Error('PobClient has been closed');
    }
    if (this.isReady()) {
      return;
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = this.spawnWorker();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  close(): void {
    this.closed = true;
    this.clearTimers();
    const err = new Error('PobClient closed');
    if (this.readyReject) {
      const reject = this.readyReject;
      this.readyResolve = null;
      this.readyReject = null;
      reject(err);
    }
    this.failAllRequests(err);
    this.terminateProcess();
  }

  private clearTimers(): void {
    if (this.readyTimer) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
  }

  private terminateProcess(): void {
    const proc = this.proc;
    this.proc = null;
    this.ready = false;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (proc) {
      proc.removeAllListeners();
      proc.stdout.removeAllListeners();
      proc.stderr.removeAllListeners();
      if (!proc.killed) {
        proc.kill('SIGKILL');
      }
    }
  }

  private spawnWorker(): Promise<void> {
    this.terminateProcess();

    return new Promise<void>((resolve, reject) => {
      let proc: ChildProcessWithoutNullStreams;
      try {
        proc = this.spawnFn(this.command, this.args, {
          cwd: this.repoRoot,
          stdio: ['pipe', 'pipe', 'pipe'],
        }) as ChildProcessWithoutNullStreams;
      } catch (err) {
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      this.proc = proc;
      this.ready = false;
      this.readyResolve = resolve;
      this.readyReject = reject;

      this.readyTimer = setTimeout(() => {
        if (!this.ready && this.proc === proc) {
          const timeoutErr = new Error(
            `PoB engine worker did not become ready within ${this.readyTimeoutMs}ms`,
          );
          const rej = this.readyReject;
          this.readyResolve = null;
          this.readyReject = null;
          this.terminateProcess();
          rej?.(timeoutErr);
        }
      }, this.readyTimeoutMs);

      proc.stdout.setEncoding('utf8');
      proc.stdout.on('data', (chunk: string) => {
        if (this.proc !== proc) return;
        this.handleStdoutChunk(chunk);
      });

      proc.stderr.setEncoding('utf8');
      proc.stderr.on('data', (chunk: string) => {
        if (this.proc !== proc) return;
        this.handleStderrChunk(chunk);
      });

      proc.on('error', (err: Error) => {
        if (this.proc !== proc) return;
        this.handleProcessFailure(new Error(`PoB engine process error: ${err.message}`));
      });

      proc.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
        if (this.proc !== proc) return;
        this.handleProcessFailure(
          new Error(`PoB engine exited unexpectedly (code=${code}, signal=${signal})`),
        );
      });
    });
  }

  private handleStderrChunk(chunk: string): void {
    this.stderrBuffer += chunk;
    let nlIndex: number;
    while ((nlIndex = this.stderrBuffer.indexOf('\n')) !== -1) {
      const line = this.stderrBuffer.slice(0, nlIndex).replace(/\r$/, '');
      this.stderrBuffer = this.stderrBuffer.slice(nlIndex + 1);
      if (line.length > 0) {
        this.onLog(line);
      }
    }
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuffer += chunk;
    let nlIndex: number;
    while ((nlIndex = this.stdoutBuffer.indexOf('\n')) !== -1) {
      const rawLine = this.stdoutBuffer.slice(0, nlIndex).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(nlIndex + 1);
      if (!rawLine) continue;

      let message: WorkerMessage;
      try {
        message = JSON.parse(rawLine) as WorkerMessage;
      } catch {
        this.onLog(`non-json stdout: ${rawLine}`);
        continue;
      }

      this.handleWorkerMessage(message);
    }
  }

  private handleWorkerMessage(msg: WorkerMessage): void {
    if (msg.event === 'ready') {
      this.ready = true;
      this.treeVersion = msg.treeVersion ?? null;
      if (this.readyTimer) {
        clearTimeout(this.readyTimer);
        this.readyTimer = null;
      }
      const res = this.readyResolve;
      this.readyResolve = null;
      this.readyReject = null;
      res?.();
      return;
    }

    if (typeof msg.id === 'number' && this.activeRequest && this.activeRequest.id === msg.id) {
      const req = this.activeRequest;
      this.activeRequest = null;
      if (this.activeTimer) {
        clearTimeout(this.activeTimer);
        this.activeTimer = null;
      }

      if (msg.ok) {
        req.resolve(msg.result);
      } else {
        req.reject(new Error(msg.error || `PoB engine command "${req.cmd}" failed`));
      }
      void this.pumpQueue();
      return;
    }

    this.onLog(`unmatched worker message: ${JSON.stringify(msg)}`);
  }

  private handleProcessFailure(err: Error): void {
    if (this.stderrBuffer.trim().length > 0) {
      this.onLog(this.stderrBuffer.trim());
    }
    this.clearTimers();
    this.terminateProcess();

    if (this.readyReject) {
      const rej = this.readyReject;
      this.readyResolve = null;
      this.readyReject = null;
      rej(err);
    }

    // Fail the currently active request (it already ran against the crashed process)
    if (this.activeRequest) {
      const active = this.activeRequest;
      this.activeRequest = null;
      active.reject(err);
    }

    // Keep queued requests alive by failing them only if client is closed;
    // otherwise pumpQueue will automatically respawn the worker for queued calls.
    if (this.closed) {
      this.failAllRequests(err);
    } else if (this.queue.length > 0) {
      void this.pumpQueue();
    }
  }

  private failAllRequests(err: Error): void {
    if (this.activeRequest) {
      const active = this.activeRequest;
      this.activeRequest = null;
      active.reject(err);
    }
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      next?.reject(err);
    }
  }

  private call<T>(
    cmd: string,
    params: Record<string, unknown> = {},
    timeoutMs: number = this.defaultTimeoutMs,
  ): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error('PobClient has been closed'));
    }
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      this.queue.push({
        id,
        cmd,
        params,
        timeoutMs,
        resolve: (value) => resolve(value as T),
        reject,
      });
      void this.pumpQueue();
    });
  }

  private async pumpQueue(): Promise<void> {
    if (this.activeRequest || this.queue.length === 0 || this.closed) {
      return;
    }

    const req = this.queue.shift()!;
    this.activeRequest = req;

    try {
      if (!this.isReady()) {
        await this.start();
      }
    } catch (err) {
      this.activeRequest = null;
      req.reject(err instanceof Error ? err : new Error(String(err)));
      void this.pumpQueue();
      return;
    }

    if (this.activeRequest !== req || !this.proc) {
      // Worker closed/failed while waiting to become ready
      return;
    }

    const payload = JSON.stringify({ id: req.id, cmd: req.cmd, params: req.params }) + '\n';

    this.activeTimer = setTimeout(() => {
      if (this.activeRequest !== req) return;
      const timeoutErr = new Error(
        `PoB engine command "${req.cmd}" timed out after ${req.timeoutMs}ms`,
      );
      this.activeRequest = null;
      this.activeTimer = null;
      // Terminate hung worker so next command respawns cleanly
      this.terminateProcess();
      req.reject(timeoutErr);
      void this.pumpQueue();
    }, req.timeoutMs);

    this.proc.stdin.write(payload, (writeErr) => {
      if (writeErr && this.activeRequest === req) {
        if (this.activeTimer) {
          clearTimeout(this.activeTimer);
          this.activeTimer = null;
        }
        this.activeRequest = null;
        this.terminateProcess();
        req.reject(new Error(`Failed to write to PoB engine stdin: ${writeErr.message}`));
        void this.pumpQueue();
      }
    });
  }

  // --- Typed Engine JSON-RPC Methods ---

  ping(): Promise<{ pong: true; treeVersion: string }> {
    return this.call('ping');
  }

  newBuild(params?: {
    name?: string;
    classId?: number;
    ascendClassId?: number;
    level?: number;
  }): Promise<BuildMutationResult> {
    return this.call('new_build', params ?? {});
  }

  loadXml(params: { xml: string; name?: string }): Promise<BuildMutationResult> {
    return this.call('load_xml', params);
  }

  importCharacterJson(params: { json: string; name?: string }): Promise<BuildMutationResult> {
    return this.call('import_character_json', params);
  }

  importBuildFile(params: { json: string; name?: string }): Promise<ImportBuildFileResult> {
    return this.call('import_build_file', params);
  }

  exportXml(): Promise<{ xml: string }> {
    return this.call('export_xml');
  }

  exportBuildFile(params?: {
    name?: string;
    author?: string;
    description?: string;
  }): Promise<ExportBuildFileResult> {
    return this.call('export_build_file', params ?? {});
  }

  getState(params?: { includeXml?: boolean }): Promise<BuildState> {
    return this.call('get_state', params ?? {});
  }

  setLevel(params: { level: number }): Promise<BuildMutationResult> {
    return this.call('set_level', params);
  }

  setNotes(params: { notes: string }): Promise<BuildMutationResult> {
    return this.call('set_notes', params);
  }

  setMainSkill(params: { index: number }): Promise<BuildMutationResult> {
    return this.call('set_main_skill', params);
  }

  togglePassive(params: { nodeId: number; allocMode?: number }): Promise<BuildMutationResult> {
    return this.call('toggle_passive', params);
  }

  importItem(params: {
    rawText: string;
    slotName?: string;
    equip?: boolean;
  }): Promise<ImportItemWorkerResult> {
    return this.call('import_item', params);
  }

  compareItem(params: { itemId: number; slotName?: string }): Promise<CompareItemResult> {
    return this.call('compare_item', params);
  }

  equipItem(params: { itemId: number; slotName?: string }): Promise<BuildMutationResult> {
    return this.call('equip_item', params);
  }

  removeItem(params: { itemId: number }): Promise<BuildMutationResult> {
    return this.call('remove_item', params);
  }

  toggleSkillGroup(params: { index: number; enabled: boolean }): Promise<BuildMutationResult> {
    return this.call('toggle_skill_group', params);
  }

  toggleGem(params: {
    groupIndex: number;
    gemIndex: number;
    enabled: boolean;
  }): Promise<BuildMutationResult> {
    return this.call('toggle_gem', params);
  }

  configureCalculation(params: CalculationSelection): Promise<BuildMutationResult> {
    return this.call('configure_calculation', { ...params });
  }

  removeGem(params: GemReference): Promise<BuildMutationResult> {
    return this.call('remove_gem', { ...params });
  }

  upsertGem(params: UpsertGemRequest): Promise<BuildMutationResult> {
    return this.call('upsert_gem', { ...params });
  }

  getSupportOptions(params: { groupIndex: number; gemIndex?: number }): Promise<SupportGemOption[]> {
    return this.call('get_support_options', { ...params });
  }

  addSocketGroup(params: { pasteText: string }): Promise<BuildMutationResult> {
    return this.call('add_socket_group', params);
  }

  getTreeData(): Promise<PassiveTreeData> {
    return this.call('get_tree_data', {}, Math.max(this.defaultTimeoutMs, 60_000));
  }

  getGemCatalog(params?: { query?: string; limit?: number; supportOnly?: boolean }): Promise<GemCatalogEntry[]> {
    return this.call('get_gem_catalog', params ?? {});
  }
}
