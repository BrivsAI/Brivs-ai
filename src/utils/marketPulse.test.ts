import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPulsePrompt,
  formatPulseLabel,
  formatPulsePrice,
  normalizePulseRows,
} from './marketPulse';

test('normalizePulseRows filters failed or malformed quotes cleanly', () => {
  const rows = normalizePulseRows([
    {
      symbol: 'spy',
      price: 595.42,
      dayChangePct: 0.64,
      rsi14: 58.34,
      sma20: 590.1,
      sma50: 581.5,
      volumeRatio: 1.123,
      trendContext: 'Above 20 and 50 SMA',
      ok: true,
    },
    { symbol: 'BAD', price: null, dayChangePct: 0, ok: false },
    { symbol: 'ZERO', price: 0, dayChangePct: 1, ok: true },
  ]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].symbol, 'SPY');
  assert.equal(rows[0].rsi14, 58.3);
  assert.equal(rows[0].volumeRatio, 1.12);
});

test('formatPulseLabel and formatPulsePrice format equities and crypto cleanly', () => {
  assert.equal(formatPulseLabel('BTC-USD'), 'BTC');
  assert.equal(formatPulseLabel('NVDA'), 'NVDA');
  assert.equal(formatPulsePrice(96420.55), '96,421');
  assert.equal(formatPulsePrice(142.5), '142.50');
});

test('buildPulsePrompt embeds exact live readings with no invented numbers', () => {
  const prompt = buildPulsePrompt({
    symbol: 'NVDA',
    price: 142.5,
    dayChangePct: -1.25,
    rsi14: 47.2,
    sma20: 145.1,
    sma50: 138.9,
    volumeRatio: 1.35,
    trendContext: 'Consolidating near SMA20',
  });
  assert.match(prompt, /\$142\.50/);
  assert.match(prompt, /-1\.25% 1D/);
  assert.match(prompt, /RSI 14: 47\.2/);
  assert.match(prompt, /SMA20: \$145\.10/);
});
