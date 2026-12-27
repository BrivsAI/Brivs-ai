import type { StructuredChartPayload } from '../components/StructuredChartCard';

export const SAMPLE_DEMO_SYMBOL = 'SPY';

export const SAMPLE_DEMO_ANALYSIS: StructuredChartPayload = {
  symbol: 'SPY',
  timeframe: '1D',
  bias: 'bullish',
  summary:
    'Price reclaimed the 20-day moving average with higher lows and steady bid volume, favoring a continuation test of recent swing resistance as long as pullback lows hold.',
  keyLevels: [
    { type: 'resistance', price: 746.50, basis: 'Prior swing high supply zone' },
    { type: 'resistance', price: 752.20, basis: 'Upper channel extension' },
    { type: 'support', price: 734.80, basis: 'Reclaimed pivot / intraday shelf' },
    { type: 'support', price: 722.45, basis: '20-day moving average trend floor' },
  ],
  evidence: [
    'Higher-low structure intact above the rising 20-day moving average.',
    'RSI(14) hovering in the mid-50s signals constructive momentum without overbought exhaustion.',
    'Up-day volume expanded relative to the prior pullback session.',
  ],
  invalidation:
    'A decisive daily close below $722.45 weakens the bullish thesis and shifts focus toward neutral/range-bound price action.',
  risks: [
    'Macro catalysts (CPI, FOMC, Treasury auctions) can trigger sharp overnight gaps past technical levels.',
    'Failed breakouts near $746.50 often retest the $734.80 shelf quickly.',
  ],
  confidence: {
    level: 'medium',
    reason: 'Trend and momentum align upward, though price sits close to overhead supply.',
  },
  source: 'ai',
};
