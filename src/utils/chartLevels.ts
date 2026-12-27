import type { MarketCandle } from './tradingEngine';

export interface PreviousDayLevels {
  pdh: number;
  pdl: number;
  pdc: number;
  dateLabel: string;
}

/**
 * Automatically computes Previous Day High (PDH), Previous Day Low (PDL),
 * and Previous Day Close (PDC) from either daily or intraday candle arrays.
 */
export function computePreviousDayLevels(candles: MarketCandle[]): PreviousDayLevels | null {
  if (!Array.isArray(candles) || candles.length < 2) return null;

  // Group bars by calendar date prefix (YYYY-MM-DD) when timestamps exist
  const dayBuckets = new Map<string, MarketCandle[]>();
  for (const bar of candles) {
    const dayKey = (bar.date || '').slice(0, 10);
    if (!dayKey) continue;
    const list = dayBuckets.get(dayKey) ?? [];
    list.push(bar);
    dayBuckets.set(dayKey, list);
  }

  const orderedDays = Array.from(dayBuckets.keys()).sort();
  if (orderedDays.length >= 2) {
    const prevDayKey = orderedDays[orderedDays.length - 2];
    const bars = dayBuckets.get(prevDayKey)!;
    let pdh = -Infinity;
    let pdl = Infinity;
    for (const b of bars) {
      if (b.high > pdh) pdh = b.high;
      if (b.low < pdl) pdl = b.low;
    }
    const pdc = bars[bars.length - 1].close;
    if (Number.isFinite(pdh) && Number.isFinite(pdl) && Number.isFinite(pdc)) {
      return { pdh, pdl, pdc, dateLabel: prevDayKey };
    }
  }

  // Fallback: prior candle
  const prevBar = candles[candles.length - 2];
  return {
    pdh: prevBar.high,
    pdl: prevBar.low,
    pdc: prevBar.close,
    dateLabel: (prevBar.date || 'Prior bar').slice(0, 10),
  };
}

export interface ChallengeIdeaResult {
  opposingSide: 'bearish' | 'bullish';
  headline: string;
  counterPoints: string[];
  trapScenario: string;
  riskCheck: string;
}

/**
 * Generates a grounded devil's-advocate counter-argument against a trade idea or bias.
 */
export function buildChallengeCounterArgument(input: {
  symbol: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  price: number;
  rsi14?: number | null;
  pdh?: number | null;
  pdl?: number | null;
  ideaText?: string;
}): ChallengeIdeaResult {
  const sym = (input.symbol || 'MARKET').toUpperCase();
  const isArguingBear = input.bias === 'bullish' || input.bias === 'neutral';
  const opposingSide: 'bearish' | 'bullish' = isArguingBear ? 'bearish' : 'bullish';

  const priceStr = input.price > 0 ? `$${input.price.toFixed(2)}` : 'current price';
  const counterPoints: string[] = [];

  if (isArguingBear) {
    counterPoints.push(
      `If buyers fail to hold ${priceStr}, trapped breakout longs can fuel a fast flush toward recent lows.`
    );
    if (input.pdh && input.price > 0 && Math.abs(input.pdh - input.price) / input.price < 0.025) {
      counterPoints.push(
        `Price is pressing right against previous day high ($${input.pdh.toFixed(2)}) — a common liquidity sweep zone where rallies stall.`
      );
    } else if (input.pdl) {
      counterPoints.push(
        `A break below previous day low ($${input.pdl.toFixed(2)}) flips intraday structure firmly bearish.`
      );
    }
    if (typeof input.rsi14 === 'number') {
      if (input.rsi14 >= 62) {
        counterPoints.push(
          `RSI(14) at ${input.rsi14.toFixed(1)} shows stretched upside momentum with elevated mean-reversion risk.`
        );
      } else {
        counterPoints.push(
          `RSI(14) at ${input.rsi14.toFixed(1)} lacks runaway conviction — sellers can still re-assert control on weak volume.`
        );
      }
    }
    return {
      opposingSide,
      headline: `The bear case against ${input.ideaText ? 'your idea' : `${sym} longs`}`,
      counterPoints,
      trapScenario: `Watch for a quick push above resistance that reverses sharply back into the prior day's range on declining follow-through.`,
      riskCheck: `Before entering, define the exact invalidation close and cap risk at 0.5%–1.5% of account equity.`,
    };
  }

  // Arguing the Bull case against a Bearish idea
  counterPoints.push(
    `Shorting near ${priceStr} risks getting squeezed if dips continue getting bought quickly.`
  );
  if (input.pdl && input.price > 0 && Math.abs(input.price - input.pdl) / input.price < 0.025) {
    counterPoints.push(
      `Price sits right near previous day low ($${input.pdl.toFixed(2)}) — a frequent spot for bear traps and sharp rebounds.`
    );
  } else if (input.pdh) {
    counterPoints.push(
      `A reclaim above previous day high ($${input.pdh.toFixed(2)}) invalidates near-term downside structure.`
    );
  }
  if (typeof input.rsi14 === 'number') {
    if (input.rsi14 <= 38) {
      counterPoints.push(
        `RSI(14) at ${input.rsi14.toFixed(1)} is washed out enough to spark a violent relief bounce.`
      );
    } else {
      counterPoints.push(
        `RSI(14) at ${input.rsi14.toFixed(1)} still shows buyers defending mid-range structure.`
      );
    }
  }
  return {
    opposingSide,
    headline: `The bull case against ${input.ideaText ? 'your idea' : `${sym} shorts`}`,
    counterPoints,
    trapScenario: `Watch for a breakdown wick under support that immediately reclaims prior lows and squeezes late shorts.`,
    riskCheck: `Size defensively — short squeezes move faster than steady selloffs and punish wide stops.`,
  };
}
