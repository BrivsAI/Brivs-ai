import {
  calculateATR,
  calculateRSI,
  calculateSMA,
  type MarketCandle,
} from './tradingEngine';

export type ReplayDirection = 'up' | 'down';

export type ReplayTimeframeId = '5m' | '15m' | '1h' | '1d' | '1wk';

export type ReplayMode = 'random' | 'latest';

export interface ReplayTimeframeDef {
  id: ReplayTimeframeId;
  label: string;
  interval: ReplayTimeframeId;
  range: '5d' | '1mo' | '3mo' | '1y' | '5y';
  description: string;
  unitLabel: string;
}

export const REPLAY_TIMEFRAMES: readonly ReplayTimeframeDef[] = [
  { id: '5m', label: '5m', interval: '5m', range: '5d', description: '5-minute', unitLabel: '5m bars' },
  { id: '15m', label: '15m', interval: '15m', range: '1mo', description: '15-minute', unitLabel: '15m bars' },
  { id: '1h', label: '1H', interval: '1h', range: '3mo', description: 'hourly', unitLabel: '1H bars' },
  { id: '1d', label: '1D', interval: '1d', range: '1y', description: 'daily', unitLabel: 'daily bars' },
  { id: '1wk', label: '1W', interval: '1wk', range: '5y', description: 'weekly', unitLabel: 'weekly bars' },
] as const;

export function getReplayTimeframe(id: ReplayTimeframeId): ReplayTimeframeDef {
  return REPLAY_TIMEFRAMES.find((tf) => tf.id === id) ?? REPLAY_TIMEFRAMES[3];
}

export interface ReplayRound {
  id: string;
  symbol: string;
  timeframeLabel: string;
  timeframeId?: ReplayTimeframeId;
  mode?: ReplayMode;
  visibleCandles: MarketCandle[];
  hiddenCandles: MarketCandle[];
  anchorClose: number;
  finalClose: number;
  pctMove: number;
  actualDirection: ReplayDirection;
}

export interface ReplayAnchorMetrics {
  support: number;
  resistance: number;
  sma10: number | null;
  sma20: number | null;
  sma10SlopePct: number | null;
  rsi14: number | null;
  atr14: number | null;
  avgVisibleVolume: number;
}

export interface ReplayDriver {
  label: string;
  value: string;
  tone: 'bullish' | 'bearish' | 'neutral';
  detail: string;
}

