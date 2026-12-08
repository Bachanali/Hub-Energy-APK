/* device_detail.js — individual device page (dynamic KPI cards) */
// Chart line colors, darkened one step from the original 400/500-weight
// tones (tuned for a black canvas) so each line stays clearly visible
// against the new white chart canvas.
const COLORS = ['#b45309','#0e7490','#047857','#6d28d9','#c2410c',
                 '#be185d','#4d7c0f','#1d4ed8','#9f1239','#0f766e','#7e22ce','#c2410c'];

/* ── Scrollable external tooltip (positioned to the side of the cursor) ── */
function _getTooltipEl(){
  let el = document.getElementById('chartHtmlTooltip');
  if(!el){
    el = document.createElement('div');
    el.id = 'chartHtmlTooltip';
    el.style.cssText = [
      'position:fixed','z-index:9999','pointer-events:none','opacity:0',
      'transition:opacity .08s','max-height:60vh','overflow-y:auto',
      'background:#ffffff','border:1px solid #dde3ec',
      'border-radius:8px','padding:8px 10px','box-shadow:0 8px 24px rgba(15,23,41,.18)',
      'font-size:11px','line-height:1.5','min-width:180px','max-width:300px'
    ].join(';');
    document.body.appendChild(el);
  }
  return el;
}
function _externalTooltip(context){
  const {chart, tooltip} = context;
  const el = _getTooltipEl();
  if(tooltip.opacity === 0){ el.style.opacity='0'; return; }
  let html='';
  if(tooltip.title && tooltip.title.length){
    html += `<div style="color:#0f1729;font-weight:600;margin-bottom:4px;position:sticky;top:0;background:#ffffff;padding-bottom:2px">${tooltip.title[0]}</div>`;
  }
  const items=(tooltip.dataPoints||[]).filter(dp=>dp.raw!=null);
  items.forEach(dp=>{
    const c=dp.dataset.borderColor||dp.dataset.backgroundColor||'#888';
    const u=dp.dataset._unit||'';
    const v=parseFloat(dp.raw).toFixed(2);
    html += `<div style="display:flex;align-items:center;gap:6px;white-space:nowrap;color:#334155">
      <span style="width:9px;height:9px;border-radius:2px;background:${c};flex:none"></span>
      <span style="flex:1;overflow:hidden;text-overflow:ellipsis">${dp.dataset.label}</span>
      <span style="color:#0f1729;font-weight:600">${v} ${u}</span></div>`;
  });
  if(!items.length) html+='<div style="color:#64748b">No values</div>';
  el.innerHTML=html;
  const rect=chart.canvas.getBoundingClientRect();
  const OFFSET=18;
  let x=rect.left+tooltip.caretX+OFFSET, y=rect.top+tooltip.caretY;
  el.style.opacity='1';
  const tw=el.offsetWidth, th=el.offsetHeight;
  if(x+tw>window.innerWidth-8) x=rect.left+tooltip.caretX-tw-OFFSET;
  if(x<8) x=8;
  y=y-th/2;
  if(y<8) y=8;
  if(y+th>window.innerHeight-8) y=window.innerHeight-th-8;
  el.style.left=x+'px'; el.style.top=y+'px';
}

const TAG_AXIS = {
  kw:'yPower', kwh:'yEnergy', pf:'yPF',
  l1v:'yVolt', l2v:'yVolt', l3v:'yVolt', l12v:'yVolt', l23v:'yVolt', l31v:'yVolt',
  l1a:'yCurr', l2a:'yCurr', l3a:'yCurr'
};


/* ── Tag sort order — logical energy meter sequence ────────────────
   0-2:  Power (kW, kWh, PF)
   3:    Frequency
   10-12: Phase voltages L1V, L2V, L3V
   20-22: Phase currents L1A, L2A, L3A
   30-32: Line voltages L12V, L23V, L31V
   40-45: THD%
   99:    Everything else
────────────────────────────────────────────────────────────────── */
function _tagPri(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  /* Power metrics */
  if (/^kw$|activepow|eqvkw|realpower/.test(n) && !/kwh|kvar|kva/.test(n)) return 0;
  if (/kwh|energy|kwhtotal/.test(n))             return 1;
  if (/^pf$|powerfac|eqvpf|cosphi/.test(n))      return 2;
  if (/freq/.test(n))                             return 3;
  /* Line voltages FIRST (before phase voltages, more specific) */
  if (/l12|l1l2/.test(n))                         return 30;
  if (/l23|l2l3/.test(n))                         return 31;
  if (/l31|l3l1/.test(n))                         return 32;
  /* Phase voltages (line voltages already caught above) */
  if (/l1v|l1volt|l1n|vl1|uan/.test(n) && !/l1a|thd/.test(n))  return 10;
  if (/l2v|l2volt|l2n|vl2|ubn/.test(n) && !/l2a|thd/.test(n))  return 11;
  if (/l3v|l3volt|l3n|vl3|ucn/.test(n) && !/l3a|thd/.test(n))  return 12;
  /* Phase currents */
  if (/l1a|l1amp|l1cur|il1/.test(n) && !/thd/.test(n))  return 20;
  if (/l2a|l2amp|l2cur|il2/.test(n) && !/thd/.test(n))  return 21;
  if (/l3a|l3amp|l3cur|il3/.test(n) && !/thd/.test(n))  return 22;
  /* THD — voltage THD */
  if (/l1.*volt.*thd|l1volt.*thd|thd.*l1volt|l1v.*thd/.test(n)) return 40;
  if (/l2.*volt.*thd|l2volt.*thd|thd.*l2volt|l2v.*thd/.test(n)) return 41;
  if (/l3.*volt.*thd|l3volt.*thd|thd.*l3volt|l3v.*thd/.test(n)) return 42;
  /* THD — current THD */
  if (/l1.*amp.*thd|l1amp.*thd|thd.*l1amp|l1a.*thd/.test(n))    return 43;
  if (/l2.*amp.*thd|l2amp.*thd|thd.*l2amp|l2a.*thd/.test(n))    return 44;
  if (/l3.*amp.*thd|l3amp.*thd|thd.*l3amp|l3a.*thd/.test(n))    return 45;
  /* catch-all THD */
  if (/thd/.test(n))    return 46;
  /* reactive / apparent power */
  if (/kvar/.test(n))   return 50;
  if (/kva/.test(n))    return 51;
  return 99;
}
let _devId, _trendChart, _kwhChart, _datasets=[], _visibleTags=new Set(), _trendLabels=[], _allDeviceTags=[];

