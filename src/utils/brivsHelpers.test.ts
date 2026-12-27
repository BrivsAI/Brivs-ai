import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenmoPayUrl,
  computeAdminRevenueSummary,
  computeDefaultRenewalIso,
  daysUntilRenewal,
  formatRenewalDate,
  generateAccessCode,
  getPlanDefinition,
  getPlanMonthlyMrrUsd,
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
  const teamCode = generateAccessCode('Team');
  assert.match(teamCode, /^BRIVS-TEAM-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const masked = maskAccessCode(code);
  assert.match(masked, /^BRIVS-PRO-••••-[A-Z0-9]{4}$/);

  const hashA = await hashAccessCode(code);
  const hashB = await hashAccessCode(`  ${code.toLowerCase()}  `);
  assert.equal(hashA.length, 64);
  assert.equal(hashA, hashB);
});

test('getPlanDefinition returns $10/$25/$50/$250yr pricing and handles legacy Starter tier', () => {
  assert.equal(getPlanDefinition('Free').monthlyMessages, 12);
  assert.equal(getPlanDefinition('Standard').priceUsd, 10);
  assert.equal(getPlanDefinition('Starter').priceUsd, 10);
  assert.equal(normalizePlanTier('Starter'), 'Standard');
  assert.equal(getPlanDefinition('Pro').priceUsd, 25);
  assert.equal(getPlanDefinition('Ultimate').priceUsd, 50);
  assert.equal(getPlanDefinition('Team').priceUsd, 250);
  assert.equal(normalizePlanTier('Team'), 'Team');
  assert.equal(getPlanMonthlyMrrUsd('Team'), 20.83);
});

test('renewal date helpers compute annual/monthly renewals and days remaining', () => {
  const startMs = Date.UTC(2026, 11, 27);
  assert.equal(computeDefaultRenewalIso('Free', startMs), null);
  const monthlyIso = computeDefaultRenewalIso('Pro', startMs);
  assert.ok(monthlyIso && monthlyIso.startsWith('2027-01-27'));
  const annualIso = computeDefaultRenewalIso('Team', startMs);
  assert.ok(annualIso && annualIso.startsWith('2027-12-27'));
  assert.equal(daysUntilRenewal(annualIso, startMs), 365);
  assert.match(formatRenewalDate(annualIso), /2027/);
  assert.equal(formatRenewalDate(null), 'No renewal date');
});

test('computeAdminRevenueSummary computes MRR, pipeline, conversion, and excludes admin', () => {
  const summary = computeAdminRevenueSummary(
    [
      { email: 'azelaicacid14@gmail.com', plan: 'Ultimate', subscriptionStatus: 'active', messagesUsed: 500, analysesUsed: 50 },
      { email: 'a@example.com', plan: 'Standard', subscriptionStatus: 'active', messagesUsed: 40, analysesUsed: 5 },
      { email: 'b@example.com', plan: 'Pro', subscriptionStatus: 'active', messagesUsed: 100, analysesUsed: 12 },
      { email: 'c@example.com', plan: 'Ultimate', subscriptionStatus: 'pending', messagesUsed: 10, analysesUsed: 1 },
      { email: 'd@example.com', plan: 'Free', subscriptionStatus: 'trial', messagesUsed: 5, analysesUsed: 0 },
      { email: 't@example.com', plan: 'Team', subscriptionStatus: 'active', messagesUsed: 20, analysesUsed: 3 },
    ],
    [
      { plan: 'Standard', amountUsd: 10, status: 'approved' },
      { plan: 'Pro', amountUsd: 25, status: 'approved' },
      { plan: 'Ultimate', amountUsd: 50, status: 'pending' },
      { plan: 'Pro', amountUsd: 25, status: 'declined' },
    ]
  );

  assert.equal(summary.totalUsers, 5);
  assert.equal(summary.paidUsers, 3);
  assert.equal(summary.pendingPassUsers, 1);
  assert.equal(summary.mrrUsd, 55.83);
  assert.equal(summary.approvedRevenueUsd, 35);
  assert.equal(summary.pendingPipelineUsd, 50);
  assert.equal(summary.conversionRatePct, 60);
  assert.equal(summary.totalMessages, 175);
});
