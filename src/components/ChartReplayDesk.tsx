import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Flame,
  Info,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  Trophy,
} from 'lucide-react';
import {
  computeReplayAnchorMetrics,
  createReplayRound,
  DEFAULT_REPLAY_STATS,
  explainReplayMove,
  formatReplayDateLabel,
  formatReplayPrice,
  getReplayTimeframe,
  getReplayWinRate,
  loadReplayStats,
  REPLAY_SYMBOLS,
  REPLAY_TIMEFRAMES,
  saveReplayStats,
  scoreReplayGuess,
  type ReplayDirection,
  type ReplayDriver,
  type ReplayHistoryEntry,
  type ReplayMode,
  type ReplayRound,
  type ReplayStats,
  type ReplayTimeframeId,
} from '../utils/chartReplay';
import {
  parseMarketCsv,
  SAMPLE_MARKET_CSV,
  type MarketCandle,
} from '../utils/tradingEngine';
import { downloadAnalysisShareCard } from '../utils/shareAnalysisCard';

interface ChartReplayDeskProps {
  onOpenSymbolInTerminal?: (symbol: string) => void;
}

interface CachedFeed {
  candles: MarketCandle[];
  fetchedAt: string;
  isFallback: boolean;
  stale: boolean;
  shortName?: string;
}

const HIDE_OPTIONS = [5, 10, 20] as const;

