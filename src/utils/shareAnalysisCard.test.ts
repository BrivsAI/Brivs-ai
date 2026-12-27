import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildShareCardFilename,
  extractHighlightsFromMarkdown,
  formatShareDate,
  sanitizeShareText,
  SHARE_CARD_BRAND,
  SHARE_CARD_DISCLAIMER,
  wrapTextLines,
} from './shareAnalysisCard';

test('buildShareCardFilename sanitizes symbol, timeframe, and date', () => {
  const filename = buildShareCardFilename('btc/usd', '1d', '2026-12-26T12:00:00Z');
  assert.equal(filename, 'brivsai-BTC-USD-1D-2026-12-26.png');

  const noTf = buildShareCardFilename('SPY', undefined, '2026-12-26T12:00:00Z');
  assert.equal(noTf, 'brivsai-SPY-2026-12-26.png');
});

test('sanitizeShareText strips markdown formatting and truncates cleanly', () => {
  const cleaned = sanitizeShareText('## **Bullish** breakout above `520.00` [link](https://brivsai.com)');
  assert.equal(cleaned, 'Bullish breakout above 520.00 link');

  const truncated = sanitizeShareText('a'.repeat(50), 20);
  assert.equal(truncated.length, 20);
  assert.ok(truncated.endsWith('…'));
});

test('extractHighlightsFromMarkdown extracts summary and bullets', () => {
  const md = [
    '## Summary',
    'SPY is holding above its 20-day EMA with steady bid volume.',
    '- Support near $582.10',
    '- Resistance near $595.40',
    '- RSI(14) at 58.2 signals mild momentum',
  ].join('\n');

  const result = extractHighlightsFromMarkdown(md);
  assert.match(result.summary, /holding above its 20-day EMA/i);
  assert.equal(result.highlights.length, 3);
  assert.equal(result.highlights[0], 'Support near $582.10');
});

test('wrapTextLines wraps to maxLines with ellipsis when overflowing', () => {
  const text = 'one two three four five six seven eight nine ten';
  const lines = wrapTextLines(text, 14, (s) => s.length, 2);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('…'));
});

test('formatShareDate and branding constants match requirements', () => {
  assert.equal(SHARE_CARD_BRAND, 'brivsai.com');
  assert.match(SHARE_CARD_DISCLAIMER, /not financial advice/i);
  assert.equal(formatShareDate('2026-12-26T12:00:00Z'), 'Dec 26, 2026');
});
