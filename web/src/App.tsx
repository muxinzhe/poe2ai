import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  CheckCircle2,
  GitFork,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  GemCatalogEntry,
  ImportItemResult,
  PassiveTreeData,
  Poe2DbEnrichment,
  PoeAuthStatus,
  StoredBuildDetail,
  StoredBuildMeta,
} from '../../shared/types';
import { api, type HealthResponse } from './api/client';
import { BuildSidebar } from './components/BuildSidebar';
import { ImportExportModal, type ImportExportTab } from './components/ImportExportModal';
import { StatsPanel } from './components/StatsPanel';
import { EquipmentView } from './components/views/EquipmentView';
import { PassiveTreeView } from './components/views/PassiveTreeView';
import { SkillsView } from './components/views/SkillsView';

type CenterTab = 'passive' | 'skills' | 'equipment';

interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

const DEFAULT_POE2_CLASSES: Array<{ id: number; name: string }> = [
  { id: 0, name: 'Scion' },
  { id: 1, name: 'Marauder / Warrior' },
  { id: 2, name: 'Ranger' },
  { id: 3, name: 'Witch' },
  { id: 4, name: 'Duelist / Mercenary' },
  { id: 5, name: 'Templar' },
  { id: 6, name: 'Shadow / Monk' },
];

