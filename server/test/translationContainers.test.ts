import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inferNumericTranslations } from '../src/services/numericTranslationVariants.js';
import { TranslationIndex } from '../src/services/translationIndex.js';
import { TranslatorService } from '../src/services/translator.js';

describe('concrete numeric translation evidence', () => {
  it('generalizes only the varying value, preserving fixed constants', () => {
    const entries = inferNumericTranslations([
      ['Gain 5% for 2 seconds', '持續2秒，獲得5%'],
      ['Gain 10% for 2 seconds', '持續2秒，獲得10%'],
    ]);
    assert.equal(entries.length, 1);
    const index = new TranslationIndex();
    index.add(entries[0].source, entries[0].target);
    assert.equal(index.translate('Gain 12% for 2 seconds'), '持續2秒，獲得12%');
    assert.equal(index.translate('Gain 24.5% for 2 seconds'), '持續2秒，獲得24.5%');
    assert.equal(index.translate('Gain 12% for 3 seconds'), undefined);
  });

  it('does not infer from a single example, formatting only, conversions or correlated arguments', () => {
    const rejected: Array<Array<[string, string]>> = [
      [['Gain 10 Life', '獲得10生命']],
      [['Gain 5 Life', '獲得5生命'], ['Gain 5.0 Life', '獲得5.0生命']],
      [['Gain 5 Life for 2 seconds', '獲得5生命，持續2秒'], ['Gain 10 Life for 4 seconds', '獲得10生命，持續4秒']],
      [['Gain 5 Life', '獲得10生命'], ['Gain 10 Life', '獲得20生命']],
      [['Gain 5 Life', '獲得5生命'], ['Gain 10 Life', '失去10生命']],
    ];
    for (const rows of rejected) assert.deepEqual(inferNumericTranslations(rows), []);
  });

  it('retains plus signs without duplicating them', () => {
    const entries = inferNumericTranslations([['+5 Life', '生命+5'], ['+10 Life', '生命+10']]);
    const index = new TranslationIndex();
    index.add(entries[0].source, entries[0].target);
    assert.equal(index.translate('+12 Life'), '生命+12');
    assert.equal(index.translate('-12 Life'), undefined);
  });
});

describe('structured display labels', () => {
  it('does not let an untranslated condition block its translated body or silently drop it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe2ai-labels-'));
    try {
      fs.writeFileSync(path.join(dir, 'statDescriptions.csv'), '"{0}% increased Damage","增加{0}%傷害"\n"Known: 10% increased Damage","完整句子優先"\n');
      fs.writeFileSync(path.join(dir, 'GUI.csv'), '"Known:","標籤:"\n');
      const t = new TranslatorService(dir);
      assert.equal(t.translateStatLine('Bonded: 30% increased Damage'), 'Bonded: 增加30%傷害');
      assert.equal(t.translateStatLine('Other condition: 20% increased Damage'), 'Other condition: 增加20%傷害');
      assert.equal(t.translateStatLine('Known: 10% increased Damage'), '完整句子優先');
      assert.equal(t.translateStatLine('Known: Missing effect'), '標籤: Missing effect');
      assert.equal(t.translateStatLine('Unknown: Missing effect'), undefined);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

const corpus = fileURLToPath(new URL('../../thirdparty/PoeCharm2/Data/Translate/zh-rTW/', import.meta.url));
describe('screenshot equipment regression (real dictionaries)', { skip: !fs.existsSync(corpus) }, () => {
  const translator = new TranslatorService(corpus);
  it('translates Bonded bodies and uses source-backed terminology for the label', () => {
    assert.equal(translator.translateStatLine('Bonded: 30% increased Ignite Magnitude'), '羈絆: 增加30%點燃幅度');
    assert.equal(translator.translateStatLine('Bonded: Archon recovery period expires 30% faster'), '羈絆: 統治者增益效果恢復期加快30%');
  });
  it('uses the 5% and 10% complete sentences for a variable roll without confusing same and different types', () => {
    for (const value of [6, 12, 24, 12.5]) {
      assert.equal(translator.translateStatLine(`Bonded: ${value}% chance when collecting an Elemental Infusion to gain an\nadditional Elemental Infusion of the same type`),
        `羈絆: 拾取元素灌注時，有${value}%機率獲得額外一個同類型的元素灌注`);
    }
    const different = translator.translateStatLine('Bonded: 12% chance when collecting an Elemental Infusion to gain another different Elemental Infusion');
    assert.ok(different?.includes('不同'));
    assert.ok(!different?.includes('同類型'));
  });
  it('translates granted-skill label, level and name separately', () => {
    assert.equal(translator.translateStatLine('Grants Skill: Level 18 Freezing Shards'), '賦予技能: 等級 18 冰凍裂片');
    assert.equal(translator.translateStatLine('Grants Skill: Level 18 Unknown Skill'), '賦予技能: 等級 18 Unknown Skill');
  });
});
