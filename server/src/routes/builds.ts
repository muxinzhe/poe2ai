import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import type { StoredBuildDetail, GemReference } from '../../../shared/types.js';
import { HttpError, singleParam } from '../httpError.js';
import { resolvePoe2BuildPlannerDir } from '../paths.js';
import { decodeBuildCode, encodeBuildCode, fetchBuildFromUrl } from '../services/importers.js';
import { buildStatsPreview } from '../services/storage.js';
import { asyncHandler } from './asyncHandler.js';
import type { BuildSession } from './session.js';

export interface BuildsRouterOptions {
  fetchFn?: typeof fetch;
  buildPlannerDir?: string;
}

function sanitizeFilename(name: string, ext: string): string {
  const base = path
    .basename(name || 'build')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '-')
    .trim();
  const safeBase = base.length > 0 ? base : 'build';
  return safeBase.toLowerCase().endsWith(ext.toLowerCase()) ? safeBase : `${safeBase}${ext}`;
}

function isGemReference(value: unknown): value is GemReference {
  if (!value || typeof value !== 'object') return false;
  const ref = value as GemReference;
  return Number.isInteger(ref.groupIndex) && ref.groupIndex > 0 && Number.isInteger(ref.gemIndex) && ref.gemIndex > 0;
}

export function createBuildsRouter(
  session: BuildSession,
  options: BuildsRouterOptions = {},
): Router {
  const router = Router();
  const fetchFn = options.fetchFn ?? fetch;
  const gameBuildPlannerDir = path.resolve(options.buildPlannerDir ?? resolvePoe2BuildPlannerDir());

  // --- Imports (registered before /:id) ---

  router.post(
    '/import/url',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as { url?: unknown; name?: unknown };
      if (typeof body.url !== 'string' || !body.url.trim()) {
        throw new HttpError(400, 'url is required');
      }
      const fetched = await fetchBuildFromUrl(body.url, fetchFn);
      const customName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;

      const detail: StoredBuildDetail = await session.withLock(async () => {
        const loaded = await session.pobClient.loadXml({ xml: fetched.xml, name: customName });
        const buildName = customName || loaded.state.buildName || `${fetched.site} Build`;
        const saved = await session.storage.create(
          {
            name: buildName,
            className: loaded.state.className,
            ascendClassName: loaded.state.ascendClassName,
            level: loaded.state.level,
            source: {
              type: 'url',
              sourceUrl: body.url as string,
              importedAt: new Date().toISOString(),
            },
            statsPreview: buildStatsPreview(loaded.state),
          },
          loaded.xml,
        );
        session.activeBuildId = saved.meta.id;
        return { meta: saved.meta, state: session.enrichState(loaded.state), xml: saved.xml };
      });

      session.notifyChange('created', detail.meta.id);
      res.status(201).json(detail);
    }),
  );

  router.post(
    '/import/code',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as { code?: unknown; name?: unknown };
      if (typeof body.code !== 'string' || !body.code.trim()) {
        throw new HttpError(400, 'code is required');
      }
      const isRawXml = body.code.trim().startsWith('<');
      const xml = decodeBuildCode(body.code);
      const customName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;

      const detail: StoredBuildDetail = await session.withLock(async () => {
        const loaded = await session.pobClient.loadXml({ xml, name: customName });
        const buildName = customName || loaded.state.buildName || 'Imported Build';
        const saved = await session.storage.create(
          {
            name: buildName,
            className: loaded.state.className,
            ascendClassName: loaded.state.ascendClassName,
            level: loaded.state.level,
            ...(typeof loaded.state.notes === 'string' ? { notes: loaded.state.notes } : {}),
            source: {
              type: isRawXml ? 'xml' : 'code',
              importedAt: new Date().toISOString(),
            },
            statsPreview: buildStatsPreview(loaded.state),
          },
          loaded.xml,
        );
        session.activeBuildId = saved.meta.id;
        return { meta: saved.meta, state: session.enrichState(loaded.state), xml: saved.xml };
      });

      session.notifyChange('created', detail.meta.id);
      res.status(201).json(detail);
    }),
  );

  router.post(
    '/import/build-file',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as { content?: unknown; name?: unknown };
      if (typeof body.content !== 'string' || !body.content.trim()) {
        throw new HttpError(400, 'content is required');
      }
      const customName = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;

      const result = await session.withLock(async () => {
        const imported = await session.pobClient.importBuildFile({
          json: body.content as string,
          name: customName,
        });
        const buildName = customName || imported.state.buildName || 'Imported .build';
        const saved = await session.storage.create(
          {
            name: buildName,
            className: imported.state.className,
            ascendClassName: imported.state.ascendClassName,
            level: imported.state.level,
            source: {
              type: 'build_file',
              importedAt: new Date().toISOString(),
            },
            statsPreview: buildStatsPreview(imported.state),
          },
          imported.xml,
        );
        session.activeBuildId = saved.meta.id;
        return {
          meta: saved.meta,
          state: session.enrichState(imported.state),
          xml: saved.xml,
          warnings: imported.warnings ?? [],
        };
      });

      session.notifyChange('created', result.meta.id);
      res.status(201).json(result);
    }),
  );

  // --- Collection CRUD ---

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      const builds = await session.storage.list();
      res.json({ builds });
    }),
  );

  router.post(
    '/',
    asyncHandler(async (req, res) => {
      const body = (req.body ?? {}) as {
        name?: unknown;
        classId?: unknown;
        ascendClassId?: unknown;
        level?: unknown;
      };
      const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined;
      const classId = typeof body.classId === 'number' ? body.classId : undefined;
      const ascendClassId = typeof body.ascendClassId === 'number' ? body.ascendClassId : undefined;
      const level = typeof body.level === 'number' ? body.level : undefined;

      const detail: StoredBuildDetail = await session.withLock(async () => {
        const created = await session.pobClient.newBuild({ name, classId, ascendClassId, level });
        const saved = await session.storage.create(
          {
            name: name || created.state.buildName || 'New Build',
            className: created.state.className,
            ascendClassName: created.state.ascendClassName,
            level: created.state.level,
            source: {
              type: 'manual',
              importedAt: new Date().toISOString(),
            },
            statsPreview: buildStatsPreview(created.state),
          },
          created.xml,
        );
        session.activeBuildId = saved.meta.id;
        return { meta: saved.meta, state: session.enrichState(created.state), xml: saved.xml };
      });

      session.notifyChange('created', detail.meta.id);
      res.status(201).json(detail);
    }),
  );

  router.get(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const detail: StoredBuildDetail = await session.withLock(async () => {
        const { record, loaded } = await session.ensureActiveBuild(id);
        const state = loaded ? loaded.state : await session.pobClient.getState();
        return { meta: record.meta, state: session.enrichState(state), xml: record.xml };
      });
      res.json(detail);
    }),
  );

  router.patch(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as { name?: unknown; notes?: unknown; tags?: unknown };
      const patch: { name?: string; notes?: string; tags?: string[] } = {};
      if (typeof body.name === 'string') patch.name = body.name.trim();
      if (typeof body.notes === 'string') patch.notes = body.notes;
      if (Array.isArray(body.tags)) {
        patch.tags = body.tags.filter((item): item is string => typeof item === 'string');
      }
      const meta = await session.storage.updateMeta(id, patch);
      session.notifyChange('updated', id);
      res.json(meta);
    }),
  );

  router.put(
    '/:id/xml',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      let xml = '';
      let customName: string | undefined;
      if (typeof req.body === 'string') {
        xml = req.body;
      } else {
        const body = (req.body ?? {}) as { xml?: unknown; name?: unknown };
        if (typeof body.xml === 'string') xml = body.xml;
        if (typeof body.name === 'string' && body.name.trim()) customName = body.name.trim();
      }
      if (!xml.trim()) {
        throw new HttpError(400, 'xml is required');
      }
      const detail = await session.replaceBuildXml(id, xml, customName);
      res.json(detail);
    }),
  );

  router.put(
    '/:id/notes',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as { notes?: unknown };
      if (typeof body.notes !== 'string') {
        throw new HttpError(400, 'notes must be a string');
      }
      if (!session.pobClient.setNotes) {
        throw new HttpError(501, 'Notes editing is not supported by the active engine');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.setNotes!({ notes: body.notes as string }),
      );
      res.json(detail);
    }),
  );

  router.delete(
    '/:id',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const deleted = await session.withLock(async () => {
        const removed = await session.storage.delete(id);
        if (removed && session.activeBuildId === id) {
          session.activeBuildId = null;
        }
        return removed;
      });
      if (!deleted) {
        throw new HttpError(404, `Build "${id}" not found`);
      }
      session.notifyChange('deleted', id);
      res.json({ ok: true });
    }),
  );

  router.post(
    '/:id/duplicate',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const detail: StoredBuildDetail = await session.withLock(async () => {
        const copy = await session.storage.duplicate(id);
        const loaded = await session.pobClient.loadXml({ xml: copy.xml, name: copy.meta.name });
        session.activeBuildId = copy.meta.id;
        return { meta: copy.meta, state: session.enrichState(loaded.state), xml: copy.xml };
      });
      session.notifyChange('created', detail.meta.id);
      res.status(201).json(detail);
    }),
  );

  router.post(
    '/:id/refresh-poe',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const record = await session.storage.get(id);
      if (!record) {
        throw new HttpError(404, `Build "${id}" not found`);
      }
      if (record.meta.source.type !== 'poe_oauth' || !record.meta.source.characterName) {
        throw new HttpError(400, 'This build was not imported via PoE OAuth and cannot be refreshed.');
      }
      const detail = await session.importPoeCharacter({
        characterName: record.meta.source.characterName,
        realm: record.meta.source.realm || 'poe2',
        existingBuildId: id,
      });
      res.json(detail);
    }),
  );

  // --- Exports ---

  router.get(
    '/:id/export/xml',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const record = await session.storage.get(id);
      if (!record) {
        throw new HttpError(404, `Build "${id}" not found`);
      }
      res.json({
        xml: record.xml,
        filename: sanitizeFilename(record.meta.name, '.xml'),
      });
    }),
  );

  router.get(
    '/:id/export/code',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const record = await session.storage.get(id);
      if (!record) {
        throw new HttpError(404, `Build "${id}" not found`);
      }
      res.json({ code: encodeBuildCode(record.xml) });
    }),
  );

  router.post(
    '/:id/export/build-file',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as {
        author?: unknown;
        description?: unknown;
        saveToGameDir?: unknown;
        targetPath?: unknown;
      };
      const author = typeof body.author === 'string' ? body.author : undefined;
      const description = typeof body.description === 'string' ? body.description : undefined;
      const saveToGameDir = body.saveToGameDir === true;
      const targetPath = typeof body.targetPath === 'string' && body.targetPath.trim()
        ? body.targetPath.trim()
        : undefined;

      const exported = await session.withLock(async () => {
        const { record } = await session.ensureActiveBuild(id);
        const result = await session.pobClient.exportBuildFile({
          name: record.meta.name,
          author,
          description,
        });
        return {
          json: result.json,
          filename: sanitizeFilename(result.filename || record.meta.name, '.build'),
          defaultDir: gameBuildPlannerDir,
        };
      });

      let savedPath: string | undefined;
      if (saveToGameDir) {
        const requestedName = targetPath ? path.basename(targetPath) : exported.filename;
        const safeName = sanitizeFilename(requestedName, '.build');
        const resolved = path.resolve(gameBuildPlannerDir, safeName);
        if (!resolved.startsWith(gameBuildPlannerDir + path.sep)) {
          throw new HttpError(400, 'Invalid target path for BuildPlanner export');
        }
        await fs.mkdir(gameBuildPlannerDir, { recursive: true });
        await fs.writeFile(resolved, exported.json, 'utf8');
        savedPath = resolved;
      }

      res.json({
        json: exported.json,
        filename: exported.filename,
        defaultDir: exported.defaultDir,
        ...(savedPath ? { savedPath } : {}),
      });
    }),
  );

  // --- Mutations ---

  router.post(
    '/:id/level',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const level = (req.body as { level?: unknown } | undefined)?.level;
      if (typeof level !== 'number' || !Number.isFinite(level) || level < 1 || level > 100) {
        throw new HttpError(400, 'level must be a number between 1 and 100');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.setLevel({ level: Math.round(level) }),
      );
      res.json(detail);
    }),
  );

  router.post(
    '/:id/main-skill',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const index = (req.body as { index?: unknown } | undefined)?.index;
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 1) {
        throw new HttpError(400, 'index must be a positive integer');
      }
      const detail = await session.mutateBuild(id, () => session.pobClient.setMainSkill({ index }));
      res.json(detail);
    }),
  );

  router.post(
    '/:id/passives/toggle',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as { nodeId?: unknown; allocMode?: unknown };
      const nodeId = body.nodeId;
      if (typeof nodeId !== 'number' || !Number.isInteger(nodeId)) {
        throw new HttpError(400, 'nodeId must be an integer');
      }
      let allocMode: number | undefined;
      if (body.allocMode !== undefined) {
        if (body.allocMode !== 0 && body.allocMode !== 1 && body.allocMode !== 2) {
          throw new HttpError(400, 'allocMode must be 0, 1, or 2');
        }
        allocMode = body.allocMode;
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.togglePassive({ nodeId, ...(allocMode !== undefined ? { allocMode } : {}) }),
      );
      res.json(detail);
    }),
  );

  router.post(
    '/:id/skills/toggle-group',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as { index?: unknown; enabled?: unknown };
      if (typeof body.index !== 'number' || !Number.isInteger(body.index) || body.index < 1) {
        throw new HttpError(400, 'index must be a positive integer');
      }
      if (typeof body.enabled !== 'boolean') {
        throw new HttpError(400, 'enabled must be a boolean');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.toggleSkillGroup({ index: body.index as number, enabled: body.enabled as boolean }),
      );
      res.json(detail);
    }),
  );

  router.post(
    '/:id/skills/toggle-gem',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as {
        groupIndex?: unknown;
        gemIndex?: unknown;
        enabled?: unknown;
      };
      if (typeof body.groupIndex !== 'number' || !Number.isInteger(body.groupIndex) || body.groupIndex < 1) {
        throw new HttpError(400, 'groupIndex must be a positive integer');
      }
      if (typeof body.gemIndex !== 'number' || !Number.isInteger(body.gemIndex) || body.gemIndex < 1) {
        throw new HttpError(400, 'gemIndex must be a positive integer');
      }
      if (typeof body.enabled !== 'boolean') {
        throw new HttpError(400, 'enabled must be a boolean');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.toggleGem({
          groupIndex: body.groupIndex as number,
          gemIndex: body.gemIndex as number,
          enabled: body.enabled as boolean,
        }),
      );
      res.json(detail);
    }),
  );

  router.post('/:id/calculation', asyncHandler(async (req, res) => {
    const { output, enabledSkills } = req.body ?? {};
    if (!isGemReference(output) || !Array.isArray(enabledSkills) || enabledSkills.length > 2000 || !enabledSkills.every(isGemReference)) {
      throw new HttpError(400, 'output and enabledSkills must contain valid gem references');
    }
    if (!enabledSkills.some(ref => ref.groupIndex === output.groupIndex && ref.gemIndex === output.gemIndex)) {
      throw new HttpError(400, 'The output skill must be enabled');
    }
    res.json(await session.mutateBuild(singleParam(req.params.id), () =>
      session.pobClient.configureCalculation({ output, enabledSkills })));
  }));

  router.post('/:id/skills/remove-gem', asyncHandler(async (req, res) => {
    if (!isGemReference(req.body)) throw new HttpError(400, 'Valid groupIndex and gemIndex are required');
    const { groupIndex, gemIndex } = req.body;
    res.json(await session.mutateBuild(singleParam(req.params.id), () =>
      session.pobClient.removeGem({ groupIndex, gemIndex })));
  }));

  router.post('/:id/skills/upsert-gem', asyncHandler(async (req, res) => {
    if (!session.pobClient.upsertGem) {
      throw new HttpError(501, 'Gem editing is not supported by the active engine');
    }
    const body = (req.body ?? {}) as {
      groupIndex?: unknown;
      gemIndex?: unknown;
      gemName?: unknown;
      level?: unknown;
      quality?: unknown;
    };
    if (typeof body.groupIndex !== 'number' || !Number.isInteger(body.groupIndex) || body.groupIndex < 1) {
      throw new HttpError(400, 'groupIndex must be a positive integer');
    }
    let gemIndex: number | undefined;
    if (body.gemIndex !== undefined && body.gemIndex !== null) {
      if (typeof body.gemIndex !== 'number' || !Number.isInteger(body.gemIndex) || body.gemIndex < 1) {
        throw new HttpError(400, 'gemIndex must be a positive integer');
      }
      gemIndex = body.gemIndex;
    }
    if (typeof body.gemName !== 'string' || !body.gemName.trim()) {
      throw new HttpError(400, 'gemName is required');
    }
    const level = typeof body.level === 'number' && Number.isInteger(body.level) && body.level >= 1 ? body.level : undefined;
    const quality = typeof body.quality === 'number' && Number.isInteger(body.quality) && body.quality >= 0 ? body.quality : undefined;
    res.json(
      await session.mutateBuild(singleParam(req.params.id), () =>
        session.pobClient.upsertGem!({
          groupIndex: body.groupIndex as number,
          ...(gemIndex !== undefined ? { gemIndex } : {}),
          gemName: (body.gemName as string).trim(),
          ...(level !== undefined ? { level } : {}),
          ...(quality !== undefined ? { quality } : {}),
        }),
      ),
    );
  }));

  router.post('/:id/skills/support-options', asyncHandler(async (req, res) => {
    const id = singleParam(req.params.id);
    if (!session.pobClient.getSupportOptions) {
      throw new HttpError(501, 'Support options calculation is not supported by the active engine');
    }
    const body = (req.body ?? {}) as { groupIndex?: unknown; gemIndex?: unknown };
    if (typeof body.groupIndex !== 'number' || !Number.isInteger(body.groupIndex) || body.groupIndex < 1) {
      throw new HttpError(400, 'groupIndex must be a positive integer');
    }
    let gemIndex: number | undefined;
    if (body.gemIndex !== undefined && body.gemIndex !== null) {
      if (typeof body.gemIndex !== 'number' || !Number.isInteger(body.gemIndex) || body.gemIndex < 1) {
        throw new HttpError(400, 'gemIndex must be a positive integer');
      }
      gemIndex = body.gemIndex;
    }
    const options = await session.withLock(async () => {
      await session.ensureActiveBuild(id);
      let raw = await session.pobClient.getSupportOptions!({
        groupIndex: body.groupIndex as number,
        ...(gemIndex !== undefined ? { gemIndex } : {}),
      });
      if (session.translator) raw = session.translator.enrichSupportOptions(raw);
      if (session.iconCatalog) raw = session.iconCatalog.enrichSupportOptions(raw);
      return raw;
    });
    res.json({ options });
  }));

  router.post(
    '/:id/skills/add',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const pasteText = (req.body as { pasteText?: unknown } | undefined)?.pasteText;
      if (typeof pasteText !== 'string' || !pasteText.trim()) {
        throw new HttpError(400, 'pasteText is required');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.addSocketGroup({ pasteText }),
      );
      res.json(detail);
    }),
  );

  router.post(
    '/:id/items/import',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as {
        rawText?: unknown;
        slotName?: unknown;
        equip?: unknown;
      };
      if (typeof body.rawText !== 'string' || !body.rawText.trim()) {
        throw new HttpError(400, 'rawText is required');
      }
      const slotName = typeof body.slotName === 'string' && body.slotName.trim() ? body.slotName.trim() : undefined;
      const equip = typeof body.equip === 'boolean' ? body.equip : undefined;

      const response = await session.withLock(async () => {
        await session.ensureActiveBuild(id);
        const conversion = session.convertImportItemText(body.rawText as string);
        const imported = await session.pobClient.importItem({
          rawText: conversion.englishText,
          slotName,
          equip,
        });
        const updated = await session.storage.updateXml(id, imported.xml, {
          className: imported.state.className,
          ascendClassName: imported.state.ascendClassName,
          level: imported.state.level,
          statsPreview: buildStatsPreview(imported.state),
        });
        session.activeBuildId = updated.meta.id;
        const enrichedState = session.enrichState(imported.state);
        const enrichedItem =
          enrichedState.equippedItems[imported.equippedSlot] ??
          enrichedState.itemPool.find((it) => it.id === imported.item.id) ??
          imported.item;
        return {
          item: enrichedItem,
          equippedSlot: imported.equippedSlot,
          state: enrichedState,
          before: imported.before,
          after: imported.after,
          delta: imported.delta,
          ...(conversion.untranslatedLines.length > 0
            ? { untranslatedLines: conversion.untranslatedLines }
            : {}),
          build: {
            meta: updated.meta,
            state: enrichedState,
            xml: updated.xml,
          },
        };
      });

      session.notifyChange('updated', id);
      res.json(response);
    }),
  );

  router.post(
    '/:id/items/:itemId/compare',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const itemId = Number(singleParam(req.params.itemId));
      if (!Number.isInteger(itemId)) {
        throw new HttpError(400, 'itemId must be an integer');
      }
      if (!session.pobClient.compareItem) {
        throw new HttpError(501, 'Item comparison is not supported by the active engine');
      }
      const body = (req.body ?? {}) as { slotName?: unknown };
      const slotName = typeof body.slotName === 'string' && body.slotName.trim() ? body.slotName.trim() : undefined;

      const compared = await session.withLock(async () => {
        await session.ensureActiveBuild(id);
        const result = await session.pobClient.compareItem!({ itemId, slotName });
        const enrichItem = (it: typeof result.item) => {
          let out = session.translator ? session.translator.enrichItem(it) : it;
          out = session.iconCatalog ? session.iconCatalog.enrichItem(out) : out;
          return out;
        };
        return {
          ...result,
          item: enrichItem(result.item),
          currentItem: result.currentItem ? enrichItem(result.currentItem) : null,
        };
      });

      res.json(compared);
    }),
  );

  router.post(
    '/:id/items/equip',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const body = (req.body ?? {}) as { itemId?: unknown; slotName?: unknown };
      if (typeof body.itemId !== 'number' || !Number.isInteger(body.itemId)) {
        throw new HttpError(400, 'itemId must be an integer');
      }
      const slotName = typeof body.slotName === 'string' && body.slotName.trim() ? body.slotName.trim() : undefined;
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.equipItem({ itemId: body.itemId as number, slotName }),
      );
      res.json(detail);
    }),
  );

  router.delete(
    '/:id/items/:itemId',
    asyncHandler(async (req, res) => {
      const id = singleParam(req.params.id);
      const rawItemId = singleParam(req.params.itemId);
      const itemId = Number(rawItemId);
      if (!Number.isInteger(itemId)) {
        throw new HttpError(400, 'itemId must be an integer');
      }
      const detail = await session.mutateBuild(id, () =>
        session.pobClient.removeItem({ itemId }),
      );
      res.json(detail);
    }),
  );

  return router;
}
