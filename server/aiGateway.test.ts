import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import test from 'node:test';
import { getPlanConfig, isToolAllowed, nextUpgradeTier, PLAN_CONFIG } from '../shared/plans.ts';
import { AnalysisCache, GatewayTelemetry, ProviderCircuitBreaker } from './aiGateway.ts';
import {
  buildQuantFallbackAnalysis,
  computeServerChartSummary,
  findBannedPhrases,
  findUngroundedNumbers,
  validateStructuredChartAnalysis,
} from './chartAnalyst.ts';
import {
  buildWatchlistBriefEmail,
  buildWelcomeEmail,
  getEmailPreferences,
  signUnsubscribeToken,
  updateEmailPreferences,
  verifyUnsubscribeToken,
} from './emailService.ts';
import type { MarketCandle } from '../src/utils/tradingEngine.ts';

const fixtures = JSON.parse(
  fs.readFileSync(path.resolve(process.cwd(), 'server/fixtures/candles.json'), 'utf8')
) as Array<{ id: string; symbol: string; timeframe: string; candles: MarketCandle[] }>;

test('shared plan config enforces tool gating and upgrade progression', () => {
  assert.equal(getPlanConfig('Starter').key, 'Standard');
  assert.equal(isToolAllowed('Free', 'market'), true);
  assert.equal(isToolAllowed('Free', 'options'), false);
  assert.equal(isToolAllowed('Standard', 'copilot'), true);
  assert.equal(isToolAllowed('Pro', 'options'), true);
  assert.equal(nextUpgradeTier('Free'), 'Standard');
  assert.equal(nextUpgradeTier('Standard'), 'Pro');
  assert.equal(PLAN_CONFIG.Standard.priceUsd, 10);
});

test('computeServerChartSummary computes indicators and flags thin datasets', () => {
  const spy = fixtures.find((f) => f.id === 'spy-uptrend')!;
  const summary = computeServerChartSummary(spy.candles, spy.symbol, spy.timeframe);
  assert.equal(summary.thinData, false);
  assert.equal(summary.latestClose, 603.1);
  assert.ok(summary.ema9 !== null && summary.ema21 !== null);
  assert.ok(summary.rsi14 !== null && summary.rsi14 >= 0 && summary.rsi14 <= 100);
  assert.ok(summary.atr14 !== null && summary.atr14 > 0);
  assert.ok(summary.supportLevels.length >= 1);

  const thin = fixtures.find((f) => f.id === 'qqq-thin-sample')!;
  const thinSummary = computeServerChartSummary(thin.candles, thin.symbol, thin.timeframe);
  assert.equal(thinSummary.thinData, true);
  const fallback = buildQuantFallbackAnalysis(thinSummary);
  assert.equal(fallback.confidence.level, 'low');
});

test('quant fallback passes grounding and banned-phrase checks for all fixtures', () => {
  for (const fx of fixtures) {
    const summary = computeServerChartSummary(fx.candles, fx.symbol, fx.timeframe);
    const analysis = buildQuantFallbackAnalysis(summary);
    const ungrounded = findUngroundedNumbers(analysis, summary);
    const banned = findBannedPhrases(
      [analysis.summary, ...analysis.evidence, analysis.invalidation, ...analysis.risks].join(' ')
    );
    assert.deepEqual(ungrounded, [], `Fixture ${fx.id} had ungrounded numbers: ${ungrounded}`);
    assert.deepEqual(banned, [], `Fixture ${fx.id} had banned phrases: ${banned}`);
  }
});

test('validateStructuredChartAnalysis rejects banned phrases and invalid shapes', () => {
  const spy = fixtures[0];
  const summary = computeServerChartSummary(spy.candles, spy.symbol, spy.timeframe);
  const bad = validateStructuredChartAnalysis(
    {
      bias: 'bullish',
      summary: 'This game-changer breakout could unlock massive upside.',
      keyLevels: [{ type: 'support', price: 598, basis: 'swing low' }],
      evidence: ['Closed at 603.1'],
      invalidation: 'Close below 598',
      risks: ['Pullback risk'],
      confidence: { level: 'medium', reason: 'Strong trend' },
    },
    summary
  );
  assert.equal(bad.valid, false);

  const good = validateStructuredChartAnalysis(
    {
      bias: 'bullish',
      summary: 'SPY closed at 603.1 above EMA 9.',
      keyLevels: [{ type: 'support', price: summary.supportLevels[0].price, basis: summary.supportLevels[0].basis }],
      evidence: [`${summary.endDate} closed at ${summary.latestClose}`],
      invalidation: `Close below ${summary.supportLevels[0].price}`,
      risks: ['Volume pullback near high'],
      confidence: { level: 'medium', reason: 'Higher closes with expanding volume' },
    },
    summary
  );
  assert.equal(good.valid, true);
});

test('circuit breaker, cache, and telemetry track state accurately', () => {
  const breaker = new ProviderCircuitBreaker(2, 5000);
  breaker.recordFailure('gemini:test', '503 busy', 1000);
  assert.equal(breaker.isOpen('gemini:test', 1100), false);
  breaker.recordFailure('gemini:test', '503 busy', 1200);
  assert.equal(breaker.isOpen('gemini:test', 1300), true);
  assert.equal(breaker.isOpen('gemini:test', 7000), false);

  const cache = new AnalysisCache(2);
  cache.set('k1', { ok: true }, 1000, 0);
  assert.deepEqual(cache.get('k1', 500), { ok: true });
  assert.equal(cache.get('k1', 1500), null);
  assert.equal(cache.stats().hits, 1);

  const tel = new GatewayTelemetry();
  tel.record({
    at: new Date().toISOString(),
    feature: 'chart_analyst',
    tier: 'Standard',
    provider: 'gemini',
    model: 'gemini-helium',
    latencyMs: 640,
    estInputTokens: 400,
    estOutputTokens: 200,
    fallbackUsed: false,
    cached: false,
    ok: true,
  });
  const snap = tel.snapshot();
  assert.equal(snap.avgLatencyMs, 640);
  assert.ok(snap.dailySpendUsd > 0);
});

test('email unsubscribe tokens verify and opt-out clears marketing flags', () => {
  const token = signUnsubscribeToken('Trader@Example.com');
  assert.equal(verifyUnsubscribeToken(token), 'trader@example.com');
  assert.equal(verifyUnsubscribeToken(`${token}x`), null);

  updateEmailPreferences('trader@example.com', { dailyBriefOptIn: true, marketingOptIn: true });
  assert.equal(getEmailPreferences('trader@example.com').dailyBriefOptIn, true);
  updateEmailPreferences('trader@example.com', { unsubscribedAll: true });
  assert.equal(getEmailPreferences('trader@example.com').dailyBriefOptIn, false);
  assert.equal(getEmailPreferences('trader@example.com').marketingOptIn, false);

  const welcome = buildWelcomeEmail('Alex', 'https://brivs-ai.onrender.com');
  assert.ok(welcome.text.includes('?start=spy'));
  const brief = buildWatchlistBriefEmail(
    [{ symbol: 'SPY', price: 603.1, dayChangePct: 0.42, rsi14: 61.2 }],
    'https://brivs-ai.onrender.com'
  );
  assert.ok(brief.text.includes('SPY: $603.10 (+0.42%)'));
});
