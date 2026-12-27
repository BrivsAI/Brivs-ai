import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClientTrackSummary,
  exportTrackRecordCsv,
  scoreCallsWithQuotes,
  scoreSingleCall,
  type TrackCallRecord,
} from './trackRecord.ts';

test('scoreSingleCall calculates aligned returns for bullish, bearish, and neutral bias', () => {
  const bull: TrackCallRecord = {
    id: 'c1',
    symbol: 'SPY',
    timeframe: '1D',
    analyzedAt: '2026-12-20T15:00:00Z',
    dataAsOf: '2026-12-20',
    entryClose: 500,
    bias: 'bullish',
    confidence: 'high',
    provider: 'gemini',
    outcome: 'pending',
  };
  const scoredBull = scoreSingleCall(bull, 510, 0.5);
  assert.equal(scoredBull.outcome, 'hit');
  assert.equal(scoredBull.returnPctSince, 2);
  assert.equal(scoredBull.alignedReturnPct, 2);

  const bear: TrackCallRecord = { ...bull, id: 'c2', bias: 'bearish' };
  const scoredBear = scoreSingleCall(bear, 490, 0.5);
  assert.equal(scoredBear.outcome, 'hit');
  assert.equal(scoredBear.returnPctSince, -2);
  assert.equal(scoredBear.alignedReturnPct, 2);

  const pendingBull = scoreSingleCall(bull, 501, 0.5);
  assert.equal(pendingBull.outcome, 'pending');

  const neutralCall: TrackCallRecord = { ...bull, id: 'c3', bias: 'neutral' };
  assert.equal(scoreSingleCall(neutralCall, 520, 0.5).outcome, 'neutral');
});

test('computeClientTrackSummary computes streak, avgAlignedReturnPct, filters, and breakdowns', () => {
  const calls = scoreCallsWithQuotes(
    [
      {
        id: '1',
        symbol: 'NVDA',
        timeframe: '1H',
        analyzedAt: '2026-12-25T16:00:00Z',
        dataAsOf: '2026-12-25',
        entryClose: 100,
        bias: 'bullish',
        confidence: 'high',
        provider: 'gemini',
        outcome: 'pending',
      },
      {
        id: '2',
        symbol: 'NVDA',
        timeframe: '1D',
        analyzedAt: '2026-12-24T16:00:00Z',
        dataAsOf: '2026-12-24',
        entryClose: 100,
        bias: 'bullish',
        confidence: 'medium',
        provider: 'gemini',
        outcome: 'pending',
      },
      {
        id: '3',
        symbol: 'SPY',
        timeframe: '1D',
        analyzedAt: '2026-12-23T16:00:00Z',
        dataAsOf: '2026-12-23',
        entryClose: 500,
        bias: 'bearish',
        confidence: 'low',
        provider: 'quant_fallback',
        outcome: 'pending',
      },
    ],
    { NVDA: 104, SPY: 510 },
    0.5
  );

  const summary = computeClientTrackSummary(calls, { includeBreakdowns: true });
  assert.equal(summary.hits, 2);
  assert.equal(summary.misses, 1);
  assert.equal(summary.hitRatePct, 66.7);
  assert.deepEqual(summary.currentStreak, { type: 'hit', count: 2 });
  assert.equal(summary.avgAlignedReturnPct, 2);
  assert.equal(summary.breakdowns?.bySymbol[0]?.key, 'NVDA');
  assert.equal(summary.breakdowns?.bySymbol[0]?.hitRatePct, 100);
  assert.equal(summary.breakdowns?.byTimeframe.length, 2);

  const onlyMisses = computeClientTrackSummary(calls, { outcome: 'miss' });
  assert.equal(onlyMisses.recent.length, 1);
  assert.equal(onlyMisses.recent[0]?.symbol, 'SPY');
});

test('exportTrackRecordCsv escapes fields and includes headers', () => {
  const csv = exportTrackRecordCsv([
    {
      id: 'id_1',
      symbol: 'SPY',
      timeframe: '1D',
      analyzedAt: '2026-12-25T10:00:00Z',
      dataAsOf: '2026-12-25',
      entryClose: 500,
      bias: 'bullish',
      confidence: 'high',
      provider: 'gemini,test',
      outcome: 'hit',
      returnPctSince: 1.5,
      alignedReturnPct: 1.5,
    },
  ]);
  const lines = csv.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('Aligned Move %'));
  assert.ok(lines[1].includes('"gemini,test"'));
});
