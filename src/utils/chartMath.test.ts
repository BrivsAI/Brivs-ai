import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLocalChartFallbackAnalysis,
  buildStructuredChartContext,
  calculateCustomMACD,
  clampViewport,
  computeChartSeries,
  DEFAULT_INDICATOR_SETTINGS,
  formatAssetPrice,
  indexToX,
  inferAssetBadge,
  normalizeSymbolInput,
  parseTerminalState,
  priceToY,
  QUICK_MARKET_CATEGORIES,
  sanitizeIndicatorSettings,
  xToIndex,
  yToPrice,
  zoomViewportAtIndex,
} from './chartMath';
import { parseMarketCsv, SAMPLE_MARKET_CSV } from './tradingEngine';

const sampleCandles = parseMarketCsv(SAMPLE_MARKET_CSV);

test('normalizeSymbolInput maps trading aliases to Yahoo symbols', () => {
  assert.equal(normalizeSymbolInput('xauusd'), 'GC=F');
  assert.equal(normalizeSymbolInput('GOLD'), 'GC=F');
  assert.equal(normalizeSymbolInput('btc'), 'BTC-USD');
  assert.equal(normalizeSymbolInput('doge'), 'DOGE-USD');
  assert.equal(normalizeSymbolInput('xrp/usd'), 'XRP-USD');
  assert.equal(normalizeSymbolInput('eurusd'), 'EURUSD=X');
  assert.equal(normalizeSymbolInput('EUR/USD'), 'EURUSD=X');
  assert.equal(normalizeSymbolInput('usdjpy'), 'USDJPY=X');
  assert.equal(normalizeSymbolInput('es'), 'ES=F');
  assert.equal(normalizeSymbolInput('nq'), 'NQ=F');
  assert.equal(normalizeSymbolInput('ng'), 'NG=F');
  assert.equal(normalizeSymbolInput('spx'), '^GSPC');
  assert.equal(normalizeSymbolInput('dow'), '^DJI');
  assert.equal(normalizeSymbolInput('SAP.DE'), 'SAP.DE');
  assert.equal(normalizeSymbolInput('nvda'), 'NVDA');
});

test('inferAssetBadge, formatAssetPrice, and QUICK_MARKET_CATEGORIES cover global assets', () => {
  assert.equal(inferAssetBadge('SPY'), 'Stock / ETF');
  assert.equal(inferAssetBadge('BTC-USD'), 'Crypto');
  assert.equal(inferAssetBadge('EURUSD=X'), 'Forex');
  assert.equal(inferAssetBadge('^GSPC'), 'Index');
  assert.equal(inferAssetBadge('GC=F'), 'Futures');

  assert.equal(formatAssetPrice(1.08426, 'EURUSD=X'), '1.0843');
  assert.equal(formatAssetPrice(154.3219, 'USDJPY=X'), '154.322');
  assert.equal(formatAssetPrice(5892.45, '^GSPC'), '5,892.45');
  assert.equal(formatAssetPrice(142.5, 'NVDA', 'USD'), '$142.50');
  assert.equal(formatAssetPrice(210.2, 'SAP.DE', 'EUR'), '€210.20');
  assert.ok(QUICK_MARKET_CATEGORIES.length >= 6);
});

test('sanitizeIndicatorSettings enforces valid MACD fast/slow order and clamps periods', () => {
  const s = sanitizeIndicatorSettings({
    sma1Period: 1,
    sma2Period: 999,
    macdFast: 20,
    macdSlow: 10,
    rsiPeriod: 100,
  });
  assert.equal(s.sma1Period, 2);
  assert.equal(s.sma2Period, 300);
  assert.equal(s.macdFast, 20);
  assert.ok(s.macdSlow > s.macdFast);
  assert.equal(s.rsiPeriod, 50);
});

