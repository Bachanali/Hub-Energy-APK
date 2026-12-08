/* ================================================================
   plant_faults.js — Plants page: ONE compact live-fault bar.
   • All active faults slide through the bar (only when they don't fit —
     2-3 that fit comfortably stay static).
   • Filter buttons: All Faults (default) / Critical Faults / Warning
     Faults — only the faults being shown in the bar (All / Critical / Warning).
   History/real-fault cards are intentionally NOT repeated here: they
   live on the Alarm Center. Only loaded with alarms_ui.
   ================================================================ */

const PF_SEV = { Critical: '#be123c', Warning: '#b45309' };
let _pfRows = [];        // last fetched ACTIVE faults
let _pfFilter = 'all';   // 'all' | 'critical' | 'warning'

function pfEsc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* Which faults the bar should currently show. */
function pfShown() {
  if (_pfFilter === 'critical') return _pfRows.filter(r => r.severity === 'Critical');
  if (_pfFilter === 'warning')  return _pfRows.filter(r => r.severity !== 'Critical');
  return _pfRows;
}

function pfSetFilter(f) {
  _pfFilter = f;
  document.querySelectorAll('.fb-filter').forEach(b =>
    b.classList.toggle('active', b.dataset.f === f));
  pfRenderBar();
}

/* Render the bar from _pfRows + current filter (no network). */
function pfRenderBar() {
  const bar = document.getElementById('faultBar');
  if (!bar) return;
  const total = _pfRows.length;
  const crit  = _pfRows.filter(r => r.severity === 'Critical').length;

  // button counts (always show the full breakdown)
  const bAll = document.getElementById('fbcAll');
  if (!bAll) return;                       // non-alarm user: bar not rendered
  bAll.textContent = total;
  document.getElementById('fbcCrit').textContent = crit;
  document.getElementById('fbcWarn').textContent = total - crit;

  const rows = pfShown();
  bar.classList.toggle('clear', total === 0);
  document.getElementById('fbIcon').textContent = total ? '🚨' : '✓';
  document.getElementById('fbCount').textContent = rows.length;  // what you see

  const track = document.getElementById('fbTrack');
  track.classList.remove('scrolling');
  track.style.removeProperty('--fb-dur');

  if (!total) {                            // nothing wrong at all → green bar
    track.innerHTML =
      `<span class="fb-pill" style="color:var(--emerald);border-color:rgba(4,120,87,.35)">` +
      `✅ All clear — no active faults</span>`;
    return;
  }
  if (!rows.length) {                      // filter selected, nothing matches
    const label = _pfFilter === 'critical' ? 'critical' : 'warning';
    track.innerHTML = `<span class="fb-pill">— no ${label} faults at the moment</span>`;
    return;
  }
  const pill = r =>
    `<span class="fb-pill">` +
    `<span class="alm-sev-dot" style="background:${PF_SEV[r.severity] || '#64748b'}"></span>` +
    `<b>${pfEsc(r.device_name || '—')}</b> · ${pfEsc(r.message || r.alarm_type)}</span>`;
  const one = rows.map(pill).join('');
  track.innerHTML = one + one;             // duplicate set → seamless loop
  pfUpdateSlide();                          // sync (forces layout) — no wait
  requestAnimationFrame(pfUpdateSlide);     // after paint
  setTimeout(pfUpdateSlide, 150);           // safety net
}

/* Decide whether the pills need to slide: only when ONE full set does not
   fit the bar (2-3 faults that fit comfortably stay static, readable). */
function pfUpdateSlide() {
  const track = document.getElementById('fbTrack');
  const box = track && track.parentElement;
  if (!track || !box) return;
  track.classList.remove('scrolling');
  track.style.removeProperty('--fb-dur');
  if (box.clientWidth <= 0) return;         // not laid out yet — retried later
  const setW = track.scrollWidth / 2;       // width of ONE set
  if (setW > box.clientWidth + 8) {
    // ~45 px/sec so every pill stays readable while it slides
    track.style.setProperty('--fb-dur', Math.max(12, Math.round(setW / 45)) + 's');
    track.classList.add('scrolling');
  }
}

async function loadFaultBar() {
  if (!document.getElementById('faultBar')) return;
  try {
    _pfRows = await api.get('/api/alarms/active');
    pfRenderBar();
  } catch (e) { /* non-fatal */ }
}

function initPlantFaults() {
  loadFaultBar();
  setInterval(loadFaultBar, 15000);
  // re-check the slide decision when the bar is resized (window/dock changes)
  const box = document.querySelector('.fb-marquee');
  if (box && window.ResizeObserver) {
    new ResizeObserver(() => pfUpdateSlide()).observe(box);
  }
}