function _releaseDevWatch(){
  if(_devId==null) return;
  const body=JSON.stringify({ids:[_devId]});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    }else{
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}
window.addEventListener('pagehide', _releaseDevWatch);
window.addEventListener('beforeunload', _releaseDevWatch);
let _kpiBuilt = false;
let _primeTries = 0;   // holds the skeleton until the first FRESH reading

/* ── Local datetime helpers ──────────────────────────────────────── */
function _ldt(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;}
function _ld(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;}
function _lbl(s){if(!s)return '';const p=s.split('T');return (p[0]||'').slice(5).replace('-','/')+' '+(p[1]||'').slice(0,5);}

/* ── Tag color by name (fuzzy match) ────────────────────────────── */
function _tagColor(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if (/kwh|energy|energ/.test(n))              return 'text-emerald-400';
  if (/^kw$|activepow|eqvkw|ekvkw/.test(n))   return 'text-amber-400';
  if (/kvar|reactivep/.test(n))                return 'text-yellow-400';
  if (/pf$|powerfac|eqvpf/.test(n))            return 'text-violet-400';
  if (/freq/.test(n))                          return 'text-pink-400';
  if (/l12|l1l2|l1-l2/.test(n))               return 'text-sky-300';
  if (/l23|l2l3|l2-l3/.test(n))               return 'text-sky-400';
  if (/l31|l3l1|l3-l1/.test(n))               return 'text-sky-500';
  if (/l1v|l1vol/.test(n))                     return 'text-cyan-300';
  if (/l2v|l2vol/.test(n))                     return 'text-cyan-400';
  if (/l3v|l3vol/.test(n))                     return 'text-cyan-500';
  if (/l1a|l1amp|l1cur/.test(n))               return 'text-orange-300';
  if (/l2a|l2amp|l2cur/.test(n))               return 'text-orange-400';
  if (/l3a|l3amp|l3cur/.test(n))               return 'text-orange-500';
  if (/amp|curr|eqvamp/.test(n))               return 'text-orange-400';
  if (/volt/.test(n))                          return 'text-cyan-400';
  return 'text-slate-300';
}

