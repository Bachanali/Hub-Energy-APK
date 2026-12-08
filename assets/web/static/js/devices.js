/* devices.js — compact device cards + trend + kWh bar */
// Chart line/bar colors, darkened one step from the original 500-weight
// tones (tuned for a black canvas) so they stay clearly visible against
// the new white chart canvas.
const COLORS=['#b45309','#0e7490','#047857','#6d28d9','#c2410c','#be185d','#4d7c0f','#1d4ed8'];
let _trendChart,_kwhChart,_editId=null;

function _localDate(d){const z=n=>String(n).padStart(2,'0');return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;}
function _localDT(d){const z=n=>String(n).padStart(2,'0');return `${_localDate(d)}T${z(d.getHours())}:${z(d.getMinutes())}`;}
function _fmtLbl(s){if(!s)return '';const p=s.split('T');return (p[0]||'').slice(5).replace('-','/')+' '+(p[1]||'').slice(0,5);}
function fmt(v,d=2){return (v==null||v===''||isNaN(v))?'--':parseFloat(v).toFixed(d);}
/* Smart formatter: adds K/M suffix for large numbers */
function fmtS(v,d=1){
  if(v==null||v===''||isNaN(v))return '--';
  const n=parseFloat(v);
  if(Math.abs(n)>=1e6) return (n/1e6).toFixed(d)+'M';
  if(Math.abs(n)>=1e4) return (n/1e3).toFixed(d)+'K';
  if(Math.abs(n)>=1000) return n.toFixed(0);
  return n.toFixed(d);
}
function fmtV(v){  /* voltage: integer */
  if(v==null||isNaN(v))return '--'; return Math.round(parseFloat(v));
}
function fmtA(v){  /* current: 1dp, auto K for >= 1000A */
  if(v==null||isNaN(v))return '--';
  const n=parseFloat(v);
  if(n>=1000) return (n/1000).toFixed(1)+'K';
  if(n>=100)  return n.toFixed(0);
  return n.toFixed(1);
}

function initDevices(){
  const now=new Date();
  document.getElementById('trendStart').value=_localDate(now)+'T00:00';
  document.getElementById('trendEnd').value=_localDT(now);
  _buildCharts();
  pollCards();
  loadTrend();
  loadKwh();
  setInterval(pollCards,3000);
}

/* ── Compact Device Cards with Edit/Delete ───────────────────────── */
async function pollCards(){
  const [devs, todayKwh]=await Promise.all([
    fetch('/api/devices/cards').then(r=>r.json()).catch(()=>[]),
    fetch('/api/devices/today_kwh').then(r=>r.json()).catch(()=>({}))
  ]);
  const grid=document.getElementById('deviceCards');

  if(!devs.length){
    grid.innerHTML=`
      <div class="col-span-full flex flex-col items-center justify-center py-10 text-center">
        <div class="text-4xl mb-3">🔌</div>
        <div class="font-bold mb-1" style="color:var(--txt)">No meters added yet</div>
        <div class="text-sm mb-4" style="color:var(--txt-muted)">Add locations and departments first, then add your meters here.</div>
        ${_canEdit?'<button onclick="openAddDevice()" class="btn btn-amber px-5 py-2 text-sm">+ Add First Meter</button>':''}
      </div>`;
    return;
  }

  grid.innerHTML=devs.map(d=>{
    const offline=!d.online;
    const alm=d.alarms!=null?d.alarms:0;   // active alarms on this meter
    return `
    <div class="dev-card ${offline?'dev-off':'dev-on'}" data-id="${d.id}">
      <div class="dv-head">
        <div class="dv-icon">⚡</div>
        <div style="min-width:0;flex:1">
          <div class="dv-name">${d.name}</div>
          <div class="dv-sub">${d.dept||'—'} / ${d.location||'—'}</div>
        </div>
        <div class="dv-head-right">
          ${alm>0?`<span class="alm-badge" title="${alm} active alarm${alm===1?'':'s'} — is meter par"><span class="b">🔔</span>${alm}</span>`:''}
          <span class="dv-status ${offline?'off':'on'}">${offline?'OFF':'LIVE'}</span>
        </div>
      </div>

      <div class="dv-power">
        <div class="dv-power-v">${fmtS(d.kW,1)}</div>
        <div class="dv-power-u">Active Power · kW</div>
      </div>

      <div class="dv-mini">
        <div class="dv-mini-cell">
          <div class="v">${fmtS(d.kWh,2)}</div><div class="l">kWh today</div>
        </div>
        <div class="dv-mini-cell">
          <div class="v">${fmt(d.PF,3)}</div><div class="l">Power Factor</div>
        </div>
      </div>

      <div class="dv-phase">
        <div class="dv-phase-row"><span>Phase Voltage</span>
          <b>${fmt(d.L1V,0)} / ${fmt(d.L2V,0)} / ${fmt(d.L3V,0)} V</b></div>
        <div class="dv-phase-row"><span>Phase Current</span>
          <b>${fmtA(d.L1A)} / ${fmtA(d.L2A)} / ${fmtA(d.L3A)} A</b></div>
        <div class="dv-phase-row"><span>Line Voltage</span>
          <b>${fmt(d.L12V,0)} / ${fmt(d.L23V,0)} / ${fmt(d.L31V,0)} V</b></div>
      </div>

      <div class="dv-actions">
        <a href="/device/${d.id}" class="dv-btn">📊 Detail</a>
        ${_canEdit?`
        <button onclick="openEditDevice(${d.id})" class="dv-btn icon" title="Edit">✏</button>
        <button onclick="delDevice(${d.id},'${(d.name||'').replace(/'/g,"\\'")}')" class="dv-btn icon danger" title="Delete">🗑</button>
        `:''}
      </div>
      <div class="dv-foot">⏱ ${d.ts||'--'}</div>
    </div>`;
  }).join('');

}

