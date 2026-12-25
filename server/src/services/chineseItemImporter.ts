import fs from 'node:fs';
import path from 'node:path';
import type { ItemImportLinePreview, ItemImportPreview } from '../../../shared/types.js';
import { cleanGameText } from '../../../shared/localization.js';
import { translationOutputKey } from './translationIndex.js';
import { parseTwoColumnCsv } from './translator.js';

export interface ChineseItemImporterOptions {
  i18nDir: string;
  pobUniquesDir?: string;
  localizationPackPath?: string;
}

export type ChineseItemConversionResult = ItemImportPreview;

interface ReverseCandidate {
  pattern: RegExp;
  indices: number[];
  english: string;
  priority: number;
  specificity: number;
}

interface UniqueSpec {
  name: string;
  baseName: string;
  grantedSkills: string[];
  modSkeletons: Set<string>;
}

const CJK_RE = /[\u3400-\u9fff]/;
const TOKENS = /([+-]?)\{(\d+)\}|[+-]?\d+(?:\.\d+)?/g;
const NUMBER = '[+-]?\\d+(?:\\.\\d+)?';
const UNSIGNED = '\\d+(?:\\.\\d+)?';
const INLINE_ROLL_RANGE_RE = /(?<=\d)\(\s*[+-]?\d+(?:\.\d+)?\s*[-–—]\s*[+-]?\d+(?:\.\d+)?\s*\)/g;
const UNSCALABLE_SUFFIX_RE = /\s*[—–-]\s*(?:無法變動的值|无法变动的值|Unscalable Value)\s*$/i;

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Common Simplified -> Traditional Chinese single-character fallback for PoE2 item text. */
const S2T_CHAR_MAP: Record<string, string> = {
  种: '種', 类: '類', 传: '傳', 级: '級', 护: '護', 闪: '閃', 伤: '傷', 转: '轉',
  换: '換', 为: '為', 击: '擊', 贡: '貢', 献: '獻', 点: '點', 无: '無', 变: '變',
  动: '動', 赋: '賦', 词: '詞', 缀: '綴', 质: '質', 项: '項', 链: '鍊', 带: '帶',
  头: '頭', 药: '藥', 剂: '劑', 宝: '寶', 挡: '擋', 机: '機', 率: '率', 数: '數',
  减: '減', 范: '範', 围: '圍', 续: '續', 时: '時', 间: '間', 装: '裝', 备: '備',
  栏: '欄', 满: '滿', 圣: '聖', 复: '複', 制: '製', 鉴: '鑑', 亵: '褻', 渎: '瀆',
  艺: '藝', 强: '強', 细: '細', 权: '權', 长: '長', 单: '單', 双: '雙', 锤: '錘',
  剑: '劍', 蓝: '藍', 铸: '鑄', 电: '電', 浑: '渾', 气: '氣', 灵: '靈', 异: '異',
  状: '狀', 态: '態', 诅: '詛', 环: '環', 唤: '喚', 图: '圖', 腾: '騰', 铁: '鐵',
  钢: '鋼', 银: '銀', 铜: '銅', 锋: '鋒', 锐: '銳', 战: '戰', 猎: '獵', 龙: '龍',
  凤: '鳳', 额: '額', 获: '獲', 达: '達', 总: '總', 频: '頻', 对: '對', 敌: '敵',
  标: '標', 记: '記', 叠: '疊', 层: '層', 当: '當', 处: '處', 于: '於', 远: '遠',
  连: '連', 锁: '鎖', 弹: '彈', 区: '區', 隐: '隱', 贫: '貧', 窃: '竊', 净: '淨',
};

function toTraditionalApprox(text: string): string {
  let out = '';
  for (const ch of text) {
    out += S2T_CHAR_MAP[ch] ?? ch;
  }
  return out;
}

function normalizePunctuation(text: string): string {
  return cleanGameText(text)
    .replace(/：/g, ':')
    .replace(/，/g, ',')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/％/g, '%')
    .replace(/＋/g, '+')
    .replace(/[－–—]/g, '-')
    .replace(/\u3000/g, ' ')
    .trim();
}

function normalizeZhModKey(text: string): string {
  return translationOutputKey(normalizePunctuation(text)).toLowerCase();
}

function normalizeZhNameKey(text: string): string {
  return normalizePunctuation(text).replace(/\s+/g, '').toLowerCase();
}

function cleanEnglishOutput(en: string): string {
  return cleanGameText(en)
    .replace(/\[[^\]|]+\|([^\]]+)\]/g, '$1')
    .replace(/\[([^\]]+)\]/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function englishModSkeleton(en: string): string {
  return cleanEnglishOutput(en)
    .replace(/\{[^}]+\}/g, '')
    .replace(/\([+-]?\d+(?:\.\d+)?-[+-]?\d+(?:\.\d+)?\)/g, '#')
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const RARITY_ZH_TO_EN: Record<string, string> = {
  傳奇: 'Unique',
  传奇: 'Unique',
  暗金: 'Unique',
  稀有: 'Rare',
  魔法: 'Magic',
  普通: 'Normal',
  通貨: 'Currency',
  通货: 'Currency',
  寶石: 'Gem',
  宝石: 'Gem',
  遺產: 'Relic',
  遗产: 'Relic',
};

