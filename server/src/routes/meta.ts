import { Router } from 'express';
import type { GemCatalogEntry, ItemImportPreview, PassiveTreeData, Poe2DbEnrichment } from '../../../shared/types.js';
import type { IPobClient } from '../engine/pobClient.js';
import { HttpError } from '../httpError.js';
import type { ChineseItemImporter } from '../services/chineseItemImporter.js';
import type { Poe2DbKind, Poe2DbService } from '../services/poe2db.js';
import type { TranslatorService } from '../services/translator.js';
import { asyncHandler } from './asyncHandler.js';

const SIMPLIFIED_TO_TRADITIONAL_GEM: Record<string, string> = {
  击: '擊', 准: '準', 闪: '閃', 电: '電', 冻: '凍', 结: '結', 烧: '燒',
  点: '點', 伤: '傷', 范: '範', 围: '圍', 辅: '輔', 宝: '寶', 连: '連',
  锁: '鎖', 链: '鏈', 续: '續', 时: '時', 间: '間', 强: '強', 专: '專', 护: '護',
  蓝: '藍', 灵: '靈', 唤: '喚', 图: '圖', 腾: '騰', 晕: '暈', 触: '觸', 发: '發',
  异: '異', 术: '術', 弹: '彈', 药: '藥', 挥: '揮', 斩: '斬', 锤: '錘', 战: '戰',
  诅: '詛', 记: '記', 冲: '衝', 锋: '鋒', 残: '殘', 毁: '毀', 灭: '滅', 气: '氣',
  储: '儲', 导: '導', 涌: '湧', 动: '動', 稳: '穩', 减: '減', 额: '額', 转: '轉',
  换: '換', 虚: '虛', 裂: '裂', 双: '雙', 复: '複', 制: '製', 阶: '階', 级: '級',
  质: '質', 机: '機', 势: '勢', 跃: '躍', 压: '壓', 镇: '鎮', 慑: '懾', 惧: '懼',
  净: '淨', 圣: '聖', 惩: '懲', 风: '風', 炽: '熾', 热: '熱', 烬: '燼', 陨: '隕',
  钢: '鋼', 铁: '鐵', 锐: '銳', 极: '極', 终: '終', 绝: '絕', 穷: '窮', 无: '無',
  尽: '盡', 恒: '恆', 滞: '滯', 缓: '緩', 迟: '遲', 钝: '鈍', 废: '廢', 瘫: '癱',
  痪: '瘓', 夺: '奪', 窃: '竊', 统: '統', 领: '領', 阵: '陣', 环: '環', 墙: '牆',
};

function toTraditionalSearch(input: string): string {
  let out = '';
  for (const ch of input) {
    out += SIMPLIFIED_TO_TRADITIONAL_GEM[ch] ?? ch;
  }
  return out;
}

const VALID_KINDS = new Set<Poe2DbKind>(['gem', 'item', 'passive']);

function parseKind(raw: unknown): Poe2DbKind {
  if (typeof raw === 'string' && VALID_KINDS.has(raw as Poe2DbKind)) {
    return raw as Poe2DbKind;
  }
  throw new HttpError(400, 'Invalid kind. Expected "gem", "item", or "passive".');
}

export function createMetaRouter(
  pobClient: IPobClient,
  poe2db: Poe2DbService,
  translator?: TranslatorService,
  chineseItemImporter?: ChineseItemImporter,
): Router {
  const router = Router();
  let cachedTree: PassiveTreeData | null = null;
  let treePromise: Promise<PassiveTreeData> | null = null;
  let allGemsPromise: Promise<GemCatalogEntry[]> | null = null;

  const getAllEnrichedGems = async (): Promise<GemCatalogEntry[]> => {
    if (!allGemsPromise) {
      allGemsPromise = pobClient
        .getGemCatalog({ limit: 5000 })
        .then((raw) => (translator ? translator.enrichGemCatalog(raw) : raw))
        .catch((err) => {
          allGemsPromise = null;
          throw err;
        });
    }
    return allGemsPromise;
  };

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
            cachedTree = translator ? translator.enrichTree(data) : data;
            return cachedTree;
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
      const query = typeof req.query.q === 'string' ? req.query.q.trim() : undefined;
      const supportOnly = req.query.supportOnly === 'true' || req.query.supportOnly === '1';
      const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const limit =
        rawLimit !== undefined && Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(Math.floor(rawLimit), 1000)
          : undefined;

      // Support searching gems by Simplified/Traditional Chinese or browsing full support catalog
      const hasNonAscii = query ? /[^\x00-\x7f]/.test(query) : false;
      if (hasNonAscii && translator && query) {
        const all = await getAllEnrichedGems();
        const pool = supportOnly ? all.filter((g) => g.isSupport) : all;
        const qLower = query.toLowerCase();
        const qTradLower = toTraditionalSearch(query).toLowerCase();
        const cnEnglishHits = new Set<string>([
          ...translator.searchEnglishGemsByChinese(query),
          ...(qTradLower !== qLower ? translator.searchEnglishGemsByChinese(qTradLower) : []),
        ]);
        const filtered = pool.filter(
          (g) =>
            g.nameCn?.toLowerCase().includes(qLower) ||
            g.nameCn?.toLowerCase().includes(qTradLower) ||
            cnEnglishHits.has(g.name.toLowerCase()) ||
            g.tagsCn?.some((t) => t.toLowerCase().includes(qLower) || t.toLowerCase().includes(qTradLower)),
        );
        res.json(limit ? filtered.slice(0, limit) : filtered);
        return;
      }

      if (supportOnly && !query) {
        const all = await getAllEnrichedGems();
        const supports = all.filter((g) => g.isSupport);
        res.json(limit ? supports.slice(0, limit) : supports);
        return;
      }

      const gems = await pobClient.getGemCatalog({ query, limit, ...(supportOnly ? { supportOnly: true } : {}) });
      const enriched = translator ? translator.enrichGemCatalog(gems) : gems;
      res.json(supportOnly ? enriched.filter((g) => g.isSupport) : enriched);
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

  router.post(
    '/items/preview-import',
    asyncHandler(async (req, res) => {
      const rawText = (req.body as { rawText?: unknown } | undefined)?.rawText;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        throw new HttpError(400, 'rawText is required');
      }
      if (!chineseItemImporter) {
        const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        const fallback: ItemImportPreview = {
          wasChinese: false,
          englishText: normalized,
          baseRecognized: true,
          untranslatedLines: [],
          lines: normalized.split('\n').map((line, idx) => ({
            lineNumber: idx + 1,
            original: line,
            translated: line,
            status: 'passthrough',
          })),
        };
        res.json(fallback);
        return;
      }
      res.json(chineseItemImporter.convert(rawText));
    }),
  );

  return router;
}
