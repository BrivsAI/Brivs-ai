import { BANNED_AI_PHRASES } from '../shared/plans.ts';
import {
  calculateATR,
  calculateEMA,
  calculateRSI,
  calculateSMA,
  type MarketCandle,
} from '../src/utils/tradingEngine.ts';

export type ChartBias = 'bullish' | 'bearish' | 'neutral';

export interface StructuredChartKeyLevel {
  type: 'support' | 'resistance';
  price: number;
  basis: string;
}

export interface StructuredChartAnalysis {
  symbol: string;
  timeframe: string;
  bias: ChartBias;
  summary: string;
  keyLevels: StructuredChartKeyLevel[];
  evidence: string[];
  invalidation: string;
  risks: string[];
  confidence: {
    level: 'low' | 'medium' | 'high';
    reason: string;
  };
  source: 'ai' | 'quant_fallback';
  generatedAt: string;
}

export interface ComputedServerSummary {
  symbol: string;
  timeframe: string;
  barCount: number;
  startDate: string;
  endDate: string;
  latestClose: number;
  prevClose: number;
  barChangePct: number;
  periodChangePct: number;
  latestVolume: number;
  avgVolume20: number | null;
  volumeTrend: 'expanding' | 'contracting' | 'flat' | 'unknown';
  volumeRatio: number | null;
  ema9: number | null;
  ema21: number | null;
  sma20: number | null;
  sma50: number | null;
  rsi14: number | null;
  atr14: number | null;
  recentHigh: { price: number; date: string };
  recentLow: { price: number; date: string };
  supportLevels: StructuredChartKeyLevel[];
  resistanceLevels: StructuredChartKeyLevel[];
  recentCandles: Array<{
    date: string;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  thinData: boolean;
}

function round(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function roundPrice(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const abs = Math.abs(n);
  if (abs >= 1) return round(n, 2);
  if (abs >= 0.01) return round(n, 4);
  return round(n, 6);
}

function detectSwings(
  candles: MarketCandle[],
  latestClose: number
): { support: StructuredChartKeyLevel[]; resistance: StructuredChartKeyLevel[] } {
  const pivotsHigh: Array<{ price: number; date: string }> = [];
  const pivotsLow: Array<{ price: number; date: string }> = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    const isHigh =
      c.high >= candles[i - 1].high &&
      c.high >= candles[i - 2].high &&
      c.high >= candles[i + 1].high &&
      c.high >= candles[i + 2].high;
    const isLow =
      c.low <= candles[i - 1].low &&
      c.low <= candles[i - 2].low &&
      c.low <= candles[i + 1].low &&
      c.low <= candles[i + 2].low;
    if (isHigh) pivotsHigh.push({ price: roundPrice(c.high), date: c.date });
    if (isLow) pivotsLow.push({ price: roundPrice(c.low), date: c.date });
  }

  const dedupe = (list: Array<{ price: number; date: string; basisPrefix: string }>) => {
    const out: Array<{ price: number; date: string; basisPrefix: string }> = [];
    for (const item of list) {
      if (!Number.isFinite(item.price) || item.price <= 0) continue;
      if (out.some((o) => Math.abs(o.price - item.price) / Math.max(0.01, latestClose) < 0.005)) {
        continue;
      }
      out.push(item);
    }
    return out;
  };

  const candidates = dedupe([
    ...pivotsLow.map((p) => ({ ...p, basisPrefix: `swing low ${p.date}` })),
    ...pivotsHigh.map((p) => ({ ...p, basisPrefix: `swing high ${p.date}` })),
  ]);

  const support = candidates
    .filter((c) => c.price < latestClose)
    .sort((a, b) => b.price - a.price)
    .slice(0, 3)
    .map((c) => ({ type: 'support' as const, price: c.price, basis: c.basisPrefix }));

  const resistance = candidates
    .filter((c) => c.price > latestClose)
    .sort((a, b) => a.price - b.price)
    .slice(0, 3)
    .map((c) => ({ type: 'resistance' as const, price: c.price, basis: c.basisPrefix }));

  if (support.length === 0) {
    const lowBar = candles.reduce((best, c) => (c.low < best.low ? c : best), candles[0]);
    support.push({
      type: 'support',
      price: roundPrice(lowBar.low),
      basis: `period low ${lowBar.date}`,
    });
  }
  if (resistance.length === 0) {
    const highBar = candles.reduce((best, c) => (c.high > best.high ? c : best), candles[0]);
    resistance.push({
      type: 'resistance',
      price: roundPrice(highBar.high),
      basis: `period high ${highBar.date}`,
    });
  }

  return { support, resistance };
}

export function sanitizeCandlesInput(raw: unknown): MarketCandle[] {
  if (!Array.isArray(raw)) return [];
  const out: MarketCandle[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const date = typeof rec.date === 'string' ? rec.date.trim().slice(0, 40) : '';
    const open = Number(rec.open);
    const high = Number(rec.high);
    const low = Number(rec.low);
    const close = Number(rec.close);
    const volume = Number(rec.volume ?? 0);
    if (
      !date ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close) ||
      close <= 0
    ) {
      continue;
    }
    out.push({
      date,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) && volume >= 0 ? Math.round(volume) : 0,
    });
  }
  return out;
}

