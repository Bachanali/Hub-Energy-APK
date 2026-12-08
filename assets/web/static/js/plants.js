/* plants.js — plant cards with data-link config (clone of departments.js)
   Difference: the card's "📋 Department" button opens the DEPARTMENTS page
   pre-filtered to this plant (?plant=<id>) instead of a detail page. */
const COLORS = ['#b45309','#0e7490','#047857','#6d28d9','#c2410c','#be185d','#4d7c0f','#1d4ed8'];
let _editPlantId = null, _linkPlantId = null, _allDevices = [];

/* ── Plant-card theme + ordering (admin) ──────────────────────────── */
const _PLANT_THEME_KEYS = ['bg','title','power','desc','label','online','btnBg','btnText','titleSize','valueSize','labelSize','radius'];
// Same defaults as the department tiles so both pages look identical.
let _plantTheme = {
  bg:'', title:'#0f1729', power:'', desc:'#64748b', label:'#64748b',
  online:'#047857', btnBg:'#f8fafc', btnText:'#475569',
  titleSize:'14', valueSize:'30', labelSize:'11', radius:'12'
};
let _plantOrder = [];          // saved plant-tile order (ids)
let _plantArrangeMode = false; // admin drag-reorder in progress
let _plantDragEl = null;

async function _loadPlantTheme(){
  try{ const r=await fetch('/api/plant_card_theme').then(r=>r.json()); _plantTheme={..._plantTheme, ...r}; }catch(e){}
}
async function _loadPlantOrder(){
  try{ const r=await fetch('/api/plant_card_order').then(r=>r.json()); _plantOrder=(r.order||[]).map(Number); }catch(e){}
}

function initPlants() {
  Promise.all([_loadPlantTheme(), _loadPlantOrder()]).finally(loadCards);
  setInterval(loadCards, 5000);
  // Release this page's watched meters immediately on navigate-away so the
  // next page's meters start polling within a second.
  window.addEventListener('beforeunload', _plantReleaseWatch);
}

let _plantWatchedIds = [];
function _plantReleaseWatch(){
  if(!_plantWatchedIds.length) return;
  const body=JSON.stringify({ids:_plantWatchedIds});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    } else {
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}