/* ── Charts ─────────────────────────────────────────────────────── */
function _buildCharts(){
  // Light-mode chart theme: light grid lines + dark axis text on the new
  // white chart canvas (this file didn't have the isLight branch the other
  // two chart-building functions had — these were still the old hardcoded
  // dark-canvas values).
  const gc='#e2e8f0',tc='#475569';
  const baseOpts=(yTitle)=>({
    responsive:true,maintainAspectRatio:false,animation:{duration:200},
    spanGaps:true,interaction:{mode:'index',intersect:false},
    plugins:{
      legend:{labels:{color:tc,boxWidth:10,font:{size:10}}},
      tooltip:{mode:'index',intersect:false,
        backgroundColor:'rgba(255,255,255,0.97)',titleColor:'#0f1729',bodyColor:'#334155',
        borderColor:'#cbd5e1',borderWidth:1,padding:8}
    },
    scales:{
      x:{ticks:{color:tc,maxTicksLimit:8,maxRotation:0,font:{size:9}},grid:{color:gc}},
      y:{ticks:{color:tc,font:{size:9}},grid:{color:gc},
         title:{display:true,text:yTitle,color:tc,font:{size:9}}}
    }
  });
  _trendChart=new Chart(document.getElementById('trendChart').getContext('2d'),
    {type:'line',data:{labels:[],datasets:[]},options:baseOpts('kW')});
  _kwhChart=new Chart(document.getElementById('kwhChart').getContext('2d'),
    {type:'bar',data:{labels:[],datasets:[]},options:baseOpts('kWh')});
}

async function loadTrend(){
  const s=document.getElementById('trendStart').value;
  const e=document.getElementById('trendEnd').value;
  const resp=await fetch(`/api/devices/trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}`).then(r=>r.json()).catch(()=>({datasets:[]}));
  const datasets=resp.datasets||[];
  const empty=document.getElementById('trendEmpty');
  if(!datasets.length||!datasets.some(d=>d.data&&d.data.length)){empty.classList.remove('hidden');return;}
  empty.classList.add('hidden');
  const allX=[...new Set(datasets.flatMap(d=>d.data.map(p=>p.x)))].sort();
  const step=Math.max(1,Math.floor(allX.length/60));
  const lm={};allX.forEach((x,i)=>lm[x]=i);
  _trendChart.data.labels=allX.filter((_,i)=>i%step===0).map(x=>_fmtLbl(x));
  _trendChart.data.datasets=datasets.map((ds,i)=>{
    const vals=Array(allX.length).fill(null);
    ds.data.forEach(p=>{if(lm[p.x]!==undefined)vals[lm[p.x]]=p.y;});
    return{label:ds.device,data:vals.filter((_,idx)=>idx%step===0),
           borderColor:COLORS[i%COLORS.length],backgroundColor:'transparent',
           borderWidth:2,pointRadius:0,pointHoverRadius:4,tension:0.3};
  });
  _trendChart.update();
}

async function loadKwh(){
  const period=document.getElementById('kwPeriod').value;
  const resp=await fetch(`/api/devices/consumption?period=${period}`).then(r=>r.json()).catch(()=>({labels:[],datasets:[]}));
  const empty=document.getElementById('kwhEmpty');
  if(!resp.labels||!resp.labels.length){empty.classList.remove('hidden');return;}
  empty.classList.add('hidden');
  _kwhChart.data.labels=resp.labels;
  _kwhChart.data.datasets=(resp.datasets||[]).map((ds,i)=>({
    label:ds.device,data:ds.data,
    backgroundColor:COLORS[i%COLORS.length]+'99',
    borderColor:COLORS[i%COLORS.length],borderWidth:1,borderRadius:2
  }));
  _kwhChart.update();
}

function exportTrend(){const s=document.getElementById('trendStart').value,e=document.getElementById('trendEnd').value;window.location=`/api/devices/trend?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}&export=xlsx`;}
function exportKwh(){window.location=`/api/devices/consumption?period=${document.getElementById('kwPeriod').value}&export=xlsx`;}

