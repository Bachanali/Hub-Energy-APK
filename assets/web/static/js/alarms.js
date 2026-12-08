/* ================================================================
   alarms.js — Alarm Center (Active / History / Settings)
   • Active   — open alarms with running duration
   • History  — every alarm EPISODE: start → end + how long it lasted
   • Settings — Global limits (all meters, auto-applied to new meters),
                Bulk apply to selected meters, Per-meter overrides.
                Every card has Plant / Department / Meter dropdown filters
                so 100+ meters stay easy to work with.
   Visibility is gated server-side (master switch + Alarm Access).
   ================================================================ */

let _curTab = 'active';
let _histOffset = 0;
const _histLimit = 50;

let _devices = [];            // scoped device list
let _tagRows = [];            // [{device_id, name}] — per-meter tags
let _rules = [];              // all alarm rules
let _bulkSel = new Set();     // selected device ids (bulk section)
let _bulkShown = [];          // meters currently visible in the picker
let _settingsReady = false;

/* Value-rule operators — ONE value, MANY operators (kept in sync with
   alarm_manager.py). The fault opens when the reading satisfies ANY
   selected operator, and the fault details name the one that matched. */
const VALUE_OPS = [
  { k: 'up',        sym: '>',  label: 'Up',         desc: 'Value must be above the limit (> value)' },
  { k: 'down',      sym: '<',  label: 'Down',       desc: 'Value must be below the limit (< value)' },
  { k: 'gte',       sym: '≥',  label: 'Up-Eq',      desc: 'Value must be at or above the limit (>= value)' },
  { k: 'lte',       sym: '≤',  label: 'Down-Eq',    desc: 'Value must be at or below the limit (<= value)' },
  { k: 'equally',   sym: '=',  label: 'Equal',      desc: 'Value must equal the limit (= value)' },
  { k: 'not_equal', sym: '≠',  label: 'Not-Equal',  desc: 'Value must not equal the limit (≠ value)' },
];

function _opsOf(r) {
  return String(r.operators || '').split(',').map(s => s.trim()).filter(Boolean);
}

/* Operator checkboxes for the Add / Bulk forms */
function _renderOpsPicker(id, cls) {
  const box = document.getElementById(id);
  if (!box) return;
  box.innerHTML = VALUE_OPS.map(o => `
    <label title="${o.desc}" style="cursor:pointer;display:inline-flex;gap:.35rem;
           align-items:center;padding:.3rem .6rem;border:1px solid var(--line);
           border-radius:8px;background:var(--panel);font-size:.8rem">
      <input type="checkbox" class="${cls}" value="${o.k}">
      <b>${o.sym}</b> ${o.label}
    </label>`).join('');
}

function _checkedOps(cls) {
  return [...document.querySelectorAll('.' + cls + ':checked')].map(c => c.value);
}

/* ---- helpers --------------------------------------------------- */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const SEV_COLOR = { Critical: '#dc2626', Warning: '#d97706', Info: '#0891b2' };

function sevChip(sev) {
  const c = SEV_COLOR[sev] || '#64748b';
  const bg = sev==='Critical' ? '#fef2f2' : (sev==='Warning' ? '#fffbeb' : '#ecfeff');
  const bd = sev==='Critical' ? '#fecaca' : (sev==='Warning' ? '#fde68a' : '#a5f3fc');
  return `<span style="display:inline-flex;align-items:center;gap:7px;padding:5px 10px;border-radius:999px;font-size:.72rem;font-weight:800;background:${bg};color:${c};border:1px solid ${bd};white-space:nowrap">
            <span style="width:8px;height:8px;border-radius:50%;background:${c};box-shadow:0 0 0 3px ${c}18"></span>${esc(sev||'—')}</span>`;
}

function stateChip(r) {
  if (r.state === 'active')
    return '<span style="display:inline-flex;align-items:center;gap:7px;padding:5px 10px;border-radius:999px;font-size:.72rem;font-weight:800;background:#fff1f2;color:#be123c;border:1px solid #fecdd3;white-space:nowrap"><span style="width:7px;height:7px;border-radius:50%;background:#e11d48;box-shadow:0 0 0 3px rgba(225,29,72,.12)"></span>Active</span>';
  return '<span style="display:inline-flex;align-items:center;gap:7px;padding:5px 10px;border-radius:999px;font-size:.72rem;font-weight:800;background:#ecfdf5;color:#047857;border:1px solid #bbf7d0;white-space:nowrap"><span style="width:7px;height:7px;border-radius:50%;background:#10b981"></span>Cleared</span>';
}

