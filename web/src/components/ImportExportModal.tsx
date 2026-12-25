import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileUp,
  FolderOutput,
  Globe,
  Loader2,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type {
  PoeAuthStatus,
  PoeCharacterSummary,
  StoredBuildDetail,
  StoredBuildMeta,
} from '../../../shared/types';
import { api } from '../api/client';

export type ImportExportTab = 'poe' | 'url' | 'file' | 'export';

export interface ImportExportModalProps {
  open: boolean;
  initialTab?: ImportExportTab;
  activeBuild: StoredBuildDetail | null;
  builds: StoredBuildMeta[];
  authStatus: PoeAuthStatus;
  onAuthStatusChange: (status: PoeAuthStatus) => void;
  onBuildImported: (detail: StoredBuildDetail) => void;
  onClose: () => void;
}

const SUPPORTED_PLATFORMS = [
  'poe.ninja',
  'pobb.in',
  'maxroll.gg',
  'poe2db.tw',
  'pob.codes',
  'pastebin',
  'rentry',
  'pob2://',
];

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function detectUrlOrCodeMode(raw: string): 'empty' | 'url' | 'xml' | 'code' {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  if (/^(https?:\/\/|pob2:\/\/)/i.test(trimmed)) return 'url';
  if (trimmed.startsWith('<')) return 'xml';
  return 'code';
}

