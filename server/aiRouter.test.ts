import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalizedSystemInstruction,
  extractJsonObject,
  formatProviderError,
  getAvailableProviders,
  parseOpenAiSseLine,
  resolveAspectDimensions,
  resolveGeminiThinkingLevel,
  sanitizeSvgOutput,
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

test('resolveAspectDimensions returns clean canvas sizes', () => {
  assert.deepEqual(resolveAspectDimensions('16:9'), { width: 1280, height: 720, label: '16:9' });
  assert.deepEqual(resolveAspectDimensions('unknown'), { width: 1024, height: 1024, label: '1:1' });
});

test('sanitizeSvgOutput extracts fenced SVG and strips dangerous tags and event handlers', () => {
  const dirty = '```svg\n<svg onclick="alert(1)"><script>evil()</script><foreignObject>bad</foreignObject><rect width="100" height="100" onload="hack()" fill="#000"/></svg>\n```';
  const clean = sanitizeSvgOutput(dirty, 800, 600);
  assert.doesNotMatch(clean.svg, /<script/i);
  assert.doesNotMatch(clean.svg, /<foreignObject/i);
  assert.doesNotMatch(clean.svg, /onclick|onload/i);
  assert.match(clean.svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(clean.svg, /viewBox="0 0 800 600"/);

  const truncated = '```svg\n<svg viewBox="0 0 100 100"><rect width="100" height="100" fill="#0f172a"/><circle cx="50" cy="50"';
  const salvaged = sanitizeSvgOutput(truncated, 100, 100);
  assert.match(salvaged.svg, /<\/svg>$/);
  assert.match(salvaged.svg, /<rect width="100" height="100"/);
});

test('resolveGeminiThinkingLevel scales reasoning depth by tier and mode', () => {
  assert.equal(resolveGeminiThinkingLevel({ tier: 'Free', task: 'polish' }), 'low');
  assert.equal(resolveGeminiThinkingLevel({ tier: 'Standard', depth: 'deep' }), 'medium');
  assert.equal(resolveGeminiThinkingLevel({ tier: 'Pro', depth: 'deep' }), 'high');
  assert.equal(resolveGeminiThinkingLevel({ tier: 'Ultimate', task: 'chat' }), 'medium');
  assert.equal(resolveGeminiThinkingLevel({ tier: 'Admin', task: 'analysis' }), 'high');
});

test('OPENROUTER_FREE_VISION_MODELS includes openrouter/free auto-router and 503 errors are sanitized', async () => {
  const { OPENROUTER_FREE_VISION_MODELS } = await import('./aiRouter.ts');
  assert.equal(OPENROUTER_FREE_VISION_MODELS.includes('openrouter/free'), true);
  assert.equal(shouldFallbackFromGemini(new Error('503 Service temporarily unavailable')), true);

  const raw503 =
    'OPENROUTER error (503): {"error":{"message":"Provider returned error","code":503,"metadata":{"raw":"{\\"error\\":{\\"message\\":\\"content safety screening is temporarily unavailable\\"}}","provider_name":"Nvidia","is_byok":false}},"user_id":"user_SECRET123"}';
  const clean = formatProviderError(new Error(raw503), { openrouterKey: 'or-key' });
  assert.equal(clean.status, 503);
  assert.doesNotMatch(clean.message, /user_SECRET123/);
  assert.doesNotMatch(clean.message, /\{/);
  assert.match(clean.message, /temporarily|busy|retry/i);
});
