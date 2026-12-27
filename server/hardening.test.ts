import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  buildContentSecurityPolicy,
  ConcurrencySemaphore,
  getAllowedOrigins,
  isOriginAllowed,
  isSafeOutboundHttpsUrl,
  sanitizeRedirectPath,
  SlidingWindowIpLimiter,
} from './securityConfig.ts';
import {
  reconcileSubscriptions,
  StripeBillingStore,
  verifyStripeWebhookSignature,
} from './stripeBilling.ts';
import {
  AnalysisTrackRecord,
  resolveTrackRecordAccess,
} from './analysisTrackRecord.ts';

test('securityConfig blocks unsafe outbound URLs and open redirects', () => {
  assert.equal(isSafeOutboundHttpsUrl('https://discord.com/api/webhooks/123'), true);
  assert.equal(isSafeOutboundHttpsUrl('http://discord.com/api/webhooks/123'), false);
  assert.equal(isSafeOutboundHttpsUrl('https://127.0.0.1/admin'), false);
  assert.equal(isSafeOutboundHttpsUrl('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isSafeOutboundHttpsUrl('https://10.0.0.5/internal'), false);
  assert.equal(isSafeOutboundHttpsUrl('https://localhost:3000/api'), false);

  assert.equal(sanitizeRedirectPath('/?view=plans'), '/?view=plans');
  assert.equal(sanitizeRedirectPath('//evil.com'), '/');
  assert.equal(sanitizeRedirectPath('https://evil.com'), '/');
  assert.equal(sanitizeRedirectPath('/\\evil'), '/');
});

test('securityConfig CSP includes Stripe checkout, Firebase Auth popup domains, and blocks object embeds', () => {
  const csp = buildContentSecurityPolicy(true);
  assert.ok(csp.includes("object-src 'none'"));
  assert.ok(csp.includes('https://checkout.stripe.com'));
  assert.ok(csp.includes('https://apis.google.com'));
  assert.ok(csp.includes('https://accounts.google.com'));
  assert.ok(csp.includes('https://*.firebaseapp.com'));
  assert.ok(csp.includes('https://*.web.app'));
  assert.ok(csp.includes("worker-src 'self' blob:"));
  assert.ok(!csp.includes("'unsafe-eval'"));
});

test('securityConfig getAllowedOrigins pairs apex and www variants for custom domains', () => {
  const prevAppUrl = process.env.APP_URL;
  process.env.APP_URL = 'https://brivsai.com';
  try {
    const allowed = getAllowedOrigins();
    assert.equal(isOriginAllowed('https://brivsai.com', allowed), true);
    assert.equal(isOriginAllowed('https://www.brivsai.com', allowed), true);
    assert.equal(isOriginAllowed('https://evil.example.com', allowed), false);
  } finally {
    if (prevAppUrl === undefined) {
      delete process.env.APP_URL;
    } else {
      process.env.APP_URL = prevAppUrl;
    }
  }
});

test('ConcurrencySemaphore limits concurrent work and rejects queue overflow', async () => {
  const sem = new ConcurrencySemaphore(1, 1);
  let releaseFirst!: () => void;
  const first = sem.run(() => new Promise<string>((resolve) => { releaseFirst = () => resolve('first'); }));
  const second = sem.run(async () => 'second');

  await assert.rejects(() => sem.run(async () => 'third'), /busy/i);
  releaseFirst();
  assert.equal(await first, 'first');
  assert.equal(await second, 'second');
});

test('SlidingWindowIpLimiter blocks bursts and resets after window', () => {
  const limiter = new SlidingWindowIpLimiter(10);
  const t0 = 1_000_000;
  assert.equal(limiter.check('1.2.3.4', 2, 10_000, t0).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 2, 10_000, t0 + 100).allowed, true);
  assert.equal(limiter.check('1.2.3.4', 2, 10_000, t0 + 200).allowed, false);
  assert.equal(limiter.check('1.2.3.4', 2, 10_000, t0 + 11_000).allowed, true);
});

test('verifyStripeWebhookSignature validates HMAC-SHA256 and blocks replay/tampering', () => {
  const secret = 'whsec_test_secret_12345';
  const payload = JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' });
  const nowSec = 1_700_000_000;
  const sigHex = crypto
    .createHmac('sha256', secret)
    .update(`${nowSec}.${payload}`, 'utf8')
    .digest('hex');
  const header = `t=${nowSec},v1=${sigHex}`;

  assert.equal(
    verifyStripeWebhookSignature({ rawBody: payload, signatureHeader: header, webhookSecret: secret, nowSec }).valid,
    true
  );
  assert.equal(
    verifyStripeWebhookSignature({ rawBody: payload + 'x', signatureHeader: header, webhookSecret: secret, nowSec }).valid,
    false
  );
  assert.equal(
    verifyStripeWebhookSignature({ rawBody: payload, signatureHeader: header, webhookSecret: secret, nowSec: nowSec + 600 }).valid,
    false
  );
});

test('StripeBillingStore enforces event idempotency and reconcileSubscriptions flags mismatches', () => {
  const store = new StripeBillingStore();
  assert.equal(store.markEventProcessed('evt_abc'), true);
  assert.equal(store.markEventProcessed('evt_abc'), false);

  const mismatches = reconcileSubscriptions({
    dbUsers: [
      { uid: 'u1', email: 'a@example.com', plan: 'Free', subscriptionStatus: 'trial' },
      { uid: 'u2', email: 'b@example.com', plan: 'Pro', subscriptionStatus: 'active' },
      { uid: 'u3', email: 'c@example.com', plan: 'Standard', subscriptionStatus: 'active' },
    ],
    stripeSubs: [
      { uid: 'u1', customerId: 'cus_1', email: 'a@example.com', status: 'active', plan: 'Standard' },
      { uid: 'u2', customerId: 'cus_2', email: 'b@example.com', status: 'canceled', plan: 'Pro' },
      { uid: 'u3', customerId: 'cus_3', email: 'c@example.com', status: 'active', plan: 'Standard' },
    ],
  });
  assert.equal(mismatches.length, 2);
  assert.equal(mismatches[0].reason, 'paid_missing_access');
  assert.equal(mismatches[1].reason, 'access_without_active_subscription');
});

test('AnalysisTrackRecord logs predictions and scores hits/misses honestly', () => {
  const tracker = new AnalysisTrackRecord(20);
  tracker.log({
    symbol: 'SPY',
    timeframe: '1D',
    analyzedAt: '2026-12-01T15:00:00Z',
    dataAsOf: '2026-12-01',
    entryClose: 500,
    bias: 'bullish',
    confidence: 'medium',
    provider: 'gemini',
    keyLevels: [{ type: 'support', price: 495 }],
  });
  tracker.log({
    symbol: 'SPY',
    timeframe: '1D',
    analyzedAt: '2026-12-02T15:00:00Z',
    dataAsOf: '2026-12-02',
    entryClose: 500,
    bias: 'bearish',
    confidence: 'low',
    provider: 'quant_fallback',
    keyLevels: [],
  });
  tracker.scoreAgainstPrice('SPY', 510, 0.5);
  const summary = tracker.summary({ symbol: 'SPY', includeBreakdowns: true });
  assert.equal(summary.totalLogged, 2);
  assert.equal(summary.hits, 1);
  assert.equal(summary.misses, 1);
  assert.equal(summary.hitRatePct, 50);
  assert.equal(summary.avgAlignedReturnPct, 0);
  assert.equal(summary.currentStreak.type, 'miss');
  assert.equal(summary.currentStreak.count, 1);
  assert.ok(summary.breakdowns);
  assert.equal(summary.breakdowns.bySymbol[0].key, 'SPY');
  assert.equal(summary.breakdowns.byBias.length, 2);
  assert.equal(summary.recent.some((r) => 'ownerUid' in r), false);

  const restored = new AnalysisTrackRecord(20);
  restored.hydrate(tracker.toJSON());
  assert.equal(restored.summary('SPY').totalLogged, 2);
});

test('AnalysisTrackRecord strips ownerUid and resolveTrackRecordAccess enforces plan tiers', () => {
  const tracker = new AnalysisTrackRecord(10);
  const logged = tracker.log({
    symbol: 'NVDA',
    timeframe: '1H',
    analyzedAt: '2026-12-10T15:00:00Z',
    dataAsOf: '2026-12-10',
    entryClose: 100,
    bias: 'bearish',
    confidence: 'high',
    provider: 'gemini',
    keyLevels: [],
    ownerUid: 'secret-uid-123',
  });
  assert.equal('ownerUid' in logged, false);
  tracker.scoreAgainstPrice('NVDA', 95, 0.5);
  const rec = tracker.summary('NVDA').recent[0];
  assert.equal(rec.outcome, 'hit');
  assert.equal(rec.returnPctSince, -5);
  assert.equal(rec.alignedReturnPct, 5);
  assert.equal('ownerUid' in rec, false);

  assert.deepEqual(resolveTrackRecordAccess('Guest'), {
    accessLevel: 'taste',
    rowLimit: 3,
    includeBreakdowns: false,
    canRescore: false,
    canExport: false,
  });
  assert.deepEqual(resolveTrackRecordAccess('Free'), {
    accessLevel: 'taste',
    rowLimit: 3,
    includeBreakdowns: false,
    canRescore: false,
    canExport: false,
  });
  assert.deepEqual(resolveTrackRecordAccess('Standard'), {
    accessLevel: 'standard',
    rowLimit: 15,
    includeBreakdowns: false,
    canRescore: false,
    canExport: false,
  });
  for (const tier of ['Pro', 'Ultimate', 'Admin']) {
    assert.deepEqual(resolveTrackRecordAccess(tier), {
      accessLevel: 'full',
      rowLimit: 250,
      includeBreakdowns: true,
      canRescore: true,
      canExport: true,
    });
  }
});