const ITEM_CLASS_ZH_TO_EN: Record<string, string> = {
  手套: 'Gloves',
  頭盔: 'Helmets',
  头盔: 'Helmets',
  胸甲: 'Body Armours',
  身體護甲: 'Body Armours',
  身体护甲: 'Body Armours',
  鞋子: 'Boots',
  長靴: 'Boots',
  长靴: 'Boots',
  靴子: 'Boots',
  腰帶: 'Belts',
  腰带: 'Belts',
  戒指: 'Rings',
  項鍊: 'Amulets',
  项链: 'Amulets',
  護身符: 'Amulets',
  护身符: 'Amulets',
  盾: 'Shields',
  盾牌: 'Shields',
  輕盾: 'Bucklers',
  轻盾: 'Bucklers',
  法器: 'Foci',
  箭袋: 'Quivers',
  弓: 'Bows',
  十字弓: 'Crossbows',
  弩: 'Crossbows',
  法杖: 'Wands',
  長杖: 'Staves',
  长杖: 'Staves',
  權杖: 'Sceptres',
  权杖: 'Sceptres',
  細杖: 'Quarterstaves',
  细杖: 'Quarterstaves',
  單手錘: 'One Hand Maces',
  单手锤: 'One Hand Maces',
  雙手錘: 'Two Hand Maces',
  双手锤: 'Two Hand Maces',
  單手劍: 'One Hand Swords',
  单手剑: 'One Hand Swords',
  雙手劍: 'Two Hand Swords',
  双手剑: 'Two Hand Swords',
  單手斧: 'One Hand Axes',
  单手斧: 'One Hand Axes',
  雙手斧: 'Two Hand Axes',
  双手斧: 'Two Hand Axes',
  匕首: 'Daggers',
  爪: 'Claws',
  長矛: 'Spears',
  长矛: 'Spears',
  鏈錘: 'Flails',
  链锤: 'Flails',
  魔符: 'Talismans',
  珠寶: 'Jewels',
  珠宝: 'Jewels',
  生命藥劑: 'Life Flasks',
  生命药剂: 'Life Flasks',
  魔力藥劑: 'Mana Flasks',
  魔力药剂: 'Mana Flasks',
  藥劑: 'Utility Flasks',
  药剂: 'Utility Flasks',
  護符: 'Charms',
  护符: 'Charms',
  符文: 'Socketable',
  靈魂核心: 'Socketable',
  灵魂核心: 'Socketable',
};

const PROPERTY_KEY_ZH_TO_EN: Record<string, string> = {
  護甲值: 'Armour',
  護甲: 'Armour',
  护甲值: 'Armour',
  护甲: 'Armour',
  閃避值: 'Evasion Rating',
  閃避: 'Evasion Rating',
  闪避值: 'Evasion Rating',
  闪避: 'Evasion Rating',
  能量護盾: 'Energy Shield',
  能量护盾: 'Energy Shield',
  格擋機率: 'Block chance',
  格挡几率: 'Block chance',
  精魂: 'Spirit',
  品質: 'Quality',
  品质: 'Quality',
  物品等級: 'Item Level',
  物品等级: 'Item Level',
  需求等級: 'Requires Level',
  需求等级: 'Requires Level',
  等級: 'Level',
  等级: 'Level',
  力量: 'Str',
  敏捷: 'Dex',
  智慧: 'Int',
  物理傷害: 'Physical Damage',
  物理伤害: 'Physical Damage',
  元素傷害: 'Elemental Damage',
  元素伤害: 'Elemental Damage',
  火焰傷害: 'Fire Damage',
  火焰伤害: 'Fire Damage',
  冰冷傷害: 'Cold Damage',
  冰冷伤害: 'Cold Damage',
  閃電傷害: 'Lightning Damage',
  闪电伤害: 'Lightning Damage',
  混沌傷害: 'Chaos Damage',
  混沌伤害: 'Chaos Damage',
  暴擊機率: 'Critical Hit Chance',
  暴击几率: 'Critical Hit Chance',
  攻擊暴擊率: 'Critical Hit Chance',
  攻击暴击率: 'Critical Hit Chance',
  每秒攻擊次數: 'Attacks per Second',
  每秒攻击次数: 'Attacks per Second',
  裝填時間: 'Reload Time',
  装填时间: 'Reload Time',
  武器範圍: 'Weapon Range',
  武器范围: 'Weapon Range',
  插槽: 'Sockets',
  護符欄位: 'Charm Slots',
  护符栏位: 'Charm Slots',
  限制: 'Limited to',
  範圍: 'Radius',
  范围: 'Radius',
  符文: 'Rune',
};

const STATUS_LINE_ZH_TO_EN: Record<string, string> = {
  已腐化: 'Corrupted',
  已污染: 'Corrupted',
  腐化: 'Corrupted',
  雙重腐化: 'Twice Corrupted',
  双重腐化: 'Twice Corrupted',
  已複製: 'Mirrored',
  已镜像: 'Mirrored',
  未鑑定: 'Unidentified',
  未鉴定: 'Unidentified',
  已聖化: 'Sanctified',
  已圣化: 'Sanctified',
};

const MOD_SUFFIX_MAP: Array<[RegExp, string]> = [
  [/\s*\((?:固定|基底|implicit)\)\s*$/i, ' (implicit)'],
  [/\s*\((?:附魔|enchant)\)\s*$/i, ' (enchant)'],
  [/\s*\((?:符文|rune)\)\s*$/i, ' (rune)'],
  [/\s*\((?:破裂|fractured)\)\s*$/i, ' (fractured)'],
  [/\s*\((?:褻瀆|亵渎|desecrated)\)\s*$/i, ' (desecrated)'],
  [/\s*\((?:工藝|工艺|crafted)\)\s*$/i, ' (crafted)'],
];

