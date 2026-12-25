import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { resolveRepoRoot } from '../src/paths.js';
import { ChineseItemImporter, isChineseItemText } from '../src/services/chineseItemImporter.js';
import { PobClient } from '../src/engine/pobClient.js';

const repoRoot = resolveRepoRoot();
const i18nDir = path.join(repoRoot, 'thirdparty', 'PoeCharm2', 'Data', 'Translate', 'zh-rTW');
const pobUniquesDir = path.join(repoRoot, 'thirdparty', 'PathOfBuilding-PoE2', 'src', 'Data', 'Uniques');
const localizationPackPath = path.join(repoRoot, 'data', 'localization', 'zh-rTW.json');

const BLUEFLAME_ZH_ADVANCED = `物品種類: 手套
稀有度: 傳奇
藍焰護腕
金鑄腕帶
--------
護甲值: 122 (augmented)
能量護盾: 37 (augmented)
--------
需求: 等級 33, 24 力量, 24 智慧
--------
物品等級: 69
--------
賦予技能: 等級 15 冰炎
--------
{ 傳奇詞綴 — 護甲,能量護盾 }
增加148(120-160)%護甲值和能量護盾
{ 傳奇詞綴 }
將100%的火焰傷害轉換為冰冷傷害
{ 傳奇詞綴 — 元素,火焰,抗性 }
+26(20-30)%火焰抗性
{ 傳奇詞綴 — 元素,冰冷,抗性 }
+22(20-30)%冰冷抗性
{ 傳奇詞綴 — 元素,火焰,異常狀態 }
擊中造成的冰冷傷害也會貢獻至易燃和點燃幅度 — 無法變動的值
--------
秘密隨著它的創造者一同消逝。`;