async function loadCards() {
  if (_plantArrangeMode) return;   // don't re-render while admin is reordering
  const [live, plants] = await Promise.all([
    fetch('/api/plants/live').then(r=>r.json()).catch(()=>[]),
    fetch('/api/plants').then(r=>r.json()).catch(()=>[])
  ]);
  const grid = document.getElementById('plantCards');
  if (!grid) return;
  if (!plants.length) { grid.innerHTML='<p class="text-slate-400 col-span-full text-sm">No plants. Click "+ Add Plant" to create one.</p>'; return; }

  const liveMap = {};
  live.forEach(l => liveMap[l.id] = l);
  // Remember which meters this page is watching (for release on navigate-away)
  try{
    const s=new Set();
    live.forEach(l => (l.device_ids||[]).forEach(id => s.add(Number(id))));
    _plantWatchedIds = [...s];
  }catch(e){}

  // Apply the admin-saved tile order: saved ids first, then any new plants.
  if (_plantOrder.length) {
    const pos = {}; _plantOrder.forEach((id,i)=>pos[id]=i);
    plants.sort((a,b)=>{
      const pa = pos[parseInt(a.id)], pb = pos[parseInt(b.id)];
      if (pa==null && pb==null) return 0;
      if (pa==null) return 1;
      if (pb==null) return -1;
      return pa-pb;
    });
  }

  const T = _plantTheme;
  const html = plants.map((d,i) => {
    const l = liveMap[parseInt(d.id)] || {};
    const clr = COLORS[i%COLORS.length];
    const kw  = l.kW != null ? parseFloat(l.kW).toFixed(2) : '--';
    const cnt = l.device_count != null ? l.device_count : (l.device_ids||[]).length;
    const onl = l.online != null ? l.online : 0;
    const pct = cnt>0 ? Math.round(onl/cnt*100) : 0;
    const alm = l.alarms != null ? l.alarms : 0;   // active alarms in this plant
    const accent = (T.power && T.power!=='') ? T.power : clr;
    const bg  = T.bg ? `background:${T.bg};` : '';
    const rad = (T.radius!=null) ? `border-radius:${T.radius}px;` : '';
    const nm  = (d.name||'').replace(/'/g,"\\'");
    return `
    <div class="dept-tile plant-tile" data-id="${d.id}"
         style="--tile-accent:${accent};${bg}${rad}min-height:var(--plant-card-minh,168px)">
      <div class="dt-head">
        <div class="pt-icon">🏭</div>
        <div style="min-width:0;flex:1">
          <div class="dt-name" style="color:${T.title||'#0f1729'};font-size:${T.titleSize?T.titleSize+'px':''}">${d.name}</div>
          <div class="dt-desc" style="color:${T.desc||'#64748b'}">${d.description||'—'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex:none">
          ${alm>0 ? `<span class="alm-badge" title="${alm} active alarm${alm===1?'':'s'} — is plant ke meters par"><span class="b">🔔</span>${alm}</span>` : ''}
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
        <a href="/departments?plant=${d.id}" class="dt-btn" style="background:${T.btnBg};color:${T.btnText};text-decoration:none">📋 Department</a>
        ${_canEdit ? `
        <button onclick="openLinkModal(${d.id},'${nm}')" class="dt-btn" style="background:${T.btnBg};color:${T.btnText}">🔗 Link</button>
        <button onclick="openEditPlant(${d.id})" class="dt-btn icon" style="background:${T.btnBg};color:${T.btnText}" title="Edit">✏</button>
        <button onclick="delPlant(${d.id})" class="dt-btn icon" style="background:${T.btnBg};color:${T.btnText}" title="Delete">✕</button>
        ` : ''}
      </div>
    </div>`;
  }).join('');
  grid.innerHTML = html;
}

/* ── Card Theme (admin) ──────────────────────────────────────────── */
function openPlantTheme(){
  _PLANT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('pth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('pth_'+k+'_auto');
      const isAuto = !_plantTheme[k];
      if(auto){ auto.checked=isAuto; el.disabled=isAuto; }
      el.value=_plantTheme[k] || (k==='bg' ? '#ffffff' : '#b45309');
    } else {
      el.value=_plantTheme[k];
    }
  });
  document.getElementById('plantThemeModal').classList.remove('hidden');
}
async function savePlantTheme(){
  const body={};
  _PLANT_THEME_KEYS.forEach(k=>{
    const el=document.getElementById('pth_'+k);
    if(!el) return;
    if(k==='bg' || k==='power'){
      const auto=document.getElementById('pth_'+k+'_auto');
      body[k] = (auto && auto.checked) ? '' : el.value;   // "" = auto/per-plant
    } else {
      body[k]=el.value;
    }
  });
  try{
    await fetch('/api/plant_card_theme',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    _plantTheme={..._plantTheme, ...body};
    document.getElementById('plantThemeModal').classList.add('hidden');
    loadCards();
  }catch(e){ alert('Could not save theme — please retry.'); }
}
async function resetPlantTheme(){
  try{
    const r=await fetch('/api/plant_card_theme/reset',{method:'POST'}).then(r=>r.json());
    if(r.theme){ _plantTheme={..._plantTheme, ...r.theme}; }
    openPlantTheme();
    loadCards();
  }catch(e){}
}

/* ── Arrange / reorder tiles (admin drag-and-drop) ───────────────── */
function togglePlantArrange(){
  _plantArrangeMode=!_plantArrangeMode;
  const btn=document.getElementById('plantArrangeBtn');
  const grid=document.getElementById('plantCards');
  if(_plantArrangeMode){
    btn.textContent='✓ Save Order'; btn.classList.add('btn-amber');
    grid.classList.add('arranging');
    _applyPlantArrange();
  }else{
    btn.textContent='⇅ Arrange Cards'; btn.classList.remove('btn-amber');
    grid.classList.remove('arranging');
    _savePlantOrder();
  }
}
function _applyPlantArrange(){
  const grid=document.getElementById('plantCards');
  [...grid.children].forEach(card=>{
    card.setAttribute('draggable','true');
    card.style.cursor='grab';
    card.ondragstart=e=>{ _plantDragEl=card; card.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; };
    card.ondragend=()=>{ card.classList.remove('dragging'); _plantDragEl=null; };
    card.ondragover=e=>{
      e.preventDefault();
      if(!_plantDragEl||_plantDragEl===card) return;
      const r=card.getBoundingClientRect();
      const after=(e.clientX-r.left)>r.width/2;
      grid.insertBefore(_plantDragEl, after?card.nextSibling:card);
    };
  });
}
async function _savePlantOrder(){
  const grid=document.getElementById('plantCards');
  const order=[...grid.children].map(c=>parseInt(c.getAttribute('data-id'))).filter(x=>!isNaN(x));
  if(!order.length) return;
  _plantOrder=order.slice();
  try{
    await fetch('/api/plant_card_order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({order})});
    typeof toast!=='undefined' && toast('Plant order saved','success');
  }catch(e){ alert('Could not save order — please retry.'); }
  loadCards();
}

/* ── Data Link modal ───────────────────────────────────────────────────
   The device list comes from /api/devices, which the server already scopes
   to the meters THIS user may access — the plant / department / search
   drop-downs below only narrow that assigned list further, never widen it. */
let _linkLinked = new Set(), _linkMeterPlant = {};

async function openLinkModal(plantId, plantName) {
  _linkPlantId = plantId;
  document.getElementById('linkPlantName').textContent = plantName;
  const [devs, cfg, filt] = await Promise.all([
    fetch('/api/devices').then(r=>r.json()),
    fetch(`/api/plant/${plantId}/devices`).then(r=>r.json()),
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
  await fetch(`/api/plant/${_linkPlantId}/devices`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({device_ids: checked})
  });
  closeLinkModal(); loadCards();
  typeof toast!=='undefined' && toast('Data link saved', 'success');
}


/* ── Add / Edit plant modal ───────────────────────────────────────────── */
function openAddPlant() {
  _editPlantId = null;
  document.getElementById('plantModalTitle').textContent = 'Add Plant';
  document.getElementById('plantName').value = '';
  document.getElementById('plantDesc').value = '';
  document.getElementById('plantModal').classList.remove('hidden');
}
async function openEditPlant(id) {
  _editPlantId = id;
  const rows = await fetch('/api/plants').then(r=>r.json());
  const d    = rows.find(x=>parseInt(x.id)===id); if(!d) return;
  document.getElementById('plantModalTitle').textContent = 'Edit Plant';
  document.getElementById('plantName').value = d.name||'';
  document.getElementById('plantDesc').value = d.description||'';
  document.getElementById('plantModal').classList.remove('hidden');
}
function closePlantModal() { document.getElementById('plantModal').classList.add('hidden'); }
async function savePlant() {
  const payload = { name: document.getElementById('plantName').value,
                    description: document.getElementById('plantDesc').value };
  const url    = _editPlantId ? `/api/plants/${_editPlantId}` : '/api/plants';
  const method = _editPlantId ? 'PUT' : 'POST';
  await fetch(url, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)});
  closePlantModal(); loadCards();
  typeof toast!=='undefined' && toast(_editPlantId?'Plant updated':'Plant added','success');
}
async function delPlant(id) {
  if (!confirm('Delete this plant? Meters stay configured — only the grouping is removed.')) return;
  await fetch(`/api/plants/${id}`, {method:'DELETE'});
  loadCards();
  typeof toast!=='undefined' && toast('Plant deleted','info');
}
