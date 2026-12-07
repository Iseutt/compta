import * as fb from './firebase.js';
import { computeStats, profitOf, monthResult } from './stats.js';
import { renderCharts } from './charts.js';

const $ = (sel) => document.querySelector(sel);
const eur = (n) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const pct = (n) => `${(n * 100).toFixed(1).replace('.', ',')} %`;
const odds = (n) => Number(n).toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('fr-FR') : '');
const signed = (n) => `<span class="${n > 0 ? 'pos arrow-up' : n < 0 ? 'neg arrow-down' : ''}">${n > 0 ? '+' : ''}${eur(n)}</span>`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const state = { bets: [], settings: {}, tab: 'new', selected: null, unsub: [] };

/* ---------- Boot & auth ---------- */
function show(id) {
  for (const s of ['#setup-screen', '#login-screen', '#app']) $(s).classList.toggle('hidden', s !== id);
}

if (!fb.isConfigured) {
  show('#setup-screen');
} else {
  fb.onUser((user) => {
    state.unsub.forEach((u) => u());
    state.unsub = [];
    if (!user) {
      $('#user-box').classList.add('hidden');
      show('#login-screen');
      return;
    }
    $('#user-name').textContent = user.displayName || user.email;
    $('#user-box').classList.remove('hidden');
    show('#app');
    const onErr = (e) => toast(`Database error: ${e.code || e.message}`);
    state.unsub.push(fb.watchBets((bets) => { state.bets = bets; renderAll(); }, onErr));
    state.unsub.push(fb.watchSettings((s) => { state.settings = s; fillSettings(); renderAll(); }, onErr));
  });
}

$('#login-btn').addEventListener('click', async () => {
  $('#login-error').textContent = '';
  try { await fb.login(); } catch (e) { $('#login-error').textContent = e.code || e.message; }
});
$('#logout-btn').addEventListener('click', () => fb.logout());

/* ---------- Tabs ---------- */
document.querySelectorAll('.tab').forEach((btn) =>
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${state.tab}`));
    if (state.tab === 'perf') renderPerf();
  }),
);

/* ---------- New bet ---------- */
const form = $('#bet-form');
form.placedAt.value = today();

function updatePotential() {
  const stake = parseFloat(form.stake.value) || 0;
  const o = parseFloat(form.odds.value) || 0;
  $('#potential-payout').textContent = eur(stake * o);
  $('#potential-profit').textContent = eur(o ? stake * (o - 1) : 0);
}
form.stake.addEventListener('input', updatePotential);
form.odds.addEventListener('input', updatePotential);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const stake = parseFloat(form.stake.value);
  const o = parseFloat(form.odds.value);
  if (!(stake > 0) || !(o > 1)) { $('#form-msg').textContent = 'Stake must be > 0 and odds > 1.'; return; }
  const bet = {
    label: form.label.value.trim(),
    sport: form.sport.value.trim() || 'Other',
    bookmaker: form.bookmaker.value.trim(),
    stake: Math.round(stake * 100) / 100,
    odds: Math.round(o * 100) / 100,
    placedAt: form.placedAt.value || today(),
  };
  const btn = form.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    await fb.addBet(bet);
    form.reset();
    form.placedAt.value = today();
    form.sport.value = bet.sport;
    updatePotential();
    $('#form-msg').textContent = `Bet placed: ${bet.label} (${eur(bet.stake)} @ ${odds(bet.odds)}). It is now in Pending.`;
  } catch (err) {
    $('#form-msg').textContent = `Error: ${err.code || err.message}`;
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Rendering ---------- */
function renderAll() {
  const st = computeStats(state.bets, state.settings);
  renderSummary(st);
  renderBanner();
  renderPending(st);
  renderOver();
  if (state.tab === 'perf') renderPerf(st);
}

function stat(label, value, sub = '', cls = '') {
  return `<div class="stat ${cls}"><div class="label">${label}</div><div class="value">${value}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}

function renderSummary(st) {
  $('#summary').innerHTML = [
    stat('Balance', eur(st.balance), `start ${eur(st.startingBankroll)}`, 'hero'),
    stat('Net profit', signed(st.netProfit), `ROI ${pct(st.roi)}`),
    stat('Win rate', st.settledCount ? pct(st.winRate) : '–', `${st.wonCount} W · ${st.lostCount} L`),
    stat('At stake', eur(st.atStake), `${st.pendingCount} pending`),
  ].join('');
  $('#pending-badge').textContent = st.pendingCount;
}