function whenCell(tsText) {
  if (!tsText) return '<span class="muted">—</span>';
  const [d, t] = String(tsText).split(' ');
  return `<div class="alm-when"><div style="font-weight:600;color:#334155">${esc(t || tsText || '')}</div><small>${esc(d || '')}</small></div>`;
}

function durChip(r) {
  if (r.ongoing) return `<span class="alm-dur live">⏱ ${esc(r.duration || '—')} …</span>`;
  if (r.duration) return `<span class="alm-dur done">⏱ ${esc(r.duration)}</span>`;
  return '<span class="alm-dur none">instant</span>';
}

function detailCell(r) {
  const extra = [];
  if (r.tag) extra.push('Tag: <b style="color:#475569">' + esc(r.tag) + '</b>');
  if (r.value) extra.push('Value: <b style="color:#475569">' + esc(r.value) + '</b>');
  if (r.limit_text) extra.push('Limit: ' + esc(r.limit_text));
  return `<div style="color:#64748b">${esc(r.message || r.alarm_type || '—')}${extra.length ? `<div style="margin-top:4px;font-size:.72rem;color:#94a3b8">${extra.join(' <span style="color:#cbd5e1">•</span> ')}</div>` : ''}</div>`;
}

function meterCell(r) {
  return `<div style="display:inline-flex;align-items:center;justify-content:center;gap:8px"><span style="width:28px;height:28px;border-radius:8px;background:#fff7ed;color:#b45309;display:grid;place-items:center;font-size:13px;flex:none">⚡</span><span style="font-weight:700;color:#0f1729;white-space:nowrap">${esc(r.device_name || '—')}</span></div>`;
}
function plantCell(r){ return `<span style="color:#475569;font-weight:500">${esc(r.plant||'—')}</span>`; }
function deptCell(r){ return `<span style="display:inline-flex;padding:4px 9px;border-radius:999px;background:#f8fafc;border:1px solid #e2e8f0;color:#475569;font-size:.74rem;font-weight:600;white-space:nowrap">${esc(r.department||'—')}</span>`; }
function alarmNameCell(r){ return `<span style="font-weight:700;color:#0f1729">${esc(r.message || r.alarm_type || '—')}</span>`; }

function _splitNames(s) {
  return String(s || '').split(',').map(x => x.trim()).filter(Boolean);
}

/* ---- tabs ------------------------------------------------------- */
function switchTab(name) {
  _curTab = name;
  for (const t of ['Active', 'History', 'Settings']) {
    const el = document.getElementById('tab' + t);
    const btn = document.getElementById('tabBtn' + t);
    if (!el || !btn) continue;
    const on = t.toLowerCase() === name;
    el.style.display = on ? '' : 'none';
    btn.classList.toggle('on', on);
  }
  if (name === 'active') { loadActive(); loadKpis(); }
  if (name === 'history') loadHistory();
  if (name === 'settings') initSettings();
}

/* ---- KPI strip --------------------------------------------------- */
async function loadKpis() {
  try {
    const [active, day] = await Promise.all([
      api.get('/api/alarms/active'),
      api.get(`/api/alarms/history?limit=1&from=${_dateStr(Date.now() - 864e5)}`),
    ]);
    const crit = active.filter(r => r.severity === 'Critical').length;
    document.getElementById('kpiActive').textContent = active.length;
    document.getElementById('kpiWarn').innerHTML =
      `${active.length - crit} <span class="k-unit">/ ${crit} critical</span>`;
    document.getElementById('kpi24').textContent = day.total ?? 0;
    const last = (day.rows && day.rows[0]) || null;
    document.getElementById('kpiLast').innerHTML = last
      ? `${esc(last.ts)}<br><span class="text-xs muted">${esc(last.device_name || '')}</span>`
      : '—';
  } catch (e) { /* non-fatal */ }
}

