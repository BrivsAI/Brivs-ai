import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Download,
  Lock,
  RefreshCw,
  Search,
  Target,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { authFetch } from '../utils/apiClient';
import {
  computeClientTrackSummary,
  exportTrackRecordCsv,
  type TrackAccessLevel,
  type TrackBreakdownRow,
  type TrackOutcome,
  type TrackRecordSummary,
} from '../utils/trackRecord';
import { normalizePlanKey } from '../../shared/plans';

interface TrackRecordDeskProps {
  onOpenSymbol: (symbol: string, timeframe?: string) => void;
  onUpgrade: () => void;
}

type ScopeMode = 'global' | 'personal';

const OUTCOME_FILTERS: Array<{ id: TrackOutcome | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'hit', label: 'Hit' },
  { id: 'miss', label: 'Miss' },
  { id: 'pending', label: 'Pending' },
  { id: 'neutral', label: 'Neutral' },
];

const TIMEFRAME_FILTERS = ['ALL', '5M', '15M', '1H', '4H', '1D', '1W'];

function formatPrice(val?: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  if (val < 2) return `$${val.toFixed(4)}`;
  return `$${val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatSignedPct(val?: number | null): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `${val > 0 ? '+' : ''}${val.toFixed(2)}%`;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function outcomeTextClass(outcome: TrackOutcome): string {
  if (outcome === 'hit') return 'text-emerald-700 dark:text-emerald-400';
  if (outcome === 'miss') return 'text-red-700 dark:text-red-400';
  if (outcome === 'pending') return 'text-amber-700 dark:text-amber-400';
  return 'text-slate-500 dark:text-slate-400';
}

function outcomeLabel(outcome: TrackOutcome): string {
  if (outcome === 'hit') return 'Hit';
  if (outcome === 'miss') return 'Miss';
  if (outcome === 'pending') return 'Pending';
  return 'Neutral';
}

function BreakdownTable({
  title,
  rows,
}: {
  title: string;
  rows: TrackBreakdownRow[];
}) {
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h3>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {rows.length} groups
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-xs text-slate-500 dark:text-slate-400">
          No calls scored yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2 px-4 font-medium">Group</th>
                <th className="py-2 px-3 font-medium text-right">W / L</th>
                <th className="py-2 px-3 font-medium text-right">Hit Rate</th>
                <th className="py-2 px-4 font-medium text-right">Avg Move</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {rows.slice(0, 8).map((row) => (
                <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 px-4 font-medium text-slate-900 dark:text-slate-100 capitalize">
                    {row.key}
                    <span className="ml-1.5 text-[10px] font-mono tabular-nums text-slate-400">
                      ({row.total})
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {row.hits}/{row.misses}
                  </td>
                  <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {row.hitRatePct !== null ? `${row.hitRatePct.toFixed(1)}%` : '—'}
                  </td>
                  <td
                    className={`py-2 px-4 text-right font-mono tabular-nums font-medium ${
                      row.avgAlignedReturnPct === null
                        ? 'text-slate-400'
                        : row.avgAlignedReturnPct >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {formatSignedPct(row.avgAlignedReturnPct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function TrackRecordDesk({ onOpenSymbol, onUpgrade }: TrackRecordDeskProps) {
  const {
    analysisCalls,
    applyTrackCallQuotes,
    isAdmin,
    plan,
    serverTier,
    user,
  } = useWorkspace();

  const planKey = isAdmin ? 'Admin' : normalizePlanKey(serverTier !== 'Guest' ? serverTier : plan);
  const localAccessLevel: TrackAccessLevel =
    planKey === 'Admin' || planKey === 'Pro' || planKey === 'Ultimate'
      ? 'full'
      : planKey === 'Standard'
      ? 'standard'
      : 'taste';

  const [scope, setScope] = useState<ScopeMode>('global');
  const [symbolFilter, setSymbolFilter] = useState('');
  const [timeframeFilter, setTimeframeFilter] = useState('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<TrackOutcome | 'all'>('all');

  const [globalSummary, setGlobalSummary] = useState<TrackRecordSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRescoring, setIsRescoring] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const accessLevel: TrackAccessLevel =
    scope === 'global' && globalSummary?.accessLevel
      ? globalSummary.accessLevel
      : localAccessLevel;
  const isFullAccess = accessLevel === 'full';
  const canFilterSymbol = accessLevel === 'standard' || accessLevel === 'full';
  const rowLimit = accessLevel === 'full' ? 250 : accessLevel === 'standard' ? 15 : 3;

  const fetchGlobalSummary = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams();
      if (canFilterSymbol && symbolFilter.trim()) {
        params.set('symbol', symbolFilter.trim().toUpperCase());
      }
      if (isFullAccess && timeframeFilter !== 'ALL') {
        params.set('timeframe', timeframeFilter);
      }
      if (isFullAccess && outcomeFilter !== 'all') {
        params.set('outcome', outcomeFilter);
      }
      const queryStr = params.toString();
      const res = await authFetch(`/api/market/track-record${queryStr ? `?${queryStr}` : ''}`);
      const data = (await res.json()) as TrackRecordSummary & { ok?: boolean; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load track record.');
      }
      setGlobalSummary(data);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to load track record right now.');
    } finally {
      setIsLoading(false);
    }
  }, [canFilterSymbol, isFullAccess, outcomeFilter, symbolFilter, timeframeFilter]);

  useEffect(() => {
    if (scope === 'global') {
      void fetchGlobalSummary();
    }
  }, [scope, fetchGlobalSummary]);

  const personalSummary = useMemo(
    () =>
      computeClientTrackSummary(analysisCalls, {
        symbol: canFilterSymbol ? symbolFilter : undefined,
        timeframe: isFullAccess ? timeframeFilter : 'ALL',
        outcome: isFullAccess ? outcomeFilter : 'all',
        includeBreakdowns: isFullAccess,
        limit: rowLimit,
      }),
    [analysisCalls, canFilterSymbol, isFullAccess, outcomeFilter, rowLimit, symbolFilter, timeframeFilter]
  );

  const activeSummary = scope === 'global' ? globalSummary : personalSummary;
  const visibleRows = activeSummary?.recent ?? [];
  const totalMatching = activeSummary?.totalLogged ?? 0;
  const hiddenCount = Math.max(0, totalMatching - visibleRows.length);

  const handleRescoreLive = async () => {
    if (!isFullAccess) {
      onUpgrade();
      return;
    }
    setIsRescoring(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const personalSymbols = Array.from(
        new Set(analysisCalls.map((c) => c.symbol.trim().toUpperCase()).filter(Boolean))
      ).slice(0, 12);
      const res = await authFetch('/api/market/track-record/rescore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbols: personalSymbols,
          symbol: symbolFilter.trim().toUpperCase() || undefined,
          timeframe: timeframeFilter !== 'ALL' ? timeframeFilter : undefined,
          outcome: outcomeFilter !== 'all' ? outcomeFilter : undefined,
        }),
      });
      const data = (await res.json()) as TrackRecordSummary & {
        quotes?: Record<string, number>;
        refreshedSymbols?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Could not re-score live calls right now.');
      }
      setGlobalSummary(data);
      let personalUpdated = 0;
      if (data.quotes && Object.keys(data.quotes).length > 0) {
        personalUpdated = await applyTrackCallQuotes(data.quotes, data.minMovePct ?? 0.5);
      }
      const count = data.refreshedSymbols?.length ?? 0;
      setStatusMessage(
        count > 0
          ? `Re-scored against ${count} live quote${count === 1 ? '' : 's'}${personalUpdated > 0 ? ` · ${personalUpdated} saved call${personalUpdated === 1 ? '' : 's'} updated` : ''}.`
          : 'No active tickers queued to re-score yet.'
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Live re-scoring failed.');
    } finally {
      setIsRescoring(false);
    }
  };

  const handleExportCsv = () => {
    if (!isFullAccess) {
      onUpgrade();
      return;
    }
    const rowsToExport = scope === 'global' ? visibleRows : analysisCalls;
    if (rowsToExport.length === 0) return;
    const csv = exportTrackRecordCsv(rowsToExport);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brivs-track-record-${scope}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const streakText =
    activeSummary && activeSummary.currentStreak.count > 0
      ? `${activeSummary.currentStreak.count} ${activeSummary.currentStreak.type === 'hit' ? 'Hit' : 'Miss'}`
      : '—';

  return (
    <div className="space-y-6" data-testid="track-record-desk">
      {/* Header & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              AI Analysis Track Record
            </h2>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              ±{activeSummary?.minMovePct ?? 0.5}% scoring band
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Every AI chart call logged with its entry close and scored transparently against live market prices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Track record scope"
            className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => setScope('global')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'global'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Global Live
            </button>
            <button
              type="button"
              onClick={() => setScope('personal')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                scope === 'personal'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              My Calls ({analysisCalls.length})
            </button>
          </div>

          <button
            type="button"
            disabled={isRescoring}
            onClick={() => void handleRescoreLive()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500 disabled:opacity-50 whitespace-nowrap"
          >
            {isRescoring ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : isFullAccess ? (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>Re-score Live</span>
          </button>

          <button
            type="button"
            disabled={isFullAccess && visibleRows.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:border-blue-500 disabled:opacity-50 whitespace-nowrap"
          >
            {isFullAccess ? (
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {statusMessage && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2 text-xs text-red-800 dark:text-red-300">
          {errorMessage}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Hit Rate
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {activeSummary?.hitRatePct !== null && activeSummary?.hitRatePct !== undefined
              ? `${activeSummary.hitRatePct.toFixed(1)}%`
              : '—'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Directional only
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Directional W / L
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            <span className="text-emerald-700 dark:text-emerald-400">{activeSummary?.hits ?? 0}</span>
            <span className="mx-1 text-slate-300 dark:text-slate-700">/</span>
            <span className="text-red-700 dark:text-red-400">{activeSummary?.misses ?? 0}</span>
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeSummary?.scoredDirectional ?? 0} scored calls
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Avg Aligned Move
          </p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums ${
              activeSummary?.avgAlignedReturnPct === null || activeSummary?.avgAlignedReturnPct === undefined
                ? 'text-slate-900 dark:text-slate-100'
                : activeSummary.avgAlignedReturnPct >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatSignedPct(activeSummary?.avgAlignedReturnPct)}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Signed with bias
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Current Streak
          </p>
          <p
            className={`text-2xl font-bold font-mono tabular-nums ${
              activeSummary?.currentStreak.type === 'hit'
                ? 'text-emerald-700 dark:text-emerald-400'
                : activeSummary?.currentStreak.type === 'miss'
                ? 'text-red-700 dark:text-red-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {streakText}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Latest scored run
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1 col-span-2 sm:col-span-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Pending / Total
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {activeSummary?.pending ?? 0}
            <span className="text-sm font-medium text-slate-400"> / {activeSummary?.totalLogged ?? 0}</span>
          </p>
          <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeSummary?.neutral ?? 0} neutral excluded
          </p>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={symbolFilter}
              disabled={!canFilterSymbol}
              onChange={(e) => setSymbolFilter(e.target.value.toUpperCase())}
              placeholder={canFilterSymbol ? 'Filter ticker (SPY)' : 'Ticker (Standard+)'}
              aria-label="Filter calls by symbol"
              className="w-48 pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 disabled:opacity-50"
            />
          </div>

          <select
            value={timeframeFilter}
            disabled={!isFullAccess}
            onChange={(e) => setTimeframeFilter(e.target.value)}
            aria-label="Filter calls by timeframe"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
          >
            {TIMEFRAME_FILTERS.map((tf) => (
              <option key={tf} value={tf}>
                {tf === 'ALL' ? 'All Timeframes' : tf}
              </option>
            ))}
          </select>
        </div>

        <div
          role="group"
          aria-label="Filter by outcome"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 overflow-x-auto max-w-full"
        >
          {OUTCOME_FILTERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={!isFullAccess && opt.id !== 'all'}
              onClick={() => setOutcomeFilter(opt.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                outcomeFilter === opt.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pro Breakdowns */}
      {isFullAccess && activeSummary?.breakdowns && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <BreakdownTable title="By Symbol" rows={activeSummary.breakdowns.bySymbol} />
          <BreakdownTable title="By Timeframe" rows={activeSummary.breakdowns.byTimeframe} />
          <BreakdownTable title="By Confidence" rows={activeSummary.breakdowns.byConfidence} />
          <BreakdownTable title="By Bias" rows={activeSummary.breakdowns.byBias} />
        </div>
      )}

      {/* Recent Calls Ledger */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {scope === 'global' ? 'Recent Logged Calls' : 'My Logged Calls'}
          </h3>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {scope === 'personal' && !user
              ? 'Stored on this device — sign in to sync across devices'
              : `Showing ${visibleRows.length} of ${totalMatching}`}
          </span>
        </div>

        {isLoading && scope === 'global' && !globalSummary ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
            <span>Loading live track record...</span>
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="py-9 px-6 text-center space-y-3">
            <Target className="w-7 h-7 mx-auto text-slate-400" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No AI chart calls logged yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Open a live chart in the Market Terminal and run any AI chart analysis. Each call records its entry price and scores automatically once price moves ±0.5%.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenSymbol('SPY')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90"
            >
              <span>Open SPY Chart</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[720px]">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Symbol / TF</th>
                  <th className="py-2.5 px-3 font-medium">Bias / Conf</th>
                  <th className="py-2.5 px-3 font-medium text-right">Entry → Live</th>
                  <th className="py-2.5 px-3 font-medium text-right">Move %</th>
                  <th className="py-2.5 px-3 font-medium text-right">Aligned %</th>
                  <th className="py-2.5 px-3 font-medium">Outcome</th>
                  <th className="py-2.5 px-3 font-medium text-right">Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Chart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {visibleRows.map((call) => (
                  <tr
                    key={call.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {call.symbol}
                      </span>
                      <span className="ml-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {call.timeframe}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-medium capitalize ${
                          call.bias === 'bullish'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : call.bias === 'bearish'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {call.bias}
                      </span>
                      <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                        · {call.confidence}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatPrice(call.entryClose)} → {formatPrice(call.latestScoredPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatSignedPct(call.returnPctSince)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                        call.alignedReturnPct === undefined
                          ? 'text-slate-400'
                          : call.alignedReturnPct > 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : call.alignedReturnPct < 0
                          ? 'text-red-700 dark:text-red-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {formatSignedPct(call.alignedReturnPct)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`font-semibold ${outcomeTextClass(call.outcome)}`}>
                        {outcomeLabel(call.outcome)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatShortDate(call.analyzedAt || call.dataAsOf)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenSymbol(call.symbol, call.timeframe)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        <span>Open</span>
                        <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Restrained Tier Upgrade Row */}
        {!isFullAccess && (
          <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5 flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {accessLevel === 'taste'
                  ? hiddenCount > 0
                    ? `${hiddenCount} more logged call${hiddenCount === 1 ? '' : 's'} + breakdowns locked`
                    : 'Unlock full track record history & live re-scoring'
                  : 'Upgrade to Pro for full history, breakdowns & CSV export'}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {accessLevel === 'taste'
                  ? 'Free shows overall KPIs and the 3 latest calls. Standard unlocks 15 calls + ticker filter; Pro unlocks unlimited history, By Symbol/Timeframe/Confidence/Bias tables, live re-scoring, and CSV export.'
                  : 'Standard includes 15 recent calls and ticker search. Pro adds up to 250 global + permanent personal history, batch live re-scoring, breakdowns, outcome filters, and CSV export.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onUpgrade}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 whitespace-nowrap"
            >
              Upgrade Plan
            </button>
          </div>
        )}
      </div>

      {/* Scoring Methodology Footnote */}
      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
        Scoring rule: Calls stay <span className="font-medium text-slate-700 dark:text-slate-300">Pending</span> until price moves at least ±{activeSummary?.minMovePct ?? 0.5}% from the logged entry close. Bullish calls score Hit above +0.5% and Miss below −0.5% (inverted for Bearish). Neutral calls are excluded from Hit Rate %. Educational research only — not financial advice.
      </p>
    </div>
  );
}
