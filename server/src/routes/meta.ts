import { Router } from 'express';
import type { PassiveTreeData, Poe2DbEnrichment } from '../../../shared/types.js';
import type { IPobClient } from '../engine/pobClient.js';
import { HttpError } from '../httpError.js';
import type { Poe2DbKind, Poe2DbService } from '../services/poe2db.js';
import { asyncHandler } from './asyncHandler.js';

const VALID_KINDS = new Set<Poe2DbKind>(['gem', 'item', 'passive']);

function parseKind(raw: unknown): Poe2DbKind {
  if (typeof raw === 'string' && VALID_KINDS.has(raw as Poe2DbKind)) {
    return raw as Poe2DbKind;
  }
  throw new HttpError(400, 'Invalid kind. Expected "gem", "item", or "passive".');
}

export function createMetaRouter(pobClient: IPobClient, poe2db: Poe2DbService): Router {
  const router = Router();
  let cachedTree: PassiveTreeData | null = null;
  let treePromise: Promise<PassiveTreeData> | null = null;

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      engineReady: pobClient.isReady(),
      treeVersion: pobClient.getTreeVersion() ?? cachedTree?.version ?? '',
    });
  });

  router.get(
    '/tree',
    asyncHandler(async (_req, res) => {
      if (cachedTree) {
        res.json(cachedTree);
        return;
      }
      if (!treePromise) {
        treePromise = pobClient
          .getTreeData()
          .then((data) => {
            cachedTree = data;
            return data;
          })
          .finally(() => {
            treePromise = null;
          });
      }
      const data = await treePromise;
      res.json(data);
    }),
  );

  router.get(
    '/gems',
    asyncHandler(async (req, res) => {
      const query = typeof req.query.q === 'string' ? req.query.q : undefined;
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const limit =
        rawLimit !== undefined && Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(Math.floor(rawLimit), 500)
          : undefined;
      const gems = await pobClient.getGemCatalog({ query, limit });
      res.json(gems);
    }),
  );

  router.get(
    '/poe2db/lookup',
    asyncHandler(async (req, res) => {
      const kind = parseKind(req.query.kind);
      const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
      if (!name) {
        throw new HttpError(400, 'Query parameter "name" is required.');
      }
      const result = await poe2db.lookup(kind, name);
      res.json(result);
    }),
  );

  router.post(
    '/poe2db/batch',
    asyncHandler(async (req, res) => {
      const items = (req.body as { items?: unknown } | undefined)?.items;
      if (!Array.isArray(items)) {
        throw new HttpError(400, 'Request body must include an "items" array.');
      }
      const normalized: Array<{ kind: Poe2DbKind; name: string }> = [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const entry = item as { kind?: unknown; name?: unknown };
        if (typeof entry.name !== 'string' || !entry.name.trim()) continue;
        normalized.push({
          kind: parseKind(entry.kind),
          name: entry.name.trim(),
        });
      }
      const results: Record<string, Poe2DbEnrichment> = await poe2db.batchLookup(normalized);
      res.json(results);
    }),
  );

  return router;
}
