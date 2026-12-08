/* departments.js — department cards with data-link config */
// Department tile accent palette. These are used as TEXT color (the big kW
// number on each tile, .dt-power .v) as well as the top accent hairline, so
// each hue was darkened one step until it cleared 4.5:1 contrast on the new
// white card background (the old 500-weight tones were tuned for dark cards
// and read as low-contrast/washed-out text on white — e.g. cyan-500 was
// only 2.43:1).
const COLORS = ['#b45309','#0e7490','#047857','#6d28d9','#c2410c','#be185d','#4d7c0f','#1d4ed8'];
let _editDeptId = null, _linkDeptId = null, _allDevices = [];

/* ── Department-card theme + ordering (admin) ─────────────────────── */
const _DEPT_THEME_KEYS = ['bg','title','power','desc','label','online','btnBg','btnText','titleSize','valueSize','labelSize','radius'];
// Department tile theme defaults. bg/power are left empty so the CSS
// .dept-tile / --tile-accent light-mode defaults apply; title/desc/label
// are darkened (were white/slate-400, tuned for the old dark tile) so they
// stay >=4.5:1 readable on the light tile background.
let _deptTheme = {
  bg:'', title:'#0f1729', power:'', desc:'#64748b', label:'#64748b',
  online:'#047857', btnBg:'#f8fafc', btnText:'#475569',
  titleSize:'14', valueSize:'30', labelSize:'11', radius:'12'
};
let _deptOrder = [];          // saved department-tile order (ids)
let _deptArrangeMode = false; // admin drag-reorder in progress
let _deptDragEl = null;

async function _loadDeptTheme(){
  try{ const r=await fetch('/api/dept_card_theme').then(r=>r.json()); _deptTheme={..._deptTheme, ...r}; }catch(e){}
}
async function _loadDeptOrder(){
  try{ const r=await fetch('/api/dept_card_order').then(r=>r.json()); _deptOrder=(r.order||[]).map(Number); }catch(e){}
}

/* ── Plant drop-down filter (top of the page) ─────────────────────────
   One access-scoped call (/api/plants/filters) provides the plant list AND
   dept_map — which departments contain which plant's meters. The Plant
   page's "📋 Department" button lands here with ?plant=<id>. */
let _fPlant = '';
let _plantFilters = {plants:[], dept_map:{}, meter_plant:{}};

async function _loadPlantFilterUI(){
  try{ _plantFilters = await fetch('/api/plants/filters').then(r=>r.json()); }catch(e){}
  const wrap = document.getElementById('deptPlantFilter');
  const sel  = document.getElementById('fPlant');
  if (sel) {
    sel.innerHTML = '<option value="">-- All plants --</option>' +
      (_plantFilters.plants||[]).map(p=>`<option value="${p.id}">${p.name}</option>`).join('');
    const q = new URLSearchParams(location.search).get('plant');
    if (q && [...sel.options].some(o=>o.value===q)) { sel.value = q; _fPlant = q; }
  }
  if (wrap) wrap.style.display = (_plantFilters.plants||[]).length ? 'flex' : 'none';
}
function onPlantFilterChange(){
  _fPlant = document.getElementById('fPlant').value;
  loadCards();
}

function initDepartments() {
  _loadPlantFilterUI().finally(() => {
    Promise.all([_loadDeptTheme(), _loadDeptOrder()]).finally(loadCards);
  });
  setInterval(loadCards, 5000);
  // Release this page's watched meters immediately on navigate-away so the
  // next page's meters start polling within a second.
  window.addEventListener('beforeunload', _deptReleaseWatch);
}

let _deptWatchedIds = [];
function _releaseIds(ids){
  if(!ids || !ids.length) return;
  const body=JSON.stringify({ids});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    } else {
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}
function _deptReleaseWatch(){ _releaseIds(_deptWatchedIds); }

