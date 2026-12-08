/* ================================================================
   dashboard.js — live KPIs, charts and device grid
   ================================================================ */
const C = {
  grid: 'rgba(36,48,73,.6)', txtDim: '#8a99b5',
  cyan: '#22d3ee', amber: '#f59e0b', emerald: '#34d399',
};
Chart.defaults.color = C.txtDim;
Chart.defaults.font.family = "'JetBrains Mono', monospace";
Chart.defaults.font.size = 11;

function tagVal(tags, ...keys) {
  for (const k of Object.keys(tags)) {
    const low = k.toLowerCase();
    if (keys.some(s => low.includes(s))) return tags[k].value;
  }
  return null;
}

/* ---- Charts ---------------------------------------------------- */
const demandChart = new Chart(document.getElementById('demandChart'), {
  type: 'line',
  data: { labels: [], datasets: [{
    label: 'kW', data: [], borderColor: C.emerald, borderWidth: 2,
    pointRadius: 0, tension: .35, fill: true,
    backgroundColor: ctx => {
      const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 240);
      g.addColorStop(0, 'rgba(52,211,153,.28)');
      g.addColorStop(1, 'rgba(52,211,153,0)'); return g;
    },
  }]},
  options: {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { color: C.grid }, ticks: { maxTicksLimit: 8 } },
      y: { grid: { color: C.grid }, beginAtZero: true },
    },
  },
});

const consChart = new Chart(document.getElementById('consChart'), {
  type: 'bar',
  data: { labels: [], datasets: [{
    label: 'kWh', data: [], borderRadius: 6, maxBarThickness: 42,
    backgroundColor: ctx => {
      const g = ctx.chart.ctx.createLinearGradient(0, 0, 0, 240);
      g.addColorStop(0, C.amber); g.addColorStop(1, 'rgba(245,158,11,.35)'); return g;
    },
  }]},
  options: {
    responsive: true, maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { x: { grid: { display: false } }, y: { grid: { color: C.grid }, beginAtZero: true } },
  },
});

/* ---- Filters --------------------------------------------------- */
const fLoc = document.getElementById('fLocation');
const fDept = document.getElementById('fDepartment');

async function loadFilters() {
  const [locs, depts] = await Promise.all([
    api.get('/api/locations'), api.get('/api/departments'),
  ]);
  locs.forEach(l => fLoc.add(new Option(l.name, l.name)));
  depts.forEach(d => fDept.add(new Option(d.name, d.name)));
}
function filterQS() {
  const p = new URLSearchParams();
  if (fLoc.value) p.set('location', fLoc.value);
  if (fDept.value) p.set('department', fDept.value);
  return p.toString();
}

/* ---- Live polling ---------------------------------------------- */
async function refreshLive() {
  try {
    const data = await api.get('/api/live?' + filterQS());
    const k = data.kpis;
    document.getElementById('kpiV').textContent = k.voltage.toFixed(1);
    document.getElementById('kpiA').textContent = k.current.toFixed(1);
    document.getElementById('kpiPF').textContent = k.power_factor.toFixed(2);
    document.getElementById('kpiKW').textContent = k.active_power.toFixed(1);

    const st = document.getElementById('devStatus');
    st.innerHTML = `<span class="dot${k.online ? ' live' : ''}"></span> ${k.online} / ${k.total} online`;

    document.getElementById('devStatus');
    const rows = data.devices.map(d => {
      const v = tagVal(d.tags, 'voltage'), a = tagVal(d.tags, 'current');
      const kw = tagVal(d.tags, 'active_power', 'kw');
      const pf = tagVal(d.tags, 'power_factor', 'pf');
      const badge = d.online
        ? '<span class="badge badge-on"><span class="dot"></span>Online</span>'
        : '<span class="badge badge-off">Sim</span>';
      const f = (x, dp = 1) => x == null ? '<span class="muted">—</span>' : x.toFixed(dp);
      return `<tr>
        <td>${badge}</td>
        <td class="font-semibold">${d.device_name}</td>
        <td class="muted">${d.department || '—'}</td>
        <td class="muted">${d.location || '—'}</td>
        <td class="mono">${f(v)} <span class="muted">V</span></td>
        <td class="mono">${f(a)} <span class="muted">A</span></td>
        <td class="mono">${f(kw)} <span class="muted">kW</span></td>
        <td class="mono">${f(pf, 2)}</td>
        <td class="muted mono">${d.ts}</td>
      </tr>`;
    }).join('');
    document.getElementById('devRows').innerHTML = rows ||
      '<tr><td colspan="9" class="empty">No devices match the current filter.</td></tr>';
  } catch (e) { console.error(e); }
}

async function refreshDemand() {
  try {
    const d = await api.get('/api/history?' + filterQS());
    demandChart.data.labels = d.labels;
    demandChart.data.datasets[0].data = d.values;
    demandChart.update('none');
  } catch (e) { console.error(e); }
}

async function refreshConsumption() {
  try {
    const p = new URLSearchParams(filterQS());
    p.set('period', document.getElementById('consPeriod').value);
    const d = await api.get('/api/consumption?' + p.toString());
    consChart.data.labels = d.labels;
    consChart.data.datasets[0].data = d.values;
    consChart.update();
  } catch (e) { console.error(e); }
}

function refreshAll() { refreshLive(); refreshDemand(); refreshConsumption(); }

[fLoc, fDept].forEach(el => el.addEventListener('change', refreshAll));
document.getElementById('consPeriod').addEventListener('change', refreshConsumption);

/* ---- Boot ------------------------------------------------------ */
(async function () {
  await loadFilters();
  refreshAll();
  setInterval(refreshLive, 2500);      // fast live KPIs
  setInterval(refreshDemand, 5000);    // demand trend
  setInterval(refreshConsumption, 30000);
})();
