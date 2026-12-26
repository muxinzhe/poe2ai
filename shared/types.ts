// Shared contracts between engine/worker.lua, server/, and web/

export interface BuildStatsSummary {
  // Offence
  totalDPS: number;
  combinedDPS: number;
  fullDPS: number;
  averageDamage: number;
  speed: number;
  critChance: number;
  critMultiplier: number;
  hitChance: number;
  bleedDPS: number;
  igniteDPS: number;
  poisonDPS: number;
  // Pools
  life: number;
  lifeUnreserved: number;
  mana: number;
  manaUnreserved: number;
  spirit: number;
  spiritUnreserved: number;
  energyShield: number;
  // Attributes
  str: number;
  dex: number;
  int: number;
  // Defences
  armour: number;
  evasion: number;
  blockChance: number;
  physicalDamageReduction: number;
  fireResist: number;
  coldResist: number;
  lightningResist: number;
  chaosResist: number;
  totalEHP: number;
  physicalMaxHit: number;
  fireMaxHit: number;
  coldMaxHit: number;
  lightningMaxHit: number;
  chaosMaxHit: number;
}

export interface StatDelta {
  combinedDPS: number;
  totalDPS: number;
  life: number;
  energyShield: number;
  mana: number;
  spirit: number;
  armour: number;
  evasion: number;
  fireResist: number;
  coldResist: number;
  lightningResist: number;
  chaosResist: number;
  totalEHP: number;
}

export interface GemReference {
  groupIndex: number;
  gemIndex: number;
}

export interface UpsertGemRequest {
  groupIndex: number;
  /** When omitted, appends a new gem to the socket group; when provided, replaces that gem in-place. */
  gemIndex?: number;
  gemName: string;
  level?: number;
  quality?: number;
}

export interface SupportGemOption {
  id: string;
  name: string;
  nameCn?: string;
  gemFamily?: string;
  tier?: number;
  isLineage?: boolean;
  requiredLevel: number;
  color: 'red' | 'green' | 'blue' | 'white';
  canSupport: boolean;
  dpsDelta: number;
  dpsDeltaPct: number;
  baseDPS: number;
  isCurrent: boolean;
  alreadyInGroup: boolean;
  usedElsewhere: boolean;
  statText: string[];
  statTextCn?: string[];
  iconUrl?: string;
}

export interface CalculationSelection {
  output: GemReference;
  enabledSkills: GemReference[];
}

export interface GemInfo {
  index: number;
  name: string;
  nameCn?: string;
  gemId?: string;
  skillId?: string;
  level: number;
  quality: number;
  enabled: boolean;
  isSupport: boolean;
  /** Generated equipment/passive skills must be removed at their source. */
  removable?: boolean;
  color: 'red' | 'green' | 'blue' | 'white';
  tags: string[];
  tagsCn?: string[];
  description?: string;
  descriptionCn?: string;
  statText?: string[];
  statTextCn?: string[];
  statSections?: Array<{
    label: string;
    labelCn?: string;
    lines: string[];
    linesCn?: string[];
    /** Complete localized rendering; line count need not equal the English text. */
    displayLines?: string[];
    scope?: string;
    stats?: Record<string, number | { min: number; max: number }>;
    descriptors?: Array<{ key: string; stats: string[]; translated: boolean; origin?: string }>;
    packId?: string;
  }>;
  iconUrl?: string;
}

export interface SkillGroupInfo {
  index: number; // 1-based PoB index
  label: string;
  slot?: string;
  enabled: boolean;
  includeInFullDPS: boolean;
  mainActiveSkill: number;
  gems: GemInfo[];
}

export type ItemRarity = 'NORMAL' | 'MAGIC' | 'RARE' | 'UNIQUE' | 'RELIC' | 'UNKNOWN';