function _dateStr(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ---- ACTIVE ------------------------------------------------------ */
async function loadActive() {
  const tb = document.getElementById('activeRows');
  try {
    const rows = await api.get('/api/alarms/active');
    if (!rows.length) {
      tb.innerHTML = '<tr><td colspan="8" class="alm-empty-td"><div class="alm-empty"><div class="ico">✅</div><div class="msg">No active alarms</div><div class="hint">Everything is normal right now.</div></div></td></tr>';
      return;
    }
    tb.innerHTML = rows.map(r => `
      <tr>
        <td>${whenCell(r.ts)}</td>
        <td>${plantCell(r)}</td>
        <td>${deptCell(r)}</td>
        <td>${meterCell(r)}</td>
        <td>${alarmNameCell(r)}</td>
        <td>${detailCell(r)}</td>
        <td>${sevChip(r.severity)}</td>
        <td>${durChip(r)}</td>
      </tr>`).join('');
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="8" class="empty">Could not load alarms: ${esc(e.message)}</td></tr>`;
  }
}

/* ---- HISTORY ------------------------------------------------------ */
async function loadHistDevices() {
  const sel = document.getElementById('histDevice');
  if (!sel || sel.options.length > 1) return;
  try {
    _devices = await api.get('/api/devices');
  } catch (e) { _devices = []; }
  sel.innerHTML = '<option value="">All meters</option>' +
    _devices.map(d => `<option value="${d.id}">⚡ ${esc(d.name)}</option>`).join('');
}

function clearHistFilters() {
  document.getElementById('histFrom').value = '';
  document.getElementById('histTo').value = '';
  document.getElementById('histKind').value = '';
  document.getElementById('histState').value = 'cleared';
  document.getElementById('histDevice').value = '';
  document.getElementById('histQ').value = '';
  _histOffset = 0;
  loadHistory();
}

async function loadHistory() {
  const tb = document.getElementById('histRows');
  await loadHistDevices();
  const q = encodeURIComponent(document.getElementById('histQ').value.trim());
  const kind = document.getElementById('histKind').value;
  const state = document.getElementById('histState').value;
  const dev = document.getElementById('histDevice').value;
  const from = document.getElementById('histFrom').value;
  const to = document.getElementById('histTo').value;
  try {
    const d = await api.get(`/api/alarms/history?limit=${_histLimit}&offset=${_histOffset}` +
      `&kind=${kind}&state=${state}&device_id=${dev}&q=${q}&from=${from}&to=${to}`);
    if (!d.rows.length) {
      tb.innerHTML = '<tr><td colspan="10" class="alm-empty-td"><div class="alm-empty"><div class="ico">📭</div><div class="msg">No alarm events found</div><div class="hint">Try changing the date range or filters.</div></div></td></tr>';
    } else {
      tb.innerHTML = d.rows.map(r => `
        <tr>
          <td>${whenCell(r.ts)}</td>
          <td>${plantCell(r)}</td>
          <td>${deptCell(r)}</td>
          <td>${meterCell(r)}</td>
          <td>${alarmNameCell(r)}</td>
          <td>${detailCell(r)}</td>
          <td>${sevChip(r.severity)}</td>
          <td>${stateChip(r)}</td>
          <td>${r.end ? whenCell(r.end) : '<span class="muted">—</span>'}</td>
          <td>${durChip(r)}</td>
        </tr>`).join('');
    }
    const fromI = d.total ? _histOffset + 1 : 0;
    const toI = Math.min(_histOffset + _histLimit, d.total);
    document.getElementById('histInfo').textContent = `Showing ${fromI}–${toI} of ${d.total} events`;
    document.getElementById('histPrev').disabled = _histOffset <= 0;
    document.getElementById('histNext').disabled = toI >= d.total;
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="10" class="alm-empty-td"><div class="alm-empty"><div class="ico">⚠️</div><div class="msg">Could not load history</div><div class="hint">${esc(e.message)}</div></div></td></tr>`;
  }
}

function histPage(dir) {
  _histOffset = Math.max(0, _histOffset + dir * _histLimit);
  loadHistory();
}

/* ⬇ Excel export — EXACTLY the filters the History list is showing
   (dates / type / state / meter / search), straight into the same
   6-sheet workbook the Reports page produces. */
function exportAlarms() {
  const p = new URLSearchParams();
  const dev = document.getElementById('histDevice').value;
  if (dev) p.set('ids', dev);
  const from = document.getElementById('histFrom').value;
  if (from) p.set('from', from);
  const to = document.getElementById('histTo').value;
  if (to) p.set('to', to);
  const kind = document.getElementById('histKind').value;
  if (kind) p.set('kind', kind);
  const state = document.getElementById('histState').value;
  if (state) p.set('state', state);
  const q = document.getElementById('histQ').value.trim();
  if (q) p.set('q', q);
  window.location = '/api/report/alarm_export?' + p.toString();
}

/* ================================================================
   SETTINGS — shared Plant / Department / Meter filter engine
   (used by all three cards: Global Limits, Bulk Apply, Overrides)
   ================================================================ */
const _filters = {
  g: { plant: '', dept: '', meter: '' },   // Global Limits card
  b: { plant: '', dept: '', meter: '' },   // Bulk Apply card
  c: { plant: '', dept: '', meter: '' },   // Per-Meter Overrides card
};

function _devicesFor(prefix) {
  const f = _filters[prefix];
  return _devices.filter(d => {
    if (f.plant && !_splitNames(d.plant).includes(f.plant)) return false;
    if (f.dept && !_splitNames(d.department).includes(f.dept)) return false;
    if (f.meter && String(d.id) !== String(f.meter)) return false;
    return true;
  });
}

/* Build the cascading dropdown options for one card, keeping the current
   selection when it is still valid. Changing a parent resets its children. */
function syncFilters(prefix) {
  const f = _filters[prefix];
  const pSel = document.getElementById(prefix + 'FilterPlant');
  const dSel = document.getElementById(prefix + 'FilterDept');
  const mSel = document.getElementById(prefix + 'FilterMeter');
  if (!pSel || !dSel || !mSel) return;

  const plants = [...new Set(_devices.flatMap(d => _splitNames(d.plant)))].sort();
  pSel.innerHTML = '<option value="">All Plants</option>' +
    plants.map(p => `<option value="${esc(p)}" ${p === f.plant ? 'selected' : ''}>🏭 ${esc(p)}</option>`).join('');

  const byPlant = _devices.filter(d => !f.plant || _splitNames(d.plant).includes(f.plant));
  const depts = [...new Set(byPlant.flatMap(d => _splitNames(d.department)))].sort();
  if (f.dept && !depts.includes(f.dept)) f.dept = '';
  dSel.innerHTML = '<option value="">All Departments</option>' +
    depts.map(d => `<option value="${esc(d)}" ${d === f.dept ? 'selected' : ''}>🏢 ${esc(d)}</option>`).join('');

  const byDept = byPlant.filter(d => !f.dept || _splitNames(d.department).includes(f.dept));
  if (f.meter && !byDept.some(d => String(d.id) === String(f.meter))) f.meter = '';
  mSel.innerHTML = '<option value="">All Meters</option>' +
    byDept.map(d => `<option value="${d.id}" ${String(d.id) === String(f.meter) ? 'selected' : ''}>⚡ ${esc(d.name)}</option>`).join('');
}

function initFilterBar(prefix, onChange) {
  const pSel = document.getElementById(prefix + 'FilterPlant');
  if (!pSel) return;
  const f = _filters[prefix];
  const fire = () => { syncFilters(prefix); onChange(); };
  pSel.onchange = () => { f.plant = pSel.value; f.dept = ''; f.meter = ''; fire(); };
  const dSel = document.getElementById(prefix + 'FilterDept');
  dSel.onchange = () => { f.dept = dSel.value; f.meter = ''; fire(); };
  const mSel = document.getElementById(prefix + 'FilterMeter');
  mSel.onchange = () => { f.meter = mSel.value; fire(); };
  syncFilters(prefix);
}

/* Tag names visible for a card's current filter (union across its meters). */
function _tagsFor(prefix) {
  const ids = new Set(_devicesFor(prefix).map(d => Number(d.id)));
  const names = [...new Set(_tagRows
    .filter(t => ids.has(Number(t.device_id)))
    .map(t => String(t.name || '').trim()).filter(Boolean))];
  return names.length ? names.sort() : [...new Set(_tagRows.map(t => String(t.name || '').trim()).filter(Boolean))].sort();
}

function rebuildTagOptions(selectId, prefix) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const cur = sel.value;
  const names = _tagsFor(prefix);
  sel.innerHTML = names.map(t => `<option value="${esc(t)}" ${t === cur ? 'selected' : ''}>${esc(t)}</option>`).join('')
    || '<option value="">No tags mapped yet</option>';
}

