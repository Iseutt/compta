// Pure KPI functions. No DOM, no Firebase: safe to unit test with node --test.

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function payoutOf(bet) {
  return bet.status === 'won' ? bet.stake * bet.odds : 0;
}

export function profitOf(bet) {
  if (bet.status === 'won') return bet.stake * (bet.odds - 1);
  if (bet.status === 'lost') return -bet.stake;
  return 0;
}

const isSettled = (b) => b.status === 'won' || b.status === 'lost';
const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);

// Settled bets in the order they were settled (falls back to placed date).
export function settledChrono(bets) {
  return bets
    .filter(isSettled)
    .slice()
    .sort((a, b) => {
      const ka = a.settledAt || a.placedAt || '';
      const kb = b.settledAt || b.placedAt || '';
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
}

export function streaks(bets) {
  const seq = settledChrono(bets);
  let longestWin = 0, longestLoss = 0, run = 0, prev = null;
  for (const b of seq) {
    run = b.status === prev ? run + 1 : 1;
    prev = b.status;
    if (prev === 'won') longestWin = Math.max(longestWin, run);
    else longestLoss = Math.max(longestLoss, run);
  }
  return { current: prev ? { type: prev, count: run } : null, longestWin, longestLoss };
}

export function computeStats(bets, settings = {}) {
  const start = Number(settings.startingBankroll) || 0;
  const settled = bets.filter(isSettled);
  const won = settled.filter((b) => b.status === 'won');
  const lost = settled.filter((b) => b.status === 'lost');
  const pending = bets.filter((b) => b.status === 'pending');

  const totalStaked = settled.reduce((s, b) => s + b.stake, 0);
  const netProfit = settled.reduce((s, b) => s + profitOf(b), 0);
  const profits = settled.map(profitOf);
  const winRate = settled.length ? won.length / settled.length : 0;
  const avgImplied = avg(settled.map((b) => 1 / b.odds));

  return {
    count: bets.length,
    settledCount: settled.length,
    wonCount: won.length,
    lostCount: lost.length,
    pendingCount: pending.length,
    atStake: pending.reduce((s, b) => s + b.stake, 0),
    potentialPayout: pending.reduce((s, b) => s + b.stake * b.odds, 0),
    totalStaked,
    totalReturned: won.reduce((s, b) => s + payoutOf(b), 0),
    lostStaked: lost.reduce((s, b) => s + b.stake, 0),
    netProfit,
    balance: start + netProfit,
    startingBankroll: start,
    roi: totalStaked ? netProfit / totalStaked : 0,
    winRate,
    avgImplied, // win rate you need to break even at your average odds
    avgOdds: avg(settled.map((b) => b.odds)),
    avgOddsWon: avg(won.map((b) => b.odds)),
    avgOddsLost: avg(lost.map((b) => b.odds)),
    avgStake: avg(bets.map((b) => b.stake)),
    biggestWin: won.length ? Math.max(...won.map(profitOf)) : 0,
    biggestLoss: lost.length ? Math.min(...lost.map(profitOf)) : 0,
    bestDay: profits.length ? Math.max(0, ...Object.values(groupProfit(settled, dayKey))) : 0,
    streaks: streaks(bets),
  };
}

const dayKey = (b) => (b.settledAt || b.placedAt || '').slice(0, 10);
const monthKey = (b) => (b.settledAt || b.placedAt || '').slice(0, 7);

function groupProfit(settled, keyFn) {
  const out = {};
  for (const b of settled) {
    const k = keyFn(b);
    out[k] = (out[k] || 0) + profitOf(b);
  }
  return out;
}

// [{label, balance}] starting point + one point per settled bet.
export function balanceSeries(bets, startingBankroll = 0) {
  let bal = Number(startingBankroll) || 0;
  const pts = [{ label: 'Start', balance: round2(bal) }];
  for (const b of settledChrono(bets)) {
    bal += profitOf(b);
    pts.push({ label: dayKey(b), balance: round2(bal) });
  }
  return pts;
}

export function profitByMonth(bets) {
  const g = groupProfit(bets.filter(isSettled), monthKey);
  return Object.keys(g).sort().map((k) => ({ label: k, profit: round2(g[k]) }));
}

export function profitBySport(bets) {
  const g = groupProfit(bets.filter(isSettled), (b) => b.sport || 'Other');
  return Object.keys(g)
    .map((k) => ({ label: k, profit: round2(g[k]) }))
    .sort((a, b) => b.profit - a.profit);
}

export const ODDS_BUCKETS = [
  { label: '< 1.50', min: 0, max: 1.5 },
  { label: '1.50 – 1.99', min: 1.5, max: 2 },
  { label: '2.00 – 2.99', min: 2, max: 3 },
  { label: '3.00 +', min: 3, max: Infinity },
];

export function oddsBuckets(bets) {
  const settled = bets.filter(isSettled);
  return ODDS_BUCKETS.map(({ label, min, max }) => {
    const inB = settled.filter((b) => b.odds >= min && b.odds < max);
    const w = inB.filter((b) => b.status === 'won').length;
    return {
      label,
      count: inB.length,
      winRate: inB.length ? w / inB.length : 0,
      profit: round2(inB.reduce((s, b) => s + profitOf(b), 0)),
    };
  });
}

// Net result of bets settled in the month of `now` (negative = loss).
export function monthResult(bets, now = new Date()) {
  const ym = now.toISOString().slice(0, 7);
  return bets
    .filter(isSettled)
    .filter((b) => monthKey(b) === ym)
    .reduce((s, b) => s + profitOf(b), 0);
}
