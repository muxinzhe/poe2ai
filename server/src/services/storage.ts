import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BuildSourceMeta, BuildState, StoredBuildMeta } from '../../../shared/types.js';
import { HttpError } from '../httpError.js';

export interface CreateBuildMetaInput {
  id?: string;
  name: string;
  className: string;
  ascendClassName: string;
  level: number;
  notes?: string;
  tags?: string[];
  source: BuildSourceMeta;
  statsPreview: StoredBuildMeta['statsPreview'];
}

export interface StoredBuildRecord {
  meta: StoredBuildMeta;
  xml: string;
}

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function buildStatsPreview(state: BuildState): StoredBuildMeta['statsPreview'] {
  return {
    combinedDPS: state.stats.combinedDPS,
    life: state.stats.life,
    energyShield: state.stats.energyShield,
    spirit: state.stats.spirit,
  };
}

export async function atomicWriteFile(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmpPath, content, 'utf8');
  await fs.rename(tmpPath, filePath);
}

export class BuildStorage {
  readonly dataDir: string;
  private readonly indexPath: string;
  private readonly buildsDir: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.indexPath = path.join(this.dataDir, 'builds.json');
    this.buildsDir = path.join(this.dataDir, 'builds');
  }

  private assertSafeId(id: string): string {
    if (!SAFE_ID_RE.test(id)) {
      throw new HttpError(400, `Invalid build id: "${id}"`);
    }
    return id;
  }

  private xmlPath(id: string): string {
    return path.join(this.buildsDir, `${this.assertSafeId(id)}.xml`);
  }

  private withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(fn, fn);
    this.writeQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async readIndex(): Promise<StoredBuildMeta[]> {
    try {
      const raw = await fs.readFile(this.indexPath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed as StoredBuildMeta[];
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  private async writeIndex(entries: StoredBuildMeta[]): Promise<void> {
    await atomicWriteFile(this.indexPath, JSON.stringify(entries, null, 2) + '\n');
  }

  async list(): Promise<StoredBuildMeta[]> {
    const entries = await this.readIndex();
    return [...entries].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<StoredBuildRecord | null> {
    const safeId = this.assertSafeId(id);
    const entries = await this.readIndex();
    const meta = entries.find((item) => item.id === safeId);
    if (!meta) {
      return null;
    }
    try {
      const xml = await fs.readFile(this.xmlPath(safeId), 'utf8');
      return { meta, xml };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async create(input: CreateBuildMetaInput, xml: string): Promise<StoredBuildRecord> {
    return this.withWriteLock(async () => {
      const entries = await this.readIndex();
      const id = input.id ? this.assertSafeId(input.id) : crypto.randomUUID();
      if (entries.some((item) => item.id === id)) {
        throw new HttpError(409, `Build with id "${id}" already exists`);
      }

      const now = new Date().toISOString();
      const meta: StoredBuildMeta = {
        id,
        name: input.name,
        className: input.className,
        ascendClassName: input.ascendClassName,
        level: input.level,
        notes: input.notes,
        tags: input.tags ? [...input.tags] : [],
        source: input.source,
        statsPreview: input.statsPreview,
        createdAt: now,
        updatedAt: now,
      };

      await atomicWriteFile(this.xmlPath(id), xml);
      entries.push(meta);
      await this.writeIndex(entries);
      return { meta, xml };
    });
  }

  async updateXml(
    id: string,
    xml: string,
    partialMeta?: Partial<Omit<StoredBuildMeta, 'id' | 'createdAt'>>,
  ): Promise<StoredBuildRecord> {
    return this.withWriteLock(async () => {
      const safeId = this.assertSafeId(id);
      const entries = await this.readIndex();
      const idx = entries.findIndex((item) => item.id === safeId);
      if (idx === -1) {
        throw new HttpError(404, `Build "${safeId}" not found`);
      }

      const current = entries[idx];
      const updated: StoredBuildMeta = {
        ...current,
        ...partialMeta,
        id: current.id,
        createdAt: current.createdAt,
        tags: partialMeta?.tags ? [...partialMeta.tags] : current.tags,
        updatedAt: new Date().toISOString(),
      };

      await atomicWriteFile(this.xmlPath(safeId), xml);
      entries[idx] = updated;
      await this.writeIndex(entries);
      return { meta: updated, xml };
    });
  }

  async updateMeta(
    id: string,
    patch: { name?: string; notes?: string; tags?: string[] },
  ): Promise<StoredBuildMeta> {
    return this.withWriteLock(async () => {
      const safeId = this.assertSafeId(id);
      const entries = await this.readIndex();
      const idx = entries.findIndex((item) => item.id === safeId);
      if (idx === -1) {
        throw new HttpError(404, `Build "${safeId}" not found`);
      }

      const current = entries[idx];
      const updated: StoredBuildMeta = {
        ...current,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
        ...(patch.tags !== undefined ? { tags: [...patch.tags] } : {}),
        updatedAt: new Date().toISOString(),
      };

      entries[idx] = updated;
      await this.writeIndex(entries);
      return updated;
    });
  }

  async delete(id: string): Promise<boolean> {
    return this.withWriteLock(async () => {
      const safeId = this.assertSafeId(id);
      const entries = await this.readIndex();
      const next = entries.filter((item) => item.id !== safeId);
      if (next.length === entries.length) {
        return false;
      }

      await this.writeIndex(next);
      try {
        await fs.unlink(this.xmlPath(safeId));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
          throw err;
        }
      }
      return true;
    });
  }

  async duplicate(id: string): Promise<StoredBuildRecord> {
    return this.withWriteLock(async () => {
      const safeId = this.assertSafeId(id);
      const entries = await this.readIndex();
      const source = entries.find((item) => item.id === safeId);
      if (!source) {
        throw new HttpError(404, `Build "${safeId}" not found`);
      }

      let xml: string;
      try {
        xml = await fs.readFile(this.xmlPath(safeId), 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new HttpError(404, `Build XML for "${safeId}" not found`);
        }
        throw err;
      }

      const newId = crypto.randomUUID();
      const now = new Date().toISOString();
      const copy: StoredBuildMeta = {
        ...source,
        id: newId,
        name: `${source.name} (Copy)`,
        tags: [...source.tags],
        source: { ...source.source },
        statsPreview: { ...source.statsPreview },
        createdAt: now,
        updatedAt: now,
      };

      await atomicWriteFile(this.xmlPath(newId), xml);
      entries.push(copy);
      await this.writeIndex(entries);
      return { meta: copy, xml };
    });
  }
}
