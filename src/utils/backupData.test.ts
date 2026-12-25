import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBackupPayload,
  isDemoTradeId,
  mergeById,
  parseBackupJson,
} from './backupData';

test('buildBackupPayload and parseBackupJson round-trip safely', () => {
  const payload = buildBackupPayload({
    theme: 'dark',
    personalProfile: { replyStyle: 'concise', focusContext: 'SPY swing levels' },
    conversations: [
      {
        id: 'conv_1',
        title: 'SPY breakout review',
        mode: 'chat',
        preview: 'Key level 595',
        messageCount: 2,
        messages: [
          { id: 'm1', role: 'user', content: 'Review SPY', createdAtLabel: '10:00 AM' },
          { id: 'm2', role: 'assistant', content: 'Watching 595 resistance.', createdAtLabel: '10:01 AM' },
        ],
      },
    ],
    workflows: [
      {
        id: 'wf_1',
        title: 'Pre-market check',
        goal: 'Stay disciplined',
        category: 'Trading',
        steps: [{ id: 's1', title: 'Mark prior high/low', done: true }],
      },
    ],
    trades: [
      {
        id: 'tr_1',
        symbol: 'nvda',
        direction: 'Long',
        entryPrice: 140,
        exitPrice: 145,
        quantity: 10,
        pnl: 50,
        setup: 'VWAP reclaim',
        notes: 'Clean hold',
        tradeDate: '2026-12-20',
      },
    ],
    projects: [
      {
        id: 'proj_1',
        kind: 'market-report',
        title: 'Weekly Brief',
        summary: 'Summary text',
        content: 'Full report content',
        createdAtLabel: 'Dec 20',
      },
    ],
  });

  const parsed = parseBackupJson(JSON.stringify(payload));
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.payload.theme, 'dark');
    assert.equal(parsed.payload.trades[0].symbol, 'NVDA');
    assert.equal(parsed.summary.conversations, 1);
    assert.equal(parsed.summary.messages, 2);
    assert.equal(parsed.summary.workflows, 1);
    assert.equal(parsed.summary.trades, 1);
    assert.equal(parsed.summary.projects, 1);
  }
});

test('parseBackupJson rejects invalid JSON and unrecognized formats', () => {
  const badJson = parseBackupJson('{not valid json');
  assert.equal(badJson.ok, false);

  const wrongFormat = parseBackupJson(JSON.stringify({ format: 'other', version: 1 }));
  assert.equal(wrongFormat.ok, false);

  const empty = parseBackupJson('');
  assert.equal(empty.ok, false);
});

test('mergeById preserves primary items and appends unique extras', () => {
  const merged = mergeById(
    [{ id: 'a', v: 1 }, { id: 'b', v: 2 }],
    [{ id: 'b', v: 99 }, { id: 'c', v: 3 }]
  );
  assert.deepEqual(merged, [
    { id: 'a', v: 1 },
    { id: 'b', v: 2 },
    { id: 'c', v: 3 },
  ]);
});

test('isDemoTradeId detects built-in demo trades only', () => {
  assert.equal(isDemoTradeId('demo-trade-1'), true);
  assert.equal(isDemoTradeId('demo-trade-2'), true);
  assert.equal(isDemoTradeId('trade_123'), false);
});
