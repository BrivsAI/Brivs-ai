import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalizedSystemInstruction,
  extractJsonObject,
  formatProviderError,
  getAvailableProviders,
  parseOpenAiSseLine,
  shouldFallbackFromGemini,
} from './aiRouter.ts';

test('getAvailableProviders orders gemini, groq, then openrouter', () => {
  assert.deepEqual(
    getAvailableProviders({
      geminiKey: 'gem',
      groqKey: 'groq',
      openrouterKey: 'or',
    }),
    ['gemini', 'groq', 'openrouter']
  );

  assert.deepEqual(
    getAvailableProviders({
      geminiKey: '   ',
      groqKey: 'groq-key',
      openrouterKey: '',
    }),
    ['groq']
  );

  assert.deepEqual(getAvailableProviders({}), []);
});

test('shouldFallbackFromGemini detects billing and quota errors', () => {
  assert.equal(
    shouldFallbackFromGemini(new Error('The Gemini API free tier is not available for this project.')),
    true
  );
  assert.equal(shouldFallbackFromGemini(new Error('403 PERMISSION_DENIED')), true);
  assert.equal(shouldFallbackFromGemini(new Error('GEMINI_API_KEY is not configured')), true);
  assert.equal(shouldFallbackFromGemini(new Error('Unexpected JSON syntax error')), false);
});

test('extractJsonObject parses raw and fenced JSON payloads cleanly', () => {
  const fenced = 'Here is your plan:\n```json\n{"title":"Brivs Tee","steps":["Design","Sample"]}\n```';
  const parsed = extractJsonObject<{ title: string; steps: string[] }>(fenced);
  assert.equal(parsed.title, 'Brivs Tee');
  assert.deepEqual(parsed.steps, ['Design', 'Sample']);
});

test('parseOpenAiSseLine parses deltas and completion markers', () => {
  assert.deepEqual(
    parseOpenAiSseLine('data: {"choices":[{"delta":{"content":"Hello"}}]}'),
    { delta: 'Hello' }
  );
  assert.deepEqual(parseOpenAiSseLine('data: [DONE]'), { done: true });
  assert.equal(parseOpenAiSseLine(': keep-alive'), null);
  assert.equal(parseOpenAiSseLine('data: {"choices":[{"delta":{}}]}'), null);
});

test('formatProviderError recommends Settings > Secrets without leaking keys', () => {
  const noKeys = formatProviderError(new Error('GEMINI_API_KEY missing'), {});
  assert.equal(noKeys.status, 503);
  assert.match(noKeys.message, /GROQ_API_KEY/);

  const billingNoFallback = formatProviderError(
    new Error('The Gemini API free tier is not available for this project. Please set up billing.'),
    { geminiKey: 'AIza-secret-should-not-appear' }
  );
  assert.equal(billingNoFallback.status, 403);
  assert.match(billingNoFallback.message, /GROQ_API_KEY/);
  assert.doesNotMatch(billingNoFallback.message, /AIza-secret/);
});

test('buildPersonalizedSystemInstruction safely appends style and focus goals', () => {
  const base = 'You are BRIVS AI.';
  assert.equal(buildPersonalizedSystemInstruction(base, undefined), base);

  const styled = buildPersonalizedSystemInstruction(base, {
    replyStyle: 'concise',
    focusContext: 'Launching clothing brand\nand trading discipline',
  });
  assert.match(styled, /You are BRIVS AI\./);
  assert.match(styled, /brief, direct, and punchy/i);
  assert.match(styled, /Launching clothing brand and trading discipline/);
});
