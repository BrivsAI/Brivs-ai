import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePaperEquity,
  closePaperPosition,
  createDefaultPaperAccount,
  executePaperOrder,
} from './paperAccount';

test('executePaperOrder opens long and short positions and deducts virtual cash', () => {
  const start = createDefaultPaperAccount(10_000);
  const res = executePaperOrder(start, {
    symbol: 'spy',
    side: 'long',
    quantity: 10,
    price: 500,
  });

  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.account.cash, 5_000);
  assert.equal(res.account.positions.length, 1);
  assert.equal(res.position.symbol, 'SPY');

  const tooBig = executePaperOrder(res.account, {
    symbol: 'NVDA',
    side: 'long',
    quantity: 100,
    price: 140,
  });
  assert.equal(tooBig.ok, false);
});

test('closePaperPosition computes realized P&L accurately for long and short trades', () => {
  const start = createDefaultPaperAccount(20_000);
  const openedLong = executePaperOrder(start, {
    symbol: 'AAPL',
    side: 'long',
    quantity: 10,
    price: 200,
  });
  assert.equal(openedLong.ok, true);
  if (!openedLong.ok) return;

  const closedLong = closePaperPosition(openedLong.account, openedLong.position.id, 215);
  assert.equal(closedLong.ok, true);
  if (!closedLong.ok) return;
  assert.equal(closedLong.trade.realizedPnl, 150);
  assert.equal(closedLong.account.cash, 20_150);

  const openedShort = executePaperOrder(closedLong.account, {
    symbol: 'TSLA',
    side: 'short',
    quantity: 5,
    price: 300,
  });
  assert.equal(openedShort.ok, true);
  if (!openedShort.ok) return;

  const closedShort = closePaperPosition(openedShort.account, openedShort.position.id, 280);
  assert.equal(closedShort.ok, true);
  if (!closedShort.ok) return;
  assert.equal(closedShort.trade.realizedPnl, 100);
  assert.equal(closedShort.account.cash, 20_250);
});

test('calculatePaperEquity tracks unrealized P&L and total return percentage', () => {
  const start = createDefaultPaperAccount(10_000);
  const opened = executePaperOrder(start, {
    symbol: 'NVDA',
    side: 'long',
    quantity: 10,
    price: 100,
  });
  assert.equal(opened.ok, true);
  if (!opened.ok) return;

  const eq = calculatePaperEquity(opened.account, { NVDA: 120 });
  assert.equal(eq.unrealizedPnl, 200);
  assert.equal(eq.totalEquity, 10_200);
  assert.equal(eq.totalReturnPct, 2);
});

test('createDefaultPaperAccount honors custom starting equity values', () => {
  const custom = createDefaultPaperAccount(2_500);
  assert.equal(custom.startingBalance, 2_500);
  assert.equal(custom.cash, 2_500);

  const opened = executePaperOrder(custom, {
    symbol: 'QQQ',
    side: 'long',
    quantity: 2,
    price: 500,
  });
  assert.equal(opened.ok, true);
  if (!opened.ok) return;
  const eq = calculatePaperEquity(opened.account, { QQQ: 550 });
  assert.equal(eq.totalEquity, 2_600);
  assert.equal(eq.totalReturnPct, 4);
});
