import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMarketData,
  calculateATR,
  calculateEMA,
  calculateJournalStats,
  calculatePaperTradePnl,
  calculatePositionSize,
  calculateRSI,
  calculateSMA,
  computeOptionsPayoff,
  exportTradesToCsv,
  parseMarketCsv,
  runStrategyBacktest,
  SAMPLE_MARKET_CSV,
  simulateMonteCarloEquity,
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
  assert.equal(stats.profitFactor, 3.5);
  assert.equal(stats.maxDrawdown, 20);
  assert.equal(stats.bySetup.length, 2);
});

test('calculateEMA computes exponential smoothing accurately', () => {
  const ema = calculateEMA([10, 12, 14, 16, 18], 3);
  assert.equal(ema[0], null);
  assert.equal(ema[1], null);
  assert.equal(ema[2], 12);
  assert.equal(ema[3], 14);
  assert.equal(ema[4], 16);
});

test('calculatePositionSize enforces stop placement and computes R:R cleanly', () => {
  const invalidLong = calculatePositionSize({
    accountSize: 10000,
    riskPct: 1,
    entryPrice: 100,
    stopLoss: 102,
    targetPrice: 110,
    direction: 'Long',
  });
  assert.equal(invalidLong.valid, false);

  const validShort = calculatePositionSize({
    accountSize: 10000,
    riskPct: 1,
    entryPrice: 100,
    stopLoss: 105,
    targetPrice: 85,
    direction: 'Short',
  });
  assert.equal(validShort.valid, true);
  assert.equal(validShort.riskDollars, 100);
  assert.equal(validShort.shares, 20);
  assert.equal(validShort.riskRewardRatio, 3);
  assert.equal(validShort.breakevenWinRatePct, 25);
});

test('runStrategyBacktest simulates trades and equity curve on sample CSV', () => {
  const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
  const smaRes = runStrategyBacktest(candles, {
    strategy: 'sma-cross',
    initialCapital: 10000,
    stopAtrMult: 1.5,
    takeProfitR: 2,
  });
  assert.equal(smaRes.equityCurve.length, candles.length - 1);
  assert.ok(smaRes.endingEquity > 0);
  assert.ok(smaRes.tradeCount >= 1);

  const emaRes = runStrategyBacktest(candles, {
    strategy: 'ema-pullback',
    initialCapital: 10000,
    stopAtrMult: 1.5,
    takeProfitR: 2,
  });
  assert.equal(emaRes.equityCurve.length, candles.length - 1);
  assert.ok(emaRes.endingEquity > 0);

  const bbRes = runStrategyBacktest(candles, {
    strategy: 'bb-breakout',
    initialCapital: 10000,
    stopAtrMult: 1.5,
    takeProfitR: 2,
  });
  assert.equal(bbRes.equityCurve.length, candles.length - 1);
  assert.ok(bbRes.endingEquity > 0);
});

test('computeOptionsPayoff evaluates bull call spread bounds and breakeven accurately', () => {
  const res = computeOptionsPayoff(100, [
    { type: 'call', side: 'long', strike: 100, premium: 4, contracts: 1 },
    { type: 'call', side: 'short', strike: 110, premium: 1.5, contracts: 1 },
  ]);
  assert.equal(res.netCashFlow, -250);
  assert.equal(res.maxLoss, -250);
  assert.equal(res.maxProfit, 750);
  assert.equal(res.breakevens.length, 1);
  assert.ok(Math.abs(res.breakevens[0] - 102.5) < 0.35);
});

test('simulateMonteCarloEquity computes positive expectancy, half-Kelly, and simulation paths', () => {
  const sim = simulateMonteCarloEquity({
    startingCapital: 25000,
    winRatePct: 52,
    avgWinR: 2.0,
    avgLossR: 1.0,
    riskPerTradePct: 1.0,
    tradesCount: 60,
  });
  assert.ok(sim.expectancyR > 0);
  assert.ok(sim.halfKellyPct > 5);
  assert.equal(sim.paths.length, 36);
  assert.equal(sim.paths[0].length, 61);
  assert.ok(sim.best90th >= sim.medianEnding);
  assert.ok(sim.medianEnding >= sim.worst10th);
});

test('computeMarketPlaybook generates normalized probabilities, valid Long levels, and grades', async () => {
  const { computeMarketPlaybook, scoreScannerRow } = await import('./tradingEngine');
  const candles = parseMarketCsv(SAMPLE_MARKET_CSV);
  const summary = analyzeMarketData(candles, 'SAMPLE');
  const pb = computeMarketPlaybook(summary);

  assert.equal(pb.direction, 'Long');
  assert.ok(pb.confluenceScore > 20);
  assert.ok(pb.stopLoss < pb.entryHigh);
  assert.ok(pb.target1 > pb.entryLow);
  assert.ok(pb.target2 > pb.target1);
  assert.ok(pb.riskRewardRatio > 0);
  const probSum = pb.scenarios.reduce((acc, s) => acc + s.probabilityPct, 0);
  assert.equal(probSum, 100);
  assert.equal(pb.factors.length, 6);
  assert.ok(pb.executionRules.length >= 3);

  const bullRow = scoreScannerRow({
    ok: true,
    price: 210,
    sma20: 202,
    sma50: 194,
    rsi14: 61,
    volumeRatio: 1.45,
    dayChangePct: 1.8,
  });
  assert.equal(bullRow.verdict, 'Bullish');
  assert.ok(bullRow.score >= 55);

  const bearRow = scoreScannerRow({
    ok: true,
    price: 88,
    sma20: 95,
    sma50: 105,
    rsi14: 38,
    volumeRatio: 1.35,
    dayChangePct: -2.1,
  });
  assert.equal(bearRow.verdict, 'Bearish');
  assert.ok(bearRow.score <= -55);

  const offlineRow = scoreScannerRow({
    ok: false,
    price: null,
    sma20: null,
    sma50: null,
    rsi14: null,
    volumeRatio: null,
    dayChangePct: null,
  });
  assert.equal(offlineRow.grade, 'Wait');
});
