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

export interface GemInfo {
  index: number;
  name: string;
  gemId?: string;
  skillId?: string;
  level: number;
  quality: number;
  enabled: boolean;
  isSupport: boolean;
  color: 'red' | 'green' | 'blue' | 'white';
  tags: string[];
  description?: string;
  statText?: string[];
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

export interface ItemInfo {
  id: number;
  name: string;
  baseName: string;
  type: string;
  rarity: ItemRarity;
  slot?: string;
  raw: string;
  implicitMods: string[];
  explicitMods: string[];
  enchantMods: string[];
  runeMods: string[];
  corrupted: boolean;
  itemLevel?: number;
  quality?: number;
  iconUrl?: string;
}

export interface BuildState {
  buildName: string;
  className: string;
  ascendClassName: string;
  classId: number;
  ascendClassId: number;
  level: number;
  treeVersion: string;
  mainSocketGroup: number;
  allocatedNodeIds: number[];
  stats: BuildStatsSummary;
  skillGroups: SkillGroupInfo[];
  equippedItems: Record<string, ItemInfo>; // slotName -> ItemInfo
  itemPool: ItemInfo[];
  xml?: string;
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
  id: number;
  stringId?: string;
  name: string;
  x: number;
  y: number;
  type: 'normal' | 'notable' | 'keystone' | 'jewel' | 'ascendancy' | 'classStart' | 'mastery';
  ascendancyName?: string;
  isAscendancyStart?: boolean;
  stats: string[];
  icon?: string;
  connections: number[];
}

export interface PassiveTreeClass {
  id: number;
  name: string;
  startNodeId?: number;
  ascendancies: Array<{
    id: number;
    name: string;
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

// Import / Export payloads
export interface ImportItemResult {
  item: ItemInfo;
  equippedSlot: string;
  state: BuildState;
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
  isSupport: boolean;
  color: 'red' | 'green' | 'blue' | 'white';
  tags: string[];
  description?: string;
  maxLevel: number;
}

// Frontend View Component Prop Contracts (shared between App shell and domain views)
export interface PassiveTreeViewProps {
  treeData: PassiveTreeData | null;
  treeLoading: boolean;
  allocatedNodeIds: number[];
  classId: number;
  ascendClassId: number;
  className: string;
  ascendClassName: string;
  busy?: boolean;
  onToggleNode: (nodeId: number) => Promise<void> | void;
  onLookupPoe2Db?: (kind: 'passive', name: string) => Promise<Poe2DbEnrichment | null>;
}

export interface SkillsViewProps {
  skillGroups: SkillGroupInfo[];
  mainSocketGroup: number;
  busy?: boolean;
  onSelectMainSkill: (groupIndex: number) => Promise<void> | void;
  onToggleGroup: (groupIndex: number, enabled: boolean) => Promise<void> | void;
  onToggleGem: (groupIndex: number, gemIndex: number, enabled: boolean) => Promise<void> | void;
  onAddSocketGroup: (pasteText: string) => Promise<void> | void;
  onLookupPoe2Db: (kind: 'gem', name: string) => Promise<Poe2DbEnrichment | null>;
  onBatchLookupPoe2Db: (items: Array<{ kind: 'gem' | 'item' | 'passive'; name: string }>) => Promise<Record<string, Poe2DbEnrichment>>;
  onSearchGemCatalog: (query: string) => Promise<GemCatalogEntry[]>;
}

export interface EquipmentViewProps {
  equippedItems: Record<string, ItemInfo>;
  itemPool: ItemInfo[];
  stats: BuildStatsSummary;
  busy?: boolean;
  lastImportResult?: ImportItemResult | null;
  onImportItem: (rawText: string, slotName?: string, equip?: boolean) => Promise<ImportItemResult | null>;
  onEquipItem: (itemId: number, slotName?: string) => Promise<void> | void;
  onRemoveItem: (itemId: number) => Promise<void> | void;
  onLookupPoe2Db: (kind: 'item', name: string) => Promise<Poe2DbEnrichment | null>;
}
