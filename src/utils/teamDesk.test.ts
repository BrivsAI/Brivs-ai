import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTeamSeat,
  buildTeamBriefingMarkdown,
  createDefaultTeamData,
  removeTeamSeat,
  TEAM_MAX_SEATS,
} from './teamDesk';

test('addTeamSeat enforces valid email, uniqueness, and 5-seat limit', () => {
  let seats = createDefaultTeamData('owner@desk.com', 'Owner').seats;
  assert.equal(seats.length, 1);

  assert.equal(addTeamSeat(seats, 'bad-email', 'Bad', 'Trader').ok, false);
  assert.equal(addTeamSeat(seats, 'owner@desk.com', 'Dup', 'Trader').ok, false);

  for (let i = 1; i <= 4; i++) {
    const res = addTeamSeat(seats, `member${i}@desk.com`, `Member ${i}`, i % 2 === 0 ? 'Analyst' : 'Trader');
    assert.equal(res.ok, true);
    if (res.ok) seats = res.seats;
  }
  assert.equal(seats.length, TEAM_MAX_SEATS);
  assert.equal(addTeamSeat(seats, 'sixth@desk.com', 'Sixth', 'Trader').ok, false);

  const afterRemoveOwner = removeTeamSeat(seats, 'owner@desk.com');
  assert.equal(afterRemoveOwner.length, TEAM_MAX_SEATS);

  const afterRemoveMember = removeTeamSeat(seats, 'member1@desk.com');
  assert.equal(afterRemoveMember.length, TEAM_MAX_SEATS - 1);
});

test('buildTeamBriefingMarkdown formats setups and includes disclaimer', () => {
  const data = createDefaultTeamData('owner@desk.com', 'Alex');
  const md = buildTeamBriefingMarkdown(data, '2026-12-27');
  assert.ok(md.includes('BRIVS Trading Desk'));
  assert.ok(md.includes('SPY (Bullish · 1D)'));
  assert.ok(md.includes('not financial advice'));
  assert.ok(md.includes('2026-12-27'));
});