async function loadCards() {
  if (_deptArrangeMode) return;   // don't re-render while admin is reordering
  const [live, allDepts] = await Promise.all([
    fetch('/api/departments/live').then(r=>r.json()).catch(()=>[]),
    fetch('/api/departments').then(r=>r.json()).catch(()=>[])
  ]);
  const grid = document.getElementById('deptCards');
  // Plant drop-down: show only the departments holding one of the selected
  // plant's meters (dept_map from /api/plants/filters, access-scoped).
  let depts = allDepts;
  if (_fPlant) {
    const names = new Set(_plantFilters.dept_map[String(_fPlant)] || []);
    depts = allDepts.filter(d=>names.has(String(d.name)));
  }
  const cnt = document.getElementById('fPlantCount');
  if (cnt) cnt.textContent = _fPlant ? depts.length + ' department' + (depts.length===1?'':'s') : '';
  if (!depts.length) {
    _releaseIds(_deptWatchedIds); _deptWatchedIds = [];
    grid.innerHTML = _fPlant
      ? '<p class="text-slate-400 col-span-full text-sm">No departments in this plant yet — link meters to it from the Plant page.</p>'
      : '<p class="text-slate-400 col-span-full text-sm">No departments. Click "+ Add Department" to create one.</p>';
    return;
  }

  const liveMap = {};
  live.forEach(l => liveMap[l.id] = l);
  // Watch only the meters of the departments actually on screen — when the
  // plant filter narrows the list, the meters that dropped out are released
  // so they stop being polled for this page.
  try{
    const visible = new Set(depts.map(d=>parseInt(d.id)));
    const s=new Set();
    live.forEach(l => { if(visible.has(parseInt(l.id))) (l.device_ids||[]).forEach(id => s.add(Number(id))); });
    _releaseIds(_deptWatchedIds.filter(id=>!s.has(id)));
    _deptWatchedIds = [...s];
  }catch(e){}

  // Apply the admin-saved tile order: saved ids first, then any new depts.
  if (_deptOrder.length) {
    const pos = {}; _deptOrder.forEach((id,i)=>pos[id]=i);
    depts.sort((a,b)=>{
      const pa = pos[parseInt(a.id)], pb = pos[parseInt(b.id)];
      if (pa==null && pb==null) return 0;
      if (pa==null) return 1;
      if (pb==null) return -1;
      return pa-pb;
    });
  }

  const T = _deptTheme;
  const html = depts.map((d,i) => {
    const l = liveMap[parseInt(d.id)] || {};
    const clr = COLORS[i%COLORS.length];
    const kw  = l.kW != null ? parseFloat(l.kW).toFixed(2) : '--';
    const cnt = l.device_count != null ? l.device_count : (l.device_ids||[]).length;
    const onl = l.online != null ? l.online : 0;
    const pct = cnt>0 ? Math.round(onl/cnt*100) : 0;
    const alm = l.alarms != null ? l.alarms : 0;   // active alarms in this dept
    const accent = (T.power && T.power!=='') ? T.power : clr;
    const bg  = T.bg ? `background:${T.bg};` : '';
    const rad = (T.radius!=null) ? `border-radius:${T.radius}px;` : '';
    return `
    <div class="dept-tile" data-id="${d.id}"
         style="--tile-accent:${accent};${bg}${rad}min-height:var(--dept-card-minh,168px)">
      <div class="dt-head">
        <div class="pt-icon">🏢</div>
        <div style="min-width:0;flex:1">
          <div class="dt-name" style="color:${T.title||'#0f1729'};font-size:${T.titleSize?T.titleSize+'px':''}">${d.name}</div>
          <div class="dt-desc" style="color:${T.desc||'#64748b'}">${d.description||'—'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex:none">
          ${alm>0 ? `<span class="alm-badge" title="${alm} active alarm${alm===1?'':'s'} — is department ke meters par"><span class="b">🔔</span>${alm}</span>` : ''}
          <span class="dt-led ${onl>0?'on':''}" title="${onl>0?'Online':'Offline'}"></span>
        </div>
      </div>

      <div class="dt-power">
        <div class="v" style="color:${accent};font-size:${T.valueSize?T.valueSize+'px':''}">${kw}</div>
        <div class="u" style="color:${T.label||'#64748b'}">Active Power · kW</div>
      </div>

      <div class="dt-online">
        <div class="row" style="color:${T.label||'#64748b'}">
          <span>Meters online</span><span style="color:${onl>0?accent:'#64748b'}">${onl} / ${cnt}</span>
        </div>
        <div class="track"><div class="fill" style="width:${pct}%;background:${accent}"></div></div>
      </div>

      <div class="dt-actions">
        <a href="/department/${d.id}" class="dt-btn" style="background:${T.btnBg};color:${T.btnText}">📋 Devices</a>
        ${_canEdit ? `
        <button onclick="openLinkModal(${d.id},'${(d.name||'').replace(/'/g,"\\'")}')" class="dt-btn" style="background:${T.btnBg};color:${T.btnText}">🔗 Link</button>
        <button onclick="openEditDept(${d.id})" class="dt-btn icon" style="background:${T.btnBg};color:${T.btnText}" title="Edit">✏</button>
        <button onclick="delDept(${d.id})" class="dt-btn icon" style="background:${T.btnBg};color:${T.btnText}" title="Delete">✕</button>
        ` : ''}
      </div>
    </div>`;
  }).join('');
  grid.innerHTML = html;
}

