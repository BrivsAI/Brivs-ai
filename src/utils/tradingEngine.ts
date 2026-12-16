export interface MarketCandle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketSeriesPoint extends MarketCandle {
  sma20: number | null;
  sma50: number | null;
  ema9: number | null;
  ema21: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  rsi14: number | null;
  atr14: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHist: number | null;
}

export interface MarketAnalysisSummary {
  symbolLabel: string;
  barCount: number;
  startDate: string;
  endDate: string;
  latestClose: number;
  previousClose: number;
  periodChangePct: number;
  recentChangePct: number;
  highRange: number;
  lowRange: number;
  sma20: number | null;
  sma50: number | null;
  ema9: number | null;
  ema21: number | null;
  rsi14: number | null;
  atr14: number | null;
  macd: number | null;
  macdSignal: number | null;
  latestVolume: number;
  avgVolume: number;
  volumeRatio: number;
  trendContext: string;
  supportLevels: number[];
  resistanceLevels: number[];
  series: MarketSeriesPoint[];
}

export interface PaperTradeRecord {
  id: string;
  symbol: string;
  direction: 'Long' | 'Short';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  pnl: number;
  setup: string;
  notes: string;
  tradeDate: string;
}

export interface JournalSetupMetric {
  setup: string;
  count: number;
  winRatePct: number;
  totalPnl: number;
}

export interface JournalStats {
  totalTrades: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
  totalPnl: number;
  avgPnl: number;
  bestTrade: number;
  worstTrade: number;
  profitFactor: number | null;
  maxDrawdown: number;
  expectancy: number;
  equityCurve: Array<{ label: string; equity: number }>;
  bySetup: JournalSetupMetric[];
}

export interface PositionSizeInput {
  accountSize: number;
  riskPct: number;
  entryPrice: number;
  stopLoss: number;
  targetPrice: number;
  direction: 'Long' | 'Short';
}

export interface PositionSizeResult {
  valid: boolean;
  error?: string;
  riskDollars: number;
  riskPerShare: number;
  shares: number;
  positionValue: number;
  positionPctOfAccount: number;
  rewardDollars: number;
  riskRewardRatio: number;
  breakevenWinRatePct: number;
  warnings: string[];
}

export type BacktestStrategyId = 'sma-cross' | 'ema-pullback' | 'rsi-reversion' | 'bb-breakout';

export interface BacktestConfig {
  strategy: BacktestStrategyId;
  initialCapital: number;
  stopAtrMult: number;
  takeProfitR: number;
}

export interface BacktestTrade {
  entryDate: string;
  exitDate: string;
  direction: 'Long';
  entryPrice: number;
  exitPrice: number;
  returnPct: number;
  pnl: number;
  exitReason: 'Signal' | 'Stop' | 'Target' | 'End';
}

export interface BacktestResult {
  strategyName: string;
  totalReturnPct: number;
  endingEquity: number;
  maxDrawdownPct: number;
  winRatePct: number;
  profitFactor: number | null;
  tradeCount: number;
  equityCurve: Array<{ date: string; equity: number }>;
  trades: BacktestTrade[];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseMarketCsv(csvText: string): MarketCandle[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const dateIdx = headers.findIndex((h) => h === 'date' || h === 'time' || h === 'timestamp');
  const openIdx = headers.findIndex((h) => h === 'open');
  const highIdx = headers.findIndex((h) => h === 'high');
  const lowIdx = headers.findIndex((h) => h === 'low');
  const closeIdx = headers.findIndex((h) => h === 'close' || h === 'adjclose' || h === 'price');
  const volIdx = headers.findIndex((h) => h === 'volume' || h === 'vol');

  if (dateIdx === -1 || closeIdx === -1) {
    throw new Error('CSV header must include at least Date/Time and Close columns.');
  }

  const candles: MarketCandle[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length <= Math.max(dateIdx, closeIdx)) continue;

    const date = cols[dateIdx];
    const close = Number.parseFloat(cols[closeIdx]);
    if (!date || !Number.isFinite(close) || close <= 0) continue;

    const open = openIdx >= 0 && Number.isFinite(Number.parseFloat(cols[openIdx]))
      ? Number.parseFloat(cols[openIdx])
      : close;
    const high = highIdx >= 0 && Number.isFinite(Number.parseFloat(cols[highIdx]))
      ? Number.parseFloat(cols[highIdx])
      : Math.max(open, close);
    const low = lowIdx >= 0 && Number.isFinite(Number.parseFloat(cols[lowIdx]))
      ? Number.parseFloat(cols[lowIdx])
      : Math.min(open, close);
    const volume = volIdx >= 0 && Number.isFinite(Number.parseFloat(cols[volIdx]))
      ? Math.max(0, Number.parseFloat(cols[volIdx]))
      : 0;

    candles.push({ date, open, high, low, close, volume });
  }