export interface ItemModifierDetail {
  rawText: string;
  text: string;
  bonded: boolean;
  sourceType?: string;
  disabled?: boolean;
  /** Only supplied when the item was evaluated in an equipped slot. */
  conditionMet?: boolean;
  translatedBody?: string;
  displayText?: string;
  schema?: string;
  packId?: string;
  translationSource?: 'schema' | 'text-fallback' | 'original';
}

export interface ItemInfo {
  id: number;
  name: string;
  nameCn?: string;
  baseName: string;
  baseNameCn?: string;
  type: string;
  typeCn?: string;
  rarity: ItemRarity;
  slot?: string;
  raw: string;
  implicitMods: string[];
  implicitModsCn?: string[];
  explicitMods: string[];
  explicitModsCn?: string[];
  enchantMods: string[];
  enchantModsCn?: string[];
  runeMods: string[];
  runeModsCn?: string[];
  modifierDetails?: {
    implicit: ItemModifierDetail[];
    explicit: ItemModifierDetail[];
    enchant: ItemModifierDetail[];
    rune: ItemModifierDetail[];
  };
  corrupted: boolean;
  itemLevel?: number;
  quality?: number;
  iconUrl?: string;
}

export interface BuildState {
  buildName: string;
  className: string;
  classNameCn?: string;
  ascendClassName: string;
  ascendClassNameCn?: string;
  classId: number;
  ascendClassId: number;
  level: number;
  treeVersion: string;
  mainSocketGroup: number;
  calculationOutput?: GemReference;
  allocatedNodeIds: number[];
  /** Weapon-set allocation mode for non-global allocated nodes: nodeId -> 1 (Weapon Set 1) or 2 (Weapon Set 2). */
  allocatedNodeModes?: Record<number, number>;
  stats: BuildStatsSummary;
  skillGroups: SkillGroupInfo[];
  equippedItems: Record<string, ItemInfo>; // slotName -> ItemInfo
  itemPool: ItemInfo[];
  /** Native Path of Building <Notes> text stored inside the build XML. */
  notes?: string;
  xml?: string;
}

export interface BuildChangeEvent {
  type: 'build_changed';
  action: 'created' | 'updated' | 'deleted';
  buildId?: string;
  timestamp: string;
}

export interface BuildSourceMeta {
  type: 'manual' | 'poe_oauth' | 'url' | 'code' | 'xml' | 'build_file';
  accountName?: string;
  characterName?: string;
  realm?: string;
  league?: string;
  sourceUrl?: string;
  importedAt: string;
}

