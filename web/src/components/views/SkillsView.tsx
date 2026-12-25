import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crown,
  ExternalLink,
  Gem,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  Tag,
  X,
} from 'lucide-react';
import type {
  GemCatalogEntry,
  GemInfo,
  Poe2DbEnrichment,
  SkillsViewProps,
} from '../../../../shared/types';

interface SelectedGemState {
  groupIndex: number;
  groupLabel: string;
  gem: GemInfo;
}

const GEM_SOCKET_STYLE: Record<
  GemInfo['color'],
  { ring: string; bg: string; glow: string; text: string; label: string }
> = {
  red: {
    ring: 'border-red-500/80',
    bg: 'bg-gradient-to-br from-red-500/40 to-red-950/90',
    glow: 'shadow-[0_0_8px_rgba(239,68,68,0.35)]',
    text: 'text-red-300',
    label: '力量',
  },
  green: {
    ring: 'border-emerald-500/80',
    bg: 'bg-gradient-to-br from-emerald-500/40 to-emerald-950/90',
    glow: 'shadow-[0_0_8px_rgba(16,185,129,0.35)]',
    text: 'text-emerald-300',
    label: '敏捷',
  },
  blue: {
    ring: 'border-sky-400/80',
    bg: 'bg-gradient-to-br from-sky-500/40 to-blue-950/90',
    glow: 'shadow-[0_0_8px_rgba(56,189,248,0.35)]',
    text: 'text-sky-300',
    label: '智慧',
  },
  white: {
    ring: 'border-zinc-200/80',
    bg: 'bg-gradient-to-br from-zinc-200/35 to-zinc-800/90',
    glow: 'shadow-[0_0_8px_rgba(244,244,245,0.3)]',
    text: 'text-zinc-200',
    label: '通用',
  },
};

function findEnrichment(
  map: Record<string, Poe2DbEnrichment>,
  name: string,
): Poe2DbEnrichment | undefined {
  return map[name] ?? map[`gem:${name}`] ?? map[name.toLowerCase()] ?? map[`gem:${name.toLowerCase()}`];
}

