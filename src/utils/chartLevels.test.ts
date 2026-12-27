import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChallengeCounterArgument, computePreviousDayLevels } from './chartLevels';

test('computePreviousDayLevels aggregates intraday bars by previous calendar day', () => {
  const levels = computePreviousDayLevels([
    { date: '2026-12-24T09:30:00Z', open: 100, high: 104, low: 99, close: 102, volume: 100 },
    { date: '2026-12-24T15:30:00Z', open: 102, high: 108, low: 101, close: 106, volume: 120 },
    { date: '2026-12-25T09:30:00Z', open: 107, high: 110, low: 105, close: 109, volume: 130 },
  ]);

  assert.ok(levels);
  assert.equal(levels.pdh, 108);
  assert.equal(levels.pdl, 99);
  assert.equal(levels.pdc, 106);
  assert.equal(levels.dateLabel, '2026-12-24');
});

test('buildChallengeCounterArgument argues the exact opposite side', () => {
  const bearCase = buildChallengeCounterArgument({
    symbol: 'SPY',
    bias: 'bullish',
    price: 590,
    rsi14: 68,
    pdh: 592,
    pdl: 584,
  });
  assert.equal(bearCase.opposingSide, 'bearish');
  assert.ok(bearCase.counterPoints.length >= 2);

  const bullCase = buildChallengeCounterArgument({
    symbol: 'NVDA',
    bias: 'bearish',
    price: 130,
    rsi14: 32,
    pdh: 138,
    pdl: 129,
  });
  assert.equal(bullCase.opposingSide, 'bullish');
  assert.ok(bullCase.counterPoints.length >= 2);
});
