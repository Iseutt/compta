import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  profitOf, payoutOf, computeStats, streaks, balanceSeries,
  profitByMonth, profitBySport, oddsBuckets, monthResult, round2,
} from '../js/stats.js';

const bet = (status, stake, odds, settledAt, extra = {}) =>
  ({ status, stake, odds, placedAt: settledAt?.slice(0, 10) || '2026-12-01', settledAt, ...extra });

const sample = [
  bet('won', 10, 2.0, '2026-11-01T10:00:00Z', { sport: 'Football' }),
  bet('lost', 20, 1.5, '2026-11-02T10:00:00Z', { sport: 'Football' }),
  bet('won', 5, 3.5, '2026-12-03T10:00:00Z', { sport: 'Tennis' }),
  bet('won', 10, 1.2, '2026-12-04T10:00:00Z', { sport: 'Tennis' }),
  bet('pending', 15, 2.2, null),
];

test('profit and payout', () => {
  assert.equal(profitOf(bet('won', 10, 2.5)), 15);
  assert.equal(payoutOf(bet('won', 10, 2.5)), 25);
  assert.equal(profitOf(bet('lost', 10, 2.5)), -10);
  assert.equal(profitOf(bet('pending', 10, 2.5)), 0);
});

test('computeStats', () => {
  const s = computeStats(sample, { startingBankroll: 100 });
  assert.equal(s.settledCount, 4);
  assert.equal(s.wonCount, 3);
  assert.equal(s.pendingCount, 1);
  assert.equal(s.atStake, 15);
  assert.equal(s.totalStaked, 45);
  assert.equal(round2(s.netProfit), 4.5); // 10 - 20 + 12.5 + 2
  assert.equal(round2(s.balance), 104.5);
  assert.equal(round2(s.roi), 0.1);
  assert.equal(s.winRate, 0.75);
  assert.equal(s.biggestWin, 12.5);
  assert.equal(s.biggestLoss, -20);
  assert.equal(round2(s.avgOdds), 2.05);
});

test('empty stats do not crash', () => {
  const s = computeStats([]);
  assert.equal(s.roi, 0);
  assert.equal(s.winRate, 0);
  assert.equal(s.streaks.current, null);
});

test('streaks', () => {
  const st = streaks(sample);
  assert.deepEqual(st.current, { type: 'won', count: 2 });
  assert.equal(st.longestWin, 2);
  assert.equal(st.longestLoss, 1);
});

test('balance series', () => {
  const pts = balanceSeries(sample, 100);
  assert.deepEqual(pts.map((p) => p.balance), [100, 110, 90, 102.5, 104.5]);
});

test('groupings', () => {
  assert.deepEqual(profitByMonth(sample), [
    { label: '2026-11', profit: -10 },
    { label: '2026-12', profit: 14.5 },
  ]);
  assert.deepEqual(profitBySport(sample).map((x) => x.label), ['Tennis', 'Football']);
  const b = oddsBuckets(sample);
  assert.equal(b[0].count, 1); // 1.2
  assert.equal(b[1].count, 1); // 1.5
  assert.equal(b[2].count, 1); // 2.0
  assert.equal(b[3].count, 1); // 3.5
});

test('month result', () => {
  assert.equal(monthResult(sample, new Date('2026-11-15T00:00:00Z')), -10);
  assert.equal(monthResult(sample, new Date('2026-12-15T00:00:00Z')), 14.5);
});
