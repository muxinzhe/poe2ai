import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DescriptorTemplateIndex } from './descriptorTemplates.js';
import { TranslationIndex } from './translationIndex.js';
import { TranslatorService, parseTwoColumnCsv } from './translator.js';

interface Branch { text: string; limit?: unknown; [key: string]: unknown }
interface Descriptor { index: number; stats: string[]; branches: Branch[] }
interface Catalog {
  scopes: Array<{ module: string; descriptors: Descriptor[] }>;
  trees: Array<{ version: string; nodes: Array<{ id: number; name: string; stats: string[] }> }>;
  terms?: string[];
  itemSchemas: Record<string, unknown>;
}
export interface LocalizationPack {
  version: 1;
  inputHash: string;
  createdAt: string;
  formatterSource: string;
  scopes: Record<string, Record<string, { stats: string[]; branches: Record<string, { original: Branch; text: string; origin: string }> }>>;
  trees: Record<string, Record<string, { sourceName: string; sourceStats: string[]; nameCn?: string; statsCn?: string[] }>>;
  terms: Record<string, string>;
  itemFormatterSource: string;
  itemTemplates: Array<{ source: string; rule: unknown; text: string; origin: string }>;
  summary: { branches: number; translatedBranches: number; inferredBindings: number; scopes: number; itemTemplates: number };
}
function filesIn(dir: string, extension: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesIn(full, extension) : full.endsWith(extension) ? [full] : [];
  }).sort();
}

