import fs from 'node:fs';
import path from 'node:path';
import type {
  BuildState,
  GemCatalogEntry,
  ItemInfo,
  ItemModifierDetail,
  PassiveTreeData,
  SupportGemOption,
} from '../../../shared/types.js';

import { cleanGameText, translationKey } from '../../../shared/localization.js';
import { TranslationIndex } from './translationIndex.js';
import { inferNumericTranslations, type InferredNumericTranslation } from './numericTranslationVariants.js';

// PoB adds display labels that are not standalone keys in the upstream CSV.
// Keep their terminology tied to a verifiable existing zh-rTW sentence. If the
// evidence changes/disappears after a data update, retain the original label.
const DISPLAY_LABEL_GLOSSARY = [{
  source: 'Bonded:',
  target: '羈絆:',
  evidenceSource: 'Gain the benefits of Bonded modifiers on Runes and Idols',
  evidenceTarget: '獲得符文和魔偶上的羈絆詞綴',
}];

const BUILTIN_CLASS_CN: Record<string, string> = {
  Sorceress: '魔巫',
  Warrior: '戰士',
  Ranger: '遊俠',
  Witch: '女巫',
  Mercenary: '傭兵',
  Monk: '武僧',
  Huntress: '女獵手',
  Druid: '德魯伊',
  Duelist: '決鬥者',
  Shadow: '暗影刺客',
  Templar: '聖堂武僧',
  Marauder: '野蠻人',
  Scion: '貴族',
  Stormweaver: '風暴編織者',
  Chronomancer: '時空術士',
  Titan: '泰坦',
  Warbringer: '戰爭使者',
  'Smith of Kitava': '奇塔弗鐵匠',
  Deadeye: '銳眼',
  Pathfinder: '追獵者',
  Infernalist: '獄火師',
  'Blood Mage': '血法師',
  Lich: '巫妖',
  Witchhunter: '獵巫人',
  'Gemling Legionnaire': '古靈使徒',
  Tactician: '戰術家',
  Invoker: '祈求者',
  'Acolyte of Chayula': '夏烏拉侍僧',
  Amazon: '亞馬遜',
  Ritualist: '儀式師',
};

const BUILTIN_TAG_CN: Record<string, string> = {
  attack: '攻擊',
  spell: '法術',
  melee: '近戰',
  projectile: '投射物',
  aoe: '範圍效果',
  area: '範圍效果',
  fire: '火焰',
  cold: '冰冷',
  lightning: '閃電',
  chaos: '混沌',
  physical: '物理',
  elemental: '元素',
  minion: '召喚物',
  totem: '圖騰',
  curse: '詛咒',
  aura: '光環',
  herald: '捷',
  channelling: '引導',
  channeling: '引導',
  duration: '持續時間',
  trigger: '觸發',
  meta: '元技能',
  buff: '增益',
  debuff: '減益',
  movement: '移動',
  travel: '移動',
  guard: '防衛',
  warcry: '戰吼',
  strike: '打擊',
  slam: '猛擊',
  nova: '新星',
  orb: '法球',
  hazard: '危險區域',
  mark: '印記',
  persistent: '持續',
  support: '輔助',
  spirit: '精魂',
  payoff: '爆發',
  bow: '弓',
  crossbow: '十字弓',
  quarterstaff: '長杖',
  mace: '錘',
  staff: '法杖',
  wand: '法杖',
  spear: '長矛',
  dagger: '匕首',
  claw: '爪',
  sword: '劍',
  axe: '斧',
  shield: '盾牌',
  shapeshift: '變形',
  companion: '夥伴',
  lightning_damage: '閃電傷害',
  fire_damage: '火焰傷害',
  cold_damage: '冰冷傷害',
  chaos_damage: '混沌傷害',
  physical_damage: '物理傷害',
};

/**
 * Minimal RFC 4180 two-column CSV parser supporting quoted fields, escaped quotes, and multiline values.
 */
export function parseTwoColumnCsv(content: string): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const text = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const len = text.length;
  let i = 0;

  const readField = (): string => {
    if (i < len && text[i] === '"') {
      i++; // skip opening quote
      let out = '';
      while (i < len) {
        const ch = text[i];
        if (ch === '"') {
          if (i + 1 < len && text[i + 1] === '"') {
            out += '"';
            i += 2;
          } else {
            i++; // skip closing quote
            break;
          }
        } else {
          out += ch;
          i++;
        }
      }
      return out;
    }
    const start = i;
    while (i < len && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') {
      i++;
    }
    return text.slice(start, i);
  };

  while (i < len) {
    // skip empty line endings
    while (i < len && (text[i] === '\r' || text[i] === '\n')) {
      i++;
    }
    if (i >= len) break;

    const col1 = readField();
    let col2 = '';
    if (i < len && text[i] === ',') {
      i++;
      col2 = readField();
    }
    // advance to end of line
    while (i < len && text[i] !== '\n') {
      i++;
    }
    if (i < len && text[i] === '\n') {
      i++;
    }

    const k = col1.trim();
    const v = col2.trim();
    if (k && v) {
      rows.push([k, v]);
    }
  }
  return rows;
}

