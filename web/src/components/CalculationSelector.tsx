import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, SlidersHorizontal, X } from 'lucide-react';
import type { CalculationSelection, GemReference, SkillGroupInfo } from '../../../shared/types';
import { localizedText } from '../../../shared/localization';

const key = (ref: GemReference) => `${ref.groupIndex}:${ref.gemIndex}`;
const PANEL_WIDTH = 264;
const VIEWPORT_PAD = 12;
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function CalculationSelector({ skillGroups, output, busy, defaultOpen = false, onChange }: {
  skillGroups: SkillGroupInfo[];
  output?: GemReference;
  busy?: boolean;
  defaultOpen?: boolean;
  onChange: (selection: CalculationSelection) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number }>({ left: 12, top: 72, maxHeight: 520 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const rawChoices = skillGroups.flatMap(group => group.gems.filter(gem => !gem.isSupport).map(gem => ({
    ref: { groupIndex: group.index, gemIndex: gem.index },
    name: localizedText(gem.name, gem.nameCn),
    enabled: group.enabled && gem.enabled,
  })));
  const nameTotals = new Map<string, number>();
  for (const choice of rawChoices) nameTotals.set(choice.name, (nameTotals.get(choice.name) ?? 0) + 1);
  const nameSeen = new Map<string, number>();
  const choices = rawChoices.map(choice => {
    const seq = (nameSeen.get(choice.name) ?? 0) + 1;
    nameSeen.set(choice.name, seq);
    return { ...choice, label: (nameTotals.get(choice.name) ?? 0) > 1 ? `${choice.name} #${seq}` : choice.name };
  });

  const outputKey = output ? key(output) : '';
  const outputChoice = choices.find(choice => key(choice.ref) === outputKey);
  const enabled = choices.filter(choice => choice.enabled || key(choice.ref) === outputKey).map(choice => choice.ref);

  useIsomorphicLayoutEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const triggerRect = trigger.getBoundingClientRect();
      const asideRect = trigger.closest('aside')?.getBoundingClientRect();
      const anchorLeft = asideRect ? asideRect.left : triggerRect.left;
      const width = Math.min(PANEL_WIDTH, window.innerWidth - VIEWPORT_PAD * 2);
      const left = Math.max(VIEWPORT_PAD, anchorLeft - width - 8);
      const minTop = 64;
      const top = Math.max(minTop, Math.min(triggerRect.top, window.innerHeight - 220));
      const maxHeight = Math.max(200, Math.min(640, window.innerHeight - top - VIEWPORT_PAD));
      setPos({ left, top, maxHeight });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const popover = open ? (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="計算技能選擇"
      data-testid="calculation-selector-popover"
      style={typeof document !== 'undefined' ? { left: pos.left, top: pos.top, width: PANEL_WIDTH, maxHeight: pos.maxHeight } : undefined}
      className="fixed z-50 flex flex-col rounded-xl border border-poe-gold/45 bg-[#121620] shadow-[0_14px_40px_rgba(0,0,0,0.65)]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-poe-border/80 px-3 py-2.5">
        <span className="text-xs font-semibold text-poe-gold">傷害計算技能</span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label="關閉技能選擇浮窗"
          className="rounded p-0.5 text-zinc-400 transition hover:bg-white/10 hover:text-zinc-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3">
        <label className="block shrink-0 space-y-1.5 text-[11px] text-zinc-400">
          <span>輸出技能</span>
          <select
            aria-label="輸出技能"
            disabled={busy || choices.length === 0}
            value={outputKey}
            onChange={event => {
              const next = choices.find(choice => key(choice.ref) === event.target.value);
              if (next) void onChange({ output: next.ref, enabledSkills: enabled.some(ref => key(ref) === key(next.ref)) ? enabled : [...enabled, next.ref] });
            }}
            className="w-full rounded border border-poe-border bg-poe-bg px-2 py-1.5 text-xs text-zinc-200 focus:border-poe-gold/60 focus:outline-none disabled:opacity-50"
          >
            <option value="" disabled>{choices.length ? '選擇輸出技能' : '請先添加技能寶石'}</option>
            {choices.map(choice => <option key={key(choice.ref)} value={key(choice.ref)}>{choice.label}</option>)}
          </select>
        </label>

        <fieldset className="flex min-h-0 flex-1 flex-col">
          <legend className="mb-1.5 shrink-0 text-[11px] text-zinc-400">
            參與計算的技能 <span className="num text-zinc-500">({enabled.length}/{choices.length})</span>
          </legend>
          <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
            {choices.length === 0 ? (
              <div className="py-4 text-center text-xs text-zinc-500">無可選主動技能</div>
            ) : choices.map(choice => {
              const isOutput = key(choice.ref) === outputKey;
              return (
                <label
                  key={key(choice.ref)}
                  className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1.5 text-xs text-zinc-200 transition hover:bg-poe-surface"
                >
                  <input
                    type="checkbox"
                    aria-label={`參與計算：${choice.label}`}
                    checked={choice.enabled || isOutput}
                    disabled={busy || isOutput || !output}
                    title={isOutput ? '輸出技能必須參與計算；可先切換輸出技能' : undefined}
                    onChange={event => {
                      if (output) void onChange({
                        output,
                        enabledSkills: event.target.checked
                          ? [...enabled, choice.ref]
                          : enabled.filter(ref => key(ref) !== key(choice.ref)),
                      });
                    }}
                    className="h-3.5 w-3.5 shrink-0 accent-[#c8a96e] disabled:opacity-50"
                  />
                  <span className="min-w-0 flex-1 truncate">{choice.label}</span>
                  {isOutput && <span className="shrink-0 rounded bg-poe-gold/15 px-1 py-0.5 text-[9px] text-poe-gold">輸出</span>}
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
    </div>
  ) : null;

  return (
    <div data-testid="calculation-selector">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(prev => !prev)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${
          open
            ? 'border-poe-gold/60 bg-poe-gold/10 text-[#f3dfb7]'
            : 'border-poe-border bg-poe-panel text-zinc-200 hover:border-poe-gold/45 hover:bg-poe-surface'
        }`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ChevronLeft className={`h-3.5 w-3.5 shrink-0 text-poe-gold transition-transform ${open ? 'rotate-180' : ''}`} />
          <span className="truncate text-xs font-medium">
            {outputChoice ? outputChoice.label : choices.length ? '選擇計算技能' : '無可選技能'}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-400">
          <span className="num rounded bg-black/35 px-1.5 py-0.5 text-[10px] text-poe-gold">
            {enabled.length}/{choices.length}
          </span>
          <SlidersHorizontal className="h-3.5 w-3.5 text-zinc-400" />
        </span>
      </button>
      {popover && (typeof document !== 'undefined' ? createPortal(popover, document.body) : popover)}
    </div>
  );
}