  if (candles.length < 5) {
    throw new Error('At least 5 valid price rows are needed for analysis.');
  }

  // Ensure chronological order ascending when dates are parseable
  const firstMs = Date.parse(candles[0].date);
  const lastMs = Date.parse(candles[candles.length - 1].date);
  if (Number.isFinite(firstMs) && Number.isFinite(lastMs) && firstMs > lastMs) {
    candles.reverse();
  }

  return candles;
}

export function calculateSMA(values: number[], period: number): (number | null)[] {
  if (period <= 0) return values.map(() => null);
  const out: (number | null)[] = new Array(values.length).fill(null);
  let rollingSum = 0;

  for (let i = 0; i < values.length; i++) {
    rollingSum += values[i];
    if (i >= period) {
      rollingSum -= values[i - period];
    }
    if (i >= period - 1) {
      out[i] = Number((rollingSum / period).toFixed(4));
    }
  }
  return out;
}

export function calculateRSI(closes: number[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period || period <= 0) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  const computeRsi = (g: number, l: number) => {
    if (l === 0) return g === 0 ? 50 : 100;
    const rs = g / l;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  };

  out[period] = computeRsi(avgGain, avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = computeRsi(avgGain, avgLoss);
  }

  return out;
}

export function calculateATR(candles: MarketCandle[], period = 14): (number | null)[] {
  const out: (number | null)[] = new Array(candles.length).fill(null);
  if (candles.length <= period || period <= 0) return out;

  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      trs.push(candles[i].high - candles[i].low);
    } else {
      const prevClose = candles[i - 1].close;
      const tr = Math.max(
        candles[i].high - candles[i].low,
        Math.abs(candles[i].high - prevClose),
        Math.abs(candles[i].low - prevClose)
      );
      trs.push(tr);
    }
  }

  let atr = 0;
  for (let i = 1; i <= period; i++) {
    atr += trs[i];
  }
  atr /= period;
  out[period] = Number(atr.toFixed(4));

  for (let i = period + 1; i < candles.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = Number(atr.toFixed(4));
  }

  return out;
}

export function calculateEMA(values: number[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return out;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  out[period - 1] = Number(ema.toFixed(4));

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = Number(ema.toFixed(4));
  }
  return out;
}

