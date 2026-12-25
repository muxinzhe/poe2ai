import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function resolveRepoRoot(startDir: string = __dirname): string {
  let current = path.resolve(startDir);
  while (true) {
    if (fs.existsSync(path.join(current, 'scripts', 'run_headless.sh'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(startDir, '../../..');
    }
    current = parent;
  }
}

export function resolveDataDir(repoRoot: string = resolveRepoRoot()): string {
  return process.env.POE2AI_DATA_DIR
    ? path.resolve(process.env.POE2AI_DATA_DIR)
    : path.join(repoRoot, 'data');
}

export function resolvePoe2BuildPlannerDir(): string {
  const home = process.env.USERPROFILE || os.homedir();
  return path.join(home, 'Documents', 'My Games', 'Path of Exile 2', 'BuildPlanner');
}
