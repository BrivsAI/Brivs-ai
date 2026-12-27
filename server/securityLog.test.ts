import test from 'node:test';
import assert from 'node:assert/strict';
import { SecurityLogStore, summarizeUserAgent, OWNER_ADMIN_EMAIL } from './securityLog';

test('SecurityLogStore protects owner account and manages team admins', () => {
  const store = new SecurityLogStore(OWNER_ADMIN_EMAIL);
  assert.equal(store.isAuthorizedAdmin(OWNER_ADMIN_EMAIL), true);
  assert.equal(store.isOwnerAdmin(OWNER_ADMIN_EMAIL), true);
  assert.equal(store.isAuthorizedAdmin('stranger@example.com'), false);

  const added = store.addTeamAdmin('Partner@Desk.io', OWNER_ADMIN_EMAIL);
  assert.equal(added.ok, true);
  assert.equal(store.isAuthorizedAdmin('partner@desk.io'), true);
  assert.equal(store.isOwnerAdmin('partner@desk.io'), false);

  const dup = store.addTeamAdmin('partner@desk.io', OWNER_ADMIN_EMAIL);
  assert.equal(dup.ok, false);

  const badEmail = store.addTeamAdmin('not-an-email', OWNER_ADMIN_EMAIL);
  assert.equal(badEmail.ok, false);

  const ownerRemove = store.removeTeamAdmin(OWNER_ADMIN_EMAIL);
  assert.equal(ownerRemove.ok, false);

  const partnerRemove = store.removeTeamAdmin('partner@desk.io');
  assert.equal(partnerRemove.ok, true);
  assert.equal(store.isAuthorizedAdmin('partner@desk.io'), false);
});

test('SecurityLogStore records login attempts, summarizes outcomes, and clears non-success entries', () => {
  const store = new SecurityLogStore();
  store.recordAttempt({ email: 'alice@example.com', outcome: 'success', userAgent: 'Mozilla/5.0 Macintosh Chrome/120' });
  store.recordAttempt({ email: 'bob@example.com', outcome: 'failed', reason: 'popup closed' });
  store.recordAttempt({ email: 'eve@example.com', outcome: 'unauthorized_admin', method: 'admin_gate', reason: 'not in team list' });
  store.recordAttempt({ email: 'bot@example.com', outcome: 'blocked', reason: 'rate limit' });

  const summary = store.getSummary();
  assert.equal(summary.total, 4);
  assert.equal(summary.successCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.unauthorizedCount, 1);
  assert.equal(summary.blockedCount, 1);

  const cleared = store.clearNonSuccess();
  assert.equal(cleared, 3);
  assert.equal(store.listAttempts().length, 1);
  assert.equal(store.listAttempts()[0].email, 'alice@example.com');
});

test('summarizeUserAgent detects browser and OS concisely', () => {
  assert.equal(summarizeUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1'), 'Safari · iOS');
  assert.equal(summarizeUserAgent('Mozilla/5.0 (Windows NT 10.0) Edg/120.0'), 'Edge · Windows');
  assert.equal(summarizeUserAgent(''), 'Unknown device');
});
