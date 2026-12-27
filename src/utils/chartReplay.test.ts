import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createReplayRound,
  DEFAULT_REPLAY_STATS,
  getReplayWinRate,
  scoreReplayGuess,
} from './chartReplay';
import type { MarketCandle } from './tradingEngine';

function makeCandles(count: number, start = 100, step = 1): MarketCandle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = start + i * step;
    return {
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open: base,
      high: base + 1.5,
      low: base - 1.2,
      close: base + step * 0.6,
      volume: 1000000 + i * 5000,
    };
  });
}

test('createReplayRound splits visible and hidden candles cleanly and calculates direction', () => {
  const upCandles = makeCandles(80, 100, 1);
  const round = createReplayRound(upCandles, 'spy', '1D', {
    visibleCount: 40,
    hideCount: 10,
    startIndex: 5,
  });

  assert.ok(round);
  assert.equal(round.symbol, 'SPY');
  assert.equal(round.visibleCandles.length, 40);
  assert.equal(round.hiddenCandles.length, 10);
  assert.equal(round.actualDirection, 'up');
  assert.ok(round.pctMove > 0);

  const downCandles = makeCandles(80, 200, -1);
  const downRound = createReplayRound(downCandles, 'nvda', '1D', {
    visibleCount: 40,
    hideCount: 10,
    startIndex: 10,
  });
  assert.ok(downRound);
  assert.equal(downRound.actualDirection, 'down');
  assert.ok(downRound.pctMove < 0);
});

test('createReplayRound returns null when candle history is too short', () => {
  assert.equal(createReplayRound(makeCandles(12), 'SPY', '1D'), null);
});

test('scoreReplayGuess updates current streak, best streak, and win rate', () => {
  const r1 = scoreReplayGuess(DEFAULT_REPLAY_STATS, 'up', 'up');
  assert.equal(r1.won, true);
  assert.equal(r1.stats.currentStreak, 1);
  assert.equal(r1.stats.bestStreak, 1);

  const r2 = scoreReplayGuess(r1.stats, 'down', 'down');
  assert.equal(r2.won, true);
  assert.equal(r2.stats.currentStreak, 2);
  assert.equal(r2.stats.bestStreak, 2);

  const r3 = scoreReplayGuess(r2.stats, 'up', 'down');
  assert.equal(r3.won, false);
  assert.equal(r3.stats.currentStreak, 0);
  assert.equal(r3.stats.bestStreak, 2);
  assert.equal(r3.stats.wins, 2);
  assert.equal(r3.stats.losses, 1);
  assert.equal(Math.round(getReplayWinRate(r3.stats) ?? 0), 67);
});