export class TranslatorService {
  private readonly i18nDir: string;
  private loaded = false;

  private readonly passiveNames = new TranslationIndex();
  private readonly gemNames = new TranslationIndex();
  private readonly gemCnToEn: Array<{ en: string; cnLower: string }> = [];
  private readonly gemTags = new TranslationIndex();
  private readonly itemNames = new TranslationIndex();
  private readonly stats = new TranslationIndex();
  private readonly general = new TranslationIndex();
  private readonly nameFallback = new TranslationIndex();
  private readonly gemTierBases = new Map<string, Set<string>>();
  private readonly translatedStats = new Map<string, string | undefined>();
  private readonly inferredStats = new TranslationIndex();
  private readonly displayLabels = new TranslationIndex();
  private inferredExamples: InferredNumericTranslation[] = [];

  constructor(i18nDir: string) {
    this.i18nDir = path.resolve(i18nDir);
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
      // Ignore unreadable translation file cleanly
    }
  }

  ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;

    if (!fs.existsSync(this.i18nDir)) {
      return;
    }

    // 1. Passive node names & class/ascendancy names
    for (const file of ['tree_dn.csv', 'passiveTree.csv']) {
      this.loadCsvFile(file, (en, zh) => {
        this.passiveNames.add(en, zh);
        this.nameFallback.add(en, zh);
      });
    }

    // Concrete stat variants also supply conservative numeric-template evidence.
    const statRows: Array<[string, string]> = [];
    const addStat = (en: string, zh: string) => {
      this.stats.add(en, zh);
      statRows.push([en, zh]);
    };
    this.loadCsvFile('tree_sd.csv', addStat);

    // 3. Gems & supports
    for (const file of ['Items_Gems.txt.csv', 'Gems_data.txt.csv', 'Items_Gems.csv', 'Gems_data.csv']) {
      this.loadCsvFile(file, (en, zh) => {
        this.gemNames.add(en, zh);
        this.nameFallback.add(en, zh);
        this.gemCnToEn.push({ en, cnLower: zh.toLowerCase() });
        // Infer an unranked name only when all supplied ranks agree on its stem.
        const englishTier = /^(.*?)\s+(I|II|III|IV|V)$/.exec(en);
        const chineseTier = /^(.*?)\s+(I|II|III|IV|V)$/.exec(zh);
        if (englishTier && chineseTier && englishTier[2] === chineseTier[2]) {
          const key = translationKey(englishTier[1]);
          const stems = this.gemTierBases.get(key) ?? new Set<string>();
          stems.add(chineseTier[1]);
          this.gemTierBases.set(key, stems);
        }
      });
    }

    // 4. Gem tags
    this.loadCsvFile('Gems_tag.csv', (en, zh) => {
      this.gemTags.add(en, zh);
    });

    // 5. Items (Uniques + Bases)
    for (const file of [
      'Uniques.txt.csv',
      'Items_Weapons.txt.csv',
      'Items_Armour.txt.csv',
      'Items_Accessories.txt.csv',
      'Items_Jewels.txt.csv',
      'Items_Flasks.txt.csv',
    ]) {
      this.loadCsvFile(file, (en, zh) => {
        this.itemNames.add(en, zh);
        this.nameFallback.add(en, zh);
      });
    }

    // All three domains use the same full-string/template matching engine.
    this.loadCsvFile('statDescriptions.csv', addStat);
    this.loadCsvFile('GUI.csv', (en, zh) => this.general.add(en, zh));
    this.inferredExamples = inferNumericTranslations(statRows);
    for (const entry of this.inferredExamples) this.inferredStats.add(entry.source, entry.target);
    for (const label of DISPLAY_LABEL_GLOSSARY) {
      if (this.stats.translate(label.evidenceSource) === label.evidenceTarget) {
        this.displayLabels.add(label.source, label.target);
      }
    }
  }

  translateClassName(name: string): string | undefined {
    this.ensureLoaded();
    const trimmed = name.trim();
    if (!trimmed || trimmed === 'None') return undefined;
    return this.passiveNames.translate(trimmed) ?? this.general.translate(trimmed) ?? BUILTIN_CLASS_CN[trimmed];
  }

  translatePassiveName(name: string): string | undefined {
    this.ensureLoaded();
    const trimmed = name.trim();
    if (!trimmed) return undefined;
    return this.passiveNames.translate(trimmed) ?? this.general.translate(trimmed);
  }

  translateStatLine(line: string): string | undefined {
    this.ensureLoaded();
    if (this.translatedStats.has(line)) return this.translatedStats.get(line);
    const result = this.matchStatLine(line);
    if (this.translatedStats.size >= 20000) this.translatedStats.clear();
    this.translatedStats.set(line, result);
    return result;
  }

  private matchStatLine(line: string): string | undefined {
    const resolveTerm = (term: string) => this.gemNames.translate(term)
      ?? this.passiveNames.translate(term) ?? this.itemNames.translate(term) ?? this.general.translate(term);
    const lookup = (text: string) => this.stats.translate(text) ?? this.general.translate(text)
      ?? this.stats.translateWithTerms(text, resolveTerm) ?? this.general.translateWithTerms(text, resolveTerm)
      ?? this.inferredStats.translate(text);
    const translateStructured = (text: string, depth = 0): string | undefined => {
      const full = lookup(text);
      if (full) return full;
      if (depth >= 16) return undefined;
      // PoB display containers (e.g. Bonded:, Grants Skill:) are not part of
      // the underlying stat. Translate each field independently; never drop a
      // condition just because its label is absent from the dictionary.
      const labeled = /^([\p{L}][\p{L}\p{N} '\-]*)([:：])\s+([\s\S]+)$/u.exec(text);
      if (labeled) {
        const label = lookup(labeled[1] + ':') ?? lookup(labeled[1]) ?? this.displayLabels.translate(labeled[1] + ':');
        const body = translateStructured(labeled[3], depth + 1);
        if (label || body) {
          const displayLabel = label ? label.replace(/[:：]\s*$/, '') : labeled[1];
          return `${displayLabel}${labeled[2]} ${body || labeled[3]}`;
        }
      }
      // PoB's granted-skill descriptor contains a level and a dictionary name,
      // rather than an opaque sentence. Keep unknown names untouched.
      const leveled = /^Level\s+(\d+)\s+(.+)$/i.exec(text);
      if (leveled) {
        const label = lookup('Level:');
        const name = this.translateGemName(leveled[2]);
        if (label || name) return `${label ? label.replace(/[:：]\s*$/, '') : 'Level'} ${leveled[1]} ${name || leveled[2]}`;
      }
      const term = resolveTerm(text);
      if (term) return term;
      // Prefer a full multiline match. Only then fall back to individual lines.
      const lines = text.split('\n');
      if (lines.length < 2) return undefined;
      let changed = false;
      const translated = lines.map(part => {
        const result = translateStructured(part, depth + 1);
        if (result) changed = true;
        return result || part;
      });
      return changed ? translated.join('\n') : undefined;
    };
    return translateStructured(cleanGameText(line));
  }

  getDiagnostics() {
    this.ensureLoaded();
    return Object.fromEntries(Object.entries({
      stats: this.stats, inferredStats: this.inferredStats, general: this.general, gems: this.gemNames,
      items: this.itemNames, passives: this.passiveNames,
    }).map(([domain, index]) => [domain, index.diagnostics]));
  }

  getInferenceEvidence(): InferredNumericTranslation[] {
    this.ensureLoaded();
    return this.inferredExamples;
  }

  translateGemName(name: string): string | undefined {
    this.ensureLoaded();
    const trimmed = cleanGameText(name);
    if (!trimmed) return undefined;

    const exact = this.gemNames.translate(trimmed) ?? this.general.translate(trimmed);
    if (exact) return exact;

    // Handle PoE2 support gem suffixes like "Arcane Tempo Support" or "Controlled Destruction II"
    const romanMatch = /^(.+?)\s+(I|II|III|IV|V)$/.exec(trimmed);
    if (romanMatch) {
      const baseCn = this.translateGemName(romanMatch[1]);
      if (baseCn) return `${baseCn} ${romanMatch[2]}`;
    }

    const withoutSupport = trimmed.replace(/\s+Support$/i, '');
    if (withoutSupport !== trimmed) {
      const baseCn = this.translateGemName(withoutSupport);
      if (baseCn) return `${baseCn}（輔助）`;
    }

    const tierBases = this.gemTierBases.get(translationKey(trimmed));
    if (tierBases?.size === 1) return [...tierBases][0];
    return this.nameFallback.translate(trimmed);
  }

  translateGemTag(tag: string): string | undefined {
    this.ensureLoaded();
    const trimmed = tag.trim();
    if (!trimmed) return undefined;
    const lower = trimmed.toLowerCase();
    return (
      this.gemTags.translate(lower) ??
      this.gemTags.translate(lower.replace(/_/g, ' ')) ??
      this.gemTags.translate(lower.replace(/\s+/g, '_')) ??
      BUILTIN_TAG_CN[lower]
    );
  }

  translateItemName(name: string): string | undefined {
    this.ensureLoaded();
    const trimmed = name.trim();
    if (!trimmed) return undefined;

    const exact = this.itemNames.translate(trimmed) ?? this.general.translate(trimmed);
    if (exact) return exact;

    // PoB sometimes combines "Unique/Rare Name, Base Name"
    if (trimmed.includes(',')) {
      const parts = trimmed.split(',').map((p) => p.trim());
      if (parts.length === 2) {
        const left = this.itemNames.translate(parts[0]) ?? this.general.translate(parts[0]);
        const right = this.itemNames.translate(parts[1]) ?? this.general.translate(parts[1]);
        if (left && right) return `${left} · ${right}`;
        if (left) return left;
        if (right) return `${parts[0]} · ${right}`;
      }
    }

    return undefined;
  }

  searchEnglishGemsByChinese(query: string): Set<string> {
    this.ensureLoaded();
    const q = query.trim().toLowerCase();
    const hits = new Set<string>();
    if (!q) return hits;
    for (const entry of this.gemCnToEn) {
      if (entry.cnLower.includes(q)) {
        hits.add(entry.en.toLowerCase());
      }
    }
    return hits;
  }

  enrichTree(tree: PassiveTreeData): PassiveTreeData {
    this.ensureLoaded();
    return {
      ...tree,
      classes: tree.classes.map((cls) => ({
        ...cls,
        ...(this.translateClassName(cls.name) ? { nameCn: this.translateClassName(cls.name) } : {}),
        ascendancies: cls.ascendancies.map((asc) => ({
          ...asc,
          ...(this.translateClassName(asc.name)
            ? { nameCn: this.translateClassName(asc.name) }
            : {}),
        })),
      })),
      nodes: tree.nodes.map((node) => {
        const nameCn = node.nameCn ?? this.translatePassiveName(node.name);
        const ascendancyNameCn = node.ascendancyName
          ? this.translateClassName(node.ascendancyName)
          : undefined;
        const statsCn = node.statsCn ?? this.enrichModList(node.stats);
        return {
          ...node,
          ...(nameCn ? { nameCn } : {}),
          ...(ascendancyNameCn ? { ascendancyNameCn } : {}),
          ...(statsCn ? { statsCn } : {}),
        };
      }),
    };
  }

  private enrichModList(mods: string[]): string[] | undefined {
    if (!mods || mods.length === 0) return undefined;
    let anyTranslated = false;
    const out = mods.map((m) => {
      const cn = this.translateStatLine(m);
      if (cn) {
        anyTranslated = true;
        return cn;
      }
      return m;
    });
    return anyTranslated ? out : undefined;
  }

  private itemModTranslations(lines: string[], details?: ItemModifierDetail[]): string[] | undefined {
    const localized = lines.map((line, index) => {
      const detail = details?.[index];
      if (detail?.text === line && detail.translatedBody) {
        const label = this.general.translate('Bonded:') ?? this.displayLabels.translate('Bonded:') ?? 'Bonded:';
        return detail.bonded ? `${label} ${detail.translatedBody}` : detail.translatedBody;
      }
      return this.translateStatLine(line) || line;
    });
    return localized.some((line, i) => line !== lines[i]) ? localized : undefined;
  }

  enrichItem(item: ItemInfo): ItemInfo {
    this.ensureLoaded();
    const baseNameCn = this.translateItemName(item.baseName);
    const typeCn = item.type ? this.translateStatLine(item.type) : undefined;
    const nameCn =
      this.translateItemName(item.name) ??
      (item.rarity === 'NORMAL' || item.rarity === 'MAGIC' ? baseNameCn : undefined);
    const implicitModsCn = this.itemModTranslations(item.implicitMods, item.modifierDetails?.implicit);
    const explicitModsCn = this.itemModTranslations(item.explicitMods, item.modifierDetails?.explicit);
    const enchantModsCn = this.itemModTranslations(item.enchantMods, item.modifierDetails?.enchant);
    const runeModsCn = this.itemModTranslations(item.runeMods, item.modifierDetails?.rune);
    const enrichDetails = (details: ItemModifierDetail[], translated?: string[]) => details.map((detail, index) => ({
      ...detail,
      displayText: translated?.[index] || detail.text,
      translationSource: (detail.translatedBody ? 'schema' : translated?.[index] && translated[index] !== detail.text ? 'text-fallback' : 'original') as ItemModifierDetail['translationSource'],
    }));
    return {
      ...item,
      ...(nameCn ? { nameCn } : {}),
      ...(baseNameCn ? { baseNameCn } : {}),
      ...(typeCn ? { typeCn } : {}),
      ...(implicitModsCn ? { implicitModsCn } : {}),
      ...(explicitModsCn ? { explicitModsCn } : {}),
      ...(enchantModsCn ? { enchantModsCn } : {}),
      ...(runeModsCn ? { runeModsCn } : {}),
      ...(item.modifierDetails ? { modifierDetails: {
        implicit: enrichDetails(item.modifierDetails.implicit, implicitModsCn),
        explicit: enrichDetails(item.modifierDetails.explicit, explicitModsCn),
        enchant: enrichDetails(item.modifierDetails.enchant, enchantModsCn),
        rune: enrichDetails(item.modifierDetails.rune, runeModsCn),
      } } : {}),
    };
  }

  enrichBuildState(state: BuildState): BuildState {
    this.ensureLoaded();
    const classNameCn = this.translateClassName(state.className);
    const ascendClassNameCn = this.translateClassName(state.ascendClassName);

    const skillGroups = state.skillGroups.map((group) => ({
      ...group,
      gems: group.gems.map((gem) => {
        const nameCn = this.translateGemName(gem.name);
        const tagsCn = gem.tags.map((t) => this.translateGemTag(t) ?? t);
        const descriptionCn = gem.description ? this.translateStatLine(gem.description) : undefined;
        const statTextCn = gem.statText ? this.enrichModList(gem.statText) : undefined;
        return {
          ...gem,
          ...(nameCn ? { nameCn } : {}),
          ...(tagsCn.length > 0 ? { tagsCn } : {}),
          ...(descriptionCn ? { descriptionCn } : {}),
          ...(statTextCn ? { statTextCn } : {}),
          ...(gem.statSections ? { statSections: gem.statSections.map(section => ({
            ...section,
            labelCn: this.translateGemName(section.label) ?? this.translateGemTag(section.label) ?? this.translateStatLine(section.label),
            linesCn: this.enrichModList(section.lines),
            // Only unchanged English output is eligible for the compatibility
            // fallback. Never send a compiled Chinese rendering through matching.
            ...(section.displayLines ? { displayLines: section.displayLines.map(line =>
              section.lines.includes(line) ? this.translateStatLine(line) || line : line) } : {}),
          })) } : {}),
        };
      }),
    }));

    const equippedItems: Record<string, ItemInfo> = {};
    for (const [slot, item] of Object.entries(state.equippedItems)) {
      equippedItems[slot] = this.enrichItem(item);
    }

    const itemPool = state.itemPool.map((item) => this.enrichItem(item));

    return {
      ...state,
      ...(classNameCn ? { classNameCn } : {}),
      ...(ascendClassNameCn ? { ascendClassNameCn } : {}),
      skillGroups,
      equippedItems,
      itemPool,
    };
  }

  enrichGemCatalog(entries: GemCatalogEntry[]): GemCatalogEntry[] {
    this.ensureLoaded();
    return entries.map((entry) => {
      const nameCn = this.translateGemName(entry.name);
      const tagsCn = entry.tags.map((t) => this.translateGemTag(t) ?? t);
      return {
        ...entry,
        ...(nameCn ? { nameCn } : {}),
        ...(tagsCn.length > 0 ? { tagsCn } : {}),
      };
    });
  }

  enrichSupportOptions(options: SupportGemOption[]): SupportGemOption[] {
    this.ensureLoaded();
    return options.map((opt) => {
      const nameCn = this.translateGemName(opt.name);
      let statTextCn = opt.statTextCn;
      if (statTextCn && statTextCn.length > 0) {
        statTextCn = statTextCn.map((line) =>
          opt.statText.includes(line) ? (this.translateStatLine(line) || line) : line,
        );
      } else if (opt.statText.length > 0) {
        statTextCn = this.enrichModList(opt.statText);
      }
      return {
        ...opt,
        ...(nameCn ? { nameCn } : {}),
        ...(statTextCn && statTextCn.length > 0 ? { statTextCn } : {}),
      };
    });
  }
}
