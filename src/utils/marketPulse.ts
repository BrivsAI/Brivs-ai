export interface MarketPulseRow {
  symbol: string;
  price: number;
  dayChangePct: number;
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  volumeRatio: number | null;
  trendContext: string;
}

export function normalizePulseRows(rawRows: unknown): MarketPulseRow[] {
  if (!Array.isArray(rawRows)) return [];
  const valid: MarketPulseRow[] = [];
  for (const item of rawRows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (row.ok === false) continue;
    const symbol = typeof row.symbol === 'string' ? row.symbol.trim().toUpperCase() : '';
    const price = Number(row.price);
    const dayChangePct = Number(row.dayChangePct);
    if (!symbol || !Number.isFinite(price) || price <= 0 || !Number.isFinite(dayChangePct)) {
      continue;
    }
    const rsiVal = row.rsi14 !== null && row.rsi14 !== undefined ? Number(row.rsi14) : NaN;
    const sma20Val = row.sma20 !== null && row.sma20 !== undefined ? Number(row.sma20) : NaN;
    const sma50Val = row.sma50 !== null && row.sma50 !== undefined ? Number(row.sma50) : NaN;
    const volVal =
      row.volumeRatio !== null && row.volumeRatio !== undefined ? Number(row.volumeRatio) : NaN;

    valid.push({
      symbol,
      price,
      dayChangePct,
      rsi14: Number.isFinite(rsiVal) ? Math.round(rsiVal * 10) / 10 : null,
      sma20: Number.isFinite(sma20Val) ? sma20Val : null,
      sma50: Number.isFinite(sma50Val) ? sma50Val : null,
      volumeRatio: Number.isFinite(volVal) ? Math.round(volVal * 100) / 100 : null,
      trendContext: typeof row.trendContext === 'string' ? row.trendContext.slice(0, 140) : '',
    });
  }
  return valid;
}

export function formatPulseLabel(symbol: string): string {
  return symbol.replace(/-USD$/i, '');
}

export function formatPulsePrice(price: number): string {
  if (price >= 1000) {
    return price.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }
  return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function buildPulsePrompt(row: MarketPulseRow): string {
  const parts = [
    `${formatPulseLabel(row.symbol)} is trading at $${formatPulsePrice(row.price)}`,
    `(${row.dayChangePct >= 0 ? '+' : ''}${row.dayChangePct.toFixed(2)}% 1D)`,
  ];
  if (row.rsi14 !== null) parts.push(`RSI 14: ${row.rsi14}`);
  if (row.sma20 !== null) parts.push(`SMA20: $${formatPulsePrice(row.sma20)}`);
  if (row.sma50 !== null) parts.push(`SMA50: $${formatPulsePrice(row.sma50)}`);
  if (row.volumeRatio !== null) parts.push(`Vol ratio: ${row.volumeRatio.toFixed(2)}x`);
  if (row.trendContext) parts.push(`Trend: ${row.trendContext}`);
  return `Give a concise, grounded market read on ${row.symbol} using only these live numbers: ${parts.join(', ')}. Include key bias, what confirms strength or weakness, and the main risk to watch. No filler.`;
}