/* ---- SETTINGS ------------------------------------------------------ */
async function initSettings() {
  if (!document.getElementById('bulkList')) return;      // non-admin: no tab
  if (!_settingsReady) {
    try { _devices = await api.get('/api/devices'); } catch (e) { _devices = []; }
    try { _tagRows = await api.get('/api/tags') || []; } catch (e) { _tagRows = []; }
    // Filter bars for all three cards
    initFilterBar('g', () => { rebuildTagOptions('grTag', 'g'); renderGlobalRules(); });
    initFilterBar('b', () => { rebuildTagOptions('bvTag', 'b'); renderBulkList(); });
    initFilterBar('c', () => renderOverrides());
    rebuildTagOptions('grTag', 'g');
    rebuildTagOptions('bvTag', 'b');
    _renderOpsPicker('grOps', 'grOp');
    _renderOpsPicker('bvOps', 'bvOp');
    _settingsReady = true;
  }
  syncFilters('g'); syncFilters('b'); syncFilters('c');
  renderBulkList();
  await loadRules();
}

async function loadRules() {
  try {
    const d = await api.get('/api/alarms/rules');
    _rules = d.rules || [];
  } catch (e) { _rules = []; }
  renderGlobalRules();
  renderOverrides();
}

function _ruleRowEdit(r, showMeter) {
  const isStatus = r.alarm_type === 'status';
  const sel = new Set(_opsOf(r));
  const opsCell = isStatus
    ? '<span class="muted">—</span>'
    : `<span style="display:inline-flex;gap:.3rem;flex-wrap:wrap">` + VALUE_OPS.map(o => `
        <label title="${o.desc}" style="cursor:pointer;display:inline-flex;gap:.2rem;
               align-items:center;font-size:.74rem;padding:.12rem .38rem;
               border:1px solid var(--line);border-radius:6px;
               ${sel.has(o.k) ? 'background:var(--panel-2);font-weight:700' : ''}">
          <input type="checkbox" data-ruleop="${r.id}" value="${o.k}"
                 ${sel.has(o.k) ? 'checked' : ''}
                 onchange="toggleRuleOp(${r.id}, this)">
          <b>${o.sym}</b> ${o.label}
        </label>`).join('') + `</span>`;
  return `
    <tr>
      ${showMeter ? `<td><input type="checkbox" class="ovChk" value="${r.id}"></td>` : ''}
      ${showMeter ? `<td class="text-sm" style="font-weight:600">⚡ ${esc(r.device_name || '#' + r.device_id)}</td>` : ''}
      ${showMeter ? `<td class="text-sm">${isStatus ? '🔌 Comm' : '📏 Value'}</td>` : ''}
      <td class="text-sm" style="font-weight:600">${isStatus ? '<span class="muted">(all events)</span>' : esc(r.tag)}</td>
      <td><input class="inp" style="width:80px;padding:.35rem .55rem" type="number" step="any"
           value="${r.value_limit ?? ''}" placeholder="—" ${isStatus ? 'disabled' : ''}
           onchange="updateRuleValue(${r.id}, this.value)"></td>
      <td>${opsCell}</td>
      <td>
        <select class="inp" style="width:auto;padding:.35rem .55rem;font-size:.78rem"
                onchange="updateRule(${r.id},{severity:this.value})">
          <option value="Critical" ${r.severity === 'Critical' ? 'selected' : ''}>Critical</option>
          <option value="Warning" ${r.severity === 'Warning' ? 'selected' : ''}>Warning</option>
        </select>
      </td>
      <td>
        <input type="checkbox" ${r.enabled ? 'checked' : ''}
               onchange="updateRule(${r.id},{enabled:this.checked?'1':'0'})">
      </td>
      <td style="text-align:right">
        <button class="btn btn-danger" style="padding:.32rem .8rem;font-size:.76rem"
                onclick="delRule(${r.id})">Delete</button>
      </td>
    </tr>`;
}

