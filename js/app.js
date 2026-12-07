import * as fb from './firebase.js';
import { computeStats, profitOf, monthResult } from './stats.js';
import { renderCharts } from './charts.js';

const $ = (sel) => document.querySelector(sel);
const eur = (n) => (Number(n) || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const pct = (n) => `${(n * 100).toFixed(1).replace('.', ',')} %`;
const odds = (n) => Number(n).toFixed(2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('fr-FR') : '');
const signed = (n) => `<span class="${n > 0 ? 'pos' : n < 0 ? 'neg' : ''}">${n > 0 ? '+' : ''}${eur(n)}</span>`;
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const metaOf = (b) => [b.sport, b.bookmaker, fmtDate(b.placedAt)].filter(Boolean).map(esc).join(', ');

const state = { bets: [], settings: {}, tab: 'new', selected: null, unsub: [], retry: {} };

/* ---------- Boot & auth ---------- */
function show(id) {
  for (const s of ['#setup-screen', '#login-screen', '#app']) $(s).classList.toggle('hidden', s !== id);
}

function stopWatching() {
  state.unsub.forEach((u) => u && u());
  state.unsub = [];
  Object.values(state.retry).forEach(clearTimeout);
  state.retry = {};
}

// Live listener that reconnects by itself if Firestore errors out
// (e.g. database or rules not ready yet). Without this, one error kills it
// and new bets only show after a page refresh.
function watch(key, subscribe, onData) {
  const start = () => {
    const unsub = subscribe(
      (data) => { setConn(key, null); onData(data); },
      (err) => {
        console.error(`[gamble-world] ${key} listener`, err);
        setConn(key, err);
        state.retry[key] = setTimeout(start, 4000);
      },
    );
    state.unsub.push(unsub);
  };
  start();
}

const connErrors = {};
function setConn(key, err) {
  if (err) connErrors[key] = err; else delete connErrors[key];
  const first = Object.values(connErrors)[0];
  const el = $('#conn-banner');
  if (!first) { el.classList.add('hidden'); return; }
  const hint = first.code === 'permission-denied'
    ? 'Check the Firestore rules in the Firebase console.'
    : 'Check your connection and that the Firestore database exists.';
  el.textContent = `Can't reach your bets (${first.code || first.message}). ${hint} Retrying automatically.`;
  el.classList.remove('hidden');
}

if (!fb.isConfigured) {
  show('#setup-screen');
} else {
  fb.onUser((user) => {
    stopWatching();
    if (!user) {
      $('#user-box').classList.add('hidden');
      show('#login-screen');
      return;
    }
    $('#user-name').textContent = user.displayName || user.email;
    $('#user-box').classList.remove('hidden');
    show('#app');
    watch('bets', fb.watchBets, (bets) => { state.bets = bets; renderAll(); });
    watch('settings', fb.watchSettings, (s) => { state.settings = s; fillSettings(); renderAll(); });
  });
}

$('#login-btn').addEventListener('click', async () => {
  $('#login-error').textContent = '';
  try { await fb.login(); } catch (e) { $('#login-error').textContent = `Sign-in failed: ${e.code || e.message}`; }
});
$('#logout-btn').addEventListener('click', () => fb.logout());

/* ---------- Tabs ---------- */
function goTab(name) {
  state.tab = name;
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${name}`));
  if (name === 'perf') renderPerf();
}
document.querySelectorAll('.tab').forEach((btn) => btn.addEventListener('click', () => goTab(btn.dataset.tab)));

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

function formMsg(text, isErr = false) {
  const m = $('#form-msg');
  m.textContent = text;
  m.classList.toggle('err', isErr);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const stake = parseFloat(form.stake.value);
  const o = parseFloat(form.odds.value);
  if (!(stake > 0)) return formMsg('Enter a stake above 0 €.', true);
  if (!(o > 1)) return formMsg('Enter odds above 1.00.', true);
  const bet = {
    label: form.label.value.trim(),
    sport: form.sport.value.trim() || 'Other',
    bookmaker: form.bookmaker.value.trim(),
    stake: Math.round(stake * 100) / 100,
    odds: Math.round(o * 100) / 100,
    placedAt: form.placedAt.value || today(),
  };
  try {
    const { write } = fb.addBet(bet);
    write.catch((err) => {
      formMsg(`The bet "${bet.label}" wasn't saved: ${err.code || err.message}.`, true);
      toast('Bet not saved');
    });
  } catch (err) {
    return formMsg(`The bet wasn't saved: ${err.code || err.message}.`, true);
  }
  form.reset();
  form.placedAt.value = today();
  form.sport.value = bet.sport === 'Other' ? '' : bet.sport;
  updatePotential();
  formMsg(`Bet placed: ${bet.label}, ${eur(bet.stake)} at ${odds(bet.odds)}. It's waiting in Pending.`);
  form.label.focus();
});

