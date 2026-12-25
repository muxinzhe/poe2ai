// Local-only audit: no OAuth calls, external lookups or poe2db scraping.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TranslatorService } from '../server/src/services/translator.js';
import type { BuildState, PassiveTreeData, ItemModifierDetail } from '../shared/types.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const translator = new TranslatorService(path.join(root, 'thirdparty/PoeCharm2/Data/Translate/zh-rTW'));
const base = 'http://127.0.0.1:3001/api';
async function get<T>(route: string): Promise<T> {
  const res = await fetch(base + route);
  if (!res.ok) throw new Error(`Local API ${route}: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

type Totals = { total: number; translated: number };
const totals: Record<string, Totals> = {};
const missing = new Map<string, { kind: string; source: string }>();
const primary = { descriptorBranches: 0, compiledBranches: 0, itemSchemaLines: 0, itemFallbackLines: 0, catalogueNodes: 0 };
const pipelineMismatches: Array<{ kind: string; source: string; expected: string; actual?: string }> = [];
function check(kind: string, source: string, actual: string | undefined, expected: string | undefined) {
  if (!source) return;
  const counts = totals[kind] ??= { total: 0, translated: 0 };
  counts.total++;
  if (actual && actual !== source) counts.translated++;
  else missing.set(`${kind}:${source}`, { kind, source });
  if (expected && actual !== expected) pipelineMismatches.push({ kind, source, expected, actual });
}
function lines(kind: string, original: string[], translated?: string[]) {
  original.forEach((line, index) => check(kind, line, translated?.[index], translator.translateStatLine(line)));
}

function itemLines(original: string[], translated?: string[], details?: ItemModifierDetail[]) {
  original.forEach((line, index) => {
    const detail = details?.[index];
    const compiled = detail?.translationSource === 'schema';
    if (compiled) primary.itemSchemaLines++; else primary.itemFallbackLines++;
    check('itemStats', line, translated?.[index], compiled ? detail?.displayText : translator.translateStatLine(line));
  });
}

const { builds } = await get<{ builds: Array<{ id: string }> }>('/builds');
for (const build of builds) {
  const { state } = await get<{ state: BuildState }>(`/builds/${encodeURIComponent(build.id)}`);
  for (const group of state.skillGroups) for (const gem of group.gems) {
    check('gemNames', gem.name, gem.nameCn, translator.translateGemName(gem.name));
    if (gem.description) check('gemDescriptions', gem.description, gem.descriptionCn, translator.translateStatLine(gem.description));
    lines('legacyGemStats', gem.statText || [], gem.statTextCn);
    for (const section of gem.statSections || []) {
      for (const descriptor of section.descriptors || []) {
        primary.descriptorBranches++;
        if (descriptor.translated) primary.compiledBranches++;
      }
      if (section.descriptors?.length && !section.displayLines) {
        pipelineMismatches.push({ kind: 'descriptorRendering', source: section.scope || gem.name, expected: 'displayLines' });
      }
    }
  }
  for (const item of state.itemPool) {
    check('itemBases', item.baseName, item.baseNameCn, translator.translateItemName(item.baseName));
    const expectedName = translator.translateItemName(item.name)
      ?? (['NORMAL', 'MAGIC'].includes(item.rarity) ? translator.translateItemName(item.baseName) : undefined);
    check('itemNames', item.name, item.nameCn, expectedName);
    check('itemTypes', item.type, item.typeCn, translator.translateStatLine(item.type));
    itemLines(item.explicitMods, item.explicitModsCn, item.modifierDetails?.explicit);
    itemLines(item.implicitMods, item.implicitModsCn, item.modifierDetails?.implicit);
    itemLines(item.runeMods, item.runeModsCn, item.modifierDetails?.rune);
    itemLines(item.enchantMods, item.enchantModsCn, item.modifierDetails?.enchant);
  }
}
const tree = await get<PassiveTreeData>('/tree');
for (const node of tree.nodes) {
  if (node.translationSource === 'catalogue') primary.catalogueNodes++;
  check('passiveNames', node.name, node.nameCn, translator.translatePassiveName(node.name));
  lines('passiveStats', node.stats, node.statsCn);
}
const report = {
  generatedAt: new Date().toISOString(),
  note: 'Coverage and pipeline checks only; not certification of upstream translation semantics.',
  totals, primary, pipelineMismatches,
  untranslated: [...missing.values()],
  dictionaries: translator.getDiagnostics(),
  numericTemplateEvidence: translator.getInferenceEvidence(),
};
const output = path.join(root, 'data/translation-audit.json');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.table(totals);
console.log('Primary rendering coverage:', primary);
console.log(`Pipeline mismatches: ${pipelineMismatches.length}. Full local report: ${output}`);
if (pipelineMismatches.length) process.exitCode = 1;