/* Value edit — blank value on a value rule would make it inert, so put it
   back instead of saving an empty rule. */
function updateRuleValue(id, v) {
  if (String(v ?? '').trim() === '') {
    alert('Value cannot be empty — it is the only limit (Min/Max are no longer separate).');
    loadRules();
    return;
  }
  updateRule(id, { value_limit: v });
}

/* Ticking one operator checkbox in a row — the whole selection is sent as
   one comma list (the server merges, so the value is never touched). */
async function toggleRuleOp(id, cb) {
  const sel = _checkedRuleOps(id);
  if (!sel.length) {
    cb.checked = true;
    alert('Select at least one operator.');
    return;
  }
  const next = VALUE_OPS.map(o => o.k).filter(k => sel.includes(k)).join(',');
  try {
    await api.put('/api/alarms/rules/' + id, { operators: next });
    const r = _rules.find(x => Number(x.id) === Number(id));
    if (r) r.operators = next;
    toast('Operators updated');
  } catch (e) { alert('Could not update: ' + e.message); loadRules(); }
}

function _checkedRuleOps(id) {
  return [...document.querySelectorAll(`input[data-ruleop="${id}"]:checked`)]
    .map(c => c.value);
}

function renderGlobalRules() {
  const tb = document.getElementById('globalRuleRows');
  const q = (document.getElementById('gFilterTag').value || '').toLowerCase();
  let rows = _rules.filter(r => r.device_id === 0 && r.alarm_type === 'value');
  if (q) rows = rows.filter(r => String(r.tag).toLowerCase().includes(q));
  tb.innerHTML = rows.length
    ? rows.map(r => _ruleRowEdit(r, false)).join('')
    : `<tr><td colspan="6" class="empty">${q
        ? 'No global rules match this search.'
        : 'No global rules yet — add one with the form above. It will apply to all meters automatically.'}</td></tr>`;
}