export function computeServerChartSummary(
  candlesRaw: MarketCandle[],
  symbol: string,
  timeframe: string
): ComputedServerSummary {
  const candles = candlesRaw.slice(-160);
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx];
  const prev = candles[Math.max(0, lastIdx - 1)];
  const first = candles[0];

  const closes = candles.map((c) => c.close);
  const ema9Series = calculateEMA(closes, 9);
  const ema21Series = calculateEMA(closes, 21);
  const sma20Series = calculateSMA(closes, 20);
  const sma50Series = calculateSMA(closes, 50);
  const rsiSeries = calculateRSI(closes, 14);
  const atrSeries = calculateATR(candles, 14);

  const recentHighBar = candles.reduce((best, c) => (c.high > best.high ? c : best), candles[0]);
  const recentLowBar = candles.reduce((best, c) => (c.low < best.low ? c : best), candles[0]);

  const volSlice = candles.slice(-20).map((c) => c.volume);
  const nonZeroVol = volSlice.some((v) => v > 0);
  const avgVol20 = nonZeroVol
    ? Math.round(volSlice.reduce((sum, v) => sum + v, 0) / volSlice.length)
    : null;
  const volRatio = avgVol20 && avgVol20 > 0 ? round(last.volume / avgVol20, 2) : null;

  let volumeTrend: ComputedServerSummary['volumeTrend'] = 'unknown';
  if (nonZeroVol && candles.length >= 10) {
    const recent5 = candles.slice(-5).reduce((s, c) => s + c.volume, 0) / 5;
    const prev5 = candles.slice(-10, -5).reduce((s, c) => s + c.volume, 0) / 5;
    if (prev5 > 0) {
      const ratio = recent5 / prev5;
      volumeTrend = ratio >= 1.15 ? 'expanding' : ratio <= 0.85 ? 'contracting' : 'flat';
    }
  }

  const { support, resistance } = detectSwings(candles, last.close);

  const ema9 = ema9Series[lastIdx];
  const ema21 = ema21Series[lastIdx];
  const sma20 = sma20Series[lastIdx];
  const sma50 = sma50Series[lastIdx];
  const rsi14 = rsiSeries[lastIdx];
  const atr14 = atrSeries[lastIdx];

  return {
    symbol: symbol.trim().toUpperCase().slice(0, 18),
    timeframe: timeframe.trim().slice(0, 24),
    barCount: candles.length,
    startDate: first.date,
    endDate: last.date,
    latestClose: roundPrice(last.close),
    prevClose: roundPrice(prev.close),
    barChangePct: prev.close > 0 ? round(((last.close - prev.close) / prev.close) * 100, 2) : 0,
    periodChangePct: first.close > 0 ? round(((last.close - first.close) / first.close) * 100, 2) : 0,
    latestVolume: last.volume,
    avgVolume20: avgVol20,
    volumeTrend,
    volumeRatio: volRatio,
    ema9: ema9 !== null ? roundPrice(ema9) : null,
    ema21: ema21 !== null ? roundPrice(ema21) : null,
    sma20: sma20 !== null ? roundPrice(sma20) : null,
    sma50: sma50 !== null ? roundPrice(sma50) : null,
    rsi14: rsi14 !== null ? round(rsi14, 1) : null,
    atr14: atr14 !== null ? roundPrice(atr14) : null,
    recentHigh: { price: roundPrice(recentHighBar.high), date: recentHighBar.date },
    recentLow: { price: roundPrice(recentLowBar.low), date: recentLowBar.date },
    supportLevels: support,
    resistanceLevels: resistance,
    recentCandles: candles.slice(-15).map((c) => ({
      date: c.date,
      open: roundPrice(c.open),
      high: roundPrice(c.high),
      low: roundPrice(c.low),
      close: roundPrice(c.close),
      volume: Math.round(c.volume),
    })),
    thinData: candles.length < 20,
  };
}