/* ── Card Theme (admin) ──────────────────────────────────────────── */
function openDeptTheme(){
  _DEPT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('dth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('dth_'+k+'_auto');
      const isAuto = !_deptTheme[k];
      if(auto){ auto.checked=isAuto; el.disabled=isAuto; }
      el.value=_deptTheme[k] || (k==='bg' ? '#ffffff' : '#b45309');
    } else {
      el.value=_deptTheme[k];
    }
  });
  document.getElementById('deptThemeModal').classList.remove('hidden');
}
async function saveDeptTheme(){
  const body={};
  _DEPT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('dth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('dth_'+k+'_auto');
      body[k] = (auto && auto.checked) ? '' : el.value;   // "" = auto/per-dept
    } else {
      body[k]=el.value;
    }
  });
  try{
    await fetch('/api/dept_card_theme',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    _deptTheme={..._deptTheme, ...body};
    document.getElementById('deptThemeModal').classList.add('hidden');
    loadCards();
  }catch(e){ alert('Could not save theme — please retry.'); }
}
async function resetDeptTheme(){
  try{
    const r=await fetch('/api/dept_card_theme/reset',{method:'POST'}).then(r=>r.json());
    if(r.theme){ _deptTheme={..._deptTheme, ...r.theme}; }
    openDeptTheme();
    loadCards();
  }catch(e){}
}

