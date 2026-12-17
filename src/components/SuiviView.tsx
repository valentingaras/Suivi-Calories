import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { Goals, LogEntry, WeightEntry } from '../types/nutrition';
import {
  dateKey,
  dayTotals,
  formatDayLabel,
  formatDecimalFr,
  formatShortDate,
  round1,
  todayKey,
} from '../utils/nutrition';
import { MetabolismCard } from './MetabolismCard';

type AverageWindow = 7 | 14 | 30 | 90 | 'all';

const AVERAGE_WINDOWS: Array<{ value: AverageWindow; label: string }> = [
  { value: 7, label: '7 j' },
  { value: 14, label: '14 j' },
  { value: 30, label: '30 j' },
  { value: 90, label: '90 j' },
  { value: 'all', label: 'Tout' },
];

interface SuiviViewProps {
  log: Record<string, LogEntry[]>;
  goals: Goals;
  weights: WeightEntry[];
  onOpenDay: (dk: string) => void;
  onApplyGoalKcal?: (nextKcal: number) => void;
}

export function SuiviView({
  log,
  goals,
  weights,
  onOpenDay,
  onApplyGoalKcal,
}: SuiviViewProps) {
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [hoveredWeightIdx, setHoveredWeightIdx] = useState<number | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [avgWindow, setAvgWindow] = useState<AverageWindow>(7);

  const days14 = useMemo(() => {
    const now = new Date();
    const list: Array<{ dk: string; dt: Date; totals: ReturnType<typeof dayTotals> }> = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dk = dateKey(dt);
      list.push({ dk, dt, totals: dayTotals(log[dk]) });
    }
    return list;
  }, [log]);

  const averages = useMemo(() => {
    const today = todayKey();
    const active: Array<ReturnType<typeof dayTotals>> = [];

    if (avgWindow === 'all') {
      for (const dk of Object.keys(log)) {
        if (dk >= today) continue;
        const totals = dayTotals(log[dk]);
        if (totals.n > 0) active.push(totals);
      }
    } else {
      const now = new Date();
      for (let i = 1; i <= avgWindow; i++) {
        const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        const totals = dayTotals(log[dateKey(dt)]);
        if (totals.n > 0) active.push(totals);
      }
    }

    const n = active.length;
    if (!n) return { n: 0, k: 0, p: 0, c: 0, f: 0, al: 0, weeklyAlDoses: 0 };

    const sum = active.reduce(
      (acc, d) => ({
        k: acc.k + d.k,
        p: acc.p + d.p,
        c: acc.c + d.c,
        f: acc.f + d.f,
        al: acc.al + d.al,
      }),
      { k: 0, p: 0, c: 0, f: 0, al: 0 }
    );

    return {
      n,
      k: Math.round(sum.k / n),
      p: round1(sum.p / n),
      c: round1(sum.c / n),
      f: round1(sum.f / n),
      al: sum.al,
      weeklyAlDoses: round1((sum.al / 10 / n) * 7),
    };
  }, [log, avgWindow]);

  const sortedWeights = useMemo(
    () => [...weights].sort((a, b) => (a.d < b.d ? -1 : 1)),
    [weights]
  );

  const historyKeys = useMemo(
    () =>
      Object.keys(log)
        .filter((k) => log[k] && log[k].length > 0)
        .sort()
        .reverse(),
    [log]
  );

  // 14-day bar chart math
  const chartW = 560;
  const chartH = 190;
  const padTop = 18;
  const padBottom = 28;
  const maxKcal = Math.max(
    goals.k || 0,
    ...days14.map((d) => d.totals.k)
  ) * 1.12;
  const barSlotW = chartW / 14;
  const hoveredDay = hoveredDayIdx !== null ? days14[hoveredDayIdx] : null;

  // Weight line chart math
  const wChartW = 560;
  const wChartH = 190;
  const wPadL = 44;
  const wPadR = 16;
  const wPadT = 18;
  const wPadB = 28;
  const weightStats = useMemo(() => {
    if (sortedWeights.length < 2) return null;
    const ys = sortedWeights.map((x) => x.w);
    const hi = Math.max(...ys);
    const lo = Math.min(...ys);
    const pad = Math.max(0.3, (hi - lo) * 0.15);
    const mx = hi + pad;
    const mn = lo - pad;
    const toTime = (d: string) => new Date(`${d}T00:00:00`).getTime();
    const t0 = toTime(sortedWeights[0].d);
    const tLast = toTime(sortedWeights[sortedWeights.length - 1].d);
    const span = tLast - t0 || 1;
    const px = (d: string) =>
      wPadL + ((toTime(d) - t0) / span) * (wChartW - wPadL - wPadR);
    const py = (v: number) =>
      wPadT + ((mx - v) / (mx - mn)) * (wChartH - wPadT - wPadB);
    return { hi, lo, px, py };
  }, [sortedWeights]);

  const weightSummary = useMemo(() => {
    if (!sortedWeights.length) return 'Aucune pesée pour l’instant.';
    const first = sortedWeights[0];
    const last = sortedWeights[sortedWeights.length - 1];
    const delta = last.w - first.w;
    const deltaText =
      sortedWeights.length > 1
        ? ` Depuis le ${formatShortDate(first.d)} : ${
            delta > 0 ? '+' : delta < 0 ? '−' : ''
          }${formatDecimalFr(Math.abs(delta))} kg.`
        : '';
    return `Dernière pesée : ${formatDecimalFr(last.w)} kg (${formatShortDate(
      last.d
    )}).${deltaText}`;
  }, [sortedWeights]);

  return (
    <div className="space-y-6">
      {/* Averages */}
      <section className="rounded-2xl border border-[#E2EAE5] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(16,40,28,0.04)] dark:border-[#25332B] dark:bg-[#16211B] dark:shadow-none">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-[#14231C] dark:text-[#EAF2ED]">
              {avgWindow === 'all'
                ? 'Moyennes (tout l’historique)'
                : `Moyennes sur ${avgWindow} jours`}
            </h2>
            {averages.n > 0 && (
              <p className="mt-0.5 text-xs font-medium text-[#5B6E64] dark:text-[#98ABA0]">
                {averages.n} jour{averages.n > 1 ? 's' : ''} renseigné
                {averages.n > 1 ? 's' : ''}
              </p>
            )}
          </div>

          <div
            role="group"
            aria-label="Période des moyennes"
            className="inline-grid grid-cols-5 gap-1 rounded-xl bg-[#ECF2EE] p-1 self-start sm:self-auto dark:bg-[#111A15]"
          >
            {AVERAGE_WINDOWS.map((opt) => {
              const active = avgWindow === opt.value;
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  onClick={() => setAvgWindow(opt.value)}
                  className={`min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-white text-[#14231C] shadow-xs dark:bg-[#1D2B23] dark:text-[#EAF2ED]'
                      : 'text-[#55685E] hover:text-[#14231C] dark:text-[#98ABA0] dark:hover:text-[#EAF2ED]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {averages.n === 0 ? (
          <p className="mt-3 text-sm text-[#5B6E64] dark:text-[#98ABA0]">
            Aucune donnée enregistrée sur cette période.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-5">
            <div className="rounded-xl bg-[#F6FAF7] p-3.5 dark:bg-[#1C2A22]">
              <span className="block text-xs font-medium text-[#5B6E64] dark:text-[#98ABA0]">
                Calories
              </span>
              <strong className="mt-1 block text-xl font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED] font-display">
                {averages.k}{' '}
                <span className="text-xs font-medium text-[#5B6E64] dark:text-[#98ABA0]">
                  kcal
                </span>
              </strong>
            </div>
            <div className="rounded-xl bg-[#F6FAF7] p-3.5 dark:bg-[#1C2A22]">
              <span className="block text-xs font-medium text-[#DC2626] dark:text-[#F87171]">
                Protéines
              </span>
              <strong className="mt-1 block text-xl font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED] font-display">
                {formatDecimalFr(averages.p)} g
              </strong>
            </div>
            <div className="rounded-xl bg-[#F6FAF7] p-3.5 dark:bg-[#1C2A22]">
              <span className="block text-xs font-medium text-[#2563EB] dark:text-[#60A5FA]">
                Glucides
              </span>
              <strong className="mt-1 block text-xl font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED] font-display">
                {formatDecimalFr(averages.c)} g
              </strong>
            </div>
            <div className="rounded-xl bg-[#F6FAF7] p-3.5 dark:bg-[#1C2A22]">
              <span className="block text-xs font-medium text-[#CA8A04] dark:text-[#EAB308]">
                Lipides
              </span>
              <strong className="mt-1 block text-xl font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED] font-display">
                {formatDecimalFr(averages.f)} g
              </strong>
            </div>
            <div className="col-span-2 rounded-xl bg-[#F6FAF7] p-3.5 sm:col-span-1 dark:bg-[#1C2A22]">
              <span className="block text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA]">
                {avgWindow === 'all' ? 'Alcool (total)' : `Alcool (${avgWindow} j)`}
              </span>
              <strong className="mt-1 block text-xl font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED] font-display">
                {formatDecimalFr(averages.al / 10)}{' '}
                <span className="text-xs font-medium text-[#5B6E64] dark:text-[#98ABA0]">
                  dose{averages.al >= 20 ? 's' : ''}
                </span>
              </strong>
              <span className="mt-0.5 block text-xs font-medium tabular-nums text-[#5B6E64] dark:text-[#98ABA0]">
                {Math.round(averages.al * 7)} kcal
                {avgWindow !== 7
                  ? ` · ${formatDecimalFr(averages.weeklyAlDoses)} d/sem.`
                  : ''}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 14-day Calorie Bar Chart */}
        <section className="rounded-2xl border border-[#E2EAE5] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(16,40,28,0.04)] dark:border-[#25332B] dark:bg-[#16211B] dark:shadow-none">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#14231C] dark:text-[#EAF2ED]">
              Calories par jour
            </h2>
            <span className="text-xs font-medium tabular-nums text-[#5B6E64] dark:text-[#98ABA0]">
              {hoveredDay
                ? `${formatDayLabel(hoveredDay.dk)} : ${Math.round(
                    hoveredDay.totals.k
                  )} kcal`
                : `14 derniers jours · Objectif ${goals.k} kcal`}
            </span>
          </div>

          {!(maxKcal > 0) ? (
            <p className="py-8 text-center text-sm text-[#5B6E64] dark:text-[#98ABA0]">
              Rien à afficher pour l’instant.
            </p>
          ) : (
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              role="img"
              aria-label="Calories par jour sur les 14 derniers jours"
              className="block h-auto w-full select-none"
            >
              {goals.k > 0 && (
                <line
                  x1={0}
                  x2={chartW}
                  y1={chartH - padBottom - (goals.k / maxKcal) * (chartH - padTop - padBottom)}
                  y2={chartH - padBottom - (goals.k / maxKcal) * (chartH - padTop - padBottom)}
                  strokeDasharray="5 4"
                  className="stroke-[#8BA094] dark:stroke-[#5E7367]"
                  strokeWidth={1.5}
                />
              )}
              {days14.map((d, idx) => {
                const barH = (d.totals.k / maxKcal) * (chartH - padTop - padBottom);
                const over = goals.k > 0 && d.totals.k > goals.k;
                const isHovered = hoveredDayIdx === idx;
                return (
                  <g
                    key={d.dk}
                    onMouseEnter={() => setHoveredDayIdx(idx)}
                    onMouseLeave={() => setHoveredDayIdx(null)}
                    onClick={() => {
                      if (d.totals.n > 0) onOpenDay(d.dk);
                    }}
                    className={d.totals.n > 0 ? 'cursor-pointer' : ''}
                  >
                    <rect
                      x={idx * barSlotW}
                      y={0}
                      width={barSlotW}
                      height={chartH}
                      fill="transparent"
                    />
                    <rect
                      x={idx * barSlotW + 5}
                      y={chartH - padBottom - Math.max(barH, d.totals.k > 0 ? 3 : 0)}
                      width={barSlotW - 10}
                      height={Math.max(barH, d.totals.k > 0 ? 3 : 0)}
                      rx={4}
                      className={`transition-opacity ${
                        over
                          ? 'fill-[#E04F44] dark:fill-[#F87171]'
                          : 'fill-[#0D9464] dark:fill-[#34D399]'
                      } ${isHovered ? 'opacity-100' : 'opacity-90'}`}
                    />
                    <text
                      x={idx * barSlotW + barSlotW / 2}
                      y={chartH - 8}
                      textAnchor="middle"
                      className="fill-[#62756A] text-[11px] font-medium tabular-nums dark:fill-[#98ABA0]"
                    >
                      {d.dt.getDate()}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-[#5B6E64] dark:text-[#98ABA0]">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#0D9464] dark:bg-[#34D399]" />
              Dans l’objectif
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#E04F44] dark:bg-[#F87171]" />
              Objectif dépassé
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-[#8BA094]" />
              Objectif ({goals.k} kcal)
            </span>
          </div>
        </section>

        {/* Weight Evolution Chart */}
        <section className="rounded-2xl border border-[#E2EAE5] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(16,40,28,0.04)] dark:border-[#25332B] dark:bg-[#16211B] dark:shadow-none">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#14231C] dark:text-[#EAF2ED]">
              Évolution du poids
            </h2>
            {hoveredWeightIdx !== null && sortedWeights[hoveredWeightIdx] && (
              <span className="text-xs font-semibold tabular-nums text-[#0D9464] dark:text-[#34D399]">
                {formatShortDate(sortedWeights[hoveredWeightIdx].d)} :{' '}
                {formatDecimalFr(sortedWeights[hoveredWeightIdx].w)} kg
              </span>
            )}
          </div>
          <p className="mb-3 text-xs text-[#5B6E64] dark:text-[#98ABA0]">
            {weightSummary}
          </p>

          {!weightStats ? (
            <div className="rounded-xl border border-dashed border-[#DCE5DF] bg-[#FAFDFB] px-4 py-8 text-center dark:border-[#28372E] dark:bg-[#121B16]">
              <p className="text-sm text-[#5B6E64] dark:text-[#98ABA0]">
                {sortedWeights.length === 1
                  ? 'Ajoute une deuxième pesée pour afficher la courbe.'
                  : 'Enregistre tes pesées dans l’onglet Poids pour suivre ton évolution.'}
              </p>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${wChartW} ${wChartH}`}
              role="img"
              aria-label="Courbe d’évolution du poids"
              className="block h-auto w-full select-none"
            >
              <line
                x1={wPadL}
                y1={wChartH - wPadB}
                x2={wChartW - wPadR}
                y2={wChartH - wPadB}
                className="stroke-[#DCE5DF] dark:stroke-[#2A3930]"
                strokeWidth={1}
              />
              <text
                x={wPadL - 8}
                y={weightStats.py(weightStats.hi) + 4}
                textAnchor="end"
                className="fill-[#62756A] text-[11px] tabular-nums dark:fill-[#98ABA0]"
              >
                {formatDecimalFr(weightStats.hi)}
              </text>
              {weightStats.hi - weightStats.lo > 0.2 && (
                <text
                  x={wPadL - 8}
                  y={weightStats.py(weightStats.lo) + 4}
                  textAnchor="end"
                  className="fill-[#62756A] text-[11px] tabular-nums dark:fill-[#98ABA0]"
                >
                  {formatDecimalFr(weightStats.lo)}
                </text>
              )}
              <text
                x={wPadL}
                y={wChartH - 8}
                className="fill-[#62756A] text-[11px] dark:fill-[#98ABA0]"
              >
                {formatShortDate(sortedWeights[0].d)}
              </text>
              <text
                x={wChartW - wPadR}
                y={wChartH - 8}
                textAnchor="end"
                className="fill-[#62756A] text-[11px] dark:fill-[#98ABA0]"
              >
                {formatShortDate(sortedWeights[sortedWeights.length - 1].d)}
              </text>
              <polyline
                fill="none"
                strokeWidth={2.5}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="stroke-[#0D9464] dark:stroke-[#34D399]"
                points={sortedWeights
                  .map(
                    (pt) =>
                      `${weightStats.px(pt.d).toFixed(1)},${weightStats
                        .py(pt.w)
                        .toFixed(1)}`
                  )
                  .join(' ')}
              />
              {sortedWeights.map((pt, idx) => (
                <circle
                  key={pt.d}
                  cx={weightStats.px(pt.d)}
                  cy={weightStats.py(pt.w)}
                  r={hoveredWeightIdx === idx ? 6 : 4}
                  onMouseEnter={() => setHoveredWeightIdx(idx)}
                  onMouseLeave={() => setHoveredWeightIdx(null)}
                  className="cursor-pointer fill-[#0D9464] stroke-white stroke-2 transition-all dark:fill-[#34D399] dark:stroke-[#16211B]"
                />
              ))}
            </svg>
          )}
        </section>
      </div>

      {/* Real Metabolism Estimate */}
      <MetabolismCard
        log={log}
        goals={goals}
        weights={weights}
        onApplyGoalKcal={onApplyGoalKcal}
      />

      {/* Meal History */}
      <section className="rounded-2xl border border-[#E2EAE5] bg-white p-5 sm:p-6 shadow-[0_1px_3px_rgba(16,40,28,0.04)] dark:border-[#25332B] dark:bg-[#16211B] dark:shadow-none">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#14231C] dark:text-[#EAF2ED]">
            Historique des repas
          </h2>
          {historyKeys.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllHistory((prev) => !prev)}
              aria-expanded={showAllHistory}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-[#0D9464] transition-colors hover:bg-[#ECF8F1] dark:text-[#34D399] dark:hover:bg-[#193528] cursor-pointer"
            >
              <span>
                {showAllHistory
                  ? 'Réduire'
                  : `Tout voir (${historyKeys.length})`}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  showAllHistory ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        {historyKeys.length === 0 ? (
          <p className="text-sm text-[#5B6E64] dark:text-[#98ABA0]">
            Aucun historique pour l’instant.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-[#EDF2EE] dark:divide-[#233229]">
              {(showAllHistory ? historyKeys : historyKeys.slice(0, 3)).map((dk) => {
                const t = dayTotals(log[dk]);
                return (
                  <li key={dk}>
                    <button
                      type="button"
                      onClick={() => onOpenDay(dk)}
                      aria-haspopup="dialog"
                      className="flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl px-2 py-3 text-left transition-colors hover:bg-[#F5F9F6] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0D9464] dark:hover:bg-[#1C2A22] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <span className="block text-sm font-semibold text-[#14231C] dark:text-[#EAF2ED]">
                          {formatDayLabel(dk)}
                        </span>
                        <span className="mt-0.5 block text-xs tabular-nums text-[#5B6E64] dark:text-[#98ABA0]">
                          Prot. {formatDecimalFr(t.p)} · Glu. {formatDecimalFr(t.c)} ·
                          Lip. {formatDecimalFr(t.f)}
                          {t.al
                            ? ` · Alc ${formatDecimalFr(t.al / 10)} d (${Math.round(
                                t.al * 7
                              )} kcal)`
                            : ''}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-bold tabular-nums text-[#14231C] dark:text-[#EAF2ED]">
                          {Math.round(t.k)} kcal
                        </span>
                        <ChevronRight
                          className="h-4 w-4 text-[#7D9186]"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {historyKeys.length > 3 && (
              <button
                type="button"
                onClick={() => setShowAllHistory((prev) => !prev)}
                aria-expanded={showAllHistory}
                className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE5DF] bg-[#FAFDFB] px-4 py-2 text-xs font-semibold text-[#394B42] transition-colors hover:bg-[#EDF3EF] dark:border-[#2C3C32] dark:bg-[#111A15] dark:text-[#C5D4CB] dark:hover:bg-[#1D2B23] cursor-pointer"
              >
                <span>
                  {showAllHistory
                    ? 'Afficher uniquement les 3 derniers'
                    : `Voir les ${historyKeys.length - 3} autres jours`}
                </span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${
                    showAllHistory ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