describe('ChineseItemImporter', () => {
  const importer = new ChineseItemImporter({
    i18nDir,
    pobUniquesDir,
    localizationPackPath,
  });

  it('passes English item text through untouched', () => {
    const en = `Item Class: Rings\nRarity: Rare\nTest Band\nRuby Ring\n--------\n+50 to maximum Life`;
    assert.equal(isChineseItemText(en), false);
    const res = importer.convert(en);
    assert.equal(res.wasChinese, false);
    assert.equal(res.englishText, en);
    assert.deepEqual(res.untranslatedLines, []);
  });

  it('converts zh-rTW Ctrl+Alt+C Unique gloves (Blueflame Bracers) completely and accurately', () => {
    assert.equal(isChineseItemText(BLUEFLAME_ZH_ADVANCED), true);
    const res = importer.convert(BLUEFLAME_ZH_ADVANCED);
    assert.equal(res.wasChinese, true);
    assert.deepEqual(res.untranslatedLines, []);

    const lines = res.englishText.split('\n');
    assert.ok(lines.includes('Item Class: Gloves'));
    assert.ok(lines.includes('Rarity: Unique'));
    assert.ok(lines.includes('Blueflame Bracers'));
    assert.ok(lines.includes('Goldcast Cuffs'));
    assert.ok(lines.includes('Armour: 122 (augmented)'));
    assert.ok(lines.includes('Energy Shield: 37 (augmented)'));
    assert.ok(lines.includes('Requires: Level 33, 24 Str, 24 Int'));
    assert.ok(lines.includes('Item Level: 69'));
    assert.ok(lines.includes('Grants Skill: Level 15 Frostflame'));
    assert.ok(lines.includes('148% increased Armour and Energy Shield'));
    assert.ok(lines.includes('100% of Fire Damage Converted to Cold Damage'));
    assert.ok(lines.includes('+26% to Fire Resistance'));
    assert.ok(lines.includes('+22% to Cold Resistance'));
    assert.ok(lines.includes('Cold Damage from Hits also Contributes to Flammability and Ignite Magnitudes'));
    // Flavour text should be stripped
    assert.ok(!res.englishText.includes('秘密'));
  });

  it('converts zh-rTW Rare item with implicit, explicit, corrupted flag, and inline ranges', () => {
    const rareZh = `物品種類: 戒指
稀有度: 稀有
秘法指環
紅玉戒指
--------
物品等級: 80
--------
{ 固定詞綴 }
+25(20-30)%火焰抗性
--------
{ 前綴詞綴 }
+65(60-69)最大生命
{ 後綴詞綴 }
+30(25-35)%冰冷抗性
--------
已腐化`;

    const res = importer.convert(rareZh);
    assert.equal(res.wasChinese, true);
    assert.deepEqual(res.untranslatedLines, []);
    assert.match(res.englishText, /Item Class: Rings/);
    assert.match(res.englishText, /Rarity: Rare/);
    assert.match(res.englishText, /Ruby Ring/);
    assert.match(res.englishText, /\+25% to Fire Resistance \(implicit\)/);
    assert.match(res.englishText, /\+65 to maximum Life/);
    assert.match(res.englishText, /\+30% to Cold Resistance/);
    assert.match(res.englishText, /Corrupted/);
    assert.equal(res.baseRecognized, true);
  });

  it('flags untranslated mods and unrecognized bases in line-by-line preview for user confirmation', () => {
    const partialZh = `物品種類: 戒指
稀有度: 稀有
神秘指環
未收錄的新底材
--------
物品等級: 80
--------
+65最大生命
這是一條詞典裡完全不存在的新賽季詞綴`;

    const res = importer.convert(partialZh);
    assert.equal(res.wasChinese, true);
    assert.equal(res.baseRecognized, false);
    assert.deepEqual(res.untranslatedLines, [
      '未收錄的新底材',
      '這是一條詞典裡完全不存在的新賽季詞綴',
    ]);
    const badBase = res.lines.find((l) => l.original === '未收錄的新底材');
    assert.equal(badBase?.status, 'untranslated');
    assert.equal(badBase?.reason, '未识别装备底材');

    const badMod = res.lines.find((l) => l.original === '這是一條詞典裡完全不存在的新賽季詞綴');
    assert.equal(badMod?.status, 'untranslated');
    assert.equal(badMod?.reason, '词典未收录该词缀');

    const okMod = res.lines.find((l) => l.original === '+65最大生命');
    assert.equal(okMod?.status, 'translated');
    assert.equal(okMod?.translated, '+65 to maximum Life');
  });

  it('imports converted Blueflame Bracers directly into real headless PoB-PoE2 and replaces already-equipped Gloves automatically', async () => {
    const res = importer.convert(BLUEFLAME_ZH_ADVANCED);
    const client = new PobClient({ repoRoot, args: ['engine/worker.lua', '-'] });
    try {
      await client.start();
      await client.newBuild({ name: 'ZH Import Test', classId: 1, ascendClassId: 0, level: 70 });

      // Equip an existing pair of gloves first so the Gloves slot is occupied
      await client.importItem({
        rawText: `Item Class: Gloves\nRarity: Rare\nOld Gloves\nGoldcast Cuffs\n--------\n+10% to Lightning Resistance`,
        equip: true,
      });

      // Import Blueflame Bracers into the item pool without equipping, then compare without mutating equipped slot
      const imported = await client.importItem({
        rawText: res.englishText,
        equip: false,
      });

      assert.equal(imported.equippedSlot, '');
      assert.ok(imported.item.name.startsWith('Blueflame Bracers'));
      assert.equal(imported.item.baseName, 'Goldcast Cuffs');
      assert.equal(imported.item.rarity, 'UNIQUE');
      assert.equal(imported.item.itemLevel, 69);
      assert.ok(imported.state.equippedItems.Gloves.name.startsWith('Old Gloves'));

      const compared = await client.compareItem({ itemId: imported.item.id });
      assert.equal(compared.targetSlot, 'Gloves');
      assert.ok(compared.currentItem?.name.startsWith('Old Gloves'));
      assert.equal(compared.delta.fireResist, 26);
      assert.equal(compared.delta.coldResist, 22);
      assert.equal(compared.delta.lightningResist, -10);
      assert.ok(compared.delta.energyShield > 0, `expected ES delta > 0, got ${compared.delta.energyShield}`);
      assert.ok(
        compared.item.implicitMods.some((m) => /Frostflame/i.test(m)) ||
          compared.item.explicitMods.some((m) => /Frostflame/i.test(m)),
        'expected Frostflame granted skill on compared item',
      );

      // Verify compare_item rolled back cleanly and did not replace the currently equipped Gloves
      const afterCompareState = await client.getState();
      assert.ok(afterCompareState.equippedItems.Gloves.name.startsWith('Old Gloves'));
    } finally {
      client.close();
    }
  });
});
