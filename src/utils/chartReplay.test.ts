import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createReplayRound,
  DEFAULT_REPLAY_STATS,
  explainReplayMove,
  formatReplayDateLabel,
  formatReplayPrice,
  getReplayTimeframe,
  getReplayWinRate,
  REPLAY_TIMEFRAMES,
  scoreReplayGuess,
} from './chartReplay';
import type { MarketCandle } from './tradingEngine';

function makeCandles(count: number, start = 100, step = 1, vol = 1_000_000): MarketCandle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = start + i * step;
    const low = Math.max(1, base - 1.2);
    const high = base + 1.5;
    return {
      date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
      open: base,
      high,
      low,
      close: Math.max(1, base + step * 0.6),
      volume: vol > 0 ? vol + i * 5000 : 0,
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

test('createReplayRound latest mode anchors right before the final bars', () => {
  const candles = makeCandles(60, 100, 1);
  const round = createReplayRound(candles, 'AAPL', '15m', {
    visibleCount: 40,
    hideCount: 10,
    mode: 'latest',
    timeframeId: '15m',
  });
  assert.ok(round);
  assert.equal(round.hiddenCandles[round.hiddenCandles.length - 1].close, candles[candles.length - 1].close);
  assert.equal(round.anchorClose, candles[candles.length - 11].close);
  assert.equal(round.timeframeId, '15m');
});

test('createReplayRound returns null when candle history is too short', () => {
  assert.equal(createReplayRound(makeCandles(12), 'SPY', '1D'), null);
});

test('REPLAY_TIMEFRAMES covers intraday through weekly with safe Yahoo ranges', () => {
  const ids = REPLAY_TIMEFRAMES.map((t) => t.id);
  assert.deepEqual(ids, ['5m', '15m', '1h', '1d', '1wk']);
  assert.equal(getReplayTimeframe('15m').range, '1mo');
  assert.equal(getReplayTimeframe('1h').label, '1H');
  assert.equal(getReplayTimeframe('1wk').range, '5y');
});

test('explainReplayMove identifies breakout, drivers, volume ratio, and coaching tip', () => {
  const visible = makeCandles(40, 100, 0.05, 1_000_000);
  const anchorClose = visible[visible.length - 1].close;
  const hidden: MarketCandle[] = Array.from({ length: 6 }, (_, i) => ({
    date: `2026-02-0${i + 1}`,
    open: anchorClose + i * 1.4,
    high: anchorClose + i * 1.4 + 1.8,
    low: anchorClose + i * 1.4 - 0.3,
    close: anchorClose + (i + 1) * 1.4,
    volume: 2_000_000,
  }));
  const round = createReplayRound([...visible, ...hidden], 'NVDA', '15m', {
    visibleCount: 40,
    hideCount: 6,
    startIndex: 0,
    timeframeId: '15m',
  });
  assert.ok(round);
  const explanation = explainReplayMove(round, 'up');
  assert.equal(explanation.patternTag, 'Breakout');
  assert.ok(explanation.headline.includes('breakout') || explanation.headline.includes('broke'));
  assert.ok(explanation.coachingTip.startsWith('Good read.'));
  assert.ok(explanation.volumeRatio && explanation.volumeRatio > 1.5);
  assert.equal(explanation.upBars, 6);
  assert.equal(explanation.downBars, 0);
  assert.ok(explanation.drivers.length >= 4);
});

test('explainReplayMove detects failed breakout and skips volume card when volume is zero (FX)', () => {
  const visible = makeCandles(40, 1.08, 0.0002, 0);
  const anchorClose = visible[visible.length - 1].close;
  const resistance = Math.max(...visible.slice(-20).map((c) => c.high));
  const hidden: MarketCandle[] = [
    { date: '2026-02-01', open: anchorClose, high: resistance + 0.01, low: anchorClose - 0.002, close: anchorClose + 0.004, volume: 0 },
    { date: '2026-02-02', open: anchorClose + 0.004, high: anchorClose + 0.005, low: anchorClose - 0.01, close: anchorClose - 0.008, volume: 0 },
    { date: '2026-02-03', open: anchorClose - 0.008, high: anchorClose - 0.004, low: anchorClose - 0.015, close: anchorClose - 0.012, volume: 0 },
  ];
  const round = createReplayRound([...visible, ...hidden], 'EURUSD=X', '1H', {
    visibleCount: 40,
    hideCount: 3,
    startIndex: 0,
    timeframeId: '1h',
  });
  assert.ok(round);
  const explanation = explainReplayMove(round, 'up');
  assert.equal(explanation.patternTag, 'Failed Breakout');
  assert.ok(explanation.coachingTip.startsWith('Lesson:'));
  assert.equal(explanation.volumeRatio, null);
  assert.ok(!explanation.drivers.some((d) => d.label === 'Volume'));
});

test('formatReplayPrice and formatReplayDateLabel format stocks, crypto, FX, and intraday timestamps', () => {
  assert.equal(formatReplayPrice(95432.5), '95,432.50');
  assert.equal(formatReplayPrice(582.123), '582.12');
  assert.equal(formatReplayPrice(1.08421), '1.0842');
  assert.equal(formatReplayDateLabel('2026-12-29 14:30', '15m'), '12-29 14:30');
  assert.equal(formatReplayDateLabel('2026-12-29', '1d'), '12-29');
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
