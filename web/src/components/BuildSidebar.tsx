import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileCode2,
  Globe,
  PanelLeftClose,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { StoredBuildMeta } from '../../../shared/types';

export interface BuildSidebarProps {
  builds: StoredBuildMeta[];
  activeBuildId: string | null;
  loading?: boolean;
  refreshingBuildId?: string | null;
  onSelectBuild: (id: string) => void;
  onCreateBuild: () => void;
  onRenameBuild: (id: string, name: string) => Promise<void> | void;
  onDuplicateBuild: (id: string) => Promise<void> | void;
  onDeleteBuild: (id: string) => Promise<void> | void;
  onRefreshPoeBuild: (id: string) => Promise<void> | void;
  onOpenImportModal: () => void;
  onCollapse?: () => void;
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toString();
}

function getSourceBadge(meta: StoredBuildMeta): {
  label: string;
  className: string;
  icon: React.ReactNode;
} {
  const { type, sourceUrl } = meta.source;
  switch (type) {
    case 'poe_oauth':
      return {
        label: 'PoE官方',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
        icon: <ShieldCheck className="h-3 w-3" />,
      };
    case 'url': {
      const isNinja = sourceUrl?.toLowerCase().includes('poe.ninja');
      return {
        label: isNinja ? 'poe.ninja' : '外部链接',
        className: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        icon: <Globe className="h-3 w-3" />,
      };
    }
    case 'build_file':
      return {
        label: '构建文件',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
        icon: <FileCode2 className="h-3 w-3" />,
      };
    case 'code':
    case 'xml':
      return {
        label: type === 'xml' ? 'XML导入' : '分享码',
        className: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
        icon: <FileCode2 className="h-3 w-3" />,
      };
    default:
      return {
        label: '手动',
        className: 'bg-zinc-700/35 text-zinc-300 border-zinc-600/40',
        icon: <Sparkles className="h-3 w-3" />,
      };
  }
}