function renderOverrides() {
  const tb = document.getElementById('overrideRows');
  const ids = new Set(_devicesFor('c').map(d => Number(d.id)));
  const type = (document.getElementById('cFilterType') || {}).value || '';
  let rows = _rules.filter(r => r.device_id !== 0 && ids.has(Number(r.device_id)));
  if (type) rows = rows.filter(r => r.alarm_type === type);
  tb.innerHTML = rows.length
    ? rows.map(r => _ruleRowEdit(r, true)).join('')
    : '<tr><td colspan="9" class="empty">No per-meter overrides match this filter — all meters follow the global rules.</td></tr>';
  const all = document.getElementById('ovAllChk');
  if (all) all.checked = false;
}

function toggleAllOverrideChk(cb) {
  document.querySelectorAll('.ovChk').forEach(c => { c.checked = cb.checked; });
}

/* Bulk delete — delete all selected rules in ONE workbook write
   (rule-by-rule delete was slow: each delete rewrote the whole config.xlsx). */
async function delSelectedRules() {
  const ids = [...document.querySelectorAll('.ovChk:checked')].map(c => Number(c.value));
  if (!ids.length) { alert('Select at least one rule first (left checkbox).'); return; }
  if (!window.confirm(`Delete ${ids.length} rule(s)? This cannot be undone.`)) return;
  try {
    const r = await api.post('/api/alarms/rules/bulk_delete', { ids });
    toast(`🗑 ${r.deleted ?? ids.length} rule(s) deleted`);
    loadRules();
  } catch (e) { alert('Delete failed: ' + e.message); loadRules(); }
}

async function addGlobalRule() {
  const tag = document.getElementById('grTag').value;
  const val = document.getElementById('grVal').value.trim();
  const ops = _checkedOps('grOp');
  const sev = document.getElementById('grSev').value;
  if (!tag) { alert('Select a tag (add tags in Tag Mapping first).'); return; }
  if (!val) { alert('Enter a value — it is the only limit (Min/Max are no longer separate).'); return; }
  if (!ops.length) { alert('Select at least one operator (Up / Down / Up-Eq / Down-Eq / Equal / Not-Equal).'); return; }
  try {
    await api.post('/api/alarms/rules', {
      device_id: 0, tag, alarm_type: 'value',
      value_limit: val, operators: ops.join(','), severity: sev, enabled: '1'
    });
    toast('Global rule added — now applies to all meters (' + tag + ')');
    document.getElementById('grVal').value = '';
    document.querySelectorAll('.grOp').forEach(c => { c.checked = false; });
    loadRules();
  } catch (e) { alert('Could not add rule: ' + e.message); }
}

async function updateRule(id, payload) {
  try {
    await api.put('/api/alarms/rules/' + id, payload);
    toast('Rule updated');
  } catch (e) { alert('Could not update: ' + e.message); }
}