function renderBanner() {
  const limit = Number(state.settings.monthlyLossLimit) || 0;
  const res = monthResult(state.bets);
  const banner = $('#limit-banner');
  if (limit > 0 && -res >= limit) {
    banner.innerHTML = `⚠ Monthly loss limit reached: you are down ${eur(-res)} this month (limit ${eur(limit)}). Time to take a break.`;
    banner.classList.remove('hidden');
  } else if (limit > 0 && -res >= limit * 0.8) {
    banner.innerHTML = `⚠ Careful: down ${eur(-res)} this month, ${eur(limit + res)} left before your ${eur(limit)} limit.`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function renderPending(st) {
  const pending = state.bets
    .filter((b) => b.status === 'pending')
    .sort((a, b) => (b.placedAt || '').localeCompare(a.placedAt || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  $('#pending-total').innerHTML = `${eur(st.atStake)} at stake · potential payout <b>${eur(st.potentialPayout)}</b>`;
  $('#pending-list').innerHTML = pending.length
    ? pending.map((b) => `
      <button class="bet-card" data-id="${b.id}">
        <div class="title">${esc(b.label)}</div>
        <div class="meta">${esc(b.sport)}${b.bookmaker ? ' · ' + esc(b.bookmaker) : ''} · ${fmtDate(b.placedAt)}</div>
        <div class="nums"><span>${eur(b.stake)} @ ${odds(b.odds)}</span><b>→ ${eur(b.stake * b.odds)}</b></div>
      </button>`).join('')
    : '<p class="muted empty">No pending bets. Place one in “New bet”.</p>';
}

function renderOver() {
  const fs = $('#filter-status').value;
  const fsp = $('#filter-sport').value;
  const settled = state.bets.filter((b) => b.status !== 'pending');
  const sports = [...new Set(settled.map((b) => b.sport || 'Other'))].sort();
  $('#filter-sport').innerHTML = '<option value="all">All sports</option>' +
    sports.map((s) => `<option ${s === fsp ? 'selected' : ''}>${esc(s)}</option>`).join('');
  const rows = settled
    .filter((b) => fs === 'all' || b.status === fs)
    .filter((b) => fsp === 'all' || (b.sport || 'Other') === fsp)
    .sort((a, b) => (b.settledAt || '').localeCompare(a.settledAt || ''));
  $('#over-empty').classList.toggle('hidden', rows.length > 0);
  $('#over-body').innerHTML = rows.map((b) => `
    <tr>
      <td>${fmtDate(b.settledAt || b.placedAt)}</td>
      <td>${esc(b.label)}</td>
      <td>${esc(b.sport)}</td>
      <td class="num">${eur(b.stake)}</td>
      <td class="num">${odds(b.odds)}</td>
      <td><span class="pill ${b.status}">${b.status === 'won' ? 'Won' : 'Lost'}</span></td>
      <td class="num">${signed(profitOf(b))}</td>
      <td><div class="row-actions">
        <button class="btn ghost small" data-reopen="${b.id}" title="Move back to pending">↺</button>
        <button class="btn ghost small danger-text" data-del="${b.id}" title="Delete">🗑</button>
      </div></td>
    </tr>`).join('');
}
$('#filter-status').addEventListener('change', renderOver);
$('#filter-sport').addEventListener('change', renderOver);

$('#over-body').addEventListener('click', async (e) => {
  const reopen = e.target.closest('[data-reopen]');
  const del = e.target.closest('[data-del]');
  try {
    if (reopen) { await fb.reopenBet(reopen.dataset.reopen); toast('Bet moved back to Pending'); }
    if (del) {
      if (del.dataset.armed) { await fb.removeBet(del.dataset.del); toast('Bet deleted'); }
      else { del.dataset.armed = '1'; del.textContent = 'Sure?'; setTimeout(() => { delete del.dataset.armed; del.textContent = '🗑'; }, 3000); }
    }
  } catch (err) { toast(`Error: ${err.code || err.message}`); }
});

function renderPerf(st = computeStats(state.bets, state.settings)) {
  const s = st.streaks;
  const cur = s.current ? `${s.current.count} ${s.current.type === 'won' ? 'win' : 'loss'}${s.current.count > 1 ? (s.current.type === 'won' ? 's' : 'es') : ''}` : '–';
  const edge = st.winRate - st.avgImplied;
  $('#kpi-grid').innerHTML = [
    stat('Balance', eur(st.balance), `start ${eur(st.startingBankroll)}`, 'hero'),
    stat('Net profit', signed(st.netProfit)),
    stat('ROI', st.totalStaked ? `<span class="${st.roi >= 0 ? 'pos' : 'neg'}">${pct(st.roi)}</span>` : '–', 'profit ÷ total staked'),
    stat('Total staked', eur(st.totalStaked), `returned ${eur(st.totalReturned)}`),
    stat('Bets', st.count, `${st.wonCount} won · ${st.lostCount} lost · ${st.pendingCount} pending`),
    stat('Win rate', st.settledCount ? pct(st.winRate) : '–',
      st.settledCount ? `break-even needs ${pct(st.avgImplied)}` : ''),
    stat('Edge vs odds', st.settledCount ? `<span class="${edge >= 0 ? 'pos' : 'neg'}">${edge >= 0 ? '+' : ''}${(edge * 100).toFixed(1)} pts</span>` : '–', 'win rate − implied probability'),
    stat('Avg odds', st.settledCount ? odds(st.avgOdds) : '–',
      st.settledCount ? `won ${st.wonCount ? odds(st.avgOddsWon) : '–'} · lost ${st.lostCount ? odds(st.avgOddsLost) : '–'}` : ''),
    stat('Avg stake', eur(st.avgStake)),
    stat('Biggest win', st.wonCount ? signed(st.biggestWin) : '–'),
    stat('Biggest loss', st.lostCount ? signed(st.biggestLoss) : '–'),
    stat('Current streak', cur, `best ${s.longestWin} W · worst ${s.longestLoss} L`),
    stat('At stake now', eur(st.atStake), `potential ${eur(st.potentialPayout)}`),
    stat('This month', signed(monthResult(state.bets))),
  ].join('');

  const total = st.wonCount + st.lostCount;
  const wp = total ? (st.wonCount / total) * 100 : 0;
  $('#wl-split').innerHTML = total ? `
    <div class="split-big">${pct(st.winRate)} <span class="muted" style="font-size:1rem;font-weight:400">won</span></div>
    <div class="split-bar" role="img" aria-label="${st.wonCount} won, ${st.lostCount} lost">
      <div style="flex:${wp};background:#338ced" title="Won: ${st.wonCount}"></div>
      <div style="flex:${100 - wp};background:#eb6263" title="Lost: ${st.lostCount}"></div>
    </div>
    <div class="split-legend">
      <span><span class="dot" style="background:#338ced"></span>Won ${st.wonCount} · ${eur(st.totalReturned)} returned</span>
      <span><span class="dot" style="background:#eb6263"></span>Lost ${st.lostCount} · ${eur(st.lostStaked)} lost</span>
    </div>` : '<p class="muted">No settled bets yet.</p>';

  $('#odds-note').textContent = 'Break-even win rate = 1 ÷ odds: 67% at 1.50, 50% at 2.00, 33% at 3.00.';
  renderCharts(state.bets, state.settings);
}

/* ---------- Settle modal ---------- */
$('#pending-list').addEventListener('click', (e) => {
  const card = e.target.closest('.bet-card');
  if (card) openModal(card.dataset.id);
});

function openModal(id) {
  const b = state.bets.find((x) => x.id === id);
  if (!b) return;
  state.selected = id;
  $('#modal-bet').innerHTML = `
    <div class="title" id="modal-title">${esc(b.label)}</div>
    <div class="muted">${esc(b.sport)}${b.bookmaker ? ' · ' + esc(b.bookmaker) : ''} · ${fmtDate(b.placedAt)}</div>
    <div class="nums">
      <div><small>Stake</small><b>${eur(b.stake)}</b></div>
      <div><small>Odds</small><b>${odds(b.odds)}</b></div>
      <div><small>Payout</small><b>${eur(b.stake * b.odds)}</b></div>
    </div>`;
  resetDelete();
  $('#modal').classList.remove('hidden');
  $('#btn-winner').focus();
}
function closeModal() { $('#modal').classList.add('hidden'); state.selected = null; }
function resetDelete() { const d = $('#btn-delete'); delete d.dataset.armed; d.textContent = 'Delete this bet'; }

async function settle(won) {
  const id = state.selected;
  const b = state.bets.find((x) => x.id === id);
  closeModal();
  try {
    await fb.settleBet(id, won);
    toast(won ? `🎉 Winner! +${eur(b.stake * (b.odds - 1))}` : `Lost ${eur(b.stake)}`);
  } catch (err) { toast(`Error: ${err.code || err.message}`); }
}
$('#btn-winner').addEventListener('click', () => settle(true));
$('#btn-loser').addEventListener('click', () => settle(false));
$('#modal-close').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.selected) closeModal(); });
$('#btn-delete').addEventListener('click', async (e) => {
  const d = e.currentTarget;
  if (!d.dataset.armed) { d.dataset.armed = '1'; d.textContent = 'Click again to confirm delete'; return; }
  const id = state.selected;
  closeModal();
  try { await fb.removeBet(id); toast('Bet deleted'); } catch (err) { toast(`Error: ${err.code || err.message}`); }
});

/* ---------- Settings ---------- */
const sForm = $('#settings-form');
function fillSettings() {
  if (document.activeElement && sForm.contains(document.activeElement)) return;
  sForm.startingBankroll.value = state.settings.startingBankroll ?? '';
  sForm.monthlyLossLimit.value = state.settings.monthlyLossLimit ?? '';
}
sForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await fb.saveSettings({
      startingBankroll: parseFloat(sForm.startingBankroll.value) || 0,
      monthlyLossLimit: parseFloat(sForm.monthlyLossLimit.value) || 0,
    });
    $('#settings-msg').textContent = 'Saved.';
    setTimeout(() => ($('#settings-msg').textContent = ''), 2500);
  } catch (err) { $('#settings-msg').textContent = `Error: ${err.code || err.message}`; }
});

$('#export-btn').addEventListener('click', () => {
  const data = JSON.stringify({ exportedAt: new Date().toISOString(), settings: state.settings, bets: state.bets }, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `gamble-world-${today()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

/* ---------- Toast ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
}