/* ---------- Rendering ---------- */
function renderAll() {
  const st = computeStats(state.bets, state.settings);
  renderScoreboard(st);
  renderBanner();
  renderPending(st);
  renderOver();
  if (state.tab === 'perf') renderPerf(st);
}

function cell(label, value, sub = '', cls = '') {
  return `<div class="sb-cell ${cls}"><div class="sb-label">${label}</div><div class="sb-value">${value}</div>${sub ? `<div class="sb-sub">${sub}</div>` : ''}</div>`;
}

function renderScoreboard(st) {
  $('#scoreboard').innerHTML = [
    cell('Balance', eur(st.balance), `Started at ${eur(st.startingBankroll)}, ${st.netProfit >= 0 ? 'up' : 'down'} ${eur(Math.abs(st.netProfit))}`, 'hero'),
    `<div class="sb-cell"><div class="sb-label">Won : Lost</div>
      <div class="score"><span class="sb-value pos">${st.wonCount}</span><span class="colon">:</span><span class="sb-value neg">${st.lostCount}</span></div>
      <div class="sb-sub">${st.settledCount ? `${pct(st.winRate)} win rate` : 'No settled bets yet'}</div></div>`,
    cell('ROI', st.totalStaked ? `<span class="${st.roi >= 0 ? 'pos' : 'neg'}">${pct(st.roi)}</span>` : '–', `on ${eur(st.totalStaked)} staked`),
    cell('At stake', eur(st.atStake), `${st.pendingCount} pending`),
  ].join('');
  const badge = $('#pending-badge');
  badge.textContent = st.pendingCount;
  badge.classList.toggle('zero', st.pendingCount === 0);
}

