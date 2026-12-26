import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Gem, Link2, Loader2, Pencil, Plus, Search, Sparkles, Swords, Trash2, X } from 'lucide-react';
import type { GemCatalogEntry, GemInfo, SkillGroupInfo, SkillsViewProps, SupportGemOption } from '../../../../shared/types';
import { localizedText, localizedLines } from '../../../../shared/localization';
import { chineseGemText, gemDetails } from '../../../../shared/gemPresentation';

const usePreviewLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface Preview {
  groupIndex: number;
  gem: GemInfo;
  x: number;
  y: number;
}

interface SupportEditorTarget {
  groupIndex: number;
  groupName: string;
  slotNumber: number;
  existingGem?: GemInfo;
}

const SUPPORT_SLOT_COUNT = 5;

const colors = {
  red: 'border-red-400 text-red-300',
  green: 'border-emerald-400 text-emerald-300',
  blue: 'border-sky-400 text-sky-300',
  white: 'border-zinc-400 text-zinc-200',
};

const dotColors = {
  red: 'bg-red-400',
  green: 'bg-emerald-400',
  blue: 'bg-sky-400',
  white: 'bg-zinc-300',
};

const SIMP_TO_TRAD: Record<string, string> = {
  击: '擊', 准: '準', 闪: '閃', 电: '電', 冻: '凍', 结: '結', 烧: '燒',
  点: '點', 伤: '傷', 范: '範', 围: '圍', 辅: '輔', 宝: '寶', 连: '連',
  锁: '鎖', 链: '鏈', 续: '續', 时: '時', 间: '間', 强: '強', 专: '專', 护: '護',
  蓝: '藍', 灵: '靈', 唤: '喚', 图: '圖', 腾: '騰', 晕: '暈', 触: '觸', 发: '發',
  异: '異', 术: '術', 弹: '彈', 药: '藥', 挥: '揮', 斩: '斬', 锤: '錘', 战: '戰',
  诅: '詛', 记: '記', 冲: '衝', 锋: '鋒', 残: '殘', 毁: '毀', 灭: '滅', 气: '氣',
  储: '儲', 导: '導', 涌: '湧', 动: '動', 稳: '穩', 减: '減', 额: '額', 转: '轉',
  换: '換', 虚: '虛', 双: '雙', 复: '複', 制: '製', 阶: '階', 级: '級', 质: '質',
  机: '機', 势: '勢', 跃: '躍', 压: '壓', 镇: '鎮', 慑: '懾', 惧: '懼', 净: '淨',
  圣: '聖', 惩: '懲', 风: '風', 炽: '熾', 热: '熱', 烬: '燼', 陨: '隕', 钢: '鋼',
  铁: '鐵', 锐: '銳', 极: '極', 终: '終', 绝: '絕', 穷: '窮', 无: '無', 尽: '盡',
  恒: '恆', 滞: '滯', 缓: '緩', 迟: '遲', 钝: '鈍', 废: '廢', 瘫: '癱', 痪: '瘓',
  夺: '奪', 窃: '竊', 统: '統', 领: '領', 阵: '陣', 环: '環', 墙: '牆',
};

function toTraditional(input: string): string {
  let out = '';
  for (const ch of input) out += SIMP_TO_TRAD[ch] ?? ch;
  return out;
}

