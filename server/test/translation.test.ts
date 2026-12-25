import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TranslationIndex } from '../src/services/translationIndex.js';
import { TranslatorService, parseTwoColumnCsv } from '../src/services/translator.js';
import { cleanGameText, localizedLines, localizedText } from '../../shared/localization.js';
import type { BuildState, ItemInfo, PassiveTreeData } from '../../shared/types.js';

describe('shared translation contract', () => {
  it('removes exactly six color digits without losing text or numbers', () => {
    for (const prefix of ['Adds', 'Deals', 'Fire', '+142', '120%', '0.15', '-30']) {
      assert.equal(cleanGameText(`^x88AAFF${prefix}^7`), prefix);
    }
  });

  it('matches formatting variations, not different meanings', () => {
    const index = new TranslationIndex();
    index.add('Deals {0} to {1} [ChaosDamage|Chaos Damage]', '造成{0}至{1}[ChaosDamage|混沌傷害]');
    assert.equal(index.translate('^x88AAFFDeals 33 to\n61 Chaos Damage'), '造成33至61混沌傷害');
    assert.equal(index.translate('Deals 33 to 61 Fire Damage'), undefined);
    index.add("Player's Skill has {0}% increased effect", '技能效果增加{0}%');
    assert.equal(index.translate('Player’s Skill has 30 % increased effect'), '技能效果增加30%');
    assert.equal(index.translate("Player's Skill has 30% reduced effect"), undefined);
  });

  it('preserves fixed numbers, decimals, signs, reordered and repeated arguments', () => {
    const index = new TranslationIndex();
    index.add('Gain {0}% for 2 seconds', '持續2秒，獲得{0}%');
    assert.equal(index.translate('Gain 12.5% for 2 seconds'), '持續2秒，獲得12.5%');
    assert.equal(index.translate('Gain 12.5% for 3 seconds'), undefined);
    index.add('Add {1} to {0}', '{0}至{1}');
    assert.equal(index.translate('Add 3 to 9'), '9至3');
    index.add('{0} Life and {0} Mana', '{0}生命與魔力');
    assert.equal(index.translate('10 Life and 10 Mana'), '10生命與魔力');
    assert.equal(index.translate('10 Life and 11 Mana'), undefined);
    index.add('+{0} to Life', '生命+{0}');
    assert.equal(index.translate('+25 to Life'), '生命+25');
    assert.equal(index.translate('25 to Life'), '生命+25');
    assert.equal(index.translate('-25 to Life'), undefined);
    index.add('{0} to Mana', '魔力{0}');
    assert.equal(index.translate('-25 to Mana'), '魔力-25');
  });

  it('does not pick arbitrary conflicting translations or leak unbound placeholders', () => {
    const index = new TranslationIndex();
    index.add('One Skill', '技能甲');
    index.add('One Skill', '技能乙');
    assert.equal(index.translate('One Skill'), undefined);
    index.add('Gain {0} Life', '生命{1}');
    assert.equal(index.translate('Gain 10 Life'), undefined);
    assert.equal(index.rejected.length, 1);
    index.add('Gain {0} Mana', '魔力{0}');
    index.add('Gain {0} Mana', '魔力增加{0}');
    assert.equal(index.translate('Gain 10 Mana'), undefined);
    assert.equal(index.translate('Gain 10 Life and other effects'), undefined);
  });

  it('resolves named template arguments only from known complete dictionary terms', () => {
    const index = new TranslationIndex();
    index.add('Allocates {0}', '配置{0}');
    index.add('{0} to Level of all {1} Skills', '{0}至所有{1}技能的等級');
    const terms: Record<string, string> = { spark: '電球', dominion: '統御' };
    assert.equal(index.translateWithTerms('Allocates Dominion', s => terms[s]), '配置統御');
    assert.equal(index.translateWithTerms('+3 to Level of all Spark Skills', s => terms[s]), '+3至所有電球技能的等級');
    assert.equal(index.translateWithTerms('Allocates Unknown', s => terms[s]), undefined);
    assert.equal(index.translateWithTerms('Allocates Dominion and something else', s => terms[s]), undefined);
  });

  it('prefers original entries over link aliases and rejects reversed effect directions', () => {
    const index = new TranslationIndex();
    index.add('{0}% to [Fire|Fire] Resistance', '火焰抗性{0}%');
    index.add('{0}% to Fire Resistance', '{0}%火焰抗性');
    assert.equal(index.translate('+35% to Fire Resistance'), '+35%火焰抗性');
    index.add('Exposure has {0}% increased effect', '曝曬效果減少{0}%');
    assert.equal(index.translate('Exposure has 30% increased effect'), undefined);
    assert.equal(index.rejected.at(-1)?.reason, 'effect-direction-conflict');
  });

  it('handles BOM, multiline CSV and escaped quotation marks', () => {
    assert.deepEqual(parseTwoColumnCsv('\ufeff"Line 1\nLine 2","第一行\n第二行"\r\n"A, ""B""","甲乙"'), [
      ['Line 1\nLine 2', '第一行\n第二行'], ['A, "B"', '甲乙'],
    ]);
  });

  it('uses translation once, with per-field original fallback and no placeholders', () => {
    assert.equal(localizedText('Spark', '電球'), '電球');
    assert.equal(localizedText('Unknown', ''), 'Unknown');
    assert.equal(localizedText('Unknown', '  '), 'Unknown');
    assert.deepEqual(localizedLines(['A', 'B', 'C'], ['甲', '']), ['甲', 'B', 'C']);
  });

  it('preserves compiled renderings even when their line count differs, and keeps Bonded metadata', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2ai-compiled-'));
    try {
      const translator = new TranslatorService(dir);
      const item = { name: 'Fixture', baseName: 'Fixture', rarity: 'RARE', implicitMods: [], explicitMods: [], enchantMods: [],
        runeMods: ['Bonded: 10% increased Damage'], modifierDetails: { implicit: [], explicit: [], enchant: [], rune: [{
          rawText: 'Bonded: 10% increased Damage', text: 'Bonded: 10% increased Damage', bonded: true, conditionMet: false,
          translatedBody: '模板結果10', schema: '#% increased Damage', translationSource: 'schema',
        }] } } as unknown as ItemInfo;
      const state = { className: 'Witch', ascendClassName: '', equippedItems: { Helmet: item }, itemPool: [item],
        skillGroups: [{ gems: [{ name: 'Fixture', tags: [], statSections: [{ label: 'Effect', lines: ['First', 'Second'],
          displayLines: ['完整的模板結果'], descriptors: [{ key: 'scope:1:1', stats: ['stat'], translated: true }] }] }] }],
      } as unknown as BuildState;
      const result = translator.enrichBuildState(state);
      assert.deepEqual(result.skillGroups[0].gems[0].statSections?.[0].displayLines, ['完整的模板結果']);
      assert.deepEqual(result.equippedItems.Helmet.runeModsCn, ['Bonded: 模板結果10']);
      assert.equal(result.equippedItems.Helmet.modifierDetails?.rune[0].conditionMet, false);
      assert.equal(result.equippedItems.Helmet.modifierDetails?.rune[0].translationSource, 'schema');
      assert.equal(item.modifierDetails?.rune[0].displayText, undefined, 'original item metadata is immutable');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('applies the same matching and fallback to gems, items and passive stats', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2ai-i18n-'));
    try {
      fs.writeFileSync(path.join(dir, 'statDescriptions.csv'), '"{0}% increased [Damage]","增加{0}%傷害"\n');
      fs.writeFileSync(path.join(dir, 'Items_Gems.txt.csv'), '"Example I","範例 I"\n"Example II","範例 II"\n');
      fs.writeFileSync(path.join(dir, 'GUI.csv'), '"Supports [Spell|Spells].","輔助法術。"\n');
      const translator = new TranslatorService(dir);
      const lines = ['^x88AAFF15% increased Damage', 'Unknown effect'];
      const item = { name: 'Unknown', baseName: 'Unknown', rarity: 'RARE', implicitMods: lines,
        explicitMods: lines, runeMods: [], enchantMods: [] } as unknown as ItemInfo;
      const state = { className: 'Witch', ascendClassName: '', skillGroups: [{ gems: [{ name: 'Example',
        tags: [], description: 'Supports Spells.', statText: lines }] }],
        equippedItems: { Helmet: item }, itemPool: [item] } as unknown as BuildState;
      const result = translator.enrichBuildState(state);
      const tree = translator.enrichTree({ classes: [], nodes: [{ name: 'Unknown', stats: lines }] } as unknown as PassiveTreeData);
      const expected = ['增加15%傷害', 'Unknown effect'];
      assert.deepEqual(result.skillGroups[0].gems[0].statTextCn, expected);
      assert.equal(result.skillGroups[0].gems[0].descriptionCn, '輔助法術。');
      assert.equal(translator.translateStatLine('15% increased Damage\nUnknown effect'), '增加15%傷害\nUnknown effect');
      assert.equal(result.skillGroups[0].gems[0].nameCn, '範例');
      assert.deepEqual(result.equippedItems.Helmet.explicitModsCn, expected);
      assert.deepEqual(result.itemPool[0].implicitModsCn, expected);
      assert.deepEqual(tree.nodes[0].statsCn, expected);
      assert.deepEqual(state.skillGroups[0].gems[0].statText, lines, 'original engine data untouched');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

const corpus = fileURLToPath(new URL('../../thirdparty/PoeCharm2/Data/Translate/zh-rTW/', import.meta.url));
it('round-trips every structurally valid bundled CSV pair through the shared matcher', {
  skip: !fs.existsSync(corpus),
}, (t) => {
  let checked = 0;
  let rejected = 0;
  for (const file of fs.readdirSync(corpus).filter(f => f.endsWith('.csv'))) {
    for (const [en, zh] of parseTwoColumnCsv(fs.readFileSync(path.join(corpus, file), 'utf8'))) {
      const index = new TranslationIndex();
      index.add(en, zh);
      if (index.rejected.length) { rejected++; continue; }
      // Distinct decimal values exercise argument ordering; literal numbers stay literal.
      const fill = (text: string) => cleanGameText(text).replace(/\{(\d+)\}/g, (_, i) => `${17 + Number(i)}.25`);
      assert.equal(index.translate(fill(en)), fill(zh), `${file}: ${en}`);
      checked++;
    }
  }
  assert.ok(checked > 10000, `expected substantial corpus, got ${checked}`);
  t.diagnostic(`${checked} dictionary pairs round-tripped; ${rejected} structurally invalid or direction-conflicting pairs rejected.`);
});