export default function App() {
  // Engine & Auth status
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [authStatus, setAuthStatus] = useState<PoeAuthStatus>({
    authenticated: false,
    hasRefreshToken: false,
  });

  // Builds library & active build
  const [builds, setBuilds] = useState<StoredBuildMeta[]>([]);
  const [buildsLoading, setBuildsLoading] = useState(true);
  const [activeBuild, setActiveBuild] = useState<StoredBuildDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshingBuildId, setRefreshingBuildId] = useState<string | null>(null);
  const [lastImportResult, setLastImportResult] = useState<ImportItemResult | null>(null);

  // Center navigation & lazy-loaded passive tree cache
  const [activeTab, setActiveTab] = useState<CenterTab>('passive');
  const [treeData, setTreeData] = useState<PassiveTreeData | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const treeRequestedRef = useRef(false);

  // Level input draft inside top header
  const [levelDraft, setLevelDraft] = useState('1');

  // Modals
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importModalTab, setImportModalTab] = useState<ImportExportTab>('poe');
  const [newBuildModalOpen, setNewBuildModalOpen] = useState(false);
  const [newBuildName, setNewBuildName] = useState('');
  const [newBuildClassId, setNewBuildClassId] = useState<number>(2);
  const [newBuildLevel, setNewBuildLevel] = useState<string>('1');

  // Notifications
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    },
    []
  );

  // Sync level draft when active build changes
  useEffect(() => {
    if (activeBuild) {
      setLevelDraft(String(activeBuild.state.level));
    }
  }, [activeBuild?.meta.id, activeBuild?.state.level]);

  // Helper to merge updated build detail into both activeBuild and sidebar list
  const applyBuildDetail = useCallback((detail: StoredBuildDetail) => {
    setActiveBuild(detail);
    setBuilds((prev) => {
      const idx = prev.findIndex((b) => b.id === detail.meta.id);
      if (idx === -1) return [detail.meta, ...prev];
      const next = [...prev];
      next[idx] = detail.meta;
      return next;
    });
  }, []);

  // Load health, auth status, and build list on startup
  useEffect(() => {
    let cancelled = false;

    const loadInitial = async () => {
      setBuildsLoading(true);

      const healthTask = api
        .health()
        .then((res) => {
          if (!cancelled) {
            setHealth(res);
            setHealthError(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setHealth(null);
            setHealthError(true);
          }
        });

      const authTask = api.auth
        .status()
        .then((status) => {
          if (!cancelled) setAuthStatus(status);
        })
        .catch(() => {
          // Keep unauthenticated default
        });

      const buildsTask = api.builds
        .list()
        .then(async (res) => {
          if (cancelled) return;
          const list = res.builds || [];
          setBuilds(list);
          if (list.length > 0) {
            try {
              const detail = await api.builds.get(list[0].id);
              if (!cancelled) applyBuildDetail(detail);
            } catch (err) {
              if (!cancelled) {
                showToast(
                  'error',
                  err instanceof Error ? err.message : '加载首个角色详情失败'
                );
              }
            }
          }
        })
        .catch((err) => {
          if (!cancelled) {
            showToast('error', err instanceof Error ? err.message : '加载角色库失败');
          }
        })
        .finally(() => {
          if (!cancelled) setBuildsLoading(false);
        });

      await Promise.allSettled([healthTask, authTask, buildsTask]);
    };

    void loadInitial();
    return () => {
      cancelled = true;
    };
  }, [applyBuildDetail, showToast]);

  // Lazily fetch passive tree data once when user visits Passive Tree tab
  const ensureTreeLoaded = useCallback(async () => {
    if (treeData || treeRequestedRef.current) return;
    treeRequestedRef.current = true;
    setTreeLoading(true);
    try {
      const data = await api.getTree();
      setTreeData(data);
    } catch (err) {
      treeRequestedRef.current = false;
      showToast('error', err instanceof Error ? err.message : '加载天赋树数据失败');
    } finally {
      setTreeLoading(false);
    }
  }, [treeData, showToast]);

  useEffect(() => {
    if (activeTab === 'passive' && activeBuild) {
      void ensureTreeLoaded();
    }
  }, [activeTab, activeBuild, ensureTreeLoaded]);

  // Escape closes new build modal
  useEffect(() => {
    if (!newBuildModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNewBuildModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [newBuildModalOpen]);

  const openImportModal = useCallback((tab: ImportExportTab) => {
    setImportModalTab(tab);
    setImportModalOpen(true);
  }, []);

  // Build CRUD Handlers
  const handleSelectBuild = useCallback(
    async (id: string) => {
      if (activeBuild?.meta.id === id) return;
      setBusy(true);
      setLastImportResult(null);
      try {
        const detail = await api.builds.get(id);
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '切换角色失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild?.meta.id, applyBuildDetail, showToast]
  );

  const handleCreateBuildSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedLevel = Math.min(100, Math.max(1, Number(newBuildLevel) || 1));
    setBusy(true);
    try {
      const detail = await api.builds.create({
        name: newBuildName.trim() || undefined,
        classId: newBuildClassId,
        level: parsedLevel,
      });
      setLastImportResult(null);
      applyBuildDetail(detail);
      setNewBuildModalOpen(false);
      setNewBuildName('');
      setNewBuildLevel('1');
      showToast('success', `已创建角色「${detail.meta.name}」`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '创建角色失败');
    } finally {
      setBusy(false);
    }
  };

  const handleRenameBuild = useCallback(
    async (id: string, name: string) => {
      try {
        const updatedMeta = await api.builds.updateMeta(id, { name });
        setBuilds((prev) => prev.map((b) => (b.id === id ? updatedMeta : b)));
        setActiveBuild((prev) =>
          prev && prev.meta.id === id ? { ...prev, meta: updatedMeta } : prev
        );
        showToast('success', `已重命名为「${updatedMeta.name}」`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '重命名失败');
      }
    },
    [showToast]
  );

  const handleDuplicateBuild = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        const detail = await api.builds.duplicate(id);
        setLastImportResult(null);
        applyBuildDetail(detail);
        showToast('success', `已复制副本「${detail.meta.name}」`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '复制失败');
      } finally {
        setBusy(false);
      }
    },
    [applyBuildDetail, showToast]
  );

  const handleDeleteBuild = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        await api.builds.delete(id);
        const remaining = builds.filter((b) => b.id !== id);
        setBuilds(remaining);
        if (activeBuild?.meta.id === id) {
          setLastImportResult(null);
          if (remaining.length > 0) {
            const nextDetail = await api.builds.get(remaining[0].id);
            applyBuildDetail(nextDetail);
          } else {
            setActiveBuild(null);
          }
        }
        showToast('success', '已删除角色');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '删除失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild?.meta.id, applyBuildDetail, builds, showToast]
  );

  const handleRefreshPoeBuild = useCallback(
    async (id: string) => {
      setRefreshingBuildId(id);
      try {
        const detail = await api.builds.refreshPoe(id);
        setBuilds((prev) => prev.map((b) => (b.id === id ? detail.meta : b)));
        if (activeBuild?.meta.id === id) {
          setActiveBuild(detail);
          setLastImportResult(null);
        }
        showToast('success', `已从 PoE 官方同步「${detail.meta.name}」`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '同步官方角色数据失败');
      } finally {
        setRefreshingBuildId(null);
      }
    },
    [activeBuild?.meta.id, showToast]
  );

  const handleCommitLevel = useCallback(async () => {
    if (!activeBuild) return;
    const num = Math.round(Number(levelDraft));
    if (!Number.isFinite(num)) {
      setLevelDraft(String(activeBuild.state.level));
      return;
    }
    const clamped = Math.min(100, Math.max(1, num));
    setLevelDraft(String(clamped));
    if (clamped === activeBuild.state.level) return;

    setBusy(true);
    try {
      const detail = await api.builds.setLevel(activeBuild.meta.id, clamped);
      applyBuildDetail(detail);
    } catch (err) {
      setLevelDraft(String(activeBuild.state.level));
      showToast('error', err instanceof Error ? err.message : '修改等级失败');
    } finally {
      setBusy(false);
    }
  }, [activeBuild, applyBuildDetail, levelDraft, showToast]);

  // Domain View Callbacks
  const handleToggleNode = useCallback(
    async (nodeId: number) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.togglePassive(activeBuild.meta.id, nodeId);
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '切换天赋节点失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleSelectMainSkill = useCallback(
    async (groupIndex: number) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.setMainSkill(activeBuild.meta.id, groupIndex);
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '切换主技能失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleToggleGroup = useCallback(
    async (groupIndex: number, enabled: boolean) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.toggleSkillGroup(
          activeBuild.meta.id,
          groupIndex,
          enabled
        );
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '切换技能组状态失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleToggleGem = useCallback(
    async (groupIndex: number, gemIndex: number, enabled: boolean) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.toggleGem(
          activeBuild.meta.id,
          groupIndex,
          gemIndex,
          enabled
        );
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '切换宝石状态失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleAddSocketGroup = useCallback(
    async (pasteText: string) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.addSocketGroup(activeBuild.meta.id, pasteText);
        applyBuildDetail(detail);
        showToast('success', '已添加技能组');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '添加技能组失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleImportItem = useCallback(
    async (
      rawText: string,
      slotName?: string,
      equip = true
    ): Promise<ImportItemResult | null> => {
      if (!activeBuild) return null;
      setBusy(true);
      try {
        const res = await api.builds.importItem(activeBuild.meta.id, {
          rawText,
          slotName,
          equip,
        });
        applyBuildDetail(res.build);
        const result: ImportItemResult = {
          item: res.item,
          equippedSlot: res.equippedSlot,
          state: res.state,
          before: res.before,
          after: res.after,
          delta: res.delta,
        };
        setLastImportResult(result);
        showToast('success', `已导入装备「${res.item.name}」`);
        return result;
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '导入装备失败');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleEquipItem = useCallback(
    async (itemId: number, slotName?: string) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.equipItem(activeBuild.meta.id, itemId, slotName);
        applyBuildDetail(detail);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '装备物品失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleRemoveItem = useCallback(
    async (itemId: number) => {
      if (!activeBuild) return;
      setBusy(true);
      try {
        const detail = await api.builds.removeItem(activeBuild.meta.id, itemId);
        applyBuildDetail(detail);
        showToast('success', '已移除装备');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : '移除装备失败');
      } finally {
        setBusy(false);
      }
    },
    [activeBuild, applyBuildDetail, showToast]
  );

  const handleLookupPoe2Db = useCallback(
    async (
      kind: 'gem' | 'item' | 'passive',
      name: string
    ): Promise<Poe2DbEnrichment | null> => {
      try {
        return await api.lookupPoe2Db(kind, name);
      } catch {
        return null;
      }
    },
    []
  );

  const handleBatchLookupPoe2Db = useCallback(
    async (
      items: Array<{ kind: 'gem' | 'item' | 'passive'; name: string }>
    ): Promise<Record<string, Poe2DbEnrichment>> => {
      try {
        return await api.batchLookupPoe2Db(items);
      } catch {
        return {};
      }
    },
    []
  );

  const handleSearchGemCatalog = useCallback(async (query: string): Promise<GemCatalogEntry[]> => {
    try {
      return await api.searchGems(query, 60);
    } catch {
      return [];
    }
  }, []);

  const classOptions = useMemo(() => {
    if (treeData && treeData.classes.length > 0) {
      return treeData.classes.map((c) => ({ id: c.id, name: c.name }));
    }
    return DEFAULT_POE2_CLASSES;
  }, [treeData]);

  const engineDotClass = healthError
    ? 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.65)]'
    : health?.engineReady
    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
    : 'bg-amber-400 animate-pulse shadow-[0_0_8px_rgba(251,191,36,0.65)]';

  const engineTooltip = healthError
    ? '后端服务未连接'
    : health?.engineReady
    ? `PoB-PoE2 引擎就绪 (Tree ${health.treeVersion})`
    : 'PoB-PoE2 引擎初始化中...';

  const activeClassBadge = activeBuild
    ? activeBuild.state.ascendClassName && activeBuild.state.ascendClassName !== 'None'
      ? `${activeBuild.state.className} · ${activeBuild.state.ascendClassName}`
      : activeBuild.state.className
    : '';

  const tabs: Array<{ id: CenterTab; label: string; en: string; icon: React.ReactNode }> = [
    { id: 'passive', label: '天赋树', en: 'Passive Tree', icon: <GitFork className="h-3.5 w-3.5" /> },
    { id: 'skills', label: '技能宝石', en: 'Skills & Supports', icon: <Sparkles className="h-3.5 w-3.5" /> },
    { id: 'equipment', label: '装备 & 一键导入', en: 'Equipment', icon: <Shield className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-poe-bg text-[#e8e1d5]">
      {/* Top Header Bar */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-poe-gold/20 bg-gradient-to-r from-[#0e1118] via-[#121621] to-[#0e1118] px-4 shadow-[0_2px_18px_rgba(0,0,0,0.45)]">
        {/* Left: Brand & Active Build Context */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0 pr-3 border-r border-poe-border/80">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-poe-gold/45 bg-gradient-to-br from-[#2a2214] to-[#12151e] shadow-[0_0_12px_rgba(200,169,110,0.2)]">
              <span className="text-xs font-extrabold tracking-tight text-poe-gold">P2</span>
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-bold tracking-wider text-[#f3dfb7]">PoE2AI</span>
                <span
                  className={`h-2 w-2 rounded-full ${engineDotClass}`}
                  title={engineTooltip}
                />
              </div>
              <div className="text-[10px] text-zinc-500">
                {health?.engineReady ? `Tree ${health.treeVersion}` : healthError ? '引擎离线' : '启动中'}
              </div>
            </div>
          </div>

          {activeBuild ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <h1
                className="truncate text-sm font-semibold text-[#f3e8d2] max-w-[180px] sm:max-w-[260px]"
                title={activeBuild.meta.name}
              >
                {activeBuild.meta.name}
              </h1>
              {activeClassBadge && (
                <span className="hidden md:inline-flex shrink-0 items-center rounded border border-poe-gold/30 bg-poe-gold/10 px-2 py-0.5 text-[11px] font-medium text-[#e9d2a2]">
                  {activeClassBadge}
                </span>
              )}
              <div className="flex shrink-0 items-center gap-1 rounded-md border border-poe-border bg-[#0c0f16] px-1.5 py-0.5">
                <span className="text-[10px] font-medium text-zinc-400">Lv.</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={levelDraft}
                  onChange={(e) => setLevelDraft(e.target.value)}
                  onBlur={() => void handleCommitLevel()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                  aria-label="角色等级"
                  className="no-spinner num w-9 bg-transparent text-center text-xs font-bold text-poe-gold focus:outline-none"
                />
              </div>
              {busy && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-poe-gold/80" />}
            </div>
          ) : (
            <span className="text-xs text-zinc-500 truncate">尚未选中角色 / BD</span>
          )}
        </div>

        {/* Right: PoE OAuth Pill & Quick Actions */}
        <div className="flex items-center gap-2 shrink-0">
          {authStatus.authenticated ? (
            <button
              type="button"
              onClick={() => openImportModal('poe')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/20"
              title="打开 PoE 官方角色列表与刷新"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span className="max-w-[120px] truncate">{authStatus.accountName || 'PoE 已登录'}</span>
              <span className="border-l border-emerald-500/35 pl-1.5 text-emerald-200/90 inline-flex items-center gap-1">
                <RefreshCw className="h-3 w-3" />
                <span>刷新角色</span>
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openImportModal('poe')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-poe-border bg-[#151924] px-3 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-poe-gold/45 hover:text-poe-gold"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-poe-gold/80" />
              <span>登录 PoE</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openImportModal(activeBuild ? 'export' : 'url')}
            className="poe-btn-ghost inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
          >
            <ArrowDownUp className="h-3.5 w-3.5 text-poe-gold" />
            <span>导入 / 导出</span>
          </button>

          <button
            type="button"
            onClick={() => setNewBuildModalOpen(true)}
            className="poe-btn-gold inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建角色</span>
          </button>
        </div>
      </header>

      {/* 3-Column Workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Column: Build Library Sidebar */}
        <div className="w-[260px] xl:w-[280px] shrink-0 h-full overflow-hidden">
          <BuildSidebar
            builds={builds}
            activeBuildId={activeBuild?.meta.id ?? null}
            loading={buildsLoading}
            refreshingBuildId={refreshingBuildId}
            onSelectBuild={(id) => void handleSelectBuild(id)}
            onCreateBuild={() => setNewBuildModalOpen(true)}
            onRenameBuild={handleRenameBuild}
            onDuplicateBuild={handleDuplicateBuild}
            onDeleteBuild={handleDeleteBuild}
            onRefreshPoeBuild={handleRefreshPoeBuild}
            onOpenImportModal={() => openImportModal('poe')}
          />
        </div>

        {/* Center Workspace */}
        <main className="flex flex-1 min-w-0 flex-col overflow-hidden bg-poe-bg">
          {/* Tab Bar */}
          <div className="flex shrink-0 items-center justify-between border-b border-poe-border/80 bg-[#10131c]/95 px-4">
            <nav className="flex items-center gap-1">
              {tabs.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`relative flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium transition border-b-2 ${
                      isActive
                        ? 'border-poe-gold text-[#f3dfb7] bg-poe-gold/[0.06]'
                        : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.02]'
                    }`}
                  >
                    <span className={isActive ? 'text-poe-gold' : 'text-zinc-500'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                    <span className="hidden lg:inline text-[10px] text-zinc-500 font-normal">
                      ({item.en})
                    </span>
                  </button>
                );
              })}
            </nav>

            {activeBuild && (
              <div className="hidden xl:flex items-center gap-3 text-[11px] text-zinc-500">
                <span>
                  已分配天赋：
                  <strong className="num text-zinc-300 font-medium">
                    {activeBuild.state.allocatedNodeIds.length}
                  </strong>
                </span>
                <span>
                  技能组：
                  <strong className="num text-zinc-300 font-medium">
                    {activeBuild.state.skillGroups.length}
                  </strong>
                </span>
              </div>
            )}
          </div>

          {/* Active View Content */}
          <div className="flex-1 min-h-0 overflow-hidden relative">
            {!activeBuild ? (
              <div className="flex h-full items-center justify-center p-6">
                <div className="poe-panel max-w-lg w-full rounded-2xl p-8 text-center shadow-[0_18px_50px_rgba(0,0,0,0.45)]">
                  <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-poe-gold/40 bg-gradient-to-br from-[#2a2113] to-[#121621]">
                    <Sparkles className="h-7 w-7 text-poe-gold" />
                  </div>
                  <h2 className="text-lg font-bold tracking-wide text-[#f4e4c4]">
                    欢迎使用 PoE2AI
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    基于 headless PathOfBuilding-PoE2 引擎的流放之路 2 构建库与实时数值计算器。你可以从官方账号直接同步角色，导入
                    poe.ninja / 分享码 / .build 文件，或新建一个空白角色开始构筑。
                  </p>
                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => openImportModal('poe')}
                      className="poe-btn-gold inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>PoE 官方登录导入角色</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openImportModal('url')}
                      className="poe-btn-ghost inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
                    >
                      <span>导入链接 / 分享码</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewBuildModalOpen(true)}
                      className="poe-btn-ghost inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5 text-poe-gold" />
                      <span>新建空白角色</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : activeTab === 'passive' ? (
              <div className="h-full w-full overflow-hidden">
                <PassiveTreeView
                  treeData={treeData}
                  treeLoading={treeLoading}
                  allocatedNodeIds={activeBuild.state.allocatedNodeIds}
                  classId={activeBuild.state.classId}
                  ascendClassId={activeBuild.state.ascendClassId}
                  className={activeBuild.state.className}
                  ascendClassName={activeBuild.state.ascendClassName}
                  busy={busy}
                  onToggleNode={handleToggleNode}
                  onLookupPoe2Db={handleLookupPoe2Db}
                />
              </div>
            ) : activeTab === 'skills' ? (
              <div className="h-full w-full overflow-y-auto">
                <SkillsView
                  skillGroups={activeBuild.state.skillGroups}
                  mainSocketGroup={activeBuild.state.mainSocketGroup}
                  busy={busy}
                  onSelectMainSkill={handleSelectMainSkill}
                  onToggleGroup={handleToggleGroup}
                  onToggleGem={handleToggleGem}
                  onAddSocketGroup={handleAddSocketGroup}
                  onLookupPoe2Db={handleLookupPoe2Db}
                  onBatchLookupPoe2Db={handleBatchLookupPoe2Db}
                  onSearchGemCatalog={handleSearchGemCatalog}
                />
              </div>
            ) : (
              <div className="h-full w-full overflow-y-auto">
                <EquipmentView
                  equippedItems={activeBuild.state.equippedItems}
                  itemPool={activeBuild.state.itemPool}
                  stats={activeBuild.state.stats}
                  busy={busy}
                  lastImportResult={lastImportResult}
                  onImportItem={handleImportItem}
                  onEquipItem={handleEquipItem}
                  onRemoveItem={handleRemoveItem}
                  onLookupPoe2Db={handleLookupPoe2Db}
                />
              </div>
            )}
          </div>
        </main>

        {/* Right Column: Live Stats Panel */}
        <div className="w-[290px] xl:w-[320px] shrink-0 h-full overflow-hidden">
          <StatsPanel
            stats={activeBuild?.state.stats ?? null}
            level={activeBuild?.state.level}
            lastImportResult={lastImportResult}
            onDismissDelta={() => setLastImportResult(null)}
          />
        </div>
      </div>

      {/* Import / Export Modal */}
      <ImportExportModal
        open={importModalOpen}
        initialTab={importModalTab}
        activeBuild={activeBuild}
        builds={builds}
        authStatus={authStatus}
        onAuthStatusChange={setAuthStatus}
        onBuildImported={(detail) => {
          setLastImportResult(null);
          applyBuildDetail(detail);
          showToast('success', `已导入「${detail.meta.name}」`);
        }}
        onClose={() => setImportModalOpen(false)}
      />

      {/* New Build Modal */}
      {newBuildModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewBuildModalOpen(false);
          }}
        >
          <form
            onSubmit={(e) => void handleCreateBuildSubmit(e)}
            className="poe-panel w-full max-w-md rounded-xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.7)]"
          >
            <div className="flex items-center justify-between border-b border-poe-border/80 px-5 py-3.5 bg-[#121620]">
              <h2 className="text-sm font-semibold text-[#f2e4c7]">新建角色 / BD</h2>
              <button
                type="button"
                onClick={() => setNewBuildModalOpen(false)}
                className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">构建名称</label>
                <input
                  type="text"
                  value={newBuildName}
                  onChange={(e) => setNewBuildName(e.target.value)}
                  placeholder="例如：闪电游侠开荒 / S1 主号"
                  autoFocus
                  className="poe-input w-full rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300">初始职业</label>
                  <select
                    value={newBuildClassId}
                    onChange={(e) => setNewBuildClassId(Number(e.target.value))}
                    className="poe-input w-full rounded-md px-2.5 py-2 text-xs"
                  >
                    {classOptions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300">初始等级</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newBuildLevel}
                    onChange={(e) => setNewBuildLevel(e.target.value)}
                    className="poe-input num w-full rounded-md px-2.5 py-2 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-poe-border/80 bg-[#0e1118] px-5 py-3">
              <button
                type="button"
                onClick={() => setNewBuildModalOpen(false)}
                className="poe-btn-ghost rounded-md px-3.5 py-1.5 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={busy}
                className="poe-btn-gold inline-flex items-center gap-1.5 rounded-md px-4 py-1.5 text-xs"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>创建角色</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-[60] max-w-sm">
          <div
            className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-xs shadow-[0_12px_30px_rgba(0,0,0,0.55)] backdrop-blur ${
              toast.kind === 'success'
                ? 'border-emerald-500/40 bg-[#101c18]/95 text-emerald-200'
                : 'border-rose-500/45 bg-[#1e1215]/95 text-rose-200'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            )}
            <span className="flex-1 break-words">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
