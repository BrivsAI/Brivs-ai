import test from 'node:test';
import assert from 'node:assert/strict';
import { compareAnalysisSnapshots, type AnalysisSnapshot } from './analysisDiff';

test('compareAnalysisSnapshots detects bias flip, price delta, confidence change, and new levels', () => {
  const prev: AnalysisSnapshot = {
    symbol: 'SPY',
    timeframe: '1D',
    bias: 'neutral',
    confidence: 'low',
    price: 500,
    levels: [495, 505],
    timestamp: '2026-12-25T16:00:00Z',
  };
  const next: AnalysisSnapshot = {
    symbol: 'SPY',
    timeframe: '1D',
    bias: 'bullish',
    confidence: 'high',
    price: 510,
    levels: [495, 515],
    timestamp: '2026-12-26T16:00:00Z',
  };

  const diff = compareAnalysisSnapshots(prev, next);
  assert.equal(diff.hasPrevious, true);
  assert.equal(diff.biasChanged, true);
  assert.equal(diff.confidenceChanged, true);
  assert.equal(diff.priceDeltaPct, 2);
  assert.deepEqual(diff.newLevels, [515]);
  assert.deepEqual(diff.removedLevels, [505]);
  assert.ok(diff.summaryLines.some((s) => /neutral → bullish/.test(s)));
});

test('compareAnalysisSnapshots handles first-ever analysis gracefully', () => {
  const diff = compareAnalysisSnapshots(null, {
    symbol: 'NVDA',
    timeframe: '1D',
    bias: 'bullish',
    confidence: 'medium',
    price: 140,
    levels: [],
    timestamp: '2026-12-26T16:00:00Z',
  });
  assert.equal(diff.hasPrevious, false);
  assert.equal(diff.summaryLines.length, 0);
});
