import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Flame,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Share2,
  Trophy,
} from 'lucide-react';
import {
  createReplayRound,
  DEFAULT_REPLAY_STATS,
  getReplayWinRate,
  loadReplayStats,
  REPLAY_SYMBOLS,
  saveReplayStats,
  scoreReplayGuess,
  type ReplayDirection,
  type ReplayHistoryEntry,
  type ReplayRound,
  type ReplayStats,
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

const HIDE_OPTIONS = [5, 10, 20] as const;

export function ChartReplayDesk({ onOpenSymbolInTerminal }: ChartReplayDeskProps) {
  const [symbol, setSymbol] = useState<string>('SPY');
  const [customTicker, setCustomTicker] = useState('');
  const [hideCount, setHideCount] = useState<number>(10);
  const [candlesCache, setCandlesCache] = useState<Record<string, MarketCandle[]>>({});
  const [loading, setLoading] = useState<boolean>(false);
  const [sourceNote, setSourceNote] = useState<string>('Live daily history');

  const [round, setRound] = useState<ReplayRound | null>(null);
  const [guess, setGuess] = useState<ReplayDirection | null>(null);
  const [revealedCount, setRevealedCount] = useState<number>(0);
  const [isRevealing, setIsRevealing] = useState<boolean>(false);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [animateReveal, setAnimateReveal] = useState<boolean>(true);

  const [stats, setStats] = useState<ReplayStats>(() => loadReplayStats());
  const [history, setHistory] = useState<ReplayHistoryEntry[]>([]);
  const [sharedCard, setSharedCard] = useState(false);

  const revealTimerRef = useRef<number | null>(null);

  const stopTimer = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearInterval(revealTimerRef.current);
      revealTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => stopTimer(), [stopTimer]);

  const startRoundFromCandles = useCallback(
    (bars: MarketCandle[], sym: string, hCount: number, tfLabel = '1D') => {
      stopTimer();
      const next = createReplayRound(bars, sym, tfLabel, {
        visibleCount: 44,
        hideCount: hCount,
      });
      setRound(next);
      setGuess(null);
      setRevealedCount(0);
      setIsRevealing(false);
      setLastWon(null);
    },
    [stopTimer]
  );

  const loadSymbol = useCallback(
    async (targetSym: string, hCount: number, forceFresh = false) => {
      const cleanSym = targetSym.trim().toUpperCase() || 'SPY';
      setSymbol(cleanSym);
      if (!forceFresh && candlesCache[cleanSym] && candlesCache[cleanSym].length >= 40) {
        setSourceNote('Cached daily history · 0 AI calls');
        startRoundFromCandles(candlesCache[cleanSym], cleanSym, hCount, '1D');
        return;
      }

      setLoading(true);
      try {
        const res = await fetch(
          `/api/market/chart?symbol=${encodeURIComponent(cleanSym)}&range=1y&interval=1d`
        );
        if (res.ok) {
          const data = (await res.json()) as { candles?: MarketCandle[] };
          if (Array.isArray(data.candles) && data.candles.length >= 36) {
            setCandlesCache((prev) => ({ ...prev, [cleanSym]: data.candles! }));
            setSourceNote('Real market candles · 0 AI calls');
            startRoundFromCandles(data.candles, cleanSym, hCount, '1D');
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fallback below
      }

      // Offline / rate-limit fallback using built-in OHLC history
      const fallback = parseMarketCsv(SAMPLE_MARKET_CSV);
      setSourceNote('Built-in sample candles · 0 AI calls');
      startRoundFromCandles(fallback, cleanSym, hCount, '1D');
      setLoading(false);
    },
    [candlesCache, startRoundFromCandles]
  );

  useEffect(() => {
    void loadSymbol('SPY', 10);
    // Initial mount load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGuess = useCallback(
    (dir: ReplayDirection) => {
      if (!round || guess !== null || isRevealing) return;
      setGuess(dir);

      const finishRound = () => {
        const scored = scoreReplayGuess(stats, dir, round.actualDirection);
        setStats(scored.stats);
        saveReplayStats(scored.stats);
        setLastWon(scored.won);
        setIsRevealing(false);
        setHistory((prev) =>
          [
            {
              id: round.id,
              symbol: round.symbol,
              guess: dir,
              actual: round.actualDirection,
              pctMove: round.pctMove,
              won: scored.won,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
            ...prev,
          ].slice(0, 12)
        );
      };

      if (!animateReveal) {
        setRevealedCount(round.hiddenCandles.length);
        finishRound();
        return;
      }

      setIsRevealing(true);
      let step = 0;
      const intervalMs = round.hiddenCandles.length <= 6 ? 180 : 120;
      revealTimerRef.current = window.setInterval(() => {
        step += 1;
        setRevealedCount(step);
        if (step >= round.hiddenCandles.length) {
          stopTimer();
          finishRound();
        }
      }, intervalMs);
    },
    [animateReveal, guess, isRevealing, round, stats, stopTimer]
  );

  // Keyboard shortcuts: Up/W = Up, Down/S = Down, Space/Enter = Next round (after reveal)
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
        void loadSymbol(symbol, hideCount);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [guess, handleGuess, hideCount, isRevealing, loadSymbol, loading, round, symbol]);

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
      timeframe: 'REPLAY',
      title: 'Chart Replay Challenge',
      bias: activeBias,
      confidenceLabel: `Best streak ${stats.bestStreak}`,
      summary:
        stats.totalRounds > 0
          ? `Scored ${stats.wins}W / ${stats.losses}L (${winRate?.toFixed(0) ?? 0}% win rate) predicting hidden candles on ${round?.symbol || symbol}. Current streak: ${stats.currentStreak}.`
          : 'Play Chart Replay on brivsai.com — hide the next candles, call up or down, and build your streak with zero AI calls.',
      highlights: [
        `Current streak: ${stats.currentStreak} in a row`,
        `Best streak: ${stats.bestStreak} in a row`,
        round && lastWon !== null
          ? `Last round (${round.symbol}): ${round.pctMove >= 0 ? '+' : ''}${round.pctMove.toFixed(2)}% — ${lastWon ? 'HIT' : 'MISS'}`
          : `Hidden window: Next ${hideCount} daily candles`,
      ],
      levels: [
        { label: 'Current Streak', price: `${stats.currentStreak}`, tone: stats.currentStreak > 0 ? 'support' : 'neutral' },
        { label: 'Best Streak', price: `${stats.bestStreak}`, tone: 'support' },
        { label: 'Win Rate', price: winRate === null ? '—' : `${winRate.toFixed(0)}%`, tone: 'neutral' },
        { label: 'Record', price: `${stats.wins}W–${stats.losses}L`, tone: 'neutral' },
      ],
      invalidation: 'Practice reading price action without hindsight bias.',
      sourceLabel: 'Chart Replay Game',
      date: new Date(),
    });
    setSharedCard(true);
    window.setTimeout(() => setSharedCard(false), 2200);
  };

  // SVG chart coordinates
  const chartModel = useMemo(() => {
    if (!round) return null;
    const allSlots = round.visibleCandles.length + round.hiddenCandles.length;
    const shownHidden = round.hiddenCandles.slice(0, revealedCount);
    const plotted = [...round.visibleCandles, ...shownHidden];

    let minPrice = Infinity;
    let maxPrice = -Infinity;
    const sourceForScale = guess === null ? round.visibleCandles : [...round.visibleCandles, ...round.hiddenCandles.slice(0, Math.max(1, revealedCount))];
    for (const c of sourceForScale) {
      if (c.low < minPrice) minPrice = c.low;
      if (c.high > maxPrice) maxPrice = c.high;
    }
    if (!Number.isFinite(minPrice) || !Number.isFinite(maxPrice) || minPrice === maxPrice) {
      minPrice = round.anchorClose * 0.95;
      maxPrice = round.anchorClose * 1.05;
    }
    const pad = (maxPrice - minPrice) * 0.14;
    minPrice -= pad;
    maxPrice += pad;

    const W = 900;
    const H = 290;
    const marginL = 16;
    const marginR = 76;
    const marginT = 18;
    const marginB = 22;
    const plotW = W - marginL - marginR;
    const plotH = H - marginT - marginB;
    const stepX = plotW / allSlots;
    const yFor = (p: number) => marginT + ((maxPrice - p) / (maxPrice - minPrice)) * plotH;
    const xFor = (i: number) => marginL + i * stepX + stepX / 2;

    const splitX = marginL + round.visibleCandles.length * stepX;
    const anchorY = yFor(round.anchorClose);

    // Simple 10-bar SMA overlay on plotted candles
    const smaPoints: string[] = [];
    for (let i = 9; i < plotted.length; i += 1) {
      let sum = 0;
      for (let j = i - 9; j <= i; j += 1) sum += plotted[j].close;
      smaPoints.push(`${xFor(i).toFixed(1)},${yFor(sum / 10).toFixed(1)}`);
    }

    const priceTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const p = minPrice + (maxPrice - minPrice) * (1 - t);
      return { p, y: yFor(p) };
    });

    return {
      W,
      H,
      marginL,
      marginR,
      marginT,
      marginB,
      plotW,
      plotH,
      stepX,
      yFor,
      xFor,
      splitX,
      anchorY,
      plotted,
      smaPath: smaPoints.join(' '),
      priceTicks,
    };
  }, [guess, revealedCount, round]);

  const winRate = getReplayWinRate(stats);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Chart Replay Game
            </h2>
            <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
              {sourceNote}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            The next {hideCount} candles are hidden. Call Up or Down, reveal what actually happened, and build your streak.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            onClick={handleShareStreak}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400"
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
            onClick={() => void loadSymbol(symbol, hideCount)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>New Round</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Flame className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            <span>Current Streak</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.currentStreak}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
            <span>Best Streak</span>
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {stats.bestStreak}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Win Rate
          </p>
          <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
            {winRate === null ? '—' : `${winRate.toFixed(0)}%`}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-center justify-between gap-2">
          <div className="space-y-1">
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
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          {REPLAY_SYMBOLS.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => void loadSymbol(sym, hideCount)}
              className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors ${
                symbol === sym
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {sym.replace('=X', '').replace('-USD', '')}
            </button>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!customTicker.trim()) return;
              void loadSymbol(customTicker, hideCount);
              setCustomTicker('');
            }}
            className="flex items-center gap-1 ml-1"
          >
            <input
              type="text"
              value={customTicker}
              onChange={(e) => setCustomTicker(e.target.value)}
              placeholder="Ticker…"
              aria-label="Custom replay ticker"
              className="w-24 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono uppercase text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/40"
            />
          </form>
        </div>

        <div className="flex items-center gap-3 flex-wrap text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Hide next:</span>
            <div className="inline-flex rounded-md bg-slate-100 dark:bg-slate-800 p-0.5">
              {HIDE_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setHideCount(n);
                    void loadSymbol(symbol, n);
                  }}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono font-medium ${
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
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium ${
              animateReveal
                ? 'border-blue-500/40 text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/30'
                : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            <span>{animateReveal ? 'Animated reveal' : 'Instant reveal'}</span>
          </button>
        </div>
      </div>

      {/* Main Chart Arena */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100">
              {round?.symbol || symbol} · 1D
            </span>
            {round && (
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Anchor: ${round.anchorClose.toFixed(2)}
              </span>
            )}
          </div>
          {onOpenSymbolInTerminal && round && (
            <button
              type="button"
              onClick={() => onOpenSymbolInTerminal(round.symbol)}
              className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              Open {round.symbol} in Terminal →
            </button>
          )}
        </div>

        <div className="p-3 sm:p-4 bg-slate-50/60 dark:bg-slate-950/70">
          {loading || !round || !chartModel ? (
            <div className="h-[290px] flex items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-600" aria-hidden="true" />
              <span>Loading {symbol} candles…</span>
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartModel.W} ${chartModel.H}`}
              className="w-full h-auto max-h-[300px] select-none"
              role="img"
              aria-label={`Chart replay candlestick chart for ${round.symbol}`}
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

              {/* Horizontal grid & price axis */}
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
                    fontSize="11"
                    className="fill-slate-500 dark:fill-slate-400 font-mono"
                  >
                    {tick.p >= 10 ? tick.p.toFixed(2) : tick.p.toFixed(4)}
                  </text>
                </g>
              ))}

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
                    className="fill-slate-600 dark:fill-slate-300 font-mono"
                  >
                    ? {round.hiddenCandles.length} BARS
                  </text>
                  <text
                    x={(chartModel.splitX + chartModel.W - chartModel.marginR) / 2}
                    y={chartModel.marginT + chartModel.plotH / 2 + 10}
                    textAnchor="middle"
                    fontSize="11"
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
                y2={chartModel.marginT + chartModel.plotH}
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

              {/* 10-bar SMA */}
              {chartModel.smaPath && (
                <polyline
                  points={chartModel.smaPath}
                  fill="none"
                  stroke="#3b82f6"
                  strokeWidth="1.6"
                  opacity="0.7"
                />
              )}

              {/* Candlesticks */}
              {chartModel.plotted.map((c, idx) => {
                const isUp = c.close >= c.open;
                const isFuture = idx >= round.visibleCandles.length;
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
                  <g key={`${c.date}-${idx}`} opacity={isFuture ? 1 : 0.94}>
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yHigh}
                      y2={yLow}
                      stroke={color}
                      strokeWidth={isFuture ? 1.8 : 1.3}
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

              {/* Anchor pill */}
              <rect
                x={chartModel.W - chartModel.marginR + 2}
                y={chartModel.anchorY - 10}
                width={68}
                height={20}
                rx="4"
                fill="#0f172a"
              />
              <text
                x={chartModel.W - chartModel.marginR + 36}
                y={chartModel.anchorY + 4}
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                className="fill-white font-mono"
              >
                {round.anchorClose >= 10
                  ? round.anchorClose.toFixed(2)
                  : round.anchorClose.toFixed(4)}
              </text>
            </svg>
          )}
        </div>

        {/* Guess / Result Action Footer */}
        <div className="px-4 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {guess === null ? (
            <>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Where does <strong className="text-slate-900 dark:text-slate-100">{round?.symbol || symbol}</strong> close after the next {round?.hiddenCandles.length ?? hideCount} bars?{' '}
                <span className="hidden sm:inline text-slate-400">(Keys: ↑ / ↓)</span>
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={loading || !round}
                  onClick={() => handleGuess('up')}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-xs disabled:opacity-50 min-w-[128px]"
                >
                  <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                  <span>Guess Up</span>
                </button>
                <button
                  type="button"
                  disabled={loading || !round}
                  onClick={() => handleGuess('down')}
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold shadow-xs disabled:opacity-50 min-w-[128px]"
                >
                  <ArrowDownRight className="w-4 h-4" aria-hidden="true" />
                  <span>Guess Down</span>
                </button>
              </div>
            </>
          ) : isRevealing ? (
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" aria-hidden="true" />
              <span>
                Revealing candle {revealedCount} of {round?.hiddenCandles.length ?? hideCount}… You called{' '}
                <strong className="uppercase">{guess}</strong>.
              </span>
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
                    ${round.anchorClose.toFixed(2)} → ${round.finalClose.toFixed(2)} (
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
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleShareStreak}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-blue-500"
                >
                  Share Result
                </button>
                <button
                  type="button"
                  onClick={() => void loadSymbol(symbol, hideCount)}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  Next Round →
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Recent Rounds */}
      {history.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Session History
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Last {history.length} rounds
            </p>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {history.map((item) => (
              <div
                key={item.id}
                className="px-4 py-2 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5">
                  <span className="font-mono font-bold text-slate-900 dark:text-slate-100 w-16">
                    {item.symbol}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Called <strong className="uppercase">{item.guess}</strong> · Actual{' '}
                    <strong className="uppercase">{item.actual}</strong>
                  </span>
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
