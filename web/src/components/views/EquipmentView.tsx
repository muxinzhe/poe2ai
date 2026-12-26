import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Package,
  Pencil,
  Save,
  Scale,
  Search,
  Shield,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  BuildStatsSummary,
  CompareItemResult,
  EquipmentViewProps,
  ItemImportPreview,
  ItemInfo,
  ItemRarity,
  Poe2DbEnrichment,
} from '../../../../shared/types';

import { localizedText, localizedLines } from '../../../../shared/localization';

const usePreviewLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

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

const SLOT_SHORT_LABELS: Record<string, string> = {
  'Weapon 1': '主手',
  'Weapon 2': '副手',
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
  'Charm 1': '护符 1',
  'Charm 2': '护符 2',
  'Charm 3': '护符 3',
  'Charm 4': '护符 4',
  'Charm 5': '护符 5',
  'Charm 6': '护符 6',
};

const RARITY_STYLES: Record<
  ItemRarity,
  {
    name: string;
    border: string;
    slotBg: string;
    headerBg: string;
    badge: string;
    label: string;
    dot: string;
  }
> = {
  UNIQUE: {
    name: 'text-[#e08b4f]',
    border: 'border-[#af6025]/85',
    slotBg: 'bg-[radial-gradient(circle_at_center,rgba(175,96,37,0.24)_0%,rgba(18,14,12,0.92)_75%)]',
    headerBg: 'bg-gradient-to-b from-[#3d210f]/95 to-[#211209]/95',
    badge: 'border-[#af6025]/70 bg-[#af6025]/20 text-[#e08b4f]',
    label: '暗金',
    dot: 'bg-[#af6025]',
  },
  RARE: {
    name: 'text-[#ffff77]',
    border: 'border-[#b5a443]/80',
    slotBg: 'bg-[radial-gradient(circle_at_center,rgba(200,178,68,0.18)_0%,rgba(16,16,14,0.92)_75%)]',
    headerBg: 'bg-gradient-to-b from-[#363114]/95 to-[#1f1c0b]/95',
    badge: 'border-[#c8b244]/70 bg-[#ffff77]/15 text-[#ffff99]',
    label: '稀有',
    dot: 'bg-[#ffff77]',
  },
  MAGIC: {
    name: 'text-[#8888ff]',
    border: 'border-[#5a5ab8]/80',
    slotBg: 'bg-[radial-gradient(circle_at_center,rgba(90,90,184,0.22)_0%,rgba(14,15,24,0.92)_75%)]',
    headerBg: 'bg-gradient-to-b from-[#1b1b42]/95 to-[#111129]/95',
    badge: 'border-[#8888ff]/60 bg-[#8888ff]/15 text-[#a5a5ff]',
    label: '魔法',
    dot: 'bg-[#8888ff]',
  },
  NORMAL: {
    name: 'text-[#c8c8c8]',
    border: 'border-zinc-500/60',
    slotBg: 'bg-[radial-gradient(circle_at_center,rgba(161,161,170,0.12)_0%,rgba(17,19,26,0.92)_75%)]',
    headerBg: 'bg-gradient-to-b from-zinc-800/95 to-zinc-900/95',
    badge: 'border-zinc-500/60 bg-zinc-700/30 text-zinc-200',
    label: '普通',
    dot: 'bg-[#c8c8c8]',
  },
  RELIC: {
    name: 'text-[#82ad6a]',
    border: 'border-[#82ad6a]/80',
    slotBg: 'bg-[radial-gradient(circle_at_center,rgba(130,173,106,0.20)_0%,rgba(14,20,14,0.92)_75%)]',
    headerBg: 'bg-gradient-to-b from-[#21361a]/95 to-[#13200f]/95',
    badge: 'border-[#82ad6a]/70 bg-[#82ad6a]/20 text-[#a5cf8e]',
    label: '遗产',
    dot: 'bg-[#82ad6a]',
  },
  UNKNOWN: {
    name: 'text-zinc-300',
    border: 'border-poe-border',
    slotBg: 'bg-poe-panel',
    headerBg: 'bg-poe-surface',
    badge: 'border-poe-border bg-poe-bg text-zinc-400',
    label: '未知',
    dot: 'bg-zinc-500',
  },
};

interface ItemPreview {
  key: string;
  item: ItemInfo;
  slotKey?: string;
  slotLabel?: string;
  isEquipped: boolean;
  x: number;
  y: number;
}

function SlotSilhouette({ slotKey, className = 'h-7 w-7' }: { slotKey: string; className?: string }) {
  const baseProps = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.4,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
  };

  if (slotKey === 'Weapon 1' || slotKey === 'Weapon 1 Swap') {
    return (
      <svg {...baseProps}>
        <path d="M18 4l2 2-9 9-2-2 9-9z" />
        <path d="M8 12l4 4" />
        <path d="M9 15l-4 4" />
        <path d="M4 18l2 2" />
      </svg>
    );
  }
  if (slotKey === 'Weapon 2' || slotKey === 'Weapon 2 Swap') {
    return (
      <svg {...baseProps}>
        <path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z" />
        <path d="M12 7v10" />
      </svg>
    );
  }
  if (slotKey === 'Helmet') {
    return (
      <svg {...baseProps}>
        <path d="M5 13a7 7 0 0 1 14 0v4l-3 2H8l-3-2v-4z" />
        <path d="M9 13h6" />
        <path d="M12 6v7" />
      </svg>
    );
  }
  if (slotKey === 'Body Armour') {
    return (
      <svg {...baseProps}>
        <path d="M8 4l4 2 4-2 3 3-2 4v9H7v-9L5 7l3-3z" />
        <path d="M12 6v14" />
      </svg>
    );
  }
  if (slotKey === 'Gloves') {
    return (
      <svg {...baseProps}>
        <path d="M7 11V6a1 1 0 0 1 2 0v4" />
        <path d="M9 10V5a1 1 0 0 1 2 0v5" />
        <path d="M11 10V5.5a1 1 0 0 1 2 0V10" />
        <path d="M13 10V7a1 1 0 0 1 2 0v5" />
        <path d="M7 11l-1.5 1.5a1 1 0 0 0 0 1.4L8 17v3h7v-3l1-5" />
      </svg>
    );
  }
  if (slotKey === 'Boots') {
    return (
      <svg {...baseProps}>
        <path d="M8 4h5v9l4 2a2 2 0 0 1 1 1.7V19H7V4h1z" />
        <path d="M7 16h11" />
      </svg>
    );
  }
  if (slotKey === 'Belt') {
    return (
      <svg {...baseProps}>
        <rect x="3" y="9" width="18" height="6" rx="1.5" />
        <rect x="9.5" y="8" width="5" height="8" rx="1" />
        <path d="M12 12h1.5" />
      </svg>
    );
  }
  if (slotKey === 'Amulet') {
    return (
      <svg {...baseProps}>
        <path d="M7 4c0 4 2.2 7 5 7s5-3 5-7" />
        <path d="M12 11l3 4-3 5-3-5 3-4z" />
      </svg>
    );
  }
  if (slotKey.startsWith('Ring')) {
    return (
      <svg {...baseProps}>
        <circle cx="12" cy="13.5" r="5.5" />
        <path d="M9.5 8L12 5l2.5 3" />
      </svg>
    );
  }
  if (slotKey.startsWith('Flask')) {
    return (
      <svg {...baseProps}>
        <path d="M10 3h4" />
        <path d="M10.5 3v4L7 13.5A4 4 0 0 0 10.5 20h3a4 4 0 0 0 3.5-6.5L13.5 7V3" />
      </svg>
    );
  }
  if (slotKey.startsWith('Charm')) {
    return (
      <svg {...baseProps}>
        <path d="M12 3l6 4v7l-6 7-6-7V7l6-4z" />
        <circle cx="12" cy="11" r="2" />
      </svg>
    );
  }
  return (
    <svg {...baseProps}>
      <path d="M12 3l7 9-7 9-7-9 7-9z" />
      <path d="M5 12h14" />
    </svg>
  );
}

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

