import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMarketData,
  calculateATR,
  calculateJournalStats,
  calculatePaperTradePnl,
  calculateRSI,
  calculateSMA,
  exportTradesToCsv,
  parseMarketCsv,
  SAMPLE_MARKET_CSV,
} from './tradingEngine';

test('parseMarketCsv parses sample dataset in chronological order', () => {
  const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
  assert.equal(candles.length, 65);
  assert.equal(candles[0].date, '2026-09-14');
  assert.equal(candles[64].date, '2026-12-14');
  assert.equal(candles[64].close, 210.8);
});

test('parseMarketCsv reverses descending CSV dates to chronological order', () => {
  const descending = `Date,Open,High,Low,Close,Volume
2026-12-05,105,107,104,106,1000
2026-12-04,104,106,103,105,1000
2026-12-03,103,105,102,104,1000
2026-12-02,102,104,101,103,1000
2026-12-01,101,103,100,102,1000`;
  const candles = parseMarketCsv(descending);
  assert.equal(candles[0].date, '2026-12-01');
  assert.equal(candles[4].date, '2026-12-05');
});

test('calculateSMA computes exact moving averages', () => {
  const sma = calculateSMA([10, 20, 30, 40, 50], 3);
  assert.deepEqual(sma, [null, null, 20, 30, 40]);
});

test('calculateRSI stays bounded between 0 and 100 and reflects strong uptrend', () => {
  const rising = Array.from({ length: 20 }, (_, i) => 100 + i * 2);
  const rsi = calculateRSI(rising, 14);
  assert.equal(rsi[13], null);
  assert.equal(rsi[14], 100);
});

test('calculateATR computes positive volatility measure', () => {
  const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
  const atr = calculateATR(candles, 14);
  assert.equal(atr[13], null);
  assert.ok(atr[14] !== null && atr[14] > 0);
});

test('analyzeMarketData produces complete metrics for sample dataset', () => {
  const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
  const summary = analyzeMarketData(candles, 'SAMPLE');
  assert.equal(summary.barCount, 65);
  assert.ok(summary.sma20 !== null);
  assert.ok(summary.sma50 !== null);
  assert.ok(summary.rsi14 !== null && summary.rsi14 > 50);
  assert.ok(summary.periodChangePct > 0);
  assert.ok(summary.volumeRatio > 1);
});

test('calculatePaperTradePnl handles Long and Short trades accurately', () => {
  assert.equal(
    calculatePaperTradePnl({ direction: 'Long', entryPrice: 100, exitPrice: 112.5, quantity: 10 }),
    125
  );
  assert.equal(
    calculatePaperTradePnl({ direction: 'Short', entryPrice: 200, exitPrice: 192, quantity: 5 }),
    40
  );
  assert.equal(
    calculatePaperTradePnl({ direction: 'Long', entryPrice: 150, exitPrice: 145, quantity: 4 }),
    -20
  );
});

test('calculateJournalStats and exportTradesToCsv compute metrics and escape fields', () => {
  const trades = [
    {
      id: '1',
      symbol: 'AAPL',
      direction: 'Long' as const,
      entryPrice: 185,
      exitPrice: 192,
      quantity: 10,
      pnl: 70,
      setup: 'Pullback, 20 SMA',
      notes: 'Clean entry',
      tradeDate: '2026-12-10',
    },
    {
      id: '2',
      symbol: 'NVDA',
      direction: 'Short' as const,
      entryPrice: 140,
      exitPrice: 142,
      quantity: 10,
      pnl: -20,
      setup: 'Failed breakout',
      notes: 'Stopped out',
      tradeDate: '2026-12-11',
    },
  ];
  const stats = calculateJournalStats(trades);
  assert.equal(stats.totalTrades, 2);
  assert.equal(stats.winCount, 1);
  assert.equal(stats.lossCount, 1);
  assert.equal(stats.winRatePct, 50);
  assert.equal(stats.totalPnl, 50);
  assert.equal(stats.avgPnl, 25);

  const csv = exportTradesToCsv(trades);
  assert.ok(csv.includes('"Pullback, 20 SMA"'));
  assert.ok(csv.includes('70.00'));
});