/** Quick check whether pasted item text contains Chinese game copy markers. */
export function isChineseItemText(rawText: string): boolean {
  if (!CJK_RE.test(rawText)) return false;
  return (
    /(?:物品種類|物品类别|稀有度|物品等級|物品等级|需求|賦予技能|赋予技能)\s*[:：]/.test(rawText) ||
    rawText
      .split(/\r?\n/)
      .slice(0, 6)
      .some((line) => CJK_RE.test(line))
  );
}

class ReverseModIndex {
  private readonly exact = new Map<string, Array<{ english: string; priority: number }>>();
  private readonly templates = new Map<string, ReverseCandidate[]>();

  add(englishRaw: string, chineseRaw: string, basePriority: number): void {
    const english = cleanEnglishOutput(englishRaw);
    const zh = normalizeZhModKey(chineseRaw);
    if (!english || !zh || !CJK_RE.test(zh)) return;

    // Slight penalty for link-stripped English variants so native plain entries win ties.
    const hasLinks = /\[[^\]\n]+\]/.test(englishRaw);
    const priority = hasLinks ? basePriority - 0.15 : basePriority;

    const zhPlaceholders = [...zh.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1]));
    const enPlaceholders = new Set([...english.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])));

    if (zhPlaceholders.length === 0 && enPlaceholders.size === 0) {
      const list = this.exact.get(zh) ?? [];
      if (!list.some((item) => item.english === english && item.priority >= priority)) {
        list.push({ english, priority });
        list.sort((a, b) => b.priority - a.priority);
        this.exact.set(zh, list);
      }
      return;
    }

    // Require every placeholder in English target to be captured from Chinese source.
    const zhPlaceholderSet = new Set(zhPlaceholders);
    for (const idx of enPlaceholders) {
      if (!zhPlaceholderSet.has(idx)) return;
    }
    if (/[{}]/.test(zh.replace(/\{\d+\}/g, '')) || /[{}]/.test(english.replace(/\{\d+\}/g, ''))) {
      return;
    }
    if (/\}\{|\}\d|\d\{/.test(zh)) return;

    let pattern = '^';
    let pos = 0;
    let specificity = 0;
    const indices: number[] = [];
    for (const match of zh.matchAll(TOKENS)) {
      pattern += escapeRegex(zh.slice(pos, match.index));
      if (match[2] !== undefined) {
        const sign = match[1];
        pattern += sign === '+' ? `\\+?(${UNSIGNED})` : sign === '-' ? `-(${UNSIGNED})` : `(${NUMBER})`;
        indices.push(Number(match[2]));
        if (sign) specificity += 1;
      } else {
        pattern += escapeRegex(match[0]);
        specificity += 2;
      }
      pos = match.index! + match[0].length;
    }
    pattern += escapeRegex(zh.slice(pos)) + '$';

    const bucketKey = zh.replace(TOKENS, '#');
    const bucket = this.templates.get(bucketKey) ?? [];
    if (!bucket.some((c) => c.pattern.source === pattern && c.english === english)) {
      bucket.push({
        pattern: new RegExp(pattern),
        indices,
        english,
        priority,
        specificity,
      });
      bucket.sort((a, b) => b.priority - a.priority || b.specificity - a.specificity);
      this.templates.set(bucketKey, bucket);
    }
  }

  private lookupNormalized(normZh: string, uniqueSpec?: UniqueSpec): string | undefined {
    const exactMatches = this.exact.get(normZh);
    if (exactMatches && exactMatches.length > 0) {
      if (uniqueSpec) {
        const uniqueHit = exactMatches.find((m) =>
          uniqueSpec.modSkeletons.has(englishModSkeleton(m.english)),
        );
        if (uniqueHit) return uniqueHit.english;
      }
      return exactMatches[0].english;
    }

    const bucketKey = normZh.replace(TOKENS, '#');
    const candidates = this.templates.get(bucketKey);
    if (!candidates || candidates.length === 0) return undefined;

    const matched: Array<{ rendered: string; priority: number; specificity: number }> = [];
    for (const candidate of candidates) {
      const m = candidate.pattern.exec(normZh);
      if (!m) continue;
      const values = new Map<number, string>();
      let consistent = true;
      for (let i = 0; i < candidate.indices.length; i++) {
        const idx = candidate.indices[i];
        const val = m[i + 1];
        const prev = values.get(idx);
        if (prev !== undefined && prev !== val) {
          consistent = false;
          break;
        }
        values.set(idx, val);
      }
      if (!consistent) continue;

      let rendered = candidate.english.replace(/([+-]?)\{(\d+)\}/g, (_full, sign: string, rawIdx: string) => {
        const val = values.get(Number(rawIdx)) ?? '';
        if (sign === '+' && val.startsWith('+')) return val;
        if (sign === '-' && val.startsWith('-')) return val;
        return `${sign}${val}`;
      });
      rendered = rendered.replace(/\+\+/g, '+').replace(/--/g, '-');
      matched.push({ rendered, priority: candidate.priority, specificity: candidate.specificity });
    }

    if (matched.length === 0) return undefined;

    if (uniqueSpec) {
      const uniqueHit = matched.find((m) =>
        uniqueSpec.modSkeletons.has(englishModSkeleton(m.rendered)),
      );
      if (uniqueHit) return uniqueHit.rendered;
    }

    matched.sort((a, b) => b.priority - a.priority || b.specificity - a.specificity);
    return matched[0].rendered;
  }

  translate(zhLine: string, uniqueSpec?: UniqueSpec): string | undefined {
    const direct = this.lookupNormalized(normalizeZhModKey(zhLine), uniqueSpec);
    if (direct) return direct;

    const trad = toTraditionalApprox(zhLine);
    if (trad !== zhLine) {
      const tradMatch = this.lookupNormalized(normalizeZhModKey(trad), uniqueSpec);
      if (tradMatch) return tradMatch;
    }

    // Retry toggling leading '+' when Chinese game text includes '+' on unsigned templates or vice versa
    const trimmed = normalizePunctuation(zhLine);
    if (trimmed.startsWith('+')) {
      const withoutPlus = this.lookupNormalized(normalizeZhModKey(trimmed.slice(1)), uniqueSpec);
      if (withoutPlus) {
        return withoutPlus.startsWith('+') ? withoutPlus : `+${withoutPlus}`;
      }
    }

    return undefined;
  }
}

