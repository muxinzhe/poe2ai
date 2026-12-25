import path from 'node:path';
import { createApp } from './app.js';
import { PobClient } from './engine/pobClient.js';
import { resolveDataDir, resolveRepoRoot } from './paths.js';
import { Poe2DbService } from './services/poe2db.js';
import { PoeAuthService } from './services/poeAuth.js';
import { BuildStorage } from './services/storage.js';

const repoRoot = resolveRepoRoot();
const dataDir = resolveDataDir(repoRoot);
const port = Number(process.env.PORT || 3001);

const pobClient = new PobClient({ repoRoot });
const storage = new BuildStorage(dataDir);
const poeAuth = new PoeAuthService({ dataDir });
const poe2db = new Poe2DbService({ dataDir });

const webDistDir = path.join(repoRoot, 'web', 'dist');
const app = createApp({ pobClient, storage, poeAuth, poe2db, webDistDir });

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