test('computeChartSeries calculates adjustable SMA, EMA, RSI, and custom MACD from candles', () => {
  const settings = {
    ...DEFAULT_INDICATOR_SETTINGS,
    sma1Period: 10,
    sma2Period: 30,
    ema1Period: 5,
    rsiPeriod: 10,
    macdFast: 8,
    macdSlow: 17,
    macdSignal: 6,
  };
  const series = computeChartSeries(sampleCandles, settings);
  assert.equal(series.sma1.length, sampleCandles.length);
  assert.equal(series.sma1[8], null);
  assert.notEqual(series.sma1[9], null);
  assert.notEqual(series.rsi[sampleCandles.length - 1], null);
  const customMacd = calculateCustomMACD(sampleCandles.map((c) => c.close), 8, 17, 6);
  assert.equal(series.macd[series.macd.length - 1], customMacd.macd[customMacd.macd.length - 1]);
  assert.ok(series.avgVolume > 0);
});

test('clampViewport and zoomViewportAtIndex maintain valid bounds', () => {
  const vp = clampViewport(65, -20, 40);
  assert.equal(vp.startIndex, 0);
  assert.equal(vp.visibleCount, 40);

  const vpEnd = clampViewport(65, 50, 30);
  assert.equal(vpEnd.startIndex, 35);
  assert.equal(vpEnd.visibleCount, 30);

  const zoomedIn = zoomViewportAtIndex(65, { startIndex: 0, visibleCount: 65 }, 0.5, 0.5);
  assert.ok(zoomedIn.visibleCount < 65);
  assert.ok(zoomedIn.visibleCount >= 12);
});

test('priceToY/yToPrice and indexToX/xToIndex round-trip accurately', () => {
  const y = priceToY(195, 170, 220, 20, 300);
  const backPrice = yToPrice(y, 170, 220, 20, 300);
  assert.ok(Math.abs(backPrice - 195) < 0.001);

  const x = indexToX(12, 40, 10, 800);
  const backIdx = xToIndex(x, 40, 10, 800);
  assert.equal(backIdx, 12);
});

test('buildStructuredChartContext and fallback analysis include exact displayed readings', () => {
  const series = computeChartSeries(sampleCandles, DEFAULT_INDICATOR_SETTINGS);
  const ctx = buildStructuredChartContext({
    symbol: 'AAPL',
    timeframeLabel: '1D',
    chartStyle: 'candles',
    series,
    settings: DEFAULT_INDICATOR_SETTINGS,
    viewport: { startIndex: 0, visibleCount: sampleCandles.length },
    drawings: [{ id: 'd1', type: 'hline', price: 200, label: 'Psych Level' }],
  });
  assert.equal(ctx.symbol, 'AAPL');
  assert.equal(ctx.dateRange.barCount, sampleCandles.length);
  assert.equal(ctx.drawings.length, 1);
  assert.equal(ctx.latestValues.close, sampleCandles[sampleCandles.length - 1].close);

  const localBrief = buildLocalChartFallbackAnalysis({
    symbol: 'AAPL',
    timeframeLabel: '1D',
    series,
    settings: DEFAULT_INDICATOR_SETTINGS,
    preset: 'summarize_trend',
  });
  assert.ok(localBrief.includes('AAPL'));
  assert.ok(localBrief.includes('210.80'));
});

test('parseTerminalState recovers gracefully from bad JSON and filters invalid drawings', () => {
  const fallback = parseTerminalState('{broken');
  assert.ok(fallback.watchlist.includes('SPY'));

  const valid = parseTerminalState(
    JSON.stringify({
      watchlist: ['xauusd', 'spy', 'SPY'],
      activeSymbol: 'btc',
      timeframeId: '1W',
      chartStyle: 'line',
      indicators: { showMacd: false, sma1Period: 15 },
      drawingsBySymbol: {
        'BTC-USD': [
          { id: 'h1', type: 'hline', price: 95000 },
          { id: 'bad', type: 'hline', price: 'nope' },
        ],
      },
    })
  );
  assert.deepEqual(valid.watchlist, ['GC=F', 'SPY']);
  assert.equal(valid.activeSymbol, 'BTC-USD');
  assert.equal(valid.timeframeId, '1W');
  assert.equal(valid.chartStyle, 'line');
  assert.equal(valid.indicators.showMacd, false);
  assert.equal(valid.indicators.sma1Period, 15);
  assert.equal(valid.drawingsBySymbol['BTC-USD'].length, 1);
});
