/* Data Editor — inspect and correct raw logged readings, then rebuild the
   daily/monthly/yearly kWh figures derived from them.

   TIMESTAMP HANDLING — read this before touching anything below.
   The backend stores each reading's `ts` as an integer built by
   calendar.timegm() on a NAIVE local wall-clock string (see db_logger._ep).
   That treats the local time-of-day numbers AS IF they were UTC, purely as an
   encoding trick — it does not mean the reading actually happened at that UTC
   instant. Every other page in this app decodes it the same way (SQLite's
   strftime(...,'unixepoch') with no 'localtime' modifier), which reverses the
   encoding exactly and reproduces the original literal numbers.
   JavaScript's `new Date(ts*1000)` also holds true UTC-epoch semantics, so
   reading it back with LOCAL getters (getHours(), toLocaleString(), ...) would
   apply the browser's real timezone offset on top of an encoding that was
   never really UTC — silently shifting every displayed time by however many
   hours the local zone is offset from UTC. That is a serious bug for a tool
   whose whole job is showing someone the right value at the right time.
   The fix used everywhere below: read the Date back with the getUTC*()
   family, which mirrors calendar.timegm()/strftime(unixepoch) exactly and
   reproduces the original literal wall-clock numbers with no shift at all. */

let _devices = [];
let _cur = { device_id: null, columns: [], rows: [], page: 1, pages: 1, page_size: 300 };
let _dirty = new Map();     // "ts|tag" -> {device_id, tag, ts, seq, value}
let _selectedTs = new Set();

/* ---- timestamp helpers ------------------------------------------------ */
function fmtTs(ts) {
  const d = new Date(ts * 1000);
  const pad = n => String(n).padStart(2, '0');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  let h = d.getUTCHours();
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12; if (h === 0) h = 12;
  return `${months[d.getUTCMonth()]} ${d.getUTCDate()}, ${pad(h)}:${pad(d.getUTCMinutes())} ${ap}`;
}

// Local-wall-clock strings for <input type=datetime-local>, matching the
// convention already used on the device detail page (Tag Trend filters).
function _ldt(d) { const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; }

