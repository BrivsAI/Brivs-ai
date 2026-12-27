import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFriendlyRequestError, getTimeoutFallbackMessage, isTimeoutError } from './timeoutFallback';

test('isTimeoutError detects AbortError, TimeoutError, 408/504, and timeout strings', () => {
  const abort = new Error('signal aborted');
  abort.name = 'AbortError';
  assert.equal(isTimeoutError(abort), true);
  assert.equal(isTimeoutError(504), true);
  assert.equal(isTimeoutError(408), true);
  assert.equal(isTimeoutError(400), false);
  assert.equal(isTimeoutError('Request timed out after 15s'), true);
  assert.equal(isTimeoutError('Invalid API key'), false);
});

test('getTimeoutFallbackMessage returns calm context-specific copy', () => {
  const market = getTimeoutFallbackMessage('market');
  assert.equal(market.isTimeout, true);
  assert.ok(market.message.includes('sample analysis'));
  assert.ok(getTimeoutFallbackMessage('chat').message.includes('Fast mode'));
  assert.ok(formatFriendlyRequestError(new Error('504 Gateway Timeout'), 'screen').includes('Live Lens'));
  assert.equal(formatFriendlyRequestError(new Error('Custom validation error'), 'chat'), 'Custom validation error');
});
