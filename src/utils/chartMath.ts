import {
  calculateBollingerBands,
  calculateEMA,
  calculateRSI,
  calculateSMA,
  findSwingLevels,
  type MarketCandle,
} from './tradingEngine.ts';

export type ChartStyle = 'candles' | 'line';
export type DrawingTool = 'cursor' | 'hline' | 'trendline';
export type ChartPresetId = '5m' | '15m' | '1H' | '1D' | '1W' | '1M';

export interface TimeframePreset {
  id: ChartPresetId;
  label: string;
  range: string;
  interval: string;
  description: string;
}

export const TIMEFRAME_PRESETS: TimeframePreset[] = [
  { id: '5m', label: '5m', range: '1d', interval: '5m', description: 'Intraday · 1 Day' },
  { id: '15m', label: '15m', range: '5d', interval: '15m', description: 'Intraday · 5 Days' },
  { id: '1H', label: '1H', range: '1mo', interval: '1h', description: 'Hourly · 1 Month' },
  { id: '1D', label: '1D', range: '6mo', interval: '1d', description: 'Daily · 6 Months' },
  { id: '1W', label: '1W', range: '2y', interval: '1wk', description: 'Weekly · 2 Years' },
  { id: '1M', label: '1M', range: '5y', interval: '1mo', description: 'Monthly · 5 Years' },
];

export interface IndicatorSettings {
  showVolume: boolean;
  showSma1: boolean;
  sma1Period: number;
  showSma2: boolean;
  sma2Period: number;
  showEma1: boolean;
  ema1Period: number;
  showEma2: boolean;
  ema2Period: number;
  showBollinger: boolean;
  bbPeriod: number;
  bbStd: number;
  showRsi: boolean;
  rsiPeriod: number;
  showMacd: boolean;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
}

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  showVolume: true,
  showSma1: true,
  sma1Period: 20,
  showSma2: true,
  sma2Period: 50,
  showEma1: false,
  ema1Period: 9,
  showEma2: false,
  ema2Period: 21,
  showBollinger: false,
  bbPeriod: 20,
  bbStd: 2,
  showRsi: true,
  rsiPeriod: 14,
  showMacd: true,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
};

export interface HorizontalDrawing {
  id: string;
  type: 'hline';
  price: number;
  label?: string;
  color?: string;
}

export interface TrendlinePoint {
  date: string;
  price: number;
  fallbackIndex?: number;
}

export interface TrendlineDrawing {
  id: string;
  type: 'trendline';
  p1: TrendlinePoint;
  p2: TrendlinePoint;
  color?: string;
}

export type ChartDrawing = HorizontalDrawing | TrendlineDrawing;

export interface TerminalPersistedState {
  watchlist: string[];
  activeSymbol: string;
  timeframeId: ChartPresetId;
  chartStyle: ChartStyle;
  indicators: IndicatorSettings;
  drawingsBySymbol: Record<string, ChartDrawing[]>;
  aiPanelOpen: boolean;
  watchlistOpen: boolean;
}

export const TERMINAL_STORAGE_KEY = 'brivs_market_terminal_v1';

export const DEFAULT_WATCHLIST_SYMBOLS = [
  'SPY',
  'QQQ',
  'NVDA',
  'AAPL',
  'TSLA',
  'MSFT',
  'GC=F',
  'BTC-USD',
];

export interface QuickMarketItem {
  symbol: string;
  label: string;
}

export interface QuickMarketCategory {
  id: string;
  label: string;
  items: QuickMarketItem[];
}

