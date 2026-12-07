import { balanceSeries, profitByMonth, profitBySport, oddsBuckets } from './stats.js';

const C = {
  line: '#338ced',
  pos: '#338ced',
  neg: '#eb6263',
  neutral: '#6b6b6b',
  grid: '#2a2a2a',
  text: '#9c9c9c',
};

const eur = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const charts = {};

function baseOptions(yFmt) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false }, // single series: the caption names it
      tooltip: { backgroundColor: '#000', borderColor: '#2e2f33', borderWidth: 1, padding: 10 },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: C.text, maxRotation: 0, autoSkip: true } },
      y: { grid: { color: C.grid }, border: { display: false }, ticks: { color: C.text, callback: yFmt } },
    },
  };
}

function draw(id, config) {
  if (typeof Chart === 'undefined') return;
  charts[id]?.destroy();
  charts[id] = new Chart(document.getElementById(id), config);
}

function profitBars(id, rows) {
  const opts = baseOptions((v) => `${v} €`);
  opts.plugins.tooltip.callbacks = { label: (c) => ` ${eur(c.parsed.y)}` };
  draw(id, {
    type: 'bar',
    data: {
      labels: rows.map((r) => r.label),
      datasets: [{
        data: rows.map((r) => r.profit),
        backgroundColor: rows.map((r) => (r.profit >= 0 ? C.pos : C.neg)),
        borderRadius: 4,
        borderSkipped: 'start',
        maxBarThickness: 48,
      }],
    },
    options: opts,
  });
}

export function renderCharts(bets, settings) {
  Chart.defaults.font.family = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

  // Balance over time
  const series = balanceSeries(bets, settings.startingBankroll);
  const balOpts = baseOptions((v) => `${v} €`);
  balOpts.plugins.tooltip.callbacks = { label: (c) => ` Balance ${eur(c.parsed.y)}` };
  draw('chart-balance', {
    type: 'line',
    data: {
      labels: series.map((p) => p.label),
      datasets: [{
        data: series.map((p) => p.balance),
        borderColor: C.line,
        borderWidth: 2,
        pointRadius: series.length > 40 ? 0 : 3,
        pointHoverRadius: 5,
        pointBackgroundColor: C.line,
        fill: false,
        tension: 0.2,
      }],
    },
    options: balOpts,
  });

  profitBars('chart-month', profitByMonth(bets));
  profitBars('chart-sport', profitBySport(bets));

  // Win rate by odds range
  const buckets = oddsBuckets(bets);
  const oddsOpts = baseOptions((v) => `${v}%`);
  oddsOpts.scales.y.min = 0;
  oddsOpts.scales.y.max = 100;
  oddsOpts.plugins.tooltip.callbacks = {
    label: (c) => {
      const b = buckets[c.dataIndex];
      return ` Win rate ${c.parsed.y.toFixed(0)}% · ${b.count} bets · ${eur(b.profit)}`;
    },
  };
  draw('chart-odds', {
    type: 'bar',
    data: {
      labels: buckets.map((b) => b.label),
      datasets: [{
        data: buckets.map((b) => Math.round(b.winRate * 100)),
        backgroundColor: buckets.map((b) => (b.count ? C.line : C.neutral)),
        borderRadius: 4,
        borderSkipped: 'start',
        maxBarThickness: 48,
      }],
    },
    options: oddsOpts,
  });
}