export const BuildSidebar: React.FC<BuildSidebarProps> = ({
  builds,
  activeBuildId,
  loading = false,
  refreshingBuildId = null,
  onSelectBuild,
  onCreateBuild,
  onRenameBuild,
  onDuplicateBuild,
  onDeleteBuild,
  onRefreshPoeBuild,
  onOpenImportModal,
  onCollapse,
}) => {
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const filteredBuilds = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return builds;
    return builds.filter((b) => {
      const fields = [
        b.name,
        b.className,
        b.ascendClassName,
        b.source.characterName,
        b.source.accountName,
        b.source.league,
        ...b.tags,
      ];
      return fields.some((f) => f?.toLowerCase().includes(q));
    });
  }, [builds, query]);

  const startRename = (build: StoredBuildMeta, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(null);
    setEditingId(build.id);
    setDraftName(build.name);
  };

  const commitRename = async (id: string) => {
    const trimmed = draftName.trim();
    setEditingId(null);
    if (!trimmed) return;
    const original = builds.find((b) => b.id === id);
    if (original && original.name === trimmed) return;
    await onRenameBuild(id, trimmed);
  };

  const cancelRename = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingId(null);
    setDraftName('');
  };

  return (
    <aside className="flex h-full w-full flex-col bg-[#0f121a]/98 border-r border-poe-gold/25 shadow-[12px_0_40px_rgba(0,0,0,0.65)]">
      {/* Sidebar Header */}
      <div className="flex items-center justify-between px-3.5 py-3 border-b border-poe-border/70">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold tracking-wide text-[#f0e6d2] truncate">
            角色与 BD 库
          </h2>
          <span className="num rounded-full bg-poe-surface px-1.5 py-0.5 text-[11px] text-poe-gold border border-poe-gold/25">
            {builds.length}
          </span>
        </div>
        {onCollapse && (
          <button
            type="button"
            onClick={onCollapse}
            className="flex h-7 w-7 items-center justify-center rounded border border-transparent text-zinc-400 transition hover:border-poe-border hover:bg-poe-surface hover:text-poe-gold"
            title="收起角色与 BD 库 (Esc)"
            aria-label="收起角色与 BD 库"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Primary Character Management Actions */}
      <div className="grid grid-cols-2 gap-2 px-3 py-2.5 border-b border-poe-border/60 bg-[#0c0f16]/70">
        <button
          type="button"
          onClick={onCreateBuild}
          className="poe-btn-gold flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium"
          title="新建空白角色 / BD"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>新建角色</span>
        </button>
        <button
          type="button"
          onClick={onOpenImportModal}
          className="poe-btn-ghost flex items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium"
          title="从 PoE 官方、忍者网、分享码或 .build 文件导入"
        >
          <Download className="h-3.5 w-3.5 text-poe-gold" />
          <span>导入 BD</span>
        </button>
      </div>

      {/* Search */}
      <div className="px-3 py-2.5 border-b border-poe-border/50">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索角色、职业、升华、赛季..."
            className="poe-input w-full rounded-md py-1.5 pl-8 pr-7 text-xs"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
              title="清除搜索"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Build List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-2">
        {loading && builds.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-xs text-zinc-500 gap-2">
            <RefreshCw className="h-4 w-4 animate-spin text-poe-gold/70" />
            <span>正在加载角色库...</span>
          </div>
        ) : filteredBuilds.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-poe-border/80 px-4 py-10 text-center">
            <p className="text-xs text-zinc-400">
              {builds.length === 0 ? '尚未保存任何角色或 BD' : '没有匹配搜索条件的 BD'}
            </p>
            {builds.length === 0 && (
              <div className="mt-3 flex flex-col gap-2 w-full">
                <button
                  type="button"
                  onClick={onOpenImportModal}
                  className="poe-btn-gold rounded px-3 py-1.5 text-xs"
                >
                  导入角色 / BD
                </button>
                <button
                  type="button"
                  onClick={onCreateBuild}
                  className="poe-btn-ghost rounded px-3 py-1.5 text-xs"
                >
                  创建空白角色
                </button>
              </div>
            )}
          </div>
        ) : (
          filteredBuilds.map((build) => {
            const isActive = build.id === activeBuildId;
            const isEditing = editingId === build.id;
            const isConfirmingDelete = confirmDeleteId === build.id;
            const isRefreshing = refreshingBuildId === build.id;
            const badge = getSourceBadge(build);
            const displayClass =
              build.ascendClassName && build.ascendClassName !== 'None'
                ? `${build.className} · ${build.ascendClassName}`
                : build.className || '未定职业';

            return (
              <div
                key={build.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (!isEditing) {
                    setConfirmDeleteId(null);
                    onSelectBuild(build.id);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isEditing) {
                    onSelectBuild(build.id);
                  }
                }}
                className={`group relative rounded-lg p-3 cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-gradient-to-br from-[#1d202d] to-[#151822] border-poe-gold/65 shadow-[0_0_16px_rgba(200,169,110,0.12)]'
                    : 'bg-[#131722]/85 border-poe-border/80 hover:border-poe-gold/35 hover:bg-[#171c28]'
                }`}
              >
                {/* Gold Active Indicator Bar */}
                {isActive && (
                  <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-gradient-to-b from-[#e3c78a] to-[#a98544]" />
                )}

                {/* Title Row */}
                <div className="flex items-start justify-between gap-2">
                  {isEditing ? (
                    <div
                      className="flex flex-1 items-center gap-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitRename(build.id);
                          if (e.key === 'Escape') cancelRename();
                        }}
                        autoFocus
                        className="poe-input flex-1 rounded px-2 py-0.5 text-xs min-w-0"
                      />
                      <button
                        type="button"
                        onClick={() => void commitRename(build.id)}
                        className="rounded p-1 text-emerald-400 hover:bg-emerald-500/15"
                        title="保存名称"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelRename}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-700/40"
                        title="取消"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <h3
                      className={`text-[13px] font-semibold leading-snug truncate ${
                        isActive ? 'text-[#f6e8cb]' : 'text-[#e2dbd0]'
                      }`}
                      title={build.name}
                    >
                      {build.name}
                    </h3>
                  )}

                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                  >
                    {badge.icon}
                    {badge.label}
                  </span>
                </div>

                {/* Class & Level */}
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-400">
                  <span className="truncate">{displayClass}</span>
                  <span className="num shrink-0 ml-2 font-medium text-poe-gold/90">
                    Lv. {build.level}
                  </span>
                </div>

                {/* Source Character/League Meta */}
                {build.source.type === 'poe_oauth' && build.source.characterName && (
                  <div className="mt-1 text-[10px] text-emerald-300/75 truncate">
                    {build.source.characterName}
                    {build.source.league ? ` · ${build.source.league}` : ''}
                  </div>
                )}

                {/* Stats Preview */}
                <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded bg-[#0c0f16]/85 px-2 py-1.5 border border-poe-border/60">
                  <div className="flex flex-col">
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500">DPS</span>
                    <span className="num text-[11px] font-semibold text-poe-gold">
                      {formatCompact(build.statsPreview.combinedDPS)}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500">生命</span>
                    <span className="num text-[11px] font-semibold text-[#e06a6a]">
                      {formatCompact(build.statsPreview.life)}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[9px] uppercase tracking-wider text-zinc-500">护盾</span>
                    <span className="num text-[11px] font-semibold text-[#6cc8d8]">
                      {formatCompact(build.statsPreview.energyShield)}
                    </span>
                  </div>
                </div>

                {/* Direct PoE Refresh Action */}
                {build.source.type === 'poe_oauth' && (
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={(e) => {
                      e.stopPropagation();
                      void onRefreshPoeBuild(build.id);
                    }}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded border border-emerald-500/35 bg-emerald-500/10 py-1 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20 hover:border-emerald-400/50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>{isRefreshing ? '正在刷新角色数据...' : '一键刷新角色数据'}</span>
                  </button>
                )}

                {/* Per-Build Utility Actions */}
                {isConfirmingDelete ? (
                  <div
                    className="mt-2 flex items-center justify-between gap-2 rounded border border-red-500/40 bg-red-950/35 px-2 py-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-[11px] text-red-300">确认删除？</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteBuild(build.id);
                        }}
                        className="rounded bg-red-600/80 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-500"
                      >
                        删除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded bg-zinc-700/70 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-600"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex items-center justify-end gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => startRename(build, e)}
                      className="rounded p-1 text-zinc-400 hover:bg-poe-surface hover:text-poe-gold"
                      title="重命名"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDuplicateBuild(build.id);
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-poe-surface hover:text-sky-300"
                      title="复制副本"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingId(null);
                        setConfirmDeleteId(build.id);
                      }}
                      className="rounded p-1 text-zinc-400 hover:bg-red-500/15 hover:text-red-400"
                      title="删除"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Sidebar Footer */}
      <div className="border-t border-poe-border/70 px-3 py-2.5">
        <button
          type="button"
          onClick={onOpenImportModal}
          className="poe-btn-gold flex w-full items-center justify-center gap-1.5 rounded-md py-1.5 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>导入新角色 / 链接 / 文件</span>
        </button>
      </div>
    </aside>
  );
};

export default BuildSidebar;