export interface StoredBuildMeta {
  id: string;
  name: string;
  className: string;
  ascendClassName: string;
  level: number;
  notes?: string;
  tags: string[];
  source: BuildSourceMeta;
  statsPreview: {
    combinedDPS: number;
    life: number;
    energyShield: number;
    spirit: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface StoredBuildDetail {
  meta: StoredBuildMeta;
  state: BuildState;
  xml: string;
}

// Passive Tree Graph (exported from PoB-PoE2 PassiveTree)
export interface PassiveTreeNode {
  translationSource?: 'catalogue';
  id: number;
  stringId?: string;
  name: string;
  nameCn?: string;
  x: number;
  y: number;
  type: 'normal' | 'notable' | 'keystone' | 'jewel' | 'ascendancy' | 'classStart' | 'mastery';
  ascendancyName?: string;
  ascendancyNameCn?: string;
  isAscendancyStart?: boolean;
  stats: string[];
  statsCn?: string[];
  icon?: string;
  connections: number[];
}

export interface PassiveTreeClass {
  id: number;
  name: string;
  nameCn?: string;
  startNodeId?: number;
  ascendancies: Array<{
    id: number;
    name: string;
    nameCn?: string;
    internalId?: string;
  }>;
}

export interface PassiveTreeData {
  version: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  classes: PassiveTreeClass[];
  nodes: PassiveTreeNode[];
}

// PoE Official OAuth & Characters
export interface PoeAuthStatus {
  authenticated: boolean;
  accountName?: string;
  expiresAt?: number;
  hasRefreshToken: boolean;
  oauthPending?: boolean;
  authorizeUrl?: string;
}

export interface PoeCharacterSummary {
  id: string;
  name: string;
  class: string;
  league: string;
  level: number;
  experience?: number;
  realm: string;
}

export interface ItemImportLinePreview {
  lineNumber: number;
  original: string;
  translated?: string;
  status: 'translated' | 'passthrough' | 'ignored' | 'untranslated';
  reason?: string;
}

export interface ItemImportPreview {
  wasChinese: boolean;
  englishText: string;
  baseRecognized: boolean;
  untranslatedLines: string[];
  lines: ItemImportLinePreview[];
}

// Import / Export payloads
export interface ImportItemResult {
  item: ItemInfo;
  equippedSlot: string;
  state: BuildState;
  before: BuildStatsSummary;
  after: BuildStatsSummary;
  delta: StatDelta;
  untranslatedLines?: string[];
}

export interface CompareItemResult {
  item: ItemInfo;
  currentItem: ItemInfo | null;
  targetSlot: string;
  candidateSlots: string[];
  before: BuildStatsSummary;
  after: BuildStatsSummary;
  delta: StatDelta;
}

export interface Poe2DbEnrichment {
  query: string;
  kind: 'gem' | 'item' | 'passive';
  name: string;
  nameCn?: string;
  description?: string;
  tags?: string[];
  iconUrl?: string;
  url: string;
  cachedAt: string;
}

export interface GemCatalogEntry {
  id: string;
  name: string;
  nameCn?: string;
  isSupport: boolean;
  color: 'red' | 'green' | 'blue' | 'white';
  tags: string[];
  tagsCn?: string[];
  description?: string;
  maxLevel: number;
}

// Frontend View Component Prop Contracts (shared between App shell and domain views)
export interface PassiveTreeViewProps {
  buildId?: string;
  treeData: PassiveTreeData | null;
  treeLoading: boolean;
  allocatedNodeIds: number[];
  allocatedNodeModes?: Record<number, number>;
  classId: number;
  ascendClassId: number;
  className: string;
  ascendClassName: string;
  busy?: boolean;
  onToggleNode: (nodeId: number, allocMode?: number) => Promise<void> | void;
  onLookupPoe2Db?: (kind: 'passive', name: string) => Promise<Poe2DbEnrichment | null>;
}

export interface SkillsViewProps {
  skillGroups: SkillGroupInfo[];
  characterLevel?: number;
  busy?: boolean;
  onRemoveGem: (groupIndex: number, gemIndex: number) => Promise<void> | void;
  onUpsertGem?: (params: UpsertGemRequest) => Promise<void> | void;
  onGetSupportOptions?: (groupIndex: number, gemIndex?: number) => Promise<SupportGemOption[]>;
  onAddSocketGroup: (pasteText: string) => Promise<void> | void;
  onLookupPoe2Db: (kind: 'gem', name: string) => Promise<Poe2DbEnrichment | null>;
  onSearchGemCatalog: (query: string, opts?: { supportOnly?: boolean; limit?: number }) => Promise<GemCatalogEntry[]>;
}

export interface EquipmentViewProps {
  equippedItems: Record<string, ItemInfo>;
  itemPool: ItemInfo[];
  stats: BuildStatsSummary;
  notes?: string;
  busy?: boolean;
  lastImportResult?: ImportItemResult | null;
  onImportItem: (rawText: string, slotName?: string, equip?: boolean) => Promise<ImportItemResult | null>;
  onPreviewImportItem?: (rawText: string) => Promise<ItemImportPreview>;
  onCompareItem?: (itemId: number, slotName?: string) => Promise<CompareItemResult>;
  onEquipItem: (itemId: number, slotName?: string) => Promise<void> | void;
  onRemoveItem: (itemId: number) => Promise<void> | void;
  onSaveNotes?: (notes: string) => Promise<void> | void;
  onLookupPoe2Db: (kind: 'item', name: string) => Promise<Poe2DbEnrichment | null>;
}