function renderBanner() {
  const limit = Number(state.settings.monthlyLossLimit) || 0;
  const res = monthResult(state.bets);
  const banner = $('#limit-banner');
  if (limit > 0 && -res >= limit) {
    banner.textContent = `Monthly loss limit reached: you're down ${eur(-res)} this month, and your limit is ${eur(limit)}. Time to take a break.`;
    banner.classList.remove('hidden');
  } else if (limit > 0 && -res >= limit * 0.8) {
    banner.textContent = `Careful: you're down ${eur(-res)} this month. ${eur(limit + res)} left before your ${eur(limit)} limit.`;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function renderPending(st) {
  const pending = state.bets
    .filter((b) => b.status === 'pending')
    .sort((a, b) => (b.placedAt || '').localeCompare(a.placedAt || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  $('#pending-total').innerHTML = pending.length
    ? `${eur(st.atStake)} at stake, ${eur(st.potentialPayout)} if everything wins`
    : '';
  $('#pending-list').innerHTML = pending.length
    ? pending.map((b) => `
      <button class="slip bet-slip" data-id="${b.id}">
        <div class="title">${esc(b.label)}</div>
        <div class="meta">${metaOf(b)}</div>
        <div class="slip-tear"></div>
        <div class="line"><span>${eur(b.stake)} at ${odds(b.odds)}</span><b>${eur(b.stake * b.odds)}</b></div>
        <span class="hint">Click to settle</span>
      </button>`).join('')
    : '<p class="empty">No pending bets. Place one from New bet and it shows up here.</p>';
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
      <td><span class="ink-stamp ${b.status}">${b.status === 'won' ? 'WON' : 'LOST'}</span></td>
      <td class="num">${signed(profitOf(b))}</td>
      <td><div class="row-actions">
        <button class="btn quiet" data-reopen="${b.id}">Back to pending</button>
        <button class="btn quiet" data-del="${b.id}">Delete</button>
      </div></td>
    </tr>`).join('');
}
$('#filter-status').addEventListener('change', renderOver);
$('#filter-sport').addEventListener('change', renderOver);

$('#over-body').addEventListener('click', async (e) => {
  const reopen = e.target.closest('[data-reopen]');
  const del = e.target.closest('[data-del]');
  try {
    if (reopen) { await fb.reopenBet(reopen.dataset.reopen); toast('Moved back to Pending'); }
    if (del) {
      if (del.dataset.armed) { await fb.removeBet(del.dataset.del); toast('Bet deleted'); }
      else {
        del.dataset.armed = '1'; del.classList.add('armed'); del.textContent = 'Confirm delete';
        setTimeout(() => { delete del.dataset.armed; del.classList.remove('armed'); del.textContent = 'Delete'; }, 3000);
      }
    }
  } catch (err) { toast(`Error: ${err.code || err.message}`); }
});

function kpi(label, value, sub = '') {
  return `<div class="kpi"><div class="sb-label">${label}</div><div class="sb-value">${value}</div>${sub ? `<div class="sb-sub">${sub}</div>` : ''}</div>`;
}

function renderPerf(st = computeStats(state.bets, state.settings)) {
  const s = st.streaks;
  const plural = (n, w) => `${n} ${w}${n > 1 ? (w === 'loss' ? 'es' : 's') : ''}`;
  const cur = s.current ? plural(s.current.count, s.current.type === 'won' ? 'win' : 'loss') : '–';
  const edge = st.winRate - st.avgImplied;
  const has = st.settledCount > 0;
  $('#kpi-grid').innerHTML = [
    kpi('Net profit', signed(st.netProfit), `${eur(st.totalReturned)} returned on ${eur(st.totalStaked)}`),
    kpi('ROI', has ? `<span class="${st.roi >= 0 ? 'pos' : 'neg'}">${pct(st.roi)}</span>` : '–', 'Profit divided by money staked'),
    kpi('Win rate', has ? pct(st.winRate) : '–', has ? `You need ${pct(st.avgImplied)} to break even` : ''),
    kpi('Edge', has ? `<span class="${edge >= 0 ? 'pos' : 'neg'}">${edge >= 0 ? '+' : ''}${(edge * 100).toFixed(1).replace('.', ',')} pts</span>` : '–', 'Win rate minus what the odds imply'),
    kpi('Bets', st.count, `${st.wonCount} won, ${st.lostCount} lost, ${st.pendingCount} pending`),
    kpi('Average odds', has ? odds(st.avgOdds) : '–', has ? `Won at ${st.wonCount ? odds(st.avgOddsWon) : '–'}, lost at ${st.lostCount ? odds(st.avgOddsLost) : '–'}` : ''),
    kpi('Average stake', eur(st.avgStake)),
    kpi('Biggest win', st.wonCount ? signed(st.biggestWin) : '–'),
    kpi('Biggest loss', st.lostCount ? signed(st.biggestLoss) : '–'),
    kpi('Current streak', cur, `Best run ${plural(s.longestWin, 'win')}, worst run ${plural(s.longestLoss, 'loss')}`),
    kpi('This month', signed(monthResult(state.bets))),
    kpi('At stake now', eur(st.atStake), `${eur(st.potentialPayout)} if everything wins`),
  ].join('');

  const total = st.wonCount + st.lostCount;
  const wp = total ? (st.wonCount / total) * 100 : 0;
  $('#wl-split').innerHTML = total ? `
    <div class="split-big">${pct(st.winRate)}</div>
    <div class="muted">of settled bets won</div>
    <div class="split-bar" role="img" aria-label="${st.wonCount} won, ${st.lostCount} lost">
      <div style="flex:${wp};background:#338ced"></div>
      <div style="flex:${100 - wp};background:#eb6263"></div>
    </div>
    <div class="split-legend">
      <span><span class="dot" style="background:#338ced"></span>${st.wonCount} won, ${eur(st.totalReturned)} paid out</span>
      <span><span class="dot" style="background:#eb6263"></span>${st.lostCount} lost, ${eur(st.lostStaked)} gone</span>
    </div>` : '<p class="muted">Settle your first bet to see this.</p>';

  $('#odds-note').textContent = 'To break even you need a win rate of 1 ÷ odds: 67% at 1.50, 50% at 2.00, 33% at 3.00.';
  renderCharts(state.bets, state.settings);
}

/* ---------- Settle modal ---------- */
$('#pending-list').addEventListener('click', (e) => {
  const card = e.target.closest('.bet-slip');
  if (card) openModal(card.dataset.id);
});

function openModal(id) {
  const b = state.bets.find((x) => x.id === id);
  if (!b) return;
  state.selected = id;
  $('#modal-bet').innerHTML = `
    <div class="title" id="modal-title">${esc(b.label)}</div>
    <div class="meta">${metaOf(b)}</div>
    <div class="slip-tear"></div>
    <div class="figs">
      <div><small>Stake</small><b>${eur(b.stake)}</b></div>
      <div><small>Odds</small><b>${odds(b.odds)}</b></div>
      <div><small>Payout</small><b>${eur(b.stake * b.odds)}</b></div>
    </div>`;
  $('#stamp').className = 'stamp hidden';
  setBusy(false);
  resetDelete();
  $('#modal').classList.remove('hidden');
  $('#btn-winner').focus();
}
function closeModal() { $('#modal').classList.add('hidden'); state.selected = null; }
function resetDelete() { const d = $('#btn-delete'); delete d.dataset.armed; d.classList.remove('armed'); d.textContent = 'Delete this bet'; }
function setBusy(b) { ['#btn-winner', '#btn-loser', '#btn-delete'].forEach((s) => ($(s).disabled = b)); }

function settle(won) {
  const id = state.selected;
  const b = state.bets.find((x) => x.id === id);
  if (!b) return;
  setBusy(true);
  const stamp = $('#stamp');
  stamp.textContent = won ? 'WON' : 'LOST';
  stamp.className = `stamp ${won ? 'won' : 'lost'}`;
  fb.settleBet(id, won).catch((err) => toast(`Not saved: ${err.code || err.message}`));
  setTimeout(() => {
    closeModal();
    toast(won ? `Won: +${eur(b.stake * (b.odds - 1))} profit` : `Lost: −${eur(b.stake)}`);
  }, reduceMotion ? 0 : 650);
}
$('#btn-winner').addEventListener('click', () => settle(true));
$('#btn-loser').addEventListener('click', () => settle(false));
$('#modal-close').addEventListener('click', closeModal);
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.selected) closeModal(); });
$('#btn-delete').addEventListener('click', (e) => {
  const d = e.currentTarget;
  if (!d.dataset.armed) { d.dataset.armed = '1'; d.classList.add('armed'); d.textContent = 'Click again to delete'; return; }
  const id = state.selected;
  closeModal();
  fb.removeBet(id).then(() => toast('Bet deleted')).catch((err) => toast(`Error: ${err.code || err.message}`));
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
    $('#settings-msg').textContent = 'Settings saved.';
    setTimeout(() => ($('#settings-msg').textContent = ''), 2500);
  } catch (err) { $('#settings-msg').textContent = `Settings not saved: ${err.code || err.message}`; }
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