export const CHART_ANALYSIS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    bias: { type: 'string', enum: ['bullish', 'bearish', 'neutral'] },
    summary: { type: 'string' },
    keyLevels: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['support', 'resistance'] },
          price: { type: 'number' },
          basis: { type: 'string' },
        },
        required: ['type', 'price', 'basis'],
      },
    },
    evidence: {
      type: 'array',
      items: { type: 'string' },
    },
    invalidation: { type: 'string' },
    risks: {
      type: 'array',
      items: { type: 'string' },
    },
    confidence: {
      type: 'object',
      properties: {
        level: { type: 'string', enum: ['low', 'medium', 'high'] },
        reason: { type: 'string' },
      },
      required: ['level', 'reason'],
    },
  },
  required: ['bias', 'summary', 'keyLevels', 'evidence', 'invalidation', 'risks', 'confidence'],
};

export function buildCompactAnalystPrompt(params: {
  summary: ComputedServerSummary;
  preset: string;
  question?: string;
  compareTimeframes?: Array<{
    label: string;
    latestClose: number;
    periodChangePct: number;
    rsi14: number | null;
    sma20: number | null;
    sma50: number | null;
    volumeRatio: number;
    trendContext: string;
  }>;
  drawings?: Array<{ type: string; price?: number; label?: string }>;
}): string {
  const { summary, preset, question, compareTimeframes, drawings } = params;
  const presetTasks: Record<string, string> = {
    explain_move: 'Explain the latest notable price move using the candle dates, prices, volume, and indicator readings below.',
    compare_timeframes: 'Compare the active timeframe against the additional timeframe summaries provided. State where momentum agrees or conflicts.',
    summarize_trend: 'Summarize trend structure, moving average alignment, RSI/ATR state, and volume trend.',
    key_levels: 'Identify the highest-signal support and resistance levels directly from the swing levels, moving averages, and drawings below.',
    custom: (question || 'Analyze this chart concisely.').trim().slice(0, 600),
  };

  const compactSummary = {
    symbol: summary.symbol,
    timeframe: summary.timeframe,
    range: `${summary.startDate} to ${summary.endDate} (${summary.barCount} bars)`,
    latestClose: summary.latestClose,
    prevClose: summary.prevClose,
    barChangePct: summary.barChangePct,
    periodChangePct: summary.periodChangePct,
    ema9: summary.ema9,
    ema21: summary.ema21,
    sma20: summary.sma20,
    sma50: summary.sma50,
    rsi14: summary.rsi14,
    atr14: summary.atr14,
    volumeTrend: summary.volumeTrend,
    volumeRatio: summary.volumeRatio,
    recentHigh: summary.recentHigh,
    recentLow: summary.recentLow,
    supportLevels: summary.supportLevels,
    resistanceLevels: summary.resistanceLevels,
    thinData: summary.thinData,
  };

  return [
    'Return ONLY valid JSON matching the required schema.',
    'Rules:',
    '- Every number, price, percentage, and date MUST match the supplied data exactly. Do not invent prices or state targets as certainty.',
    '- Cite candle dates or indicator values in evidence.',
    '- If thinData is true or a metric is null, say so plainly and keep confidence low.',
    '- Be concise and specific to this symbol and timeframe. Zero filler, zero hype, zero disclaimers.',
    `Task: ${presetTasks[preset] || presetTasks.custom}`,
    question && preset !== 'custom' ? `Extra focus: ${question.trim().slice(0, 400)}` : '',
    `Computed Summary: ${JSON.stringify(compactSummary)}`,
    Array.isArray(drawings) && drawings.length > 0
      ? `User Drawings: ${JSON.stringify(drawings.slice(0, 10))}`
      : '',
    Array.isArray(compareTimeframes) && compareTimeframes.length > 0
      ? `Other Timeframes: ${JSON.stringify(compareTimeframes)}`
      : '',
    `Most Recent 15 Candles: ${JSON.stringify(summary.recentCandles)}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function buildQuantFallbackAnalysis(
  summary: ComputedServerSummary,
  reasonNote?: string
): StructuredChartAnalysis {
  let bias: ChartBias = 'neutral';
  if (summary.ema9 !== null && summary.ema21 !== null) {
    if (summary.latestClose > summary.ema9 && summary.ema9 > summary.ema21) bias = 'bullish';
    else if (summary.latestClose < summary.ema9 && summary.ema9 < summary.ema21) bias = 'bearish';
  } else if (summary.sma20 !== null) {
    if (summary.latestClose > summary.sma20) bias = 'bullish';
    else if (summary.latestClose < summary.sma20) bias = 'bearish';
  }

  const evidence: string[] = [
    `${summary.endDate} closed at ${summary.latestClose} (${summary.barChangePct >= 0 ? '+' : ''}${summary.barChangePct}% vs prior bar ${summary.prevClose}).`,
    `Range ${summary.startDate} to ${summary.endDate}: ${summary.periodChangePct >= 0 ? '+' : ''}${summary.periodChangePct}%, low ${summary.recentLow.price} (${summary.recentLow.date}), high ${summary.recentHigh.price} (${summary.recentHigh.date}).`,
  ];
  if (summary.ema9 !== null && summary.ema21 !== null) {
    evidence.push(`EMA 9 (${summary.ema9}) vs EMA 21 (${summary.ema21}).`);
  }
  if (summary.rsi14 !== null) {
    evidence.push(`RSI(14) at ${summary.rsi14}.`);
  }
  if (summary.atr14 !== null) {
    evidence.push(`ATR(14) at ${summary.atr14}.`);
  }
  if (summary.volumeTrend !== 'unknown' && summary.volumeRatio !== null) {
    evidence.push(`Volume trend is ${summary.volumeTrend} (${summary.volumeRatio}x 20-bar avg).`);
  }

  const nearestSupport = summary.supportLevels[0];
  const nearestResistance = summary.resistanceLevels[0];

  const invalidation =
    bias === 'bullish'
      ? `A close below ${nearestSupport.price} (${nearestSupport.basis}) invalidates the bullish structure.`
      : bias === 'bearish'
      ? `A close above ${nearestResistance.price} (${nearestResistance.basis}) invalidates the bearish structure.`
      : `A close outside ${nearestSupport.price}–${nearestResistance.price} resolves the neutral range.`;

  const risks: string[] = [];
  if (summary.thinData) {
    risks.push(`Thin sample (${summary.barCount} bars) limits moving-average and pivot reliability.`);
  }
  if (summary.rsi14 !== null && summary.rsi14 >= 70) {
    risks.push(`RSI(14) at ${summary.rsi14} indicates stretched upside momentum.`);
  } else if (summary.rsi14 !== null && summary.rsi14 <= 30) {
    risks.push(`RSI(14) at ${summary.rsi14} indicates stretched downside momentum.`);
  }
  if (summary.volumeRatio !== null && summary.volumeRatio < 0.8) {
    risks.push(`Latest bar volume is light (${summary.volumeRatio}x average).`);
  }
  if (risks.length === 0) {
    risks.push(`Price reacting around ${nearestSupport.price} support or ${nearestResistance.price} resistance can shift momentum quickly.`);
  }

  const confidenceLevel: 'low' | 'medium' | 'high' = summary.thinData
    ? 'low'
    : summary.ema9 !== null && summary.ema21 !== null && summary.rsi14 !== null
    ? 'medium'
    : 'low';

  return {
    symbol: summary.symbol,
    timeframe: summary.timeframe,
    bias,
    summary:
      reasonNote ||
      `${summary.symbol} (${summary.timeframe}) closed at ${summary.latestClose} (${summary.barChangePct >= 0 ? '+' : ''}${summary.barChangePct}%) with ${bias} moving-average posture.`,
    keyLevels: [...summary.supportLevels.slice(0, 2), ...summary.resistanceLevels.slice(0, 2)],
    evidence: evidence.slice(0, 5),
    invalidation,
    risks: risks.slice(0, 3),
    confidence: {
      level: confidenceLevel,
      reason: summary.thinData
        ? `Only ${summary.barCount} bars provided; load more history for firmer context.`
        : `Derived directly from ${summary.barCount} bars of OHLCV, EMA, RSI, ATR, and swing pivots.`,
    },
    source: 'quant_fallback',
    generatedAt: new Date().toISOString(),
  };
}

export function findBannedPhrases(text: string): string[] {
  const lower = text.toLowerCase();
  return BANNED_AI_PHRASES.filter((phrase) => lower.includes(phrase));
}

export function collectAllowedNumbers(summary: ComputedServerSummary): number[] {
  const nums: Array<number | null | undefined> = [
    summary.barCount,
    summary.latestClose,
    summary.prevClose,
    summary.barChangePct,
    summary.periodChangePct,
    summary.latestVolume,
    summary.avgVolume20,
    summary.volumeRatio,
    summary.ema9,
    summary.ema21,
    summary.sma20,
    summary.sma50,
    summary.rsi14,
    summary.atr14,
    summary.recentHigh.price,
    summary.recentLow.price,
    // Standard indicator period integers referenced by name (e.g. EMA 9, RSI 14, 20-bar)
    9, 14, 20, 21, 50, 30, 70, 0, 1, 2, 3, 4, 5, 10, 15,
  ];
  for (const lvl of [...summary.supportLevels, ...summary.resistanceLevels]) {
    nums.push(lvl.price);
  }
  for (const c of summary.recentCandles) {
    nums.push(c.open, c.high, c.low, c.close, c.volume);
  }
  return nums.filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
}

export function extractNumbersFromText(text: string): number[] {
  // Ignore ISO date segments like 2026-12-18 or timestamps like 14:30
  const stripped = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{2}-\d{2}\b/g, ' ')
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ');
  const matches = stripped.match(/-?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return matches
    .map((m) => Number(m.replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
}

export function findUngroundedNumbers(
  analysis: Pick<StructuredChartAnalysis, 'summary' | 'keyLevels' | 'evidence' | 'invalidation' | 'risks'>,
  summary: ComputedServerSummary,
  tolerancePct = 0.015
): number[] {
  const allowed = collectAllowedNumbers(summary);
  const text = [
    analysis.summary,
    ...analysis.evidence,
    analysis.invalidation,
    ...analysis.risks,
  ].join(' ');
  const claimed = [
    ...analysis.keyLevels.map((l) => l.price),
    ...extractNumbersFromText(text),
  ];

  const bad: number[] = [];
  for (const val of claimed) {
    const abs = Math.abs(val);
    if (abs < 1) {
      // Allow tiny ratios/percentages matching within 0.06 absolute or percentage tolerance
      const ok = allowed.some((a) => Math.abs(Math.abs(a) - abs) <= 0.06);
      if (!ok) bad.push(val);
      continue;
    }
    const ok = allowed.some((a) => {
      const ref = Math.abs(a);
      if (ref === 0) return abs <= 0.05;
      return Math.abs(ref - abs) <= Math.max(0.15, ref * tolerancePct);
    });
    if (!ok) bad.push(val);
  }
  return Array.from(new Set(bad));
}

export function validateStructuredChartAnalysis(
  raw: unknown,
  summary: ComputedServerSummary
): { valid: true; data: StructuredChartAnalysis } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, errors: ['Output is not a JSON object.'] };
  }
  const obj = raw as Record<string, unknown>;
  const bias = typeof obj.bias === 'string' ? obj.bias.trim().toLowerCase() : '';
  if (bias !== 'bullish' && bias !== 'bearish' && bias !== 'neutral') {
    errors.push('bias must be bullish, bearish, or neutral.');
  }
  const summaryText = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (summaryText.length < 10) {
    errors.push('summary is missing or too short.');
  }
  const invalidation = typeof obj.invalidation === 'string' ? obj.invalidation.trim() : '';
  if (invalidation.length < 8) {
    errors.push('invalidation is missing or too short.');
  }

  const keyLevelsRaw = Array.isArray(obj.keyLevels) ? obj.keyLevels : [];
  const keyLevels: StructuredChartKeyLevel[] = [];
  for (const item of keyLevelsRaw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = rec.type === 'support' || rec.type === 'resistance' ? rec.type : null;
    const price = Number(rec.price);
    const basis = typeof rec.basis === 'string' ? rec.basis.trim().slice(0, 120) : '';
    if (!type || !Number.isFinite(price) || price <= 0 || !basis) continue;
    keyLevels.push({ type, price: roundPrice(price), basis });
  }
  if (keyLevels.length === 0) {
    errors.push('keyLevels must contain at least one valid level.');
  }

  const evidence = Array.isArray(obj.evidence)
    ? obj.evidence.map((e) => String(e || '').trim()).filter((e) => e.length >= 6).slice(0, 6)
    : [];
  if (evidence.length === 0) {
    errors.push('evidence must contain at least one item.');
  }

  const risks = Array.isArray(obj.risks)
    ? obj.risks.map((r) => String(r || '').trim()).filter((r) => r.length >= 6).slice(0, 4)
    : [];
  if (risks.length === 0) {
    errors.push('risks must contain at least one item.');
  }

  const confRaw = obj.confidence && typeof obj.confidence === 'object'
    ? (obj.confidence as Record<string, unknown>)
    : null;
  const confLevel =
    confRaw && (confRaw.level === 'low' || confRaw.level === 'medium' || confRaw.level === 'high')
      ? confRaw.level
      : null;
  const confReason = confRaw && typeof confRaw.reason === 'string' ? confRaw.reason.trim() : '';
  if (!confLevel || confReason.length < 5) {
    errors.push('confidence must have level (low|medium|high) and reason.');
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const joined = [
    summaryText,
    invalidation,
    confReason,
    ...evidence,
    ...risks,
    ...keyLevels.map((l) => l.basis),
  ].join(' ');
  const banned = findBannedPhrases(joined);
  if (banned.length > 0) {
    return { valid: false, errors: [`Banned filler phrase(s): ${banned.join(', ')}`] };
  }

  return {
    valid: true,
    data: {
      symbol: summary.symbol,
      timeframe: summary.timeframe,
      bias: bias as ChartBias,
      summary: summaryText.slice(0, 400),
      keyLevels: keyLevels.slice(0, 6),
      evidence,
      invalidation: invalidation.slice(0, 260),
      risks,
      confidence: {
        level: confLevel!,
        reason: confReason.slice(0, 220),
      },
      source: 'ai',
      generatedAt: new Date().toISOString(),
    },
  };
}

export function formatStructuredAnalysisMarkdown(a: StructuredChartAnalysis): string {
  const levelLines = a.keyLevels.map(
    (l) => `- **${l.type === 'support' ? 'Support' : 'Resistance'} $${l.price}:** ${l.basis}`
  );
  return [
    `**Bias: ${a.bias.toUpperCase()}** · Confidence: ${a.confidence.level} (${a.confidence.reason})`,
    '',
    a.summary,
    '',
    '**Key Levels**',
    ...levelLines,
    '',
    '**Evidence**',
    ...a.evidence.map((e) => `- ${e}`),
    '',
    `**Invalidation:** ${a.invalidation}`,
    '',
    '**Risks**',
    ...a.risks.map((r) => `- ${r}`),
  ].join('\n');
}