function detectFileFormat(raw: string): 'empty' | 'build' | 'xml' | 'unknown' {
  const trimmed = raw.trim();
  if (!trimmed) return 'empty';
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'build';
  if (trimmed.startsWith('<')) return 'xml';
  return 'unknown';
}

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  open,
  initialTab = 'poe',
  activeBuild,
  builds,
  authStatus,
  onAuthStatusChange,
  onBuildImported,
  onClose,
}) => {
  const [tab, setTab] = useState<ImportExportTab>(initialTab);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Tab 1: PoE OAuth
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [pollingOauth, setPollingOauth] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [realm, setRealm] = useState('poe2');
  const [characters, setCharacters] = useState<PoeCharacterSummary[]>([]);
  const [loadingChars, setLoadingChars] = useState(false);
  const [importingChar, setImportingChar] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  // Tab 2: URL / Share Code / XML
  const [urlOrCode, setUrlOrCode] = useState('');
  const [urlBuildName, setUrlBuildName] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);

  // Tab 3: File (.build / .xml)
  const [fileContent, setFileContent] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileBuildName, setFileBuildName] = useState('');
  const [fileFormatOverride, setFileFormatOverride] = useState<'auto' | 'build' | 'xml'>('auto');
  const [isDragging, setIsDragging] = useState(false);
  const [importingFile, setImportingFile] = useState(false);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [fileImportedSuccess, setFileImportedSuccess] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 4: Export
  const [exportAuthor, setExportAuthor] = useState('');
  const [exportDescription, setExportDescription] = useState('');
  const [exportTargetPath, setExportTargetPath] = useState('');
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [generatedCode, setGeneratedCode] = useState('');
  const [copiedKey, setCopiedKey] = useState<'code' | 'xml' | null>(null);
  const [savedBuildPath, setSavedBuildPath] = useState<string | null>(null);
  const [defaultBuildDir, setDefaultBuildDir] = useState<string | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setPollingOauth(false);
  }, []);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setNotice(null);
      setImportWarnings([]);
      setFileImportedSuccess(false);
      setSavedBuildPath(null);
      setGeneratedCode('');
      setCopiedKey(null);
    } else {
      stopPolling();
    }
  }, [open, initialTab, stopPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);

  // Escape key closes modal
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const fetchCharacters = useCallback(
    async (targetRealm: string) => {
      setLoadingChars(true);
      setError(null);
      try {
        const res = await api.auth.characters(targetRealm);
        setCharacters(res.characters || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : '获取 PoE 角色列表失败');
      } finally {
        setLoadingChars(false);
      }
    },
    []
  );

  // Auto-load characters when opening PoE tab while authenticated
  useEffect(() => {
    if (open && tab === 'poe' && authStatus.authenticated) {
      void fetchCharacters(realm);
    }
  }, [open, tab, authStatus.authenticated, realm, fetchCharacters]);

  const existingPoeBuildMap = useMemo(() => {
    const map = new Map<string, StoredBuildMeta>();
    for (const b of builds) {
      if (b.source.type === 'poe_oauth' && b.source.characterName) {
        map.set(b.source.characterName, b);
      }
    }
    return map;
  }, [builds]);

  const startPollingStatus = useCallback(() => {
    stopPolling();
    setPollingOauth(true);
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const status = await api.auth.status();
        onAuthStatusChange(status);
        if (status.authenticated) {
          stopPolling();
          setOauthUrl(null);
          setNotice(`已成功登录 PoE 官方账号：${status.accountName || ''}`);
        } else if (status.oauthPending === false) {
          stopPolling();
        }
      } catch {
        // Ignore transient polling errors while user finishes browser flow
      }
    }, 2000);
  }, [onAuthStatusChange, stopPolling]);

  const handleStartOAuth = async () => {
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { authorizeUrl } = await api.auth.login();
      setOauthUrl(authorizeUrl);
      window.open(authorizeUrl, '_blank', 'noopener,noreferrer');
      startPollingStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : '启动 PoE 官方授权失败');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRefreshToken = async () => {
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      const status = await api.auth.refresh();
      onAuthStatusChange(status);
      setNotice('已刷新 PoE 登录令牌');
    } catch (err) {
      setError(err instanceof Error ? err.message : '刷新令牌失败');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.auth.logout();
      stopPolling();
      setOauthUrl(null);
      setCharacters([]);
      onAuthStatusChange({
        authenticated: false,
        hasRefreshToken: false,
      });
      setNotice('已退出 PoE 官方账号登录');
    } catch (err) {
      setError(err instanceof Error ? err.message : '退出登录失败');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleImportCharacter = async (char: PoeCharacterSummary) => {
    setImportingChar(char.name);
    setError(null);
    setNotice(null);
    try {
      const existing = existingPoeBuildMap.get(char.name);
      const detail = await api.auth.importCharacter({
        characterName: char.name,
        realm: char.realm || realm,
        existingBuildId: existing?.id,
      });
      onBuildImported(detail);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `导入角色 ${char.name} 失败`);
    } finally {
      setImportingChar(null);
    }
  };

  const urlCodeMode = useMemo(() => detectUrlOrCodeMode(urlOrCode), [urlOrCode]);

  const handleImportUrlOrCode = async () => {
    const trimmed = urlOrCode.trim();
    if (!trimmed) {
      setError('请粘贴链接、PoB 分享码或 XML 内容');
      return;
    }
    setImportingUrl(true);
    setError(null);
    setNotice(null);
    try {
      const name = urlBuildName.trim() || undefined;
      const detail =
        urlCodeMode === 'url'
          ? await api.builds.importUrl({ url: trimmed, name })
          : await api.builds.importCode({ code: trimmed, name });
      onBuildImported(detail);
      setUrlOrCode('');
      setUrlBuildName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入失败，请检查链接或分享码是否有效');
    } finally {
      setImportingUrl(false);
    }
  };

  const readDroppedFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setFileContent(text);
      setFileName(file.name);
      setFileImportedSuccess(false);
      setImportWarnings([]);
      setError(null);
      if (!fileBuildName.trim()) {
        const base = file.name.replace(/\.(build|json|xml|txt)$/i, '');
        setFileBuildName(base);
      }
    };
    reader.onerror = () => {
      setError('读取文件失败');
    };
    reader.readAsText(file);
  };

  const detectedFileFormat = useMemo(() => {
    if (fileFormatOverride !== 'auto') return fileFormatOverride;
    return detectFileFormat(fileContent);
  }, [fileContent, fileFormatOverride]);

  const handleImportFile = async () => {
    const trimmed = fileContent.trim();
    if (!trimmed) {
      setError('请上传文件或粘贴 .build JSON / PoB XML 内容');
      return;
    }
    setImportingFile(true);
    setError(null);
    setNotice(null);
    setImportWarnings([]);
    setFileImportedSuccess(false);

    try {
      const name = fileBuildName.trim() || undefined;
      if (detectedFileFormat === 'xml') {
        const detail = await api.builds.importCode({ code: trimmed, name });
        onBuildImported(detail);
        onClose();
      } else {
        const result = await api.builds.importBuildFile({ content: trimmed, name });
        onBuildImported({ meta: result.meta, state: result.state, xml: result.xml });
        if (result.warnings && result.warnings.length > 0) {
          setImportWarnings(result.warnings);
          setFileImportedSuccess(true);
          setNotice(`已导入「${result.meta.name}」，存在 ${result.warnings.length} 条兼容性提示`);
        } else {
          onClose();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入构建文件失败，请确认格式正确');
    } finally {
      setImportingFile(false);
    }
  };

  const handleExportBuildFile = async (saveToGameDir: boolean) => {
    if (!activeBuild) return;
    setExportBusy(saveToGameDir ? 'save' : 'download-build');
    setError(null);
    setNotice(null);
    try {
      const res = await api.builds.exportBuildFile(activeBuild.meta.id, {
        author: exportAuthor.trim() || undefined,
        description: exportDescription.trim() || undefined,
        saveToGameDir,
        targetPath: saveToGameDir ? exportTargetPath.trim() || undefined : undefined,
      });
      setDefaultBuildDir(res.defaultDir);
      if (saveToGameDir) {
        setSavedBuildPath(res.savedPath || `${res.defaultDir}/${res.filename}`);
        setNotice(`已保存到游戏 BuildPlanner 目录`);
      } else {
        triggerDownload(res.json, res.filename || `${activeBuild.meta.name}.build`, 'application/json');
        setNotice(`已下载构建文件 ${res.filename}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 .build 文件失败');
    } finally {
      setExportBusy(null);
    }
  };

  const handleGenerateAndCopyCode = async () => {
    if (!activeBuild) return;
    setExportBusy('code');
    setError(null);
    setNotice(null);
    try {
      const res = await api.builds.exportCode(activeBuild.meta.id);
      setGeneratedCode(res.code);
      try {
        await navigator.clipboard.writeText(res.code);
        setCopiedKey('code');
        setNotice('已生成并复制 PoB 分享码到剪贴板');
        window.setTimeout(() => setCopiedKey(null), 2000);
      } catch {
        setNotice('分享码已生成，请手动复制');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成 PoB 分享码失败');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportXml = async (copyOnly = false) => {
    if (!activeBuild) return;
    setExportBusy(copyOnly ? 'copy-xml' : 'download-xml');
    setError(null);
    setNotice(null);
    try {
      const res = await api.builds.exportXml(activeBuild.meta.id);
      if (copyOnly) {
        await navigator.clipboard.writeText(res.xml);
        setCopiedKey('xml');
        setNotice('已复制 PoB XML 到剪贴板');
        window.setTimeout(() => setCopiedKey(null), 2000);
      } else {
        triggerDownload(res.xml, res.filename || `${activeBuild.meta.name}.xml`, 'application/xml');
        setNotice(`已下载 ${res.filename}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 XML 失败');
    } finally {
      setExportBusy(null);
    }
  };

  if (!open) return null;

  const tabs: Array<{ id: ImportExportTab; label: string; icon: React.ReactNode }> = [
    { id: 'poe', label: 'PoE 官方登录导入', icon: <ShieldCheck className="h-3.5 w-3.5" /> },
    { id: 'url', label: '链接 / 分享码导入', icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'file', label: '构建文件 (.build/.xml)', icon: <FileUp className="h-3.5 w-3.5" /> },
    { id: 'export', label: '导出到游戏 & 分享', icon: <Download className="h-3.5 w-3.5" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="poe-panel flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl shadow-[0_24px_70px_rgba(0,0,0,0.72)]">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-poe-border/80 px-5 py-3.5 bg-[#121620]">
          <div>
            <h2 className="text-base font-semibold tracking-wide text-[#f2e4c7]">
              导入 / 导出角色与 BD
            </h2>
            <p className="text-[11px] text-zinc-400">
              支持 PoE 官方授权同步、poe.ninja 等外部链接、分享码及 PoE2 游戏内 .build 文件
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            title="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex overflow-x-auto border-b border-poe-border/80 bg-[#0e1118] px-3 pt-2 gap-1">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`flex shrink-0 items-center gap-1.5 rounded-t-md px-3 py-2 text-xs font-medium border-b-2 transition ${
                  active
                    ? 'border-poe-gold bg-[#151925] text-[#f3dfb8]'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200 hover:bg-white/[0.03]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Feedback Banners */}
        {(error || notice) && (
          <div className="px-5 pt-3 space-y-2">
            {error && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
                <span className="flex-1 break-words">{error}</span>
              </div>
            )}
            {notice && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5" />
                <span className="flex-1 break-words">{notice}</span>
              </div>
            )}
          </div>
        )}

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {/* Tab 1: PoE Official OAuth */}
          {tab === 'poe' && (
            <div className="space-y-4">
              {/* Session Card */}
              <div className="rounded-lg border border-poe-border/80 bg-[#0d1017] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          authStatus.authenticated ? 'bg-emerald-400' : 'bg-zinc-500'
                        }`}
                      />
                      <span className="text-sm font-medium text-[#eee5d5]">
                        {authStatus.authenticated
                          ? `已登录：${authStatus.accountName || 'PoE 账号'}`
                          : '尚未登录 PoE 官方账号'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                      <span>
                        本地持久化会话：
                        {authStatus.hasRefreshToken ? (
                          <span className="text-emerald-300">已保存 refresh token</span>
                        ) : (
                          <span>未保存</span>
                        )}
                      </span>
                      {authStatus.expiresAt && (
                        <span className="num">
                          有效期至：{new Date(authStatus.expiresAt).toLocaleString('zh-CN')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!authStatus.authenticated ? (
                      <button
                        type="button"
                        disabled={authBusy}
                        onClick={() => void handleStartOAuth()}
                        className="poe-btn-gold flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs"
                      >
                        {authBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ExternalLink className="h-3.5 w-3.5" />
                        )}
                        <span>使用 PoB 官方授权登录 PoE</span>
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={() => void handleRefreshToken()}
                          className="poe-btn-ghost flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${authBusy ? 'animate-spin' : ''}`} />
                          <span>刷新令牌</span>
                        </button>
                        <button
                          type="button"
                          disabled={authBusy}
                          onClick={() => void handleLogout()}
                          className="flex items-center gap-1.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>退出登录</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Polling Indicator */}
                {(pollingOauth || oauthUrl) && !authStatus.authenticated && (
                  <div className="mt-3 rounded-md border border-poe-gold/30 bg-poe-gold/10 p-3 text-xs text-[#ecdab5]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-poe-gold" />
                        <span>等待浏览器完成 PoE 官方授权（每 2 秒自动检测状态）...</span>
                      </div>
                      <button
                        type="button"
                        onClick={stopPolling}
                        className="text-[11px] text-zinc-300 underline hover:text-white"
                      >
                        停止检测
                      </button>
                    </div>
                    {oauthUrl && (
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-zinc-300">
                        <span>若浏览器未自动打开：</span>
                        <a
                          href={oauthUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-poe-gold underline hover:text-[#f5ddb0]"
                        >
                          <span>手动打开授权页面</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Character List */}
              {authStatus.authenticated && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold text-[#ece2d1]">我的官方角色列表</h3>
                      <select
                        value={realm}
                        onChange={(e) => setRealm(e.target.value)}
                        className="poe-input rounded px-2 py-1 text-[11px]"
                      >
                        <option value="poe2">poe2</option>
                        <option value="pc">pc</option>
                        <option value="sony">sony</option>
                        <option value="xbox">xbox</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={loadingChars}
                      onClick={() => void fetchCharacters(realm)}
                      className="poe-btn-ghost flex items-center gap-1.5 rounded px-2.5 py-1 text-[11px]"
                    >
                      <RefreshCw className={`h-3 w-3 ${loadingChars ? 'animate-spin' : ''}`} />
                      <span>刷新角色列表</span>
                    </button>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-poe-border/80 bg-[#0d1017]">
                    {loadingChars && characters.length === 0 ? (
                      <div className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-400">
                        <Loader2 className="h-4 w-4 animate-spin text-poe-gold" />
                        <span>正在读取官方角色列表...</span>
                      </div>
                    ) : characters.length === 0 ? (
                      <div className="py-10 text-center text-xs text-zinc-500">
                        当前服务器（{realm}）未找到角色
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-poe-border/70 bg-[#141824] text-[11px] text-zinc-400">
                          <tr>
                            <th className="px-3.5 py-2 font-medium">角色名</th>
                            <th className="px-3 py-2 font-medium">职业 / 升华</th>
                            <th className="px-3 py-2 font-medium">赛季</th>
                            <th className="px-3 py-2 font-medium text-right">等级</th>
                            <th className="px-3.5 py-2 font-medium text-right">操作</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-poe-border/50">
                          {characters.map((char) => {
                            const existing = existingPoeBuildMap.get(char.name);
                            const isBusy = importingChar === char.name;
                            return (
                              <tr
                                key={char.id || `${char.realm}-${char.name}`}
                                className="hover:bg-white/[0.03] transition"
                              >
                                <td className="px-3.5 py-2.5 font-medium text-[#f2e8d5]">
                                  {char.name}
                                  {existing && (
                                    <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 border border-emerald-500/25">
                                      已在库中
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-zinc-300">{char.class}</td>
                                <td className="px-3 py-2.5 text-zinc-400">{char.league}</td>
                                <td className="num px-3 py-2.5 text-right text-poe-gold font-medium">
                                  Lv. {char.level}
                                </td>
                                <td className="px-3.5 py-2.5 text-right">
                                  <button
                                    type="button"
                                    disabled={isBusy || importingChar !== null}
                                    onClick={() => void handleImportCharacter(char)}
                                    className="poe-btn-gold inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px]"
                                  >
                                    {isBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                                    <span>{existing ? '同步更新' : '导入角色'}</span>
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}

              {!authStatus.authenticated && (
                <p className="text-[11px] leading-relaxed text-zinc-500">
                  使用与 PathOfBuilding-PoE2 相同的官方 OAuth 2.0 PKCE 流程（本地回调端口
                  49082–49084），授权后即可一键拉取你的角色装备、技能与天赋，并在左侧库中随时一键刷新。
                </p>
              )}
            </div>
          )}

          {/* Tab 2: URL / Share Code / XML */}
          {tab === 'url' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 text-[11px] text-zinc-400">支持的平台与格式</div>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPORTED_PLATFORMS.map((site) => (
                    <span
                      key={site}
                      className="rounded border border-poe-border bg-[#0d1017] px-2 py-0.5 text-[11px] text-zinc-300"
                    >
                      {site}
                    </span>
                  ))}
                  <span className="rounded border border-poe-gold/25 bg-poe-gold/10 px-2 py-0.5 text-[11px] text-poe-gold">
                    PoB 分享码 / Raw XML
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  自定义构建名称 <span className="text-zinc-500">(可选)</span>
                </label>
                <input
                  type="text"
                  value={urlBuildName}
                  onChange={(e) => setUrlBuildName(e.target.value)}
                  placeholder="留空则自动使用导入数据中的名称"
                  className="poe-input w-full rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-zinc-300">
                    粘贴链接、PoB 分享码或 XML
                  </label>
                  {urlCodeMode !== 'empty' && (
                    <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[10px] font-medium text-sky-300 border border-sky-500/30">
                      {urlCodeMode === 'url'
                        ? '已识别：外部链接导入'
                        : urlCodeMode === 'xml'
                        ? '已识别：Raw XML 导入'
                        : '已识别：PoB 分享码导入'}
                    </span>
                  )}
                </div>
                <textarea
                  rows={8}
                  value={urlOrCode}
                  onChange={(e) => setUrlOrCode(e.target.value)}
                  placeholder="例如：https://poe.ninja/poe2/builds/... 或 https://pobb.in/... 或 pob2://... 或 Base64 分享码"
                  className="poe-input num w-full resize-y rounded-md p-3 text-xs leading-relaxed"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUrlOrCode('');
                    setUrlBuildName('');
                    setError(null);
                  }}
                  className="poe-btn-ghost rounded-md px-3.5 py-2 text-xs"
                >
                  清空
                </button>
                <button
                  type="button"
                  disabled={importingUrl || !urlOrCode.trim()}
                  onClick={() => void handleImportUrlOrCode()}
                  className="poe-btn-gold flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
                >
                  {importingUrl ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  <span>{importingUrl ? '正在解析并导入...' : '立即导入'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Tab 3: Build File (.build / .xml) */}
          {tab === 'file' && (
            <div className="space-y-4">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) readDroppedFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition ${
                  isDragging
                    ? 'border-poe-gold bg-poe-gold/10'
                    : 'border-poe-border bg-[#0d1017] hover:border-poe-gold/50 hover:bg-[#131722]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".build,.json,.xml,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) readDroppedFile(file);
                    e.target.value = '';
                  }}
                />
                <FileCode2 className="h-8 w-8 text-poe-gold/80 mb-2" />
                <p className="text-xs font-medium text-[#eee4d4]">
                  {fileName ? `已选择文件：${fileName}` : '拖拽 .build / .xml 文件到此处，或点击选择'}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  支持 PoE2 游戏内 BuildPlanner JSON (.build) 与 PathOfBuilding XML (.xml)
                </p>
              </div>

              {/* Warnings from .build import */}
              {importWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-500/45 bg-amber-950/30 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>导入警告 / 兼容性提示 ({importWarnings.length})</span>
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-[11px] text-amber-100/90">
                    {importWarnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300">
                    构建名称 <span className="text-zinc-500">(可选)</span>
                  </label>
                  <input
                    type="text"
                    value={fileBuildName}
                    onChange={(e) => setFileBuildName(e.target.value)}
                    placeholder="留空则使用文件内名称"
                    className="poe-input w-full rounded-md px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-zinc-300">格式识别</label>
                  <select
                    value={fileFormatOverride}
                    onChange={(e) =>
                      setFileFormatOverride(e.target.value as 'auto' | 'build' | 'xml')
                    }
                    className="poe-input w-full rounded-md px-2.5 py-1.5 text-xs"
                  >
                    <option value="auto">
                      自动识别（
                      {detectedFileFormat === 'xml'
                        ? 'XML'
                        : detectedFileFormat === 'build'
                        ? '.build'
                        : '待输入'}
                      ）
                    </option>
                    <option value="build">PoE2 .build JSON</option>
                    <option value="xml">PoB .xml</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">
                  或直接粘贴文件内容
                </label>
                <textarea
                  rows={6}
                  value={fileContent}
                  onChange={(e) => {
                    setFileContent(e.target.value);
                    setFileImportedSuccess(false);
                  }}
                  placeholder='{"name": "...", ...} 或 <PathOfBuilding2>...'
                  className="poe-input num w-full resize-y rounded-md p-3 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                {fileImportedSuccess ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="poe-btn-gold rounded-md px-4 py-2 text-xs"
                  >
                    完成并查看构建
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={importingFile || !fileContent.trim()}
                    onClick={() => void handleImportFile()}
                    className="poe-btn-gold flex items-center gap-1.5 rounded-md px-4 py-2 text-xs"
                  >
                    {importingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <FileUp className="h-3.5 w-3.5" />
                    )}
                    <span>{importingFile ? '正在导入...' : '解析并导入文件'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Tab 4: Export */}
          {tab === 'export' && (
            <div className="space-y-4">
              {!activeBuild ? (
                <div className="rounded-lg border border-dashed border-poe-border py-12 text-center text-xs text-zinc-500">
                  当前未选中任何角色或 BD，请先在左侧选择或导入一个构建。
                </div>
              ) : (
                <>
                  {/* PoE2 In-Game .build Export */}
                  <section className="rounded-lg border border-poe-gold/30 bg-[#0d1017] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-[#f1dfbc] flex items-center gap-1.5">
                          <FolderOutput className="h-4 w-4 text-poe-gold" />
                          <span>导出 PoE2 游戏内 BuildPlanner 构建文件 (.build)</span>
                        </h3>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          当前构建：{activeBuild.meta.name}（Lv.{activeBuild.state.level}{' '}
                          {activeBuild.state.className}）
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-[11px] text-zinc-400">作者 (Author)</label>
                        <input
                          type="text"
                          value={exportAuthor}
                          onChange={(e) => setExportAuthor(e.target.value)}
                          placeholder="例如：PoE2AI User"
                          className="poe-input w-full rounded px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-zinc-400">
                          自定义保存路径 <span className="text-zinc-500">(可选)</span>
                        </label>
                        <input
                          type="text"
                          value={exportTargetPath}
                          onChange={(e) => setExportTargetPath(e.target.value)}
                          placeholder="留空则保存到默认 BuildPlanner 目录"
                          className="poe-input w-full rounded px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] text-zinc-400">
                        构筑说明 (Description)
                      </label>
                      <textarea
                        rows={2}
                        value={exportDescription}
                        onChange={(e) => setExportDescription(e.target.value)}
                        placeholder="填写玩法要点、开荒过渡或装备说明..."
                        className="poe-input w-full rounded p-2 text-xs"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={exportBusy !== null}
                        onClick={() => void handleExportBuildFile(false)}
                        className="poe-btn-ghost flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs"
                      >
                        {exportBusy === 'download-build' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-poe-gold" />
                        )}
                        <span>下载 .build 文件</span>
                      </button>
                      <button
                        type="button"
                        disabled={exportBusy !== null}
                        onClick={() => void handleExportBuildFile(true)}
                        className="poe-btn-gold flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs"
                      >
                        {exportBusy === 'save' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <FolderOutput className="h-3.5 w-3.5" />
                        )}
                        <span>一键保存到游戏 BuildPlanner 目录</span>
                      </button>
                    </div>

                    {(savedBuildPath || defaultBuildDir) && (
                      <div className="rounded bg-[#131722] border border-poe-border/70 px-3 py-2 text-[11px] text-zinc-300 space-y-0.5">
                        {savedBuildPath && (
                          <div className="break-all text-emerald-300">
                            已保存：{savedBuildPath}
                          </div>
                        )}
                        {defaultBuildDir && (
                          <div className="break-all text-zinc-400">
                            默认目录：{defaultBuildDir}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* PoB Share Code */}
                  <section className="rounded-lg border border-poe-border/80 bg-[#0d1017] p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-semibold text-[#eee4d4]">PoB 分享码</h3>
                        <p className="text-[11px] text-zinc-500">
                          可直接粘贴至 PathOfBuilding-PoE2 或其他社区工具
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={exportBusy !== null}
                        onClick={() => void handleGenerateAndCopyCode()}
                        className="poe-btn-ghost flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
                      >
                        {exportBusy === 'code' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : copiedKey === 'code' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-poe-gold" />
                        )}
                        <span>{copiedKey === 'code' ? '已复制' : '生成并复制分享码'}</span>
                      </button>
                    </div>
                    {generatedCode && (
                      <textarea
                        readOnly
                        rows={3}
                        value={generatedCode}
                        onFocus={(e) => e.currentTarget.select()}
                        className="poe-input num w-full rounded p-2 text-[11px] text-zinc-300"
                      />
                    )}
                  </section>

                  {/* Raw XML */}
                  <section className="rounded-lg border border-poe-border/80 bg-[#0d1017] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-semibold text-[#eee4d4]">PoB XML 文件</h3>
                      <p className="text-[11px] text-zinc-500">
                        导出完整未压缩的 PathOfBuilding-PoE2 XML 构建档
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={exportBusy !== null}
                        onClick={() => void handleExportXml(true)}
                        className="poe-btn-ghost flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
                      >
                        {copiedKey === 'xml' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedKey === 'xml' ? '已复制 XML' : '复制 XML'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={exportBusy !== null}
                        onClick={() => void handleExportXml(false)}
                        className="poe-btn-ghost flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs"
                      >
                        {exportBusy === 'download-xml' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5 text-poe-gold" />
                        )}
                        <span>下载 .xml</span>
                      </button>
                    </div>
                  </section>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ImportExportModal;