export function ChartReplayDesk({ onOpenSymbolInTerminal }: ChartReplayDeskProps) {
  const [symbol, setSymbol] = useState<string>('SPY');
  const [timeframeId, setTimeframeId] = useState<ReplayTimeframeId>('1d');
  const [mode, setMode] = useState<ReplayMode>('random');
  const [customTicker, setCustomTicker] = useState('');
  const [hideCount, setHideCount] = useState<number>(10);

  // Keyed by `${symbol}:${timeframeId}` so switching intervals never collides
  const [feedCache, setFeedCache] = useState<Record<string, CachedFeed>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [feedStatus, setFeedStatus] = useState<{
    kind: 'live' | 'cached' | 'stale' | 'fallback';
    label: string;
  }>({ kind: 'live', label: 'Loading live market data…' });

  // Chart overlays
  const [showSma, setShowSma] = useState<boolean>(true);
  const [showLevels, setShowLevels] = useState<boolean>(true);
  const [showVolume, setShowVolume] = useState<boolean>(true);
  const [animateReveal, setAnimateReveal] = useState<boolean>(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const [round, setRound] = useState<ReplayRound | null>(null);
  const [guess, setGuess] = useState<ReplayDirection | null>(null);
  const [revealedCount, setRevealedCount] = useState<number>(0);
  const [isRevealing, setIsRevealing] = useState<boolean>(false);
  const [lastWon, setLastWon] = useState<boolean | null>(null);

  const [stats, setStats] = useState<ReplayStats>(() => loadReplayStats());
  const [history, setHistory] = useState<ReplayHistoryEntry[]>([]);
  const [sharedCard, setSharedCard] = useState(false);

  const revealTimerRef = useRef<number | null>(null);
  const requestIdRef = useRef<number>(0);

  const activeTimeframe = useMemo(() => getReplayTimeframe(timeframeId), [timeframeId]);

  const stopTimer = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearInterval(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopTimer(), [stopTimer]);

  const startRoundFromCandles = useCallback(
    (
      bars: MarketCandle[],
      sym: string,
      tfId: ReplayTimeframeId,
      hCount: number,
      targetMode: ReplayMode
    ) => {
      stopTimer();
      const tf = getReplayTimeframe(tfId);
      const next = createReplayRound(bars, sym, tf.label, {
        visibleCount: tfId === '5m' || tfId === '15m' ? 52 : 46,
        hideCount: hCount,
        mode: targetMode,
        timeframeId: tfId,
      });
      setRound(next);
      setGuess(null);
      setRevealedCount(0);
      setIsRevealing(false);
      setLastWon(null);
      setHoverIdx(null);
    },
    [stopTimer]
  );

  const loadFeed = useCallback(
    async (
      targetSym: string,
      targetTf: ReplayTimeframeId,
      hCount: number,
      targetMode: ReplayMode,
      forceFresh = false
    ) => {
      const cleanSym = targetSym.trim().toUpperCase() || 'SPY';
      const tf = getReplayTimeframe(targetTf);
      const cacheKey = `${cleanSym}:${tf.id}`;

      setSymbol(cleanSym);
      setTimeframeId(tf.id);
      setMode(targetMode);

      const existing = feedCache[cacheKey];
      if (!forceFresh && existing && !existing.isFallback && existing.candles.length >= 30) {
        const ageMin = Math.max(0, Math.round((Date.now() - Date.parse(existing.fetchedAt)) / 60_000));
        setFeedStatus({
          kind: existing.stale ? 'stale' : 'cached',
          label: existing.stale
            ? `Cached live ${tf.label} · feed delayed`
            : `Live ${tf.label} · cached ${ageMin === 0 ? 'just now' : `${ageMin}m ago`}`,
        });
        startRoundFromCandles(existing.candles, cleanSym, tf.id, hCount, targetMode);
        return;
      }

      const reqId = ++requestIdRef.current;
      setLoading(true);
      setHoverIdx(null);

      try {
        const res = await fetch(
          `/api/market/chart?symbol=${encodeURIComponent(cleanSym)}&range=${encodeURIComponent(tf.range)}&interval=${encodeURIComponent(tf.interval)}`
        );
        if (requestIdRef.current !== reqId) return;
        if (res.ok) {
          const data = (await res.json()) as {
            candles?: MarketCandle[];
            fetchedAt?: string;
            stale?: boolean;
            shortName?: string;
          };
          if (Array.isArray(data.candles) && data.candles.length >= Math.max(26, hCount + 16)) {
            const fetchedAt = data.fetchedAt || new Date().toISOString();
            const entry: CachedFeed = {
              candles: data.candles,
              fetchedAt,
              isFallback: false,
              stale: Boolean(data.stale),
              shortName: data.shortName,
            };
            setFeedCache((prev) => ({ ...prev, [cacheKey]: entry }));
            const timeLabel = new Date(fetchedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            setFeedStatus({
              kind: data.stale ? 'stale' : 'live',
              label: data.stale
                ? `Delayed live ${tf.label} · as of ${timeLabel}`
                : `Live market ${tf.label} · ${timeLabel}`,
            });
            startRoundFromCandles(data.candles, cleanSym, tf.id, hCount, targetMode);
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall through to honest offline fallback
      }

      if (requestIdRef.current !== reqId) return;
      const fallback = parseMarketCsv(SAMPLE_MARKET_CSV);
      setFeedStatus({
        kind: 'fallback',
        label: 'Sample data · live feed unavailable',
      });
      startRoundFromCandles(fallback, cleanSym, '1d', Math.min(hCount, 12), targetMode);
      setLoading(false);
    },
    [feedCache, startRoundFromCandles]
  );

  useEffect(() => {
    void loadFeed('SPY', '1d', 10, 'random', true);
    // Initial mount load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const anchorMetrics = useMemo(
    () => (round ? computeReplayAnchorMetrics(round.visibleCandles) : null),
    [round]
  );

  const explanation = useMemo(() => {
    if (!round || guess === null || isRevealing) return null;
    return explainReplayMove(round, guess);
  }, [guess, isRevealing, round]);

  const finishRound = useCallback(
    (activeRound: ReplayRound, dir: ReplayDirection) => {
      const scored = scoreReplayGuess(stats, dir, activeRound.actualDirection);
      const review = explainReplayMove(activeRound, dir);
      setStats(scored.stats);
      saveReplayStats(scored.stats);
      setLastWon(scored.won);
      setIsRevealing(false);
      setHistory((prev) =>
        [
          {
            id: activeRound.id,
            symbol: activeRound.symbol,
            timeframeLabel: activeRound.timeframeLabel,
            mode: activeRound.mode,
            patternTag: review.patternTag,
            guess: dir,
            actual: activeRound.actualDirection,
            pctMove: activeRound.pctMove,
            won: scored.won,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
          ...prev,
        ].slice(0, 15)
      );
    },
    [stats]
  );

  const handleGuess = useCallback(
    (dir: ReplayDirection) => {
      if (!round || guess !== null || isRevealing) return;
      setGuess(dir);

      if (!animateReveal) {
        setRevealedCount(round.hiddenCandles.length);
        finishRound(round, dir);
        return;
      }

      setIsRevealing(true);
      let step = 0;
      const intervalMs = round.hiddenCandles.length <= 6 ? 170 : 110;
      revealTimerRef.current = window.setInterval(() => {
        step += 1;
        setRevealedCount(step);
        if (step >= round.hiddenCandles.length) {
          stopTimer();
          finishRound(round, dir);
        }
      }, intervalMs);
    },
    [animateReveal, finishRound, guess, isRevealing, round, stopTimer]
  );

  const handleSkipAnimation = useCallback(() => {
    if (!round || !guess || !isRevealing) return;
    stopTimer();
    setRevealedCount(round.hiddenCandles.length);
    finishRound(round, guess);
  }, [finishRound, guess, isRevealing, round, stopTimer]);

  const handleNextRound = useCallback(
    (nextMode?: ReplayMode) => {
      const m = nextMode ?? mode;
      // In latest mode, Next Round switches to random so user keeps getting new drills
      if (!nextMode && mode === 'latest') {
        void loadFeed(symbol, timeframeId, hideCount, 'random', false);
        return;
      }
      void loadFeed(symbol, timeframeId, hideCount, m, false);
    },
    [hideCount, loadFeed, mode, symbol, timeframeId]
  );

  // Keyboard shortcuts: Up/W = Up, Down/S = Down, Space/Enter = Next round
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (!round || loading) return;
      if (guess === null) {
        if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'w') {
          e.preventDefault();
          handleGuess('up');
        } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
          e.preventDefault();
          handleGuess('down');
        }
      } else if (!isRevealing && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleNextRound();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guess, handleGuess, handleNextRound, isRevealing, loading, round]);

  const handleResetStats = () => {
    setStats(DEFAULT_REPLAY_STATS);
    saveReplayStats(DEFAULT_REPLAY_STATS);
    setHistory([]);
  };

  const handleShareStreak = () => {
    const winRate = getReplayWinRate(stats);
    const activeBias =
      round && lastWon !== null
        ? round.actualDirection === 'up'
          ? 'bullish'
          : 'bearish'
        : 'neutral';
    downloadAnalysisShareCard({
      symbol: round?.symbol || symbol,
      timeframe: `REPLAY · ${round?.timeframeLabel || activeTimeframe.label}`,
      title: 'Chart Replay Challenge',
      bias: activeBias,
      confidenceLabel: `Best streak ${stats.bestStreak}`,
      summary:
        stats.totalRounds > 0
          ? `Scored ${stats.wins}W / ${stats.losses}L (${winRate?.toFixed(0) ?? 0}% win rate) predicting hidden ${round?.timeframeLabel || activeTimeframe.label} candles on ${round?.symbol || symbol}. Current streak: ${stats.currentStreak}.`
          : 'Practice reading live charts on BRIVS AI — hide the next bars, call up or down, and study why price moved.',
      highlights: [
        `Current streak: ${stats.currentStreak} in a row`,
        `Best streak: ${stats.bestStreak} in a row`,
        explanation
          ? `${explanation.patternTag}: ${explanation.headline}`
          : `Hidden window: Next ${hideCount} ${activeTimeframe.unitLabel}`,
      ],
      levels: [
        { label: 'Current Streak', price: `${stats.currentStreak}`, tone: stats.currentStreak > 0 ? 'support' : 'neutral' },
        { label: 'Best Streak', price: `${stats.bestStreak}`, tone: 'support' },
        { label: 'Win Rate', price: winRate === null ? '—' : `${winRate.toFixed(0)}%`, tone: 'neutral' },
        { label: 'Record', price: `${stats.wins}W–${stats.losses}L`, tone: 'neutral' },
      ],
      invalidation: 'Practice reading live price action without hindsight bias.',
      sourceLabel: 'Chart Replay Practice Arena',
      date: new Date(),
    });
    setSharedCard(true);
    window.setTimeout(() => setSharedCard(false), 2200);
  };

  // SVG chart coordinates (with optional SMA-10/20, Support/Resistance levels, Volume pane, and x-axis dates)
  const chartModel = useMemo(() => {
    if (!round) return null;
    const allSlots = round.visibleCandles.length + round.hiddenCandles.length;
    const shownHidden = round.hiddenCandles.slice(0, revealedCount);
    const plotted = [...round.visibleCandles, ...shownHidden];

    const hasAnyVolume = plotted.some((c) => c.volume > 0);
    const renderVolPane = showVolume && hasAnyVolume;

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    const sourceForScale =
      guess === null
        ? round.visibleCandles
        : [...round.visibleCandles, ...round.hiddenCandles.slice(0, Math.max(1, revealedCount))];

    for (const c of sourceForScale) {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    }
    if (showLevels && anchorMetrics) {
      if (anchorMetrics.support < minPrice) minPrice = anchorMetrics.support;
      if (anchorMetrics.resistance > maxPrice) maxPrice = anchorMetrics.resistance;
    }
    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || minPrice === maxPrice) {
      minPrice = round.anchorClose * 0.95;
      maxPrice = round.anchorClose * 1.05;
    }
    const pad = (maxPrice - minPrice) * 0.12;
    minPrice -= pad;
    maxPrice += pad;

    const W = 920;
    const H = renderVolPane ? 344 : 300;
    const marginL = 14;
    const marginR = 82;
    const marginT = 16;
    const marginB = 26;
    const volPaneH = renderVolPane ? 48 : 0;
    const volGap = renderVolPane ? 10 : 0;
    const plotW = W - marginL - marginR;
    const plotH = H - marginT - marginB - volPaneH - volGap;
    const volTop = marginT + plotH + volGap;
    const stepX = plotW / allSlots;

    const yFor = (p: number) => marginT + ((maxPrice - p) / (maxPrice - minPrice)) * plotH;
    const xFor = (i: number) => marginL + i * stepX + stepX / 2;

    const splitX = marginL + round.visibleCandles.length * stepX;
    const anchorY = yFor(round.anchorClose);

    const buildSmaPath = (period: number) => {
      const pts: string[] = [];
      for (let i = period - 1; i < plotted.length; i += 1) {
        let sum = 0;
        for (let j = i - (period - 1); j <= i; j += 1) sum += plotted[j].close;
        pts.push(`${xFor(i).toFixed(1)},${yFor(sum / period).toFixed(1)}`);
      }
      return pts.join(' ');
    };

    const maxVol = renderVolPane
      ? Math.max(1, ...plotted.map((c) => c.volume))
      : 1;

    const priceTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const p = minPrice + (maxPrice - minPrice) * (1 - t);
      return { p, y: yFor(p) };
    });

    // Show ~5 evenly spaced date ticks strictly across plotted candles (zero spoilers!)
    const dateTicks: Array<{ x: number; label: string }> = [];
    const tfForLabels: ReplayTimeframeId = round.timeframeId ?? timeframeId;
    const tickCount = 5;
    if (plotted.length > 4) {
      const step = Math.max(1, Math.floor((plotted.length - 1) / (tickCount - 1)));
      for (let idx = 0; idx < plotted.length; idx += step) {
        dateTicks.push({
          x: xFor(idx),
          label: formatReplayDateLabel(plotted[idx].date, tfForLabels),
        });
      }
    }

    return {
      W,
      H,
      marginL,
      marginR,
      marginT,
      marginB,
      plotW,
      plotH,
      volTop,
      volPaneH,
      renderVolPane,
      maxVol,
      stepX,
      yFor,
      xFor,
      splitX,
      anchorY,
      plotted,
      sma10Path: showSma ? buildSmaPath(10) : '',
      sma20Path: showSma ? buildSmaPath(20) : '',
      priceTicks,
      dateTicks,
      supportY: anchorMetrics ? yFor(anchorMetrics.support) : null,
      resistanceY: anchorMetrics ? yFor(anchorMetrics.resistance) : null,
    };
  }, [anchorMetrics, guess, revealedCount, round, showLevels, showSma, showVolume, timeframeId]);

  const hoveredCandle =
    chartModel && hoverIdx !== null && hoverIdx >= 0 && hoverIdx < chartModel.plotted.length
      ? chartModel.plotted[hoverIdx]
      : null;

  const winRate = getReplayWinRate(stats);

  const handleChartPointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!chartModel) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * chartModel.W;
    const idx = Math.floor((svgX - chartModel.marginL) / chartModel.stepX);
    if (idx >= 0 && idx < chartModel.plotted.length) {
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Chart Replay Practice Arena
            </h2>
            <span
              className={`text-[11px] font-mono font-medium ${
                feedStatus.kind === 'fallback'
                  ? 'text-amber-600 dark:text-amber-400'
                  : feedStatus.kind === 'stale'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {feedStatus.label}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Practice reading real {activeTimeframe.description} charts — call Up or Down, reveal what happened, and study why price moved.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={() => void loadFeed(symbol, timeframeId, hideCount, mode, true)}
            disabled={loading}
            title="Fetch fresh live candles from market feed"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{feedStatus.kind === 'fallback' ? 'Retry Live' : 'Refresh Live'}</span>
          </button>
          <button
            type="button"
            onClick={handleShareStreak}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
          >
            {sharedCard ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span>Saved PNG</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Share Streak</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleNextRound('random')}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            <span>New Round</span>
          </button>
        </div>
      </div>

      {/* Honest offline / fallback notice */}
      {feedStatus.kind === 'fallback' && (
        <div className="rounded-lg border border-amber-300/70 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
          <span>
            Live market data is temporarily unreachable for {symbol} ({activeTimeframe.label}). Showing built-in daily sample candles so you can keep practicing.
          </span>
          <button
            type="button"
            onClick={() => void loadFeed(symbol, timeframeId, hideCount, mode, true)}
            className="font-semibold underline hover:opacity-80 whitespace-nowrap"
          >
            Retry live feed
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-0.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            <span>Current Streak</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.currentStreak}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-0.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            <span>Best Streak</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.bestStreak}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-0.5">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Win Rate
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {winRate === null ? '—' : `${winRate.toFixed(0)}%`}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Record (W / L)
            </p>
            <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              <span className="text-emerald-600 dark:text-emerald-400">{stats.wins}</span>
              <span className="text-slate-300 dark:text-slate-600 mx-1">/</span>
              <span className="text-red-500 dark:text-red-400">{stats.losses}</span>
            </p>
          </div>
          {stats.totalRounds > 0 && (
            <button
              type="button"
              onClick={handleResetStats}
              title="Reset local streak stats"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Controls Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
        {/* Row 1: Symbol selector + Custom ticker */}
        <div className="p-3 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            {REPLAY_SYMBOLS.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => void loadFeed(sym, timeframeId, hideCount, mode, false)}
                className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors whitespace-nowrap ${
                  symbol === sym
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {sym.replace('=X', '').replace('-USD', '')}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customTicker.trim()) return;
              void loadFeed(customTicker, timeframeId, hideCount, mode, true);
              setCustomTicker('');
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              value={customTicker}
              onChange={(e) => setCustomTicker(e.target.value)}
              placeholder="Any ticker…"
              aria-label="Custom replay ticker"
              className="w-28 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap"
            >
              Load
            </button>
          </form>
        </div>

        {/* Row 2: Timeframe, Mode, Hide Count, Reveal Speed */}
        <div className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3 flex-wrap">
            {/* Timeframe Segmented Control */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">Timeframe:</span>
              <div
                role="group"
                aria-label="Replay timeframe"
                className="inline-flex rounded-md bg-slate-100 dark:bg-slate-800 p-0.5"
              >
                {REPLAY_TIMEFRAMES.map((tf) => (
                  <button
                    key={tf.id}
                    type="button"
                    onClick={() => void loadFeed(symbol, tf.id, hideCount, mode, false)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono font-semibold transition-colors whitespace-nowrap ${
                      timeframeId === tf.id
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tf.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Drill Mode */}
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">Mode:</span>
              <div
                role="group"
                aria-label="Replay drill mode"
                className="inline-flex rounded-md bg-slate-100 dark:bg-slate-800 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => void loadFeed(symbol, timeframeId, hideCount, 'random', false)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                    mode === 'random'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Random Past
                </button>
                <button
                  type="button"
                  onClick={() => void loadFeed(symbol, timeframeId, hideCount, 'latest', false)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap ${
                    mode === 'latest'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Latest Setup
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">Hide next:</span>
              <div className="inline-flex rounded-md bg-slate-100 dark:bg-slate-800 p-0.5">
                {HIDE_OPTIONS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setHideCount(n);
                      void loadFeed(symbol, timeframeId, n, mode, false);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium whitespace-nowrap ${
                      hideCount === n
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setAnimateReveal((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                animateReveal
                  ? 'border-blue-500/40 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              <span>{animateReveal ? 'Animated' : 'Instant'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Chart Arena */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        {/* Arena Header + Overlay Toggles */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
              {round?.symbol || symbol} · {round?.timeframeLabel || activeTimeframe.label}
            </span>
            {round && (
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Anchor {formatReplayPrice(round.anchorClose)}
              </span>
            )}
            {mode === 'latest' && (
              <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                Most recent live bars
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 flex-wrap text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowSma((v) => !v)}
                className={`px-2 py-0.5 rounded border font-medium transition-colors whitespace-nowrap ${
                  showSma
                    ? 'border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                SMA 10/20
              </button>
              <button
                type="button"
                onClick={() => setShowLevels((v) => !v)}
                className={`px-2 py-0.5 rounded border font-medium transition-colors whitespace-nowrap ${
                  showLevels
                    ? 'border-slate-400/60 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                S/R Levels
              </button>
              <button
                type="button"
                onClick={() => setShowVolume((v) => !v)}
                className={`px-2 py-0.5 rounded border font-medium transition-colors whitespace-nowrap ${
                  showVolume
                    ? 'border-slate-400/60 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                    : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                }`}
              >
                Volume
              </button>
            </div>
            {onOpenSymbolInTerminal && round && (
              <button
                type="button"
                onClick={() => onOpenSymbolInTerminal(round.symbol)}
                className="font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                Open Terminal →
              </button>
            )}
          </div>
        </div>

        {/* Crosshair OHLC Strip (compact, zero layout shift) */}
        <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/80 dark:bg-slate-950/60 flex items-center justify-between gap-3 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 min-h-[28px] overflow-x-auto whitespace-nowrap">
          {hoveredCandle ? (
            <div className="flex items-center gap-3">
              <span className="text-slate-700 dark:text-slate-200 font-semibold">
                {hoveredCandle.date}
              </span>
              <span>O {formatReplayPrice(hoveredCandle.open)}</span>
              <span>H {formatReplayPrice(hoveredCandle.high)}</span>
              <span>L {formatReplayPrice(hoveredCandle.low)}</span>
              <span
                className={
                  hoveredCandle.close >= hoveredCandle.open
                    ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                    : 'text-red-500 dark:text-red-400 font-semibold'
                }
              >
                C {formatReplayPrice(hoveredCandle.close)}
              </span>
              {hoveredCandle.volume > 0 && (
                <span>Vol {hoveredCandle.volume.toLocaleString()}</span>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-4">
              {showSma && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-blue-500 inline-block" aria-hidden="true" />
                    <span>SMA 10</span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-amber-500 inline-block" aria-hidden="true" />
                    <span>SMA 20</span>
                  </span>
                </>
              )}
              {showLevels && anchorMetrics && (
                <>
                  <span className="text-red-500 dark:text-red-400">
                    R {formatReplayPrice(anchorMetrics.resistance)}
                  </span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    S {formatReplayPrice(anchorMetrics.support)}
                  </span>
                </>
              )}
              <span className="hidden sm:inline text-slate-400">
                Hover bars for exact OHLC
              </span>
            </div>
          )}
        </div>

        {/* Candlestick SVG */}
        <div className="p-2 sm:p-4 bg-slate-50/40 dark:bg-slate-950/70">
          {loading || !round || !chartModel ? (
            <div className="h-[310px] flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" aria-hidden="true" />
              <span>Loading live {symbol} {activeTimeframe.label} candles…</span>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartModel.W} ${chartModel.H}`}
              className="w-full h-auto max-h-[360px] select-none cursor-crosshair"
              role="img"
              aria-label={`Chart replay candlestick chart for ${round.symbol} on ${round.timeframeLabel} timeframe`}
              onMouseMove={handleChartPointerMove}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <pattern
                  id="replay-hidden-hatch"
                  width="12"
                  height="12"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="12"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-slate-300/45 dark:text-slate-700/55"
                  />
                </pattern>
              </defs>

              {/* Horizontal price grid & axis */}
              {chartModel.priceTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={chartModel.marginL}
                    x2={chartModel.W - chartModel.marginR}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="currentColor"
                    strokeDasharray="3 4"
                    className="text-slate-200 dark:text-slate-800"
                  />
                  <text
                    x={chartModel.W - chartModel.marginR + 8}
                    y={tick.y + 4}
                    fontSize="10.5"
                    className="fill-slate-500 dark:fill-slate-400 font-mono"
                  >
                    {formatReplayPrice(tick.p)}
                  </text>
                </g>
              ))}

              {/* Visible 20-bar Support & Resistance lines */}
              {showLevels && chartModel.resistanceY !== null && anchorMetrics && (
                <g>
                  <line
                    x1={chartModel.marginL}
                    x2={chartModel.W - chartModel.marginR}
                    y1={chartModel.resistanceY}
                    y2={chartModel.resistanceY}
                    stroke="#ef4444"
                    strokeWidth="1"
                    strokeDasharray="5 4"
                    opacity="0.65"
                  />
                  <text
                    x={chartModel.marginL + 4}
                    y={Math.max(chartModel.marginT + 10, chartModel.resistanceY - 4)}
                    fontSize="9.5"
                    fontWeight="600"
                    className="fill-red-500 dark:fill-red-400 font-mono"
                  >
                    R {formatReplayPrice(anchorMetrics.resistance)}
                  </text>
                </g>
              )}
              {showLevels && chartModel.supportY !== null && anchorMetrics && (
                <g>
                  <line
                    x1={chartModel.marginL}
                    x2={chartModel.W - chartModel.marginR}
                    y1={chartModel.supportY}
                    y2={chartModel.supportY}
                    stroke="#10b981"
                    strokeWidth="1"
                    strokeDasharray="5 4"
                    opacity="0.65"
                  />
                  <text
                    x={chartModel.marginL + 4}
                    y={Math.min(chartModel.marginT + chartModel.plotH - 4, chartModel.supportY + 12)}
                    fontSize="9.5"
                    fontWeight="600"
                    className="fill-emerald-600 dark:fill-emerald-400 font-mono"
                  >
                    S {formatReplayPrice(anchorMetrics.support)}
                  </text>
                </g>
              )}

              {/* Hidden future zone mask */}
              <rect
                x={chartModel.splitX}
                y={chartModel.marginT}
                width={Math.max(0, chartModel.W - chartModel.marginR - chartModel.splitX)}
                height={chartModel.plotH}
                fill="url(#replay-hidden-hatch)"
                rx="4"
              />
              {guess === null && (
                <g>
                  <text
                    x={(chartModel.splitX + chartModel.W - chartModel.marginR) / 2}
                    y={chartModel.marginT + chartModel.plotH / 2 - 8}
                    textAnchor="middle"
                    fontSize="12"
                    fontWeight="700"
                    className="fill-slate-700 dark:fill-slate-200 font-mono"
                  >
                    ? {round.hiddenCandles.length} {round.timeframeLabel}
                  </text>
                  <text
                    x={(chartModel.splitX + chartModel.W - chartModel.marginR) / 2}
                    y={chartModel.marginT + chartModel.plotH / 2 + 10}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="600"
                    className="fill-slate-500 dark:fill-slate-400 font-mono"
                  >
                    HIDDEN
                  </text>
                </g>
              )}

              {/* Split divider line */}
              <line
                x1={chartModel.splitX}
                x2={chartModel.splitX}
                y1={chartModel.marginT}
                y2={chartModel.marginT + chartModel.plotH + (chartModel.renderVolPane ? chartModel.volPaneH + 10 : 0)}
                stroke="#3b82f6"
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />

              {/* Anchor close horizontal reference line */}
              <line
                x1={chartModel.marginL}
                x2={chartModel.W - chartModel.marginR}
                y1={chartModel.anchorY}
                y2={chartModel.anchorY}
                stroke="#64748b"
                strokeWidth="1"
                strokeDasharray="2 3"
              />

              {/* Hover crosshair line */}
              {hoverIdx !== null && hoverIdx < chartModel.plotted.length && (
                <line
                  x1={chartModel.xFor(hoverIdx)}
                  x2={chartModel.xFor(hoverIdx)}
                  y1={chartModel.marginT}
                  y2={chartModel.marginT + chartModel.plotH + (chartModel.renderVolPane ? chartModel.volPaneH + 10 : 0)}
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="2 2"
                  className="text-slate-400 dark:text-slate-600"
                />
              )}

              {/* SMA 20 & SMA 10 overlays */}
              {chartModel.sma20Path && (
                <polyline
                  points={chartModel.sma20Path}
                  fill="none"
                  stroke="#d97706"
                  strokeWidth="1.4"
                  opacity="0.72"
                />
              )}
              {chartModel.sma10Path && (
                <polyline
                  points={chartModel.sma10Path}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="1.6"
                  opacity="0.82"
                />
              )}

              {/* Candlesticks */}
              {chartModel.plotted.map((c, idx) => {
                const isUp = c.close >= c.open;
                const isFuture = idx >= round.visibleCandles.length;
                const isHovered = hoverIdx === idx;
                const cx = chartModel.xFor(idx);
                const bodyW = Math.max(3, chartModel.stepX * 0.62);
                const yHigh = chartModel.yFor(c.high);
                const yLow = chartModel.yFor(c.low);
                const yOpen = chartModel.yFor(c.open);
                const yClose = chartModel.yFor(c.close);
                const bodyTop = Math.min(yOpen, yClose);
                const bodyH = Math.max(2, Math.abs(yClose - yOpen));
                const color = isUp ? '#10b981' : '#ef4444';

                return (
                  <g key={`${c.date}-${idx}`} opacity={isHovered ? 1 : isFuture ? 1 : 0.92}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yHigh}
                      y2={yLow}
                      stroke={color}
                      strokeWidth={isHovered || isFuture ? 1.8 : 1.3}
                    />
                    <rect
                      x={cx - bodyW / 2}
                      y={bodyTop}
                      width={bodyW}
                      height={bodyH}
                      fill={color}
                      rx="1"
                    />
                  </g>
                );
              })}

              {/* Volume Histogram Pane */}
              {chartModel.renderVolPane && (
                <g>
                  <line
                    x1={chartModel.marginL}
                    x2={chartModel.W - chartModel.marginR}
                    y1={chartModel.volTop}
                    y2={chartModel.volTop}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-800"
                    strokeWidth="1"
                  />
                  {chartModel.plotted.map((c, idx) => {
                    const isUp = c.close >= c.open;
                    const barH = Math.max(1.5, (c.volume / chartModel.maxVol) * (chartModel.volPaneH - 4));
                    const cx = chartModel.xFor(idx);
                    const barW = Math.max(2.5, chartModel.stepX * 0.58);
                    const isFuture = idx >= round.visibleCandles.length;
                    return (
                      <rect
                        key={`v-${idx}`}
                        x={cx - barW / 2}
                        y={chartModel.volTop + chartModel.volPaneH - barH}
                        width={barW}
                        height={barH}
                        fill={isUp ? '#10b981' : '#ef4444'}
                        opacity={isFuture ? 0.65 : 0.35}
                        rx="0.5"
                      />
                    );
                  })}
                  <text
                    x={chartModel.W - chartModel.marginR + 8}
                    y={chartModel.volTop + 12}
                    fontSize="9.5"
                    className="fill-slate-400 font-mono"
                  >
                    VOL
                  </text>
                </g>
              )}

              {/* Bottom x-axis date ticks (only plotted candles — zero future leaks) */}
              {chartModel.dateTicks.map((dt, idx) => (
                <text
                  key={`dt-${idx}`}
                  x={dt.x}
                  y={chartModel.H - 7}
                  textAnchor="middle"
                  fontSize="10"
                  className="fill-slate-400 dark:fill-slate-500 font-mono"
                >
                  {dt.label}
                </text>
              ))}

              {/* Anchor close badge on right axis */}
              <rect
                x={chartModel.W - chartModel.marginR + 2}
                y={chartModel.anchorY - 10}
                width={76}
                height={20}
                rx="4"
                fill="#0f172a"
              />
              <text
                x={chartModel.W - chartModel.marginR + 40}
                y={chartModel.anchorY + 4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                className="fill-white font-mono"
              >
                {formatReplayPrice(round.anchorClose)}
              </text>
            </svg>
          )}
        </div>

        {/* Guess / Result Action Footer */}
        <div className="px-4 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {guess === null ? (
            <>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Where does <strong className="text-slate-900 dark:text-slate-100">{round?.symbol || symbol}</strong> close after the next {round?.hiddenCandles.length ?? hideCount} {round?.timeframeLabel || activeTimeframe.label} bars?{' '}
                <span className="hidden sm:inline text-slate-400">(Keys: ↑ / ↓)</span>
              </p>
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={loading || !round}
                  onClick={() => handleGuess('up')}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold disabled:opacity-50 min-w-[128px] whitespace-nowrap"
                >
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  <span>Guess Up</span>
                </button>
                <button
                  type="button"
                  disabled={loading || !round}
                  onClick={() => handleGuess('down')}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-50 min-w-[128px] whitespace-nowrap"
                >
                  <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                  <span>Guess Down</span>
                </button>
              </div>
            </>
          ) : isRevealing ? (
            <div className="flex items-center justify-between gap-3 w-full flex-wrap">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
                <span>
                  Revealing bar {revealedCount} of {round?.hiddenCandles.length ?? hideCount}… You called{' '}
                  <strong className="uppercase">{guess}</strong>.
                </span>
              </div>
              <button
                type="button"
                onClick={handleSkipAnimation}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                Skip to breakdown →
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 flex-wrap">
                <span
                  className={`px-2.5 py-1 rounded-md text-xs font-bold uppercase font-mono ${
                    lastWon
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                      : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                  }`}
                >
                  {lastWon ? 'HIT' : 'MISS'}
                </span>
                {round && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                    {formatReplayPrice(round.anchorClose)} → {formatReplayPrice(round.finalClose)} (
                    <span
                      className={
                        round.pctMove >= 0
                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                          : 'text-red-500 dark:text-red-400 font-semibold'
                      }
                    >
                      {round.pctMove >= 0 ? '+' : ''}
                      {round.pctMove.toFixed(2)}%
                    </span>
                    )
                  </p>
                )}
                {explanation && (
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    · {explanation.patternTag}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleShareStreak}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 whitespace-nowrap"
                >
                  Share Result
                </button>
                <button
                  type="button"
                  onClick={() => handleNextRound('random')}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap"
                >
                  Next Round →
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Why It Moved — Deterministic Post-Reveal Explanation Panel */}
      {explanation && round ? (
        <section
          aria-label="Why It Moved Analysis"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600 dark:text-blue-400">
                Why It Moved · {explanation.patternTag}
              </p>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {explanation.headline}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {explanation.summary}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400 shrink-0 whitespace-nowrap">
              {round.symbol} · {round.timeframeLabel}
            </span>
          </div>

          {/* Data-Backed Drivers Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-5 gap-y-4">
            {explanation.drivers.map((driver: ReplayDriver) => (
              <div
                key={driver.label}
                className="space-y-1 pt-2.5 border-t border-slate-100 dark:border-slate-800/80"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {driver.label}
                  </span>
                  <span
                    className={`text-xs font-mono font-semibold tabular-nums whitespace-nowrap ${
                      driver.tone === 'bullish'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : driver.tone === 'bearish'
                        ? 'text-red-500 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {driver.value}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {driver.detail}
                </p>
              </div>
            ))}
          </div>

          {/* Actionable Strategy Takeaway */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5 text-xs">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Strategy Takeaway
              </p>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {explanation.coachingTip}
              </p>
            </div>
          </div>
        </section>
      ) : (
        <section
          aria-label="Why It Moved Preview"
          className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 px-4 py-3.5 flex items-start gap-2.5"
        >
          <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Why It Moved Breakdown:
            </span>{' '}
            Lock in <strong>Up</strong> or <strong>Down</strong> above to reveal the full explanation — trend alignment vs SMA 10/20, RSI-14 momentum, support/resistance reaction, volume conviction, and a concrete strategy takeaway.
          </div>
        </section>
      )}

      {/* Session History */}
      {history.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Session History
            </p>
            <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Last {history.length} rounds
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {history.map((item) => (
              <div
                key={item.id}
                className="px-4 py-2 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100 w-16">
                    {item.symbol}
                  </span>
                  {item.timeframeLabel && (
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 w-8">
                      {item.timeframeLabel}
                    </span>
                  )}
                  <span className="text-slate-500 dark:text-slate-400">
                    Called <strong className="uppercase">{item.guess}</strong> · Actual{' '}
                    <strong className="uppercase">{item.actual}</strong>
                  </span>
                  {item.patternTag && (
                    <span className="text-[11px] text-blue-600 dark:text-blue-400">
                      · {item.patternTag}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums">
                  <span
                    className={
                      item.pctMove >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-500 dark:text-red-400'
                    }
                  >
                    {item.pctMove >= 0 ? '+' : ''}
                    {item.pctMove.toFixed(2)}%
                  </span>
                  <span
                    className={`font-bold w-10 text-right ${
                      item.won
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-500 dark:text-red-400'
                    }`}
                  >
                    {item.won ? 'HIT' : 'MISS'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