export const SkillsView: React.FC<SkillsViewProps> = ({
  skillGroups,
  mainSocketGroup,
  busy = false,
  onSelectMainSkill,
  onToggleGroup,
  onToggleGem,
  onAddSocketGroup,
  onLookupPoe2Db,
  onBatchLookupPoe2Db,
  onSearchGemCatalog,
}) => {
  const [enrichmentMap, setEnrichmentMap] = useState<Record<string, Poe2DbEnrichment>>({});
  const [batchLoading, setBatchLoading] = useState(false);
  const requestedNamesRef = useRef<Set<string>>(new Set());

  const [selectedGem, setSelectedGem] = useState<SelectedGemState | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});

  // Add New Skill Group panel state
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Live Gem Catalog search inside Add panel
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogResults, setCatalogResults] = useState<GemCatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Automatically trigger batched poe2db.tw enrichment for visible gems
  const visibleGemNames = useMemo(() => {
    const names = new Set<string>();
    for (const group of skillGroups) {
      for (const gem of group.gems) {
        if (gem.name && gem.name.trim()) {
          names.add(gem.name.trim());
        }
      }
    }
    return Array.from(names);
  }, [skillGroups]);

  useEffect(() => {
    const missing = visibleGemNames.filter(
      (name) => !requestedNamesRef.current.has(name) && !findEnrichment(enrichmentMap, name),
    );
    if (missing.length === 0) return;

    for (const name of missing) {
      requestedNamesRef.current.add(name);
    }

    let cancelled = false;
    const run = async () => {
      setBatchLoading(true);
      try {
        const chunkSize = 40;
        for (let i = 0; i < missing.length; i += chunkSize) {
          const chunk = missing.slice(i, i + chunkSize);
          const result = await onBatchLookupPoe2Db(
            chunk.map((name) => ({ kind: 'gem' as const, name })),
          );
          if (cancelled) return;
          if (result && typeof result === 'object') {
            setEnrichmentMap((prev) => ({ ...prev, ...result }));
          }
        }
      } catch {
        // Keep UI graceful if poe2db enrichment endpoint is unavailable
      } finally {
        if (!cancelled) setBatchLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [visibleGemNames, enrichmentMap, onBatchLookupPoe2Db]);

  // Keep selectedGem snapshot in sync with skillGroups updates (e.g. toggling enabled)
  useEffect(() => {
    if (!selectedGem) return;
    const group = skillGroups.find((g) => g.index === selectedGem.groupIndex);
    const updated = group?.gems.find((g) => g.index === selectedGem.gem.index);
    if (updated && updated !== selectedGem.gem) {
      setSelectedGem({
        groupIndex: group!.index,
        groupLabel: group!.label || group!.slot || `技能组 #${group!.index}`,
        gem: updated,
      });
    } else if (!group) {
      setSelectedGem(null);
    }
  }, [skillGroups, selectedGem]);

  // Debounced live gem catalog search
  useEffect(() => {
    if (!showAddPanel) return;
    const q = catalogQuery.trim();
    if (!q) {
      setCatalogResults([]);
      setCatalogError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const entries = await onSearchGemCatalog(q);
        if (!cancelled) {
          setCatalogResults(Array.isArray(entries) ? entries : []);
        }
      } catch (err) {
        if (!cancelled) {
          setCatalogError(err instanceof Error ? err.message : '搜索宝石目录失败');
          setCatalogResults([]);
        }
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [catalogQuery, showAddPanel, onSearchGemCatalog]);

  const handleRefreshSingleLookup = useCallback(
    async (gemName: string) => {
      setInspectorLoading(true);
      try {
        const result = await onLookupPoe2Db('gem', gemName);
        if (result) {
          setEnrichmentMap((prev) => ({
            ...prev,
            [gemName]: result,
            [`gem:${gemName}`]: result,
          }));
        }
      } catch {
        // Ignore single lookup error cleanly
      } finally {
        setInspectorLoading(false);
      }
    },
    [onLookupPoe2Db],
  );

  const handleSelectGem = useCallback(
    (groupIndex: number, groupLabel: string, gem: GemInfo) => {
      setSelectedGem({ groupIndex, groupLabel, gem });
      if (!findEnrichment(enrichmentMap, gem.name)) {
        void handleRefreshSingleLookup(gem.name);
      }
    },
    [enrichmentMap, handleRefreshSingleLookup],
  );

  const handleAppendCatalogGem = useCallback((entry: GemCatalogEntry) => {
    setPasteText((prev) => {
      const trimmed = prev.trimEnd();
      return trimmed ? `${trimmed}\n${entry.name}` : entry.name;
    });
  }, []);

  const handleSubmitNewGroup = useCallback(async () => {
    const content = pasteText.trim();
    if (!content) {
      setAddError('请输入或选择至少一颗技能宝石');
      return;
    }
    setAddingGroup(true);
    setAddError(null);
    try {
      await onAddSocketGroup(content);
      setPasteText('');
      setCatalogQuery('');
      setCatalogResults([]);
      setShowAddPanel(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : '添加技能组失败');
    } finally {
      setAddingGroup(false);
    }
  }, [pasteText, onAddSocketGroup]);

  const summary = useMemo(() => {
    let activeCount = 0;
    let supportCount = 0;
    let enabledGroups = 0;
    let enrichedCount = 0;
    for (const g of skillGroups) {
      if (g.enabled) enabledGroups++;
      for (const gem of g.gems) {
        if (gem.isSupport) supportCount++;
        else activeCount++;
      }
    }
    for (const name of visibleGemNames) {
      if (findEnrichment(enrichmentMap, name)) enrichedCount++;
    }
    return { activeCount, supportCount, enabledGroups, enrichedCount };
  }, [skillGroups, visibleGemNames, enrichmentMap]);

  const renderGemIcon = (gem: GemInfo, iconUrl?: string, sizeClass = 'h-7 w-7') => {
    const socket = GEM_SOCKET_STYLE[gem.color] ?? GEM_SOCKET_STYLE.white;
    const canShowImg = Boolean(iconUrl) && !failedIcons[iconUrl!];

    return (
      <div
        className={`relative flex shrink-0 items-center justify-center rounded-full border-2 ${socket.ring} ${socket.bg} ${socket.glow} ${sizeClass}`}
        title={`${socket.label}宝石 · ${gem.isSupport ? '辅助' : '主动'}`}
      >
        {canShowImg ? (
          <img
            src={iconUrl}
            alt={gem.name}
            onError={() => setFailedIcons((prev) => ({ ...prev, [iconUrl!]: true }))}
            className="h-full w-full rounded-full object-cover p-0.5"
          />
        ) : gem.isSupport ? (
          <Gem className={`h-3.5 w-3.5 ${socket.text}`} />
        ) : (
          <Sparkles className={`h-3.5 w-3.5 ${socket.text}`} />
        )}
      </div>
    );
  };

  const renderGemRow = (groupIndex: number, groupLabel: string, groupEnabled: boolean, gem: GemInfo) => {
    const enriched = findEnrichment(enrichmentMap, gem.name);
    const iconUrl = gem.iconUrl || enriched?.iconUrl;
    const description = gem.description || enriched?.description;
    const tags = gem.tags && gem.tags.length > 0 ? gem.tags : enriched?.tags || [];
    const isSelected =
      selectedGem?.groupIndex === groupIndex && selectedGem.gem.index === gem.index;
    const activeVisual = groupEnabled && gem.enabled;

    return (
      <div
        key={`${groupIndex}-${gem.index}-${gem.name}`}
        onClick={() => handleSelectGem(groupIndex, groupLabel, gem)}
        className={`group flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition ${
          isSelected
            ? 'border-poe-gold bg-poe-gold/10 ring-1 ring-poe-gold/40'
            : 'border-poe-border/70 bg-poe-bg/60 hover:border-poe-goldDim hover:bg-poe-surface/70'
        } ${!activeVisual ? 'opacity-50' : ''}`}
      >
        {/* Enable/Disable checkbox */}
        <div
          className="pt-1"
          onClick={(e) => {
            e.stopPropagation();
          }}
        >
          <input
            type="checkbox"
            checked={gem.enabled}
            disabled={busy}
            onChange={() => void onToggleGem(groupIndex, gem.index, !gem.enabled)}
            title={gem.enabled ? '禁用此宝石' : '启用此宝石'}
            className="h-4 w-4 cursor-pointer rounded border-poe-border bg-poe-surface accent-[#c8a96e] disabled:cursor-not-allowed"
          />
        </div>

        {/* Gem Socket + Icon */}
        {renderGemIcon(gem, iconUrl, 'h-8 w-8')}

        {/* Gem Details */}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span
                className={`text-sm font-medium ${
                  gem.isSupport ? 'text-zinc-200' : 'text-poe-gem'
                } group-hover:text-zinc-50`}
              >
                {gem.name}
              </span>
              {enriched?.nameCn && (
                <span className="text-xs font-medium text-poe-gold/90">{enriched.nameCn}</span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span className="rounded border border-poe-border bg-poe-surface px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-zinc-200">
                Lv.{gem.level}
                {gem.quality > 0 ? ` / Q${gem.quality}%` : ''}
              </span>
              {enriched?.url && (
                <a
                  href={enriched.url}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title="在 poe2db.tw 查看"
                  className="rounded border border-poe-gem/40 bg-poe-gem/10 p-1 text-teal-300 transition hover:bg-poe-gem/25"
                >
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>

          {/* Tags */}
          {tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.slice(0, 8).map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-poe-surface/90 px-1.5 py-0.5 text-[10px] text-zinc-400"
                >
                  {tag}
                </span>
              ))}
              {tags.length > 8 && (
                <span className="rounded bg-poe-surface/60 px-1.5 py-0.5 text-[10px] text-zinc-500">
                  +{tags.length - 8}
                </span>
              )}
            </div>
          )}

          {/* Description / Stat lines */}
          {description && (
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400">
              {description}
            </p>
          )}
          {gem.statText && gem.statText.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {gem.statText.slice(0, 3).map((line, idx) => (
                <div key={idx} className="text-[11px] text-[#8fb4ff]">
                  {line}
                </div>
              ))}
              {gem.statText.length > 3 && (
                <div className="text-[10px] text-zinc-500">
                  点击查看全部 {gem.statText.length} 条效果...
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  const selectedEnrichment = selectedGem
    ? findEnrichment(enrichmentMap, selectedGem.gem.name)
    : undefined;

  return (
    <div className="flex h-full flex-col gap-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-poe-border bg-poe-panel px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Swords className="h-4 w-4 text-poe-gold" />
            <h2 className="text-sm font-semibold text-zinc-100">技能与辅助宝石</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span className="rounded border border-poe-border bg-poe-surface px-2 py-0.5">
              技能组 <strong className="text-zinc-200">{summary.enabledGroups}</strong>/{skillGroups.length}
            </span>
            <span className="rounded border border-poe-border bg-poe-surface px-2 py-0.5">
              主动 <strong className="text-poe-gem">{summary.activeCount}</strong>
            </span>
            <span className="rounded border border-poe-border bg-poe-surface px-2 py-0.5">
              辅助 <strong className="text-zinc-200">{summary.supportCount}</strong>
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-poe-gem/40 bg-poe-gem/10 px-2 py-0.5 text-teal-300">
              {batchLoading ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Check className="h-3 w-3" />
              )}
              poe2db {summary.enrichedCount}/{visibleGemNames.length}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowAddPanel((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
            showAddPanel
              ? 'border-poe-border bg-poe-surface text-zinc-200 hover:bg-zinc-800'
              : 'border-poe-goldDim bg-poe-gold/15 text-poe-gold hover:bg-poe-gold/25'
          }`}
        >
          {showAddPanel ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          {showAddPanel ? '收起添加面板' : '+ 添加技能组'}
        </button>
      </div>

      {/* Add New Skill Group Panel */}
      {showAddPanel && (
        <div className="rounded-lg border border-poe-goldDim/60 bg-poe-panel p-4 shadow-lg">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-poe-gold">
              <Plus className="h-4 w-4" />
              添加新技能组
            </h3>
            <span className="text-[11px] text-zinc-500">
              支持实时搜索宝石加入，或直接粘贴每行一颗宝石名称
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Left: Live gem catalog search */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-medium text-zinc-300">搜索宝石目录</label>
              <div className="flex items-center gap-2 rounded-lg border border-poe-border bg-poe-bg px-3 py-2 focus-within:border-poe-gold">
                <Search className="h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={catalogQuery}
                  onChange={(e) => setCatalogQuery(e.target.value)}
                  placeholder="输入英文宝石名，例如 Spark, Inspiration..."
                  className="w-full bg-transparent text-xs text-zinc-100 placeholder-zinc-500 outline-none"
                />
                {catalogLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-poe-gold" />}
                {catalogQuery && !catalogLoading && (
                  <button
                    type="button"
                    onClick={() => setCatalogQuery('')}
                    className="text-zinc-500 hover:text-zinc-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {catalogError && (
                <div className="rounded border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
                  {catalogError}
                </div>
              )}

              <div className="max-h-56 overflow-y-auto rounded-lg border border-poe-border bg-poe-bg/70 p-1.5">
                {!catalogQuery.trim() ? (
                  <div className="py-8 text-center text-xs text-zinc-500">
                    输入关键字实时检索 PoE2 主动与辅助宝石
                  </div>
                ) : catalogResults.length === 0 && !catalogLoading ? (
                  <div className="py-8 text-center text-xs text-zinc-500">
                    未找到匹配 &ldquo;{catalogQuery}&rdquo; 的宝石
                  </div>
                ) : (
                  <div className="space-y-1">
                    {catalogResults.map((entry) => {
                      const socket = GEM_SOCKET_STYLE[entry.color] ?? GEM_SOCKET_STYLE.white;
                      return (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleAppendCatalogGem(entry)}
                          className="flex w-full items-start justify-between gap-2 rounded-md border border-transparent px-2.5 py-2 text-left transition hover:border-poe-goldDim/60 hover:bg-poe-surface"
                        >
                          <div className="flex min-w-0 items-start gap-2.5">
                            <span
                              className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full border ${socket.ring} ${socket.bg}`}
                            />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-medium text-zinc-100">
                                  {entry.name}
                                </span>
                                <span
                                  className={`rounded px-1 py-0.5 text-[10px] ${
                                    entry.isSupport
                                      ? 'bg-zinc-800 text-zinc-400'
                                      : 'bg-poe-gem/15 text-teal-300'
                                  }`}
                                >
                                  {entry.isSupport ? '辅助' : '主动'}
                                </span>
                              </div>
                              {entry.tags.length > 0 && (
                                <div className="mt-0.5 truncate text-[10px] text-zinc-500">
                                  {entry.tags.slice(0, 5).join(' · ')}
                                </div>
                              )}
                            </div>
                          </div>
                          <span className="shrink-0 text-[11px] font-medium text-poe-gold">
                            + 加入
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Paste / compose box */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-300">
                  宝石列表（每行一颗宝石）
                </label>
                {pasteText && (
                  <button
                    type="button"
                    onClick={() => setPasteText('')}
                    className="text-[11px] text-zinc-500 hover:text-zinc-300"
                  >
                    清空
                  </button>
                )}
              </div>
              <textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={7}
                placeholder={'Spark\nInspiration\nArcane Tempo\nLightning Infusion'}
                className="flex-1 resize-y rounded-lg border border-poe-border bg-poe-bg p-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder-zinc-600 outline-none focus:border-poe-gold"
              />
              {addError && (
                <div className="rounded border border-red-500/40 bg-red-950/40 px-2.5 py-1.5 text-xs text-red-300">
                  {addError}
                </div>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddPanel(false)}
                  className="rounded-lg border border-poe-border bg-poe-surface px-3 py-1.5 text-xs text-zinc-300 transition hover:text-zinc-100"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={addingGroup || busy || !pasteText.trim()}
                  onClick={() => void handleSubmitNewGroup()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-poe-gold bg-poe-gold/20 px-4 py-1.5 text-xs font-semibold text-poe-gold transition hover:bg-poe-gold/30 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {addingGroup ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  确认添加技能组
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content + Inspector Drawer */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 xl:flex-row">
        {/* Skill Groups List */}
        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {skillGroups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-poe-border bg-poe-panel/60 py-16 text-center">
              <Gem className="mb-3 h-9 w-9 text-zinc-600" />
              <div className="text-sm font-medium text-zinc-300">当前流派暂无技能组</div>
              <div className="mt-1 text-xs text-zinc-500">
                点击右上角 &ldquo;+ 添加技能组&rdquo; 搜索或粘贴宝石来构建技能连结
              </div>
            </div>
          ) : (
            skillGroups.map((group) => {
              const isMain = group.index === mainSocketGroup;
              const groupLabel = group.label || group.slot || `技能组 #${group.index}`;
              const activeGems = group.gems.filter((g) => !g.isSupport);
              const supportGems = group.gems.filter((g) => g.isSupport);

              return (
                <div
                  key={group.index}
                  className={`overflow-hidden rounded-lg border bg-poe-panel transition ${
                    isMain
                      ? 'border-poe-gold/80 shadow-[0_0_20px_rgba(200,169,110,0.12)]'
                      : 'border-poe-border'
                  } ${!group.enabled ? 'opacity-70' : ''}`}
                >
                  {/* Group Card Header */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 ${
                      isMain
                        ? 'border-poe-goldDim/50 bg-gradient-to-r from-poe-gold/15 via-poe-surface to-poe-panel'
                        : 'border-poe-border bg-poe-surface/70'
                    }`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-100">{groupLabel}</span>
                      {group.slot && group.label && (
                        <span className="rounded border border-poe-border bg-poe-bg px-2 py-0.5 text-[11px] text-zinc-400">
                          {group.slot}
                        </span>
                      )}
                      {isMain && (
                        <span className="inline-flex items-center gap-1 rounded border border-poe-gold/70 bg-poe-gold/20 px-2 py-0.5 text-[11px] font-semibold text-poe-gold">
                          <Crown className="h-3 w-3" />
                          主技能
                        </span>
                      )}
                      {group.includeInFullDPS && (
                        <span className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          Full DPS
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {!isMain && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onSelectMainSkill(group.index)}
                          className="inline-flex items-center gap-1 rounded border border-poe-border bg-poe-bg px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-poe-goldDim hover:text-poe-gold disabled:opacity-45"
                        >
                          <Crown className="h-3 w-3" />
                          设为主技能
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void onToggleGroup(group.index, !group.enabled)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-45 ${
                          group.enabled
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-zinc-700 bg-zinc-800/80 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            group.enabled ? 'bg-emerald-400' : 'bg-zinc-500'
                          }`}
                        />
                        {group.enabled ? '已启用' : '已禁用'}
                      </button>
                    </div>
                  </div>

                  {/* Gems Body */}
                  <div className="space-y-3 p-3">
                    {/* Active Skills */}
                    {activeGems.length > 0 && (
                      <div>
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-poe-gem">
                          <Sparkles className="h-3 w-3" />
                          主动技能宝石 ({activeGems.length})
                        </div>
                        <div className="space-y-2">
                          {activeGems.map((gem) =>
                            renderGemRow(group.index, groupLabel, group.enabled, gem),
                          )}
                        </div>
                      </div>
                    )}

                    {/* Support Gems */}
                    {supportGems.length > 0 && (
                      <div>
                        <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
                          <Gem className="h-3 w-3" />
                          辅助宝石 ({supportGems.length})
                        </div>
                        <div className="grid gap-2 md:grid-cols-2">
                          {supportGems.map((gem) =>
                            renderGemRow(group.index, groupLabel, group.enabled, gem),
                          )}
                        </div>
                      </div>
                    )}

                    {group.gems.length === 0 && (
                      <div className="py-4 text-center text-xs text-zinc-500">该技能组暂无宝石</div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* PoE2DB Gem Inspector Panel */}
        {selectedGem && (
          <aside className="w-full shrink-0 rounded-lg border border-poe-goldDim/60 bg-poe-panel shadow-xl xl:sticky xl:top-0 xl:w-96 xl:self-start">
            <div className="flex items-center justify-between border-b border-poe-border bg-poe-surface/80 px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-poe-gold">
                <Gem className="h-3.5 w-3.5" />
                PoE2DB 宝石详情
              </div>
              <button
                type="button"
                onClick={() => setSelectedGem(null)}
                className="rounded p-1 text-zinc-400 transition hover:bg-poe-bg hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-4">
              {/* Top identity */}
              <div className="flex items-start gap-3">
                {renderGemIcon(
                  selectedGem.gem,
                  selectedGem.gem.iconUrl || selectedEnrichment?.iconUrl,
                  'h-12 w-12',
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold leading-snug text-poe-gem">
                    {selectedGem.gem.name}
                  </div>
                  {selectedEnrichment?.nameCn && (
                    <div className="mt-0.5 text-sm font-medium text-poe-gold">
                      {selectedEnrichment.nameCn}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded border border-poe-border bg-poe-surface px-1.5 py-0.5 text-zinc-200">
                      Lv.{selectedGem.gem.level}
                      {selectedGem.gem.quality > 0 ? ` / Q${selectedGem.gem.quality}%` : ''}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 ${
                        selectedGem.gem.isSupport
                          ? 'border-zinc-600 bg-zinc-800 text-zinc-300'
                          : 'border-poe-gem/50 bg-poe-gem/15 text-teal-300'
                      }`}
                    >
                      {selectedGem.gem.isSupport ? '辅助宝石' : '主动技能'}
                    </span>
                    <span className="rounded border border-poe-border bg-poe-bg px-1.5 py-0.5 text-zinc-400">
                      {GEM_SOCKET_STYLE[selectedGem.gem.color]?.label ?? '通用'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Group reference */}
              <div className="rounded-md border border-poe-border/70 bg-poe-bg/60 px-3 py-2 text-xs text-zinc-400">
                所属技能组：<span className="font-medium text-zinc-200">{selectedGem.groupLabel}</span>
              </div>

              {/* Tags */}
              {(() => {
                const tags =
                  selectedGem.gem.tags.length > 0
                    ? selectedGem.gem.tags
                    : selectedEnrichment?.tags || [];
                if (tags.length === 0) return null;
                return (
                  <div>
                    <div className="mb-1.5 flex items-center gap-1 text-[11px] font-medium text-zinc-400">
                      <Tag className="h-3 w-3" />
                      宝石标签
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-poe-border bg-poe-surface px-2 py-0.5 text-[11px] text-zinc-300"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Description */}
              <div className="border-t border-poe-border pt-3">
                <div className="mb-1 text-[11px] font-medium text-zinc-400">技能说明</div>
                {inspectorLoading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-poe-gold" />
                    正在从 poe2db.tw 获取详情...
                  </div>
                ) : selectedGem.gem.description || selectedEnrichment?.description ? (
                  <p className="whitespace-pre-line text-xs leading-relaxed text-zinc-200">
                    {selectedGem.gem.description || selectedEnrichment?.description}
                  </p>
                ) : (
                  <p className="text-xs italic text-zinc-500">暂无详细说明，可尝试刷新查询 poe2db.tw</p>
                )}
              </div>

              {/* Stat Lines */}
              {selectedGem.gem.statText && selectedGem.gem.statText.length > 0 && (
                <div className="border-t border-poe-border pt-3">
                  <div className="mb-1.5 text-[11px] font-medium text-zinc-400">词缀与数值</div>
                  <div className="space-y-1 text-xs leading-relaxed text-[#8fb4ff]">
                    {selectedGem.gem.statText.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2 border-t border-poe-border pt-3">
                <button
                  type="button"
                  disabled={inspectorLoading}
                  onClick={() => void handleRefreshSingleLookup(selectedGem.gem.name)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-poe-border bg-poe-surface px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-poe-goldDim hover:text-poe-gold disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${inspectorLoading ? 'animate-spin' : ''}`} />
                  刷新 poe2db
                </button>
                {selectedEnrichment?.url && (
                  <a
                    href={selectedEnrichment.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-poe-gem/60 bg-poe-gem/15 px-3 py-1.5 text-xs font-semibold text-teal-300 transition hover:bg-poe-gem/25"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    打开 poe2db.tw
                  </a>
                )}
              </div>

              {(selectedGem.gem.gemId || selectedGem.gem.skillId) && (
                <div className="text-[10px] text-zinc-600">
                  {selectedGem.gem.gemId && <div>GemID: {selectedGem.gem.gemId}</div>}
                  {selectedGem.gem.skillId && <div>SkillID: {selectedGem.gem.skillId}</div>}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};

export default SkillsView;
