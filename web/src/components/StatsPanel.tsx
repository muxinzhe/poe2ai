import React from 'react';
import {
  Activity,
  Flame,
  Heart,
  Shield,
  Sparkles,
  Swords,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type { BuildStatsSummary, ImportItemResult, ItemRarity, CalculationSelection, GemReference, SkillGroupInfo } from '../../../shared/types';
import { CalculationSelector } from './CalculationSelector';

export interface StatsPanelProps {
  stats: BuildStatsSummary | null;
  level?: number;
  skillGroups?: SkillGroupInfo[];
  calculationOutput?: GemReference;
  busy?: boolean;
  onConfigureCalculation?: (selection: CalculationSelection) => void | Promise<void>;
  lastImportResult?: ImportItemResult | null;
  onDismissDelta?: () => void;
}

function fmtInt(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('en-US');
}

function fmtCompact(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${(value / 1_000).toFixed(1)}K`;
  return Math.round(value).toLocaleString('en-US');
}

function fmtPct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '0%';
  return `${value.toFixed(digits)}%`;
}

function fmtSigned(value: number, suffix = ''): string {
  if (!Number.isFinite(value)) return `0${suffix}`;
  const sign = value > 0 ? '+' : '';
  const abs = Math.abs(value);
  if (abs >= 10_000 && !suffix) {
    return `${sign}${(value / 1000).toFixed(1)}K`;
  }
  return `${sign}${Math.round(value).toLocaleString('en-US')}${suffix}`;
}

function rarityTextClass(rarity: ItemRarity): string {
  switch (rarity) {
    case 'UNIQUE':
    case 'RELIC':
      return 'text-[#af6025]';
    case 'RARE':
      return 'text-[#ffff77]';
    case 'MAGIC':
      return 'text-[#8888ff]';
    case 'NORMAL':
      return 'text-[#c8c8c8]';
    default:
      return 'text-zinc-200';
  }
}

interface PoolBarProps {
  label: string;
  current: number;
  total: number;
  barColor: string;
  textColor: string;
}

const PoolBar: React.FC<PoolBarProps> = ({ label, current, total, barColor, textColor }) => {
  const safeTotal = Math.max(0, total);
  const safeCurrent = Math.max(0, current);
  const pct = safeTotal > 0 ? Math.min(100, Math.max(0, (safeCurrent / safeTotal) * 100)) : 0;
  const hasReservation = safeTotal > 0 && Math.round(safeCurrent) < Math.round(safeTotal);

  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="text-zinc-400">{label}</span>
        <span className={`num font-semibold ${textColor}`}>
          {hasReservation
            ? `${fmtInt(safeCurrent)} / ${fmtInt(safeTotal)}`
            : fmtInt(safeTotal)}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0b0d12] border border-poe-border/70">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{
            width: `${safeTotal > 0 ? pct : 0}%`,
            background: barColor,
          }}
        />
      </div>
    </div>
  );
};

interface StatRowProps {
  label: string;
  value: string;
  accent?: string;
}

const StatRow: React.FC<StatRowProps> = ({ label, value, accent = 'text-[#ece4d6]' }) => (
  <div className="flex items-center justify-between py-1 text-xs border-b border-white/[0.04] last:border-b-0">
    <span className="text-zinc-400">{label}</span>
    <span className={`num font-medium ${accent}`}>{value}</span>
  </div>
);

export const StatsPanel: React.FC<StatsPanelProps> = ({
  stats,
  skillGroups = [],
  calculationOutput,
  busy,
  onConfigureCalculation,
  lastImportResult,
  onDismissDelta,
}) => {
  const deltaEntries = React.useMemo(() => {
    if (!lastImportResult) return [];
    const d = lastImportResult.delta;
    const raw: Array<{ label: string; value: number; suffix?: string }> = [
      { label: '综合 DPS', value: d.combinedDPS },
      { label: '总 DPS', value: d.totalDPS },
      { label: 'EHP', value: d.totalEHP },
      { label: '生命', value: d.life },
      { label: '能量护盾', value: d.energyShield },
      { label: '魔力', value: d.mana },
      { label: '精魂', value: d.spirit },
      { label: '护甲', value: d.armour },
      { label: '闪避', value: d.evasion },
      { label: '火焰抗性', value: d.fireResist, suffix: '%' },
      { label: '冰霜抗性', value: d.coldResist, suffix: '%' },
      { label: '闪电抗性', value: d.lightningResist, suffix: '%' },
      { label: '混沌抗性', value: d.chaosResist, suffix: '%' },
    ];
    return raw.filter((item) => Math.abs(item.value) >= 0.5);
  }, [lastImportResult]);

  if (!stats) {
    return (
      <aside className="flex h-full w-full flex-col bg-[#0f121a]/95 border-l border-poe-border/80">
        <div className="px-4 py-3 border-b border-poe-border/70">
          <h2 className="text-sm font-semibold text-[#f0e6d2] flex items-center gap-2">
            <Activity className="h-4 w-4 text-poe-gold" />
            <span>实时数值面板</span>
          </h2>
        </div>
        <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-zinc-500">
          选择或导入角色以查看数值
        </div>
      </aside>
    );
  }

  const resists = [
    { label: '火抗', value: stats.fireResist, color: '#e06c50', cap: 75 },
    { label: '冰抗', value: stats.coldResist, color: '#5da9e9', cap: 75 },
    { label: '电抗', value: stats.lightningResist, color: '#e5c558', cap: 75 },
    { label: '混抗', value: stats.chaosResist, color: '#a970d6', cap: 75 },
  ];

  const isPositiveHeroDelta = lastImportResult ? lastImportResult.delta.combinedDPS >= 0 : true;

  return (
    <aside className="flex h-full w-full flex-col bg-[#0f121a]/95 border-l border-poe-border/80">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-poe-border/70">
        <h2 className="text-sm font-semibold tracking-wide text-[#f0e6d2] flex items-center gap-2">
          <Activity className="h-4 w-4 text-poe-gold" />
          <span>实时数值面板</span>
        </h2>
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5">
        {/* Equipment Import Delta Banner */}
        {lastImportResult && (
          <div
            className={`rounded-lg border p-2.5 ${
              isPositiveHeroDelta
                ? 'border-emerald-500/40 bg-emerald-950/25'
                : 'border-rose-500/40 bg-rose-950/25'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                  {isPositiveHeroDelta ? (
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                  )}
                  <span className="text-[#f2eadb]">装备对比变化</span>
                </div>
                <p
                  className={`mt-0.5 text-[11px] truncate font-medium ${rarityTextClass(
                    lastImportResult.item.rarity
                  )}`}
                  title={lastImportResult.item.name}
                >
                  {lastImportResult.item.name}
                </p>
                <p className="text-[10px] text-zinc-400">
                  槽位：{lastImportResult.equippedSlot || '背包'}
                </p>
              </div>
              {onDismissDelta && (
                <button
                  type="button"
                  onClick={onDismissDelta}
                  className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
                  title="关闭对比提示"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {deltaEntries.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {deltaEntries.map((entry) => {
                  const pos = entry.value > 0;
                  return (
                    <span
                      key={entry.label}
                      className={`num inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold border ${
                        pos
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                      }`}
                    >
                      <span className="font-sans font-normal text-zinc-300">{entry.label}</span>
                      {fmtSigned(entry.value, entry.suffix)}
                    </span>
                  );
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-[10px] text-zinc-400">主要战斗数值未发生明显变化</p>
            )}
          </div>
        )}

        {onConfigureCalculation && <CalculationSelector skillGroups={skillGroups} output={calculationOutput} busy={busy} onChange={onConfigureCalculation} />}

        {/* DPS Hero Readout */}
        <section className="rounded-xl border border-poe-gold/35 bg-gradient-to-br from-[#1d1a14] via-[#151822] to-[#11141c] p-3.5 shadow-[0_6px_22px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between text-[11px] text-poe-gold/90">
            <span className="flex items-center gap-1.5 font-medium">
              <Swords className="h-3.5 w-3.5" />
              <span>綜合 DPS</span>
            </span>
          </div>
          <div className="num mt-1 text-3xl font-bold tracking-tight text-[#f5ddb0] drop-shadow-[0_0_10px_rgba(200,169,110,0.22)]">
            {calculationOutput ? fmtCompact(stats.combinedDPS) : '—'}
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-poe-gold/20 pt-2">
            <div>
              <div className="text-[10px] text-zinc-400">基礎 DPS</div>
              <div className="num text-xs font-semibold text-[#e6d5b2]">
                {calculationOutput ? fmtCompact(stats.totalDPS) : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-400">合計 DPS</div>
              <div className="num text-xs font-semibold text-amber-300">
                {fmtCompact(stats.fullDPS)}
              </div>
            </div>
          </div>
        </section>

        {/* Resource Pools */}
        <section className="rounded-lg border border-poe-border/80 bg-[#131722]/90 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#e8dfcf]">
            <Heart className="h-3.5 w-3.5 text-[#c43e3e]" />
            <span>资源池</span>
          </div>
          <PoolBar
            label="生命"
            current={stats.lifeUnreserved}
            total={stats.life}
            barColor="linear-gradient(90deg, #9a2a2a 0%, #d44d4d 100%)"
            textColor="text-[#e87979]"
          />
          <PoolBar
            label="能量护盾"
            current={stats.energyShield}
            total={stats.energyShield}
            barColor="linear-gradient(90deg, #2d7d8e 0%, #5cc8d9 100%)"
            textColor="text-[#72d2e2]"
          />
          <PoolBar
            label="魔力"
            current={stats.manaUnreserved}
            total={stats.mana}
            barColor="linear-gradient(90deg, #295999 0%, #4b8fe2 100%)"
            textColor="text-[#77aff0]"
          />
          <PoolBar
            label="精魂"
            current={stats.spiritUnreserved}
            total={stats.spirit}
            barColor="linear-gradient(90deg, #9e7023 0%, #e4b451 100%)"
            textColor="text-[#ecc46c]"
          />
        </section>

        {/* Attributes */}
        <section className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-rose-500/25 bg-[#191418]/90 px-2.5 py-2 text-center">
            <div className="text-[10px] text-rose-300/80">力量</div>
            <div className="num text-sm font-bold text-rose-200">{fmtInt(stats.str)}</div>
          </div>
          <div className="rounded-lg border border-emerald-500/25 bg-[#131b18]/90 px-2.5 py-2 text-center">
            <div className="text-[10px] text-emerald-300/80">敏捷</div>
            <div className="num text-sm font-bold text-emerald-200">{fmtInt(stats.dex)}</div>
          </div>
          <div className="rounded-lg border border-sky-500/25 bg-[#131822]/90 px-2.5 py-2 text-center">
            <div className="text-[10px] text-sky-300/80">智慧</div>
            <div className="num text-sm font-bold text-sky-200">{fmtInt(stats.int)}</div>
          </div>
        </section>

        {/* Offence Breakdown */}
        <section className="rounded-lg border border-poe-border/80 bg-[#131722]/90 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#e8dfcf]">
            <Zap className="h-3.5 w-3.5 text-poe-gold" />
            <span>进攻</span>
          </div>
          <StatRow label="平均单次伤害" value={fmtInt(stats.averageDamage)} />
          <StatRow label="攻击/施法速度" value={`${stats.speed.toFixed(2)} /s`} />
          <StatRow label="暴击率" value={fmtPct(stats.critChance)} accent="text-amber-300" />
          <StatRow
            label="暴击伤害倍率"
            value={fmtPct(stats.critMultiplier, 0)}
            accent="text-amber-200"
          />
          <StatRow label="命中率" value={fmtPct(stats.hitChance, 0)} />

          <div className="mt-2 pt-2 border-t border-poe-border/70">
            <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
              <Flame className="h-3 w-3 text-orange-400/80" />
              <span>异常状态 DPS</span>
            </div>
            <StatRow
              label="流血"
              value={fmtCompact(stats.bleedDPS)}
              accent={stats.bleedDPS > 0 ? 'text-rose-400' : 'text-zinc-500'}
            />
            <StatRow
              label="点燃"
              value={fmtCompact(stats.igniteDPS)}
              accent={stats.igniteDPS > 0 ? 'text-orange-400' : 'text-zinc-500'}
            />
            <StatRow
              label="中毒"
              value={fmtCompact(stats.poisonDPS)}
              accent={stats.poisonDPS > 0 ? 'text-lime-400' : 'text-zinc-500'}
            />
          </div>
        </section>

        {/* Defences & EHP */}
        <section className="rounded-lg border border-poe-border/80 bg-[#131722]/90 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#e8dfcf]">
              <Shield className="h-3.5 w-3.5 text-sky-400" />
              <span>防御</span>
            </div>
            <span className="num text-xs font-bold text-[#9be4d6]">
              EHP {fmtCompact(stats.totalEHP)}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div className="rounded bg-[#0d1017] px-2 py-1.5 border border-poe-border/60">
              <div className="text-[10px] text-zinc-500">护甲</div>
              <div className="num font-semibold text-zinc-200">{fmtInt(stats.armour)}</div>
            </div>
            <div className="rounded bg-[#0d1017] px-2 py-1.5 border border-poe-border/60">
              <div className="text-[10px] text-zinc-500">闪避</div>
              <div className="num font-semibold text-zinc-200">{fmtInt(stats.evasion)}</div>
            </div>
            <div className="rounded bg-[#0d1017] px-2 py-1.5 border border-poe-border/60">
              <div className="text-[10px] text-zinc-500">格挡率</div>
              <div className="num font-semibold text-zinc-200">
                {fmtPct(stats.blockChance, 0)}
              </div>
            </div>
            <div className="rounded bg-[#0d1017] px-2 py-1.5 border border-poe-border/60">
              <div className="text-[10px] text-zinc-500">物理减伤</div>
              <div className="num font-semibold text-zinc-200">
                {fmtPct(stats.physicalDamageReduction, 0)}
              </div>
            </div>
          </div>

          {/* Resistances */}
          <div>
            <div className="mb-1.5 text-[10px] uppercase tracking-wider text-zinc-500">
              元素与混沌抗性
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {resists.map((res) => {
                const isCapped = res.value >= res.cap;
                const isNegative = res.value < 0;
                return (
                  <div
                    key={res.label}
                    className={`flex items-center justify-between rounded px-2 py-1 border ${
                      isNegative
                        ? 'bg-rose-950/30 border-rose-500/35'
                        : isCapped
                        ? 'bg-[#0d1017] border-poe-border/70'
                        : 'bg-[#171411] border-amber-500/30'
                    }`}
                  >
                    <span className="text-[11px] font-medium" style={{ color: res.color }}>
                      {res.label}
                    </span>
                    <span
                      className={`num text-xs font-bold ${
                        isNegative
                          ? 'text-rose-400'
                          : isCapped
                          ? 'text-zinc-100'
                          : 'text-amber-300'
                      }`}
                    >
                      {Math.round(res.value)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Max Hit Taken */}
          <div className="pt-1 border-t border-poe-border/70">
            <div className="mb-1 flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
              <Sparkles className="h-3 w-3 text-poe-gold/75" />
              <span>最大承伤</span>
            </div>
            <StatRow label="物理" value={fmtInt(stats.physicalMaxHit)} />
            <StatRow
              label="火焰"
              value={fmtInt(stats.fireMaxHit)}
              accent="text-[#e68870]"
            />
            <StatRow
              label="冰霜"
              value={fmtInt(stats.coldMaxHit)}
              accent="text-[#7dbcf0]"
            />
            <StatRow
              label="闪电"
              value={fmtInt(stats.lightningMaxHit)}
              accent="text-[#ebd276]"
            />
            <StatRow
              label="混沌"
              value={fmtInt(stats.chaosMaxHit)}
              accent="text-[#ba8ce0]"
            />
          </div>
        </section>
      </div>
    </aside>
  );
};

export default StatsPanel;
