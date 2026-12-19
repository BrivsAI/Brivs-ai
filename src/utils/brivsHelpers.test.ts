import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenmoPayUrl,
  computeAdminRevenueSummary,
  generateAccessCode,
  getPlanDefinition,
  hashAccessCode,
  maskAccessCode,
  normalizePlanTier,
} from './brivsHelpers';

test('buildVenmoPayUrl formats Brivs44 deep link cleanly', () => {
  const url = buildVenmoPayUrl('@Brivs44', 15, 'BRIVS-ABC12 Pro');
  assert.match(url, /^https:\/\/venmo\.com\/u\/Brivs44\?/);
  assert.match(url, /txn=pay/);
  assert.match(url, /amount=15\.00/);
  assert.match(url, /note=BRIVS-ABC12\+Pro/);
});

test('access code generation, masking, and SHA-256 hashing are deterministic', async () => {
  const code = generateAccessCode('Pro');
  assert.match(code, /^BRIVS-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  const stdCode = generateAccessCode('Standard');
  assert.match(stdCode, /^BRIVS-STD-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const masked = maskAccessCode(code);
  assert.match(masked, /^BRIVS-PRO-••••-[A-Z0-9]{4}$/);

  const hashA = await hashAccessCode(code);
  const hashB = await hashAccessCode(`  ${code.toLowerCase()}  `);
  assert.equal(hashA.length, 64);
  assert.equal(hashA, hashB);
});

test('getPlanDefinition returns $5/$15/$35 pricing and handles legacy Starter tier', () => {
  assert.equal(getPlanDefinition('Free').monthlyMessages, 12);
  assert.equal(getPlanDefinition('Standard').priceUsd, 5);
  assert.equal(getPlanDefinition('Starter').priceUsd, 5);
  assert.equal(normalizePlanTier('Starter'), 'Standard');
  assert.equal(getPlanDefinition('Pro').priceUsd, 15);
  assert.equal(getPlanDefinition('Ultimate').priceUsd, 35);
});

test('computeAdminRevenueSummary computes MRR, pipeline, conversion, and excludes admin', () => {
  const summary = computeAdminRevenueSummary(
    [
      { email: 'azelaicacid14@gmail.com', plan: 'Ultimate', subscriptionStatus: 'active', messagesUsed: 500, analysesUsed: 50 },
      { email: 'a@example.com', plan: 'Standard', subscriptionStatus: 'active', messagesUsed: 40, analysesUsed: 5 },
      { email: 'b@example.com', plan: 'Pro', subscriptionStatus: 'active', messagesUsed: 100, analysesUsed: 12 },
      { email: 'c@example.com', plan: 'Ultimate', subscriptionStatus: 'pending', messagesUsed: 10, analysesUsed: 1 },
      { email: 'd@example.com', plan: 'Free', subscriptionStatus: 'trial', messagesUsed: 5, analysesUsed: 0 },
    ],
    [
      { plan: 'Standard', amountUsd: 5, status: 'approved' },
      { plan: 'Pro', amountUsd: 15, status: 'approved' },
      { plan: 'Ultimate', amountUsd: 35, status: 'pending' },
      { plan: 'Pro', amountUsd: 15, status: 'declined' },
    ]
  );

  assert.equal(summary.totalUsers, 4);
  assert.equal(summary.paidUsers, 2);
  assert.equal(summary.pendingPassUsers, 1);
  assert.equal(summary.mrrUsd, 20);
  assert.equal(summary.approvedRevenueUsd, 20);
  assert.equal(summary.pendingPipelineUsd, 35);
  assert.equal(summary.conversionRatePct, 50);
  assert.equal(summary.totalMessages, 155);
});
