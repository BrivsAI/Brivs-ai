import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVenmoPayUrl,
  generateAccessCode,
  getPlanDefinition,
  hashAccessCode,
  maskAccessCode,
} from './brivsHelpers';

test('buildVenmoPayUrl formats Brivs44 deep link cleanly', () => {
  const url = buildVenmoPayUrl('@Brivs44', 29, 'BRIVS-ABC12 Pro');
  assert.match(url, /^https:\/\/venmo\.com\/u\/Brivs44\?/);
  assert.match(url, /txn=pay/);
  assert.match(url, /amount=29\.00/);
  assert.match(url, /note=BRIVS-ABC12\+Pro/);
});

test('access code generation, masking, and SHA-256 hashing are deterministic', async () => {
  const code = generateAccessCode('Pro');
  assert.match(code, /^BRIVS-PRO-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

  const masked = maskAccessCode(code);
  assert.match(masked, /^BRIVS-PRO-••••-[A-Z0-9]{4}$/);

  const hashA = await hashAccessCode(code);
  const hashB = await hashAccessCode(`  ${code.toLowerCase()}  `);
  assert.equal(hashA.length, 64);
  assert.equal(hashA, hashB);
});

test('getPlanDefinition returns limits for Free and paid tiers', () => {
  assert.equal(getPlanDefinition('Free').monthlyMessages, 12);
  assert.equal(getPlanDefinition('Starter').priceUsd, 12);
  assert.equal(getPlanDefinition('Pro').priceUsd, 29);
  assert.equal(getPlanDefinition('Ultimate').priceUsd, 59);
});