function _esc(s) { return String(s == null ? '' : s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

/* ---- range presets ----------------------------------------------------- */
function onRangeChange() {
  const custom = document.getElementById('rangeSel').value === 'custom';
  document.getElementById('customRange').classList.toggle('hidden', !custom);
}

function _currentRange() {
  const sel = document.getElementById('rangeSel').value;
  if (sel === 'custom') {
    return { start: document.getElementById('startAt').value,
             end:   document.getElementById('endAt').value };
  }
  const days = { '24h': 1, '7d': 7, '30d': 30 }[sel] || 1;
  const now = new Date();
  const start = new Date(now.getTime() - days * 86400000);
  return { start: _ldt(start), end: _ldt(now) };
}

/* ---- device list + plant / department filters ---------------------------- */
let _plantFilt = {plants:[], dept_map:{}, meter_plant:{}};

function _plantName() {
  const ps = document.getElementById('plantSel');
  if (!ps || !ps.value) return '';
  const p = (_plantFilt.plants || []).find(x => String(x.id) === String(ps.value));
  return p ? p.name : '';
}

/* Department options follow the selected plant (dept_map from the same
   access-scoped call); "All plants" offers every department on the meters. */
function _fillDeptSel() {
  const ds = document.getElementById('deptSel'); if (!ds) return;
  const prev = ds.value;
  const pn = _plantName();
  const set = new Set();
  if (pn) {
    const ps = document.getElementById('plantSel');
    ((_plantFilt.dept_map || {})[String(ps.value)] || []).forEach(n => set.add(String(n)));
  } else {
    _devices.forEach(d => String(d.department || '').split(',')
      .forEach(x => { if (x.trim()) set.add(x.trim()); }));
  }
  ds.innerHTML = '<option value="">-- All departments --</option>' +
    [...set].sort().map(n => `<option value="${_esc(n)}">${_esc(n)}</option>`).join('');
  if (prev && [...ds.options].some(o => o.value === prev)) ds.value = prev; else ds.value = '';
}

function _fillDeviceSel() {
  const sel = document.getElementById('deviceSel'); if (!sel) return;
  const prev = sel.value;
  if (!_devices.length) { sel.innerHTML = '<option value="">No devices configured</option>'; return; }
  const pn = _plantName();
  const dn = (document.getElementById('deptSel') || {}).value || '';
  let list = _devices;
  if (pn) list = list.filter(d => String(_plantFilt.meter_plant[String(d.id)] || '')
    .split(',').map(s => s.trim()).includes(pn));
  if (dn) list = list.filter(d => String(d.department || '')
    .split(',').map(s => s.trim()).includes(dn));
  if (!list.length) { sel.innerHTML = '<option value="">No devices match this plant/department</option>'; return; }
  sel.innerHTML = list.map(d =>
    `<option value="${d.id}">${_esc(d.name)}${d.department ? ' — ' + _esc(d.department) : ''}</option>`
  ).join('');
  if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function onPlantFilter() { _fillDeptSel(); _fillDeviceSel(); }
function onDeptFilter() { _fillDeviceSel(); }

async function _loadDevices() {
  try {
    _devices = await api.get('/api/devices');
  } catch (e) { _devices = []; }
  try {
    _plantFilt = await api.get('/api/plants/filters');
  } catch (e) { _plantFilt = {plants:[], dept_map:{}, meter_plant:{}}; }
  // Plant drop-down — only the plants this user may access.
  const ps = document.getElementById('plantSel');
  if (ps) ps.innerHTML = '<option value="">-- All plants --</option>' +
    (_plantFilt.plants || []).map(p => `<option value="${p.id}">${_esc(p.name)}</option>`).join('');
  _fillDeptSel();
  _fillDeviceSel();
}

/* ---- loading rows -------------------------------------------------------- */
async function loadRows(page) {
  const deviceId = document.getElementById('deviceSel').value;
  if (!deviceId) { toast('Pick a device first', 'error'); return; }
  if (_dirty.size && !confirm('You have unsaved edits that will be lost. Continue?')) return;

  const { start, end } = _currentRange();
  const onlyBad = document.getElementById('onlyBad').checked ? '1' : '0';
  const params = new URLSearchParams({
    device_id: deviceId, start, end, implausible: onlyBad,
    page: String(page || 1), page_size: String(_cur.page_size),
  });

  document.getElementById('rowSummary').textContent = 'Loading…';
  let resp;
  try {
    resp = await api.get('/api/data_editor/rows?' + params.toString());
  } catch (e) {
    document.getElementById('rowSummary').textContent = 'Error: ' + e.message;
    return;
  }

  _cur = { device_id: Number(deviceId), columns: resp.columns, rows: resp.rows,
           page: resp.page, pages: resp.pages, page_size: resp.page_size };
  _dirty.clear();
  _selectedTs.clear();
  _renderTable(resp);
}

function gotoPage(delta) {
  const next = _cur.page + delta;
  if (next < 1 || next > _cur.pages) return;
  loadRows(next);
}

function _renderTable(resp) {
  const head = document.getElementById('deHeadRow');
  const body = document.getElementById('deBody');

  head.innerHTML = '<th style="width:32px"><input type="checkbox" onchange="toggleSelectAll(this.checked)"></th>' +
    '<th>Time</th>' +
    resp.columns.map(c => `<th>${_esc(c)}</th>`).join('') +
    '<th style="width:130px">Actions</th>';

  if (!resp.rows.length) {
    body.innerHTML = `<tr><td colspan="${resp.columns.length + 3}" class="text-slate-400 text-sm px-3 py-6">
      No rows for this device in the selected range${resp.total === 0 && document.getElementById('onlyBad').checked ? ' (nothing flagged as implausible)' : ''}.</td></tr>`;
  } else {
    body.innerHTML = resp.rows.map(r => _rowHtml(r)).join('');
  }

  const from = resp.total ? (resp.page - 1) * resp.page_size + 1 : 0;
  const to = Math.min(resp.total, resp.page * resp.page_size);
  let summary = `${resp.total.toLocaleString()} row(s) found — showing ${from}–${to}`;
  if (resp.flagged_total) summary += ` · <span class="de-badge">${resp.flagged_total} flagged</span>`;
  if (resp.truncated) summary += ' · range too wide, results capped — narrow it for a complete view';
  document.getElementById('rowSummary').innerHTML = summary;
  document.getElementById('pageLabel').textContent = `Page ${resp.page} / ${resp.pages}`;
  _updateDeleteButton();
}

function _rowHtml(row) {
  const cells = _cur.columns.map(col => {
    const cell = row.values[col];
    const val = cell ? cell.value : null;
    const seq = cell ? cell.seq : 0;
    const key = row.ts + '|' + col;
    const dispVal = (val === null || val === undefined) ? '' : val;
    return `<td><input class="de-cell-input" type="number" step="any"
              value="${dispVal}" placeholder="—"
              data-ts="${row.ts}" data-tag="${_esc(col)}" data-seq="${seq}"
              onchange="markDirty(this)"></td>`;
  }).join('');
  return `<tr class="${row.flagged ? 'de-row-flag' : ''}" data-row-ts="${row.ts}">
    <td><input type="checkbox" class="de-row-chk" onchange="toggleRow(${row.ts}, this.checked)"></td>
    <td class="text-xs whitespace-nowrap">${fmtTs(row.ts)}${row.flagged ? ' <span class="de-badge">check</span>' : ''}</td>
    ${cells}
    <td class="whitespace-nowrap">
      <button class="btn btn-secondary text-xs px-2 py-1" onclick="saveRow(${row.ts})">Save</button>
      <button class="text-xs px-2 py-1" style="color:#b91c1c" onclick="deleteRow(${row.ts})">Del</button>
    </td>
  </tr>`;
}

/* ---- editing ------------------------------------------------------------ */
function markDirty(input) {
  const ts = Number(input.dataset.ts), tag = input.dataset.tag, seq = Number(input.dataset.seq);
  const raw = input.value.trim();
  input.classList.add('dirty');
  _dirty.set(ts + '|' + tag, {
    device_id: _cur.device_id, tag, ts, seq,
    value: raw === '' ? null : Number(raw),
  });
}

async function _pushCell(cell) {
  return api.put('/api/data_editor/value', cell);
}

async function saveRow(ts) {
  const keys = [..._dirty.keys()].filter(k => k.startsWith(ts + '|'));
  if (!keys.length) { toast('Nothing changed on this row'); return; }
  let ok = 0, fail = 0;
  for (const k of keys) {
    try { await _pushCell(_dirty.get(k)); _dirty.delete(k); ok++; }
    catch (e) { fail++; toast(e.message, 'error'); }
  }
  document.querySelectorAll(`input[data-ts="${ts}"]`).forEach(el => {
    if (!_dirty.has(ts + '|' + el.dataset.tag)) el.classList.remove('dirty');
  });
  if (ok) toast(`Saved ${ok} value(s)${fail ? `, ${fail} failed` : ''}`, fail ? 'error' : 'ok');
}

async function saveAllChanges() {
  if (!_dirty.size) { toast('No changes to save'); return; }
  const cells = [..._dirty.values()];
  let ok = 0, fail = 0;
  for (const cell of cells) {
    const key = cell.ts + '|' + cell.tag;
    try { await _pushCell(cell); _dirty.delete(key); ok++; }
    catch (e) { fail++; }
  }
  document.querySelectorAll('.de-cell-input.dirty').forEach(el => {
    if (!_dirty.has(el.dataset.ts + '|' + el.dataset.tag)) el.classList.remove('dirty');
  });
  toast(`Saved ${ok} value(s)${fail ? `, ${fail} failed` : ''}`, fail ? 'error' : 'ok');
}

/* ---- deleting ------------------------------------------------------------ */
function _cellsForRow(ts) {
  const row = _cur.rows.find(r => r.ts === ts);
  if (!row) return [];
  const cells = [];
  for (const col of _cur.columns) {
    const c = row.values[col];
    if (c) cells.push({ device_id: _cur.device_id, tag: col, ts, seq: c.seq });
  }
  return cells;
}

async function deleteRow(ts) {
  const cells = _cellsForRow(ts);
  if (!cells.length) return;
  if (!confirm(`Delete this reading (${fmtTs(ts)}, ${cells.length} value(s))? This cannot be undone.`)) return;
  try {
    const resp = await api.post('/api/data_editor/delete', { cells });
    toast(`Deleted ${resp.removed} value(s)`);
    loadRows(_cur.page);
  } catch (e) { toast(e.message, 'error'); }
}

function toggleRow(ts, checked) {
  checked ? _selectedTs.add(ts) : _selectedTs.delete(ts);
  _updateDeleteButton();
}

function toggleSelectAll(checked) {
  document.querySelectorAll('.de-row-chk').forEach(cb => {
    cb.checked = checked;
    const ts = Number(cb.closest('tr').dataset.rowTs);
    checked ? _selectedTs.add(ts) : _selectedTs.delete(ts);
  });
  _updateDeleteButton();
}

function _updateDeleteButton() {
  document.getElementById('delSelBtn').disabled = _selectedTs.size === 0;
  document.getElementById('delSelBtn').textContent =
    _selectedTs.size ? `Delete selected (${_selectedTs.size})` : 'Delete selected';
}

async function deleteSelected() {
  const cells = [..._selectedTs].flatMap(ts => _cellsForRow(ts));
  if (!cells.length) return;
  if (!confirm(`Delete ${_selectedTs.size} row(s) covering ${cells.length} value(s)? This cannot be undone.`)) return;
  try {
    const resp = await api.post('/api/data_editor/delete', { cells });
    toast(`Deleted ${resp.removed} value(s)`);
    loadRows(_cur.page);
  } catch (e) { toast(e.message, 'error'); }
}

/* ---- kWh rebuild ---------------------------------------------------------- */
let _rebuildTimer = null;

function _setRebuildUi(running, text, color) {
  document.getElementById('rebuildBtn').disabled = running;
  document.getElementById('rebuildBtn').textContent = running ? '⏳ Rebuilding…' : '🔁 Rebuild kWh history';
  const m = document.getElementById('rebuildMsg');
  m.textContent = text || '';
  m.style.color = color || '#94a3b8';
}

async function startRebuild() {
  try {
    const r = await api.post('/api/data_editor/rebuild_kwh', {});
    if (r.already_running) toast('A rebuild is already running');
    _pollRebuild();
  } catch (e) { toast(e.message, 'error'); }
}

async function _pollRebuild() {
  clearInterval(_rebuildTimer);
  const tick = async () => {
    let st;
    try { st = await api.get('/api/data_editor/rebuild_kwh/status'); }
    catch (e) { return; }
    if (st.running) {
      _setRebuildUi(true, 'Rebuilding daily/monthly/yearly kWh from raw readings — this can take a while on a large database…', '#93c5fd');
    } else {
      clearInterval(_rebuildTimer);
      if (st.ok === true) _setRebuildUi(false, `✓ Rebuild complete${st.finished ? ' at ' + st.finished : ''}`, '#10b981');
      else if (st.ok === false) _setRebuildUi(false, '✗ Rebuild failed: ' + (st.error || 'unknown error'), '#f59e0b');
      else _setRebuildUi(false, '', '#94a3b8');
    }
  };
  await tick();
  _rebuildTimer = setInterval(tick, 2500);
}

/* ---- init ------------------------------------------------------------------ */
(async () => {
  const now = new Date();
  document.getElementById('startAt').value = _ldt(new Date(now.getTime() - 86400000));
  document.getElementById('endAt').value = _ldt(now);
  await _loadDevices();
  _pollRebuild();   // pick up a rebuild already running from another tab
})();
