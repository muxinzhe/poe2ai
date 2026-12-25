import path from 'node:path';
import { createApp } from './app.js';
import { PobClient } from './engine/pobClient.js';
import { resolveDataDir, resolveRepoRoot } from './paths.js';
import { Poe2DbService } from './services/poe2db.js';
import { PoeAuthService } from './services/poeAuth.js';
import { BuildStorage } from './services/storage.js';
import { TranslatorService } from './services/translator.js';
import { IconCatalogService } from './services/iconCatalog.js';
import { ChineseItemImporter } from './services/chineseItemImporter.js';
import { compileLocalizationPack } from './services/localizationCompiler.js';

const repoRoot = resolveRepoRoot();
const dataDir = resolveDataDir(repoRoot);
const port = Number(process.env.PORT || 3001);

// Compile only when dictionary/schema/compiler inputs changed. A worker never
// consumes a stale pack just because a static filename happens to exist.
const localization = compileLocalizationPack(repoRoot, dataDir);
console.log('[localization]', localization ? { cached: localization.cached, ...localization.pack.summary } : 'No dictionaries; text fallback only');
const pobClient = new PobClient({ repoRoot, args: ['engine/worker.lua', localization?.path || '-'] });
const storage = new BuildStorage(dataDir);
const poeAuth = new PoeAuthService({ dataDir });
const i18nDir = path.join(repoRoot, 'thirdparty', 'PoeCharm2', 'Data', 'Translate', 'zh-rTW');
const translator = new TranslatorService(i18nDir);
const chineseItemImporter = new ChineseItemImporter({
  i18nDir,
  pobUniquesDir: path.join(repoRoot, 'thirdparty', 'PathOfBuilding-PoE2', 'src', 'Data', 'Uniques'),
  localizationPackPath: localization?.path,
});
const iconCatalog = new IconCatalogService({
  ndjsonPath: path.join(repoRoot, 'thirdparty', 'Exiled-Exchange-2', 'renderer', 'public', 'data', 'en', 'items.ndjson'),
  dataDir,
});
const treeAssetsDir = path.join(dataDir, 'tree-assets');
const poe2db = new Poe2DbService({ dataDir, translator });

const webDistDir = path.join(repoRoot, 'web', 'dist');
const app = createApp({
  pobClient,
  storage,
  poeAuth,
  poe2db,
  translator,
  iconCatalog,
  chineseItemImporter,
  treeAssetsDir,
  webDistDir,
});

const server = app.listen(port, () => {
  console.log(`[poe2ai-server] listening on http://localhost:${port}`);
});

// Pre-warm worker in the background without blocking startup
void pobClient.start().catch((err) => {
  console.error('[poe2ai-server] Failed to pre-warm PoB worker:', err instanceof Error ? err.message : err);
});

function shutdown(): void {
  poeAuth.dispose();
  pobClient.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