interface CompareMetricSpec {
  key: keyof BuildStatsSummary;
  label: string;
  suffix?: string;
  showPercent?: boolean;
}

const COMPARE_METRICS: CompareMetricSpec[] = [
  { key: 'fullDPS', label: '完整 DPS', showPercent: true },
  { key: 'combinedDPS', label: '综合 DPS', showPercent: true },
  { key: 'totalDPS', label: '总 DPS', showPercent: true },
  { key: 'averageDamage', label: '单次均伤', showPercent: true },
  { key: 'speed', label: '速度', suffix: '/s', showPercent: true },
  { key: 'critChance', label: '暴击率', suffix: '%' },
  { key: 'totalEHP', label: '总 EHP', showPercent: true },
  { key: 'life', label: '生命', showPercent: true },
  { key: 'energyShield', label: '能量护盾', showPercent: true },
  { key: 'armour', label: '护甲', showPercent: true },
  { key: 'evasion', label: '闪避', showPercent: true },
  { key: 'mana', label: '魔力', showPercent: true },
  { key: 'spirit', label: '精魂' },
  { key: 'fireResist', label: '火抗', suffix: '%' },
  { key: 'coldResist', label: '冰抗', suffix: '%' },
  { key: 'lightningResist', label: '电抗', suffix: '%' },
  { key: 'chaosResist', label: '混抗', suffix: '%' },
  { key: 'str', label: '力量' },
  { key: 'dex', label: '敏捷' },
  { key: 'int', label: '智慧' },
];

type PoolSlotCategory =
  | 'all'
  | 'weapon'
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'belt'
  | 'amulet'
  | 'ring'
  | 'flask_charm'
  | 'jewel';

const POOL_CATEGORY_OPTIONS: Array<{ id: PoolSlotCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'weapon', label: '武器' },
  { id: 'helmet', label: '头盔' },
  { id: 'body', label: '胸甲' },
  { id: 'gloves', label: '手套' },
  { id: 'boots', label: '鞋子' },
  { id: 'belt', label: '腰带' },
  { id: 'amulet', label: '项链' },
  { id: 'ring', label: '戒指' },
  { id: 'flask_charm', label: '药剂/护符' },
  { id: 'jewel', label: '珠宝' },
];

function classifyItemCategory(item: ItemInfo, equippedSlots: string[]): Exclude<PoolSlotCategory, 'all'> | null {
  const hint = [...equippedSlots, item.slot || '', item.type || ''].join(' ').toLowerCase();
  if (/jewel/.test(hint)) return 'jewel';
  if (/flask|charm/.test(hint)) return 'flask_charm';
  if (/helmet|helm/.test(hint)) return 'helmet';
  if (/body\s*armour|chest/.test(hint)) return 'body';
  if (/gloves?/.test(hint)) return 'gloves';
  if (/boots?/.test(hint)) return 'boots';
  if (/belt/.test(hint)) return 'belt';
  if (/amulet/.test(hint)) return 'amulet';
  if (/ring/.test(hint)) return 'ring';
  if (
    /weapon|bow|wand|staff|staves|sceptre|mace|sword|axe|dagger|claw|spear|flail|crossbow|quarterstaff|shield|buckler|focus|foci|quiver|talisman/.test(
      hint,
    )
  ) {
    return 'weapon';
  }
  return null;
}