function fmtSignedDps(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const sign = value > 0 ? '+' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${sign}${(value / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(value).toLocaleString('en-US')}`;
}

export const SkillsView: React.FC<SkillsViewProps> = ({
  skillGroups, characterLevel, busy = false, onRemoveGem, onUpsertGem, onGetSupportOptions, onAddSocketGroup, onSearchGemCatalog,
}) => {
  const [hovered, setHovered] = useState<Preview | null>(null);
  const [pinned, setPinned] = useState<Preview | null>(null);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  // Add socket group panel
  const [showAdd, setShowAdd] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GemCatalogEntry[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [adding, setAdding] = useState(false);

  // Smart support gem slot picker modal
  const [supportEditor, setSupportEditor] = useState<SupportEditorTarget | null>(null);
  const [supportOptions, setSupportOptions] = useState<SupportGemOption[]>([]);
  const [supportLoading, setSupportLoading] = useState(false);
  const [supportQuery, setSupportQuery] = useState('');
  const [supportColor, setSupportColor] = useState<'all' | 'red' | 'green' | 'blue'>('all');
  const [onlyCompatible, setOnlyCompatible] = useState(true);
  const [hideLineage, setHideLineage] = useState(false);
  const [hideUsedElsewhere, setHideUsedElsewhere] = useState(false);
  const [hideOverLevel, setHideOverLevel] = useState(false);
  const [sortBy, setSortBy] = useState<'dps' | 'name'>('dps');
  const [hoveredOptionId, setHoveredOptionId] = useState<string | null>(null);
  const [supportSaving, setSupportSaving] = useState(false);
  const supportInputRef = useRef<HTMLInputElement>(null);

  const tooltipRef = useRef<HTMLDivElement>(null);
  const preview = supportEditor ? null : (pinned || hovered);
  const closePreview = () => { setPinned(null); setHovered(null); setCopied(false); };
  const gemName = (gem: GemInfo) => localizedText(gem.name, gem.nameCn);

  useEffect(() => {
    setHovered(null);
    setPinned(previous => {
      if (!previous) return null;
      const gem = skillGroups.find(group => group.index === previous.groupIndex)?.gems.find(g => g.index === previous.gem.index);
      return gem && gem.name === previous.gem.name ? { ...previous, gem } : null;
    });
  }, [skillGroups]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (supportEditor) setSupportEditor(null);
        else closePreview();
      }
    };
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!tooltipRef.current?.contains(target) && !target.closest('[data-gem-trigger]')) closePreview();
    };
    document.addEventListener('keydown', keydown);
    document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('pointerdown', outside); };
  }, [supportEditor]);

  usePreviewLayoutEffect(() => {
    const position = () => {
      const node = tooltipRef.current;
      if (!node || !preview) return;
      const rect = node.getBoundingClientRect();
      const width = window.innerWidth, height = window.innerHeight;
      const x = preview.x + rect.width + 18 > width - 16 ? preview.x - rect.width - 18 : preview.x + 18;
      node.style.left = `${Math.max(16, Math.min(x, width - rect.width - 16))}px`;
      node.style.top = `${Math.max(16, Math.min(preview.y + 16, height - rect.height - 16))}px`;
    };
    position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [preview]);

  useEffect(() => {
    if (!showAdd || !query.trim()) { setResults([]); setSearchBusy(false); return; }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearchBusy(true);
      try { const entries = await onSearchGemCatalog(query.trim()); if (!cancelled) setResults(entries); }
      catch (err) { if (!cancelled) setError(err instanceof Error ? err.message : '搜尋失敗'); }
      finally { if (!cancelled) setSearchBusy(false); }
    }, 220);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, showAdd, onSearchGemCatalog]);

  // Load real PoB2-ranked compatible support options when the picker opens
  useEffect(() => {
    if (!supportEditor) return;
    window.setTimeout(() => supportInputRef.current?.focus(), 0);
    let cancelled = false;
    setSupportLoading(true);
    setSupportOptions([]);
    setHoveredOptionId(null);

    const load = async () => {
      try {
        if (onGetSupportOptions) {
          const opts = await onGetSupportOptions(supportEditor.groupIndex, supportEditor.existingGem?.index);
          if (!cancelled) {
            setSupportOptions(opts);
            const firstCompat = opts.find(o => o.canSupport && !o.isCurrent) ?? opts[0];
            setHoveredOptionId(firstCompat?.id ?? null);
          }
        } else {
          const catalog = await onSearchGemCatalog('', { supportOnly: true, limit: 300 });
          if (!cancelled) {
            const mapped: SupportGemOption[] = catalog.filter(c => c.isSupport).map(c => ({
              id: c.id,
              name: c.name,
              nameCn: c.nameCn,
              requiredLevel: 1,
              color: c.color,
              canSupport: true,
              dpsDelta: 0,
              dpsDeltaPct: 0,
              baseDPS: 0,
              isCurrent: supportEditor.existingGem?.name.toLowerCase() === c.name.toLowerCase(),
              alreadyInGroup: false,
              usedElsewhere: false,
              statText: c.description ? [c.description] : [],
            }));
            setSupportOptions(mapped);
            setHoveredOptionId(mapped[0]?.id ?? null);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : '載入輔助寶石列表失敗');
      } finally {
        if (!cancelled) setSupportLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [supportEditor, onGetSupportOptions, onSearchGemCatalog]);

  const filteredSupportOptions = useMemo(() => {
    const q = supportQuery.trim().toLowerCase();
    const qTrad = toTraditional(supportQuery.trim()).toLowerCase();
    const hasCompat = supportOptions.some(o => o.canSupport);

    const list = supportOptions.filter(opt => {
      if (onlyCompatible && hasCompat && !opt.canSupport && !opt.isCurrent) return false;
      if (hideLineage && opt.isLineage && !opt.isCurrent) return false;
      if (supportColor !== 'all' && opt.color !== supportColor) return false;
      if (hideUsedElsewhere && opt.usedElsewhere && !opt.isCurrent) return false;
      if (hideOverLevel && characterLevel && opt.requiredLevel > characterLevel && !opt.isCurrent) return false;
      if (q) {
        const nameLower = opt.name.toLowerCase();
        const cnLower = (opt.nameCn || '').toLowerCase();
        const statsMatch = (opt.statTextCn || opt.statText).some(s => {
          const sl = s.toLowerCase();
          return sl.includes(q) || sl.includes(qTrad);
        });
        if (!nameLower.includes(q) && !cnLower.includes(q) && !cnLower.includes(qTrad) && !statsMatch) {
          return false;
        }
      }
      return true;
    });

    if (sortBy === 'name') {
      return [...list].sort((a, b) =>
        localizedText(a.name, a.nameCn).localeCompare(localizedText(b.name, b.nameCn), 'zh-Hant'),
      );
    }
    return list;
  }, [supportOptions, supportQuery, onlyCompatible, hideLineage, supportColor, hideUsedElsewhere, hideOverLevel, characterLevel, sortBy]);

  const previewOption = useMemo(() => {
    if (!filteredSupportOptions.length) return null;
    if (hoveredOptionId) {
      const hit = filteredSupportOptions.find(o => o.id === hoveredOptionId);
      if (hit) return hit;
    }
    return filteredSupportOptions[0];
  }, [filteredSupportOptions, hoveredOptionId]);

  const compatibleCount = useMemo(
    () => supportOptions.filter(o => o.canSupport).length,
    [supportOptions],
  );

  const icon = (gem: GemInfo, small = false) => {
    const url = gem.iconUrl;
    return <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border bg-poe-bg ${colors[gem.color]} ${small ? 'h-6 w-6' : 'h-9 w-9'}`}>
      {url && !failedIcons[url]
        ? <img src={url} alt="" className="h-full w-full object-contain" onError={() => setFailedIcons(previous => ({ ...previous, [url]: true }))} />
        : gem.isSupport ? <Gem className="h-3.5 w-3.5" /> : <Sparkles className="h-4 w-4" />}
    </span>;
  };

  const remove = async (group: SkillGroupInfo, gem: GemInfo) => {
    closePreview(); setError('');
    try { await onRemoveGem(group.index, gem.index); }
    catch (err) { setError(err instanceof Error ? err.message : '移除寶石失敗'); }
  };

  const openSupportEditor = (group: SkillGroupInfo, slotNumber: number, existingGem?: GemInfo) => {
    if (!onUpsertGem || busy) return;
    closePreview();
    setError('');
    const activeNames = group.gems.filter(g => !g.isSupport).map(gemName).join(' / ');
    setSupportQuery('');
    setSupportColor('all');
    setOnlyCompatible(true);
    setSortBy('dps');
    setSupportEditor({
      groupIndex: group.index,
      groupName: activeNames || group.label || '技能組',
      slotNumber,
      existingGem,
    });
  };

  const handleSelectSupport = async (opt: SupportGemOption) => {
    if (!supportEditor || !onUpsertGem || supportSaving) return;
    setSupportSaving(true);
    setError('');
    try {
      await onUpsertGem({
        groupIndex: supportEditor.groupIndex,
        ...(supportEditor.existingGem ? { gemIndex: supportEditor.existingGem.index } : {}),
        gemName: opt.name,
      });
      setSupportEditor(null);
      setSupportQuery('');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改輔助寶石失敗');
    } finally {
      setSupportSaving(false);
    }
  };

  const activeChip = (group: SkillGroupInfo, gem: GemInfo) => {
    const isPinned = pinned?.groupIndex === group.index && pinned.gem.index === gem.index;
    const point = (x: number, y: number): Preview => ({ groupIndex: group.index, gem, x, y });
    const pin = (x: number, y: number) => { setPinned(isPinned ? null : point(x, y)); setHovered(null); setCopied(false); };
    return <div key={gem.index} data-gem-trigger data-gem-name={gem.name} role="button" tabIndex={0}
      aria-label={`查看${gemName(gem)}`} aria-pressed={isPinned}
      onMouseEnter={event => { if (!pinned && !supportEditor) setHovered(point(event.clientX, event.clientY)); }}
      onMouseMove={event => { if (!pinned && !supportEditor) setHovered(point(event.clientX, event.clientY)); }}
      onMouseLeave={() => setHovered(null)}
      onFocus={event => { if (!pinned && !supportEditor) { const rect = event.currentTarget.getBoundingClientRect(); setHovered(point(rect.right, rect.top)); } }}
      onBlur={() => setHovered(null)}
      onClick={event => pin(event.clientX, event.clientY)}
      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); pin(rect.right, rect.top);
      } }}
      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition ${isPinned ? 'border-poe-gold bg-poe-gold/15' : 'border-poe-border bg-poe-bg/70 hover:border-poe-goldDim'}`}>
      {icon(gem, false)}
      <span className="text-sm font-semibold text-zinc-100">{gemName(gem)}</span>
      <span className="text-[10px] text-zinc-400">等級 {gem.level}{gem.quality > 0 ? ` · 品質 ${gem.quality}%` : ''}</span>
      <button type="button" disabled={busy || gem.removable === false} aria-label={`移除${gemName(gem)}`}
        title={gem.removable === false ? '由裝備或天賦提供，請移除來源' : '移除這顆寶石'}
        onClick={event => { event.stopPropagation(); void remove(group, gem); }}
        className="ml-1 rounded p-1 text-zinc-500 hover:bg-red-950/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>;
  };

  const renderSupportSlot = (group: SkillGroupInfo, slotIdx: number, gem?: GemInfo) => {
    const slotNumber = slotIdx + 1;
    if (!gem) {
      return (
        <button
          key={`empty-${group.index}-${slotNumber}`}
          type="button"
          disabled={busy || !onUpsertGem}
          aria-label={`添加輔助寶石到槽位 ${slotNumber}`}
          onClick={() => openSupportEditor(group, slotNumber)}
          className="group flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-dashed border-poe-border/80 bg-poe-bg/30 px-2.5 py-1.5 text-xs text-zinc-500 transition hover:border-poe-goldDim hover:bg-poe-gold/5 hover:text-poe-gold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5 opacity-70 transition group-hover:opacity-100" />
          <span>輔助槽 {slotNumber}</span>
        </button>
      );
    }

    const isPinned = pinned?.groupIndex === group.index && pinned.gem.index === gem.index;
    const point = (x: number, y: number): Preview => ({ groupIndex: group.index, gem, x, y });
    const pin = (x: number, y: number) => {
      setPinned(isPinned ? null : point(x, y));
      setHovered(null);
      setCopied(false);
    };

    return (
      <div
        key={gem.index}
        data-gem-trigger
        data-gem-name={gem.name}
        role="button"
        tabIndex={0}
        aria-label={`查看${gemName(gem)}`}
        aria-pressed={isPinned}
        onMouseEnter={event => { if (!pinned && !supportEditor) setHovered(point(event.clientX, event.clientY)); }}
        onMouseMove={event => { if (!pinned && !supportEditor) setHovered(point(event.clientX, event.clientY)); }}
        onMouseLeave={() => setHovered(null)}
        onFocus={event => { if (!pinned && !supportEditor) { const rect = event.currentTarget.getBoundingClientRect(); setHovered(point(rect.right, rect.top)); } }}
        onBlur={() => setHovered(null)}
        onClick={event => pin(event.clientX, event.clientY)}
        onKeyDown={event => {
          if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            pin(rect.right, rect.top);
          }
        }}
        className={`flex min-h-[42px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition ${
          isPinned ? 'border-poe-gold bg-poe-gold/15' : 'border-poe-border bg-poe-bg/75 hover:border-poe-goldDim'
        }`}
      >
        {icon(gem, true)}
        <span className="min-w-0 flex-1 truncate text-xs text-zinc-200" title={gemName(gem)}>
          {gemName(gem)}
        </span>
        {onUpsertGem && (
          <button
            type="button"
            disabled={busy}
            aria-label={`修改${gemName(gem)}`}
            title="更換這顆輔助寶石"
            onClick={event => { event.stopPropagation(); openSupportEditor(group, slotNumber, gem); }}
            className="shrink-0 rounded p-1 text-zinc-500 hover:bg-poe-gold/15 hover:text-poe-gold disabled:cursor-not-allowed disabled:opacity-30"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          disabled={busy || gem.removable === false}
          aria-label={`移除${gemName(gem)}`}
          title={gem.removable === false ? '由裝備或天賦提供，請移除來源' : '移除這顆寶石'}
          onClick={event => { event.stopPropagation(); void remove(group, gem); }}
          className="shrink-0 rounded p-1 text-zinc-500 hover:bg-red-950/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  const detail = preview ? gemDetails(preview.gem) : null;
  const activeCount = skillGroups.flatMap(group => group.gems).filter(gem => !gem.isSupport).length;
  const supportCount = skillGroups.flatMap(group => group.gems).filter(gem => gem.isSupport).length;

  return <div className="flex min-h-full flex-col gap-3 p-4" data-testid="skills-view">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-poe-border bg-poe-panel px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <Swords className="h-4 w-4 text-poe-gold" /><h2 className="text-sm font-semibold">技能與輔助寶石</h2>
        <span className="text-xs text-zinc-400">主動 {activeCount} · 輔助 {supportCount}</span>
      </div>
      <button type="button" disabled={busy} onClick={() => setShowAdd(!showAdd)} className="inline-flex items-center gap-1 rounded border border-poe-goldDim px-3 py-1.5 text-xs text-poe-gold disabled:opacity-50">
        {showAdd ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />} {showAdd ? '取消' : '添加技能組'}
      </button>
    </div>
    {error && <div role="alert" className="rounded border border-red-800 bg-red-950/30 p-2 text-xs text-red-300">{error}</div>}
    {showAdd && <form className="space-y-3 rounded-lg border border-poe-goldDim bg-poe-panel p-4" onSubmit={async event => {
      event.preventDefault(); if (!pasteText.trim() || busy || adding) return;
      setAdding(true); setError('');
      try { await onAddSocketGroup(pasteText.trim()); setPasteText(''); setQuery(''); setShowAdd(false); }
      catch (err) { setError(err instanceof Error ? err.message : '添加技能組失敗'); }
      finally { setAdding(false); }
    }}>
      <div className="flex items-center gap-2"><Search className="h-4 w-4 text-zinc-500" /><input aria-label="搜尋寶石" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜尋寶石名稱（中文或英文）" className="min-w-0 flex-1 rounded border border-poe-border bg-poe-bg p-2 text-xs" />{searchBusy && <Loader2 className="h-4 w-4 animate-spin" />}</div>
      {results.length > 0 && <div className="flex max-h-40 flex-wrap gap-1.5 overflow-auto">{results.map(entry => <button key={entry.id} type="button" onClick={() => setPasteText(text => [text.trimEnd(), entry.name].filter(Boolean).join('\n'))} className="rounded border border-poe-border px-2 py-1 text-xs hover:border-poe-goldDim">{localizedText(entry.name, entry.nameCn)}{entry.isSupport ? ' · 輔助' : ''}</button>)}</div>}
      <textarea aria-label="技能組寶石清單" rows={4} value={pasteText} onChange={event => setPasteText(event.target.value)} placeholder="每行一顆寶石，或貼上 PoB 技能組" className="w-full rounded border border-poe-border bg-poe-bg p-2 text-xs" />
      <button disabled={busy || adding || !pasteText.trim()} className="rounded border border-poe-goldDim bg-poe-gold/15 px-3 py-1.5 text-xs text-poe-gold disabled:opacity-40">{adding ? '添加中…' : '添加技能組'}</button>
    </form>}
    {skillGroups.length === 0 && <div className="rounded-lg border border-dashed border-poe-border py-16 text-center text-sm text-zinc-500">尚未添加技能寶石</div>}
    {skillGroups.map(group => {
      const activeGems = group.gems.filter(gem => !gem.isSupport);
      const supportGems = group.gems.filter(gem => gem.isSupport);
      const totalSlots = Math.max(SUPPORT_SLOT_COUNT, supportGems.length);
      return (
        <section key={group.index} className="rounded-lg border border-poe-border bg-poe-panel/90" data-skill-group={group.index}>
          {group.label && !group.gems.some(gem => group.label === gem.name || group.label === gem.nameCn)
            && group.label !== activeGems.map(gem => gem.name).join(', ')
            && <div className="px-3.5 pt-2 text-[11px] text-zinc-500">{group.label}</div>}
          <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
            {activeGems.map(gem => activeChip(group, gem))}
            {activeGems.length === 0 && <span className="text-xs text-zinc-500">輔助寶石組</span>}
          </div>
          <div className="flex items-start gap-2.5 border-t border-poe-border/50 bg-poe-bg/40 px-3.5 py-2.5">
            <Link2 className="mt-2.5 h-3.5 w-3.5 shrink-0 text-poe-goldDim" />
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {Array.from({ length: totalSlots }, (_, idx) => renderSupportSlot(group, idx, supportGems[idx]))}
            </div>
          </div>
        </section>
      );
    })}

    {preview && detail && typeof document !== 'undefined' && createPortal(<div ref={tooltipRef} role={pinned ? 'dialog' : 'tooltip'} aria-label={gemName(preview.gem)} data-testid="gem-tooltip"
      style={{ width: 'min(360px, calc(100vw - 32px))', maxHeight: 'min(640px, calc(100vh - 32px))', overflowY: 'auto' }}
      className={`fixed z-50 rounded-lg border border-poe-goldDim bg-[#0d1017]/95 p-4 shadow-2xl backdrop-blur-md ${pinned ? 'select-text' : 'pointer-events-none'}`}>
      <div className="flex items-start gap-3">{icon(preview.gem)}<div className="min-w-0 flex-1">
        <h3 className="text-sm font-bold text-poe-gem">{gemName(preview.gem)}</h3>
        <div className="mt-1 text-[11px] text-zinc-400">等級 {preview.gem.level} · 品質 {preview.gem.quality}% · {preview.gem.isSupport ? '輔助寶石' : '主動技能'}</div>
      </div>{pinned && <button onClick={closePreview} title="關閉（Esc）" aria-label="關閉寶石浮窗" className="text-zinc-400 hover:text-white"><X className="h-4 w-4" /></button>}</div>
      {detail.tags.length > 0 && <div className="mt-3 flex flex-wrap gap-1">{detail.tags.map(tag => <span key={tag} className="rounded bg-poe-surface px-1.5 py-0.5 text-[10px] text-zinc-300">{tag}</span>)}</div>}
      {detail.sections.map((section, index) => <div key={index} className="mt-3 space-y-1 whitespace-pre-line border-t border-poe-border pt-2 text-xs leading-relaxed text-[#8fb4ff]">
        {detail.sections.length > 1 && section.label && <div className="font-semibold text-zinc-200">{section.label}</div>}
        {section.lines.map((line, i) => <div key={i}>{line}</div>)}
      </div>)}
      {detail.description && <p className="mt-3 whitespace-pre-line border-t border-poe-border pt-2 text-xs leading-relaxed text-zinc-400">{detail.description}</p>}
      {pinned && <div className="mt-3 flex items-center gap-3 border-t border-poe-border pt-2 text-[11px] text-zinc-300">
        <button className="inline-flex items-center gap-1 hover:text-poe-gold" onClick={async () => {
          try { await navigator.clipboard.writeText([gemName(preview.gem), ...detail.sections.flatMap(section => [...(detail.sections.length > 1 && section.label ? [section.label] : []), ...section.lines]), detail.description].filter(Boolean).join('\n')); setCopied(true); }
          catch { setError('無法存取剪貼簿，請選取浮窗文字複製'); }
        }}>{copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}複製</button>
        <a href={`https://poe2db.tw/tw/${encodeURIComponent(preview.gem.name.replace(/\s+/g, '_'))}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-poe-gold"><ExternalLink className="h-3 w-3" />poe2db 資料頁</a>
      </div>}
    </div>, document.body)}

    {/* Smart Two-Pane Support Gem Picker Modal (PoB2 Compatibility + Live DPS Ranking + Preview) */}
    {supportEditor && typeof document !== 'undefined' && createPortal(
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        onClick={() => !supportSaving && setSupportEditor(null)}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={supportEditor.existingGem ? '更換輔助寶石' : '添加輔助寶石'}
          className="flex h-[min(80vh,660px)] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-poe-goldDim/80 bg-[#0d1017] shadow-2xl"
          onClick={event => event.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-poe-border px-4 py-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-100">
                {supportEditor.existingGem
                  ? `更換輔助槽 ${supportEditor.slotNumber}（當前：${gemName(supportEditor.existingGem)}）`
                  : `選擇輔助寶石 · 輔助槽 ${supportEditor.slotNumber}`}
              </h3>
              <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                {supportEditor.groupName}
                {!supportLoading && compatibleCount > 0 && ` · 可用 ${compatibleCount} 顆`}
              </p>
            </div>
            <button
              type="button"
              disabled={supportSaving}
              onClick={() => setSupportEditor(null)}
              aria-label="關閉輔助寶石選擇器"
              className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Search & Filter Toolbar */}
          <div className="space-y-2.5 border-b border-poe-border/70 px-4 py-3">
            <div className="flex items-center gap-2 rounded-lg border border-poe-border bg-poe-bg px-3 py-2 focus-within:border-poe-goldDim">
              <Search className="h-4 w-4 shrink-0 text-zinc-500" />
              <input
                ref={supportInputRef}
                value={supportQuery}
                onChange={event => setSupportQuery(event.target.value)}
                placeholder="搜尋輔助寶石名稱或效果（支援簡體 / 繁體 / 英文）"
                className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
              />
              {supportQuery && (
                <button type="button" onClick={() => setSupportQuery('')} className="text-zinc-500 hover:text-zinc-200">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              {(supportLoading || supportSaving) && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-poe-gold" />}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              {/* Color Filter */}
              <div className="flex flex-wrap items-center gap-1">
                {([
                  ['all', '全部', null],
                  ['red', '力量', 'bg-red-400'],
                  ['green', '敏捷', 'bg-emerald-400'],
                  ['blue', '智慧', 'bg-sky-400'],
                ] as const).map(([key, label, dot]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSupportColor(key)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition ${
                      supportColor === key
                        ? 'border-poe-gold/70 bg-poe-gold/15 text-poe-gold'
                        : 'border-poe-border bg-poe-bg/60 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {dot && <span className={`h-2 w-2 rounded-full ${dot}`} />}
                    {label}
                  </button>
                ))}
              </div>

              {/* Behavior Filters & Sort */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setOnlyCompatible(v => !v)}
                  className={`rounded-md border px-2 py-1 transition ${
                    onlyCompatible
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-poe-border bg-poe-bg/60 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  僅顯示可用
                </button>
                <button
                  type="button"
                  onClick={() => setHideLineage(v => !v)}
                  className={`rounded-md border px-2 py-1 transition ${
                    hideLineage
                      ? 'border-[#af6025] bg-[#af6025]/20 text-[#e09356]'
                      : 'border-poe-border bg-poe-bg/60 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  隱藏血統傳奇
                </button>
                <button
                  type="button"
                  onClick={() => setHideUsedElsewhere(v => !v)}
                  className={`rounded-md border px-2 py-1 transition ${
                    hideUsedElsewhere
                      ? 'border-poe-gold/60 bg-poe-gold/15 text-poe-gold'
                      : 'border-poe-border bg-poe-bg/60 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  隱藏其他組已用
                </button>
                {characterLevel !== undefined && (
                  <button
                    type="button"
                    onClick={() => setHideOverLevel(v => !v)}
                    className={`rounded-md border px-2 py-1 transition ${
                      hideOverLevel
                        ? 'border-poe-gold/60 bg-poe-gold/15 text-poe-gold'
                        : 'border-poe-border bg-poe-bg/60 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    ≤ Lv{characterLevel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSortBy(s => (s === 'dps' ? 'name' : 'dps'))}
                  className="rounded-md border border-poe-border bg-poe-bg/60 px-2 py-1 text-zinc-300 hover:border-poe-goldDim hover:text-poe-gold"
                >
                  {sortBy === 'dps' ? '排序：DPS 收益' : '排序：名稱'}
                </button>
              </div>
            </div>
          </div>

          {/* Two-Pane Body: Scannable Ranked List + Instant Effect Preview */}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left List */}
            <div className="flex-1 overflow-y-auto border-r border-poe-border/70 p-2.5">
              {supportLoading ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin text-poe-gold" />
                  <span>正在用 PoB2 計算可用輔助與 DPS 收益…</span>
                </div>
              ) : filteredSupportOptions.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-500">
                  <span>找不到符合條件的輔助寶石</span>
                  {onlyCompatible && (
                    <button
                      type="button"
                      onClick={() => setOnlyCompatible(false)}
                      className="text-poe-gold hover:underline"
                    >
                      顯示全部輔助寶石
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredSupportOptions.map(opt => {
                    const display = localizedText(opt.name, opt.nameCn);
                    const isHoveredOpt = previewOption?.id === opt.id;
                    const overLevel = characterLevel !== undefined && opt.requiredLevel > characterLevel;
                    const isPositive = opt.dpsDeltaPct >= 0.1;
                    const isNegative = opt.dpsDeltaPct <= -0.1;

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={supportSaving || opt.isCurrent}
                        onMouseEnter={() => setHoveredOptionId(opt.id)}
                        onFocus={() => setHoveredOptionId(opt.id)}
                        onClick={() => void handleSelectSupport(opt)}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                          opt.isCurrent
                            ? 'border-poe-gold/60 bg-poe-gold/10 opacity-75'
                            : isHoveredOpt
                              ? 'border-poe-goldDim/80 bg-poe-gold/10'
                              : 'border-transparent bg-poe-panel/40 hover:border-poe-goldDim/70 hover:bg-poe-gold/10'
                        } disabled:cursor-not-allowed`}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          {opt.iconUrl && !failedIcons[opt.iconUrl] ? (
                            <img
                              src={opt.iconUrl}
                              alt=""
                              onError={() => setFailedIcons(prev => ({ ...prev, [opt.iconUrl!]: true }))}
                              className="h-5 w-5 shrink-0 rounded-full border border-poe-border bg-poe-bg object-contain"
                            />
                          ) : (
                            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColors[opt.color]}`} />
                          )}
                          <span className={`truncate text-xs font-medium ${opt.isLineage ? 'text-[#e09356]' : 'text-zinc-100'}`}>{display}</span>
                          {opt.isLineage && (
                            <span className="shrink-0 rounded border border-[#af6025]/60 bg-[#af6025]/15 px-1 py-0.2 text-[9px] text-[#e09356]">
                              傳奇
                            </span>
                          )}
                          {opt.requiredLevel > 1 && (
                            <span
                              className={`shrink-0 text-[10px] ${
                                overLevel ? 'text-amber-400' : 'text-zinc-500'
                              }`}
                            >
                              Lv{opt.requiredLevel}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {opt.isCurrent ? (
                            <span className="rounded border border-poe-gold/50 px-1.5 py-0.5 text-[10px] text-poe-gold">
                              當前
                            </span>
                          ) : opt.alreadyInGroup ? (
                            <span className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              組內已有
                            </span>
                          ) : opt.usedElsewhere ? (
                            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                              其他組已用
                            </span>
                          ) : null}

                          {!opt.canSupport ? (
                            <span className="rounded bg-zinc-800/80 px-1.5 py-0.5 text-[10px] text-zinc-500">
                              不適用
                            </span>
                          ) : opt.isCurrent ? null : isPositive ? (
                            <span className="num rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                              +{opt.dpsDeltaPct.toFixed(1)}%
                            </span>
                          ) : isNegative ? (
                            <span className="num rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-rose-300">
                              {opt.dpsDeltaPct.toFixed(1)}%
                            </span>
                          ) : (
                            <span className="rounded bg-zinc-800/70 px-1.5 py-0.5 text-[10px] text-zinc-400">
                              功能
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right Effect Preview Pane */}
            <div className="hidden w-[290px] shrink-0 flex-col justify-between overflow-y-auto bg-[#0a0c12] p-4 sm:flex">
              {previewOption ? (() => {
                const lines = [...new Set(
                  localizedLines(previewOption.statText, previewOption.statTextCn)
                    .map(chineseGemText)
                    .filter(Boolean),
                )];
                const overLevel = characterLevel !== undefined && previewOption.requiredLevel > characterLevel;
                return (
                  <div className="space-y-3">
                    <div className="flex items-start gap-2.5">
                      {previewOption.iconUrl && !failedIcons[previewOption.iconUrl] ? (
                        <img
                          src={previewOption.iconUrl}
                          alt=""
                          className="h-9 w-9 shrink-0 rounded-full border border-poe-border bg-poe-bg object-contain p-0.5"
                        />
                      ) : (
                        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border bg-poe-bg ${colors[previewOption.color]}`}>
                          <Gem className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-poe-gem">
                          {localizedText(previewOption.name, previewOption.nameCn)}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-400">
                          <span className={overLevel ? 'text-amber-400' : ''}>
                            需求等級 {previewOption.requiredLevel}
                          </span>
                          {previewOption.tier !== undefined && previewOption.tier > 0 && (
                            <span>階級 {previewOption.tier}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {previewOption.canSupport && !previewOption.isCurrent && previewOption.baseDPS > 0 && (
                      <div className="rounded-lg border border-poe-border/80 bg-poe-panel/60 px-3 py-2">
                        <div className="text-[10px] text-zinc-400">預估本技能 DPS 變化</div>
                        <div
                          className={`num mt-0.5 text-sm font-semibold ${
                            previewOption.dpsDeltaPct >= 0.1
                              ? 'text-emerald-300'
                              : previewOption.dpsDeltaPct <= -0.1
                                ? 'text-rose-300'
                                : 'text-zinc-300'
                          }`}
                        >
                          {Math.abs(previewOption.dpsDeltaPct) < 0.1
                            ? '無直接面板 DPS 變化（功能輔助）'
                            : `${fmtSignedDps(previewOption.dpsDelta)} (${previewOption.dpsDeltaPct > 0 ? '+' : ''}${previewOption.dpsDeltaPct.toFixed(1)}%)`}
                        </div>
                      </div>
                    )}

                    {lines.length > 0 && (
                      <div className="space-y-1.5 border-t border-poe-border/70 pt-2.5 text-xs leading-relaxed text-[#8fb4ff]">
                        {lines.map((line, idx) => (
                          <div key={idx} className="whitespace-pre-line">{line}</div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })() : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                  移至左側輔助寶石查看效果
                </div>
              )}

              {previewOption && (
                <div className="mt-4 flex items-center justify-between border-t border-poe-border/70 pt-3 text-xs">
                  <a
                    href={`https://poe2db.tw/tw/${encodeURIComponent(previewOption.name.replace(/\s+/g, '_'))}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-zinc-400 hover:text-poe-gold"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    poe2db
                  </a>
                  {!previewOption.isCurrent && (
                    <button
                      type="button"
                      disabled={supportSaving}
                      onClick={() => void handleSelectSupport(previewOption)}
                      className="rounded-md border border-poe-gold bg-poe-gold/20 px-3 py-1 font-semibold text-poe-gold hover:bg-poe-gold/30 disabled:opacity-45"
                    >
                      {supportEditor.existingGem ? '更換為此寶石' : '插入此寶石'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Footer when editing an existing support */}
          {supportEditor.existingGem && (
            <div className="flex items-center justify-between border-t border-poe-border px-4 py-2 text-xs">
              <span className="text-[11px] text-zinc-500">點擊左側任意寶石即可立即更換</span>
              <button
                type="button"
                disabled={supportSaving || supportEditor.existingGem.removable === false}
                onClick={async () => {
                  const targetGroup = skillGroups.find(g => g.index === supportEditor.groupIndex);
                  const targetGem = supportEditor.existingGem;
                  if (!targetGroup || !targetGem) return;
                  setSupportEditor(null);
                  await remove(targetGroup, targetGem);
                }}
                className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/30 px-2.5 py-1 text-red-300 hover:bg-red-900/40 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                移除當前輔助
              </button>
            </div>
          )}
        </div>
      </div>,
      document.body,
    )}
  </div>;
};

export default SkillsView;
