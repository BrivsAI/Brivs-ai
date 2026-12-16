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
  rsi14: number | null;
  atr14: number | null;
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
  rsi14: number | null;
  atr14: number | null;
  latestVolume: number;
  avgVolume: number;
  volumeRatio: number;
  trendContext: string;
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

export interface JournalStats {
  totalTrades: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
  totalPnl: number;
  avgPnl: number;
  bestTrade: number;
  worstTrade: number;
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

export function analyzeMarketData(
  candles: MarketCandle[],
  symbolLabel = 'Imported Dataset'
): MarketAnalysisSummary {
  const closes = candles.map((c) => c.close);
  const sma20Arr = calculateSMA(closes, 20);
  const sma50Arr = calculateSMA(closes, 50);
  const rsi14Arr = calculateRSI(closes, 14);
  const atr14Arr = calculateATR(candles, 14);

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
  const rsi14 = rsi14Arr[lastIdx];
  const atr14 = atr14Arr[lastIdx];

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
    rsi14: rsi14Arr[idx],
    atr14: atr14Arr[idx],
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
    rsi14,
    atr14,
    latestVolume,
    avgVolume,
    volumeRatio,
    trendContext,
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
    };
  }

  let winCount = 0;
  let lossCount = 0;
  let totalPnl = 0;
  let bestTrade = trades[0].pnl;
  let worstTrade = trades[0].pnl;

  for (const t of trades) {
    if (t.pnl > 0) winCount++;
    else if (t.pnl < 0) lossCount++;
    totalPnl += t.pnl;
    if (t.pnl > bestTrade) bestTrade = t.pnl;
    if (t.pnl < worstTrade) worstTrade = t.pnl;
  }

  return {
    totalTrades: trades.length,
    winCount,
    lossCount,
    winRatePct: Number(((winCount / trades.length) * 100).toFixed(1)),
    totalPnl: Number(totalPnl.toFixed(2)),
    avgPnl: Number((totalPnl / trades.length).toFixed(2)),
    bestTrade: Number(bestTrade.toFixed(2)),
    worstTrade: Number(worstTrade.toFixed(2)),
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