export function calculateBollingerBands(
  values: number[],
  period = 20,
  stdMult = 2
): { upper: (number | null)[]; lower: (number | null)[] } {
  const upper: (number | null)[] = new Array(values.length).fill(null);
  const lower: (number | null)[] = new Array(values.length).fill(null);
  if (period <= 1 || values.length < period) return { upper, lower };

  for (let i = period - 1; i < values.length; i++) {
    const slice = values.slice(i - period + 1, i + 1);
    const mean = slice.reduce((acc, v) => acc + v, 0) / period;
    const variance = slice.reduce((acc, v) => acc + (v - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    upper[i] = Number((mean + stdMult * sd).toFixed(4));
    lower[i] = Number((mean - stdMult * sd).toFixed(4));
  }
  return { upper, lower };
}

export function calculateMACD(values: number[]): {
  macd: (number | null)[];
  signal: (number | null)[];
  hist: (number | null)[];
} {
  const ema12 = calculateEMA(values, 12);
  const ema26 = calculateEMA(values, 26);
  const macd: (number | null)[] = values.map((_, i) => {
    const a = ema12[i];
    const b = ema26[i];
    if (a === null || b === null) return null;
    return Number((a - b).toFixed(4));
  });

  const validMacd = macd.filter((v): v is number => v !== null);
  const signalCompact = calculateEMA(validMacd, 9);
  const signal: (number | null)[] = new Array(values.length).fill(null);
  const hist: (number | null)[] = new Array(values.length).fill(null);

  let validIdx = 0;
  for (let i = 0; i < values.length; i++) {
    if (macd[i] !== null) {
      const s = signalCompact[validIdx] ?? null;
      signal[i] = s;
      if (s !== null) {
        hist[i] = Number((macd[i]! - s).toFixed(4));
      }
      validIdx++;
    }
  }
  return { macd, signal, hist };
}

export function findSwingLevels(candles: MarketCandle[]): {
  support: number[];
  resistance: number[];
} {
  if (candles.length < 7) return { support: [], resistance: [] };
  const supportRaw: number[] = [];
  const resistanceRaw: number[] = [];

  for (let i = 2; i < candles.length - 2; i++) {
    const c = candles[i];
    if (
      c.low <= candles[i - 1].low &&
      c.low <= candles[i - 2].low &&
      c.low <= candles[i + 1].low &&
      c.low <= candles[i + 2].low
    ) {
      supportRaw.push(Number(c.low.toFixed(2)));
    }
    if (
      c.high >= candles[i - 1].high &&
      c.high >= candles[i - 2].high &&
      c.high >= candles[i + 1].high &&
      c.high >= candles[i + 2].high
    ) {
      resistanceRaw.push(Number(c.high.toFixed(2)));
    }
  }

  const dedupeLevels = (levels: number[]) => {
    const out: number[] = [];
    for (const lvl of levels.slice(-8).reverse()) {
      if (!out.some((existing) => Math.abs(existing - lvl) / Math.max(1, lvl) < 0.012)) {
        out.push(lvl);
      }
      if (out.length >= 3) break;
    }
    return out.sort((a, b) => a - b);
  };

  return {
    support: dedupeLevels(supportRaw),
    resistance: dedupeLevels(resistanceRaw),
  };
}

export function analyzeMarketData(
  candles: MarketCandle[],
  symbolLabel = 'Imported Dataset'
): MarketAnalysisSummary {
  const closes = candles.map((c) => c.close);
  const sma20Arr = calculateSMA(closes, 20);
  const sma50Arr = calculateSMA(closes, 50);
  const ema9Arr = calculateEMA(closes, 9);
  const ema21Arr = calculateEMA(closes, 21);
  const bb = calculateBollingerBands(closes, 20, 2);
  const macdSet = calculateMACD(closes);
  const rsi14Arr = calculateRSI(closes, 14);
  const atr14Arr = calculateATR(candles, 14);
  const swings = findSwingLevels(candles);

  const lastIdx = candles.length - 1;
  const firstClose = candles[0].close;
  const latestClose = candles[lastIdx].close;
  const previousClose = candles[Math.max(0, lastIdx - 1)].close;

  const periodChangePct = Number((((latestClose - firstClose) / firstClose) * 100).toFixed(2));
  const recentChangePct = Number((((latestClose - previousClose) / previousClose) * 100).toFixed(2));

  let highRange = candles[0].high;
  let lowRange = candles[0].low;
  let totalVol = 0;
  for (const c of candles) {
    if (c.high > highRange) highRange = c.high;
    if (c.low < lowRange) lowRange = c.low;
    totalVol += c.volume;
  }

  const avgVolume = candles.length > 0 ? Math.round(totalVol / candles.length) : 0;
  const latestVolume = candles[lastIdx].volume;
  const volumeRatio = avgVolume > 0 ? Number((latestVolume / avgVolume).toFixed(2)) : 1;

  const sma20 = sma20Arr[lastIdx];
  const sma50 = sma50Arr[lastIdx];
  const ema9 = ema9Arr[lastIdx];
  const ema21 = ema21Arr[lastIdx];
  const rsi14 = rsi14Arr[lastIdx];
  const atr14 = atr14Arr[lastIdx];
  const macd = macdSet.macd[lastIdx];
  const macdSignal = macdSet.signal[lastIdx];

  let trendContext = 'Insufficient history for 20/50 SMA';
  if (sma20 !== null && sma50 !== null) {
    if (latestClose > sma20 && sma20 > sma50) {
      trendContext = 'Price above 20 SMA & 50 SMA (bullish structure)';
    } else if (latestClose < sma20 && sma20 < sma50) {
      trendContext = 'Price below 20 SMA & 50 SMA (bearish structure)';
    } else {
      trendContext = 'Mixed / transitional moving-average structure';
    }
  } else if (sma20 !== null) {
    trendContext = latestClose >= sma20 ? 'Above 20-period SMA' : 'Below 20-period SMA';
  }

  const series: MarketSeriesPoint[] = candles.map((c, idx) => ({
    ...c,
    sma20: sma20Arr[idx],
    sma50: sma50Arr[idx],
    ema9: ema9Arr[idx],
    ema21: ema21Arr[idx],
    bbUpper: bb.upper[idx],
    bbLower: bb.lower[idx],
    rsi14: rsi14Arr[idx],
    atr14: atr14Arr[idx],
    macd: macdSet.macd[idx],
    macdSignal: macdSet.signal[idx],
    macdHist: macdSet.hist[idx],
  }));

  return {
    symbolLabel,
    barCount: candles.length,
    startDate: candles[0].date,
    endDate: candles[lastIdx].date,
    latestClose,
    previousClose,
    periodChangePct,
    recentChangePct,
    highRange,
    lowRange,
    sma20,
    sma50,
    ema9,
    ema21,
    rsi14,
    atr14,
    macd,
    macdSignal,
    latestVolume,
    avgVolume,
    volumeRatio,
    trendContext,
    supportLevels: swings.support,
    resistanceLevels: swings.resistance,
    series,
  };
}

export function calculatePaperTradePnl(trade: {
  direction: 'Long' | 'Short';
  entryPrice: number;
  exitPrice: number;
  quantity: number;
}): number {
  const diff =
    trade.direction === 'Long'
      ? trade.exitPrice - trade.entryPrice
      : trade.entryPrice - trade.exitPrice;
  return Number((diff * trade.quantity).toFixed(2));
}

export function calculateJournalStats(trades: PaperTradeRecord[]): JournalStats {
  if (trades.length === 0) {
    return {
      totalTrades: 0,
      winCount: 0,
      lossCount: 0,
      winRatePct: 0,
      totalPnl: 0,
      avgPnl: 0,
      bestTrade: 0,
      worstTrade: 0,
      profitFactor: null,
      maxDrawdown: 0,
      expectancy: 0,
      equityCurve: [],
      bySetup: [],
    };
  }

  let winCount = 0;
  let lossCount = 0;
  let totalPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let bestTrade = trades[0].pnl;
  let worstTrade = trades[0].pnl;

  const chronological = [...trades].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  let running = 0;
  let peak = 0;
  let maxDrawdown = 0;
  const equityCurve: Array<{ label: string; equity: number }> = [];
  const setupMap = new Map<string, { count: number; wins: number; totalPnl: number }>();

  for (const t of chronological) {
    if (t.pnl > 0) {
      winCount++;
      grossProfit += t.pnl;
    } else if (t.pnl < 0) {
      lossCount++;
      grossLoss += Math.abs(t.pnl);
    }
    totalPnl += t.pnl;
    if (t.pnl > bestTrade) bestTrade = t.pnl;
    if (t.pnl < worstTrade) worstTrade = t.pnl;

    running += t.pnl;
    if (running > peak) peak = running;
    const dd = peak - running;
    if (dd > maxDrawdown) maxDrawdown = dd;
    equityCurve.push({
      label: `${t.symbol} (${t.tradeDate})`,
      equity: Number(running.toFixed(2)),
    });

    const setupKey = t.setup?.trim() || 'Untagged';
    const existing = setupMap.get(setupKey) ?? { count: 0, wins: 0, totalPnl: 0 };
    existing.count += 1;
    if (t.pnl > 0) existing.wins += 1;
    existing.totalPnl += t.pnl;
    setupMap.set(setupKey, existing);
  }

  const profitFactor =
    grossLoss > 0
      ? Number((grossProfit / grossLoss).toFixed(2))
      : grossProfit > 0
      ? 99.9
      : null;

  const bySetup: JournalSetupMetric[] = Array.from(setupMap.entries())
    .map(([setup, data]) => ({
      setup,
      count: data.count,
      winRatePct: Number(((data.wins / data.count) * 100).toFixed(1)),
      totalPnl: Number(data.totalPnl.toFixed(2)),
    }))
    .sort((a, b) => b.totalPnl - a.totalPnl);

  return {
    totalTrades: trades.length,
    winCount,
    lossCount,
    winRatePct: Number(((winCount / trades.length) * 100).toFixed(1)),
    totalPnl: Number(totalPnl.toFixed(2)),
    avgPnl: Number((totalPnl / trades.length).toFixed(2)),
    bestTrade: Number(bestTrade.toFixed(2)),
    worstTrade: Number(worstTrade.toFixed(2)),
    profitFactor,
    maxDrawdown: Number(maxDrawdown.toFixed(2)),
    expectancy: Number((totalPnl / trades.length).toFixed(2)),
    equityCurve,
    bySetup,
  };
}

export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const { accountSize, riskPct, entryPrice, stopLoss, targetPrice, direction } = input;
  if (
    !Number.isFinite(accountSize) ||
    accountSize <= 0 ||
    !Number.isFinite(riskPct) ||
    riskPct <= 0 ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(stopLoss) ||
    stopLoss <= 0
  ) {
    return {
      valid: false,
      error: 'Enter positive values for account equity, risk %, entry, and stop loss.',
      riskDollars: 0,
      riskPerShare: 0,
      shares: 0,
      positionValue: 0,
      positionPctOfAccount: 0,
      rewardDollars: 0,
      riskRewardRatio: 0,
      breakevenWinRatePct: 0,
      warnings: [],
    };
  }

  if (direction === 'Long' && stopLoss >= entryPrice) {
    return {
      valid: false,
      error: 'For a Long trade, stop loss must be below the entry price.',
      riskDollars: 0,
      riskPerShare: 0,
      shares: 0,
      positionValue: 0,
      positionPctOfAccount: 0,
      rewardDollars: 0,
      riskRewardRatio: 0,
      breakevenWinRatePct: 0,
      warnings: [],
    };
  }

  if (direction === 'Short' && stopLoss <= entryPrice) {
    return {
      valid: false,
      error: 'For a Short trade, stop loss must be above the entry price.',
      riskDollars: 0,
      riskPerShare: 0,
      shares: 0,
      positionValue: 0,
      positionPctOfAccount: 0,
      rewardDollars: 0,
      riskRewardRatio: 0,
      breakevenWinRatePct: 0,
      warnings: [],
    };
  }

  const riskDollars = Number(((accountSize * riskPct) / 100).toFixed(2));
  const riskPerShare = Number(Math.abs(entryPrice - stopLoss).toFixed(4));
  const shares = Math.max(0, Math.floor((riskDollars / riskPerShare) * 100) / 100);
  const positionValue = Number((shares * entryPrice).toFixed(2));
  const positionPctOfAccount = Number(((positionValue / accountSize) * 100).toFixed(1));

  const rewardPerShare =
    Number.isFinite(targetPrice) && targetPrice > 0
      ? direction === 'Long'
        ? Math.max(0, targetPrice - entryPrice)
        : Math.max(0, entryPrice - targetPrice)
      : riskPerShare * 2;

  const rewardDollars = Number((shares * rewardPerShare).toFixed(2));
  const riskRewardRatio = riskPerShare > 0 ? Number((rewardPerShare / riskPerShare).toFixed(2)) : 0;
  const breakevenWinRatePct =
    riskRewardRatio > 0 ? Number(((1 / (1 + riskRewardRatio)) * 100).toFixed(1)) : 100;

  const warnings: string[] = [];
  if (riskPct > 2) {
    warnings.push('Risk per trade exceeds 2% of equity — elevated drawdown risk.');
  }
  if (positionPctOfAccount > 100) {
    warnings.push('Calculated position size exceeds 100% of account cash (requires margin).');
  }
  if (riskRewardRatio > 0 && riskRewardRatio < 1.5) {
    warnings.push('Reward-to-risk is below 1.5R — requires a higher win rate to stay positive.');
  }

  return {
    valid: true,
    riskDollars,
    riskPerShare,
    shares,
    positionValue,
    positionPctOfAccount,
    rewardDollars,
    riskRewardRatio,
    breakevenWinRatePct,
    warnings,
  };
}

export function runStrategyBacktest(
  candles: MarketCandle[],
  config: BacktestConfig
): BacktestResult {
  const closes = candles.map((c) => c.close);
  const sma20 = calculateSMA(closes, 20);
  const sma50 = calculateSMA(closes, 50);
  const ema9 = calculateEMA(closes, 9);
  const ema21 = calculateEMA(closes, 21);
  const rsi14 = calculateRSI(closes, 14);
  const atr14 = calculateATR(candles, 14);
  const bb = calculateBollingerBands(closes, 20, 2);

  const strategyNames: Record<BacktestStrategyId, string> = {
    'sma-cross': '20 / 50 SMA Trend Cross',
    'ema-pullback': '9 / 21 EMA Momentum Cross',
    'rsi-reversion': 'RSI (14) Mean Reversion (<32 / >68)',
    'bb-breakout': 'Bollinger Band (20,2) Upper Breakout',
  };

  let equity = config.initialCapital;
  let peakEquity = equity;
  let maxDrawdownPct = 0;

  let inPosition = false;
  let entryPrice = 0;
  let entryDate = '';
  let stopPrice = 0;
  let targetPrice = 0;
  let shares = 0;

  const trades: BacktestTrade[] = [];
  const equityCurve: Array<{ date: string; equity: number }> = [];

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];
    const atr = atr14[i] ?? bar.close * 0.02;

    if (inPosition) {
      let exitPrice: number | null = null;
      let exitReason: BacktestTrade['exitReason'] | null = null;

      if (bar.low <= stopPrice) {
        exitPrice = stopPrice;
        exitReason = 'Stop';
      } else if (bar.high >= targetPrice) {
        exitPrice = targetPrice;
        exitReason = 'Target';
      } else {
        const shouldExitSignal =
          config.strategy === 'sma-cross'
            ? sma20[i] !== null && sma50[i] !== null && sma20[i]! < sma50[i]!
            : config.strategy === 'ema-pullback'
            ? ema9[i] !== null && ema21[i] !== null && ema9[i]! < ema21[i]!
            : config.strategy === 'bb-breakout'
            ? sma20[i] !== null && bar.close < sma20[i]!
            : rsi14[i] !== null && rsi14[i]! >= 68;

        if (shouldExitSignal) {
          exitPrice = bar.close;
          exitReason = 'Signal';
        }
      }

      if (exitPrice !== null && exitReason !== null) {
        const pnl = Number(((exitPrice - entryPrice) * shares).toFixed(2));
        const returnPct = Number((((exitPrice - entryPrice) / entryPrice) * 100).toFixed(2));
        equity = Number((equity + pnl).toFixed(2));
        trades.push({
          entryDate,
          exitDate: bar.date,
          direction: 'Long',
          entryPrice: Number(entryPrice.toFixed(2)),
          exitPrice: Number(exitPrice.toFixed(2)),
          returnPct,
          pnl,
          exitReason,
        });
        inPosition = false;
      }
    } else {
      const shouldEnter =
        config.strategy === 'sma-cross'
          ? sma20[i] !== null &&
            sma50[i] !== null &&
            sma20[i - 1] !== null &&
            sma50[i - 1] !== null &&
            sma20[i]! > sma50[i]! &&
            bar.close > sma20[i]!
          : config.strategy === 'ema-pullback'
          ? ema9[i] !== null &&
            ema21[i] !== null &&
            ema9[i - 1] !== null &&
            ema21[i - 1] !== null &&
            ema9[i]! > ema21[i]! &&
            ((ema9[i - 1]! <= ema21[i - 1]!) || (candles[i - 1].low <= ema21[i - 1]! && bar.close > ema9[i]!))
          : config.strategy === 'bb-breakout'
          ? bb.upper[i] !== null &&
            bb.upper[i - 1] !== null &&
            candles[i - 1].close <= bb.upper[i - 1]! &&
            bar.close > bb.upper[i]!
          : rsi14[i] !== null && rsi14[i]! <= 32;

      if (shouldEnter && bar.close > 0) {
        entryPrice = bar.close;
        entryDate = bar.date;
        const stopDist = Math.max(bar.close * 0.005, atr * config.stopAtrMult);
        stopPrice = Math.max(0.01, entryPrice - stopDist);
        targetPrice = entryPrice + stopDist * config.takeProfitR;
        shares = equity / entryPrice;
        inPosition = true;
      }
    }

    const markToMarket = inPosition
      ? Number((equity + (bar.close - entryPrice) * shares).toFixed(2))
      : equity;
    if (markToMarket > peakEquity) peakEquity = markToMarket;
    const ddPct = peakEquity > 0 ? ((peakEquity - markToMarket) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push({ date: bar.date, equity: markToMarket });
  }

  if (inPosition && candles.length > 0) {
    const last = candles[candles.length - 1];
    const pnl = Number(((last.close - entryPrice) * shares).toFixed(2));
    const returnPct = Number((((last.close - entryPrice) / entryPrice) * 100).toFixed(2));
    equity = Number((equity + pnl).toFixed(2));
    trades.push({
      entryDate,
      exitDate: last.date,
      direction: 'Long',
      entryPrice: Number(entryPrice.toFixed(2)),
      exitPrice: Number(last.close.toFixed(2)),
      returnPct,
      pnl,
      exitReason: 'End',
    });
  }

  const wins = trades.filter((t) => t.pnl > 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = trades.filter((t) => t.pnl < 0).reduce((s, t) => s + Math.abs(t.pnl), 0);
  const totalReturnPct = Number(
    (((equity - config.initialCapital) / config.initialCapital) * 100).toFixed(2)
  );

  return {
    strategyName: strategyNames[config.strategy],
    totalReturnPct,
    endingEquity: Number(equity.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    winRatePct: trades.length > 0 ? Number(((wins.length / trades.length) * 100).toFixed(1)) : 0,
    profitFactor:
      grossLoss > 0
        ? Number((grossWin / grossLoss).toFixed(2))
        : grossWin > 0
        ? 99.9
        : null,
    tradeCount: trades.length,
    equityCurve,
    trades,
  };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTradesToCsv(trades: PaperTradeRecord[]): string {
  const header = ['Date', 'Symbol', 'Direction', 'Entry', 'Exit', 'Quantity', 'P/L', 'Setup', 'Notes'];
  const rows = trades.map((t) =>
    [
      t.tradeDate,
      t.symbol,
      t.direction,
      t.entryPrice.toFixed(2),
      t.exitPrice.toFixed(2),
      t.quantity,
      t.pnl.toFixed(2),
      t.setup,
      t.notes,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

export const SAMPLE_MARKET_CSV = `Date,Open,High,Low,Close,Volume
2026-09-14,174.20,176.10,173.40,175.60,41200000
2026-09-15,175.80,177.20,174.90,176.40,38900000
2026-09-16,176.10,176.90,174.10,174.80,42100000
2026-09-17,174.90,177.80,174.30,177.10,44500000
2026-09-18,177.30,179.40,176.80,178.90,46800000
2026-09-21,178.60,179.80,177.10,177.90,37600000
2026-09-22,178.10,180.20,177.50,179.80,40900000
2026-09-23,180.00,181.60,179.10,181.10,43200000
2026-09-24,180.90,182.30,179.40,180.20,39800000
2026-09-25,180.40,181.90,178.80,179.50,41500000
2026-09-28,179.70,182.40,179.20,182.10,45100000
2026-09-29,182.30,184.50,181.60,183.80,48700000
2026-09-30,183.60,185.10,182.40,184.20,46200000
2026-10-01,184.00,185.80,182.90,183.40,42900000
2026-10-02,183.10,184.20,180.90,181.50,47300000
2026-10-05,181.70,183.90,181.10,183.20,40600000
2026-10-06,183.40,185.60,182.70,185.10,44800000
2026-10-07,185.00,186.90,184.10,186.40,49100000
2026-10-08,186.20,187.40,184.80,185.50,43400000
2026-10-09,185.70,188.10,185.20,187.60,47900000
2026-10-12,187.80,189.20,186.50,188.40,45600000
2026-10-13,188.10,189.00,185.90,186.80,44100000
2026-10-14,186.90,188.70,186.10,188.20,41800000
2026-10-15,188.40,190.50,187.80,189.90,51200000
2026-10-16,189.60,191.20,188.40,190.40,49400000
2026-10-19,190.10,190.90,187.60,188.10,46700000
2026-10-20,188.30,189.60,186.40,187.20,43800000
2026-10-21,187.40,189.90,186.80,189.30,42600000
2026-10-22,189.50,191.80,188.90,191.20,48500000
2026-10-23,191.00,192.60,189.70,190.50,45900000
2026-10-26,190.30,191.40,188.20,188.90,44300000
2026-10-27,188.80,190.10,187.10,187.90,41700000
2026-10-28,187.60,188.90,185.40,186.20,48900000
2026-10-29,186.40,188.50,185.80,188.10,45200000
2026-10-30,188.20,190.40,187.60,189.80,47100000
2026-11-02,189.90,192.10,189.30,191.60,50300000
2026-11-03,191.50,193.80,190.90,193.10,52800000
2026-11-04,193.00,194.20,191.40,192.20,46400000
2026-11-05,192.40,194.90,191.80,194.30,49800000
2026-11-06,194.10,195.80,193.10,195.20,53400000
2026-11-09,195.00,196.40,193.60,194.10,48200000
2026-11-10,194.20,195.70,192.50,193.40,45700000
2026-11-11,193.50,196.10,193.00,195.80,47600000
2026-11-12,195.90,197.90,195.10,197.40,54100000
2026-11-13,197.20,198.60,195.80,196.50,49200000
2026-11-16,196.40,197.30,194.10,194.90,46800000
2026-11-17,194.80,196.50,193.90,196.10,44500000
2026-11-18,196.20,198.40,195.60,198.00,51900000
2026-11-19,198.10,199.70,197.20,199.10,55200000
2026-11-20,199.00,200.40,197.80,198.60,50800000
2026-11-23,198.50,201.20,198.00,200.80,53600000
2026-11-24,200.90,202.50,199.70,201.90,56400000
2026-11-25,201.70,202.80,199.90,200.60,47900000
2026-11-27,200.80,202.10,199.40,201.50,41200000
2026-11-30,201.60,203.90,201.00,203.40,54700000
2026-12-01,203.20,204.80,201.90,202.70,51300000
2026-12-02,202.80,204.10,200.60,201.20,49600000
2026-12-03,201.40,203.50,200.80,202.90,48400000
2026-12-04,203.00,205.60,202.40,205.10,57800000
2026-12-07,205.20,206.90,204.10,206.30,59200000
2026-12-08,206.10,207.40,204.50,205.40,52100000
2026-12-09,205.50,208.10,204.90,207.70,61400000
2026-12-10,207.80,209.30,206.40,208.90,63800000
2026-12-11,208.70,210.20,207.10,209.60,65100000
2026-12-14,209.50,211.40,208.30,210.80,68900000`;

export interface OptionLegInput {
  type: 'call' | 'put';
  side: 'long' | 'short';
  strike: number;
  premium: number;
  contracts: number;
}

export interface OptionsPayoffResult {
  points: Array<{ price: number; pnl: number }>;
  netCashFlow: number;
  maxProfit: number | 'Unlimited';
  maxLoss: number | 'Unlimited';
  breakevens: number[];
}

export function computeOptionsPayoff(
  spotPrice: number,
  legs: OptionLegInput[]
): OptionsPayoffResult {
  const validLegs = legs.filter(
    (l) =>
      Number.isFinite(l.strike) &&
      l.strike > 0 &&
      Number.isFinite(l.premium) &&
      l.premium >= 0 &&
      Number.isFinite(l.contracts) &&
      l.contracts > 0
  );
  if (!Number.isFinite(spotPrice) || spotPrice <= 0 || validLegs.length === 0) {
    return {
      points: [],
      netCashFlow: 0,
      maxProfit: 0,
      maxLoss: 0,
      breakevens: [],
    };
  }

  const strikes = validLegs.map((l) => l.strike);
  const minStrike = Math.min(...strikes, spotPrice);
  const maxStrike = Math.max(...strikes, spotPrice);
  const lowBound = Math.max(0.5, Number((minStrike * 0.72).toFixed(2)));
  const highBound = Number((maxStrike * 1.28).toFixed(2));
  const steps = 60;
  const stepSize = (highBound - lowBound) / steps;

  const evalPnl = (price: number) => {
    let total = 0;
    for (const leg of validLegs) {
      const intrinsic =
        leg.type === 'call' ? Math.max(0, price - leg.strike) : Math.max(0, leg.strike - price);
      const perContract =
        leg.side === 'long' ? intrinsic - leg.premium : leg.premium - intrinsic;
      total += perContract * 100 * leg.contracts;
    }
    return Number(total.toFixed(2));
  };

  const points: Array<{ price: number; pnl: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const price = Number((lowBound + i * stepSize).toFixed(2));
    points.push({ price, pnl: evalPnl(price) });
  }

  const breakevens: number[] = [];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if ((prev.pnl < 0 && curr.pnl >= 0) || (prev.pnl > 0 && curr.pnl <= 0)) {
      const span = Math.abs(curr.pnl - prev.pnl) || 1;
      const ratio = Math.abs(prev.pnl) / span;
      const be = Number((prev.price + (curr.price - prev.price) * ratio).toFixed(2));
      if (!breakevens.some((b) => Math.abs(b - be) < 0.05)) {
        breakevens.push(be);
      }
    }
  }

  const netCashFlow = Number(
    validLegs
      .reduce((acc, l) => acc + (l.side === 'short' ? l.premium : -l.premium) * 100 * l.contracts, 0)
      .toFixed(2)
  );

  // Check asymptotic slope above highest strike for Unlimited profit/loss detection
  const netCallDeltaUp = validLegs
    .filter((l) => l.type === 'call')
    .reduce((acc, l) => acc + (l.side === 'long' ? l.contracts : -l.contracts), 0);

  const sampleMax = Math.max(...points.map((p) => p.pnl));
  const sampleMin = Math.min(...points.map((p) => p.pnl));

  return {
    points,
    netCashFlow,
    maxProfit: netCallDeltaUp > 0 ? 'Unlimited' : Number(sampleMax.toFixed(2)),
    maxLoss: netCallDeltaUp < 0 ? 'Unlimited' : Number(sampleMin.toFixed(2)),
    breakevens,
  };
}

export interface MonteCarloConfig {
  startingCapital: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  riskPerTradePct: number;
  tradesCount: number;
  pathsCount?: number;
}

export interface MonteCarloResult {
  expectancyR: number;
  fullKellyPct: number;
  halfKellyPct: number;
  medianEnding: number;
  best90th: number;
  worst10th: number;
  avgMaxDrawdownPct: number;
  ruinProbPct: number;
  paths: number[][];
}

export function simulateMonteCarloEquity(config: MonteCarloConfig): MonteCarloResult {
  const start = Math.max(100, config.startingCapital);
  const p = Math.min(99, Math.max(1, config.winRatePct)) / 100;
  const q = 1 - p;
  const winR = Math.max(0.1, config.avgWinR);
  const lossR = Math.max(0.1, config.avgLossR);
  const riskFrac = Math.min(25, Math.max(0.1, config.riskPerTradePct)) / 100;
  const tradesCount = Math.min(200, Math.max(10, Math.round(config.tradesCount)));
  const pathsCount = Math.min(60, Math.max(12, config.pathsCount ?? 36));

  const expectancyR = Number((p * winR - q * lossR).toFixed(3));
  const b = winR / lossR;
  const rawKelly = b > 0 ? (b * p - q) / b : 0;
  const fullKellyPct = Number(Math.max(0, rawKelly * 100).toFixed(2));
  const halfKellyPct = Number((fullKellyPct / 2).toFixed(2));

  // Deterministic PRNG (Mulberry32) so simulations are repeatable across renders
  let seed = Math.round(start + p * 10000 + winR * 100 + riskFrac * 10000 + tradesCount) || 1337;
  const nextRand = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const paths: number[][] = [];
  const endings: number[] = [];
  const drawdowns: number[] = [];
  let ruinCount = 0;

  for (let pathIdx = 0; pathIdx < pathsCount; pathIdx++) {
    let eq = start;
    let peak = eq;
    let maxDd = 0;
    const series = [eq];
    let ruined = false;

    for (let step = 0; step < tradesCount; step++) {
      const riskDollars = eq * riskFrac;
      const isWin = nextRand() < p;
      eq = Math.max(0, eq + (isWin ? riskDollars * winR : -riskDollars * lossR));
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;
      if (eq <= start * 0.5) ruined = true;
      series.push(Number(eq.toFixed(2)));
    }

    paths.push(series);
    endings.push(series[series.length - 1]);
    drawdowns.push(maxDd);
    if (ruined) ruinCount++;
  }

  const sortedEndings = [...endings].sort((a, bVal) => a - bVal);
  const pickPct = (pct: number) =>
    sortedEndings[Math.min(sortedEndings.length - 1, Math.max(0, Math.floor(sortedEndings.length * pct)))] ?? start;

  return {
    expectancyR,
    fullKellyPct,
    halfKellyPct,
    medianEnding: Number(pickPct(0.5).toFixed(2)),
    best90th: Number(pickPct(0.9).toFixed(2)),
    worst10th: Number(pickPct(0.1).toFixed(2)),
    avgMaxDrawdownPct: Number((drawdowns.reduce((a, bVal) => a + bVal, 0) / pathsCount).toFixed(2)),
    ruinProbPct: Number(((ruinCount / pathsCount) * 100).toFixed(1)),
    paths,
  };
}

