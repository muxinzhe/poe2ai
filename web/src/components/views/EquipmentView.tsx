import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ExternalLink,
  Loader2,
  Package,
  Search,
  Shield,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  BuildStatsSummary,
  EquipmentViewProps,
  ImportItemResult,
  ItemInfo,
  ItemRarity,
  Poe2DbEnrichment,
  StatDelta,
} from '../../../../shared/types';

import { localizedText, localizedLines } from '../../../../shared/localization';

const itemDisplayName = (item: ItemInfo) =>
  localizedText(item.name || item.baseName, item.nameCn || (!item.name ? item.baseNameCn : undefined));
const itemDisplayBase = (item: ItemInfo) => localizedText(item.baseName, item.baseNameCn);

const SAMPLE_POE2_ITEM = `Item Class: Bows
Rarity: Rare
Stormwind Volley
Dualstring Bow
--------
Quality: +20% (augmented)
Physical Damage: 86-152 (augmented)
Lightning Damage: 18-174 (augmented)
Critical Hit Chance: 8.60% (augmented)
Attacks per Second: 1.38 (augmented)
--------
Item Level: 82
--------
Bow Attacks fire an additional Arrow (implicit)
--------
+32 to Dexterity
118% increased Physical Damage
Adds 18 to 174 Lightning Damage
24% increased Attack Speed
+2.1% to Critical Hit Chance
+4 to Level of all Projectile Skills`;

const SLOT_LABELS: Record<string, string> = {
  'Weapon 1': '主手武器',
  'Weapon 2': '副手武器',
  'Weapon 1 Swap': '备用主手',
  'Weapon 2 Swap': '备用副手',
  Helmet: '头盔',
  Amulet: '项链',
  'Body Armour': '胸甲',
  Belt: '腰带',
  Gloves: '手套',
  Boots: '鞋子',
  'Ring 1': '戒指 1',
  'Ring 2': '戒指 2',
  'Flask 1': '药剂 1',
  'Flask 2': '药剂 2',
  'Flask 3': '药剂 3',
  'Flask 4': '药剂 4',
  'Flask 5': '药剂 5',
  'Charm 1': '护符 1',
  'Charm 2': '护符 2',
  'Charm 3': '护符 3',
  'Charm 4': '护符 4',
  'Charm 5': '护符 5',
  'Charm 6': '护符 6',
};

const EXPLICIT_SLOT_OPTIONS = [
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Amulet',
  'Gloves',
  'Boots',
  'Ring 1',
  'Ring 2',
  'Belt',
  'Flask 1',
  'Flask 2',
  'Charm 1',
  'Charm 2',
  'Charm 3',
  'Charm 4',
  'Charm 5',
  'Charm 6',
];

const RARITY_STYLES: Record<
  ItemRarity,
  {
    name: string;
    border: string;
    headerBg: string;
    badge: string;
    label: string;
    dot: string;
  }
> = {
  UNIQUE: {
    name: 'text-[#af6025]',
    border: 'border-[#af6025]/80',
    headerBg: 'bg-gradient-to-b from-[#3d210f]/95 to-[#211209]/95',
    badge: 'border-[#af6025]/70 bg-[#af6025]/20 text-[#e08b4f]',
    label: '暗金',
    dot: 'bg-[#af6025]',
  },
  RARE: {
    name: 'text-[#ffff77]',
    border: 'border-[#b5a443]/75',
    headerBg: 'bg-gradient-to-b from-[#363114]/95 to-[#1f1c0b]/95',
    badge: 'border-[#c8b244]/70 bg-[#ffff77]/15 text-[#ffff99]',
    label: '稀有',
    dot: 'bg-[#ffff77]',
  },
  MAGIC: {
    name: 'text-[#8888ff]',
    border: 'border-[#5a5ab8]/75',
    headerBg: 'bg-gradient-to-b from-[#1b1b42]/95 to-[#111129]/95',
    badge: 'border-[#8888ff]/60 bg-[#8888ff]/15 text-[#a5a5ff]',
    label: '魔法',
    dot: 'bg-[#8888ff]',
  },
  NORMAL: {
    name: 'text-[#c8c8c8]',
    border: 'border-zinc-500/60',
    headerBg: 'bg-gradient-to-b from-zinc-800/95 to-zinc-900/95',
    badge: 'border-zinc-500/60 bg-zinc-700/30 text-zinc-200',
    label: '普通',
    dot: 'bg-[#c8c8c8]',
  },
  RELIC: {
    name: 'text-[#82ad6a]',
    border: 'border-[#82ad6a]/80',
    headerBg: 'bg-gradient-to-b from-[#21361a]/95 to-[#13200f]/95',
    badge: 'border-[#82ad6a]/70 bg-[#82ad6a]/20 text-[#a5cf8e]',
    label: '遗产',
    dot: 'bg-[#82ad6a]',
  },
  UNKNOWN: {
    name: 'text-zinc-300',
    border: 'border-poe-border',
    headerBg: 'bg-poe-surface',
    badge: 'border-poe-border bg-poe-bg text-zinc-400',
    label: '未知',
    dot: 'bg-zinc-500',
  },
};

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  if (abs >= 100) return Math.round(n).toLocaleString();
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