async function delRule(id) {
  if (!window.confirm('Delete this rule?')) return;
  try {
    await api.del('/api/alarms/rules/' + id);
    toast('Rule deleted');
    loadRules();
  } catch (e) { alert('Could not delete: ' + e.message); }
}

/* ---- BULK ---------------------------------------------------------- */
function renderBulkList() {
  const box = document.getElementById('bulkList');
  const q = (document.getElementById('bulkSearch').value || '').toLowerCase();
  const groups = {};
  _bulkShown = [];
  _devicesFor('b').forEach(d => {
    const key = String(d.department || '').trim() || 'No department';
    if (q && !(d.name || '').toLowerCase().includes(q) && !key.toLowerCase().includes(q)) return;
    (groups[key] = groups[key] || []).push(d);
    _bulkShown.push(d);
  });
  const keys = Object.keys(groups).sort();
  box.innerHTML = keys.length ? keys.map(k => `
    <div style="margin-bottom:.35rem">
      <div class="text-xs" style="color:var(--txt-muted);font-weight:700;letter-spacing:.08em;
           text-transform:uppercase;padding:.35rem .5rem">🏭 ${esc(k)}</div>
      ${groups[k].map(d => `
        <label>
          <input type="checkbox" class="bulkChk" value="${d.id}"
                 ${_bulkSel.has(Number(d.id)) ? 'checked' : ''} onchange="bulkToggle(this)">
          ${esc(d.name)}
        </label>`).join('')}
    </div>`).join('') : '<div class="muted text-sm" style="padding:.8rem">No meters found.</div>';
  _updateSelCount();
}

function bulkToggle(cb) {
  const id = Number(cb.value);
  if (cb.checked) _bulkSel.add(id); else _bulkSel.delete(id);
  _updateSelCount();
}

function bulkSelectAll(on) {
  if (on) {
    _devices.forEach(d => _bulkSel.add(Number(d.id)));
  } else {
    _bulkSel.clear();
  }
  renderBulkList();
}

/* Select every meter currently VISIBLE after the filters/search — the quick
   way to grab one plant's or one department's whole meter list. */
function bulkSelectFiltered() {
  if (!_bulkShown.length) { alert('No meters match this filter.'); return; }
  _bulkShown.forEach(d => _bulkSel.add(Number(d.id)));
  renderBulkList();
  toast(`☑ ${_bulkShown.length} filtered meter(s) selected`);
}

function _updateSelCount() {
  const el = document.getElementById('selCount');
  if (el) el.textContent = `${_bulkSel.size} meter${_bulkSel.size === 1 ? '' : 's'} selected`;
}

async function bulkApplyValue() {
  const ids = [..._bulkSel];
  if (!ids.length) { alert('Select at least one meter first.'); return; }
  const tag = document.getElementById('bvTag').value;
  const val = document.getElementById('bvVal').value.trim();
  const ops = _checkedOps('bvOp');
  const sev = document.getElementById('bvSev').value;
  if (!tag) { alert('Select a tag.'); return; }
  if (!val) { alert('Enter a value — it is the only limit (Min/Max are no longer separate).'); return; }
  if (!ops.length) { alert('Select at least one operator (Up / Down / Equal …).'); return; }
  try {
    const r = await api.post('/api/alarms/rules/bulk', {
      device_ids: ids, alarm_type: 'value', tag,
      value_limit: val, operators: ops.join(','), severity: sev, enabled: '1'
    });
    toast(`⚡ Rule applied to ${r.applied} meter(s) for "${tag}"`);
    loadRules();
  } catch (e) { alert('Could not apply: ' + e.message); }
}

async function bulkComm(on) {
  const ids = [..._bulkSel];
  if (!ids.length) { alert('Select at least one meter first.'); return; }
  try {
    const r = await api.post('/api/alarms/rules/bulk', {
      device_ids: ids, alarm_type: 'status',
      severity: 'Critical', enabled: on ? '1' : '0'
    });
    toast(`🔌 ${r.applied} meter(s) ke comm alarms ${on ? 'ENABLED' : 'DISABLED'}`);
    loadRules();
  } catch (e) { alert('Could not apply: ' + e.message); }
}

/* ---- boot ---------------------------------------------------------- */
loadActive();
loadKpis();
setInterval(() => {
  if (_curTab === 'active') { loadActive(); loadKpis(); }
}, 15000);