export const QUICK_MARKET_CATEGORIES: QuickMarketCategory[] = [
  {
    id: 'stocks',
    label: 'Stocks',
    items: [
      { symbol: 'NVDA', label: 'Nvidia' },
      { symbol: 'AAPL', label: 'Apple' },
      { symbol: 'TSLA', label: 'Tesla' },
      { symbol: 'MSFT', label: 'Microsoft' },
    ],
  },
  {
    id: 'etfs',
    label: 'ETFs',
    items: [
      { symbol: 'SPY', label: 'S&P 500' },
      { symbol: 'QQQ', label: 'Nasdaq 100' },
      { symbol: 'IWM', label: 'Russell 2000' },
      { symbol: 'GLD', label: 'Gold ETF' },
    ],
  },
  {
    id: 'crypto',
    label: 'Crypto',
    items: [
      { symbol: 'BTC-USD', label: 'Bitcoin' },
      { symbol: 'ETH-USD', label: 'Ethereum' },
      { symbol: 'SOL-USD', label: 'Solana' },
      { symbol: 'XRP-USD', label: 'XRP' },
    ],
  },
  {
    id: 'forex',
    label: 'Forex',
    items: [
      { symbol: 'EURUSD=X', label: 'EUR/USD' },
      { symbol: 'GBPUSD=X', label: 'GBP/USD' },
      { symbol: 'USDJPY=X', label: 'USD/JPY' },
      { symbol: 'AUDUSD=X', label: 'AUD/USD' },
    ],
  },
  {
    id: 'indices',
    label: 'Indices',
    items: [
      { symbol: '^GSPC', label: 'S&P 500' },
      { symbol: '^NDX', label: 'Nasdaq' },
      { symbol: '^DJI', label: 'Dow Jones' },
      { symbol: '^VIX', label: 'Volatility' },
    ],
  },
  {
    id: 'futures',
    label: 'Futures',
    items: [
      { symbol: 'GC=F', label: 'Gold' },
      { symbol: 'CL=F', label: 'Crude Oil' },
      { symbol: 'ES=F', label: 'E-Mini S&P' },
      { symbol: 'NQ=F', label: 'E-Mini NQ' },
    ],
  },
];

export type AssetBadgeLabel = 'Crypto' | 'Forex' | 'Index' | 'Futures' | 'Stock / ETF';

export function inferAssetBadge(symbolRaw: string): AssetBadgeLabel {
  const sym = symbolRaw.trim().toUpperCase();
  if (sym.startsWith('^') || sym === 'DX-Y.NYB') return 'Index';
  if (sym.endsWith('=X')) return 'Forex';
  if (sym.endsWith('=F')) return 'Futures';
  if (sym.endsWith('-USD') || sym.endsWith('-USDT') || sym.endsWith('-EUR')) return 'Crypto';
  return 'Stock / ETF';
}