/* ── Arrange / reorder tiles (admin drag-and-drop) ───────────────── */
function toggleDeptArrange(){
  _deptArrangeMode=!_deptArrangeMode;
  const btn=document.getElementById('deptArrangeBtn');
  const grid=document.getElementById('deptCards');
  if(_deptArrangeMode){
    btn.textContent='✓ Save Order'; btn.classList.add('btn-amber');
    grid.classList.add('arranging');
    _applyDeptArrange();
  }else{
    btn.textContent='⇅ Arrange Cards'; btn.classList.remove('btn-amber');
    grid.classList.remove('arranging');
    _saveDeptOrder();
  }
}
function _applyDeptArrange(){
  const grid=document.getElementById('deptCards');
  [...grid.children].forEach(card=>{
    card.setAttribute('draggable','true');
    card.style.cursor='grab';
    card.ondragstart=e=>{ _deptDragEl=card; card.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; };
    card.ondragend=()=>{ card.classList.remove('dragging'); _deptDragEl=null; };
    card.ondragover=e=>{
      e.preventDefault();
      if(!_deptDragEl||_deptDragEl===card) return;
      const r=card.getBoundingClientRect();
      const after=(e.clientX-r.left)>r.width/2;
      grid.insertBefore(_deptDragEl, after?card.nextSibling:card);
    };
  });
}
async function _saveDeptOrder(){
  const grid=document.getElementById('deptCards');
  const order=[...grid.children].map(c=>parseInt(c.getAttribute('data-id'))).filter(x=>!isNaN(x));
  if(!order.length) return;
  _deptOrder=order.slice();
  try{
    await fetch('/api/dept_card_order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({order})});
    typeof toast!=='undefined' && toast('Department order saved','success');
  }catch(e){ alert('Could not save order — please retry.'); }
  loadCards();
}

/* ── Data Link modal ───────────────────────────────────────────────────
   The device list comes from /api/devices, which the server already scopes
   to the meters THIS user may access — the plant / department / search
   drop-downs below only narrow that assigned list further, never widen it. */
let _linkLinked = new Set(), _linkMeterPlant = {};

async function openLinkModal(deptId, deptName) {
  _linkDeptId = deptId;
  document.getElementById('linkDeptName').textContent = deptName;
  const [devs, cfg, filt] = await Promise.all([
    fetch('/api/devices').then(r=>r.json()),
    fetch(`/api/department/${deptId}/devices`).then(r=>r.json()),
    fetch('/api/plants/filters').then(r=>r.json())
      .catch(()=>({plants:[],dept_map:{},meter_plant:{}}))
  ]);
  _allDevices  = devs;
  _linkMeterPlant = filt.meter_plant || {};
  _linkLinked  = new Set((cfg.device_ids||[]).map(String));
  // Plant drop-down — only the plants this user can see.
  const pf = document.getElementById('linkPlantF');
  if (pf) pf.innerHTML = '<option value="">-- All plants --</option>' +
    (filt.plants||[]).map(p=>`<option value="${p.id}">${p.name}</option>`).join('');
  _linkFillDeptOptions();
  _linkRenderList();
  document.getElementById('linkModal').classList.remove('hidden');
}

/* Department options follow the selected plant (a plant's meters only sit in
   a handful of departments); "All plants" offers every assigned department. */
function _linkFillDeptOptions(){
  const df = document.getElementById('linkDeptF'); if(!df) return;
  const pf = document.getElementById('linkPlantF');
  const plantId = pf ? pf.value : '';
  const plantName = plantId ? ((pf.options[pf.selectedIndex]||{}).text||'') : '';
  const prev = df.value;
  const set = new Set();
  _allDevices.forEach(d=>{
    const lbl = _linkMeterPlant[String(d.id)] || '';
    if (plantName && !lbl.split(',').map(s=>s.trim()).includes(plantName)) return;
    String(d.department||'').split(',').forEach(x=>{ if(x.trim()) set.add(x.trim()); });
  });
  const rows=[...set].sort().map(n=>`<option value="${n}">${n}</option>`).join('');
  df.innerHTML='<option value="">-- All departments --</option>'+rows;
  if ([...df.options].some(o=>o.value===prev)) df.value=prev;
}
function onLinkPlantFilter(){ _linkFillDeptOptions(); _linkRenderList(); }

/* Render the meter checklist for the current plant / department / search. */
function _linkRenderList(){
  const list = document.getElementById('linkDeviceList'); if(!list) return;
  // Remember any ticks the user has already made before rebuilding.
  list.querySelectorAll('input[type=checkbox]').forEach(cb=>{
    if(cb.checked) _linkLinked.add(String(cb.value)); else _linkLinked.delete(String(cb.value));
  });
  const pf=document.getElementById('linkPlantF'), df=document.getElementById('linkDeptF'),
        sf=document.getElementById('linkSearchF');
  const plantName = pf && pf.value ? ((pf.options[pf.selectedIndex]||{}).text||'') : '';
  const dept  = df ? df.value : '';
  const q     = sf ? sf.value.trim().toLowerCase() : '';
  const rows = _allDevices.filter(d=>{
    const lbl = _linkMeterPlant[String(d.id)] || '';
    if (plantName && !lbl.split(',').map(s=>s.trim()).includes(plantName)) return false;
    if (dept && !String(d.department||'').split(',').map(s=>s.trim()).includes(dept)) return false;
    if (q && !String(d.name||'').toLowerCase().includes(q)) return false;
    return true;
  });
  if (!_allDevices.length) { list.innerHTML='<p class="text-slate-400 text-sm">No devices configured yet.</p>'; return; }
  if (!rows.length) { list.innerHTML='<p class="text-slate-400 text-sm">No assigned meters match these filters.</p>'; return; }
  const esc2=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  list.innerHTML = rows.map(d=>{
    const plant=_linkMeterPlant[String(d.id)];
    return `
      <label class="flex items-center gap-3 p-2 rounded-lg hover:bg-slate-700/50 cursor-pointer">
        <input type="checkbox" value="${d.id}" ${_linkLinked.has(String(d.id))?'checked':''}
               class="w-4 h-4 accent-amber-500">
        <div>
          <div class="text-white text-sm font-medium">${esc2(d.name)}</div>
          <div class="text-slate-400 text-xs">${plant?esc2(plant)+' · ':''}${esc2(d.department||'—')} / ${esc2(d.location||'—')} — ${esc2(d.conn_type||'')} ${esc2(d.host||'')}</div>
        </div>
      </label>`;}).join('');
}
function closeLinkModal() { document.getElementById('linkModal').classList.add('hidden'); }
async function saveLinkModal() {
  const checked = [...document.querySelectorAll('#linkDeviceList input[type=checkbox]:checked')].map(cb=>parseInt(cb.value));
  await fetch(`/api/department/${_linkDeptId}/devices`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({device_ids: checked})
  });
  closeLinkModal(); loadCards();
  typeof toast!=='undefined' && toast('Data link saved', 'success');
}