/* ── Fuzzy TAG → axis mapping ────────────────────────────────────── */
function _axisFor(name) {
  const n = (name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if (/kwh|energy/.test(n))   return 'yEnergy';
  if (/^kw$|kw[^h]|activep/.test(n)) return 'yPower';
  if (/pf|powerfac/.test(n))  return 'yPF';
  if (/amp|curr|l\da/.test(n)) return 'yCurr';
  if (/volt|l\dv/.test(n))    return 'yVolt';
  return 'yPower';
}

/* ── Init ────────────────────────────────────────────────────────── */
async function initDeviceDetail(devId){
  _devId = devId;
  // Fetch the FULL tag list for this device from config, so every tag always
  // renders even if its live value hasn't arrived yet (or its register is
  // temporarily unreadable). Missing values show as 0 instead of the tag
  // disappearing.
  try{
    const all = await fetch('/api/tags').then(r=>r.json()).catch(()=>[]);
    _allDeviceTags = all
      .filter(t=>String(t.device_id)===String(devId))
      .map(t=>({name:t.name, unit:t.unit||''}));
  }catch(e){ _allDeviceTags=[]; }
  const now = new Date();
  // setDTValue: in phone portrait these inputs become plain DATE pickers
  // (base.html swaps the type), and a datetime string would clear them.
  (window.setDTValue||function(el,v){el.value=v;})(document.getElementById('trendStart'), _ld(now)+'T00:00');
  (window.setDTValue||function(el,v){el.value=v;})(document.getElementById('trendEnd'),   _ldt(now));
  const z=n=>String(n).padStart(2,'0');
  const mEl=document.getElementById('kwMonth');
  if(mEl) mEl.value=`${now.getFullYear()}-${z(now.getMonth()+1)}`;
  const yEl=document.getElementById('kwYear');
  if(yEl){ for(let y=now.getFullYear();y>=now.getFullYear()-5;y--){const o=document.createElement('option');o.value=y;o.textContent=y;yEl.appendChild(o);} }
  // Start live tag polling FIRST and independently, so the instrument panels
  // always render even if chart setup hits a problem.
  pollLive();
  setInterval(pollLive, 3000);
  // Refresh trend every 60s ONLY while showing a live "today" window (keeps the
  // line growing and rolls over at midnight). A past date range the user picked
  // is left untouched — no refresh, no snapping to today.
  setInterval(()=>{
    const sEl=document.getElementById('trendStart'), eEl=document.getElementById('trendEnd');
    if(!sEl||!eEl) return;
    const now=new Date(), todayStr=_ld(now);
    const startDay=(sEl.value||'').slice(0,10), endDay=(eEl.value||'').slice(0,10);
    if(endDay && endDay < todayStr) return;          // viewing the past → leave alone
    if(startDay===todayStr){ (window.setDTValue||function(el,v){el.value=v;})(eEl,_ldt(now)); try{ loadTrend(); }catch(e){} }
  }, 60000);
  try{ _buildCharts(); loadTrend(); loadKwh(); }
  catch(e){ console.warn('chart setup failed', e); }

  /* ── 🔔 Alarms panel — LIVE + HISTORY for THIS meter only ─────────
     The panel sits right under the live dashboard so a fault on THIS
     meter is visible without leaving the page. Live tab polls every 10s
     (open episodes keep a running duration); History tab lists the meter's
     past episodes with start / end / duration. */
  _devAlmLive = [];
  _devAlmTab  = 'live';
  _devAlmTick();
  setInterval(_devAlmTick, 10000);
}

let _devAlmLive = [], _devAlmTab = 'live';

function _devAlmEsc(s){ return String(s==null?'':s).replace(/[&<>"']/g,
  c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

function _devAlmSev(sev){
  return sev==='Critical'
    ? '<span class="text-red-400 font-bold">Critical</span>'
    : '<span class="text-amber-400 font-semibold">Warning</span>';
}

function _devAlmTh(txt){ return `<th class="py-1.5 pr-3 text-slate-400 text-xs font-semibold whitespace-nowrap">${txt}</th>`; }
function _devAlmTd(html){ return `<td class="py-1.5 pr-3 text-slate-300 text-xs whitespace-nowrap">${html}</td>`; }

/* Compact details line under a fault message — only the non-empty parts. */
function _devAlmDetails(r){
  const p=[];
  if(r.tag)         p.push('Tag: <b>'+_devAlmEsc(r.tag)+'</b>');
  if(r.value)       p.push('Value: <b>'+_devAlmEsc(r.value)+'</b>');
  if(r.limit_text) p.push('Limits: <b>'+_devAlmEsc(r.limit_text)+'</b>');
  return p.length ? `<div class="text-slate-500" style="font-size:10px;white-space:normal;margin-top:1px">${p.join(' · ')}</div>` : '';
}

/* Tab switch — Live ⇄ History (state + date + export tools only on history). */
function devAlmTab(which){
  _devAlmTab = which==='history' ? 'history' : 'live';
  const live=document.getElementById('devAlmTabLive'), hist=document.getElementById('devAlmTabHist');
  if(live) live.className = _devAlmTab==='live'  ? 'btn-primary text-xs px-3 py-1' : 'btn btn-secondary text-xs px-3 py-1';
  if(hist) hist.className = _devAlmTab==='history'? 'btn-primary text-xs px-3 py-1' : 'btn btn-secondary text-xs px-3 py-1';
  const tools=document.getElementById('devAlmHistTools');
  if(tools) tools.style.display = _devAlmTab==='history' ? '' : 'none';
  _devAlmTick();
}

/* ⬇ Excel export — exactly the filters the History tab is showing
   (state + from/to), this meter only, same 6-sheet workbook. */
function devAlmExport(){
  const p = new URLSearchParams({ids: _devId});
  const st=(document.getElementById('devAlmState')||{}).value||'';
  if(st) p.set('state', st);
  const f=(document.getElementById('devAlmFrom')||{}).value||'';
  if(f) p.set('from', f);
  const t=(document.getElementById('devAlmTo')||{}).value||'';
  if(t) p.set('to', t);
  window.location = '/api/report/alarm_export?' + p.toString();
}

/* One clock tick: the LIVE list is always fetched (it feeds the 🔔 count),
   history only while its tab is open so the durations keep running. */
async function _devAlmTick(){
  if(!document.getElementById('devAlarmPanel')) return;
  await _loadDevAlmLive();
  if(_devAlmTab==='history') _loadDevAlmHist();
}

async function _loadDevAlmLive(){
  const rows = await fetch('/api/alarms/active?device_id='+_devId)
                 .then(r=>r.json()).catch(()=>[]);
  _devAlmLive = Array.isArray(rows) ? rows : [];
  const badge=document.getElementById('devAlmBadge'), cnt=document.getElementById('devAlmCount');
  if(badge) badge.style.display = _devAlmLive.length ? '' : 'none';
  if(cnt)   cnt.textContent = _devAlmLive.length;
  if(_devAlmTab!=='live') return;      // history open → only the count updates

  const foot=document.getElementById('devAlmFoot');
  if(foot) foot.textContent = _devAlmLive.length
    ? `${_devAlmLive.length} ACTIVE alarm${_devAlmLive.length===1?'':'s'} on this meter · auto-refresh 10s`
    : 'No active alarms — the meter is healthy · auto-refresh 10s';

  document.getElementById('devAlmHead').innerHTML =
    `<tr>${['Fault','Severity','Since','Running'].map(_devAlmTh).join('')}</tr>`;
  document.getElementById('devAlmRows').innerHTML = _devAlmLive.length
    ? _devAlmLive.map(r=>`
      <tr class="border-b border-slate-800">
        <td class="py-1.5 pr-3">
          <span class="text-white text-xs font-semibold">${_devAlmEsc(r.message||r.alarm_type)}</span>
          ${_devAlmDetails(r)}
        </td>
        ${_devAlmTd(_devAlmSev(r.severity))}
        ${_devAlmTd(`<span class="text-slate-400">${_devAlmEsc(r.ts||'—')}</span>`)}
        ${_devAlmTd(r.ongoing?`<span class="text-red-400 font-semibold">⏱ ${_devAlmEsc(r.duration)} …</span>`
                              :`<span class="text-slate-400">${_devAlmEsc(r.duration||'—')}</span>`)}
      </tr>`).join('')
    : '<tr><td colspan="4" class="text-slate-400 text-sm py-4 text-center">✅ No active alarms — the meter is healthy.</td></tr>';
}

async function _loadDevAlmHist(){
  const st=(document.getElementById('devAlmState')||{}).value||'';
  const f =(document.getElementById('devAlmFrom')||{}).value||'';
  const t =(document.getElementById('devAlmTo')||{}).value||'';
  const d = await fetch(`/api/alarms/history?device_id=${_devId}&limit=100` +
                        `&state=${encodeURIComponent(st)}&from=${f}&to=${t}`)
              .then(r=>r.json()).catch(()=>({rows:[],total:0}));
  const rows=(d&&d.rows)||[], total=(d&&d.total)||0;
  const foot=document.getElementById('devAlmFoot');
  if(foot) foot.textContent = total
    ? `${rows.length} episode(s) dikhaye · is meter ke total ${total} alarm record(s)`
    : 'No alarm history for this meter.';
  document.getElementById('devAlmHead').innerHTML =
    `<tr>${['Start','End','State','Fault'].map(_devAlmTh).join('')}</tr>`;
  document.getElementById('devAlmRows').innerHTML = rows.length
    ? rows.map(r=>`
      <tr class="border-b border-slate-800">
        ${_devAlmTd(`<span class="text-slate-400">${_devAlmEsc(r.ts||'—')}</span>`)}
        <td class="py-1.5 pr-3 text-slate-300 text-xs">
          ${r.end?_devAlmEsc(r.end):(r.ongoing?'<span class="text-red-400">chalu…</span>':'<span class="text-slate-600">—</span>')}
          <div class="text-slate-500" style="font-size:10px;white-space:normal;margin-top:1px">
            ${r.ongoing?`<span class="text-red-400 font-semibold">⏱ ${_devAlmEsc(r.duration)} …</span>`
                       :_devAlmEsc(r.duration||'—')}
          </div>
        </td>
        ${_devAlmTd(r.state==='active'?'<span class="text-red-400 font-bold">ACTIVE</span>'
                                      :'<span class="text-emerald-400">CLEARED</span>')}
        <td class="py-1.5 pr-3">
          <span class="text-white text-xs font-semibold">${_devAlmEsc(r.message||r.alarm_type)}</span>
          ${_devAlmDetails(r)}
        </td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="text-slate-400 text-sm py-4 text-center">No alarm history found.</td></tr>';
}

/* ── Live KPI cards — DYNAMIC (works with ANY tag name) ─────────── */
// Categorize a tag into a group for the dashboard layout
function _tagGroup(name){
  const n=(name||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(/thd/.test(n)) return 'thd';
  if(/^kw$|kwh|^pf$|activepow|eqvkw|energy|powerfac|freq|kvar|kva/.test(n) && !/volt|amp|cur/.test(n)) return 'power';
  if(/volt|l\dv|l1n|l2n|l3n|uan|ubn|ucn|uab|ubc|uca/.test(n)) return 'voltage';
  if(/amp|cur|l\da|il\d/.test(n)) return 'current';
  return 'other';
}
// Finer split within Voltage and THD — "L1 Volt" (phase-to-neutral) reads
// very differently from "L1-L2 Volt" (phase-to-phase), and "L1 Volt THD%"
// is a different kind of measurement from "L1 Amp THD%" — lumping them
// under one heading made it hard to tell which gauge was which at a
// glance, so each becomes its own titled, distinctly-coloured group.
function _tagSubGroup(name, group){
  if(group==='voltage') return /[a-z]?\d\s*-\s*[a-z]?\d/i.test(name||'') ? 'voltLine' : 'voltPhase';
  if(group==='thd') return /amp/i.test(name||'') ? 'thdAmp' : 'thdVolt';
  return group;
}
const SUBGROUPS=[
  {key:'voltPhase', title:'Phase Voltage', color:'#0369a1', bg:'#e0f2fe'},
  {key:'voltLine',  title:'Line Voltage',  color:'#0e7490', bg:'#cffafe'},
  {key:'current',   title:'Current',       color:'#c2410c', bg:'#ffedd5'},
  {key:'thdVolt',   title:'Voltage THD%',  color:'#6d28d9', bg:'#f3e8ff'},
  {key:'thdAmp',    title:'Current THD%',  color:'#a21caf', bg:'#fae8ff'},
  {key:'other',     title:'Other',         color:'#b45309', bg:'#fef3c7'},
];

async function pollLive(){
  const d = await fetch(`/api/device/${_devId}/live`).then(r=>r.json()).catch(()=>({}));
  const tags  = d.tags || {};
  const badge = document.getElementById('onlineBadge');
  if(badge){
    badge.textContent = d.online ? '⬤ Online' : '⬤ Offline';
    // Inline styles (not the text-white/text-red-100 utility classes) so this
    // stays correct regardless of the app-wide light-mode text color rules —
    // a colored status pill keeps light text on its own dark-saturated fill
    // in any theme.
    badge.className = `px-3 py-0.5 rounded-full text-xs font-bold ${d.online?'bg-emerald-700':'bg-red-800'}`;
    badge.style.color = d.online ? '#ffffff' : '#fecaca';
  }
  const ts = document.getElementById('lastTs');
  if(ts) ts.textContent = d.ts||'';

  // Mirror the same online/offline state onto the meter visual's own LED
  // and phase-indicator bars, so the "physical meter" reads correctly too.
  const mLed=document.getElementById('meterLed'), mLedTxt=document.getElementById('meterLedTxt');
  if(mLed){ mLed.className = 'meter-led ' + (d.online ? 'on' : 'off'); }
  if(mLedTxt){ mLedTxt.textContent = d.online ? 'LIVE' : 'OFFLINE'; }
  const mPhases=document.getElementById('meterPhases');
  if(mPhases){ mPhases.querySelectorAll('span').forEach(s=>s.classList.toggle('live', !!d.online)); }

  // Merge live values onto the FULL configured tag list so every tag always
  // appears. A tag with no live value this poll shows as 0 rather than vanishing.
  // Values arrive exactly as the meter reads them (no offset is applied
  // anywhere), so what shows here always matches the number on the panel.
  const merged = {};
  if(_allDeviceTags.length){
    _allDeviceTags.forEach(t=>{
      const live = tags[t.name];
      merged[t.name] = live!==undefined
        ? {value: live.value, unit: live.unit||t.unit}
        : {value: 0, unit: t.unit};
    });
    // Include any live tag not in the config list (safety net)
    Object.keys(tags).forEach(nm=>{ if(!(nm in merged)) merged[nm]=tags[nm]; });
  } else {
    Object.assign(merged, tags);
  }

  const tagEntries = Object.entries(merged).sort((a,b) => _tagPri(a[0]) - _tagPri(b[0]));
  if(!tagEntries.length) return;

  if(!_kpiBuilt){
    // Don't flash the last (stale) snapshot the instant the page opens. Hold the
    // loading skeleton until we get a genuinely FRESH reading (age is small),
    // so a user who just logged in sees the live value — not the value from the
    // last logging sweep. Bounded: if the meter is offline/unreachable and never
    // returns a fresh read, build anyway after a few polls so it can't hang on
    // the skeleton forever (it then shows the 0 / offline state).
    _primeTries++;
    const fresh = (d.age != null && d.age < 6);
    if(!fresh && d.online !== false && _primeTries < 4){
      return;   // keep skeleton for one more poll
    }
    _buildDashboard(tagEntries);
    _kpiBuilt = true;
  } else {
    tagEntries.forEach(([name, info])=>{
      const el = document.getElementById('kv_'+_id(name));
      if(el){
        const newVal=_fmt(info?.value);
        if(el.textContent!==newVal){
          // Gauge value text is inside an <svg><text> with a unit shown
          // separately (id="gu_..."), so it has no trailing unit span to
          // preserve like the LCD digit rows do — plain textContent is
          // correct for both cases here.
          el.textContent=newVal;
          el.classList.remove('val-flash');
          void el.offsetWidth;  // restart animation
          el.classList.add('val-flash');
        }
      }
      const tagId=_id(name), group=_tagGroup(name);
      if(group!=='power') _gaugeSetValue(tagId, name, group, info?.value);
    });
  }
}

// Gauge color per instrument group (matches the section accent).
function _gaugeColor(group){
  return group==='voltage' ? '#0369a1' : group==='current' ? '#c2410c'
       : group==='thd' ? '#6d28d9' : '#b45309';
}
// Light tint of each group's accent, used for the card/dial background wash
// (contrast-checked: value text at the solid accent color still clears
// 4.5:1 against these tints, same as it does against plain white).
function _gaugeColorBg(group){
  return group==='voltage' ? '#e0f2fe' : group==='current' ? '#ffedd5'
       : group==='thd' ? '#f3e8ff' : '#fef3c7';
}

// Circular 270° gauges need a MAX to scale against. THD has a genuine fixed
// ceiling (there's no "THD class" the way there's an LV vs HV voltage
// class, 50% is always a sensible top). Voltage and Current both vary
// wildly by meter class/CT ratio — a 240V LV phase reading and a 11kV MV
// line reading can't share one fixed dial — so both grow their ceiling
// from the highest value actually seen this session, rounded UP to a
// clean number (1/2/2.5/5/10 × a power of ten, the same convention chart
// axes use) rather than an arbitrary decimal.
let _gaugeMaxSeen = {};
function _niceCeil(n){
  if(n<=0) return 10;
  const mag=Math.pow(10, Math.floor(Math.log10(n)));
  const norm=n/mag;
  const nice = norm<=1?1 : norm<=2?2 : norm<=2.5?2.5 : norm<=5?5 : 10;
  return nice*mag;
}
function _gaugeMax(name, group, value){
  if(group==='thd') return 50;
  const v = Math.abs(parseFloat(value)||0);
  const key = _id(name);
  const target = _niceCeil(v*1.25 || 10);
  const seeded = _gaugeMaxSeen[key];
  if(!seeded || target > seeded){ _gaugeMaxSeen[key] = target; }
  return _gaugeMaxSeen[key];
}

// 270° instrument dial: 0% sits at 135°, 100% at 405°(=45°), sweeping
// clockwise through the bottom — the same convention as the old arc, so
// ticks/needle/zones all line up exactly.
const GAUGE_R = 40, GAUGE_C = 2*Math.PI*GAUGE_R, GAUGE_ARC = GAUGE_C*0.75;
function _gaugeAngle(pct){ return 135 + 270*pct; }             // degrees
function _gaugePoint(pct, r){
  const rad = _gaugeAngle(pct) * Math.PI/180;
  return [50 + r*Math.cos(rad), 50 + r*Math.sin(rad)];
}
// A colored zone segment from pct `a` to `b`, drawn on the same rotated
// circle as the old fill-arc (dashoffset shifts WHERE the visible dash
// starts along that circle).
function _gaugeZone(a, b, cls){
  const len = (b-a)*GAUGE_ARC;
  return `<circle class="${cls}" cx="50" cy="50" r="${GAUGE_R}"
      stroke-dasharray="${len.toFixed(1)} ${GAUGE_C}"
      stroke-dashoffset="${(-a*GAUGE_ARC).toFixed(1)}"
      transform="rotate(135 50 50)"/>`;
}
function _gaugeTicks(){
  let s='';
  for(let i=0;i<=10;i++){
    const pct=i/10, major=(i%5===0);
    const [x1,y1]=_gaugePoint(pct, major?31:34);
    const [x2,y2]=_gaugePoint(pct, 40);
    s+=`<line class="gauge-tick${major?' major':''}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }
  return s;
}
function _gaugeScaleLabels(tagId){
  const [x0,y0]=_gaugePoint(0, 25), [x1,y1]=_gaugePoint(.5, 21), [x2,y2]=_gaugePoint(1, 25);
  return `<text class="gauge-scale-lbl" id="gs0_${tagId}" x="${x0.toFixed(1)}" y="${y0.toFixed(1)}" text-anchor="middle">0</text>
    <text class="gauge-scale-lbl" id="gs50_${tagId}" x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" text-anchor="middle"></text>
    <text class="gauge-scale-lbl" id="gs100_${tagId}" x="${x2.toFixed(1)}" y="${y2.toFixed(1)}" text-anchor="middle"></text>`;
}
function _gaugeSVG(tagId, color, colorBg){
  // Needle is drawn ONCE pointing at the 0% position (135°); live updates
  // then just add a CSS rotation on top of that baseline, which is what
  // lets the .gauge-needle{transition:transform} sweep it smoothly.
  // Tapered "kite" shape (wide at the hub, sharp at the tip, with a short
  // counterweight tail) instead of a plain line — this single change is
  // what makes a gauge read as a real instrument rather than a clock hand.
  const NEEDLE_PTS='26.67,73.33 43.64,53.54 54.95,45.05 46.46,56.36';
  return `
    <svg class="gauge-svg" viewBox="0 0 100 100" style="--gc:${color};--gc-bg:${colorBg}">
      <defs>
        <radialGradient id="face_${tagId}" cx="35%" cy="28%" r="80%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="55%" stop-color="${colorBg}"/>
          <stop offset="100%" stop-color="${color}" stop-opacity=".22"/>
        </radialGradient>
        <linearGradient id="needle_${tagId}" x1="15%" y1="15%" x2="85%" y2="85%">
          <stop offset="0%" stop-color="#f87171"/>
          <stop offset="50%" stop-color="#dc2626"/>
          <stop offset="100%" stop-color="#a11d1d"/>
        </linearGradient>
        <radialGradient id="hub_${tagId}" cx="35%" cy="32%" r="75%">
          <stop offset="0%" stop-color="#64748b"/>
          <stop offset="55%" stop-color="#334155"/>
          <stop offset="100%" stop-color="#0f172a"/>
        </radialGradient>
        <linearGradient id="bezel_${tagId}" x1="20%" y1="0%" x2="80%" y2="100%">
          <stop offset="0%" stop-color="#f8fafc"/>
          <stop offset="45%" stop-color="#94a3b8"/>
          <stop offset="100%" stop-color="#e2e8f0"/>
        </linearGradient>
        <linearGradient id="glass_${tagId}" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity=".55"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>
        <clipPath id="clip_${tagId}"><circle cx="50" cy="50" r="37"/></clipPath>
      </defs>
      <circle class="gauge-bezel" cx="50" cy="50" r="45.5" stroke="url(#bezel_${tagId})"/>
      <circle class="gauge-face" cx="50" cy="50" r="37" fill="url(#face_${tagId})"/>
      ${_gaugeZone(0, .7, 'gauge-zone-ok')}
      ${_gaugeZone(.7, .9, 'gauge-zone-warn')}
      ${_gaugeZone(.9, 1, 'gauge-zone-danger')}
      ${_gaugeTicks()}
      ${_gaugeScaleLabels(tagId)}
      <ellipse class="gauge-glass" cx="50" cy="36" rx="30" ry="17"
        fill="url(#glass_${tagId})" clip-path="url(#clip_${tagId})"/>
      <polygon class="gauge-needle" id="gn_${tagId}" points="${NEEDLE_PTS}" fill="url(#needle_${tagId})"
        style="transform-origin:50px 50px"/>
      <circle class="gauge-hub" cx="50" cy="50" r="4.4" fill="url(#hub_${tagId})"/>
      <circle class="gauge-hub-accent" cx="48.6" cy="48.6" r="1.1"/>
    </svg>
    <div class="gauge-readout"><span class="v" id="kv_${tagId}">0.0</span><span class="u" id="gu_${tagId}"></span></div>`;
}
function _gaugeSetValue(tagId, name, group, value){
  const max=_gaugeMax(name, group, value);
  const pct=Math.max(0, Math.min(1, (parseFloat(value)||0)/max));
  const needle=document.getElementById('gn_'+tagId);
  if(needle) needle.style.transform = `rotate(${(270*pct).toFixed(1)}deg)`;
  const s50=document.getElementById('gs50_'+tagId), s100=document.getElementById('gs100_'+tagId);
  if(s50)  s50.textContent  = _fmtScale(max/2);
  if(s100) s100.textContent = _fmtScale(max);
}
function _fmtScale(n){
  if(n>=1000) return (n/1000).toFixed(n>=10000?0:1)+'k';
  return n>=100 ? Math.round(n) : (n>=10 ? n.toFixed(0) : n.toFixed(1));
}

function _buildDashboard(tagEntries){
  const groups={power:[],voltage:[],current:[],thd:[],other:[]};
  tagEntries.forEach(e=>groups[_tagGroup(e[0])].push(e));

  // ---- Left: the meter's own digital display (kW / kWh / PF / freq) ----
  const lcdEl=document.getElementById('meterLcd');
  if(lcdEl){
    lcdEl.innerHTML = groups.power.map(([name,info])=>`
      <div class="meter-digit-row">
        <div class="meter-digit-lbl">${name}</div>
        <div class="meter-digit-val"><span id="kv_${_id(name)}">${_fmt(info?.value)}</span><span class="unit">${info?.unit||''}</span></div>
      </div>`).join('') || '<div class="meter-digit-row"><div class="meter-digit-lbl">No power tags configured</div></div>';
  }

  // ---- Right: gauge grid, one titled section per sub-group -------------
  // Two explicit rows rather than one flex-wrap flow — flex-wrap's natural
  // packing (based on available width) could put Voltage THD% on the same
  // row as Phase/Line Voltage/Current while stranding Current THD% alone
  // below, which reads as an arbitrary/confusing split. Row 1 is always the
  // instantaneous electrical readings; row 2 is always both THD groups
  // together, so the grouping is predictable regardless of screen width.
  const buckets={}; SUBGROUPS.forEach(s=>buckets[s.key]=[]);
  tagEntries.forEach(e=>{
    const group=_tagGroup(e[0]);
    if(group==='power') return;
    const sub=_tagSubGroup(e[0], group);
    (buckets[sub] || buckets.other).push(e);
  });
  const ROWS=[['voltPhase','voltLine','current','other'], ['thdVolt','thdAmp']];
  const sectionHTML=(s)=>{
    const items=buckets[s.key];
    const basis=Math.min(items.length,6)*108 + 40;
    return `
      <div class="gauge-section" style="flex-basis:${basis}px">
        <div class="gauge-section-title"><span>${s.title}</span><span class="line"></span></div>
        <div class="gauge-grid">
          ${items.map(([name])=>{
            const tagId=_id(name);
            return `
            <div class="gauge-card" style="--gc:${s.color};--gc-bg:${s.bg}">
              ${_gaugeSVG(tagId, s.color, s.bg)}
              <div class="gauge-label" title="${name}">${name}</div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
  };
  const gg=document.getElementById('groupGrid');
  if(gg){
    gg.innerHTML = ROWS.map(rowKeys=>{
      const rowSections=SUBGROUPS.filter(s=>rowKeys.includes(s.key) && buckets[s.key].length);
      return rowSections.length ? `<div class="gauge-flow">${rowSections.map(sectionHTML).join('')}</div>` : '';
    }).join('');
    // Fill in each gauge's unit text + initial arc position now that the
    // SVGs exist in the DOM.
    tagEntries.forEach(([name,info])=>{
      const tagId=_id(name), group=_tagGroup(name);
      if(group==='power') return;
      const u=document.getElementById('gu_'+tagId);
      if(u) u.textContent = info?.unit || '';
      _gaugeSetValue(tagId, name, group, info?.value);
    });
  }
}

function _id(name){ return (name||'').replace(/[^a-zA-Z0-9]/g,'_'); }
function _fmt(v){ return (v==null||v==='')?'0.00':parseFloat(v).toFixed(2); }

/* ── Charts ─────────────────────────────────────────────────────── */
function _buildCharts(){
  // Chart theme (app is permanently light, no dark/light toggle).
  const gc='#e2e8f0', tc='#475569';
  const ttBg='rgba(255,255,255,0.97)';
  const ttTitle='#0f1729', ttBody='#334155';
  const ttBorder='#cbd5e1';
  _trendChart = new Chart(document.getElementById('trendChart').getContext('2d'),{
    type:'line', data:{datasets:[]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:150},
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:true,position:"top",labels:{color:tc,boxWidth:10,padding:8,font:{size:10}}},
        tooltip:{
          enabled:false,
          external:_externalTooltip,
          mode:'index', intersect:false,
        }
      },
      scales:{
        x:{ticks:{color:tc,maxTicksLimit:12,maxRotation:30,font:{size:9}},grid:{color:gc}},
        yPower:{type:'linear',display:true,position:'left',
          title:{display:true,text:'Power / Energy',color:tc,font:{size:9}},
          ticks:{color:tc,font:{size:9}},grid:{color:gc},
          beginAtZero:false},
        yVolt:{type:'linear',display:true,position:'right',
          title:{display:true,text:'V',color:tc,font:{size:9}},
          ticks:{color:tc,font:{size:9}},grid:{drawOnChartArea:false}},
        yCurr:{type:'linear',display:false},
        yPF:{type:'linear',display:false,min:0,max:1.2},
        yEnergy:{type:'linear',display:false},
      }
    }
  });

  _kwhChart = new Chart(document.getElementById('kwhChart').getContext('2d'),{
    type:'bar',
    data:{labels:[],datasets:[{label:'kWh',data:[],_unit:'kWh',
      backgroundColor:'#f59e0b',hoverBackgroundColor:'#fbbf24',borderColor:'#fbbf24',borderWidth:1,borderRadius:4}]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:150},
      plugins:{
        legend:{display:true,position:"top",labels:{color:tc,font:{size:11}}},
        tooltip:{backgroundColor:ttBg,
          titleColor:ttTitle,bodyColor:ttBody,borderColor:ttBorder,borderWidth:1}
      },
      scales:{
        x:{ticks:{color:tc,maxRotation:0,font:{size:9}},grid:{color:gc}},
        y:{beginAtZero:true,ticks:{color:tc},grid:{color:gc},title:{display:true,text:'kWh',color:tc}}
      }
    }
  });
}

/* ── Tag filter ──────────────────────────────────────────────────────
   _pickedTags holds the user's choice. An EMPTY set deliberately means
   "everything" rather than "nothing", so the chart shows all tags until the
   user narrows it down — and clearing the selection puts it back to all.
   The chosen tags are sent to the server, so the date range is applied to just
   those tags instead of fetching every tag and hiding most of them. */
let _pickedTags = new Set();

function _tagFilterNames(){
  // Prefer the configured tag list; fall back to whatever the chart has loaded,
  // so the filter still works on a device whose config didn't load.
  const names = _allDeviceTags.map(t=>t.name);
  if(names.length) return names;
  return _datasets.map(d=>d.tag);
}

function toggleTagFilter(){
  const m=document.getElementById('tagFilterMenu');
  if(!m) return;
  const opening = m.classList.contains('hidden');
  m.classList.toggle('hidden');
  if(opening){
    renderTagFilter();
    const s=document.getElementById('tagFilterSearch');
    if(s){ s.value=''; filterTagList(''); s.focus(); }
  }
}

function renderTagFilter(){
  const list=document.getElementById('tagFilterList');
  if(!list) return;
  const names=_tagFilterNames();
  if(!names.length){
    list.innerHTML='<div class="text-slate-400 text-xs p-2">No tags configured for this meter.</div>';
    return;
  }
  // Nothing picked = all picked, so every box starts ticked. The cleared
  // sentinel is the opposite: every box unticked.
  const none  = _pickedTags.has(TAGS_NONE);
  const allOn = !none && _pickedTags.size===0;
  list.innerHTML = names.map(n=>{
    const on = !none && (allOn || _pickedTags.has(n));
    return `<label class="flex items-center gap-2 text-xs text-slate-700 px-2 py-1 rounded hover:bg-slate-100 cursor-pointer" data-tag="${_esc(n.toLowerCase())}">
      <input type="checkbox" ${on?'checked':''} onchange="pickTag('${_esc(encodeURIComponent(n))}',this.checked)">
      <span>${_esc(n)}</span></label>`;
  }).join('');
}

function filterTagList(q){
  q=(q||'').toLowerCase();
  document.querySelectorAll('#tagFilterList label').forEach(l=>{
    l.style.display = (!q || (l.getAttribute('data-tag')||'').includes(q)) ? 'flex' : 'none';
  });
}

/* Sentinel for "the user deliberately cleared everything". Needed because an
   empty set already means "all", so there would otherwise be no way to say
   "none" — clearing would silently show everything again. */
const TAGS_NONE = '\u0000none';

function pickTag(encName, on){
  const name=decodeURIComponent(encName);
  const names=_tagFilterNames();
  if(_pickedTags.has(TAGS_NONE)){
    // Coming out of a cleared state: start from an empty selection, and drop
    // the sentinel first or it would survive and keep the chart empty.
    _pickedTags.delete(TAGS_NONE);
  } else if(_pickedTags.size===0){
    // Implicit "all" — write it out in full, otherwise unticking one tag would
    // leave a single tag selected instead of all-but-one.
    names.forEach(n=>_pickedTags.add(n));
  }
  on ? _pickedTags.add(name) : _pickedTags.delete(name);
  if(_pickedTags.size===names.length) _pickedTags.clear();   // all ticked = all
  // Unticking the last remaining tag means none, not all.
  if(_pickedTags.size===0 && !on) _pickedTags.add(TAGS_NONE);
  _updateTagFilterLabel();
}

function tagFilterAll(on){
  _pickedTags.clear();
  if(!on) _pickedTags.add(TAGS_NONE);
  renderTagFilter();
  _updateTagFilterLabel();
}

function _updateTagFilterLabel(){
  const el=document.getElementById('tagFilterLabel');
  if(!el) return;
  if(_pickedTags.has(TAGS_NONE)){ el.textContent='No tags'; return; }
  const n=_pickedTags.size;
  el.textContent = n===0 ? 'All tags' : (n===1 ? [..._pickedTags][0] : n+' tags');
}

/* Selected tags for the request. [] = send nothing = server returns every tag.
   null = the user cleared the list, so don't ask the server at all. */
function _selectedTagList(){
  if(_pickedTags.has(TAGS_NONE)) return null;
  return [..._pickedTags];
}

const _esc = s => String(s==null?'':s)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');

// Close the dropdown when clicking anywhere else.
document.addEventListener('click', e=>{
  const wrap=document.getElementById('tagFilterWrap');
  const menu=document.getElementById('tagFilterMenu');
  if(wrap && menu && !wrap.contains(e.target)) menu.classList.add('hidden');
});

/* ── Trend chart data ────────────────────────────────────────────── */
/* Apply label is a CONSTANT — never read back from the DOM. Reading it caused
   "Apply stuck on Loading…": a second request started while the first was still
   running (e.g. changing the tag right after Apply) saved the button's current
   text, which was already "Loading…", then restored that. A sequence number
   makes sure only the newest request owns the button. */
const DTREND_APPLY_LABEL = 'Apply';
let _dtrendSeq = 0;
let _dtrendAbort = null;

function _dtrendBusy(on){
  const btn=document.getElementById('trendApplyBtn');
  if(!btn) return;
  btn.disabled = !!on;
  const txt = on ? 'Loading…' : DTREND_APPLY_LABEL;
  const lbl = btn.querySelector('.cf-label');
  if (lbl) lbl.textContent = txt; else btn.textContent = txt;   // keep the portrait icon
}

/* In phone portrait the pickers become plain DATE inputs (base.html swaps
   the type so they fit one row). A date-only "end" would mean midnight and
   silently empty the chart, so broaden it to the end of that day. */
function _dtFull(el, endOfDay){
  let v = el ? el.value : '';
  if(v && el.type === 'date') v += endOfDay ? 'T23:59' : 'T00:00';
  return v;
}

async function loadTrend(){
  // Load EXACTLY the range in the date boxes. Don't adjust dates here.
  const start=_dtFull(document.getElementById('trendStart'), false);
  const end=_dtFull(document.getElementById('trendEnd'), true);
  const params=new URLSearchParams();
  if(start) params.set('start',start);
  if(end)   params.set('end',end);

  const picked=_selectedTagList();
  if(picked===null){                       // user explicitly cleared every tag
    _datasets=[]; _trendLabels=[]; _visibleTags.clear();
    const empty=document.getElementById('trendEmpty');
    if(empty){ empty.classList.remove('hidden'); empty.textContent='No tags selected — pick at least one from the Tags menu'; }
    _trendChart.data.datasets=[]; _trendChart.data.labels=[]; _trendChart.update();
    return;
  }
  // Send the chosen tags so the server filters by date for JUST those tags.
  // An empty list sends nothing, and the server then returns every tag.
  picked.forEach(t=>params.append('tags',t));

  const seq = ++_dtrendSeq;
  if(_dtrendAbort){ try{ _dtrendAbort.abort(); }catch(_){} }
  const ctrl=new AbortController(); _dtrendAbort=ctrl;
  _dtrendBusy(true);
  const empty=document.getElementById('trendEmpty');
  if(empty){ empty.classList.remove('hidden'); empty.textContent='Loading data…'; }

  // Watchdog so the button can never stay stuck if the network stalls.
  const watchdog=setTimeout(()=>{ try{ ctrl.abort(); }catch(_){} }, 120000);

  let resp;
  try{
    resp=await fetch(`/api/device/${_devId}/trend?${params}`,
                     {signal:ctrl.signal, cache:'no-store'}).then(r=>r.json());
  }catch(err){
    if(seq !== _dtrendSeq) return;
    resp={datasets:[],labels:[]};
    if(empty) empty.textContent='Could not load data — try again';
  }finally{
    clearTimeout(watchdog);
    if(seq === _dtrendSeq){ _dtrendAbort=null; _dtrendBusy(false); }
  }
  if(seq !== _dtrendSeq) return;

  _datasets=resp.datasets||[];
  _trendLabels=resp.labels||[];
  if(empty) empty.textContent='No data for selected period';

  // The server already applied the tag filter, so everything it returned is
  // meant to be on the chart. Rebuild from scratch rather than adding to the
  // old set, or tags from a previous, wider selection would linger.
  _visibleTags = new Set(_datasets.map(d=>d.tag));
  _rebuildToggles();
  _updateTagFilterLabel();
  _applyTrendData();
}

function _rebuildToggles(){
  // Pills removed — Chart.js legend handles toggling. Keep all tags visible.
  _datasets.forEach(ds=>_visibleTags.add(ds.tag));
  const box=document.getElementById('tagToggles');
  if(box) box.innerHTML='';
}

function _applyTrendData(){
  const empty=document.getElementById('trendEmpty');
  const visible=_datasets.filter(d=>_visibleTags.has(d.tag));
  if(!visible.length||!_trendLabels.length){
    empty&&empty.classList.remove('hidden');
    _trendChart.data.datasets=[];_trendChart.update();return;
  }
  empty&&empty.classList.add('hidden');
  // Downsample for performance if many points
  const n=_trendLabels.length;
  const step=Math.max(1,Math.floor(n/80));
  const idx=[]; for(let i=0;i<n;i+=step) idx.push(i);
  _trendChart.data.labels=idx.map(i=>_lbl(_trendLabels[i]));
  _trendChart.data.datasets=visible.map((ds)=>{
    const ci=_datasets.indexOf(ds);
    return {
      label:`${ds.tag}${ds.unit?' ('+ds.unit+')':''}`,
      data:idx.map(i2=>ds.data[i2]),
      _unit:ds.unit||'',
      borderColor:COLORS[ci%COLORS.length],
      backgroundColor:'transparent',
      borderWidth:2, pointRadius:0, pointHoverRadius:5, tension:0.3, spanGaps:true,
      yAxisID:_axisFor(ds.tag),
    };
  });
  _trendChart.update();
}

function onKwPeriodChange(){
  const p=document.getElementById('kwPeriod').value;
  document.getElementById('kwMonth').style.display = p==='daily'?'block':'none';
  document.getElementById('kwYear').style.display  = p==='monthly'?'block':'none';
  loadKwh();
}
function _kwhLabels(labels,period){
  if(period==='monthly'){
    const M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    return labels.map(b=>M[parseInt(b)-1]||b);
  }
  return labels;
}
async function loadKwh(){
  const period=document.getElementById('kwPeriod').value;
  const params=new URLSearchParams({period});
  if(period==='daily')   params.set('month',document.getElementById('kwMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwYear').value);
  const resp=await fetch(`/api/device/${_devId}/consumption?${params}`)
              .then(r=>r.json()).catch(()=>({labels:[],values:[]}));
  const empty=document.getElementById('kwhEmpty');
  const hasData=(resp.values||[]).some(v=>v>0);
  if(!resp.labels||!resp.labels.length){empty&&empty.classList.remove('hidden');return;}
  empty&&empty.classList.add('hidden');
  _kwhChart.data.labels=_kwhLabels(resp.labels,period);
  _kwhChart.data.datasets[0].data=resp.values;
  _kwhChart.update();
}

function exportTrend(){
  const s=_dtFull(document.getElementById('trendStart'), false),
        e=_dtFull(document.getElementById('trendEnd'), true);
  const picked=_selectedTagList();
  if(picked===null){ alert('No tags selected — pick at least one from the Tags menu.'); return; }
  // Export exactly what the chart shows: the picked tags, or all when none are
  // picked. Sending no tags lets the server include every tag.
  const tags=picked.map(t=>'tags='+encodeURIComponent(t)).join('&');
  window.location=`/api/device/${_devId}/trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}${tags?'&'+tags:''}&export=xlsx`;
}
function exportKwh(){
  const period=document.getElementById('kwPeriod').value;
  const params=new URLSearchParams({period,export:'xlsx'});
  if(period==='daily')   params.set('month',document.getElementById('kwMonth').value);
  if(period==='monthly') params.set('year',document.getElementById('kwYear').value);
  window.location=`/api/device/${_devId}/consumption?${params}`;
}
