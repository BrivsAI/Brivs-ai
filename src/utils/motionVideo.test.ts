import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackStoryboard,
  normalizeStoryboard,
  resolveVideoDimensions,
} from './motionVideo.ts';

test('resolveVideoDimensions returns crisp sizes for 16:9, 9:16, and 1:1', () => {
  assert.deepEqual(resolveVideoDimensions('16:9'), { width: 1280, height: 720 });
  assert.deepEqual(resolveVideoDimensions('9:16'), { width: 720, height: 1280 });
  assert.deepEqual(resolveVideoDimensions('1:1'), { width: 720, height: 720 });
});

test('normalizeStoryboard clamps scene counts, durations, and invalid hex colors', () => {
  const result = normalizeStoryboard(
    {
      title: '   Launch   Video  ',
      palette: {
        bgStart: 'not-a-hex',
        bgEnd: '#112233',
        accent: '#3B82F6',
        accentSecondary: '#38BDF8',
        text: '#FFFFFF',
        muted: '#CBD5E1',
      },
      scenes: Array.from({ length: 7 }, (_, i) => ({
        kicker: `Part ${i + 1}`,
        headline: `Slide headline ${i + 1}`,
        subline: 'Clean caption line',
        durationSec: i === 0 ? 99 : 0.5,
        motionStyle: 'zoom-in',
        accent: 'bars',
      })),
    },
    'Fallback prompt',
    '9:16'
  );

  assert.equal(result.title, 'Launch Video');
  assert.equal(result.aspectRatio, '9:16');
  assert.equal(result.scenes.length, 5);
  assert.equal(result.scenes[0].durationSec, 6);
  assert.equal(result.scenes[1].durationSec, 2);
  assert.equal(result.palette.bgStart, '#0B1120');
  assert.equal(result.palette.bgEnd, '#112233');
});

test('normalizeStoryboard falls back cleanly when scenes are empty', () => {
  const fb = buildFallbackStoryboard('SPY Momentum Recap', '16:9');
  const result = normalizeStoryboard({ scenes: [] }, 'SPY Momentum Recap', '16:9');
  assert.equal(result.scenes.length, fb.scenes.length);
  assert.equal(result.title, 'SPY Momentum Recap');
});