export function normalizeSymbolInput(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return '';
  // Allow slash-separated pairs like EUR/USD or BTC/USD
  const compact = trimmed.replace(/\s+/g, '').replace(/\//g, '');
  const aliases: Record<string, string> = {
    // Metals & commodities
    XAUUSD: 'GC=F',
    GOLD: 'GC=F',
    GC: 'GC=F',
    XAGUSD: 'SI=F',
    SILVER: 'SI=F',
    SI: 'SI=F',
    COPPER: 'HG=F',
    HG: 'HG=F',
    PLATINUM: 'PL=F',
    WTI: 'CL=F',
    OIL: 'CL=F',
    CRUDE: 'CL=F',
    CL: 'CL=F',
    BRENT: 'BZ=F',
    NATGAS: 'NG=F',
    NG: 'NG=F',
    // Index futures
    ES: 'ES=F',
    SPX500: 'ES=F',
    US500: 'ES=F',
    NQ: 'NQ=F',
    NAS100: 'NQ=F',
    US100: 'NQ=F',
    YM: 'YM=F',
    US30: 'YM=F',
    RTY: 'RTY=F',
    US2000: 'RTY=F',
    // Major indices
    SPX: '^GSPC',
    SP500: '^GSPC',
    NDX: '^NDX',
    DJI: '^DJI',
    DOW: '^DJI',
    RUT: '^RUT',
    VIX: '^VIX',
    FTSE: '^FTSE',
    DAX: '^GDAXI',
    NIKKEI: '^N225',
    N225: '^N225',
    HSI: '^HSI',
    DXY: 'DX-Y.NYB',
    // Major forex pairs
    EURUSD: 'EURUSD=X',
    GBPUSD: 'GBPUSD=X',
    USDJPY: 'USDJPY=X',
    AUDUSD: 'AUDUSD=X',
    USDCAD: 'USDCAD=X',
    USDCHF: 'USDCHF=X',
    NZDUSD: 'NZDUSD=X',
    EURGBP: 'EURGBP=X',
    EURJPY: 'EURJPY=X',
    GBPJPY: 'GBPJPY=X',
    EURCHF: 'EURCHF=X',
    USDMXN: 'USDMXN=X',
    USDINR: 'USDINR=X',
    USDCNY: 'USDCNY=X',
    // Major crypto
    BTC: 'BTC-USD',
    BTCUSD: 'BTC-USD',
    ETH: 'ETH-USD',
    ETHUSD: 'ETH-USD',
    SOL: 'SOL-USD',
    SOLUSD: 'SOL-USD',
    DOGE: 'DOGE-USD',
    DOGEUSD: 'DOGE-USD',
    XRP: 'XRP-USD',
    XRPUSD: 'XRP-USD',
    ADA: 'ADA-USD',
    ADAUSD: 'ADA-USD',
    AVAX: 'AVAX-USD',
    AVAXUSD: 'AVAX-USD',
    LINK: 'LINK-USD',
    LINKUSD: 'LINK-USD',
    DOT: 'DOT-USD',
    DOTUSD: 'DOT-USD',
    MATIC: 'MATIC-USD',
    MATICUSD: 'MATIC-USD',
    BNB: 'BNB-USD',
    BNBUSD: 'BNB-USD',
    LTC: 'LTC-USD',
    LTCUSD: 'LTC-USD',
    SUI: 'SUI-USD',
    SUIUSD: 'SUI-USD',
    SHIB: 'SHIB-USD',
    SHIBUSD: 'SHIB-USD',
  };
  return aliases[compact] ?? trimmed.replace(/[^A-Z0-9.=^-]/g, '').slice(0, 18);
}

export function clampPeriod(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function sanitizeIndicatorSettings(raw?: Partial<IndicatorSettings> | null): IndicatorSettings {
  const src = raw ?? {};
  const macdFast = clampPeriod(Number(src.macdFast ?? DEFAULT_INDICATOR_SETTINGS.macdFast), 2, 50, 12);
  const macdSlowRaw = clampPeriod(Number(src.macdSlow ?? DEFAULT_INDICATOR_SETTINGS.macdSlow), 5, 100, 26);
  const macdSlow = Math.max(macdFast + 1, macdSlowRaw);
  return {
    showVolume: typeof src.showVolume === 'boolean' ? src.showVolume : DEFAULT_INDICATOR_SETTINGS.showVolume,
    showSma1: typeof src.showSma1 === 'boolean' ? src.showSma1 : DEFAULT_INDICATOR_SETTINGS.showSma1,
    sma1Period: clampPeriod(Number(src.sma1Period ?? DEFAULT_INDICATOR_SETTINGS.sma1Period), 2, 200, 20),
    showSma2: typeof src.showSma2 === 'boolean' ? src.showSma2 : DEFAULT_INDICATOR_SETTINGS.showSma2,
    sma2Period: clampPeriod(Number(src.sma2Period ?? DEFAULT_INDICATOR_SETTINGS.sma2Period), 2, 300, 50),
    showEma1: typeof src.showEma1 === 'boolean' ? src.showEma1 : DEFAULT_INDICATOR_SETTINGS.showEma1,
    ema1Period: clampPeriod(Number(src.ema1Period ?? DEFAULT_INDICATOR_SETTINGS.ema1Period), 2, 200, 9),
    showEma2: typeof src.showEma2 === 'boolean' ? src.showEma2 : DEFAULT_INDICATOR_SETTINGS.showEma2,
    ema2Period: clampPeriod(Number(src.ema2Period ?? DEFAULT_INDICATOR_SETTINGS.ema2Period), 2, 200, 21),
    showBollinger: typeof src.showBollinger === 'boolean' ? src.showBollinger : DEFAULT_INDICATOR_SETTINGS.showBollinger,
    bbPeriod: clampPeriod(Number(src.bbPeriod ?? DEFAULT_INDICATOR_SETTINGS.bbPeriod), 5, 100, 20),
    bbStd: Number.isFinite(Number(src.bbStd)) ? Math.max(0.5, Math.min(4, Number(src.bbStd))) : 2,
    showRsi: typeof src.showRsi === 'boolean' ? src.showRsi : DEFAULT_INDICATOR_SETTINGS.showRsi,
    rsiPeriod: clampPeriod(Number(src.rsiPeriod ?? DEFAULT_INDICATOR_SETTINGS.rsiPeriod), 2, 50, 14),
    showMacd: typeof src.showMacd === 'boolean' ? src.showMacd : DEFAULT_INDICATOR_SETTINGS.showMacd,
    macdFast,
    macdSlow,
    macdSignal: clampPeriod(Number(src.macdSignal ?? DEFAULT_INDICATOR_SETTINGS.macdSignal), 2, 50, 9),
  };
}

export function calculateCustomMACD(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): {
  macd: (number | null)[];
  signal: (number | null)[];
  hist: (number | null)[];
} {
  const safeFast = clampPeriod(fast, 2, 50, 12);
  const safeSlow = Math.max(safeFast + 1, clampPeriod(slow, 5, 100, 26));
  const safeSig = clampPeriod(signalPeriod, 2, 50, 9);

  const emaFast = calculateEMA(closes, safeFast);
  const emaSlow = calculateEMA(closes, safeSlow);
  const macd: (number | null)[] = closes.map((_, i) => {
    const a = emaFast[i];
    const b = emaSlow[i];
    if (a === null || b === null) return null;
    return Number((a - b).toFixed(4));
  });

  const compactValid = macd.filter((v): v is number => v !== null);
  const compactSignal = calculateEMA(compactValid, safeSig);
  const signal: (number | null)[] = new Array(closes.length).fill(null);
  const hist: (number | null)[] = new Array(closes.length).fill(null);

  let validIdx = 0;
  for (let i = 0; i < closes.length; i++) {
    if (macd[i] !== null) {
      const s = compactSignal[validIdx] ?? null;
      signal[i] = s;
      if (s !== null) {
        hist[i] = Number((macd[i]! - s).toFixed(4));
      }
      validIdx++;
    }
  }
  return { macd, signal, hist };
}

export interface ComputedChartSeries {
  candles: MarketCandle[];
  sma1: (number | null)[];
  sma2: (number | null)[];
  ema1: (number | null)[];
  ema2: (number | null)[];
  bbUpper: (number | null)[];
  bbLower: (number | null)[];
  rsi: (number | null)[];
  macd: (number | null)[];
  macdSignal: (number | null)[];
  macdHist: (number | null)[];
  swingSupport: number[];
  swingResistance: number[];
  avgVolume: number;
}

export function computeChartSeries(
  candles: MarketCandle[],
  settings: IndicatorSettings
): ComputedChartSeries {
  const closes = candles.map((c) => c.close);
  const s = sanitizeIndicatorSettings(settings);
  const bb = calculateBollingerBands(closes, s.bbPeriod, s.bbStd);
  const macdSet = calculateCustomMACD(closes, s.macdFast, s.macdSlow, s.macdSignal);
  const swings = findSwingLevels(candles);
  const totalVol = candles.reduce((sum, c) => sum + (Number.isFinite(c.volume) ? c.volume : 0), 0);

  return {
    candles,
    sma1: calculateSMA(closes, s.sma1Period),
    sma2: calculateSMA(closes, s.sma2Period),
    ema1: calculateEMA(closes, s.ema1Period),
    ema2: calculateEMA(closes, s.ema2Period),
    bbUpper: bb.upper,
    bbLower: bb.lower,
    rsi: calculateRSI(closes, s.rsiPeriod),
    macd: macdSet.macd,
    macdSignal: macdSet.signal,
    macdHist: macdSet.hist,
    swingSupport: swings.support,
    swingResistance: swings.resistance,
    avgVolume: candles.length > 0 ? totalVol / candles.length : 0,
  };
}

export interface ChartViewport {
  startIndex: number;
  visibleCount: number;
}

export function clampViewport(
  totalBars: number,
  desiredStart: number,
  desiredVisible: number,
  minVisible = 12
): ChartViewport {
  if (totalBars <= 0) {
    return { startIndex: 0, visibleCount: 0 };
  }
  const safeMin = Math.min(totalBars, Math.max(4, minVisible));
  const visibleCount = Math.max(safeMin, Math.min(totalBars, Math.round(desiredVisible)));
  const maxStart = Math.max(0, totalBars - visibleCount);
  const startIndex = Math.max(0, Math.min(maxStart, Math.round(desiredStart)));
  return { startIndex, visibleCount };
}

export function zoomViewportAtIndex(
  totalBars: number,
  current: ChartViewport,
  anchorRatio: number,
  zoomFactor: number
): ChartViewport {
  if (totalBars <= 0) return { startIndex: 0, visibleCount: 0 };
  const clampedRatio = Math.max(0, Math.min(1, anchorRatio));
  const anchorBar = current.startIndex + current.visibleCount * clampedRatio;
  const nextVisible = Math.round(current.visibleCount * zoomFactor);
  const clampedVisible = Math.max(Math.min(totalBars, 12), Math.min(totalBars, nextVisible));
  const nextStart = anchorBar - clampedVisible * clampedRatio;
  return clampViewport(totalBars, nextStart, clampedVisible);
}

export function priceToY(
  price: number,
  minPrice: number,
  maxPrice: number,
  topY: number,
  plotHeight: number
): number {
  const span = Math.max(1e-6, maxPrice - minPrice);
  const ratio = (price - minPrice) / span;
  return topY + plotHeight * (1 - ratio);
}

export function yToPrice(
  y: number,
  minPrice: number,
  maxPrice: number,
  topY: number,
  plotHeight: number
): number {
  const safeH = Math.max(1, plotHeight);
  const ratio = 1 - (y - topY) / safeH;
  return minPrice + ratio * (maxPrice - minPrice);
}

export function indexToX(
  indexInView: number,
  visibleCount: number,
  leftX: number,
  plotWidth: number
): number {
  if (visibleCount <= 0) return leftX;
  const step = plotWidth / visibleCount;
  return leftX + step * (indexInView + 0.5);
}

export function xToIndex(
  x: number,
  visibleCount: number,
  leftX: number,
  plotWidth: number
): number {
  if (visibleCount <= 0 || plotWidth <= 0) return 0;
  const raw = Math.floor(((x - leftX) / plotWidth) * visibleCount);
  return Math.max(0, Math.min(visibleCount - 1, raw));
}

export function formatChartPrice(price: number, symbol?: string): string {
  if (!Number.isFinite(price)) return '—';
  if (symbol) {
    const sym = symbol.trim().toUpperCase();
    if (sym.endsWith('=X')) {
      if (sym.includes('JPY')) return price.toFixed(3);
      return Math.abs(price) < 20 ? price.toFixed(4) : price.toFixed(2);
    }
  }
  const abs = Math.abs(price);
  if (abs >= 1000) return price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (abs >= 1) return price.toFixed(2);
  if (abs >= 0.01) return price.toFixed(4);
  return price.toFixed(6);
}

const CURRENCY_PREFIX_MAP: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CAD: 'CA$',
  AUD: 'A$',
  CHF: 'CHF ',
  HKD: 'HK$',
};

export function formatAssetPrice(price: number, symbol: string, currency?: string): string {
  if (!Number.isFinite(price)) return '—';
  const sym = symbol.trim().toUpperCase();
  const badge = inferAssetBadge(sym);
  if (badge === 'Forex') {
    if (sym.includes('JPY')) return price.toFixed(3);
    return Math.abs(price) < 20 ? price.toFixed(4) : price.toFixed(2);
  }
  if (badge === 'Index') {
    return formatChartPrice(price);
  }
  const ccy = (currency || 'USD').toUpperCase();
  const prefix = CURRENCY_PREFIX_MAP[ccy] ?? (ccy && ccy !== 'USD' ? `${ccy} ` : '$');
  return `${prefix}${formatChartPrice(price)}`;
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

export function buildStructuredChartContext(params: {
  symbol: string;
  timeframeLabel: string;
  chartStyle: ChartStyle;
  series: ComputedChartSeries;
  settings: IndicatorSettings;
  viewport: ChartViewport;
  drawings: ChartDrawing[];
}) {
  const { symbol, timeframeLabel, chartStyle, series, settings, viewport, drawings } = params;
  const candles = series.candles;
  const start = Math.max(0, viewport.startIndex);
  const end = Math.min(candles.length, start + Math.max(1, viewport.visibleCount));
  const visible = candles.slice(start, end);
  const lastIdx = Math.max(0, end - 1);
  const firstVis = visible[0];
  const lastVis = visible[visible.length - 1];

  const latestValues: Record<string, number | string | null> = {
    close: lastVis?.close ?? null,
    open: lastVis?.open ?? null,
    high: lastVis?.high ?? null,
    low: lastVis?.low ?? null,
    volume: lastVis?.volume ?? null,
    volumeVsAvg:
      series.avgVolume > 0 && lastVis ? Number((lastVis.volume / series.avgVolume).toFixed(2)) : null,
  };

  if (settings.showSma1) latestValues[`SMA_${settings.sma1Period}`] = series.sma1[lastIdx] ?? null;
  if (settings.showSma2) latestValues[`SMA_${settings.sma2Period}`] = series.sma2[lastIdx] ?? null;
  if (settings.showEma1) latestValues[`EMA_${settings.ema1Period}`] = series.ema1[lastIdx] ?? null;
  if (settings.showEma2) latestValues[`EMA_${settings.ema2Period}`] = series.ema2[lastIdx] ?? null;
  if (settings.showBollinger) {
    latestValues[`BB_Upper_${settings.bbPeriod}`] = series.bbUpper[lastIdx] ?? null;
    latestValues[`BB_Lower_${settings.bbPeriod}`] = series.bbLower[lastIdx] ?? null;
  }
  if (settings.showRsi) latestValues[`RSI_${settings.rsiPeriod}`] = series.rsi[lastIdx] ?? null;
  if (settings.showMacd) {
    latestValues[`MACD_${settings.macdFast}_${settings.macdSlow}`] = series.macd[lastIdx] ?? null;
    latestValues[`MACD_Signal_${settings.macdSignal}`] = series.macdSignal[lastIdx] ?? null;
    latestValues.MACD_Hist = series.macdHist[lastIdx] ?? null;
  }

  return {
    symbol,
    timeframe: timeframeLabel,
    chartStyle,
    dateRange: {
      start: firstVis?.date ?? '',
      end: lastVis?.date ?? '',
      barCount: visible.length,
    },
    indicators: {
      volume: settings.showVolume,
      sma1: settings.showSma1 ? settings.sma1Period : null,
      sma2: settings.showSma2 ? settings.sma2Period : null,
      ema1: settings.showEma1 ? settings.ema1Period : null,
      ema2: settings.showEma2 ? settings.ema2Period : null,
      bollinger: settings.showBollinger ? { period: settings.bbPeriod, std: settings.bbStd } : null,
      rsi: settings.showRsi ? settings.rsiPeriod : null,
      macd: settings.showMacd
        ? { fast: settings.macdFast, slow: settings.macdSlow, signal: settings.macdSignal }
        : null,
    },
    latestValues,
    recentCandles: visible.slice(-60),
    swingSupport: series.swingSupport,
    swingResistance: series.swingResistance,
    drawings,
  };
}

export function buildLocalChartFallbackAnalysis(params: {
  symbol: string;
  timeframeLabel: string;
  series: ComputedChartSeries;
  settings: IndicatorSettings;
  preset: 'explain_move' | 'compare_timeframes' | 'summarize_trend' | 'key_levels' | 'custom';
  compareRows?: Array<{
    label: string;
    latestClose: number;
    periodChangePct: number;
    rsi14: number | null;
    trendContext: string;
  }>;
}): string {
  const { symbol, timeframeLabel, series, settings, preset, compareRows } = params;
  const candles = series.candles;
  if (candles.length === 0) return 'Load a chart symbol first to inspect live metrics.';
  const lastIdx = candles.length - 1;
  const last = candles[lastIdx];
  const prev = candles[Math.max(0, lastIdx - 1)];
  const first = candles[0];
  const movePct = (((last.close - prev.close) / Math.max(0.0001, prev.close)) * 100).toFixed(2);
  const periodPct = (((last.close - first.close) / Math.max(0.0001, first.close)) * 100).toFixed(2);
  const highBar = candles.reduce((best, c) => (c.high > best.high ? c : best), candles[0]);
  const lowBar = candles.reduce((best, c) => (c.low < best.low ? c : best), candles[0]);
  const volRatio = series.avgVolume > 0 ? (last.volume / series.avgVolume).toFixed(2) : '1.00';

  const sma1 = series.sma1[lastIdx];
  const sma2 = series.sma2[lastIdx];
  const rsi = series.rsi[lastIdx];
  const macd = series.macd[lastIdx];
  const macdSig = series.macdSignal[lastIdx];

  const trendLine =
    sma1 !== null && sma2 !== null
      ? last.close > sma1 && sma1 > sma2
        ? `Bullish alignment (price above SMA ${settings.sma1Period} and SMA ${settings.sma2Period})`
        : last.close < sma1 && sma1 < sma2
        ? `Bearish alignment (price below SMA ${settings.sma1Period} and SMA ${settings.sma2Period})`
        : `Mixed / transitioning structure around SMA ${settings.sma1Period} ($${formatChartPrice(sma1)}) and SMA ${settings.sma2Period} ($${formatChartPrice(sma2)})`
      : sma1 !== null
      ? `${last.close >= sma1 ? 'Above' : 'Below'} SMA ${settings.sma1Period} ($${formatChartPrice(sma1)})`
      : 'Short sample — add more bars for moving-average regime';

  const allLevels = [...series.swingSupport, ...series.swingResistance]
    .filter((v) => Number.isFinite(v) && v > 0 && Math.abs(v - last.close) / last.close >= 0.0025)
    .sort((a, b) => a - b);
  const dedupedLevels: number[] = [];
  for (const v of allLevels) {
    if (dedupedLevels.length === 0 || Math.abs(v - dedupedLevels[dedupedLevels.length - 1]) / last.close >= 0.005) {
      dedupedLevels.push(v);
    }
  }
  const supLevels = dedupedLevels.filter((v) => v < last.close).slice(-3).reverse();
  const resLevels = dedupedLevels.filter((v) => v > last.close).slice(0, 3);

  const supText =
    supLevels.length > 0
      ? supLevels.map((v) => `$${formatChartPrice(v)}`).join(', ')
      : `$${formatChartPrice(lowBar.low)}`;
  const resText =
    resLevels.length > 0
      ? resLevels.map((v) => `$${formatChartPrice(v)}`).join(', ')
      : `$${formatChartPrice(highBar.high)}`;

  if (preset === 'compare_timeframes' && compareRows && compareRows.length > 0) {
    return [
      `### ${symbol} Multi-Timeframe Snapshot`,
      ...compareRows.map(
        (r) =>
          `- **${r.label}**: $${formatChartPrice(r.latestClose)} (${r.periodChangePct >= 0 ? '+' : ''}${r.periodChangePct.toFixed(2)}%) · RSI ${r.rsi14 !== null ? r.rsi14.toFixed(1) : '—'} · ${r.trendContext}`
      ),
      '',
      `**Key takeaway:** Watch whether lower-timeframe momentum aligns with the **${timeframeLabel}** close at **$${formatChartPrice(last.close)}**.`,
    ].join('\n');
  }

  return [
    `### ${symbol} (${timeframeLabel}) · Instant Quantitative Readout`,
    `*(AI prose service is momentarily busy — computed directly from your live chart candles.)*`,
    '',
    `- **Latest bar (${last.date}):** Close **$${formatChartPrice(last.close)}** (${Number(movePct) >= 0 ? '+' : ''}${movePct}% vs prior bar) · Range **$${formatChartPrice(last.low)} – $${formatChartPrice(last.high)}** · Volume **${formatCompactVolume(last.volume)}** (${volRatio}x avg)`,
    `- **Period range (${first.date} → ${last.date}):** ${Number(periodPct) >= 0 ? '+' : ''}${periodPct}% · Low **$${formatChartPrice(lowBar.low)}** (${lowBar.date}) · High **$${formatChartPrice(highBar.high)}** (${highBar.date})`,
    `- **Trend & MAs:** ${trendLine}`,
    `- **Momentum:** RSI(${settings.rsiPeriod}) **${rsi !== null ? rsi.toFixed(1) : '—'}** · MACD **${macd !== null ? macd.toFixed(3) : '—'}** vs Signal **${macdSig !== null ? macdSig.toFixed(3) : '—'}**`,
    `- **Key Support:** ${supText}`,
    `- **Key Resistance:** ${resText}`,
  ].join('\n');
}

export function getDefaultTerminalState(): TerminalPersistedState {
  return {
    watchlist: [...DEFAULT_WATCHLIST_SYMBOLS],
    activeSymbol: 'SPY',
    timeframeId: '1D',
    chartStyle: 'candles',
    indicators: { ...DEFAULT_INDICATOR_SETTINGS },
    drawingsBySymbol: {},
    aiPanelOpen: true,
    watchlistOpen: true,
  };
}

export function parseTerminalState(rawJson: string | null): TerminalPersistedState {
  const defaults = getDefaultTerminalState();
  if (!rawJson) return defaults;
  try {
    const parsed = JSON.parse(rawJson) as Partial<TerminalPersistedState>;
    const validPresets = new Set<ChartPresetId>(['5m', '15m', '1H', '1D', '1W', '1M']);
    const watchlist = Array.isArray(parsed.watchlist)
      ? Array.from(
          new Set(
            parsed.watchlist
              .map((s) => normalizeSymbolInput(String(s || '')))
              .filter((s) => s.length > 0)
          )
        ).slice(0, 30)
      : defaults.watchlist;
    const drawingsBySymbol: Record<string, ChartDrawing[]> = {};
    if (parsed.drawingsBySymbol && typeof parsed.drawingsBySymbol === 'object') {
      for (const [sym, list] of Object.entries(parsed.drawingsBySymbol)) {
        if (!Array.isArray(list)) continue;
        drawingsBySymbol[sym.toUpperCase()] = list.filter((d): d is ChartDrawing => {
          if (!d || typeof d !== 'object') return false;
          if ((d as ChartDrawing).type === 'hline') {
            return Number.isFinite((d as HorizontalDrawing).price);
          }
          if ((d as ChartDrawing).type === 'trendline') {
            const t = d as TrendlineDrawing;
            return (
              t.p1 &&
              t.p2 &&
              typeof t.p1.date === 'string' &&
              Number.isFinite(t.p1.price) &&
              typeof t.p2.date === 'string' &&
              Number.isFinite(t.p2.price)
            );
          }
          return false;
        });
      }
    }
    return {
      watchlist: watchlist.length > 0 ? watchlist : defaults.watchlist,
      activeSymbol: normalizeSymbolInput(String(parsed.activeSymbol || defaults.activeSymbol)) || defaults.activeSymbol,
      timeframeId: validPresets.has(parsed.timeframeId as ChartPresetId)
        ? (parsed.timeframeId as ChartPresetId)
        : defaults.timeframeId,
      chartStyle: parsed.chartStyle === 'line' ? 'line' : 'candles',
      indicators: sanitizeIndicatorSettings(parsed.indicators),
      drawingsBySymbol,
      aiPanelOpen: typeof parsed.aiPanelOpen === 'boolean' ? parsed.aiPanelOpen : defaults.aiPanelOpen,
      watchlistOpen: typeof parsed.watchlistOpen === 'boolean' ? parsed.watchlistOpen : defaults.watchlistOpen,
    };
  } catch {
    return defaults;
  }
}

export function loadTerminalState(): TerminalPersistedState {
  if (typeof window === 'undefined') return getDefaultTerminalState();
  try {
    return parseTerminalState(window.localStorage.getItem(TERMINAL_STORAGE_KEY));
  } catch {
    return getDefaultTerminalState();
  }
}

export function saveTerminalState(state: TerminalPersistedState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TERMINAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