export class ChineseItemImporter {
  private loaded = false;
  private readonly i18nDir: string;
  private readonly pobUniquesDir?: string;
  private readonly localizationPackPath?: string;

  private readonly baseZhToEn = new Map<string, string>();
  private readonly baseEntriesSorted: Array<{ zh: string; en: string }> = [];
  private readonly uniqueZhToEn = new Map<string, string>();
  private readonly gemZhToEn = new Map<string, string>();
  private readonly reverseMods = new ReverseModIndex();
  private readonly uniqueSpecs = new Map<string, UniqueSpec>();

  constructor(options: ChineseItemImporterOptions) {
    this.i18nDir = path.resolve(options.i18nDir);
    this.pobUniquesDir = options.pobUniquesDir ? path.resolve(options.pobUniquesDir) : undefined;
    this.localizationPackPath = options.localizationPackPath
      ? path.resolve(options.localizationPackPath)
      : undefined;
  }

  private loadCsvFile(filename: string, onRow: (en: string, zh: string) => void): void {
    const filePath = path.join(this.i18nDir, filename);
    if (!fs.existsSync(filePath)) return;
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const [en, zh] of parseTwoColumnCsv(content)) {
        onRow(en, zh);
      }
    } catch {
      // Ignore unreadable file cleanly
    }
  }

  private loadPobUniques(): void {
    if (!this.pobUniquesDir || !fs.existsSync(this.pobUniquesDir)) return;
    try {
      const files = fs.readdirSync(this.pobUniquesDir).filter((f) => f.endsWith('.lua'));
      for (const file of files) {
        const content = fs.readFileSync(path.join(this.pobUniquesDir, file), 'utf8');
        const blockRe = /\[\[([\s\S]*?)\]\]/g;
        for (const match of content.matchAll(blockRe)) {
          const lines = match[1]
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length < 2) continue;
          const name = lines[0];
          const baseName = lines[1];
          const grantedSkills: string[] = [];
          const modSkeletons = new Set<string>();
          for (let i = 2; i < lines.length; i++) {
            const stripped = lines[i].replace(/^(\{[^}]*\})+/g, '').trim();
            const grantMatch = /^Grants Skill:\s*Level\s+(?:\([^)]+\)|\d+)\s+(.+)$/i.exec(stripped);
            if (grantMatch) {
              const skillName = grantMatch[1].trim();
              if (!grantedSkills.includes(skillName)) grantedSkills.push(skillName);
            } else if (
              !/^(?:Version|Variant|Base Variant|Implicits|Requires|LevelReq|League|Source|Has Alt Variant|Selected )/i.test(
                stripped,
              )
            ) {
              modSkeletons.add(englishModSkeleton(stripped));
            }
          }
          const key = name.toLowerCase();
          const existing = this.uniqueSpecs.get(key);
          if (existing) {
            for (const g of grantedSkills) {
              if (!existing.grantedSkills.includes(g)) existing.grantedSkills.push(g);
            }
            for (const s of modSkeletons) existing.modSkeletons.add(s);
          } else {
            this.uniqueSpecs.set(key, { name, baseName, grantedSkills, modSkeletons });
          }
        }
      }
    } catch {
      // Non-fatal if PoB Uniques folder is unavailable
    }
  }

  private loadCompiledItemTemplates(): void {
    if (!this.localizationPackPath || !fs.existsSync(this.localizationPackPath)) return;
    try {
      const raw = fs.readFileSync(this.localizationPackPath, 'utf8');
      const pack = JSON.parse(raw) as {
        items?: { templates?: Record<string, { text?: string; source?: string }> };
      };
      const templates = pack.items?.templates;
      if (!templates || typeof templates !== 'object') return;
      for (const [sourceKey, entry] of Object.entries(templates)) {
        if (!entry || typeof entry.text !== 'string') continue;
        // Convert PoB item schema placeholder syntax `{0}`, `{0:+d}`, `{1}` to plain `{n}`
        const en = (entry.source || sourceKey).replace(/\{(\d)(?::(\+?)d)?\}/g, (_m, idx: string, plus: string) =>
          `${plus || ''}{${idx}}`,
        );
        const zh = entry.text.replace(/\{(\d)(?::(\+?)d)?\}/g, (_m, idx: string, plus: string) =>
          `${plus || ''}{${idx}}`,
        );
        this.reverseMods.add(en, zh, 3);
      }
    } catch {
      // Optional accelerator; CSV dictionaries still work standalone
    }
  }

  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    this.loadPobUniques();
    this.loadCompiledItemTemplates();

    if (!fs.existsSync(this.i18nDir)) return;

    const addMapEntry = (map: Map<string, string>, en: string, zh: string) => {
      const cleanEn = cleanEnglishOutput(en);
      const key = normalizeZhNameKey(zh);
      if (!cleanEn || !key || !CJK_RE.test(key)) return;
      if (!map.has(key)) {
        map.set(key, cleanEn);
      }
    };

    // 1. Unique names
    this.loadCsvFile('Uniques.txt.csv', (en, zh) => {
      addMapEntry(this.uniqueZhToEn, en, zh);
    });

    // 2. Item base types
    for (const file of [
      'Items_Armour.txt.csv',
      'Items_Weapons.txt.csv',
      'Items_Accessories.txt.csv',
      'Items_Jewels.txt.csv',
      'Items_Flasks.txt.csv',
      'Flask_tag.csv',
    ]) {
      this.loadCsvFile(file, (en, zh) => {
        addMapEntry(this.baseZhToEn, en, zh);
        // Some uniques also appear inside Armour/Weapons CSVs
        if (!this.uniqueZhToEn.has(normalizeZhNameKey(zh))) {
          addMapEntry(this.uniqueZhToEn, en, zh);
        }
      });
    }

    for (const [zh, en] of this.baseZhToEn.entries()) {
      this.baseEntriesSorted.push({ zh, en });
    }
    this.baseEntriesSorted.sort((a, b) => b.zh.length - a.zh.length);

    // 3. Gems / granted skills
    for (const file of ['Items_Gems.txt.csv', 'Gems_data.txt.csv', 'GUI.csv']) {
      this.loadCsvFile(file, (en, zh) => {
        if (en.length <= 60 && !en.includes('{')) {
          addMapEntry(this.gemZhToEn, en, zh);
        }
      });
    }

    // 4. Reverse modifier templates
    this.loadCsvFile('statDescriptions.csv', (en, zh) => {
      this.reverseMods.add(en, zh, 2);
    });
    this.loadCsvFile('tree_sd.csv', (en, zh) => {
      this.reverseMods.add(en, zh, 1.2);
    });
    this.loadCsvFile('Z.csv', (en, zh) => {
      this.reverseMods.add(en, zh, 0.8);
    });
  }

  private lookupName(map: Map<string, string>, zh: string): string | undefined {
    const key = normalizeZhNameKey(zh);
    const direct = map.get(key);
    if (direct) return direct;
    const trad = normalizeZhNameKey(toTraditionalApprox(zh));
    return map.get(trad);
  }

  private translateBaseLine(line: string, rarityEn: string): string {
    const clean = normalizePunctuation(line);
    if (!CJK_RE.test(clean)) return clean;

    const superiorMatch = /^(?:精良的|优质的)\s*(.+)$/.exec(clean);
    if (superiorMatch) {
      const inner = this.lookupName(this.baseZhToEn, superiorMatch[1]);
      if (inner) return `Superior ${inner}`;
    }

    const direct = this.lookupName(this.baseZhToEn, clean);
    if (direct) return direct;

    // Magic / Normal items with prefixes/suffixes: find longest known base name inside line
    if (rarityEn === 'Magic' || rarityEn === 'Normal') {
      const norm = normalizeZhNameKey(toTraditionalApprox(clean));
      for (const entry of this.baseEntriesSorted) {
        if (entry.zh.length >= 2 && norm.includes(entry.zh)) {
          return entry.en;
        }
      }
    }

    return clean;
  }

  private translateRequiresLine(val: string): string {
    let out = normalizePunctuation(val);
    out = out
      .replace(/\(未滿足\)/g, '(unmet)')
      .replace(/\(未满足\)/g, '(unmet)')
      .replace(/(?:等級|等级)\s*(\d+)/g, 'Level $1')
      .replace(/(\d+(?:\s*\(unmet\))?)\s*(?:力量)/g, '$1 Str')
      .replace(/(\d+(?:\s*\(unmet\))?)\s*(?:敏捷)/g, '$1 Dex')
      .replace(/(\d+(?:\s*\(unmet\))?)\s*(?:智慧)/g, '$1 Int');
    return `Requires: ${out}`;
  }

  private translateGrantsSkillLine(val: string, uniqueSpec?: UniqueSpec): string | undefined {
    const clean = normalizePunctuation(val);
    const match = /^(?:等級|等级|Level)\s*(\d+)\s+(.+)$/i.exec(clean);
    if (!match) return undefined;
    const level = match[1];
    const rawSkill = match[2].trim();
    if (!CJK_RE.test(rawSkill)) {
      return `Grants Skill: Level ${level} ${rawSkill}`;
    }

    // 1. Direct gem/skill dictionary lookup
    const mapped = this.lookupName(this.gemZhToEn, rawSkill);
    if (mapped) {
      return `Grants Skill: Level ${level} ${mapped}`;
    }

    // 2. Fallback to PoB's Unique definition granted skill when unambiguous
    if (uniqueSpec && uniqueSpec.grantedSkills.length === 1) {
      return `Grants Skill: Level ${level} ${uniqueSpec.grantedSkills[0]}`;
    }

    return undefined;
  }

  private translatePropertyValue(val: string): string {
    return normalizePunctuation(val)
      .replace(/\((?:強化|强化|augmented)\)/gi, '(augmented)')
      .replace(/\((?:未滿足|未满足|unmet)\)/gi, '(unmet)')
      .replace(/(?:火焰|火)/g, 'Fire')
      .replace(/(?:冰冷|冰)/g, 'Cold')
      .replace(/(?:閃電|闪电|電|电)/g, 'Lightning')
      .replace(/(?:混沌)/g, 'Chaos')
      .replace(/(?:秒)/g, 's');
  }

  private translateModLine(
    rawLine: string,
    affixTag: string,
    uniqueSpec?: UniqueSpec,
  ): string | undefined {
    let line = normalizePunctuation(rawLine);

    // Strip Ctrl+Alt+C unscalable value annotations and inline (min-max) roll ranges
    line = line.replace(UNSCALABLE_SUFFIX_RE, '').trim();
    line = line.replace(INLINE_ROLL_RANGE_RE, '');

    let explicitSuffix = '';
    for (const [re, suffix] of MOD_SUFFIX_MAP) {
      if (re.test(line)) {
        explicitSuffix = suffix;
        line = line.replace(re, '').trim();
        break;
      }
    }
    const finalSuffix = explicitSuffix || affixTag;

    if (!CJK_RE.test(line)) {
      return `${line}${finalSuffix}`;
    }

    const translated = this.reverseMods.translate(line, uniqueSpec);
    if (translated) {
      return `${translated}${finalSuffix}`;
    }

    return undefined;
  }

  convert(rawText: string): ChineseItemConversionResult {
    const normalizedInput = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    const rawLinesAll = normalizedInput ? normalizedInput.split('\n') : [];

    if (!isChineseItemText(normalizedInput)) {
      return {
        englishText: normalizedInput,
        wasChinese: false,
        baseRecognized: true,
        untranslatedLines: [],
        lines: rawLinesAll.map((line, idx) => ({
          lineNumber: idx + 1,
          original: line,
          translated: line,
          status: 'passthrough' as const,
        })),
      };
    }

    this.ensureLoaded();

    // Group input lines into sections separated by `--------`, preserving original 1-based line numbers
    type NumberedLine = { lineNumber: number; text: string };
    const rawSections: NumberedLine[][] = [];
    const linePreviews = new Map<number, ItemImportLinePreview>();
    let currentSection: NumberedLine[] = [];

    for (let i = 0; i < rawLinesAll.length; i++) {
      const lineNumber = i + 1;
      const trimmed = rawLinesAll[i].trim();
      if (!trimmed) {
        linePreviews.set(lineNumber, {
          lineNumber,
          original: rawLinesAll[i],
          status: 'ignored',
        });
        continue;
      }
      if (/^-{4,}$/.test(trimmed)) {
        linePreviews.set(lineNumber, {
          lineNumber,
          original: rawLinesAll[i],
          translated: '--------',
          status: 'ignored',
        });
        if (currentSection.length > 0) {
          rawSections.push(currentSection);
          currentSection = [];
        }
        continue;
      }
      currentSection.push({ lineNumber, text: trimmed });
    }
    if (currentSection.length > 0) {
      rawSections.push(currentSection);
    }

    if (rawSections.length === 0) {
      return {
        englishText: normalizedInput,
        wasChinese: true,
        baseRecognized: false,
        untranslatedLines: [],
        lines: [],
      };
    }

    const outSections: string[][] = [];
    const untranslatedLines: string[] = [];

    // --- Section 0: Header (Item Class, Rarity, Name, Base) ---
    let rarityEn = 'Rare';
    let uniqueNameEn: string | undefined;
    let uniqueSpec: UniqueSpec | undefined;
    let baseRecognized = true;

    const headerIn = rawSections[0];
    const headerOut: string[] = [];
    const nameLines: NumberedLine[] = [];

    for (const entry of headerIn) {
      const line = normalizePunctuation(entry.text);
      const classMatch = /^(?:物品種類|物品类别|Item Class)\s*:\s*(.+)$/i.exec(line);
      if (classMatch) {
        const rawClass = classMatch[1].trim();
        const enClass =
          ITEM_CLASS_ZH_TO_EN[rawClass] ??
          ITEM_CLASS_ZH_TO_EN[toTraditionalApprox(rawClass)] ??
          rawClass;
        const translated = `Item Class: ${enClass}`;
        headerOut.push(translated);
        linePreviews.set(entry.lineNumber, {
          lineNumber: entry.lineNumber,
          original: entry.text,
          translated,
          status: CJK_RE.test(enClass) ? 'untranslated' : 'translated',
          ...(CJK_RE.test(enClass) ? { reason: '未识别物品种类' } : {}),
        });
        if (CJK_RE.test(enClass)) untranslatedLines.push(entry.text);
        continue;
      }

      const rarityMatch = /^(?:稀有度|Rarity)\s*:\s*(.+)$/i.exec(line);
      if (rarityMatch) {
        const rawRarity = rarityMatch[1].trim();
        rarityEn =
          RARITY_ZH_TO_EN[rawRarity] ??
          RARITY_ZH_TO_EN[toTraditionalApprox(rawRarity)] ??
          rawRarity;
        const translated = `Rarity: ${rarityEn}`;
        headerOut.push(translated);
        linePreviews.set(entry.lineNumber, {
          lineNumber: entry.lineNumber,
          original: entry.text,
          translated,
          status: CJK_RE.test(rarityEn) ? 'untranslated' : 'translated',
          ...(CJK_RE.test(rarityEn) ? { reason: '未识别稀有度' } : {}),
        });
        if (CJK_RE.test(rarityEn)) untranslatedLines.push(entry.text);
        continue;
      }

      nameLines.push(entry);
    }

    if (nameLines.length >= 2 && (rarityEn === 'Unique' || rarityEn === 'Relic')) {
      const enUnique = this.lookupName(this.uniqueZhToEn, nameLines[0].text);
      const enBaseRaw = this.translateBaseLine(nameLines[1].text, rarityEn);
      uniqueNameEn = enUnique;
      if (enUnique) {
        uniqueSpec = this.uniqueSpecs.get(enUnique.toLowerCase());
      }
      const finalUnique = enUnique ?? nameLines[0].text;
      const finalBase = uniqueSpec?.baseName && CJK_RE.test(enBaseRaw) ? uniqueSpec.baseName : enBaseRaw;
      headerOut.push(finalUnique);
      headerOut.push(finalBase);

      linePreviews.set(nameLines[0].lineNumber, {
        lineNumber: nameLines[0].lineNumber,
        original: nameLines[0].text,
        translated: finalUnique,
        status: enUnique || !CJK_RE.test(nameLines[0].text) ? 'translated' : 'passthrough',
      });
      if (CJK_RE.test(finalBase)) {
        baseRecognized = false;
        untranslatedLines.push(nameLines[1].text);
        linePreviews.set(nameLines[1].lineNumber, {
          lineNumber: nameLines[1].lineNumber,
          original: nameLines[1].text,
          status: 'untranslated',
          reason: '未识别装备底材',
        });
      } else {
        linePreviews.set(nameLines[1].lineNumber, {
          lineNumber: nameLines[1].lineNumber,
          original: nameLines[1].text,
          translated: finalBase,
          status: 'translated',
        });
      }
    } else if (nameLines.length >= 2 && rarityEn === 'Rare') {
      const enBase = this.translateBaseLine(nameLines[1].text, rarityEn);
      headerOut.push(nameLines[0].text);
      headerOut.push(enBase);

      linePreviews.set(nameLines[0].lineNumber, {
        lineNumber: nameLines[0].lineNumber,
        original: nameLines[0].text,
        translated: nameLines[0].text,
        status: 'passthrough',
      });
      if (CJK_RE.test(enBase)) {
        baseRecognized = false;
        untranslatedLines.push(nameLines[1].text);
        linePreviews.set(nameLines[1].lineNumber, {
          lineNumber: nameLines[1].lineNumber,
          original: nameLines[1].text,
          status: 'untranslated',
          reason: '未识别装备底材',
        });
      } else {
        linePreviews.set(nameLines[1].lineNumber, {
          lineNumber: nameLines[1].lineNumber,
          original: nameLines[1].text,
          translated: enBase,
          status: 'translated',
        });
      }
    } else if (nameLines.length === 1) {
      const enBase = this.translateBaseLine(nameLines[0].text, rarityEn);
      headerOut.push(enBase);
      if (CJK_RE.test(enBase)) {
        baseRecognized = false;
        untranslatedLines.push(nameLines[0].text);
        linePreviews.set(nameLines[0].lineNumber, {
          lineNumber: nameLines[0].lineNumber,
          original: nameLines[0].text,
          status: 'untranslated',
          reason: '未识别装备底材',
        });
      } else {
        linePreviews.set(nameLines[0].lineNumber, {
          lineNumber: nameLines[0].lineNumber,
          original: nameLines[0].text,
          translated: enBase,
          status: 'translated',
        });
      }
    } else {
      for (const nl of nameLines) {
        headerOut.push(nl.text);
        linePreviews.set(nl.lineNumber, {
          lineNumber: nl.lineNumber,
          original: nl.text,
          translated: nl.text,
          status: 'passthrough',
        });
      }
    }

    outSections.push(headerOut);

    // --- Remaining Sections ---
    let seenExplicitMods = false;

    for (let s = 1; s < rawSections.length; s++) {
      const sec = rawSections[s];
      const secOut: string[] = [];
      let currentAffixTag = '';
      let secHasMod = false;
      let secHasSpec = false;
      const secUntranslated: Array<{ entry: NumberedLine; reason: string }> = [];

      for (const entry of sec) {
        const rawLine = entry.text;
        const line = normalizePunctuation(rawLine);

        // Skip Chinese reminder prose wrapped in parens (not mod suffix)
        if (/^\(.*\)$/.test(line) && CJK_RE.test(line)) {
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            status: 'ignored',
          });
          continue;
        }

        // Handle Ctrl+Alt+C `{ ... }` affix metadata lines
        if (/^\{.*\}$/.test(line)) {
          if (/(?:固定詞綴|固定词缀|Implicit)/i.test(line)) {
            currentAffixTag = ' (implicit)';
          } else if (/(?:附魔|Enchant)/i.test(line)) {
            currentAffixTag = ' (enchant)';
          } else if (/(?:符文|Rune)/i.test(line)) {
            currentAffixTag = ' (rune)';
          } else if (/(?:破裂|Fractured)/i.test(line)) {
            currentAffixTag = ' (fractured)';
          } else if (/(?:褻瀆|亵渎|Desecrated)/i.test(line)) {
            currentAffixTag = ' (desecrated)';
          } else if (/(?:工藝|工艺|Crafted)/i.test(line)) {
            currentAffixTag = ' (crafted)';
          } else {
            currentAffixTag = '';
          }
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            status: 'ignored',
          });
          continue;
        }

        // Exact status lines (Corrupted, Mirrored, Unidentified, etc.)
        const statusEn =
          STATUS_LINE_ZH_TO_EN[line] ?? STATUS_LINE_ZH_TO_EN[toTraditionalApprox(line)];
        if (statusEn) {
          secOut.push(statusEn);
          secHasSpec = true;
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            translated: statusEn,
            status: 'translated',
          });
          continue;
        }

        // Multi-line "Requirements:" header
        if (/^(?:需求|Requirements)\s*:\s*$/i.test(line)) {
          secOut.push('Requirements:');
          secHasSpec = true;
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            translated: 'Requirements:',
            status: 'translated',
          });
          continue;
        }

        // Single-line "Requires: Level 33, 24 Str, 24 Int"
        const reqMatch = /^(?:需求|Requires)\s*:\s*(.+)$/i.exec(line);
        if (reqMatch) {
          const translated = this.translateRequiresLine(reqMatch[1]);
          secOut.push(translated);
          secHasSpec = true;
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            translated,
            status: 'translated',
          });
          continue;
        }

        // Granted skill line: "賦予技能: 等級 15 冰炎"
        const grantMatch = /^(?:賦予技能|赋予技能|Grants Skill)\s*:\s*(.+)$/i.exec(line);
        if (grantMatch) {
          const translatedGrant = this.translateGrantsSkillLine(grantMatch[1], uniqueSpec);
          if (translatedGrant) {
            secOut.push(translatedGrant);
            secHasSpec = true;
            linePreviews.set(entry.lineNumber, {
              lineNumber: entry.lineNumber,
              original: rawLine,
              translated: translatedGrant,
              status: 'translated',
            });
          } else {
            secUntranslated.push({ entry, reason: '未识别赋予技能' });
          }
          continue;
        }

        // Key: Value property lines (Armour, ES, Quality, Item Level, Weapon Damage, etc.)
        const kvMatch = /^([^:]+?)\s*:\s*(.+)$/.exec(line);
        if (kvMatch) {
          const rawKey = kvMatch[1].trim();
          const rawVal = kvMatch[2].trim();
          const enKey =
            PROPERTY_KEY_ZH_TO_EN[rawKey] ?? PROPERTY_KEY_ZH_TO_EN[toTraditionalApprox(rawKey)];
          if (enKey) {
            const translated = `${enKey}: ${this.translatePropertyValue(rawVal)}`;
            secOut.push(translated);
            secHasSpec = true;
            linePreviews.set(entry.lineNumber, {
              lineNumber: entry.lineNumber,
              original: rawLine,
              translated,
              status: 'translated',
            });
            continue;
          }
        }

        // Modifier line
        const translatedMod = this.translateModLine(rawLine, currentAffixTag, uniqueSpec);
        if (translatedMod) {
          secOut.push(translatedMod);
          secHasMod = true;
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: rawLine,
            translated: translatedMod,
            status: CJK_RE.test(rawLine) ? 'translated' : 'passthrough',
          });
        } else {
          secUntranslated.push({ entry, reason: '词典未收录该词缀' });
        }
      }

      // Unique flavour text detection: final section after explicit mods with only untranslated prose
      const isLastSection = s === rawSections.length - 1;
      const isUniqueFlavourSection =
        (rarityEn === 'Unique' || rarityEn === 'Relic' || Boolean(uniqueNameEn)) &&
        seenExplicitMods &&
        isLastSection &&
        secOut.length === 0 &&
        secUntranslated.length > 0;

      if (isUniqueFlavourSection) {
        for (const { entry } of secUntranslated) {
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: entry.text,
            status: 'ignored',
          });
        }
        continue;
      }

      if (secHasMod) {
        seenExplicitMods = true;
      }
      if (secUntranslated.length > 0) {
        for (const { entry, reason } of secUntranslated) {
          untranslatedLines.push(entry.text);
          linePreviews.set(entry.lineNumber, {
            lineNumber: entry.lineNumber,
            original: entry.text,
            status: 'untranslated',
            reason,
          });
          if (!CJK_RE.test(entry.text)) secOut.push(entry.text);
        }
      }
      if (secOut.length > 0 && (secHasMod || secHasSpec || !secUntranslated.length)) {
        outSections.push(secOut);
      }
    }

    const lines: ItemImportLinePreview[] = [];
    for (let i = 1; i <= rawLinesAll.length; i++) {
      lines.push(
        linePreviews.get(i) ?? {
          lineNumber: i,
          original: rawLinesAll[i - 1],
          status: 'ignored',
        },
      );
    }

    return {
      englishText: outSections.map((sec) => sec.join('\n')).join('\n--------\n'),
      wasChinese: true,
      baseRecognized,
      untranslatedLines,
      lines,
    };
  }
}