function formatDelta(val: number, suffix = ''): string {
  const sign = val > 0 ? '+' : '';
  return `${sign}${formatNumber(val)}${suffix}`;
}

interface DiffMetricSpec {
  key: keyof StatDelta & keyof BuildStatsSummary;
  label: string;
  suffix?: string;
}

const DIFF_METRICS: DiffMetricSpec[] = [
  { key: 'combinedDPS', label: '综合 DPS' },
  { key: 'totalDPS', label: '总 DPS' },
  { key: 'totalEHP', label: '总 EHP' },
  { key: 'life', label: '生命' },
  { key: 'energyShield', label: '能量护盾' },
  { key: 'mana', label: '魔力' },
  { key: 'spirit', label: '精魂' },
  { key: 'fireResist', label: '火抗', suffix: '%' },
  { key: 'coldResist', label: '冰抗', suffix: '%' },
  { key: 'lightningResist', label: '电抗', suffix: '%' },
  { key: 'chaosResist', label: '混抗', suffix: '%' },
];

export const EquipmentView: React.FC<EquipmentViewProps> = ({
  equippedItems,
  itemPool,
  stats,
  busy = false,
  lastImportResult,
  onImportItem,
  onEquipItem,
  onRemoveItem,
  onLookupPoe2Db,
}) => {
  // Import panel state
  const [importOpen, setImportOpen] = useState(true);
  const [rawText, setRawText] = useState('');
  const [targetSlot, setTargetSlot] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [localDiffResult, setLocalDiffResult] = useState<ImportItemResult | null>(null);
  const [diffDismissed, setDiffDismissed] = useState(false);

  // Selected item inspection
  const [selectedSlot, setSelectedSlot] = useState<string>('Weapon 1');
  const [inspectedPoolItemId, setInspectedPoolItemId] = useState<number | null>(null);
  const [showRawText, setShowRawText] = useState(false);
  const [failedIcons, setFailedIcons] = useState<Record<string, true>>({});

  // poe2db item lookup cache
  const [lookupCache, setLookupCache] = useState<Record<string, Poe2DbEnrichment | null>>({});
  const [lookupLoading, setLookupLoading] = useState<string | null>(null);

  // Item Pool filter
  const [poolSearch, setPoolSearch] = useState('');

  // Reset dismissed flag whenever a new import result arrives via prop
  useEffect(() => {
    if (lastImportResult) {
      setDiffDismissed(false);
    }
  }, [lastImportResult]);

  const activeDiffResult = diffDismissed ? null : localDiffResult ?? lastImportResult ?? null;

  // Map itemId -> equipped slot name(s)
  const equippedSlotByItemId = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const [slot, item] of Object.entries(equippedItems)) {
      if (!item) continue;
      const list = map.get(item.id) ?? [];
      list.push(slot);
      map.set(item.id, list);
    }
    return map;
  }, [equippedItems]);

  // Determine currently inspected item
  const inspectedItem: { item: ItemInfo; slotLabel?: string; isEquipped: boolean } | null = useMemo(() => {
    if (inspectedPoolItemId !== null) {
      const poolItem = itemPool.find((i) => i.id === inspectedPoolItemId);
      if (poolItem) {
        const slots = equippedSlotByItemId.get(poolItem.id);
        return {
          item: poolItem,
          slotLabel: slots?.[0] ? SLOT_LABELS[slots[0]] ?? slots[0] : poolItem.slot,
          isEquipped: Boolean(slots && slots.length > 0),
        };
      }
    }
    const slotItem = equippedItems[selectedSlot];
    if (slotItem) {
      return {
        item: slotItem,
        slotLabel: SLOT_LABELS[selectedSlot] ?? selectedSlot,
        isEquipped: true,
      };
    }
    return null;
  }, [inspectedPoolItemId, itemPool, equippedSlotByItemId, equippedItems, selectedSlot]);

  // Extract Flask, Charm, and Jewel slots
  const flaskSlots = useMemo(() => {
    const base = ['Flask 1', 'Flask 2'];
    const extras = Object.keys(equippedItems)
      .filter((k) => k.startsWith('Flask ') && !base.includes(k))
      .sort();
    return [...base, ...extras];
  }, [equippedItems]);

  const charmSlots = useMemo(
    () => ['Charm 1', 'Charm 2', 'Charm 3', 'Charm 4', 'Charm 5', 'Charm 6'],
    [],
  );

  const jewelSlots = useMemo(() => {
    return Object.keys(equippedItems)
      .filter((k) => /jewel/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [equippedItems]);

  // Filtered item pool
  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    if (!q) return itemPool;
    return itemPool.filter((item) => {
      return (
        item.name.toLowerCase().includes(q) ||
        itemDisplayName(item).toLowerCase().includes(q) ||
        itemDisplayBase(item).toLowerCase().includes(q) ||
        localizedText(item.type, item.typeCn).toLowerCase().includes(q) ||
        item.baseName.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        (item.slot || '').toLowerCase().includes(q) ||
        localizedLines(item.explicitMods, item.explicitModsCn).some((m) => m.toLowerCase().includes(q)) ||
        localizedLines(item.implicitMods, item.implicitModsCn).some((m) => m.toLowerCase().includes(q)) ||
        item.explicitMods.some((m) => m.toLowerCase().includes(q)) ||
        item.implicitMods.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [itemPool, poolSearch]);

  const handleImportSubmit = useCallback(async () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setImportError('请先粘贴 PoE2 装备文本（游戏内 Ctrl+C 复制）');
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const result = await onImportItem(trimmed, targetSlot || undefined, true);
      if (result) {
        setLocalDiffResult(result);
        setDiffDismissed(false);
        setRawText('');
        if (result.equippedSlot) {
          setSelectedSlot(result.equippedSlot);
          setInspectedPoolItemId(null);
        }
      } else {
        setImportError('装备导入未返回结果，请检查装备文本格式');
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入装备失败');
    } finally {
      setImporting(false);
    }
  }, [rawText, targetSlot, onImportItem]);

  const handleLookupItem = useCallback(
    async (item: ItemInfo) => {
      const query = item.rarity === 'UNIQUE' && item.name ? item.name : item.baseName || item.name;
      if (!query) return;
      setLookupLoading(query);
      try {
        const res = await onLookupPoe2Db('item', query);
        setLookupCache((prev) => ({ ...prev, [query]: res }));
      } catch {
        setLookupCache((prev) => ({ ...prev, [query]: null }));
      } finally {
        setLookupLoading((cur) => (cur === query ? null : cur));
      }
    },
    [onLookupPoe2Db],
  );

  const renderSlotTile = (slotKey: string, heightClass = 'h-20') => {
    const item = equippedItems[slotKey];
    const rarity = item ? RARITY_STYLES[item.rarity] ?? RARITY_STYLES.UNKNOWN : null;
    const isSelected = inspectedPoolItemId === null && selectedSlot === slotKey;
    const label = SLOT_LABELS[slotKey] ?? slotKey;

    return (
      <button
        key={slotKey}
        type="button"
        onClick={() => {
          setSelectedSlot(slotKey);
          setInspectedPoolItemId(null);
          setShowRawText(false);
        }}
        className={`group relative flex ${heightClass} w-full flex-col justify-between overflow-hidden rounded-lg border p-2 text-left transition ${
          isSelected
            ? 'border-poe-gold bg-poe-gold/10 ring-1 ring-poe-gold/50'
            : item && rarity
              ? `${rarity.border} bg-poe-panel hover:bg-poe-surface`
              : 'border-dashed border-poe-border bg-poe-bg/60 hover:border-poe-goldDim/70 hover:bg-poe-surface/50'
        }`}
      >
        <div className="flex items-center justify-between gap-1">
          <span className="truncate text-[10px] font-medium text-zinc-500 group-hover:text-zinc-300">
            {label}
          </span>
          {item && rarity && (
            <span className={`h-2 w-2 shrink-0 rounded-full ${rarity.dot}`} title={rarity.label} />
          )}
        </div>

        {item && rarity ? (
          <div className="flex min-w-0 items-center gap-2">
            {item.iconUrl && !failedIcons[item.iconUrl] && (
              <img
                src={item.iconUrl}
                alt={item.name || item.baseName}
                onError={() => setFailedIcons((prev) => ({ ...prev, [item.iconUrl!]: true }))}
                className="h-9 w-9 shrink-0 rounded border border-white/10 bg-black/40 object-contain p-0.5"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className={`truncate text-xs font-semibold leading-tight ${rarity.name}`}>
                {itemDisplayName(item)}
              </div>
              {(item.baseNameCn || item.baseName) &&
                (item.nameCn || item.name) !== (item.baseNameCn || item.baseName) && (
                  <div className="truncate text-[10px] text-zinc-400">
                    {itemDisplayBase(item)}
                  </div>
                )}
              {item.corrupted && (
                <span className="text-[9px] font-semibold uppercase tracking-wide text-red-400">
                  已腐化
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="text-[11px] text-zinc-600">空槽位</div>
        )}
      </button>
    );
  };

  const inspectedLookupQuery = inspectedItem
    ? inspectedItem.item.rarity === 'UNIQUE' && inspectedItem.item.name
      ? inspectedItem.item.name
      : inspectedItem.item.baseName || inspectedItem.item.name
    : '';
  const inspectedEnrichment = inspectedLookupQuery
    ? lookupCache[inspectedLookupQuery]
    : undefined;

  return (
    <div className="space-y-4">
      {/* 1. Prominent One-Click Item Import Panel */}
      <section className="overflow-hidden rounded-lg border border-poe-goldDim/70 bg-poe-panel shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-poe-border bg-gradient-to-r from-poe-gold/15 via-poe-surface to-poe-panel px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-poe-gold" />
            <h2 className="text-sm font-semibold text-poe-gold">导入装备</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRawText(SAMPLE_POE2_ITEM);
                setImportError(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded border border-poe-border bg-poe-bg px-2.5 py-1 text-xs text-zinc-300 transition hover:border-poe-goldDim hover:text-poe-gold"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              填入示例装备
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className="rounded p-1 text-zinc-400 transition hover:bg-poe-surface hover:text-zinc-100"
              title={importOpen ? '折叠' : '展开'}
            >
              {importOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {importOpen && (
          <div className="space-y-3 p-4">
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={5}
              placeholder="粘贴游戏内 Ctrl+C 复制的装备文本..."
              className="w-full resize-y rounded-lg border border-poe-border bg-poe-bg p-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-poe-gold"
            />

            {importError && (
              <div className="rounded-md border border-red-500/40 bg-red-950/40 px-3 py-2 text-xs text-red-300">
                {importError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="target-slot-select" className="text-xs text-zinc-400">
                  目标槽位:
                </label>
                <select
                  id="target-slot-select"
                  value={targetSlot}
                  onChange={(e) => setTargetSlot(e.target.value)}
                  className="rounded-lg border border-poe-border bg-poe-bg px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-poe-gold"
                >
                  <option value="">自动识别槽位</option>
                  {EXPLICIT_SLOT_OPTIONS.map((slot) => (
                    <option key={slot} value={slot}>
                      {SLOT_LABELS[slot] ?? slot}
                    </option>
                  ))}
                </select>
                {rawText && (
                  <button
                    type="button"
                    onClick={() => setRawText('')}
                    className="text-xs text-zinc-500 hover:text-zinc-300"
                  >
                    清空
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={importing || busy || !rawText.trim()}
                onClick={() => void handleImportSubmit()}
                className="inline-flex items-center gap-2 rounded-lg border border-poe-gold bg-gradient-to-r from-[#8b6b33] to-[#c8a96e] px-4 py-2 text-xs font-bold text-[#0b0d12] shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {importing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Zap className="h-4 w-4" />
                )}
                导入并装备
              </button>
            </div>
          </div>
        )}

        {/* Live DPS / Stat Diff Banner */}
        {activeDiffResult && (
          <div className="border-t border-poe-goldDim/50 bg-[#0f131b] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-poe-gold" />
                <span className="text-xs font-semibold text-zinc-200">导入对比结果</span>
                <span
                  className={`text-xs font-semibold ${
                    (RARITY_STYLES[activeDiffResult.item.rarity] ?? RARITY_STYLES.UNKNOWN).name
                  }`}
                >
                  {itemDisplayName(activeDiffResult.item)}
                </span>
                <span className="rounded border border-poe-goldDim/50 bg-poe-gold/10 px-2 py-0.5 text-[11px] text-poe-gold">
                  → {SLOT_LABELS[activeDiffResult.equippedSlot] ?? activeDiffResult.equippedSlot}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDiffDismissed(true)}
                className="rounded p-1 text-zinc-500 transition hover:bg-poe-surface hover:text-zinc-200"
                title="关闭对比横幅"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {DIFF_METRICS.map(({ key, label, suffix = '' }) => {
                const beforeVal = activeDiffResult.before[key];
                const afterVal = activeDiffResult.after[key];
                const deltaVal = activeDiffResult.delta[key];
                const isPos = deltaVal > 0.01;
                const isNeg = deltaVal < -0.01;
                const pct =
                  beforeVal > 0 && (key === 'combinedDPS' || key === 'totalDPS' || key === 'totalEHP')
                    ? ((afterVal - beforeVal) / beforeVal) * 100
                    : null;

                return (
                  <div
                    key={key}
                    className={`rounded-md border px-2.5 py-2 ${
                      isPos
                        ? 'border-emerald-500/40 bg-emerald-500/10'
                        : isNeg
                          ? 'border-red-500/40 bg-red-500/10'
                          : 'border-poe-border bg-poe-bg/60'
                    }`}
                  >
                    <div className="text-[10px] text-zinc-400">{label}</div>
                    <div className="mt-0.5 flex items-center gap-1 text-[11px] tabular-nums text-zinc-300">
                      <span className="text-zinc-500">
                        {formatNumber(beforeVal)}
                        {suffix}
                      </span>
                      <ArrowRight className="h-2.5 w-2.5 shrink-0 text-zinc-600" />
                      <span className="font-semibold text-zinc-100">
                        {formatNumber(afterVal)}
                        {suffix}
                      </span>
                    </div>
                    <div
                      className={`mt-0.5 text-xs font-bold tabular-nums ${
                        isPos
                          ? 'text-emerald-400'
                          : isNeg
                            ? 'text-red-400'
                            : 'text-zinc-500'
                      }`}
                    >
                      {Math.abs(deltaVal) < 0.01
                        ? '无变化'
                        : `${formatDelta(deltaVal, suffix)}${
                            pct !== null && Math.abs(pct) >= 0.1
                              ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`
                              : ''
                          }`}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2. Paper-Doll Grid + Item Detail Card */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Left: Paper-Doll Grid */}
        <section className="space-y-4 rounded-lg border border-poe-border bg-poe-panel p-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Shield className="h-4 w-4 text-poe-gold" />
              角色装备栏
            </h3>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
              <span>
                生命 <strong className="text-poe-life">{formatNumber(stats.life)}</strong>
              </span>
              <span>
                护盾 <strong className="text-poe-es">{formatNumber(stats.energyShield)}</strong>
              </span>
              <span>
                精魂 <strong className="text-poe-spirit">{formatNumber(stats.spirit)}</strong>
              </span>
              <span>
                抗性{' '}
                <strong className="text-orange-400">{Math.round(stats.fireResist)}%</strong>/
                <strong className="text-sky-400">{Math.round(stats.coldResist)}%</strong>/
                <strong className="text-yellow-300">{Math.round(stats.lightningResist)}%</strong>/
                <strong className="text-purple-400">{Math.round(stats.chaosResist)}%</strong>
              </span>
            </div>
          </div>

          {/* Core Paper-Doll Layout */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {/* Left Weapons */}
            <div className="flex flex-col gap-2.5 sm:col-span-1">
              {renderSlotTile('Weapon 1', 'h-32')}
              {renderSlotTile('Weapon 1 Swap', 'h-20')}
            </div>

            {/* Center Body */}
            <div className="col-span-2 grid grid-cols-3 gap-2.5 sm:col-span-3">
              <div className="flex flex-col justify-end">
                {renderSlotTile('Ring 1', 'h-20')}
              </div>
              <div className="flex flex-col gap-2.5">
                {renderSlotTile('Helmet', 'h-20')}
                {renderSlotTile('Amulet', 'h-16')}
              </div>
              <div className="flex flex-col justify-end">
                {renderSlotTile('Ring 2', 'h-20')}
              </div>

              <div className="flex flex-col justify-center">
                {renderSlotTile('Gloves', 'h-24')}
              </div>
              <div>{renderSlotTile('Body Armour', 'h-28')}</div>
              <div className="flex flex-col justify-center">
                {renderSlotTile('Boots', 'h-24')}
              </div>

              <div className="col-span-3 mx-auto w-full max-w-[220px]">
                {renderSlotTile('Belt', 'h-16')}
              </div>
            </div>

            {/* Right Weapons */}
            <div className="flex flex-col gap-2.5 sm:col-span-1">
              {renderSlotTile('Weapon 2', 'h-32')}
              {renderSlotTile('Weapon 2 Swap', 'h-20')}
            </div>
          </div>

          {/* Flasks & Charms */}
          <div className="space-y-3 border-t border-poe-border pt-3">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">药水与护符</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
                {flaskSlots.map((slot) => renderSlotTile(slot, 'h-16'))}
                {charmSlots.map((slot) => renderSlotTile(slot, 'h-16'))}
              </div>
            </div>

            {/* Jewels */}
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                珠宝插槽{jewelSlots.length > 0 ? ` · ${jewelSlots.length}` : ''}
              </div>
              {jewelSlots.length > 0 ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                  {jewelSlots.map((slot) => renderSlotTile(slot, 'h-16'))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-poe-border/70 bg-poe-bg/40 px-3 py-2 text-xs text-zinc-600">
                  当前天赋树未镶嵌珠宝
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right: Authentic PoE2 Item Detail Card */}
        <section className="xl:col-span-5">
          {inspectedItem ? (() => {
            const { item, slotLabel, isEquipped } = inspectedItem;
            const rarity = RARITY_STYLES[item.rarity] ?? RARITY_STYLES.UNKNOWN;

            return (
              <div
                className={`overflow-hidden rounded-lg border-2 ${rarity.border} bg-[#0c0e14] shadow-2xl`}
              >
                {/* Rarity Header Bar */}
                <div className={`border-b ${rarity.border} ${rarity.headerBg} px-4 py-3 text-center`}>
                  <div className="mb-1 flex flex-wrap items-center justify-center gap-1.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${rarity.badge}`}>
                      {rarity.label}
                    </span>
                    {slotLabel && (
                      <span className="rounded border border-poe-border bg-black/40 px-1.5 py-0.5 text-[10px] text-zinc-300">
                        {slotLabel}
                      </span>
                    )}
                    {isEquipped && (
                      <span className="rounded border border-emerald-500/50 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        已装备
                      </span>
                    )}
                  </div>
                  <div className={`text-lg font-bold leading-snug tracking-wide ${rarity.name}`}>
                    {itemDisplayName(item)}
                  </div>
                  {item.baseName && (
                    <div className={`text-sm font-medium opacity-90 ${rarity.name}`}>
                      {itemDisplayBase(item)}
                    </div>
                  )}
                </div>

                {/* Body Mods */}
                <div className="space-y-3 p-4 text-center text-xs leading-relaxed">
                  {/* Real item artwork */}
                  {item.iconUrl && !failedIcons[item.iconUrl] && (
                    <div className="flex justify-center">
                      <img
                        src={item.iconUrl}
                        alt={item.name || item.baseName}
                        onError={() => setFailedIcons((prev) => ({ ...prev, [item.iconUrl!]: true }))}
                        className="max-h-24 max-w-[120px] rounded border border-poe-border/70 bg-black/50 object-contain p-1.5 shadow-inner"
                      />
                    </div>
                  )}

                  {/* Base info row */}
                  <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
                    {item.type && <span>{localizedText(item.type, item.typeCn)}</span>}
                    {item.itemLevel !== undefined && (
                      <span>
                        物品等级: <strong className="text-zinc-200">{item.itemLevel}</strong>
                      </span>
                    )}
                    {item.quality !== undefined && item.quality > 0 && (
                      <span>
                        品质: <strong className="text-[#8888ff]">+{item.quality}%</strong>
                      </span>
                    )}
                  </div>

                  {/* Rune & Enchant mods */}
                  {(item.runeMods.length > 0 || item.enchantMods.length > 0) && (
                    <div className="space-y-1 border-t border-poe-border/80 pt-2.5">
                      {localizedLines(item.runeMods, item.runeModsCn).map((mod, idx) => (
                        <div key={`rune-${idx}`} className={`text-[#52d1c9] ${item.modifierDetails?.rune[idx]?.conditionMet === false ? 'opacity-55' : ''}`}>
                          {mod} <span className="text-[10px] opacity-70">(符文)</span>
                          {item.modifierDetails?.rune[idx]?.conditionMet === false && (
                            <span className="ml-1 text-[10px] text-zinc-400">（羈絆條件未滿足）</span>
                          )}
                        </div>
                      ))}
                      {localizedLines(item.enchantMods, item.enchantModsCn).map((mod, idx) => (
                        <div key={`enc-${idx}`} className="text-[#c9b4e8]">
                          {mod} <span className="text-[10px] opacity-70">(附魔)</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Implicit mods */}
                  {item.implicitMods.length > 0 && (
                    <div className="space-y-1 border-t border-poe-border/80 pt-2.5">
                      {localizedLines(item.implicitMods, item.implicitModsCn).map((mod, idx) => (
                        <div key={`imp-${idx}`} className="text-[#8fb4ff]">
                          {mod} <span className="text-[10px] opacity-65">(固有)</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Explicit mods */}
                  {item.explicitMods.length > 0 ? (
                    <div className="space-y-1 border-t border-poe-border/80 pt-2.5">
                      {localizedLines(item.explicitMods, item.explicitModsCn).map((mod, idx) => (
                        <div key={`exp-${idx}`} className="font-medium text-[#88aaff]">
                          {mod}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="border-t border-poe-border/80 pt-2.5 italic text-zinc-600">
                      无显式词缀
                    </div>
                  )}

                  {/* Corrupted Tag */}
                  {item.corrupted && (
                    <div className="border-t border-poe-border/80 pt-2">
                      <span className="text-xs font-bold tracking-wider text-red-500">
                        已腐化
                      </span>
                    </div>
                  )}

                  {/* poe2db Enrichment description */}
                  {inspectedEnrichment?.description && (
                    <div className="rounded border border-poe-border/70 bg-poe-panel px-3 py-2 text-left text-[11px] text-zinc-300">
                      {inspectedEnrichment.description}
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center justify-center gap-2 border-t border-poe-border/80 pt-3">
                    {!isEquipped && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onEquipItem(item.id, item.slot || undefined)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-poe-gold bg-poe-gold/20 px-3 py-1.5 text-xs font-semibold text-poe-gold transition hover:bg-poe-gold/30 disabled:opacity-45"
                      >
                        装备此物品
                      </button>
                    )}

                    {inspectedEnrichment?.url ? (
                      <a
                        href={inspectedEnrichment.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-poe-gem/60 bg-poe-gem/15 px-3 py-1.5 text-xs font-semibold text-teal-300 transition hover:bg-poe-gem/25"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        在 poe2db.tw 打开
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled={lookupLoading === inspectedLookupQuery}
                        onClick={() => void handleLookupItem(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-poe-goldDim/60 bg-poe-surface px-3 py-1.5 text-xs font-medium text-poe-gold transition hover:border-poe-gold hover:bg-poe-gold/15 disabled:opacity-50"
                      >
                        {lookupLoading === inspectedLookupQuery ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        查看 poe2db.tw
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRemoveItem(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-300 transition hover:bg-red-900/40 disabled:opacity-45"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  </div>

                  {/* Optional raw text toggle */}
                  {item.raw && (
                    <div className="pt-1 text-left">
                      <button
                        type="button"
                        onClick={() => setShowRawText((v) => !v)}
                        className="text-[11px] text-zinc-500 hover:text-zinc-300"
                      >
                        {showRawText ? '隐藏原始文本' : '显示原始装备文本'}
                      </button>
                      {showRawText && (
                        <pre className="mt-1.5 max-h-48 overflow-auto rounded border border-poe-border bg-black/50 p-2.5 font-mono text-[10px] leading-relaxed text-zinc-400">
                          {item.raw}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })() : (
            <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-lg border border-dashed border-poe-border bg-poe-panel/50 p-8 text-center">
              <Shield className="mb-3 h-10 w-10 text-zinc-700" />
              <div className="text-sm font-medium text-zinc-300">
                {SLOT_LABELS[selectedSlot] ?? selectedSlot} 为空
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. Item Pool (装备库) */}
      <section className="rounded-lg border border-poe-border bg-poe-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-poe-gold" />
            <h3 className="text-sm font-semibold text-zinc-100">装备库</h3>
            <span className="rounded border border-poe-border bg-poe-surface px-2 py-0.5 text-[11px] text-zinc-400">
              {itemPool.length} 件
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-poe-border bg-poe-bg px-2.5 py-1.5 focus-within:border-poe-gold">
            <Search className="h-3.5 w-3.5 text-zinc-500" />
            <input
              type="text"
              value={poolSearch}
              onChange={(e) => setPoolSearch(e.target.value)}
              placeholder="筛选装备名称/词缀..."
              className="w-44 bg-transparent text-xs text-zinc-100 placeholder-zinc-600 outline-none sm:w-56"
            />
            {poolSearch && (
              <button
                type="button"
                onClick={() => setPoolSearch('')}
                className="text-zinc-500 hover:text-zinc-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredPool.length === 0 ? (
          <div className="rounded-lg border border-dashed border-poe-border/70 bg-poe-bg/40 py-10 text-center text-xs text-zinc-500">
            {itemPool.length === 0 ? '暂无装备' : '没有匹配的装备'}
          </div>
        ) : (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {filteredPool.map((item) => {
              const rarity = RARITY_STYLES[item.rarity] ?? RARITY_STYLES.UNKNOWN;
              const equippedSlots = equippedSlotByItemId.get(item.id) ?? [];
              const isSelected = inspectedPoolItemId === item.id;

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setInspectedPoolItemId(item.id);
                    setShowRawText(false);
                  }}
                  className={`flex cursor-pointer flex-col justify-between gap-2 rounded-lg border p-3 transition ${
                    isSelected
                      ? 'border-poe-gold bg-poe-gold/10 ring-1 ring-poe-gold/40'
                      : 'border-poe-border bg-poe-bg/60 hover:border-poe-goldDim hover:bg-poe-surface/70'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${rarity.dot}`} />
                          <span className={`truncate text-xs font-semibold ${rarity.name}`}>
                            {itemDisplayName(item)}
                          </span>
                        </div>
                        {item.name && item.baseName && item.name !== item.baseName && (
                          <div className="truncate pl-3.5 text-[11px] text-zinc-400">
                            {itemDisplayBase(item)}
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        {equippedSlots.length > 0 && (
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                            {equippedSlots.map((s) => SLOT_LABELS[s] ?? s).join(', ')}
                          </span>
                        )}
                        {item.itemLevel !== undefined && (
                          <span className="text-[10px] text-zinc-500">ilvl {item.itemLevel}</span>
                        )}
                      </div>
                    </div>

                    {item.explicitMods.length > 0 && (
                      <div className="mt-2 space-y-0.5 border-t border-poe-border/60 pt-1.5 pl-0.5">
                        {localizedLines(item.explicitMods, item.explicitModsCn).slice(0, 3).map((mod, idx) => (
                          <div key={idx} className="truncate text-[11px] text-[#88aaff]">
                            {mod}
                          </div>
                        ))}
                        {item.explicitMods.length > 3 && (
                          <div className="text-[10px] text-zinc-500">
                            +{item.explicitMods.length - 3} 条词缀
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div
                    className="flex items-center justify-end gap-1.5 border-t border-poe-border/50 pt-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onEquipItem(item.id, item.slot || undefined)}
                      className="rounded border border-poe-goldDim/70 bg-poe-gold/15 px-2.5 py-1 text-[11px] font-semibold text-poe-gold transition hover:bg-poe-gold/25 disabled:opacity-45"
                    >
                      装备
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void onRemoveItem(item.id)}
                      className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1 text-[11px] text-red-300 transition hover:bg-red-900/40 disabled:opacity-45"
                    >
                      <Trash2 className="h-3 w-3" />
                      删除
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default EquipmentView;
