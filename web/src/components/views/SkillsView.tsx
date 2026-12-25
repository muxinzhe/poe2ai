import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Gem, Link2, Loader2, Plus, Search, Sparkles, Swords, Trash2, X } from 'lucide-react';
import type { GemCatalogEntry, GemInfo, Poe2DbEnrichment, SkillGroupInfo, SkillsViewProps } from '../../../../shared/types';
import { localizedText } from '../../../../shared/localization';
import { gemDetails } from '../../../../shared/gemPresentation';

const usePreviewLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface Preview {
  groupIndex: number;
  gem: GemInfo;
  x: number;
  y: number;
}
const colors = { red: 'border-red-400 text-red-300', green: 'border-emerald-400 text-emerald-300', blue: 'border-sky-400 text-sky-300', white: 'border-zinc-400 text-zinc-200' };

export const SkillsView: React.FC<SkillsViewProps> = ({
  skillGroups, busy = false, onRemoveGem, onAddSocketGroup, onLookupPoe2Db, onSearchGemCatalog,
}) => {
  const [hovered, setHovered] = useState<Preview | null>(null);
  const [pinned, setPinned] = useState<Preview | null>(null);
  const [enrichments, setEnrichments] = useState<Record<string, Poe2DbEnrichment>>({});
  const [failedIcons, setFailedIcons] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [error, setError] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GemCatalogEntry[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const preview = pinned || hovered;
  const closePreview = () => { setPinned(null); setHovered(null); setCopied(false); };
  const gemName = (gem: GemInfo) => localizedText(gem.name, gem.nameCn || enrichments[gem.name]?.nameCn);

  useEffect(() => {
    // Indices may shift after removal. Never leave a stale gem in a pinned card.
    setHovered(null);
    setPinned(previous => {
      if (!previous) return null;
      const gem = skillGroups.find(group => group.index === previous.groupIndex)?.gems.find(g => g.index === previous.gem.index);
      return gem && gem.name === previous.gem.name ? { ...previous, gem } : null;
    });
  }, [skillGroups]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => { if (event.key === 'Escape') closePreview(); };
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!tooltipRef.current?.contains(target) && !target.closest('[data-gem-trigger]')) closePreview();
    };
    document.addEventListener('keydown', keydown);
    document.addEventListener('pointerdown', outside);
    return () => { document.removeEventListener('keydown', keydown); document.removeEventListener('pointerdown', outside); };
  }, []);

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
  }, [preview, enrichments]);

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

  const icon = (gem: GemInfo, small = false) => {
    const url = gem.iconUrl || enrichments[gem.name]?.iconUrl;
    return <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border bg-poe-bg ${colors[gem.color]} ${small ? 'h-6 w-6' : 'h-9 w-9'}`}>
      {url && !failedIcons[url]
        ? <img src={url} alt="" className="h-full w-full object-contain" onError={() => setFailedIcons(previous => ({ ...previous, [url]: true }))} />
        : gem.isSupport ? <Gem className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
    </span>;
  };

  const remove = async (group: SkillGroupInfo, gem: GemInfo) => {
    closePreview(); setError('');
    try { await onRemoveGem(group.index, gem.index); }
    catch (err) { setError(err instanceof Error ? err.message : '移除寶石失敗'); }
  };

  const chip = (group: SkillGroupInfo, gem: GemInfo) => {
    const isPinned = pinned?.groupIndex === group.index && pinned.gem.index === gem.index;
    const point = (x: number, y: number): Preview => ({ groupIndex: group.index, gem, x, y });
    const pin = (x: number, y: number) => { setPinned(isPinned ? null : point(x, y)); setHovered(null); setCopied(false); };
    return <div key={gem.index} data-gem-trigger data-gem-name={gem.name} role="button" tabIndex={0}
      aria-label={`查看${gemName(gem)}`} aria-pressed={isPinned}
      onMouseEnter={event => { if (!pinned) setHovered(point(event.clientX, event.clientY)); }}
      onMouseMove={event => { if (!pinned) setHovered(point(event.clientX, event.clientY)); }}
      onMouseLeave={() => setHovered(null)}
      onFocus={event => { if (!pinned) { const rect = event.currentTarget.getBoundingClientRect(); setHovered(point(rect.right, rect.top)); } }}
      onBlur={() => setHovered(null)}
      onClick={event => pin(event.clientX, event.clientY)}
      onKeyDown={event => { if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); pin(rect.right, rect.top);
      } }}
      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 transition ${isPinned ? 'border-poe-gold bg-poe-gold/15' : 'border-poe-border bg-poe-bg/70 hover:border-poe-goldDim'}`}>
      {icon(gem, gem.isSupport)}
      <span className={gem.isSupport ? 'text-xs text-zinc-200' : 'text-sm font-semibold text-zinc-100'}>{gemName(gem)}</span>
      {!gem.isSupport && <span className="text-[10px] text-zinc-400">等級 {gem.level}{gem.quality > 0 ? ` · 品質 ${gem.quality}%` : ''}</span>}
      <button type="button" disabled={busy || gem.removable === false} aria-label={`移除${gemName(gem)}`}
        title={gem.removable === false ? '由裝備或天賦提供，請移除來源' : '移除這顆寶石'}
        onClick={event => { event.stopPropagation(); void remove(group, gem); }}
        className="ml-1 rounded p-1 text-zinc-500 hover:bg-red-950/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30">
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </div>;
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
    {skillGroups.map(group => <section key={group.index} className="rounded-lg border border-poe-border bg-poe-panel/90" data-skill-group={group.index}>
      {group.label && !group.gems.some(gem => group.label === gem.name || group.label === gem.nameCn)
        && group.label !== group.gems.filter(gem => !gem.isSupport).map(gem => gem.name).join(', ')
        && <div className="px-3.5 pt-2 text-[11px] text-zinc-500">{group.label}</div>}
      <div className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        {group.gems.filter(gem => !gem.isSupport).map(gem => chip(group, gem))}
        {!group.gems.some(gem => !gem.isSupport) && <span className="text-xs text-zinc-500">輔助寶石組</span>}
      </div>
      {group.gems.some(gem => gem.isSupport) && <div className="flex items-start gap-2 border-t border-poe-border/50 bg-poe-bg/40 px-3.5 py-2">
        <Link2 className="mt-2 h-3.5 w-3.5 shrink-0 text-poe-goldDim" /><div className="flex flex-wrap gap-2">{group.gems.filter(gem => gem.isSupport).map(gem => chip(group, gem))}</div>
      </div>}
    </section>)}

    {preview && detail && createPortal(<div ref={tooltipRef} role={pinned ? 'dialog' : 'tooltip'} aria-label={gemName(preview.gem)} data-testid="gem-tooltip"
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
        <button disabled={lookupBusy} onClick={async () => {
          setLookupBusy(true); const name = preview.gem.name;
          try { const result = await onLookupPoe2Db('gem', name); if (result) setEnrichments(previous => ({ ...previous, [name]: result })); }
          catch (err) { setError(err instanceof Error ? err.message : '查詢失敗'); }
          finally { setLookupBusy(false); }
        }} className="disabled:opacity-50">{lookupBusy ? '查詢中…' : '按需查詢'}</button>
        <a href={enrichments[preview.gem.name]?.url || `https://poe2db.tw/tw/${encodeURIComponent(preview.gem.name.replace(/\s+/g, '_'))}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1"><ExternalLink className="h-3 w-3" />資料頁</a>
      </div>}
    </div>, document.body)}
  </div>;
};

export default SkillsView;