/* ── Config Table ────────────────────────────────────────────────── */
function toggleTable(){
  _tableVisible=!_tableVisible;
  document.getElementById('deviceTable').classList.toggle('hidden',!_tableVisible);
  document.getElementById('tableToggleIcon').textContent=_tableVisible?'▼':'▶';
  if(_tableVisible)loadTable();
}
async function loadTable(){
  const devs=await fetch('/api/devices').then(r=>r.json()).catch(()=>[]);
  document.getElementById('deviceTbody').innerHTML=devs.map(d=>`
    <tr class="border-b border-slate-800">
      <td class="py-1.5 text-white text-xs">${d.name||''}</td>
      <td class="py-1.5 text-slate-300 text-xs">${d.department||''}</td>
      <td class="py-1.5 text-slate-300 text-xs">${d.location||''}</td>
      <td class="py-1.5 text-slate-300 text-xs">${d.conn_type||''}</td>
      <td class="py-1.5 text-slate-300 text-xs font-mono">${d.host||''}</td>
      <td class="py-1.5 text-xs">${d.slave_id||1}</td>
      <td class="py-1.5 text-xs">${d.enabled=='0'?'<span class="text-red-400">No</span>':'<span class="text-emerald-400">Yes</span>'}</td>
      ${_canEdit?`<td class="py-1.5">
        <button class="text-amber-400 text-xs mr-2 hover:underline" onclick="openEditDevice(${d.id})">Edit</button>
        <button class="text-red-400 text-xs hover:underline" onclick="delDevice(${d.id},'${(d.name||'').replace(/'/g,"\\'")}')">Delete</button>
      </td>`:''}
    </tr>`).join('');
}

/* ── Device CRUD Modal ───────────────────────────────────────────── */
async function openAddDevice(){
  _editId=null;
  document.getElementById('devModalTitle').textContent='Add Device';
  ['dName','dHost','dBaud','dSlave'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('dEnabled').value='1';
  document.getElementById('dTemplate').value='';
  await _loadDeptLoc();
  document.getElementById('devModal').classList.remove('hidden');
}

async function openEditDevice(id){
  _editId=id;
  const devs=await fetch('/api/devices').then(r=>r.json()).catch(()=>[]);
  const d=devs.find(x=>parseInt(x.id)===id);
  if(!d)return;
  document.getElementById('devModalTitle').textContent='Edit — '+d.name;
  document.getElementById('dName').value=d.name||'';
  document.getElementById('dHost').value=d.host||'';
  document.getElementById('dBaud').value=d.baud_rate||'';
  document.getElementById('dSlave').value=d.slave_id||'1';
  document.getElementById('dEnabled').value=String(d.enabled||'1');
  await _loadDeptLoc(d.department,d.location);
  document.getElementById('dConn').value=d.conn_type||'Modbus TCP';
  document.getElementById('devModal').classList.remove('hidden');
}

async function _loadDeptLoc(selDept='',selLoc=''){
  const[depts,tmpls]=await Promise.all([
    fetch('/api/departments').then(r=>r.json()).catch(()=>[]),
    fetch('/api/templates').then(r=>r.json()).catch(()=>[]),
  ]);
  const dSel=document.getElementById('dDept');
  dSel.innerHTML=depts.length
    ?depts.map(d=>`<option ${d.name===selDept?'selected':''}>${d.name}</option>`).join('')
    :'<option value="">— Add a department first —</option>';
  const tSel=document.getElementById('dTemplate');
  tSel.innerHTML='<option value="">No template</option>'
    +tmpls.map(t=>`<option value="${t.id}">${t.name} (${t.make||''} ${t.model||''})</option>`).join('');
}

function closeDevModal(){document.getElementById('devModal').classList.add('hidden');}

async function saveDevice(){
  const payload={
    name:       document.getElementById('dName').value.trim(),
    department: document.getElementById('dDept').value,

    conn_type:  document.getElementById('dConn').value,
    host:       document.getElementById('dHost').value.trim(),
    baud_rate:  document.getElementById('dBaud').value||9600,
    slave_id:   document.getElementById('dSlave').value||1,
    enabled:    document.getElementById('dEnabled').value,
  };
  if(!payload.name){alert('Device name is required.');return;}
  const tid=document.getElementById('dTemplate').value;
  const url=_editId?`/api/devices/${_editId}`:'/api/devices';
  const method=_editId?'PUT':'POST';
  const resp=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  const saved=await resp.json();
  // Apply template on new device
  if(!_editId&&tid&&saved.id){
    await fetch(`/api/device/${saved.id}/apply-template/${tid}`,{method:'POST'});
  }
  closeDevModal();
  pollCards();
  if(_tableVisible)loadTable();
  const msg=_editId?'Device updated':(tid?'Device added + tags auto-mapped!':'Device added');
  typeof toast!=='undefined'&&toast(msg,'success');
}

async function delDevice(id,name){
  if(!confirm(`Delete "${name||id}"? This cannot be undone.`))return;
  await fetch(`/api/devices/${id}`,{method:'DELETE'});
  pollCards();
  if(_tableVisible)loadTable();
  typeof toast!=='undefined'&&toast(`"${name||id}" deleted`,'info');
}