export function compileLocalizationPack(repoRoot: string, dataDir = path.join(repoRoot, 'data')): { path: string; pack: LocalizationPack; cached: boolean } | undefined {
  const pobSrc = path.join(repoRoot, 'thirdparty/PathOfBuilding-PoE2/src');
  const dictionaryDir = path.join(repoRoot, 'thirdparty/PoeCharm2/Data/Translate/zh-rTW');
  if (!fs.existsSync(path.join(dictionaryDir, 'statDescriptions.csv'))) return undefined;
  const scopes = filesIn(path.join(pobSrc, 'Data/StatDescriptions'), '.lua');
  const trees = filesIn(path.join(pobSrc, 'TreeData'), '.lua').filter(file => path.basename(file) === 'tree.lua');
  const formatter = path.join(pobSrc, 'Modules/StatDescriber.lua');
  const codeFiles = [
    'engine/export_localization.lua', 'engine/localized_describer.lua',
    'server/src/services/localizationCompiler.ts', 'server/src/services/descriptorTemplates.ts',
    'server/src/services/translator.ts', 'server/src/services/translationIndex.ts',
    'server/src/services/numericTranslationVariants.ts', 'shared/localization.ts',
  ].map(file => path.join(repoRoot, file));
  const inputs = [...scopes, ...trees, formatter, path.join(pobSrc, 'Modules/ItemTools.lua'),
    path.join(pobSrc, 'Data/ModScalability.lua'), path.join(pobSrc, 'Data/StatLookups.lua'),
    ...filesIn(dictionaryDir, '.csv'), ...codeFiles];
  const hash = createHash('sha256');
  for (const file of inputs) { hash.update(path.relative(repoRoot, file)); hash.update(fs.readFileSync(file)); }
  const inputHash = hash.digest('hex');
  const output = path.join(dataDir, 'localization/zh-rTW.json');
  try {
    const pack = JSON.parse(fs.readFileSync(output, 'utf8')) as LocalizationPack;
    if (pack.version === 1 && pack.inputHash === inputHash && pack.scopes && pack.trees && pack.terms
      && typeof pack.formatterSource === 'string' && typeof pack.itemFormatterSource === 'string'
      && Array.isArray(pack.itemTemplates) && pack.summary) return { path: output, pack, cached: true };
  } catch { /* Generate an absent or incompatible pack, never use it silently. */ }
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const temp = fs.mkdtempSync(path.join(path.dirname(output), '.compile-'));
  try {
    const manifest = path.join(temp, 'manifest.json');
    const catalogPath = path.join(temp, 'catalog.json');
    fs.writeFileSync(manifest, JSON.stringify({
      scopes: scopes.map(file => path.relative(pobSrc, file).replace(/\.lua$/, '')),
      trees: trees.map(file => ({ version: path.basename(path.dirname(file)), path: path.relative(pobSrc, file) })),
    }));
    const child = spawnSync(path.join(repoRoot, 'scripts/run_headless.sh'),
      ['engine/export_localization.lua', manifest, catalogPath], { cwd: repoRoot, encoding: 'utf8', timeout: 120000 });
    if (child.error || child.status !== 0) throw new Error(`Localization schema export failed: ${child.error?.message || child.stderr}`);
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as Catalog;
    const index = new DescriptorTemplateIndex();
    const translator = new TranslatorService(dictionaryDir);
    for (const filename of ['statDescriptions.csv', 'tree_sd.csv', 'GUI.csv']) {
      const file = path.join(dictionaryDir, filename);
      if (!fs.existsSync(file)) continue;
      for (const [source, target] of parseTwoColumnCsv(fs.readFileSync(file, 'utf8'))) {
        // Reuse validation for unsafe/unbound placeholders and direction reversals.
        const validation = new TranslationIndex();
        validation.add(source, target);
        if (validation.rejected.some(reason => reason.reason !== 'unsupported-placeholder-format')) continue;
        index.add(source, target, filename, filename === 'GUI.csv' ? -1 : 0);
      }
    }
    // Concrete examples only bind to an ACTUAL upstream descriptor template.
    // They can no longer invent its stat ID, parameter position or value limits.
    for (const entry of translator.getInferenceEvidence()) {
      index.add(entry.source, entry.target, 'concrete-examples', -2);
    }
    const pack: LocalizationPack = {
      version: 1, inputHash, createdAt: new Date().toISOString(), formatterSource: fs.readFileSync(formatter, 'utf8'),
      scopes: {}, trees: {}, terms: {}, itemTemplates: [],
      itemFormatterSource: fs.readFileSync(path.join(pobSrc, 'Modules/ItemTools.lua'), 'utf8'),
      summary: { branches: 0, translatedBranches: 0, inferredBindings: 0, scopes: catalog.scopes.length, itemTemplates: 0 },
    };
    const missing: Array<{ module: string; stats: string[]; branch: number; text: string }> = [];
    for (const scope of catalog.scopes) {
      const translated: LocalizationPack['scopes'][string] = {};
      for (const descriptor of scope.descriptors) {
        const branches: LocalizationPack['scopes'][string][string]['branches'] = {};
        descriptor.branches.forEach((branch, i) => {
          pack.summary.branches++;
          const binding = index.bind(branch.text);
          if (!binding || binding.text === branch.text) {
            missing.push({ module: scope.module, stats: descriptor.stats, branch: i + 1, text: branch.text });
            return;
          }
          branches[String(i + 1)] = { original: branch, text: binding.text, origin: binding.origin };
          pack.summary.translatedBranches++;
          if (binding.origin === 'concrete-examples') pack.summary.inferredBindings++;
        });
        if (Object.keys(branches).length) translated[String(descriptor.index)] = { stats: descriptor.stats, branches };
      }
      pack.scopes[scope.module] = translated;
    }
    for (const [source, rule] of Object.entries(catalog.itemSchemas)) {
      let argument = 0;
      const template = source.replace(/#/g, () => `{${argument++}}`);
      const binding = index.bind(template, { formattedArguments: true });
      if (binding && binding.text !== template) {
        pack.itemTemplates.push({ source, rule, text: binding.text, origin: binding.origin });
      }
    }
    pack.summary.itemTemplates = pack.itemTemplates.length;
    for (const tree of catalog.trees) {
      const nodes: LocalizationPack['trees'][string] = {};
      for (const node of tree.nodes) {
        const nameCn = translator.translatePassiveName(node.name);
        const statsCn = node.stats.map(text => translator.translateStatLine(text) || text);
        if (nameCn || statsCn.some((text, i) => text !== node.stats[i])) {
          nodes[String(node.id)] = { sourceName: node.name, sourceStats: node.stats, nameCn, statsCn };
        }
        if (nameCn) pack.terms[node.name] = nameCn;
      }
      pack.trees[tree.version] = nodes;
    }
    for (const term of catalog.terms || []) {
      const translated = translator.translateGemName(term) ?? translator.translateItemName(term)
        ?? translator.translatePassiveName(term) ?? translator.translateStatLine(term);
      if (translated && translated !== term) pack.terms[term] = translated;
    }
    fs.writeFileSync(path.join(temp, 'pack.json'), JSON.stringify(pack));
    fs.writeFileSync(path.join(path.dirname(output), 'report.json'), JSON.stringify({ inputHash, summary: pack.summary, missing }, null, 2));
    fs.renameSync(path.join(temp, 'pack.json'), output);
    return { path: output, pack, cached: false };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
