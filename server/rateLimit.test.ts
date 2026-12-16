import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEffectiveTier, UsageLimiter } from './rateLimit.ts';

test('resolveEffectiveTier enforces verified admin and active paid subscriptions', () => {
  assert.equal(resolveEffectiveTier({ isAuthenticated: false }), 'Guest');
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'azelaicacid14@gmail.com',
      emailVerified: true,
      plan: 'Free',
    }),
    'Admin'
  );
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'azelaicacid14@gmail.com',
      emailVerified: false,
      plan: 'Ultimate',
      subscriptionStatus: 'trial',
    }),
    'Free'
  );
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'buyer@example.com',
      emailVerified: true,
      plan: 'Pro',
      subscriptionStatus: 'trial',
    }),
    'Free'
  );
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'buyer@example.com',
      emailVerified: true,
      plan: 'Pro',
      subscriptionStatus: 'active',
    }),
    'Pro'
  );
  const now = 1_700_000_000_000;
  // Valid 24h provisional Venmo pass
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'buyer@example.com',
      emailVerified: true,
      plan: 'Pro',
      subscriptionStatus: 'pending',
      pendingRequestStatus: 'pending',
      pendingCreatedAtMs: now - 2 * 60 * 60 * 1000,
      now,
    }),
    'Pro'
  );
  // Expired after 24h falls back to Free
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'buyer@example.com',
      emailVerified: true,
      plan: 'Pro',
      subscriptionStatus: 'pending',
      pendingRequestStatus: 'pending',
      pendingCreatedAtMs: now - 25 * 60 * 60 * 1000,
      now,
    }),
    'Free'
  );
  // Admin-declined payment request immediately revokes provisional access
  assert.equal(
    resolveEffectiveTier({
      isAuthenticated: true,
      email: 'buyer@example.com',
      emailVerified: true,
      plan: 'Pro',
      subscriptionStatus: 'pending',
      pendingRequestStatus: 'declined',
      pendingCreatedAtMs: now - 10 * 60 * 1000,
      now,
    }),
    'Free'
  );
});

test('UsageLimiter blocks burst flooding and respects tier quotas', () => {
  const limiter = new UsageLimiter();
  const baseTime = 1_700_000_000_000;

  assert.equal(limiter.checkAndConsumeBurst('ip:1.2.3.4', 2, baseTime).allowed, true);
  assert.equal(limiter.checkAndConsumeBurst('ip:1.2.3.4', 2, baseTime + 500).allowed, true);
  const blocked = limiter.checkAndConsumeBurst('ip:1.2.3.4', 2, baseTime + 1000);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.status, 429);

  // Window expires after 60s
  assert.equal(limiter.checkAndConsumeBurst('ip:1.2.3.4', 2, baseTime + 61_000).allowed, true);

  // Free user quota blocked at 12 persisted messages
  const quotaBlocked = limiter.checkQuota({
    key: 'uid:user1',
    tier: 'Free',
    kind: 'message',
    persistedMessages: 12,
    now: baseTime,
  });
  assert.equal(quotaBlocked.allowed, false);
  assert.equal(quotaBlocked.status, 402);

  // Admin never blocked by monthly quota
  assert.equal(
    limiter.checkQuota({
      key: 'uid:admin',
      tier: 'Admin',
      kind: 'message',
      persistedMessages: 50000,
      now: baseTime,
    }).allowed,
    true
  );
});