function buildCopyableItemText(item: ItemInfo): string {
  if (item.raw && item.raw.trim()) return item.raw.trim();
  const lines: string[] = [];
  if (item.type) lines.push(`Item Class: ${item.type}`);
  lines.push(`Rarity: ${item.rarity}`);
  if (item.name) lines.push(item.name);
  if (item.baseName && item.baseName !== item.name) lines.push(item.baseName);
  lines.push('--------');
  if (item.quality) lines.push(`Quality: +${item.quality}%`);
  if (item.itemLevel !== undefined) lines.push(`Item Level: ${item.itemLevel}`);
  if (item.runeMods.length > 0) {
    lines.push('--------');
    for (const m of item.runeMods) lines.push(`${m} (rune)`);
  }
  if (item.enchantMods.length > 0) {
    lines.push('--------');
    for (const m of item.enchantMods) lines.push(`${m} (enchant)`);
  }
  if (item.implicitMods.length > 0) {
    lines.push('--------');
    for (const m of item.implicitMods) lines.push(`${m} (implicit)`);
  }
  if (item.explicitMods.length > 0) {
    lines.push('--------');
    for (const m of item.explicitMods) lines.push(m);
  }
  if (item.corrupted) {
    lines.push('--------');
    lines.push('Corrupted');
  }
  return lines.join('\n');
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function stripPobNotesColorCodes(text: string): string {
  return text.replace(/\^x[0-9a-fA-F]{6}/g, '').replace(/\^[0-9]/g, '');
}

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderPriorityBullet(rawLine: string, key: number): React.ReactNode {
  const content = rawLine.replace(/^[-*•]\s+/, '').trim();
  const tierMatch = content.match(/^(?:\*\*)?(P0[^：:\*]*|P1[^：:\*]*|P2[^：:\*]*|避坑[^：:\*]*)(?:\*\*)?[：:]\s*(.*)$/);
  if (tierMatch) {
    const label = tierMatch[1].trim();
    const body = tierMatch[2].trim();
    let badgeClass = 'border-zinc-600/60 bg-zinc-800/80 text-zinc-300';
    if (label.startsWith('P0')) {
      badgeClass = 'border-amber-500/50 bg-amber-500/15 text-amber-300';
    } else if (label.startsWith('P1')) {
      badgeClass = 'border-sky-500/45 bg-sky-500/15 text-sky-300';
    } else if (label.startsWith('避坑')) {
      badgeClass = 'border-rose-500/45 bg-rose-500/15 text-rose-300';
    }
    return (
      <div key={key} className="flex items-start gap-2 text-xs leading-relaxed text-zinc-300">
        <span className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
          {label}
        </span>
        <span className="min-w-0 flex-1">{renderInlineBold(body)}</span>
      </div>
    );
  }
  return (
    <div key={key} className="flex items-start gap-2 text-xs leading-relaxed text-zinc-300">
      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-poe-gold/70" />
      <span className="min-w-0 flex-1">{renderInlineBold(content)}</span>
    </div>
  );
}

const GearPriorityNotesSection: React.FC<{
  notes: string;
  busy?: boolean;
  onSaveNotes?: (notes: string) => Promise<void> | void;
}> = ({ notes, busy, onSaveNotes }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(notes);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(notes);
    }
  }, [notes, editing]);

  const cleaned = useMemo(() => stripPobNotesColorCodes(notes).trim(), [notes]);

  const blocks = useMemo(() => {
    if (!cleaned) return [];
    const lines = cleaned.replace(/\r\n/g, '\n').split('\n');
    const sections: Array<{ heading?: string; level?: number; lines: string[] }> = [];
    let current: { heading?: string; level?: number; lines: string[] } = { lines: [] };

    for (const raw of lines) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        if (current.heading || current.lines.length > 0) {
          sections.push(current);
        }
        current = {
          level: headingMatch[1].length,
          heading: headingMatch[2].trim(),
          lines: [],
        };
      } else {
        current.lines.push(trimmed);
      }
    }
    if (current.heading || current.lines.length > 0) {
      sections.push(current);
    }
    return sections;
  }, [cleaned]);

  const handleSave = async () => {
    if (!onSaveNotes) return;
    setSaving(true);
    try {
      await onSaveNotes(draft);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const hasSubCards = blocks.length > 1 && blocks.some((b) => b.heading);

  return (
    <section className="rounded-xl border border-poe-border bg-poe-panel/75 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-poe-gold" />
          <h3 className="text-sm font-semibold text-zinc-100">词条优先级与备注</h3>
          {!cleaned && !editing && (
            <span className="text-[11px] text-zinc-500">暂无内容</span>
          )}
        </div>
        {onSaveNotes && !editing && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDraft(notes);
              setEditing(true);
            }}
            className="inline-flex items-center gap-1 rounded-md border border-poe-border bg-poe-surface/70 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-poe-goldDim hover:text-poe-gold disabled:opacity-45"
          >
            <Pencil className="h-3 w-3" />
            编辑
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-3 space-y-2.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={10}
            placeholder={'### 手套（推荐底材）\n- **P0 必选**：混沌抗性 ≥ 25%\n- **P1 核心**：最大能量护盾、施法速度\n- **P2 补强**：法术暴击率\n- **避坑**：附加攻击点伤'}
            className="w-full rounded-lg border border-poe-border bg-[#0b0d12] px-3 py-2.5 font-mono text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 focus:border-poe-goldDim focus:outline-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(notes);
                setEditing(false);
              }}
              className="rounded-md border border-poe-border px-3 py-1 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving || busy}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-md border border-poe-gold bg-poe-gold/20 px-3 py-1 text-xs font-semibold text-poe-gold hover:bg-poe-gold/30 disabled:opacity-45"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              保存
            </button>
          </div>
        </div>
      ) : cleaned ? (
        <div className={`mt-3 ${hasSubCards ? 'grid grid-cols-1 gap-3 md:grid-cols-2' : 'space-y-2.5'}`}>
          {blocks.map((block, bIdx) => (
            <div
              key={bIdx}
              className="rounded-lg border border-poe-border/75 bg-[#0d1017]/80 px-3.5 py-2.5 space-y-1.5"
            >
              {block.heading && (
                <div className="border-b border-poe-border/60 pb-1.5 text-xs font-semibold text-poe-gold">
                  {renderInlineBold(block.heading)}
                </div>
              )}
              <div className="space-y-1.5">
                {block.lines.map((line, lIdx) =>
                  /^[-*•]\s+/.test(line) ? (
                    renderPriorityBullet(line, lIdx)
                  ) : (
                    <p key={lIdx} className="text-xs leading-relaxed text-zinc-300">
                      {renderInlineBold(line)}
                    </p>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
};

export const EquipmentView: React.FC<EquipmentViewProps> = ({
  equippedItems,
  itemPool,
  notes = '',
  busy = false,
  onImportItem,
  onPreviewImportItem,
  onCompareItem,
  onEquipItem,
  onRemoveItem,
  onSaveNotes,
  onLookupPoe2Db,
}) => {
  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingPreview, setPendingPreview] = useState<ItemImportPreview | null>(null);

  // Item comparison modal state
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareResult, setCompareResult] = useState<CompareItemResult | null>(null);
  const [compareItemId, setCompareItemId] = useState<number | null>(null);

  // Weapon set display tab (I = primary, II = swap)
  const [weaponSetTab, setWeaponSetTab] = useState<1 | 2>(1);

  // Floating hover preview & click-pinned popover
  const [hovered, setHovered] = useState<ItemPreview | null>(null);
  const [pinned, setPinned] = useState<ItemPreview | null>(null);
  const [showRawText, setShowRawText] = useState(false);
  const [failedIcons, setFailedIcons] = useState<Record<string, true>>({});
  const [copiedItemId, setCopiedItemId] = useState<number | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // poe2db item lookup cache
  const [lookupCache, setLookupCache] = useState<Record<string, Poe2DbEnrichment | null>>({});
  const [lookupLoading, setLookupLoading] = useState<string | null>(null);

  // Item Pool filter
  const [poolSearch, setPoolSearch] = useState('');
  const [poolCategory, setPoolCategory] = useState<PoolSlotCategory>('all');
  const [hideEquipped, setHideEquipped] = useState(false);

  const preview = pinned ?? hovered;
  const closePreview = useCallback(() => {
    setPinned(null);
    setHovered(null);
    setShowRawText(false);
  }, []);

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

  // Keep pinned item synced with latest build state (close if item was removed)
  useEffect(() => {
    setHovered(null);
    setPinned((prev) => {
      if (!prev) return null;
      if (prev.slotKey) {
        const current = equippedItems[prev.slotKey];
        return current ? { ...prev, item: current, isEquipped: true } : null;
      }
      const poolItem = itemPool.find((i) => i.id === prev.item.id);
      if (!poolItem) return null;
      const slots = equippedSlotByItemId.get(poolItem.id);
      return {
        ...prev,
        item: poolItem,
        slotLabel: slots?.[0] ? SLOT_LABELS[slots[0]] ?? slots[0] : poolItem.slot,
        isEquipped: Boolean(slots && slots.length > 0),
      };
    });
  }, [equippedItems, itemPool, equippedSlotByItemId]);

  // Dismiss pinned popover or modals on Escape / outside click
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (compareOpen) {
          setCompareOpen(false);
        } else if (importOpen) {
          setImportOpen(false);
          setPendingPreview(null);
        } else {
          closePreview();
        }
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target) return;
      if (!tooltipRef.current?.contains(target) && !target.closest('[data-item-trigger]')) {
        closePreview();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [closePreview, importOpen, compareOpen]);

  // Position floating popover near pointer/anchor, clamped inside viewport
  usePreviewLayoutEffect(() => {
    const position = () => {
      const node = tooltipRef.current;
      if (!node || !preview) return;
      const rect = node.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const preferRight = preview.x + rect.width + 18 <= vw - 16;
      const left = preferRight ? preview.x + 18 : preview.x - rect.width - 18;
      node.style.left = `${Math.max(16, Math.min(left, vw - rect.width - 16))}px`;
      node.style.top = `${Math.max(16, Math.min(preview.y + 14, vh - rect.height - 16))}px`;
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [preview, showRawText, lookupCache]);

  const hasSwapWeapons = Boolean(equippedItems['Weapon 1 Swap'] || equippedItems['Weapon 2 Swap']);

  // Extract Flask, Charm, and Jewel slots
  const flaskSlots = useMemo(() => {
    const base = ['Flask 1', 'Flask 2'];
    const extras = Object.keys(equippedItems)
      .filter((k) => k.startsWith('Flask ') && !base.includes(k))
      .sort();
    return [...base, ...extras];
  }, [equippedItems]);

  const charmSlots = useMemo(() => {
    const base = ['Charm 1', 'Charm 2', 'Charm 3'];
    const extras = ['Charm 4', 'Charm 5', 'Charm 6'].filter((k) => Boolean(equippedItems[k]));
    return [...base, ...extras];
  }, [equippedItems]);

  const jewelSlots = useMemo(() => {
    return Object.keys(equippedItems)
      .filter((k) => /jewel/i.test(k))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [equippedItems]);

  const equippedCount = useMemo(
    () => Object.values(equippedItems).filter(Boolean).length,
    [equippedItems],
  );

  // Base item pool after applying "hide equipped" toggle
  const basePool = useMemo(() => {
    if (!hideEquipped) return itemPool;
    return itemPool.filter((item) => (equippedSlotByItemId.get(item.id)?.length ?? 0) === 0);
  }, [itemPool, hideEquipped, equippedSlotByItemId]);

  // Category counts for Item Pool slot filter
  const poolCategoryCounts = useMemo(() => {
    const counts: Record<PoolSlotCategory, number> = {
      all: basePool.length,
      weapon: 0,
      helmet: 0,
      body: 0,
      gloves: 0,
      boots: 0,
      belt: 0,
      amulet: 0,
      ring: 0,
      flask_charm: 0,
      jewel: 0,
    };
    for (const item of basePool) {
      const cat = classifyItemCategory(item, equippedSlotByItemId.get(item.id) ?? []);
      if (cat) counts[cat] += 1;
    }
    return counts;
  }, [basePool, equippedSlotByItemId]);

  // Filtered item pool (by hideEquipped + slot category + search text)
  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return basePool.filter((item) => {
      if (poolCategory !== 'all') {
        const cat = classifyItemCategory(item, equippedSlotByItemId.get(item.id) ?? []);
        if (cat !== poolCategory) return false;
      }
      if (!q) return true;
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
  }, [basePool, poolSearch, poolCategory, equippedSlotByItemId]);

  const handleCopyItem = useCallback(async (item: ItemInfo) => {
    const ok = await copyTextToClipboard(buildCopyableItemText(item));
    if (ok) {
      setCopiedItemId(item.id);
      window.setTimeout(() => {
        setCopiedItemId((cur) => (cur === item.id ? null : cur));
      }, 1500);
    }
  }, []);

  const handleCompareItem = useCallback(
    async (itemId: number, slotName?: string) => {
      if (!onCompareItem) return;
      closePreview();
      setCompareOpen(true);
      setCompareItemId(itemId);
      setCompareLoading(true);
      setCompareError(null);
      try {
        const res = await onCompareItem(itemId, slotName);
        setCompareResult(res);
      } catch (err) {
        setCompareResult(null);
        setCompareError(err instanceof Error ? err.message : '对比装备失败');
      } finally {
        setCompareLoading(false);
      }
    },
    [onCompareItem, closePreview],
  );

  const executeImport = useCallback(
    async (trimmed: string) => {
      setImporting(true);
      setImportError(null);
      try {
        const result = await onImportItem(trimmed, undefined, false);
        if (result) {
          setRawText('');
          setPendingPreview(null);
          setImportOpen(false);
        } else {
          setImportError('装备导入未返回结果，请检查装备文本格式');
        }
      } catch (err) {
        setImportError(err instanceof Error ? err.message : '导入装备失败');
      } finally {
        setImporting(false);
      }
    },
    [onImportItem],
  );

  const handleImportSubmit = useCallback(async () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setImportError('请先粘贴 PoE2 装备文本（游戏内 Ctrl+C / Ctrl+Alt+C 复制）');
      return;
    }

    // Step 1: check translation coverage first; warn & require second confirmation if any line cannot be translated
    if (onPreviewImportItem && !pendingPreview) {
      setImporting(true);
      setImportError(null);
      try {
        const previewRes = await onPreviewImportItem(trimmed);
        if (previewRes.untranslatedLines.length > 0 || !previewRes.baseRecognized) {
          setPendingPreview(previewRes);
          setImporting(false);
          return;
        }
      } catch {
        // Fall through to direct import if preview endpoint is unavailable
      } finally {
        setImporting(false);
      }
    }

    await executeImport(trimmed);
  }, [rawText, onPreviewImportItem, pendingPreview, executeImport]);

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

  const renderPaperdollSlot = (
    slotKey: string,
    sizeClass: string,
    opts?: { silhouetteClass?: string; imgPadClass?: string; compact?: boolean },
  ) => {
    const item = equippedItems[slotKey];
    const rarity = item ? RARITY_STYLES[item.rarity] ?? RARITY_STYLES.UNKNOWN : null;
    const previewKey = `slot:${slotKey}`;
    const isPinned = pinned?.key === previewKey;
    const isHovered = !pinned && hovered?.key === previewKey;
    const label = SLOT_SHORT_LABELS[slotKey] ?? SLOT_LABELS[slotKey] ?? slotKey;
    const fullLabel = SLOT_LABELS[slotKey] ?? slotKey;

    const makePreview = (x: number, y: number): ItemPreview | null => {
      if (!item) return null;
      return {
        key: previewKey,
        item,
        slotKey,
        slotLabel: fullLabel,
        isEquipped: true,
        x,
        y,
      };
    };

    const togglePin = (x: number, y: number) => {
      if (!item) {
        closePreview();
        return;
      }
      if (isPinned) {
        closePreview();
      } else {
        setPinned(makePreview(x, y));
        setHovered(null);
        setShowRawText(false);
      }
    };

    return (
      <button
        key={slotKey}
        type="button"
        data-item-trigger={item ? 'true' : undefined}
        aria-label={item ? `${fullLabel}：${itemDisplayName(item)}` : `${fullLabel}（空）`}
        aria-pressed={item ? isPinned : undefined}
        title={item ? undefined : `${fullLabel}（空）`}
        onMouseEnter={(e) => {
          if (!pinned && item) setHovered(makePreview(e.clientX, e.clientY));
        }}
        onMouseMove={(e) => {
          if (!pinned && item) setHovered(makePreview(e.clientX, e.clientY));
        }}
        onMouseLeave={() => {
          setHovered((cur) => (cur?.key === previewKey ? null : cur));
        }}
        onClick={(e) => togglePin(e.clientX, e.clientY)}
        className={`group relative flex ${sizeClass} w-full items-center justify-center overflow-hidden rounded-lg border transition-all ${
          isPinned
            ? 'border-poe-gold bg-[#1b1710] shadow-[0_0_0_1px_rgba(200,169,110,0.7),0_0_20px_rgba(200,169,110,0.25)]'
            : item && rarity
              ? `${rarity.border} ${rarity.slotBg} hover:border-poe-gold/80 hover:brightness-110`
              : 'border-dashed border-zinc-700/80 bg-[#0d1018]/80 hover:border-poe-goldDim/60 hover:bg-[#131824]'
        } ${isHovered ? 'ring-1 ring-poe-gold/50' : ''}`}
      >
        {/* Top-left slot label pill */}
        <span
          className={`pointer-events-none absolute left-1.5 top-1 z-10 rounded px-1 py-0.5 text-[10px] font-medium leading-none tracking-tight ${
            isPinned
              ? 'bg-poe-gold/90 text-[#0c0e14]'
              : item
                ? 'bg-black/70 text-zinc-200'
                : 'text-zinc-500 group-hover:text-zinc-300'
          }`}
        >
          {label}
        </span>

        {/* Top-right corrupted / rarity dot */}
        {item && rarity && (
          <div className="pointer-events-none absolute right-1.5 top-1.5 z-10 flex items-center gap-1">
            {item.corrupted && (
              <span className="rounded bg-red-950/90 px-1 py-0.5 text-[9px] font-bold leading-none text-red-400 ring-1 ring-red-500/40">
                腐
              </span>
            )}
            <span className={`h-2 w-2 rounded-full ${rarity.dot}`} />
          </div>
        )}

        {/* Centered full-bleed item artwork or empty slot silhouette */}
        {item && rarity ? (
          item.iconUrl && !failedIcons[item.iconUrl] ? (
            <img
              src={item.iconUrl}
              alt={itemDisplayName(item)}
              onError={() => setFailedIcons((prev) => ({ ...prev, [item.iconUrl!]: true }))}
              className={`h-full w-full object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.85)] transition-transform duration-150 group-hover:scale-105 ${
                opts?.imgPadClass ?? 'px-2 pb-2 pt-5'
              }`}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1 px-2 pt-4 text-center">
              <SlotSilhouette
                slotKey={slotKey}
                className={`${opts?.silhouetteClass ?? 'h-7 w-7'} opacity-60 ${rarity.name}`}
              />
              {!opts?.compact && (
                <span className={`line-clamp-2 text-[10px] font-medium leading-tight ${rarity.name}`}>
                  {itemDisplayBase(item) || itemDisplayName(item)}
                </span>
              )}
            </div>
          )
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 pt-3 text-zinc-700 transition group-hover:text-zinc-500">
            <SlotSilhouette slotKey={slotKey} className={opts?.silhouetteClass ?? 'h-7 w-7'} />
          </div>
        )}
      </button>
    );
  };

  const previewLookupQuery = preview
    ? preview.item.rarity === 'UNIQUE' && preview.item.name
      ? preview.item.name
      : preview.item.baseName || preview.item.name
    : '';
  const previewEnrichment = previewLookupQuery ? lookupCache[previewLookupQuery] : undefined;

  const primaryWeaponSlot = weaponSetTab === 1 ? 'Weapon 1' : 'Weapon 1 Swap';
  const offhandWeaponSlot = weaponSetTab === 1 ? 'Weapon 2' : 'Weapon 2 Swap';

  return (
    <div className="space-y-4">
      {/* Full-Width Character Paper-Doll Stage (No reserved detail sidebar) */}
      <section className="rounded-lg border border-poe-border bg-poe-panel p-4">
        {/* Header bar */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-poe-border/70 pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-poe-gold" />
            <h3 className="text-sm font-semibold text-zinc-100">角色装备</h3>
            <span className="rounded bg-poe-surface px-1.5 py-0.5 text-[11px] text-zinc-400">
              {equippedCount} 件
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Weapon Set I / II Switch */}
            <div className="inline-flex items-center rounded-md border border-poe-border bg-poe-bg p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setWeaponSetTab(1)}
                className={`rounded px-2 py-0.5 font-semibold transition ${
                  weaponSetTab === 1
                    ? 'bg-poe-gold/25 text-poe-gold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                武器组 I
              </button>
              <button
                type="button"
                onClick={() => setWeaponSetTab(2)}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold transition ${
                  weaponSetTab === 2
                    ? 'bg-poe-gold/25 text-poe-gold'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                武器组 II
                {hasSwapWeapons && (
                  <span className="h-1.5 w-1.5 rounded-full bg-poe-gold/80" />
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setImportOpen(true);
                setImportError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-poe-goldDim/80 bg-poe-gold/15 px-3 py-1 text-xs font-semibold text-poe-gold transition hover:border-poe-gold hover:bg-poe-gold/25"
            >
              <Zap className="h-3.5 w-3.5" />
              导入装备
            </button>
          </div>
        </div>

        {/* Centered Authentic PoE2 Paper-Doll Silhouette + Bottom Tray */}
        <div className="mx-auto max-w-[620px] space-y-4">
          <div className="rounded-xl border border-poe-border/60 bg-[radial-gradient(ellipse_at_center,rgba(200,169,110,0.06)_0%,rgba(9,11,16,0.85)_72%)] px-4 py-5 sm:px-6 sm:py-6">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.78fr)_minmax(0,1.16fr)_minmax(0,0.78fr)_minmax(0,1fr)] items-center gap-2.5 sm:gap-3">
              {/* Col 1: Main Hand Weapon */}
              <div className="self-center">
                {renderPaperdollSlot(primaryWeaponSlot, 'h-[208px] sm:h-[228px]', {
                  silhouetteClass: 'h-10 w-10',
                  imgPadClass: 'px-2.5 pb-3 pt-6',
                })}
              </div>

              {/* Col 2: Ring 1 + Gloves */}
              <div className="flex flex-col items-end gap-3 pt-11 sm:pt-14">
                <div className="w-[66px] sm:w-[76px]">
                  {renderPaperdollSlot('Ring 1', 'h-[66px] sm:h-[74px]', {
                    silhouetteClass: 'h-5 w-5',
                    imgPadClass: 'px-1.5 pb-1.5 pt-4',
                    compact: true,
                  })}
                </div>
                <div className="w-full">
                  {renderPaperdollSlot('Gloves', 'h-[92px] sm:h-[104px]', {
                    silhouetteClass: 'h-7 w-7',
                    imgPadClass: 'px-2 pb-2 pt-5',
                  })}
                </div>
              </div>

              {/* Col 3: Helmet -> Body Armour (Focal Point) -> Belt */}
              <div className="flex flex-col gap-3">
                {renderPaperdollSlot('Helmet', 'h-[92px] sm:h-[104px]', {
                  silhouetteClass: 'h-8 w-8',
                  imgPadClass: 'px-2 pb-2 pt-5',
                })}
                {renderPaperdollSlot('Body Armour', 'h-[140px] sm:h-[156px]', {
                  silhouetteClass: 'h-11 w-11',
                  imgPadClass: 'px-2.5 pb-3 pt-6',
                })}
                {renderPaperdollSlot('Belt', 'h-[58px] sm:h-[64px]', {
                  silhouetteClass: 'h-6 w-6',
                  imgPadClass: 'px-3 pb-1.5 pt-4',
                })}
              </div>

              {/* Col 4: Amulet + Ring 2 + Boots */}
              <div className="flex flex-col items-start gap-3">
                <div className="w-[66px] sm:w-[76px]">
                  {renderPaperdollSlot('Amulet', 'h-[62px] sm:h-[70px]', {
                    silhouetteClass: 'h-5 w-5',
                    imgPadClass: 'px-1.5 pb-1.5 pt-4',
                    compact: true,
                  })}
                </div>
                <div className="w-[66px] sm:w-[76px]">
                  {renderPaperdollSlot('Ring 2', 'h-[66px] sm:h-[74px]', {
                    silhouetteClass: 'h-5 w-5',
                    imgPadClass: 'px-1.5 pb-1.5 pt-4',
                    compact: true,
                  })}
                </div>
                <div className="w-full">
                  {renderPaperdollSlot('Boots', 'h-[92px] sm:h-[104px]', {
                    silhouetteClass: 'h-7 w-7',
                    imgPadClass: 'px-2 pb-2 pt-5',
                  })}
                </div>
              </div>

              {/* Col 5: Offhand Weapon / Shield / Focus */}
              <div className="self-center">
                {renderPaperdollSlot(offhandWeaponSlot, 'h-[208px] sm:h-[228px]', {
                  silhouetteClass: 'h-10 w-10',
                  imgPadClass: 'px-2.5 pb-3 pt-6',
                })}
              </div>
            </div>
          </div>

          {/* Flasks, Charms & Jewels */}
          <div className="space-y-3 border-t border-poe-border/70 pt-3">
            <div className="grid gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">药剂</div>
                <div className="grid grid-cols-2 gap-2">
                  {flaskSlots.map((slot) =>
                    renderPaperdollSlot(slot, 'h-[80px]', {
                      silhouetteClass: 'h-6 w-6',
                      imgPadClass: 'px-2 pb-1.5 pt-5',
                      compact: true,
                    }),
                  )}
                </div>
              </div>

              <div className="sm:col-span-7">
                <div className="mb-1.5 text-[11px] font-medium text-zinc-400">护符</div>
                <div className="grid grid-cols-3 gap-2">
                  {charmSlots.map((slot) =>
                    renderPaperdollSlot(slot, 'h-[80px]', {
                      silhouetteClass: 'h-5 w-5',
                      imgPadClass: 'px-2 pb-1.5 pt-5',
                      compact: true,
                    }),
                  )}
                </div>
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                珠宝{jewelSlots.length > 0 ? ` · ${jewelSlots.length}` : ''}
              </div>
              {jewelSlots.length > 0 ? (
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {jewelSlots.map((slot) =>
                    renderPaperdollSlot(slot, 'h-[66px]', {
                      silhouetteClass: 'h-5 w-5',
                      imgPadClass: 'px-1.5 pb-1.5 pt-4',
                      compact: true,
                    }),
                  )}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-poe-border/70 bg-poe-bg/40 px-3 py-2 text-xs text-zinc-600">
                  当前天赋树未镶嵌珠宝
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Item Pool (装备库) */}
      <section className="rounded-lg border border-poe-border bg-poe-panel p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-poe-gold" />
            <h3 className="text-sm font-semibold text-zinc-100">装备库</h3>
            <span className="rounded border border-poe-border bg-poe-surface px-2 py-0.5 text-[11px] text-zinc-400">
              {hideEquipped ? `${basePool.length} / ${itemPool.length} 件` : `${itemPool.length} 件`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setHideEquipped((v) => !v)}
              aria-pressed={hideEquipped}
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                hideEquipped
                  ? 'border-poe-gold bg-poe-gold/20 text-poe-gold'
                  : 'border-poe-border bg-poe-bg text-zinc-400 hover:border-poe-goldDim hover:text-zinc-200'
              }`}
            >
              不显示已装备
            </button>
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
        </div>

        {/* Slot Category Filter Pills */}
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {POOL_CATEGORY_OPTIONS.map((opt) => {
            const count = poolCategoryCounts[opt.id];
            const active = poolCategory === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPoolCategory(opt.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                  active
                    ? 'border-poe-gold bg-poe-gold/20 text-poe-gold'
                    : count > 0
                      ? 'border-poe-border bg-poe-bg/70 text-zinc-300 hover:border-poe-goldDim hover:text-zinc-100'
                      : 'border-poe-border/50 bg-poe-bg/30 text-zinc-600 hover:text-zinc-400'
                }`}
              >
                <span>{opt.label}</span>
                <span className={`tabular-nums text-[10px] ${active ? 'text-poe-gold/90' : 'text-zinc-500'}`}>
                  {count}
                </span>
              </button>
            );
          })}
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
              const previewKey = `pool:${item.id}`;
              const isPinned = pinned?.key === previewKey;
              const slotLabel = equippedSlots[0] ? SLOT_LABELS[equippedSlots[0]] ?? equippedSlots[0] : item.slot;
              const makePoolPreview = (x: number, y: number): ItemPreview => ({
                key: previewKey,
                item,
                slotLabel,
                isEquipped: equippedSlots.length > 0,
                x,
                y,
              });

              return (
                <div
                  key={item.id}
                  data-item-trigger="true"
                  onMouseEnter={(e) => {
                    if (!pinned) setHovered(makePoolPreview(e.clientX, e.clientY));
                  }}
                  onMouseMove={(e) => {
                    if (!pinned) setHovered(makePoolPreview(e.clientX, e.clientY));
                  }}
                  onMouseLeave={() => {
                    setHovered((cur) => (cur?.key === previewKey ? null : cur));
                  }}
                  onClick={(e) => {
                    if (isPinned) {
                      closePreview();
                    } else {
                      setPinned(makePoolPreview(e.clientX, e.clientY));
                      setHovered(null);
                      setShowRawText(false);
                    }
                  }}
                  className={`flex cursor-pointer flex-col justify-between gap-2 rounded-lg border p-3 transition ${
                    isPinned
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
                      onClick={() => void handleCopyItem(item)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition ${
                        copiedItemId === item.id
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-poe-border bg-poe-surface text-zinc-300 hover:border-poe-goldDim hover:text-poe-gold'
                      }`}
                    >
                      {copiedItemId === item.id ? (
                        <>
                          <Check className="h-3 w-3" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制
                        </>
                      )}
                    </button>
                    {onCompareItem && (
                      <button
                        type="button"
                        disabled={busy || (compareLoading && compareItemId === item.id)}
                        onClick={() => void handleCompareItem(item.id)}
                        className="inline-flex items-center gap-1 rounded border border-sky-500/45 bg-sky-500/10 px-2 py-1 text-[11px] font-medium text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-45"
                      >
                        {compareLoading && compareItemId === item.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Scale className="h-3 w-3" />
                        )}
                        对比
                      </button>
                    )}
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

      <GearPriorityNotesSection notes={notes} busy={busy} onSaveNotes={onSaveNotes} />

      {/* Single Floating PoE2 Item Popover (Hover preview + Click pin) */}
      {preview &&
        typeof document !== 'undefined' &&
        (() => {
          const { item, slotLabel, isEquipped } = preview;
          const rarity = RARITY_STYLES[item.rarity] ?? RARITY_STYLES.UNKNOWN;
          const isPinnedView = Boolean(pinned);

          return createPortal(
            <div
              ref={tooltipRef}
              role={isPinnedView ? 'dialog' : 'tooltip'}
              aria-label={itemDisplayName(item)}
              data-testid="item-tooltip"
              style={{
                width: 'min(370px, calc(100vw - 32px))',
                maxHeight: 'min(660px, calc(100vh - 32px))',
                overflowY: 'auto',
              }}
              className={`fixed z-50 overflow-hidden rounded-lg border-2 ${rarity.border} bg-[#0c0e14]/95 shadow-2xl backdrop-blur-md ${
                isPinnedView ? 'select-text' : 'pointer-events-none'
              }`}
            >
              {/* Rarity Header Bar */}
              <div className={`relative border-b ${rarity.border} ${rarity.headerBg} px-4 py-3 text-center`}>
                {isPinnedView && (
                  <button
                    type="button"
                    onClick={closePreview}
                    title="关闭（Esc）"
                    aria-label="关闭装备浮窗"
                    className="absolute right-2.5 top-2.5 rounded p-1 text-zinc-400 transition hover:bg-black/40 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}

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
                <div className={`text-base font-bold leading-snug tracking-wide ${rarity.name}`}>
                  {itemDisplayName(item)}
                </div>
                {item.baseName && itemDisplayBase(item) !== itemDisplayName(item) && (
                  <div className={`text-xs font-medium opacity-90 ${rarity.name}`}>
                    {itemDisplayBase(item)}
                  </div>
                )}
              </div>

              {/* Body Mods */}
              <div className="space-y-2.5 p-3.5 text-center text-xs leading-relaxed">
                {/* Real item artwork */}
                {item.iconUrl && !failedIcons[item.iconUrl] && (
                  <div className="flex justify-center">
                    <img
                      src={item.iconUrl}
                      alt={item.name || item.baseName}
                      onError={() => setFailedIcons((prev) => ({ ...prev, [item.iconUrl!]: true }))}
                      className="max-h-20 max-w-[110px] rounded border border-poe-border/70 bg-black/50 object-contain p-1 shadow-inner"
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
                  <div className="space-y-1 border-t border-poe-border/80 pt-2">
                    {localizedLines(item.runeMods, item.runeModsCn).map((mod, idx) => (
                      <div
                        key={`rune-${idx}`}
                        className={`text-[#52d1c9] ${
                          item.modifierDetails?.rune[idx]?.conditionMet === false ? 'opacity-55' : ''
                        }`}
                      >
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
                  <div className="space-y-1 border-t border-poe-border/80 pt-2">
                    {localizedLines(item.implicitMods, item.implicitModsCn).map((mod, idx) => (
                      <div key={`imp-${idx}`} className="text-[#8fb4ff]">
                        {mod} <span className="text-[10px] opacity-65">(固有)</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Explicit mods */}
                {item.explicitMods.length > 0 ? (
                  <div className="space-y-1 border-t border-poe-border/80 pt-2">
                    {localizedLines(item.explicitMods, item.explicitModsCn).map((mod, idx) => (
                      <div key={`exp-${idx}`} className="font-medium text-[#88aaff]">
                        {mod}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="border-t border-poe-border/80 pt-2 italic text-zinc-600">
                    无显式词缀
                  </div>
                )}

                {/* Corrupted Tag */}
                {item.corrupted && (
                  <div className="border-t border-poe-border/80 pt-2">
                    <span className="text-xs font-bold tracking-wider text-red-500">已腐化</span>
                  </div>
                )}

                {/* poe2db Enrichment description */}
                {previewEnrichment?.description && (
                  <div className="rounded border border-poe-border/70 bg-poe-panel px-3 py-2 text-left text-[11px] text-zinc-300">
                    {previewEnrichment.description}
                  </div>
                )}

                {/* Interactive Action Buttons (shown when pinned) */}
                {isPinnedView && (
                  <>
                    <div className="flex flex-wrap items-center justify-center gap-2 border-t border-poe-border/80 pt-2.5">
                      <button
                        type="button"
                        onClick={() => void handleCopyItem(item)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition ${
                          copiedItemId === item.id
                            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                            : 'border-poe-border bg-poe-surface text-zinc-200 hover:border-poe-goldDim hover:text-poe-gold'
                        }`}
                      >
                        {copiedItemId === item.id ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            复制
                          </>
                        )}
                      </button>

                      {onCompareItem && !isEquipped && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCompareItem(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-45"
                        >
                          <Scale className="h-3.5 w-3.5" />
                          对比
                        </button>
                      )}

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

                      {previewEnrichment?.url ? (
                        <a
                          href={previewEnrichment.url}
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
                          disabled={lookupLoading === previewLookupQuery}
                          onClick={() => void handleLookupItem(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-poe-goldDim/60 bg-poe-surface px-3 py-1.5 text-xs font-medium text-poe-gold transition hover:border-poe-gold hover:bg-poe-gold/15 disabled:opacity-50"
                        >
                          {lookupLoading === previewLookupQuery ? (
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
                        onClick={() => {
                          closePreview();
                          void onRemoveItem(item.id);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-950/30 px-2.5 py-1.5 text-xs text-red-300 transition hover:bg-red-900/40 disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除
                      </button>
                    </div>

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
                          <pre className="mt-1.5 max-h-44 overflow-auto rounded border border-poe-border bg-black/50 p-2.5 font-mono text-[10px] leading-relaxed text-zinc-400">
                            {item.raw}
                          </pre>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>,
            document.body,
          );
        })()}

      {/* Spacious Centered Import Equipment Modal */}
      {importOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => {
              setImportOpen(false);
              setPendingPreview(null);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="导入装备"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-poe-goldDim/80 bg-[#0e1118] shadow-2xl"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between gap-2 border-b border-poe-border bg-gradient-to-r from-poe-gold/15 via-poe-surface to-poe-panel px-5 py-3.5">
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
                      setPendingPreview(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-poe-border bg-poe-bg px-2.5 py-1 text-xs text-zinc-300 transition hover:border-poe-goldDim hover:text-poe-gold"
                  >
                    <ClipboardPaste className="h-3.5 w-3.5" />
                    示例装备
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportOpen(false);
                      setPendingPreview(null);
                    }}
                    className="rounded p-1 text-zinc-400 transition hover:bg-poe-surface hover:text-white"
                    title="关闭（Esc）"
                    aria-label="关闭导入浮窗"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <textarea
                  value={rawText}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    setImportError(null);
                    if (pendingPreview) setPendingPreview(null);
                  }}
                  rows={11}
                  autoFocus
                  placeholder="粘贴游戏内 Ctrl+C / Ctrl+Alt+C 复制的中文或英文装备文本..."
                  className="w-full resize-y rounded-lg border border-poe-border bg-poe-bg p-3.5 font-mono text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-poe-gold"
                />

                {importError && (
                  <div className="rounded-lg border border-red-500/45 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-300">
                    {importError}
                  </div>
                )}

                {/* Translation Warning + Highlighted Untranslated Lines + Second Confirmation */}
                {pendingPreview && (
                  <div className="space-y-3 rounded-lg border border-amber-500/60 bg-amber-950/25 p-4">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold text-amber-300">
                          发现 {pendingPreview.untranslatedLines.length} 处无法翻译的内容，需要二次确认
                        </div>
                        <div className="text-[11px] text-amber-200/80">
                          {!pendingPreview.baseRecognized
                            ? '装备底材未能识别，PoB 可能无法解析这件装备；建议手动改写底材英文名或核对文本。'
                            : '下方高亮行在词典中未匹配到译文，导入时将被忽略且不参与 DPS/防御计算。'}
                        </div>
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto rounded-md border border-poe-border bg-[#090b10] p-2 font-mono text-[11px] leading-relaxed">
                      {pendingPreview.lines.map((line) => {
                        const isUntranslated = line.status === 'untranslated';
                        return (
                          <div
                            key={line.lineNumber}
                            className={`flex items-start justify-between gap-3 rounded px-2 py-0.5 ${
                              isUntranslated
                                ? 'border-l-2 border-amber-400 bg-amber-500/20 text-amber-100'
                                : line.status === 'ignored'
                                  ? 'text-zinc-600'
                                  : 'text-zinc-400'
                            }`}
                          >
                            <div className="min-w-0 flex-1 break-words">
                              <span className="mr-2 inline-block w-5 select-none text-right text-[10px] text-zinc-600">
                                {line.lineNumber}
                              </span>
                              <span>{line.original || ' '}</span>
                            </div>
                            {isUntranslated ? (
                              <span className="shrink-0 rounded bg-amber-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                                {line.reason || '未翻译'}
                              </span>
                            ) : line.status === 'translated' && line.translated ? (
                              <span className="hidden max-w-[44%] shrink-0 truncate text-[10px] text-emerald-400/75 sm:inline">
                                → {line.translated}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-poe-border bg-poe-panel/90 px-5 py-3.5">
                <div>
                  {rawText && (
                    <button
                      type="button"
                      onClick={() => {
                        setRawText('');
                        setPendingPreview(null);
                        setImportError(null);
                      }}
                      className="text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      清空文本
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {pendingPreview ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setPendingPreview(null)}
                        className="rounded-lg border border-poe-border bg-poe-surface px-3 py-2 text-xs font-medium text-zinc-300 transition hover:text-white"
                      >
                        返回修改
                      </button>
                      <button
                        type="button"
                        disabled={importing || busy || !rawText.trim()}
                        onClick={() => void executeImport(rawText.trim())}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-500/20 px-4 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/30 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {importing ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <AlertTriangle className="h-4 w-4" />
                        )}
                        确认忽略未翻译项并导入
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={importing || busy || !rawText.trim()}
                      onClick={() => void handleImportSubmit()}
                      className="inline-flex items-center gap-2 rounded-lg border border-poe-gold bg-gradient-to-r from-[#8b6b33] to-[#c8a96e] px-5 py-2 text-xs font-bold text-[#0b0d12] shadow-md transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {importing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Zap className="h-4 w-4" />
                      )}
                      导入
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Item Comparison Modal (shows only changed stats) */}
      {compareOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
            onClick={() => setCompareOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="装备对比"
              onClick={(e) => e.stopPropagation()}
              className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-poe-goldDim/80 bg-[#0e1118] shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between gap-2 border-b border-poe-border bg-gradient-to-r from-sky-500/10 via-poe-surface to-poe-panel px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-sky-400" />
                  <h2 className="text-sm font-semibold text-zinc-100">装备对比</h2>
                  {compareResult && (
                    <span className="rounded border border-poe-goldDim/50 bg-poe-gold/10 px-2 py-0.5 text-[11px] text-poe-gold">
                      {SLOT_LABELS[compareResult.targetSlot] ?? compareResult.targetSlot}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCompareOpen(false)}
                  className="rounded p-1 text-zinc-400 transition hover:bg-poe-surface hover:text-white"
                  title="关闭（Esc）"
                  aria-label="关闭对比浮窗"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {compareLoading && (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin text-poe-gold" />
                    正在计算替换后的属性变化...
                  </div>
                )}

                {!compareLoading && compareError && (
                  <div className="rounded-lg border border-red-500/45 bg-red-950/40 px-4 py-3 text-xs text-red-300">
                    {compareError}
                  </div>
                )}

                {!compareLoading && compareResult && (() => {
                  const changedMetrics = COMPARE_METRICS.map((spec) => {
                    const beforeVal = Number(compareResult.before[spec.key] ?? 0);
                    const afterVal = Number(compareResult.after[spec.key] ?? 0);
                    const deltaVal = afterVal - beforeVal;
                    return { spec, beforeVal, afterVal, deltaVal };
                  }).filter((m) => Math.abs(m.deltaVal) >= 0.01);

                  const candidateRarity = RARITY_STYLES[compareResult.item.rarity] ?? RARITY_STYLES.UNKNOWN;
                  const currentRarity = compareResult.currentItem
                    ? RARITY_STYLES[compareResult.currentItem.rarity] ?? RARITY_STYLES.UNKNOWN
                    : null;

                  return (
                    <>
                      {/* Slot switcher when item can fit multiple slots (e.g. Ring 1 / Ring 2) */}
                      {compareResult.candidateSlots.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-zinc-400">对比槽位：</span>
                          {compareResult.candidateSlots.map((slot) => {
                            const active = slot === compareResult.targetSlot;
                            return (
                              <button
                                key={slot}
                                type="button"
                                onClick={() => void handleCompareItem(compareResult.item.id, slot)}
                                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
                                  active
                                    ? 'border-poe-gold bg-poe-gold/20 text-poe-gold'
                                    : 'border-poe-border bg-poe-bg text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {SLOT_LABELS[slot] ?? slot}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Current vs Candidate header */}
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-lg border border-poe-border bg-poe-bg/70 px-4 py-3">
                        <div className="min-w-0">
                          <div className="text-[10px] text-zinc-500">当前装备</div>
                          {compareResult.currentItem && currentRarity ? (
                            <div className={`truncate text-xs font-semibold ${currentRarity.name}`}>
                              {itemDisplayName(compareResult.currentItem)}
                            </div>
                          ) : (
                            <div className="text-xs text-zinc-500">空槽位</div>
                          )}
                        </div>
                        <ArrowRight className="h-4 w-4 shrink-0 text-zinc-500" />
                        <div className="min-w-0 text-right">
                          <div className="text-[10px] text-zinc-500">待对比装备</div>
                          <div className={`truncate text-xs font-semibold ${candidateRarity.name}`}>
                            {itemDisplayName(compareResult.item)}
                          </div>
                        </div>
                      </div>

                      {/* Changed metrics only */}
                      {changedMetrics.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-poe-border bg-poe-bg/40 py-10 text-center text-xs text-zinc-400">
                          替换到「{SLOT_LABELS[compareResult.targetSlot] ?? compareResult.targetSlot}」后，各项核心属性均无变化
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                          {changedMetrics.map(({ spec, beforeVal, afterVal, deltaVal }) => {
                            const isPos = deltaVal > 0;
                            const suffix = spec.suffix ?? '';
                            const pct =
                              spec.showPercent && beforeVal > 0
                                ? ((afterVal - beforeVal) / beforeVal) * 100
                                : null;

                            return (
                              <div
                                key={spec.key}
                                className={`rounded-lg border px-3 py-2.5 ${
                                  isPos
                                    ? 'border-emerald-500/40 bg-emerald-500/10'
                                    : 'border-red-500/40 bg-red-500/10'
                                }`}
                              >
                                <div className="text-[11px] text-zinc-300">{spec.label}</div>
                                <div className="mt-1 flex items-center gap-1.5 text-[11px] tabular-nums">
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
                                  className={`mt-1 text-sm font-bold tabular-nums ${
                                    isPos ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {formatDelta(deltaVal, suffix)}
                                  {pct !== null && Math.abs(pct) >= 0.1
                                    ? ` (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%)`
                                    : ''}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Footer */}
              <div className="flex items-center justify-end gap-2 border-t border-poe-border bg-poe-panel/90 px-5 py-3">
                <button
                  type="button"
                  onClick={() => setCompareOpen(false)}
                  className="rounded-lg border border-poe-border bg-poe-surface px-3.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:text-white"
                >
                  关闭
                </button>
                {compareResult && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const targetId = compareResult.item.id;
                      const targetSlot = compareResult.targetSlot;
                      setCompareOpen(false);
                      await onEquipItem(targetId, targetSlot);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-poe-gold bg-poe-gold/20 px-4 py-1.5 text-xs font-semibold text-poe-gold transition hover:bg-poe-gold/30 disabled:opacity-45"
                  >
                    装备到 {SLOT_LABELS[compareResult.targetSlot] ?? compareResult.targetSlot}
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

export default EquipmentView;
