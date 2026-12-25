import { fileURLToPath } from 'node:url';
import { compileLocalizationPack } from '../server/src/services/localizationCompiler.js';
const root = fileURLToPath(new URL('../', import.meta.url));
const result = compileLocalizationPack(root, process.env.POE2AI_DATA_DIR);
if (!result) throw new Error('zh-rTW dictionaries missing. Run npm run setup:i18n first.');
console.log(result.cached ? 'Localization pack is up to date.' : 'Compiled localization pack.');
console.log(result.pack.summary);
console.log(result.path);