export interface ReplayExplanation {
  patternTag: string;
  headline: string;
  summary: string;
  coachingTip: string;
  drivers: ReplayDriver[];
  metrics: ReplayAnchorMetrics;
  peakMovePct: number;
  troughMovePct: number;
  upBars: number;
  downBars: number;
  volumeRatio: number | null;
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
  timeframeLabel?: string;
  mode?: ReplayMode;
  patternTag?: string;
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

export function formatReplayPrice(price: number): string {
  if (!Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  if (abs >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (abs >= 10) return price.toFixed(2);
  return price.toFixed(4);
}

export function formatReplayDateLabel(dateStr: string, timeframeId: ReplayTimeframeId = '1d'): string {
  if (!dateStr) return '';
  if (timeframeId === '5m' || timeframeId === '15m') {
    const parts = dateStr.split(' ');
    if (parts.length >= 2) {
      const mmdd = parts[0].slice(5);
      return `${mmdd} ${parts[1].slice(0, 5)}`;
    }
    return dateStr.slice(-5);
  }
  if (timeframeId === '1h') {
    const parts = dateStr.split(' ');
    if (parts.length >= 2) {
      return `${parts[0].slice(5)} ${parts[1].slice(0, 5)}`;
    }
    return dateStr.slice(5);
  }
  return dateStr.slice(5, 10) || dateStr;
}

export function createReplayRound(
  candles: MarketCandle[],
  symbol: string,
  timeframeLabel: string,
  options?: {
    visibleCount?: number;
    hideCount?: number;
    startIndex?: number;
    mode?: ReplayMode;
    timeframeId?: ReplayTimeframeId;
  }
): ReplayRound | null {
  const hideCount = Math.max(3, Math.min(30, options?.hideCount ?? 10));
  const visibleCount = Math.max(20, Math.min(90, options?.visibleCount ?? 48));
  const mode: ReplayMode = options?.mode ?? 'random';

  if (!Array.isArray(candles) || candles.length < Math.max(26, hideCount + 16)) {
    return null;
  }

  const effectiveVisible = Math.min(visibleCount, candles.length - hideCount);
  const maxStart = candles.length - (effectiveVisible + hideCount);

  let startIdx: number;
  if (typeof options?.startIndex === 'number' && Number.isFinite(options.startIndex)) {
    startIdx = Math.max(0, Math.min(maxStart, Math.floor(options.startIndex)));
  } else if (mode === 'latest') {
    startIdx = Math.max(0, maxStart);
  } else {
    startIdx = maxStart > 0 ? Math.floor(Math.random() * (maxStart + 1)) : 0;
  }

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

  return {
    id: `rp_${symbol}_${options?.timeframeId ?? timeframeLabel}_${startIdx}_${Date.now()}`,
    symbol: symbol.toUpperCase(),
    timeframeLabel,
    timeframeId: options?.timeframeId,
    mode,
    visibleCandles,
    hiddenCandles,
    anchorClose,
    finalClose,
    pctMove,
    actualDirection,
  };
}

export function computeReplayAnchorMetrics(visibleCandles: MarketCandle[]): ReplayAnchorMetrics {
  const closes = visibleCandles.map((c) => c.close);
  const lookback = visibleCandles.slice(-20);
  let support = Infinity;
  let resistance = -Infinity;
  for (const c of lookback) {
    if (c.low < support) support = c.low;
    if (c.high > resistance) resistance = c.high;
  }
  const fallbackClose = closes[closes.length - 1] ?? 100;
  if (!Number.isFinite(support)) support = fallbackClose * 0.97;
  if (!Number.isFinite(resistance)) resistance = fallbackClose * 1.03;

  const sma10Series = calculateSMA(closes, 10);
  const sma20Series = calculateSMA(closes, 20);
  const rsiSeries = calculateRSI(closes, 14);
  const atrSeries = calculateATR(visibleCandles, 14);

  const sma10 = sma10Series[sma10Series.length - 1] ?? null;
  const sma10Prev = sma10Series.length >= 6 ? sma10Series[sma10Series.length - 6] : null;
  const sma10SlopePct =
    sma10 !== null && sma10Prev !== null && sma10Prev > 0
      ? ((sma10 - sma10Prev) / sma10Prev) * 100
      : null;

  const sma20 = sma20Series[sma20Series.length - 1] ?? null;
  const rsi14 = rsiSeries[rsiSeries.length - 1] ?? null;
  const atr14 = atrSeries[atrSeries.length - 1] ?? null;

  const volSlice = visibleCandles.slice(-20);
  const positiveVols = volSlice.map((c) => c.volume).filter((v) => Number.isFinite(v) && v > 0);
  const avgVisibleVolume =
    positiveVols.length > 0
      ? positiveVols.reduce((sum, v) => sum + v, 0) / positiveVols.length
      : 0;

  return {
    support,
    resistance,
    sma10,
    sma20,
    sma10SlopePct,
    rsi14,
    atr14,
    avgVisibleVolume,
  };
}

export function explainReplayMove(
  round: ReplayRound,
  guess?: ReplayDirection | null
): ReplayExplanation {
  const metrics = computeReplayAnchorMetrics(round.visibleCandles);
  const anchor = round.anchorClose;
  const finalClose = round.finalClose;
  const pctMove = round.pctMove;
  const movedUp = round.actualDirection === 'up';
  const hidden = round.hiddenCandles;

  // Path & candle balance inside hidden window
  let maxHigh = -Infinity;
  let minLow = Infinity;
  let upBars = 0;
  let downBars = 0;
  const hiddenPositiveVols: number[] = [];

  for (const c of hidden) {
    if (c.high > maxHigh) maxHigh = c.high;
    if (c.low < minLow) minLow = c.low;
    if (c.close >= c.open) upBars += 1;
    else downBars += 1;
    if (Number.isFinite(c.volume) && c.volume > 0) hiddenPositiveVols.push(c.volume);
  }

  const peakMovePct = anchor > 0 && Number.isFinite(maxHigh) ? ((maxHigh - anchor) / anchor) * 100 : 0;
  const troughMovePct = anchor > 0 && Number.isFinite(minLow) ? ((minLow - anchor) / anchor) * 100 : 0;

  const avgHiddenVol =
    hiddenPositiveVols.length > 0
      ? hiddenPositiveVols.reduce((sum, v) => sum + v, 0) / hiddenPositiveVols.length
      : 0;
  const volumeRatio =
    metrics.avgVisibleVolume > 0 && avgHiddenVol > 0 ? avgHiddenVol / metrics.avgVisibleVolume : null;

  // Anchor regime vs SMAs
  const aboveSma10 = metrics.sma10 !== null ? anchor >= metrics.sma10 : null;
  const aboveSma20 = metrics.sma20 !== null ? anchor >= metrics.sma20 : null;
  const inUptrend = aboveSma10 === true && aboveSma20 === true;
  const inDowntrend = aboveSma10 === false && aboveSma20 === false;

  // Range position & level interaction
  const rangeSpan = Math.max(metrics.resistance - metrics.support, anchor * 0.002);
  const posInRange = (anchor - metrics.support) / rangeSpan; // 0 = at support, 1 = at resistance
  const brokeResistance = maxHigh > metrics.resistance * 1.001;
  const closedAboveResistance = finalClose > metrics.resistance * 1.001;
  const brokeSupport = minLow < metrics.support * 0.999;
  const closedBelowSupport = finalClose < metrics.support * 0.999;

  // ATR-normalized move size
  const moveAbs = Math.abs(finalClose - anchor);
  const atrMultiple =
    metrics.atr14 !== null && metrics.atr14 > 0 ? moveAbs / metrics.atr14 : null;
  const smallMove = Math.abs(pctMove) < (atrMultiple !== null ? 0 : 0.45) || (atrMultiple !== null && atrMultiple < 0.65);

  // Determine exact pattern tag, headline, and coaching takeaway
  let patternTag = 'Range Drift';
  let headline = '';
  let coachingTip = '';

  const rsi = metrics.rsi14;
  const isOversold = rsi !== null && rsi <= 34;
  const isOverbought = rsi !== null && rsi >= 66;
  const highVol = volumeRatio !== null && volumeRatio >= 1.2;

  if (brokeResistance && !closedAboveResistance && !movedUp) {
    patternTag = 'Failed Breakout';
    headline = `Breakout above ${formatReplayPrice(metrics.resistance)} failed and reversed lower.`;
    coachingTip =
      'Wait for a candle close to hold above resistance with rising volume before chasing a breakout.';
  } else if (brokeSupport && !closedBelowSupport && movedUp) {
    patternTag = 'Fakeout Bounce';
    headline = `Sellers swept below ${formatReplayPrice(metrics.support)}, then buyers reclaimed the range.`;
    coachingTip =
      'Sweeps below recent lows that snap back above support often fuel sharp short-covering bounces.';
  } else if (closedAboveResistance && movedUp) {
    patternTag = 'Breakout';
    headline = highVol
      ? `Clean breakout above ${formatReplayPrice(metrics.resistance)} backed by heavier volume.`
      : `Price broke and held above ${formatReplayPrice(metrics.resistance)} into the close.`;
    coachingTip =
      'Strong closes above the 20-bar high tend to follow through best when price already sits above the 10/20 SMAs.';
  } else if (closedBelowSupport && !movedUp) {
    patternTag = 'Breakdown';
    headline = highVol
      ? `Breakdown below ${formatReplayPrice(metrics.support)} accelerated on heavier volume.`
      : `Sellers pushed price cleanly below ${formatReplayPrice(metrics.support)}.`;
    coachingTip =
      'When key swing support breaks and closes underneath, avoid catching the falling knife until a base forms.';
  } else if (isOversold && movedUp) {
    patternTag = 'Oversold Bounce';
    headline = `Stretched RSI (${rsi!.toFixed(1)}) sparked a mean-reversion bounce higher.`;
    coachingTip =
      'Deeply oversold readings near range lows often snap back — pair them with a bullish reversal bar for confirmation.';
  } else if (isOverbought && !movedUp) {
    patternTag = 'Overbought Pullback';
    headline = `Overheated RSI (${rsi!.toFixed(1)}) cooled off with a pullback lower.`;
    coachingTip =
      'When RSI pushes above 66 right near resistance, partial profit-taking or waiting for a pullback beats chasing highs.';
  } else if (inUptrend && movedUp && !smallMove) {
    patternTag = 'Trend Continuation';
    headline = 'Uptrend stayed intact — buyers defended above the 10/20 SMAs.';
    coachingTip =
      'In steady uptrends above both short-term averages, higher probability stays with the trend until structure breaks.';
  } else if (inDowntrend && !movedUp && !smallMove) {
    patternTag = 'Trend Continuation';
    headline = 'Downtrend persisted — price stayed capped beneath the 10/20 SMAs.';
    coachingTip =
      'Beneath falling 10/20 SMAs, rallies often fade into resistance until price reclaims and holds the moving average.';
  } else if (inUptrend && !movedUp) {
    patternTag = 'Pullback';
    headline = 'Momentum cooled and pulled back into the short-term moving averages.';
    coachingTip =
      'Even strong trends pull back; watch whether prior swing lows and the 20-SMA hold before calling a full top.';
  } else if (inDowntrend && movedUp) {
    patternTag = 'Relief Rally';
    headline = 'Buyers staged a counter-trend bounce back toward overhead averages.';
    coachingTip =
      'Counter-trend bounces can move fast, so confirm a break above recent swing highs before expecting a full reversal.';
  } else if (smallMove) {
    patternTag = 'Range Chop';
    headline = movedUp
      ? 'Tight sideways drift edged modestly higher with limited follow-through.'
      : 'Tight sideways drift slipped modestly lower inside the prior range.';
    coachingTip =
      'Inside flat ranges, directional guesses are closer to a coin flip — wait for price to test support or resistance.';
  } else {
    patternTag = movedUp ? 'Momentum Push' : 'Selling Pressure';
    headline = movedUp
      ? `Buyers took control across ${upBars} of ${hidden.length} ${round.timeframeLabel} bars.`
      : `Sellers controlled ${downBars} of ${hidden.length} ${round.timeframeLabel} bars.`;
    coachingTip =
      'Look at where price sits inside the 20-bar range and confirm with candle closes before committing to direction.';
  }

  // Tailor coaching prefix gently to hit vs miss if guess was provided
  if (guess !== undefined && guess !== null) {
    const won = guess === round.actualDirection;
    coachingTip = won ? `Good read. ${coachingTip}` : `Lesson: ${coachingTip}`;
  }

  // Build concise, data-backed driver cards
  const drivers: ReplayDriver[] = [];

  // 1. Trend & Moving Averages
  let trendVal = 'Mixed / Flat';
  let trendTone: ReplayDriver['tone'] = 'neutral';
  let trendDetail = 'Price sat between key moving averages with no strong alignment.';
  if (metrics.sma10 !== null && metrics.sma20 !== null) {
    const diff10Pct = ((anchor - metrics.sma10) / metrics.sma10) * 100;
    const slopeTxt =
      metrics.sma10SlopePct === null
        ? ''
        : metrics.sma10SlopePct > 0.15
        ? ' and 10-SMA rising'
        : metrics.sma10SlopePct < -0.15
        ? ' and 10-SMA falling'
        : ' with flat 10-SMA';
    if (inUptrend) {
      trendVal = 'Above 10/20 SMA';
      trendTone = 'bullish';
      trendDetail = `Anchored ${Math.abs(diff10Pct).toFixed(2)}% above SMA-10 (${formatReplayPrice(metrics.sma10)})${slopeTxt}.`;
    } else if (inDowntrend) {
      trendVal = 'Below 10/20 SMA';
      trendTone = 'bearish';
      trendDetail = `Anchored ${Math.abs(diff10Pct).toFixed(2)}% below SMA-10 (${formatReplayPrice(metrics.sma10)})${slopeTxt}.`;
    } else {
      trendVal = 'Between SMAs';
      trendTone = 'neutral';
      trendDetail = `SMA-10 at ${formatReplayPrice(metrics.sma10)}, SMA-20 at ${formatReplayPrice(metrics.sma20)}${slopeTxt}.`;
    }
  }
  drivers.push({ label: 'Trend & SMAs', value: trendVal, tone: trendTone, detail: trendDetail });

  // 2. Momentum (RSI-14)
  if (rsi !== null) {
    let rsiLabel = `${rsi.toFixed(1)} · Neutral`;
    let rsiTone: ReplayDriver['tone'] = 'neutral';
    let rsiDetail = 'Neither stretched up nor down — price had room to follow structure.';
    if (rsi >= 66) {
      rsiLabel = `${rsi.toFixed(1)} · Overbought`;
      rsiTone = movedUp ? 'bullish' : 'bearish';
      rsiDetail = movedUp
        ? 'Strong momentum kept pushing even from elevated RSI readings.'
        : 'Stretched upside momentum left buyers vulnerable to a pullback.';
    } else if (rsi <= 34) {
      rsiLabel = `${rsi.toFixed(1)} · Oversold`;
      rsiTone = movedUp ? 'bullish' : 'bearish';
      rsiDetail = movedUp
        ? 'Selling exhaustion created space for a mean-reversion snapback.'
        : 'Weak demand kept price pinned despite already-low RSI.';
    }
    drivers.push({ label: 'RSI-14 at Anchor', value: rsiLabel, tone: rsiTone, detail: rsiDetail });
  }

  // 3. Key Level Reaction (20-bar Support & Resistance)
  let levelVal = 'Held Inside Range';
  let levelTone: ReplayDriver['tone'] = 'neutral';
  let levelDetail = `Stayed between ${formatReplayPrice(metrics.support)} support and ${formatReplayPrice(metrics.resistance)} resistance.`;
  if (closedAboveResistance) {
    levelVal = 'Broke Resistance';
    levelTone = 'bullish';
    levelDetail = `Cleared prior 20-bar high (${formatReplayPrice(metrics.resistance)}) and closed above it.`;
  } else if (closedBelowSupport) {
    levelVal = 'Broke Support';
    levelTone = 'bearish';
    levelDetail = `Lost prior 20-bar low (${formatReplayPrice(metrics.support)}) and closed underneath.`;
  } else if (brokeResistance && !closedAboveResistance) {
    levelVal = 'Rejected High';
    levelTone = 'bearish';
    levelDetail = `Poked above ${formatReplayPrice(metrics.resistance)} (${formatReplayPrice(maxHigh)}) before sellers faded it.`;
  } else if (brokeSupport && !closedBelowSupport) {
    levelVal = 'Swept & Reclaimed Low';
    levelTone = 'bullish';
    levelDetail = `Dipped below ${formatReplayPrice(metrics.support)} (${formatReplayPrice(minLow)}) before buyers stepped back in.`;
  } else if (posInRange >= 0.72) {
    levelVal = 'Near Resistance';
    levelTone = movedUp ? 'bullish' : 'bearish';
    levelDetail = `Started in the top quarter of its range below ${formatReplayPrice(metrics.resistance)}.`;
  } else if (posInRange <= 0.28) {
    levelVal = 'Near Support';
    levelTone = movedUp ? 'bullish' : 'bearish';
    levelDetail = `Started in the bottom quarter of its range above ${formatReplayPrice(metrics.support)}.`;
  }
  drivers.push({ label: 'Level Reaction', value: levelVal, tone: levelTone, detail: levelDetail });

  // 4. Volume Conviction (only when live/feed reports positive volume)
  if (volumeRatio !== null) {
    const volTone: ReplayDriver['tone'] =
      volumeRatio >= 1.15 ? (movedUp ? 'bullish' : 'bearish') : 'neutral';
    const volVal =
      volumeRatio >= 1.25
        ? `${volumeRatio.toFixed(2)}x Avg (Heavy)`
        : volumeRatio <= 0.8
        ? `${volumeRatio.toFixed(2)}x Avg (Light)`
        : `${volumeRatio.toFixed(2)}x Avg (Normal)`;
    const volDetail =
      volumeRatio >= 1.25
        ? 'Above-average participation backed the move with stronger conviction.'
        : volumeRatio <= 0.8
        ? 'Lower volume signaled muted conviction behind the candle drift.'
        : 'Participation matched the prior 20-bar baseline.';
    drivers.push({ label: 'Volume', value: volVal, tone: volTone, detail: volDetail });
  }

  // 5. Path & Volatility Excursion
  const moveSign = pctMove >= 0 ? '+' : '';
  const peakSign = peakMovePct >= 0 ? '+' : '';
  const troughSign = troughMovePct >= 0 ? '+' : '';
  const pathDetail = `Swung between ${troughSign}${troughMovePct.toFixed(2)}% and ${peakSign}${peakMovePct.toFixed(2)}% across ${hidden.length} bars (${upBars} green / ${downBars} red)${
    atrMultiple !== null ? ` — ${atrMultiple.toFixed(1)}× ATR move.` : '.'
  }`;
  drivers.push({
    label: 'Path & Swing Range',
    value: `${moveSign}${pctMove.toFixed(2)}% Net`,
    tone: movedUp ? 'bullish' : 'bearish',
    detail: pathDetail,
  });

  const summary = `${round.symbol} moved from ${formatReplayPrice(anchor)} to ${formatReplayPrice(finalClose)} (${moveSign}${pctMove.toFixed(2)}%) over the next ${hidden.length} ${round.timeframeLabel} candles, printing ${upBars} bullish and ${downBars} bearish bars.`;

  return {
    patternTag,
    headline,
    summary,
    coachingTip,
    drivers,
    metrics,
    peakMovePct,
    troughMovePct,
    upBars,
    downBars,
    volumeRatio,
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