/* ── Show department devices ─────────────────────────────────────── */
async function openDeptDevices(deptId, deptName) {
  document.getElementById('deptDevTitle').textContent = deptName + ' — Devices';
  document.getElementById('deptDevSub').textContent   = 'Live data for devices linked to this department';
  document.getElementById('deptDevModal').classList.remove('hidden');
  const grid = document.getElementById('deptDevCards');
  grid.innerHTML = '<div class="text-slate-400 text-sm col-span-full text-center py-8">Loading…</div>';

  // Get linked device IDs
  const cfg  = await fetch('/api/department/'+deptId+'/devices').then(r=>r.json()).catch(()=>({device_ids:[]}));
  const ids  = cfg.device_ids||[];
  if(!ids.length){
    grid.innerHTML='<p class="text-slate-400 text-sm col-span-full text-center py-8">No devices linked. Use "🔗 Link" to add meters.</p>';
    return;
  }
  // Get live cards
  const cards = await fetch('/api/devices/cards').then(r=>r.json()).catch(()=>[]);
  const devCards = cards.filter(c=>ids.includes(c.id)||ids.includes(String(c.id)));
  if(!devCards.length){
    grid.innerHTML='<p class="text-slate-400 text-sm col-span-full text-center py-8">No live data yet for linked devices.</p>';
    return;
  }
  const fmt=v=>(v==null||isNaN(v))?'--':parseFloat(v).toFixed(1);
  const fmtS=(v,d=1)=>{if(v==null||isNaN(v))return '--';const n=parseFloat(v);if(Math.abs(n)>=1e6)return (n/1e6).toFixed(d)+'M';if(Math.abs(n)>=1e4)return (n/1e3).toFixed(d)+'K';if(Math.abs(n)>=1000)return n.toFixed(0);return n.toFixed(d);};
  grid.innerHTML = devCards.map(d=>`
    <div class="panel rounded-lg p-3 cursor-pointer hover:border-amber-500/30 border border-transparent transition-all"
         onclick="location.href='/device/${d.id}?from=${deptId}'">
      <div class="flex items-center justify-between mb-1">
        <span class="text-white font-semibold text-xs truncate flex-1">${d.name}</span>
        <span class="text-xs px-1.5 py-0.5 rounded font-bold ${d.online?'bg-emerald-900 text-emerald-300':'badge-neutral'}">${d.online?'Live':'Off'}</span>
      </div>
      <div class="grid grid-cols-3 gap-1 my-2">
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-amber-400" style="font-size:13px">${fmtS(d.kW)}</div><div class="text-slate-500 text-xs">kW</div></div>
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-emerald-400" style="font-size:13px">${fmtS(d.kWh)}</div><div class="text-slate-500 text-xs">kWh</div></div>
        <div class="bg-slate-800/60 rounded p-1.5 text-center"><div class="font-mono font-bold text-violet-400" style="font-size:13px">${fmt(d.PF)}</div><div class="text-slate-500 text-xs">PF</div></div>
      </div>
      <div class="flex justify-between" style="font-size:10px">
        <span class="text-cyan-400 font-mono">${isNaN(d.L1V)?'--':Math.round(d.L1V)} / ${isNaN(d.L2V)?'--':Math.round(d.L2V)} / ${isNaN(d.L3V)?'--':Math.round(d.L3V)} V</span>
      </div>
    </div>`).join('');
}

/* ── Add / Edit dept modal ───────────────────────────────────────────── */
function openAddDept() {
  _editDeptId = null;
  document.getElementById('deptModalTitle').textContent = 'Add Department';
  document.getElementById('deptName').value = '';
  document.getElementById('deptDesc').value = '';
  document.getElementById('deptModal').classList.remove('hidden');
}
async function openEditDept(id) {
  _editDeptId = id;
  const rows = await fetch('/api/departments').then(r=>r.json());
  const d    = rows.find(x=>parseInt(x.id)===id); if(!d) return;
  document.getElementById('deptModalTitle').textContent = 'Edit Department';
  document.getElementById('deptName').value = d.name||'';
  document.getElementById('deptDesc').value = d.description||'';
  document.getElementById('deptModal').classList.remove('hidden');
}
function closeDeptModal() { document.getElementById('deptModal').classList.add('hidden'); }
async function saveDept() {
  const payload = { name: document.getElementById('deptName').value,
                    description: document.getElementById('deptDesc').value };
  const url    = _editDeptId ? `/api/departments/${_editDeptId}` : '/api/departments';
  const method = _editDeptId ? 'PUT' : 'POST';
  await fetch(url, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  closeDeptModal(); loadCards();
  typeof toast!=='undefined' && toast(_editDeptId?'Department updated':'Department added','success');
}
async function delDept(id) {
  if (!confirm('Delete this department?')) return;
  await fetch(`/api/departments/${id}`, {method:'DELETE'});
  loadCards();
  typeof toast!=='undefined' && toast('Department deleted','info');
}
