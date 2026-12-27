import type { MarketCandle } from './tradingEngine';

export type ReplayDirection = 'up' | 'down';

export interface ReplayRound {
  id: string;
  symbol: string;
  timeframeLabel: string;
  visibleCandles: MarketCandle[];
  hiddenCandles: MarketCandle[];
  anchorClose: number;
  finalClose: number;
  pctMove: number;
  actualDirection: ReplayDirection;
}

export interface ReplayStats {
  currentStreak: number;
  bestStreak: number;
  wins: number;
  losses: number;
  totalRounds: number;
}

export interface ReplayHistoryEntry {
  id: string;
  symbol: string;
  guess: ReplayDirection;
  actual: ReplayDirection;
  pctMove: number;
  won: boolean;
  timestamp: string;
}

export const REPLAY_STATS_KEY = 'brivs_chart_replay_stats_v1';

export const DEFAULT_REPLAY_STATS: ReplayStats = {
  currentStreak: 0,
  bestStreak: 0,
  wins: 0,
  losses: 0,
  totalRounds: 0,
};

export const REPLAY_SYMBOLS = [
  'SPY',
  'QQQ',
  'NVDA',
  'AAPL',
  'TSLA',
  'MSFT',
  'BTC-USD',
  'ETH-USD',
  'EURUSD=X',
  'GC=F',
] as const;

export function createReplayRound(
  candles: MarketCandle[],
  symbol: string,
  timeframeLabel: string,
  options?: {
    visibleCount?: number;
    hideCount?: number;
    startIndex?: number;
  }
): ReplayRound | null {
  const hideCount = Math.max(3, Math.min(30, options?.hideCount ?? 10));
  const visibleCount = Math.max(20, Math.min(90, options?.visibleCount ?? 48));
  const totalNeeded = visibleCount + hideCount;

  if (!Array.isArray(candles) || candles.length < Math.max(26, hideCount + 16)) {
    return null;
  }

  const effectiveVisible = Math.min(visibleCount, candles.length - hideCount);
  const maxStart = candles.length - (effectiveVisible + hideCount);

  const startIdx =
    typeof options?.startIndex === 'number' && Number.isFinite(options.startIndex)
      ? Math.max(0, Math.min(maxStart, Math.floor(options.startIndex)))
      : maxStart > 0
      ? Math.floor(Math.random() * (maxStart + 1))
      : 0;

  const visibleCandles = candles.slice(startIdx, startIdx + effectiveVisible);
  const hiddenCandles = candles.slice(
    startIdx + effectiveVisible,
    Math.min(candles.length, startIdx + effectiveVisible + hideCount)
  );

  if (visibleCandles.length < 10 || hiddenCandles.length === 0) return null;

  const anchorClose = visibleCandles[visibleCandles.length - 1].close;
  const finalClose = hiddenCandles[hiddenCandles.length - 1].close;
  const pctMove = anchorClose > 0 ? ((finalClose - anchorClose) / anchorClose) * 100 : 0;
  const actualDirection: ReplayDirection = finalClose >= anchorClose ? 'up' : 'down';

  // Ensure totalNeeded reference stays honest when caller inspects candle slice
  void totalNeeded;

  return {
    id: `rp_${symbol}_${startIdx}_${Date.now()}`,
    symbol: symbol.toUpperCase(),
    timeframeLabel,
    visibleCandles,
    hiddenCandles,
    anchorClose,
    finalClose,
    pctMove,
    actualDirection,
  };
}

export function scoreReplayGuess(
  prevStats: ReplayStats,
  guess: ReplayDirection,
  actual: ReplayDirection
): { stats: ReplayStats; won: boolean } {
  const won = guess === actual;
  const currentStreak = won ? prevStats.currentStreak + 1 : 0;
  const bestStreak = Math.max(prevStats.bestStreak, currentStreak);

  return {
    won,
    stats: {
      currentStreak,
      bestStreak,
      wins: prevStats.wins + (won ? 1 : 0),
      losses: prevStats.losses + (won ? 0 : 1),
      totalRounds: prevStats.totalRounds + 1,
    },
  };
}

export function getReplayWinRate(stats: ReplayStats): number | null {
  if (stats.totalRounds <= 0) return null;
  return (stats.wins / stats.totalRounds) * 100;
}

export function loadReplayStats(): ReplayStats {
  try {
    const raw = localStorage.getItem(REPLAY_STATS_KEY);
    if (!raw) return DEFAULT_REPLAY_STATS;
    const parsed = JSON.parse(raw);
    return {
      currentStreak: Number.isFinite(parsed?.currentStreak) ? Math.max(0, Math.floor(parsed.currentStreak)) : 0,
      bestStreak: Number.isFinite(parsed?.bestStreak) ? Math.max(0, Math.floor(parsed.bestStreak)) : 0,
      wins: Number.isFinite(parsed?.wins) ? Math.max(0, Math.floor(parsed.wins)) : 0,
      losses: Number.isFinite(parsed?.losses) ? Math.max(0, Math.floor(parsed.losses)) : 0,
      totalRounds: Number.isFinite(parsed?.totalRounds) ? Math.max(0, Math.floor(parsed.totalRounds)) : 0,
    };
  } catch {
    return DEFAULT_REPLAY_STATS;
  }
}

export function saveReplayStats(stats: ReplayStats): void {
  try {
    localStorage.setItem(REPLAY_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota issues
  }
}
