export type TradingViewTimeframe = '5' | '15' | '60' | '240' | 'D' | 'W' | 'M';

export interface TradingViewMappedSymbol {
  input: string;
  tvSymbol: string;
  interval: TradingViewTimeframe;
  chartUrl: string;
  symbolPageUrl: string;
}

const EXACT_SYMBOL_MAP: Record<string, string> = {
  // Major ETFs & indices
  SPY: 'AMEX:SPY',
  QQQ: 'NASDAQ:QQQ',
  IWM: 'AMEX:IWM',
  DIA: 'AMEX:DIA',
  GLD: 'AMEX:GLD',
  SLV: 'AMEX:SLV',
  TLT: 'NASDAQ:TLT',
  VOO: 'AMEX:VOO',
  VTI: 'AMEX:VTI',
  '^GSPC': 'SP:SPX',
  SPX: 'SP:SPX',
  '^IXIC': 'NASDAQ:IXIC',
  IXIC: 'NASDAQ:IXIC',
  '^DJI': 'DJ:DJI',
  DJI: 'DJ:DJI',
  '^VIX': 'TVC:VIX',
  VIX: 'TVC:VIX',
  'DX-Y.NYB': 'TVC:DXY',
  DXY: 'TVC:DXY',
  // Mega-cap tech shortcuts
  AAPL: 'NASDAQ:AAPL',
  NVDA: 'NASDAQ:NVDA',
  MSFT: 'NASDAQ:MSFT',
  TSLA: 'NASDAQ:TSLA',
  AMZN: 'NASDAQ:AMZN',
  META: 'NASDAQ:META',
  GOOGL: 'NASDAQ:GOOGL',
  AMD: 'NASDAQ:AMD',
  NFLX: 'NASDAQ:NFLX',
  COIN: 'NASDAQ:COIN',
  // Futures
  'ES=F': 'CME_MINI:ES1!',
  'NQ=F': 'CME_MINI:NQ1!',
  'YM=F': 'CBOT_MINI:YM1!',
  'RTY=F': 'CME_MINI:RTY1!',
  'GC=F': 'COMEX:GC1!',
  'SI=F': 'COMEX:SI1!',
  'CL=F': 'NYMEX:CL1!',
  'NG=F': 'NYMEX:NG1!',
};

const TIMEFRAME_MAP: Record<string, TradingViewTimeframe> = {
  '5M': '5',
  '5': '5',
  '15M': '15',
  '15': '15',
  '1H': '60',
  '60': '60',
  '4H': '240',
  '240': '240',
  '1D': 'D',
  D: 'D',
  '1W': 'W',
  W: 'W',
  '1M': 'M',
  M: 'M',
};

export function mapToTradingViewSymbol(rawSymbol: string): string {
  const cleaned = rawSymbol.trim().toUpperCase();
  if (!cleaned) return 'AMEX:SPY';

  // Already contains an explicit TradingView exchange prefix
  if (cleaned.includes(':')) {
    return cleaned.replace(/\s+/g, '');
  }

  if (EXACT_SYMBOL_MAP[cleaned]) {
    return EXACT_SYMBOL_MAP[cleaned];
  }

  // Yahoo-style FX pairs (e.g., EURUSD=X -> FX:EURUSD)
  const fxMatch = cleaned.match(/^([A-Z]{6})=X$/);
  if (fxMatch) {
    return `FX:${fxMatch[1]}`;
  }

  // Yahoo-style Crypto pairs (e.g., BTC-USD -> BINANCE:BTCUSDT)
  const cryptoMatch = cleaned.match(/^([A-Z0-9]{2,10})-USD$/);
  if (cryptoMatch) {
    return `BINANCE:${cryptoMatch[1]}USDT`;
  }

  return cleaned.replace(/[^A-Z0-9._!-]/g, '') || 'AMEX:SPY';
}

export function mapToTradingViewInterval(rawTimeframe?: string): TradingViewTimeframe {
  if (!rawTimeframe) return 'D';
  const key = rawTimeframe.trim().toUpperCase();
  return TIMEFRAME_MAP[key] ?? 'D';
}

export function buildTradingViewUrls(
  rawSymbol: string,
  rawTimeframe = '1D'
): TradingViewMappedSymbol {
  const input = rawSymbol.trim().toUpperCase() || 'SPY';
  const tvSymbol = mapToTradingViewSymbol(input);
  const interval = mapToTradingViewInterval(rawTimeframe);
  const chartUrl = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}&interval=${encodeURIComponent(interval)}`;
  const slug = tvSymbol.replace(':', '-');
  const symbolPageUrl = `https://www.tradingview.com/symbols/${encodeURIComponent(slug)}/`;

  return {
    input,
    tvSymbol,
    interval,
    chartUrl,
    symbolPageUrl,
  };
}

export function buildTradingViewAlertPayload(opts: {
  symbol: string;
  timeframe: string;
  event: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  note?: string;
}): string {
  const tvSymbol = mapToTradingViewSymbol(opts.symbol);
  const payload: Record<string, string> = {
    source: 'tradingview',
    symbol: '{{ticker}}',
    exchangeSymbol: tvSymbol,
    interval: opts.timeframe || '{{interval}}',
    price: '{{close}}',
    volume: '{{volume}}',
    event: opts.event.trim() || 'Setup triggered',
    bias: opts.bias,
    triggeredAt: '{{timenow}}',
  };
  if (opts.note?.trim()) {
    payload.note = opts.note.trim().slice(0, 160);
  }
  return JSON.stringify(payload, null, 2);
}

export const TRADINGVIEW_QUICK_LINKS = [
  {
    id: 'tv-charts',
    title: 'Supercharts',
    description: 'Open full multi-chart workspace on TradingView',
    url: 'https://www.tradingview.com/chart/',
  },
  {
    id: 'tv-screener',
    title: 'Stock Screener',
    description: 'Filter global equities by volume, trend, and earnings',
    url: 'https://www.tradingview.com/screener/',
  },
  {
    id: 'tv-crypto',
    title: 'Crypto Screener',
    description: 'Track perpetuals, spot momentum, and relative strength',
    url: 'https://www.tradingview.com/crypto-screener/',
  },
  {
    id: 'tv-calendar',
    title: 'Economic Calendar',
    description: 'Check CPI, FOMC, jobs, and central bank release times',
    url: 'https://www.tradingview.com/economic-calendar/',
  },
] as const;

export const TRADINGVIEW_QUICK_SYMBOLS = [
  { label: 'SPY', symbol: 'SPY', group: 'ETF' },
  { label: 'QQQ', symbol: 'QQQ', group: 'ETF' },
  { label: 'NVDA', symbol: 'NVDA', group: 'Stock' },
  { label: 'AAPL', symbol: 'AAPL', group: 'Stock' },
  { label: 'TSLA', symbol: 'TSLA', group: 'Stock' },
  { label: 'BTC', symbol: 'BTC-USD', group: 'Crypto' },
  { label: 'ETH', symbol: 'ETH-USD', group: 'Crypto' },
  { label: 'EUR/USD', symbol: 'EURUSD=X', group: 'FX' },
  { label: 'Gold', symbol: 'GC=F', group: 'Futures' },
  { label: 'ES', symbol: 'ES=F', group: 'Futures' },
] as const;
