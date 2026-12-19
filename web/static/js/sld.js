/* sld.js — Single-Line Diagram builder + live viewer */
/* Inject the wire-flow keyframes from JS itself, so the current-flow animation
   always works even if the browser has a stale/cached stylesheet without them. */
(function(){
  try{
    if(!document.getElementById('sldFlowKf')){
      var st=document.createElement('style');
      st.id='sldFlowKf';
      st.textContent='@keyframes sldFlowX{from{transform:translateX(0)}to{transform:translateX(24px)}}'
                    +'@keyframes sldFlowY{from{transform:translateY(0)}to{transform:translateY(24px)}}';
      (document.head||document.documentElement).appendChild(st);
    }
  }catch(e){}
})();

let SLD = { title:'Online Load Monitoring', nodes:[] };
var _selIds = new Set();
let _sldUndo=[], _sldRedo=[];
function sldSnapshot(){
  return JSON.stringify({nodes:SLD.nodes||[], title:SLD.title||'', bg:SLD.bg||'', pageW:SLD.pageW||0, pageH:SLD.pageH||0});
}
function sldPushUndo(){
  try{
    const snap=sldSnapshot();
    if(_sldUndo.length && _sldUndo[_sldUndo.length-1]===snap) return;
    _sldUndo.push(snap);
    if(_sldUndo.length>80) _sldUndo.shift();
    _sldRedo=[];
  }catch(e){}
}
function sldRestoreSnapshot(snap){
  try{
    const d=JSON.parse(snap);
    SLD.nodes = d.nodes || [];
    if(d.title!=null) SLD.title = d.title;
    if(d.bg!=null) SLD.bg = d.bg;
    SLD.pageW = d.pageW || 0;
    SLD.pageH = d.pageH || 0;
    _selIds = new Set();
    _selNode = null;
    renderAll(); pollLive();
  }catch(e){ console.error('undo restore failed', e); }
}
function sldUndo(){
  if(!_sldUndo.length){ return; }
  try{
    _sldRedo.push(sldSnapshot());
    const snap=_sldUndo.pop();
    sldRestoreSnapshot(snap);
  }catch(e){}
}
function sldRedo(){
  if(!_sldRedo.length){ return; }
  try{
    _sldUndo.push(sldSnapshot());
    const snap=_sldRedo.pop();
    sldRestoreSnapshot(snap);
  }catch(e){}
}
let _editMode=false, _selNode=null, _devices=[], _dragNode=null, _dragOff={x:0,y:0}, _sldZoom=1;

/* ── Electrical symbol library (SVG) ─────────────────────────────── */
const SLD_SYMBOLS = {
  // Transformers
  transformer:   {name:'Transformer (2-winding)', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><circle cx="22" cy="16" r="13" fill="none" stroke="${c}" stroke-width="2"/><circle cx="22" cy="32" r="13" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  transformer3ph:{name:'3-Phase Transformer', svg:c=>`<svg width="56" height="48" viewBox="0 0 56 48"><circle cx="16" cy="16" r="11" fill="none" stroke="${c}" stroke-width="2"/><circle cx="28" cy="16" r="11" fill="none" stroke="${c}" stroke-width="2"/><circle cx="40" cy="16" r="11" fill="none" stroke="${c}" stroke-width="2"/><circle cx="22" cy="32" r="11" fill="none" stroke="${c}" stroke-width="2"/><circle cx="34" cy="32" r="11" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  // Sources / generation
  solar:       {name:'Solar Panel', svg:c=>`<svg width="46" height="40" viewBox="0 0 46 40"><rect x="3" y="3" width="40" height="28" fill="none" stroke="${c}" stroke-width="2"/><line x1="16" y1="3" x2="16" y2="31" stroke="${c}" stroke-width="1.5"/><line x1="30" y1="3" x2="30" y2="31" stroke="${c}" stroke-width="1.5"/><line x1="3" y1="12" x2="43" y2="12" stroke="${c}" stroke-width="1.5"/><line x1="3" y1="22" x2="43" y2="22" stroke="${c}" stroke-width="1.5"/><line x1="23" y1="31" x2="23" y2="38" stroke="${c}" stroke-width="2"/></svg>`},
  battery:     {name:'Battery', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><line x1="8" y1="14" x2="32" y2="14" stroke="${c}" stroke-width="3"/><line x1="14" y1="22" x2="26" y2="22" stroke="${c}" stroke-width="3"/><line x1="8" y1="30" x2="32" y2="30" stroke="${c}" stroke-width="3"/><line x1="20" y1="2" x2="20" y2="14" stroke="${c}" stroke-width="2"/><line x1="20" y1="30" x2="20" y2="42" stroke="${c}" stroke-width="2"/></svg>`},
  grid:        {name:'Grid / Utility', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><path d="M22 4 L8 16 L8 40 L36 40 L36 16 Z" fill="none" stroke="${c}" stroke-width="2"/><path d="M14 40 L14 24 L30 24 L30 40" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`},
  generator:   {name:'Generator (G)', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="28" font-size="16" font-weight="700" fill="${c}" text-anchor="middle">G</text></svg>`},
  inverter:    {name:'Inverter (DC/AC)', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="4" y="4" width="36" height="36" fill="none" stroke="${c}" stroke-width="2"/><line x1="4" y1="40" x2="40" y2="4" stroke="${c}" stroke-width="1.5"/><text x="13" y="18" font-size="9" fill="${c}">DC</text><text x="26" y="36" font-size="9" fill="${c}">AC</text></svg>`},
  // Loads / motors
  motor:       {name:'Motor (M)', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="28" font-size="16" font-weight="700" fill="${c}" text-anchor="middle">M</text></svg>`},
  motor3ph:    {name:'3-Phase Motor', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><circle cx="22" cy="26" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="31" font-size="13" font-weight="700" fill="${c}" text-anchor="middle">3~</text><line x1="14" y1="4" x2="14" y2="10" stroke="${c}" stroke-width="1.5"/><line x1="22" y1="2" x2="22" y2="9" stroke="${c}" stroke-width="1.5"/><line x1="30" y1="4" x2="30" y2="10" stroke="${c}" stroke-width="1.5"/></svg>`},
  load:        {name:'Load', svg:c=>`<svg width="36" height="44" viewBox="0 0 36 44"><line x1="18" y1="2" x2="18" y2="12" stroke="${c}" stroke-width="2"/><path d="M18 12 L4 22 L32 22 Z" fill="none" stroke="${c}" stroke-width="2"/><line x1="8" y1="30" x2="28" y2="30" stroke="${c}" stroke-width="2"/></svg>`},
  // Protection / switching
  breakerSym:  {name:'Circuit Breaker', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="14" stroke="${c}" stroke-width="2"/><rect x="8" y="14" width="16" height="20" fill="none" stroke="${c}" stroke-width="2"/><line x1="16" y1="34" x2="16" y2="46" stroke="${c}" stroke-width="2"/><line x1="11" y1="18" x2="21" y2="30" stroke="${c}" stroke-width="2"/></svg>`},
  disconnect:  {name:'Disconnect Switch', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="16" stroke="${c}" stroke-width="2"/><circle cx="16" cy="16" r="2.5" fill="${c}"/><line x1="16" y1="16" x2="26" y2="32" stroke="${c}" stroke-width="2"/><circle cx="16" cy="34" r="2.5" fill="${c}"/><line x1="16" y1="34" x2="16" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  fuse:        {name:'Fuse', svg:c=>`<svg width="28" height="44" viewBox="0 0 28 44"><line x1="14" y1="2" x2="14" y2="10" stroke="${c}" stroke-width="2"/><rect x="8" y="10" width="12" height="24" fill="none" stroke="${c}" stroke-width="2"/><line x1="14" y1="10" x2="14" y2="34" stroke="${c}" stroke-width="1.5"/><line x1="14" y1="34" x2="14" y2="42" stroke="${c}" stroke-width="2"/></svg>`},
  isolator:    {name:'Isolator (open)', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><line x1="6" y1="22" x2="14" y2="22" stroke="${c}" stroke-width="2"/><line x1="14" y1="22" x2="28" y2="12" stroke="${c}" stroke-width="2"/><line x1="26" y1="22" x2="34" y2="22" stroke="${c}" stroke-width="2"/><circle cx="14" cy="22" r="2" fill="${c}"/><circle cx="26" cy="22" r="2" fill="${c}"/></svg>`},
  isolatorClosed:{name:'Isolator (closed)', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><line x1="6" y1="22" x2="14" y2="22" stroke="${c}" stroke-width="2"/><line x1="14" y1="22" x2="26" y2="22" stroke="${c}" stroke-width="2"/><line x1="26" y1="22" x2="34" y2="22" stroke="${c}" stroke-width="2"/><circle cx="14" cy="22" r="2" fill="${c}"/><circle cx="26" cy="22" r="2" fill="${c}"/></svg>`},
  // Passive
  capacitor:   {name:'Capacitor', svg:c=>`<svg width="36" height="44" viewBox="0 0 36 44"><line x1="18" y1="2" x2="18" y2="16" stroke="${c}" stroke-width="2"/><line x1="6" y1="16" x2="30" y2="16" stroke="${c}" stroke-width="3"/><line x1="6" y1="24" x2="30" y2="24" stroke="${c}" stroke-width="3"/><line x1="18" y1="24" x2="18" y2="42" stroke="${c}" stroke-width="2"/></svg>`},
  ct:          {name:'Current Transformer', svg:c=>`<svg width="36" height="44" viewBox="0 0 36 44"><line x1="18" y1="2" x2="18" y2="42" stroke="${c}" stroke-width="2"/><circle cx="26" cy="22" r="10" fill="none" stroke="${c}" stroke-width="1.5"/><text x="26" y="26" font-size="9" fill="${c}" text-anchor="middle">CT</text></svg>`},
  ground:      {name:'Ground / Earth', svg:c=>`<svg width="32" height="36" viewBox="0 0 32 36"><line x1="16" y1="2" x2="16" y2="16" stroke="${c}" stroke-width="2"/><line x1="4" y1="16" x2="28" y2="16" stroke="${c}" stroke-width="2"/><line x1="9" y1="22" x2="23" y2="22" stroke="${c}" stroke-width="2"/><line x1="13" y1="28" x2="19" y2="28" stroke="${c}" stroke-width="2"/></svg>`},
  // Phase markers
  single_phase:{name:'Single Phase (1~)', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="25" font-size="13" font-weight="700" fill="${c}" text-anchor="middle">1~</text></svg>`},
  three_phase: {name:'Three Phase (3~)', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="25" font-size="13" font-weight="700" fill="${c}" text-anchor="middle">3~</text></svg>`},
  busbar3ph:   {name:'3-Phase Bus', svg:c=>`<svg width="80" height="24" viewBox="0 0 80 24"><line x1="2" y1="6" x2="78" y2="6" stroke="${c}" stroke-width="2"/><line x1="2" y1="12" x2="78" y2="12" stroke="${c}" stroke-width="2"/><line x1="2" y1="18" x2="78" y2="18" stroke="${c}" stroke-width="2"/></svg>`},

  // ── Industrial process symbols (3D-style) ───────────────────────────
  pump:        {name:'Pump (centrifugal)', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><defs><radialGradient id="pg" cx="0.35" cy="0.35"><stop offset="0" stop-color="#fff" stop-opacity="0.5"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.7"/></radialGradient></defs><circle cx="24" cy="24" r="18" fill="url(#pg)" stroke="${c}" stroke-width="2"/><path d="M24 24 L38 18 M24 24 L18 38 M24 24 L12 14" stroke="#f8fafc" stroke-width="2.5" fill="none"/><circle cx="24" cy="24" r="4" fill="#f8fafc"/></svg>`},
  pumpVert:    {name:'Pump (vertical)', svg:c=>`<svg width="40" height="52" viewBox="0 0 40 52"><defs><linearGradient id="pvg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.6"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.6"/></linearGradient></defs><rect x="12" y="4" width="16" height="22" rx="3" fill="url(#pvg)" stroke="${c}" stroke-width="2"/><circle cx="20" cy="38" r="11" fill="url(#pvg)" stroke="${c}" stroke-width="2"/><path d="M20 38 L29 33 M20 38 L15 48" stroke="#f8fafc" stroke-width="2" fill="none"/></svg>`},
  valve:       {name:'Valve (gate)', svg:c=>`<svg width="48" height="36" viewBox="0 0 48 36"><defs><linearGradient id="vg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><path d="M6 8 L24 22 L6 36 Z" fill="url(#vg)" stroke="${c}" stroke-width="2"/><path d="M42 8 L24 22 L42 36 Z" fill="url(#vg)" stroke="${c}" stroke-width="2"/><line x1="24" y1="22" x2="24" y2="6" stroke="${c}" stroke-width="2"/><line x1="16" y1="4" x2="32" y2="4" stroke="${c}" stroke-width="3"/></svg>`},
  valveMotor:  {name:'Motorized Valve', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><defs><linearGradient id="mvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><path d="M6 22 L24 34 L6 46 Z" fill="url(#mvg)" stroke="${c}" stroke-width="2"/><path d="M42 22 L24 34 L42 46 Z" fill="url(#mvg)" stroke="${c}" stroke-width="2"/><circle cx="24" cy="12" r="9" fill="url(#mvg)" stroke="${c}" stroke-width="2"/><text x="24" y="16" font-size="9" font-weight="700" fill="#f8fafc" text-anchor="middle">M</text><line x1="24" y1="21" x2="24" y2="34" stroke="${c}" stroke-width="2"/></svg>`},
  tank:        {name:'Storage Tank', svg:c=>`<svg width="48" height="56" viewBox="0 0 48 56"><defs><linearGradient id="tkg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.5"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.5"/></linearGradient></defs><rect x="8" y="10" width="32" height="40" rx="4" fill="url(#tkg)" stroke="${c}" stroke-width="2"/><ellipse cx="24" cy="10" rx="16" ry="5" fill="${c}" opacity="0.8"/><ellipse cx="24" cy="50" rx="16" ry="4" fill="#f8fafc" opacity="0.4"/></svg>`},
  tankCone:    {name:'Hopper / Silo', svg:c=>`<svg width="48" height="60" viewBox="0 0 48 60"><defs><linearGradient id="hg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.5"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.5"/></linearGradient></defs><rect x="8" y="6" width="32" height="34" fill="url(#hg)" stroke="${c}" stroke-width="2"/><path d="M8 40 L24 56 L40 40 Z" fill="url(#hg)" stroke="${c}" stroke-width="2"/><ellipse cx="24" cy="6" rx="16" ry="4" fill="${c}" opacity="0.8"/></svg>`},
  fan:         {name:'Fan / Blower', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><defs><radialGradient id="fg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="24" cy="24" r="18" fill="url(#fg)" stroke="${c}" stroke-width="2"/><path d="M24 24 Q34 14 36 24 Q26 26 24 24 Q14 34 12 24 Q22 22 24 24 Q26 14 24 24" fill="#f8fafc" opacity="0.6"/><circle cx="24" cy="24" r="3" fill="#f8fafc"/></svg>`},
  coolingTower:{name:'Cooling Tower', svg:c=>`<svg width="52" height="56" viewBox="0 0 52 56"><defs><linearGradient id="ctg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.5"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.5"/></linearGradient></defs><path d="M10 50 L16 20 L36 20 L42 50 Z" fill="url(#ctg)" stroke="${c}" stroke-width="2"/><path d="M16 20 Q26 10 36 20" fill="none" stroke="${c}" stroke-width="2"/><ellipse cx="26" cy="14" rx="11" ry="4" fill="${c}" opacity="0.7"/></svg>`},
  conveyor:    {name:'Conveyor', svg:c=>`<svg width="60" height="32" viewBox="0 0 60 32"><defs><linearGradient id="cvg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><circle cx="12" cy="16" r="9" fill="url(#cvg)" stroke="${c}" stroke-width="2"/><circle cx="48" cy="16" r="9" fill="url(#cvg)" stroke="${c}" stroke-width="2"/><line x1="12" y1="7" x2="48" y2="7" stroke="${c}" stroke-width="2"/><line x1="12" y1="25" x2="48" y2="25" stroke="${c}" stroke-width="2"/><circle cx="12" cy="16" r="2" fill="#f8fafc"/><circle cx="48" cy="16" r="2" fill="#f8fafc"/></svg>`},
  compressor:  {name:'Compressor', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><defs><radialGradient id="cmg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="24" cy="24" r="18" fill="url(#cmg)" stroke="${c}" stroke-width="2"/><text x="24" y="29" font-size="14" font-weight="700" fill="#f8fafc" text-anchor="middle">C</text></svg>`},
  heatExch:    {name:'Heat Exchanger', svg:c=>`<svg width="56" height="36" viewBox="0 0 56 36"><defs><linearGradient id="heg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="6" y="8" width="44" height="20" rx="10" fill="url(#heg)" stroke="${c}" stroke-width="2"/><path d="M12 18 Q18 10 24 18 Q30 26 36 18 Q42 10 46 18" fill="none" stroke="#f8fafc" stroke-width="2"/></svg>`},
  boiler:      {name:'Boiler', svg:c=>`<svg width="44" height="56" viewBox="0 0 44 56"><defs><linearGradient id="blg" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${c}" stop-opacity="0.5"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.5"/></linearGradient></defs><rect x="8" y="8" width="28" height="44" rx="6" fill="url(#blg)" stroke="${c}" stroke-width="2"/><path d="M16 30 Q22 22 28 30 M16 38 Q22 30 28 38" fill="none" stroke="#f8fafc" stroke-width="2"/><circle cx="22" cy="16" r="3" fill="#f8fafc"/></svg>`},
  filter:      {name:'Filter', svg:c=>`<svg width="40" height="48" viewBox="0 0 40 48"><defs><linearGradient id="flg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><path d="M8 8 L32 8 L24 28 L24 42 L16 42 L16 28 Z" fill="url(#flg)" stroke="${c}" stroke-width="2"/></svg>`},
  pipe:        {name:'Pipe (joint)', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><defs><linearGradient id="ppg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${c}" stop-opacity="0.6"/></linearGradient></defs><path d="M4 18 L30 18 L30 4 L42 4" fill="none" stroke="url(#ppg)" stroke-width="8" stroke-linecap="round"/></svg>`},
  motorPump:   {name:'Motor-Pump Set', svg:c=>`<svg width="56" height="44" viewBox="0 0 56 44"><defs><radialGradient id="mpg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="16" cy="22" r="14" fill="url(#mpg)" stroke="${c}" stroke-width="2"/><text x="16" y="27" font-size="12" font-weight="700" fill="#f8fafc" text-anchor="middle">M</text><line x1="30" y1="22" x2="36" y2="22" stroke="${c}" stroke-width="3"/><circle cx="46" cy="22" r="9" fill="url(#mpg)" stroke="${c}" stroke-width="2"/><path d="M46 22 L53 18 M46 22 L42 30" stroke="#f8fafc" stroke-width="2"/></svg>`},
  ups:         {name:'UPS', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><defs><linearGradient id="upg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="6" y="6" width="32" height="32" rx="4" fill="url(#upg)" stroke="${c}" stroke-width="2"/><path d="M24 12 L16 24 L22 24 L20 32 L28 20 L22 20 Z" fill="#f8fafc"/></svg>`},
  meterSym:    {name:'Energy Meter', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><defs><radialGradient id="msg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="22" cy="22" r="18" fill="url(#msg)" stroke="${c}" stroke-width="2"/><path d="M22 22 L30 14" stroke="#f8fafc" stroke-width="2.5" stroke-linecap="round"/><circle cx="22" cy="22" r="2.5" fill="#f8fafc"/><text x="22" y="36" font-size="7" fill="#f8fafc" text-anchor="middle">kWh</text></svg>`},
  windTurbine: {name:'Wind Turbine', svg:c=>`<svg width="48" height="56" viewBox="0 0 48 56"><line x1="24" y1="24" x2="24" y2="54" stroke="${c}" stroke-width="3"/><circle cx="24" cy="22" r="3" fill="${c}"/><path d="M24 22 L24 6 M24 22 L38 30 M24 22 L10 30" stroke="${c}" stroke-width="3" stroke-linecap="round"/></svg>`},
  turbine:     {name:'Turbine (T)', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><path d="M22 5 L22 39 M5 22 L39 22" stroke="${c}" stroke-width="1.5"/><text x="22" y="27" font-size="13" font-weight="700" fill="${c}" text-anchor="middle">T</text></svg>`},
  hydro:       {name:'Hydro Turbine', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><path d="M7 18 Q11 12 15 18 Q19 24 23 18 Q27 12 31 18 Q33 21 35 18" fill="none" stroke="${c}" stroke-width="2"/><path d="M7 28 Q11 22 15 28 Q19 34 23 28 Q27 22 31 28 Q33 31 35 28" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  panel:       {name:'Control Panel', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><defs><linearGradient id="cpg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.25"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="6" y="4" width="32" height="40" rx="3" fill="url(#cpg)" stroke="${c}" stroke-width="2"/><circle cx="14" cy="14" r="2.5" fill="#f8fafc"/><circle cx="22" cy="14" r="2.5" fill="#f8fafc"/><circle cx="30" cy="14" r="2.5" fill="#f8fafc"/><rect x="12" y="24" width="20" height="12" rx="2" fill="#f8fafc" opacity="0.5"/></svg>`},

  // ── Extended SLD / electrical symbols (3D gradient style) ───────────
  transformerDyn:{name:'Transformer Dyn', svg:c=>`<svg width="48" height="52" viewBox="0 0 48 52"><circle cx="24" cy="16" r="13" fill="none" stroke="${c}" stroke-width="2.5"/><circle cx="24" cy="34" r="13" fill="none" stroke="${c}" stroke-width="2.5"/><path d="M24 10 L20 16 L28 16 Z" fill="${c}"/><path d="M18 30 L24 38 L30 30" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  autoTransformer:{name:'Auto Transformer', svg:c=>`<svg width="44" height="52" viewBox="0 0 44 52"><circle cx="22" cy="26" r="18" fill="none" stroke="${c}" stroke-width="2.5"/><line x1="22" y1="8" x2="22" y2="2" stroke="${c}" stroke-width="2"/><line x1="22" y1="44" x2="22" y2="50" stroke="${c}" stroke-width="2"/><line x1="22" y1="20" x2="34" y2="20" stroke="${c}" stroke-width="2"/></svg>`},
  vt:          {name:'Voltage Transformer', svg:c=>`<svg width="40" height="48" viewBox="0 0 40 48"><circle cx="20" cy="16" r="11" fill="none" stroke="${c}" stroke-width="2"/><circle cx="20" cy="32" r="11" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="20" font-size="8" fill="${c}" text-anchor="middle">VT</text></svg>`},
  rectifier:   {name:'Rectifier', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="6" y="6" width="32" height="32" fill="none" stroke="${c}" stroke-width="2"/><line x1="6" y1="38" x2="38" y2="6" stroke="${c}" stroke-width="1.5"/><text x="13" y="20" font-size="8" fill="${c}">AC</text><text x="26" y="36" font-size="8" fill="${c}">DC</text></svg>`},
  converter:   {name:'Converter', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="6" y="6" width="32" height="32" rx="3" fill="none" stroke="${c}" stroke-width="2"/><path d="M12 26 Q16 16 20 26 Q24 36 28 26" fill="none" stroke="${c}" stroke-width="1.5"/><text x="28" y="16" font-size="8" fill="${c}">=</text></svg>`},
  resistor:    {name:'Resistor', svg:c=>`<svg width="48" height="24" viewBox="0 0 48 24"><line x1="2" y1="12" x2="10" y2="12" stroke="${c}" stroke-width="2"/><rect x="10" y="6" width="28" height="12" fill="none" stroke="${c}" stroke-width="2"/><line x1="38" y1="12" x2="46" y2="12" stroke="${c}" stroke-width="2"/></svg>`},
  inductor:    {name:'Inductor / Reactor', svg:c=>`<svg width="52" height="24" viewBox="0 0 52 24"><line x1="2" y1="14" x2="10" y2="14" stroke="${c}" stroke-width="2"/><path d="M10 14 Q14 4 18 14 Q22 4 26 14 Q30 4 34 14 Q38 4 42 14" fill="none" stroke="${c}" stroke-width="2"/><line x1="42" y1="14" x2="50" y2="14" stroke="${c}" stroke-width="2"/></svg>`},
  surge:       {name:'Surge Arrester', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="12" stroke="${c}" stroke-width="2"/><rect x="9" y="12" width="14" height="20" fill="none" stroke="${c}" stroke-width="2"/><path d="M11 16 L21 22 L11 28" fill="none" stroke="${c}" stroke-width="1.5"/><line x1="16" y1="32" x2="16" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  lightningArr:{name:'Lightning Arrester', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="14" stroke="${c}" stroke-width="2"/><path d="M18 14 L10 26 L16 26 L13 40 L22 24 L16 24 Z" fill="${c}"/><line x1="16" y1="40" x2="16" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  switch:      {name:'Switch (open)', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><line x1="20" y1="2" x2="20" y2="14" stroke="${c}" stroke-width="2"/><circle cx="20" cy="14" r="2.5" fill="${c}"/><line x1="20" y1="14" x2="32" y2="28" stroke="${c}" stroke-width="2"/><circle cx="20" cy="32" r="2.5" fill="${c}"/><line x1="20" y1="32" x2="20" y2="44" stroke="${c}" stroke-width="2"/></svg>`},
  switchClosed:{name:'Switch (closed)', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><line x1="20" y1="2" x2="20" y2="14" stroke="${c}" stroke-width="2"/><circle cx="20" cy="14" r="2.5" fill="${c}"/><line x1="20" y1="14" x2="25" y2="32" stroke="${c}" stroke-width="2" stroke-linecap="round"/><circle cx="20" cy="32" r="2.5" fill="${c}"/><line x1="20" y1="32" x2="20" y2="44" stroke="${c}" stroke-width="2"/></svg>`},
  contactor:   {name:'Contactor', svg:c=>`<svg width="36" height="48" viewBox="0 0 36 48"><line x1="18" y1="2" x2="18" y2="14" stroke="${c}" stroke-width="2"/><line x1="18" y1="14" x2="30" y2="26" stroke="${c}" stroke-width="2"/><path d="M14 30 A6 6 0 0 0 22 30" fill="none" stroke="${c}" stroke-width="2"/><line x1="18" y1="34" x2="18" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  relay:       {name:'Relay', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><rect x="8" y="10" width="24" height="24" rx="2" fill="none" stroke="${c}" stroke-width="2"/><path d="M14 16 Q20 12 26 16 Q20 20 14 24 Q20 28 26 24" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`},
  acb:         {name:'Air Circuit Breaker', svg:c=>`<svg width="34" height="48" viewBox="0 0 34 48"><line x1="17" y1="2" x2="17" y2="12" stroke="${c}" stroke-width="2"/><rect x="8" y="12" width="18" height="24" fill="none" stroke="${c}" stroke-width="2"/><text x="17" y="28" font-size="9" font-weight="700" fill="${c}" text-anchor="middle">ACB</text><line x1="17" y1="36" x2="17" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  mccb:        {name:'MCCB', svg:c=>`<svg width="34" height="48" viewBox="0 0 34 48"><line x1="17" y1="2" x2="17" y2="12" stroke="${c}" stroke-width="2"/><rect x="6" y="12" width="22" height="24" fill="none" stroke="${c}" stroke-width="2"/><text x="17" y="28" font-size="8" font-weight="700" fill="${c}" text-anchor="middle">MCCB</text><line x1="17" y1="36" x2="17" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  mcb:         {name:'MCB', svg:c=>`<svg width="30" height="48" viewBox="0 0 30 48"><line x1="15" y1="2" x2="15" y2="12" stroke="${c}" stroke-width="2"/><rect x="6" y="12" width="18" height="22" fill="none" stroke="${c}" stroke-width="2"/><text x="15" y="26" font-size="8" font-weight="700" fill="${c}" text-anchor="middle">MCB</text><line x1="15" y1="34" x2="15" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  elcb:        {name:'ELCB / RCCB', svg:c=>`<svg width="34" height="48" viewBox="0 0 34 48"><line x1="17" y1="2" x2="17" y2="12" stroke="${c}" stroke-width="2"/><rect x="6" y="12" width="22" height="24" fill="none" stroke="${c}" stroke-width="2"/><text x="17" y="28" font-size="8" font-weight="700" fill="${c}" text-anchor="middle">ELCB</text><line x1="17" y1="36" x2="17" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  vcb:         {name:'VCB', svg:c=>`<svg width="34" height="48" viewBox="0 0 34 48"><line x1="17" y1="2" x2="17" y2="12" stroke="${c}" stroke-width="2"/><rect x="8" y="12" width="18" height="24" fill="none" stroke="${c}" stroke-width="2"/><text x="17" y="28" font-size="9" font-weight="700" fill="${c}" text-anchor="middle">VCB</text><line x1="17" y1="36" x2="17" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  loadBreak:   {name:'Load Break Switch', svg:c=>`<svg width="40" height="48" viewBox="0 0 40 48"><line x1="14" y1="2" x2="14" y2="16" stroke="${c}" stroke-width="2"/><circle cx="14" cy="16" r="2.5" fill="${c}"/><line x1="14" y1="16" x2="28" y2="30" stroke="${c}" stroke-width="2"/><rect x="22" y="20" width="10" height="6" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="14" cy="34" r="2.5" fill="${c}"/><line x1="14" y1="34" x2="14" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  diode:       {name:'Diode', svg:c=>`<svg width="44" height="32" viewBox="0 0 44 32"><line x1="2" y1="16" x2="14" y2="16" stroke="${c}" stroke-width="2"/><path d="M14 8 L14 24 L30 16 Z" fill="${c}"/><line x1="30" y1="8" x2="30" y2="24" stroke="${c}" stroke-width="2.5"/><line x1="30" y1="16" x2="42" y2="16" stroke="${c}" stroke-width="2"/></svg>`},
  thyristor:   {name:'Thyristor (SCR)', svg:c=>`<svg width="44" height="40" viewBox="0 0 44 40"><line x1="2" y1="16" x2="14" y2="16" stroke="${c}" stroke-width="2"/><path d="M14 8 L14 24 L30 16 Z" fill="${c}"/><line x1="30" y1="8" x2="30" y2="24" stroke="${c}" stroke-width="2.5"/><line x1="30" y1="16" x2="42" y2="16" stroke="${c}" stroke-width="2"/><line x1="30" y1="24" x2="36" y2="36" stroke="${c}" stroke-width="1.5"/></svg>`},
  ammeter:     {name:'Ammeter', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="26" font-size="16" font-weight="700" fill="${c}" text-anchor="middle">A</text></svg>`},
  voltmeter:   {name:'Voltmeter', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="26" font-size="16" font-weight="700" fill="${c}" text-anchor="middle">V</text></svg>`},
  wattmeter:   {name:'Wattmeter', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="26" font-size="14" font-weight="700" fill="${c}" text-anchor="middle">W</text></svg>`},
  pfMeter:     {name:'PF Meter', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="25" font-size="12" font-weight="700" fill="${c}" text-anchor="middle">PF</text></svg>`},
  freqMeter:   {name:'Frequency Meter', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="none" stroke="${c}" stroke-width="2"/><text x="20" y="25" font-size="12" font-weight="700" fill="${c}" text-anchor="middle">Hz</text></svg>`},
  energyMtr:   {name:'kWh Meter', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="6" y="6" width="32" height="32" rx="3" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="26" font-size="10" font-weight="700" fill="${c}" text-anchor="middle">kWh</text></svg>`},
  lamp:        {name:'Lamp / Light', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="14" fill="none" stroke="${c}" stroke-width="2"/><line x1="11" y1="11" x2="29" y2="29" stroke="${c}" stroke-width="1.5"/><line x1="29" y1="11" x2="11" y2="29" stroke="${c}" stroke-width="1.5"/></svg>`},
  indicator:   {name:'Indicator Light', svg:c=>`<svg width="32" height="32" viewBox="0 0 32 32"><defs><radialGradient id="ilg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.6"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="16" cy="16" r="11" fill="url(#ilg)" stroke="${c}" stroke-width="2"/></svg>`},
  bell:        {name:'Alarm Bell', svg:c=>`<svg width="36" height="40" viewBox="0 0 36 40"><path d="M18 6 C10 6 8 14 8 22 L6 28 L30 28 L28 22 C28 14 26 6 18 6 Z" fill="none" stroke="${c}" stroke-width="2"/><circle cx="18" cy="33" r="3" fill="${c}"/></svg>`},
  buzzer:      {name:'Buzzer', svg:c=>`<svg width="40" height="32" viewBox="0 0 40 32"><path d="M6 12 L14 12 L24 4 L24 28 L14 20 L6 20 Z" fill="none" stroke="${c}" stroke-width="2"/><path d="M28 10 Q33 16 28 22" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`},
  pushButton:  {name:'Push Button', svg:c=>`<svg width="36" height="36" viewBox="0 0 36 36"><defs><radialGradient id="pbg" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="18" cy="18" r="13" fill="url(#pbg)" stroke="${c}" stroke-width="2"/><circle cx="18" cy="18" r="6" fill="#f8fafc" opacity="0.4"/></svg>`},
  selector:    {name:'Selector Switch', svg:c=>`<svg width="36" height="36" viewBox="0 0 36 36"><circle cx="18" cy="18" r="13" fill="none" stroke="${c}" stroke-width="2"/><line x1="18" y1="18" x2="26" y2="10" stroke="${c}" stroke-width="2.5" stroke-linecap="round"/><circle cx="18" cy="18" r="2" fill="${c}"/></svg>`},
  socket:      {name:'Socket / Outlet', svg:c=>`<svg width="36" height="36" viewBox="0 0 36 36"><circle cx="18" cy="18" r="14" fill="none" stroke="${c}" stroke-width="2"/><circle cx="13" cy="16" r="2" fill="${c}"/><circle cx="23" cy="16" r="2" fill="${c}"/><rect x="15" y="22" width="6" height="3" fill="${c}"/></svg>`},
  plug:        {name:'Plug', svg:c=>`<svg width="36" height="40" viewBox="0 0 36 40"><rect x="10" y="14" width="16" height="18" rx="3" fill="none" stroke="${c}" stroke-width="2"/><line x1="14" y1="14" x2="14" y2="4" stroke="${c}" stroke-width="2"/><line x1="22" y1="14" x2="22" y2="4" stroke="${c}" stroke-width="2"/><line x1="18" y1="32" x2="18" y2="38" stroke="${c}" stroke-width="2"/></svg>`},
  junction:    {name:'Junction Box', svg:c=>`<svg width="36" height="36" viewBox="0 0 36 36"><rect x="6" y="6" width="24" height="24" rx="2" fill="none" stroke="${c}" stroke-width="2"/><circle cx="18" cy="18" r="3" fill="${c}"/><line x1="18" y1="6" x2="18" y2="12" stroke="${c}" stroke-width="1.5"/><line x1="18" y1="24" x2="18" y2="30" stroke="${c}" stroke-width="1.5"/><line x1="6" y1="18" x2="12" y2="18" stroke="${c}" stroke-width="1.5"/><line x1="24" y1="18" x2="30" y2="18" stroke="${c}" stroke-width="1.5"/></svg>`},
  terminal:    {name:'Terminal', svg:c=>`<svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="none" stroke="${c}" stroke-width="2"/><circle cx="12" cy="12" r="2" fill="${c}"/></svg>`},
  node:        {name:'Connection Node', svg:c=>`<svg width="20" height="20" viewBox="0 0 20 20"><circle cx="10" cy="10" r="5" fill="${c}"/></svg>`},
  surgeCap:    {name:'Surge Capacitor', svg:c=>`<svg width="34" height="44" viewBox="0 0 34 44"><line x1="17" y1="2" x2="17" y2="14" stroke="${c}" stroke-width="2"/><line x1="6" y1="14" x2="28" y2="14" stroke="${c}" stroke-width="3"/><path d="M6 22 Q17 28 28 22" fill="none" stroke="${c}" stroke-width="3"/><line x1="17" y1="26" x2="17" y2="42" stroke="${c}" stroke-width="2"/></svg>`},
  reactor:     {name:'Line Reactor', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="10" stroke="${c}" stroke-width="2"/><path d="M16 10 Q6 14 16 18 Q6 22 16 26 Q6 30 16 34" fill="none" stroke="${c}" stroke-width="2"/><line x1="16" y1="34" x2="16" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  busCoupler:  {name:'Bus Coupler', svg:c=>`<svg width="48" height="40" viewBox="0 0 48 40"><line x1="4" y1="8" x2="44" y2="8" stroke="${c}" stroke-width="2.5"/><line x1="4" y1="32" x2="44" y2="32" stroke="${c}" stroke-width="2.5"/><line x1="24" y1="8" x2="24" y2="14" stroke="${c}" stroke-width="2"/><rect x="19" y="14" width="10" height="12" fill="none" stroke="${c}" stroke-width="2"/><line x1="24" y1="26" x2="24" y2="32" stroke="${c}" stroke-width="2"/></svg>`},
  capBank:     {name:'Capacitor Bank', svg:c=>`<svg width="48" height="48" viewBox="0 0 48 48"><line x1="24" y1="2" x2="24" y2="8" stroke="${c}" stroke-width="2"/><line x1="6" y1="8" x2="42" y2="8" stroke="${c}" stroke-width="2"/><g stroke="${c}" stroke-width="2.5"><line x1="12" y1="16" x2="12" y2="22"/><line x1="6" y1="22" x2="18" y2="22"/><line x1="6" y1="28" x2="18" y2="28"/><line x1="24" y1="16" x2="24" y2="22"/><line x1="18" y1="22" x2="30" y2="22"/><line x1="18" y1="28" x2="30" y2="28"/><line x1="36" y1="16" x2="36" y2="22"/><line x1="30" y1="22" x2="42" y2="22"/><line x1="30" y1="28" x2="42" y2="28"/></g></svg>`},
  ampMeter3:   {name:'3-Phase Ammeter', svg:c=>`<svg width="48" height="40" viewBox="0 0 48 40"><circle cx="12" cy="20" r="10" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="24" cy="20" r="10" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="36" cy="20" r="10" fill="none" stroke="${c}" stroke-width="1.5"/><text x="24" y="24" font-size="9" fill="${c}" text-anchor="middle">A</text></svg>`},
  starDelta:   {name:'Star-Delta', svg:c=>`<svg width="48" height="44" viewBox="0 0 48 44"><path d="M12 12 L12 22 M12 22 L6 30 M12 22 L18 30" stroke="${c}" stroke-width="2" fill="none"/><path d="M30 12 L42 12 L36 22 Z" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  ct3:         {name:'3-Phase CT', svg:c=>`<svg width="48" height="44" viewBox="0 0 48 44"><line x1="12" y1="4" x2="12" y2="40" stroke="${c}" stroke-width="2"/><line x1="24" y1="4" x2="24" y2="40" stroke="${c}" stroke-width="2"/><line x1="36" y1="4" x2="36" y2="40" stroke="${c}" stroke-width="2"/><circle cx="12" cy="22" r="6" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="24" cy="22" r="6" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="36" cy="22" r="6" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`},
  earthSwitch: {name:'Earthing Switch', svg:c=>`<svg width="36" height="48" viewBox="0 0 36 48"><line x1="14" y1="2" x2="14" y2="16" stroke="${c}" stroke-width="2"/><line x1="14" y1="16" x2="26" y2="26" stroke="${c}" stroke-width="2"/><line x1="6" y1="34" x2="22" y2="34" stroke="${c}" stroke-width="2"/><line x1="9" y1="39" x2="19" y2="39" stroke="${c}" stroke-width="2"/><line x1="12" y1="44" x2="16" y2="44" stroke="${c}" stroke-width="2"/></svg>`},
  neutral:     {name:'Neutral Point', svg:c=>`<svg width="32" height="40" viewBox="0 0 32 40"><line x1="16" y1="2" x2="16" y2="20" stroke="${c}" stroke-width="2"/><circle cx="16" cy="26" r="8" fill="none" stroke="${c}" stroke-width="2"/><text x="16" y="30" font-size="9" fill="${c}" text-anchor="middle">N</text></svg>`},
  delta:       {name:'Delta Connection', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><path d="M20 6 L34 32 L6 32 Z" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  star:        {name:'Star Connection', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><line x1="20" y1="20" x2="20" y2="4" stroke="${c}" stroke-width="2"/><line x1="20" y1="20" x2="6" y2="32" stroke="${c}" stroke-width="2"/><line x1="20" y1="20" x2="34" y2="32" stroke="${c}" stroke-width="2"/></svg>`},
  motor1ph:    {name:'1-Phase Motor', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="28" font-size="13" font-weight="700" fill="${c}" text-anchor="middle">1~</text></svg>`},
  motorDC:     {name:'DC Motor', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="20" font-size="11" font-weight="700" fill="${c}" text-anchor="middle">M</text><line x1="14" y1="28" x2="30" y2="28" stroke="${c}" stroke-width="1.5"/><line x1="16" y1="32" x2="28" y2="32" stroke="${c}" stroke-width="1" stroke-dasharray="2"/></svg>`},
  servo:       {name:'Servo Motor', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><defs><radialGradient id="svg2" cx="0.4" cy="0.4"><stop offset="0" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="${c}"/></radialGradient></defs><circle cx="22" cy="22" r="17" fill="url(#svg2)" stroke="${c}" stroke-width="2"/><text x="22" y="27" font-size="11" font-weight="700" fill="#f8fafc" text-anchor="middle">SV</text></svg>`},
  vfd:         {name:'VFD / Drive', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><defs><linearGradient id="vfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.25"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="6" y="6" width="32" height="36" rx="3" fill="url(#vfg)" stroke="${c}" stroke-width="2"/><text x="22" y="27" font-size="11" font-weight="700" fill="#f8fafc" text-anchor="middle">VFD</text></svg>`},
  softStarter: {name:'Soft Starter', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><rect x="6" y="6" width="32" height="36" rx="3" fill="none" stroke="${c}" stroke-width="2"/><path d="M12 34 L20 18 L28 26 L34 14" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  plc:         {name:'PLC', svg:c=>`<svg width="48" height="44" viewBox="0 0 48 44"><defs><linearGradient id="plg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.2"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="6" y="6" width="36" height="32" rx="3" fill="url(#plg)" stroke="${c}" stroke-width="2"/><text x="24" y="26" font-size="12" font-weight="700" fill="#f8fafc" text-anchor="middle">PLC</text></svg>`},
  hmi:         {name:'HMI Panel', svg:c=>`<svg width="48" height="40" viewBox="0 0 48 40"><rect x="6" y="6" width="36" height="24" rx="2" fill="none" stroke="${c}" stroke-width="2"/><rect x="10" y="10" width="28" height="16" rx="1" fill="${c}" opacity="0.25"/><line x1="20" y1="30" x2="28" y2="30" stroke="${c}" stroke-width="2"/><line x1="16" y1="36" x2="32" y2="36" stroke="${c}" stroke-width="2"/></svg>`},
  sensor:      {name:'Sensor', svg:c=>`<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="13" fill="none" stroke="${c}" stroke-width="2"/><path d="M20 20 L20 10 M20 20 L28 24" stroke="${c}" stroke-width="2"/><circle cx="20" cy="20" r="2" fill="${c}"/></svg>`},
  thermostat:  {name:'Thermostat', svg:c=>`<svg width="32" height="44" viewBox="0 0 32 44"><circle cx="16" cy="34" r="7" fill="none" stroke="${c}" stroke-width="2"/><rect x="13" y="6" width="6" height="26" rx="3" fill="none" stroke="${c}" stroke-width="2"/><circle cx="16" cy="34" r="3" fill="${c}"/></svg>`},
  pressureGauge:{name:'Pressure Gauge', svg:c=>`<svg width="40" height="44" viewBox="0 0 40 44"><circle cx="20" cy="18" r="15" fill="none" stroke="${c}" stroke-width="2"/><line x1="20" y1="18" x2="27" y2="11" stroke="${c}" stroke-width="2"/><circle cx="20" cy="18" r="2" fill="${c}"/><rect x="16" y="33" width="8" height="8" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  flowMeter:   {name:'Flow Meter', svg:c=>`<svg width="48" height="32" viewBox="0 0 48 32"><rect x="6" y="8" width="36" height="16" rx="8" fill="none" stroke="${c}" stroke-width="2"/><path d="M16 16 L24 16 M22 12 L26 16 L22 20" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  battery2:    {name:'Battery Bank', svg:c=>`<svg width="48" height="40" viewBox="0 0 48 40"><g stroke="${c}" stroke-width="2.5"><line x1="8" y1="14" x2="20" y2="14"/><line x1="11" y1="20" x2="17" y2="20"/><line x1="8" y1="26" x2="20" y2="26"/><line x1="28" y1="14" x2="40" y2="14"/><line x1="31" y1="20" x2="37" y2="20"/><line x1="28" y1="26" x2="40" y2="26"/></g></svg>`},
  fuseSwitch:  {name:'Fuse Switch', svg:c=>`<svg width="34" height="48" viewBox="0 0 34 48"><line x1="17" y1="2" x2="17" y2="12" stroke="${c}" stroke-width="2"/><line x1="17" y1="12" x2="28" y2="22" stroke="${c}" stroke-width="2"/><rect x="11" y="26" width="12" height="14" fill="none" stroke="${c}" stroke-width="2"/><line x1="17" y1="26" x2="17" y2="40" stroke="${c}" stroke-width="1.5"/></svg>`},
  hrcFuse:     {name:'HRC Fuse', svg:c=>`<svg width="30" height="48" viewBox="0 0 30 48"><line x1="15" y1="2" x2="15" y2="10" stroke="${c}" stroke-width="2"/><rect x="8" y="10" width="14" height="28" rx="2" fill="none" stroke="${c}" stroke-width="2"/><line x1="15" y1="14" x2="15" y2="34" stroke="${c}" stroke-width="2"/><circle cx="15" cy="24" r="3" fill="none" stroke="${c}" stroke-width="1.5"/><line x1="15" y1="38" x2="15" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
  busDuct:     {name:'Bus Duct', svg:c=>`<svg width="60" height="20" viewBox="0 0 60 20"><defs><linearGradient id="bdg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.3"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect x="2" y="4" width="56" height="12" fill="url(#bdg)" stroke="${c}" stroke-width="2"/></svg>`},
  cable:       {name:'Cable', svg:c=>`<svg width="48" height="20" viewBox="0 0 48 20"><line x1="2" y1="10" x2="46" y2="10" stroke="${c}" stroke-width="3"/><line x1="14" y1="6" x2="14" y2="14" stroke="${c}" stroke-width="1.5"/><line x1="34" y1="6" x2="34" y2="14" stroke="${c}" stroke-width="1.5"/></svg>`},
  windGen:     {name:'Wind Generator', svg:c=>`<svg width="48" height="56" viewBox="0 0 48 56"><line x1="24" y1="24" x2="24" y2="54" stroke="${c}" stroke-width="3"/><circle cx="24" cy="22" r="3" fill="${c}"/><path d="M24 22 L24 6 M24 22 L38 30 M24 22 L10 30" stroke="${c}" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="50" r="4" fill="none" stroke="${c}" stroke-width="2"/></svg>`},
  fuelCell:    {name:'Fuel Cell', svg:c=>`<svg width="44" height="44" viewBox="0 0 44 44"><rect x="6" y="6" width="32" height="32" rx="3" fill="none" stroke="${c}" stroke-width="2"/><text x="22" y="20" font-size="9" fill="${c}" text-anchor="middle">FUEL</text><text x="22" y="32" font-size="9" fill="${c}" text-anchor="middle">CELL</text></svg>`},
  earthGrid:   {name:'Earth Grid', svg:c=>`<svg width="44" height="36" viewBox="0 0 44 36"><line x1="22" y1="2" x2="22" y2="12" stroke="${c}" stroke-width="2"/><line x1="6" y1="12" x2="38" y2="12" stroke="${c}" stroke-width="2"/><g stroke="${c}" stroke-width="1.5"><line x1="10" y1="12" x2="6" y2="20"/><line x1="18" y1="12" x2="14" y2="20"/><line x1="26" y1="12" x2="22" y2="20"/><line x1="34" y1="12" x2="30" y2="20"/></g></svg>`},
  transmissionTower:{name:'Transmission Tower', svg:c=>`<svg width="44" height="56" viewBox="0 0 44 56"><path d="M22 4 L10 52 M22 4 L34 52 M14 20 L30 20 M11 36 L33 36 M16 4 L28 4" fill="none" stroke="${c}" stroke-width="2"/><path d="M16 16 L22 20 L28 16 M13 32 L22 36 L31 32" fill="none" stroke="${c}" stroke-width="1.5"/></svg>`},
  meterCT:     {name:'Metering CT/VT', svg:c=>`<svg width="44" height="48" viewBox="0 0 44 48"><line x1="14" y1="4" x2="14" y2="44" stroke="${c}" stroke-width="2"/><circle cx="24" cy="16" r="8" fill="none" stroke="${c}" stroke-width="1.5"/><circle cx="24" cy="32" r="8" fill="none" stroke="${c}" stroke-width="1.5"/><text x="24" y="19" font-size="7" fill="${c}" text-anchor="middle">CT</text><text x="24" y="35" font-size="7" fill="${c}" text-anchor="middle">VT</text></svg>`},
  feeder:      {name:'Feeder', svg:c=>`<svg width="32" height="48" viewBox="0 0 32 48"><line x1="16" y1="2" x2="16" y2="20" stroke="${c}" stroke-width="2"/><path d="M16 20 L10 32 L22 32 Z" fill="none" stroke="${c}" stroke-width="2"/><line x1="16" y1="32" x2="16" y2="46" stroke="${c}" stroke-width="2"/></svg>`},
};


let _sldPages=[], _curPageId=null, _sldDefaultPage='';
async function sldInit(){
  // Every fresh load starts with the node-editor dialog definitely closed —
  // if a browser ever restored a stale/cached copy of this page with it left
  // open (e.g. via back/forward cache), this guarantees it never appears
  // uninvited.
  const _ed=document.getElementById('sldNodeEditor');
  if(_ed) _ed.classList.add('hidden');
  _selNode=null;

  // Load the list of dashboard pages this user can see.
  let _pagesFetched=false;
  try{
    const pr=await fetch('/api/sld/pages').then(r=>r.json());
    _sldPages=pr.pages||[];
    _sldDefaultPage=pr.default_page||'';
    _pagesFetched=true;
  }catch(e){ _sldPages=[]; _sldDefaultPage=''; }
  if(!_sldPages.length && !IS_ADMIN){
    // Server CONFIRMED this user has no assigned page (as opposed to a
    // transient fetch failure): leave the dashboard entirely — same rule as
    // the login redirect and the hidden sidebar link.
    if(_pagesFetched){ window.location.replace('/departments'); return; }
    _renderPageTabs();
    const empty=document.getElementById('sldEmpty');
    if(empty){
      empty.style.display='flex';
      empty.innerHTML='<div class="text-4xl mb-2">🔒</div>'+
        '<div class="text-slate-400 text-sm">No dashboard assigned to you</div>'+
        '<div class="text-slate-600 text-xs mt-1">Please contact your administrator to get access to a dashboard page.</div>';
    }
    return;
  }
  if(_sldPages.length){
    // Open the user's admin-set default page first, if it's one they can see.
    const def = _sldDefaultPage && _sldPages.find(p=>p.id===_sldDefaultPage);
    _curPageId = def ? def.id : _sldPages[0].id;
  }
  _renderPageTabs();
  const devs=await fetch('/api/devices').then(r=>r.json()).catch(()=>[]);
  _devices=devs;
  await _loadPage(_curPageId);
  pollLive();
  // Poll on a fixed cadence, but never let two polls overlap: if the previous
  // request is still in flight (e.g. right after idle when the first cycle is
  // slow), skip this tick instead of stacking requests — that stacking is what
  // made the dashboard feel hung after leaving it idle and logging back in.
  setInterval(()=>{ if(!window._sldPolling) pollLive(); }, 2000);
  // Release this page's meters immediately when the user navigates away, so the
  // next page's meters get polled within a second instead of waiting for the
  // watch TTL to lapse.
  window.addEventListener('beforeunload', _sldReleaseWatch);
}

function _sldPageDeviceIds(){
  const s=new Set();
  (SLD.nodes||[]).forEach(n=>{
    if(n.device_id) s.add(String(n.device_id));
    if(Array.isArray(n.devices)) n.devices.forEach(d=>s.add(String(d)));
  });
  return [...s].filter(x=>x && x!=='undefined');
}
function _sldReleaseWatch(){
  const ids=_sldPageDeviceIds();
  if(!ids.length) return;
  const body=JSON.stringify({ids});
  try{
    if(navigator.sendBeacon){
      navigator.sendBeacon('/api/watch/release', new Blob([body],{type:'application/json'}));
    } else {
      fetch('/api/watch/release',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true});
    }
  }catch(e){}
}

async function _loadPage(pageId){
  // Switching dashboards: release the meters of the page we're leaving so the
  // new page's meters start polling within a second.
  try{ _sldReleaseWatch(); }catch(e){}
  window._sldPollCount = 0;   // re-arm the freshness gate for the new page
  window._sldLive = {};       // drop the previous page's live values (no carry-over)
  const url='/api/sld'+(pageId?('?page='+encodeURIComponent(pageId)):'');
  const layout=await fetch(url).then(r=>r.json()).catch(()=>({nodes:[],title:'Dashboard'}));
  SLD = layout && layout.nodes ? layout : {title:'Dashboard',nodes:[]};
  if(!SLD.nodes) SLD.nodes=[];
  _curPageId = SLD.id || pageId;
  _selNode=null; _autoFit=true; _editMode=false;
  const cb=document.getElementById('sldEditMode'); if(cb) cb.checked=false;
  const hint=document.getElementById('sldHint'); if(hint) hint.style.display='none';
  if(IS_ADMIN){ const t=document.getElementById('sldTitle'); if(t) t.value=SLD.title||''; }
  if(IS_ADMIN){ const bg=document.getElementById('sldBgColor'); if(bg && SLD.bg) bg.value=SLD.bg; }
  if(IS_ADMIN){
    const pw=document.getElementById('sldPageW'), ph=document.getElementById('sldPageH');
    if(pw) pw.value=SLD.pageW||''; if(ph) ph.value=SLD.pageH||'';
  }
  renderAll();
  // Show 0 on every live tile the instant the new dashboard renders — before the
  // first poll returns — so the switch reads 0 → live, with no '--' flash and
  // nothing carried over from the page just left.
  try{
    document.querySelectorAll('#sldCanvas .sld-val').forEach(function(el){ el.textContent='0'; });
  }catch(e){}
  setTimeout(()=>{ if(!_editMode) applyFit(); }, 300);
  // Poll right away so the freshly-opened page shows values immediately instead
  // of waiting up to 3s for the next interval tick. The first call registers
  // this page's meters+tags with the engine; a second quick poll then picks up
  // the values once that scope has been applied.
  if(!_editMode){
    try{ pollLive(); }catch(e){}
    setTimeout(()=>{ if(!_editMode && !window._sldPolling) pollLive(); }, 900);
  }
}

async function sldSwitchPage(pageId){
  if(pageId===_curPageId) return;
  await _loadPage(pageId);
  _renderPageTabs();
}

function _renderPageTabs(){
  const bar=document.getElementById('sldPageTabs');
  if(!bar) return;
  if(_sldPages.length<=1 && !IS_ADMIN){ bar.innerHTML=''; return; }
  bar.innerHTML = _sldPages.map(p=>`
    <button onclick="sldSwitchPage('${p.id}')"
      class="btn ${p.id===_curPageId?'btn-amber':'btn-secondary'} text-xs px-3 py-1.5">
      ${p.name}</button>`).join('') +
    (IS_ADMIN?`<button onclick="sldNewPage()" class="btn btn-secondary text-xs px-2 py-1.5" title="New dashboard page">＋</button>
      <button onclick="sldDuplicatePage()" class="btn btn-secondary text-xs px-2 py-1.5" title="Duplicate this page">⧉</button>
      <button onclick="sldRenamePage()" class="btn btn-secondary text-xs px-2 py-1.5" title="Rename this page">✎</button>
      <button onclick="sldAssignPage()" class="btn btn-secondary text-xs px-2 py-1.5" title="Assign this page to users">👥</button>
      <button onclick="sldOrderPages()" class="btn btn-secondary text-xs px-2 py-1.5" title="Set page order (which page comes first, and per-user sequence)">☰</button>
      <button onclick="sldDeletePage()" class="btn btn-secondary text-xs px-2 py-1.5" title="Delete this page" style="color:#f87171">🗑</button>`:'');
}

async function sldNewPage(){
  const name=prompt('Name for the new dashboard page:','Page '+(_sldPages.length+1));
  if(!name) return;
  const r=await fetch('/api/sld/pages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})}).then(r=>r.json());
  if(r.page){ _sldPages.push(r.page); await sldSwitchPage(r.page.id); }
}

async function sldDuplicatePage(){
  const cur=_sldPages.find(p=>p.id===_curPageId);
  const name=prompt('Name for duplicated dashboard page:', (cur?cur.name:'Page') + ' (Copy)');
  if(!name) return;
  const r=await fetch('/api/sld/pages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})}).then(r=>r.json()).catch(()=>null);
  if(!r || !r.page){ alert('Could not create page.'); return; }
  try{
    const copy = JSON.parse(JSON.stringify(SLD||{title:'Online Load Monitoring',nodes:[]}));
    copy.id = r.page.id;
    const save = await fetch('/api/sld?'+new URLSearchParams({page:r.page.id}),{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(copy)
    });
    if(!save.ok){
      const txt=await save.text().catch(()=> '');
      alert('Page created but layout copy failed (server '+save.status+'). '+txt.slice(0,120));
    }
  }catch(e){
    alert('Page created but layout copy failed: '+e.message);
  }
  _sldPages.push(r.page);
  await sldSwitchPage(r.page.id);
}
async function sldRenamePage(){
  const cur=_sldPages.find(p=>p.id===_curPageId); if(!cur) return;
  const name=prompt('Rename dashboard page:',cur.name);
  if(!name) return;
  await fetch('/api/sld/pages/'+_curPageId,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});
  cur.name=name; _renderPageTabs();
}
async function sldDeletePage(){
  if(_sldPages.length<=1){ alert('Cannot delete the last page.'); return; }
  const cur=_sldPages.find(p=>p.id===_curPageId);
  if(!confirm('Delete dashboard page "'+(cur?cur.name:'')+'"? This cannot be undone.')) return;
  const r=await fetch('/api/sld/pages/'+_curPageId,{method:'DELETE'}).then(r=>r.json());
  if(r.error){ alert(r.error); return; }
  _sldPages=_sldPages.filter(p=>p.id!==_curPageId);
  _curPageId=_sldPages[0].id;
  await _loadPage(_curPageId); _renderPageTabs();
}
async function sldAssignPage(){
  const cur=_sldPages.find(p=>p.id===_curPageId); if(!cur) return;
  let users=[];
  try{ users=await fetch('/api/users').then(r=>r.json()); }catch(e){ alert('Could not load users.'); return; }
  // Only non-admin users need assigning (admins always see every page).
  users=(users||[]).filter(u=>u.role!=='Admin');
  const assigned=new Set(String(cur.assigned_users||'').split(',').map(s=>s.trim()).filter(Boolean));
  let modal=document.getElementById('pageAssignModal');
  if(!modal){ modal=document.createElement('div'); modal.id='pageAssignModal'; document.body.appendChild(modal); }
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:60;display:flex;align-items:center;justify-content:center';
  modal.innerHTML=`
    <div style="background:#ffffff;border:1px solid #dde3ec;border-radius:14px;width:100%;max-width:460px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column;margin:16px">
      <div style="padding:16px 20px;border-bottom:1px solid #dde3ec">
        <div style="color:#0f1729;font-weight:700">Assign Page — ${cur.name}</div>
        <div style="color:#64748b;font-size:.78rem">Only checked users can see this dashboard page. Unchecked viewers won't see it. Use <b>Select all</b> to share with everyone.</div>
      </div>
      <div style="padding:12px 20px;overflow-y:auto;flex:1">
        ${users.length?(
          `<label style="display:flex;align-items:center;gap:8px;color:#334155;font-size:.85rem;margin-bottom:8px;padding-bottom:8px;border-bottom:1px solid #dde3ec">
            <input type="checkbox" id="pa_all" onchange="document.querySelectorAll('.pa_chk').forEach(c=>c.checked=this.checked)"> <b>Select all</b></label>`+
          users.map(u=>`<label style="display:flex;align-items:center;gap:8px;color:#0f1729;font-size:.9rem;padding:6px 0">
            <input type="checkbox" class="pa_chk" value="${u.id}" ${assigned.has(String(u.id))?'checked':''}> ${u.username} <span style="color:#64748b">(${u.role})</span></label>`).join('')
        ):'<div style="color:#64748b">No non-admin users. Create users in User Management first.</div>'}
      </div>
      <div style="padding:14px 20px;border-top:1px solid #dde3ec;display:flex;justify-content:flex-end;gap:10px">
        <button onclick="document.getElementById('pageAssignModal').remove()" class="btn btn-ghost px-4 py-2 text-sm">Cancel</button>
        <button onclick="sldSavePageAssign()" class="btn btn-amber px-4 py-2 text-sm">Save</button>
      </div>
    </div>`;
}
async function sldSavePageAssign(){
  const checked=[...document.querySelectorAll('.pa_chk:checked')].map(c=>c.value);
  await fetch('/api/sld/pages/'+_curPageId,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({assigned_users:checked.join(',')})});
  const cur=_sldPages.find(p=>p.id===_curPageId); if(cur) cur.assigned_users=checked.join(',');
  document.getElementById('pageAssignModal').remove();
  if(typeof toast!=='undefined') toast('Page access updated');
}

/* ── Page order (global tab order + per-user sequence) ────────────── */
let _poData=null, _poScope='global', _poList=[];
async function sldOrderPages(){
  try{ _poData=await fetch('/api/sld/pages/order').then(r=>r.json()); }
  catch(e){ alert('Could not load page order.'); return; }
  _poScope='global';
  _poList=_poOrderFor('global');
  let modal=document.getElementById('pageOrderModal');
  if(!modal){ modal=document.createElement('div'); modal.id='pageOrderModal'; document.body.appendChild(modal); }
  modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:60;display:flex;align-items:center;justify-content:center';
  modal.innerHTML=`
    <div style="background:#ffffff;border:1px solid #dde3ec;border-radius:14px;width:100%;max-width:460px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column;margin:16px">
      <div style="padding:16px 20px;border-bottom:1px solid #dde3ec">
        <div style="color:#0f1729;font-weight:700">Page Order</div>
        <div style="color:#64748b;font-size:.78rem">Use ↑ / ↓ to set which page comes first. <b>All users</b> sets the default tab order. Pick a user to give them their own sequence — their <b>first page also opens when they log in</b>.</div>
      </div>
      <div style="padding:12px 20px;border-bottom:1px solid #dde3ec;display:flex;gap:10px;align-items:center">
        <label style="color:#334155;font-size:.82rem;white-space:nowrap">Order for:</label>
        <select id="po_scope" onchange="sldOrderScope(this.value)" style="flex:1;padding:6px 8px;border:1px solid #dde3ec;border-radius:8px;color:#0f1729;background:#fff;font-size:.85rem">
          <option value="global">All users (default order)</option>
          ${(_poData.users||[]).map(u=>`<option value="${u.id}">${u.username} (${u.role})</option>`).join('')}
        </select>
      </div>
      <div id="po_list" style="padding:12px 20px;overflow-y:auto;flex:1"></div>
      <div style="padding:14px 20px;border-top:1px solid #dde3ec;display:flex;justify-content:flex-end;gap:10px">
        <button onclick="document.getElementById('pageOrderModal').remove()" class="btn btn-ghost px-4 py-2 text-sm">Cancel</button>
        <button onclick="sldOrderSave()" class="btn btn-amber px-4 py-2 text-sm">Save</button>
      </div>
    </div>`;
  _poRender();
}
function _poVisiblePages(uid){
  // Same rule as the server: admins see everything; a viewer sees only pages
  // whose assigned_users lists them.
  const u=(_poData.users||[]).find(x=>String(x.id)===String(uid));
  const all=_poData.pages||[];
  if(!u || u.role==='Admin') return all.slice();
  const want=String(uid);
  return all.filter(p=>String(p.assigned_users||'').split(',').map(s=>s.trim()).includes(want));
}
function _poOrderFor(scope){
  if(scope==='global') return (_poData.pages||[]).map(p=>p.id);
  const vis=_poVisiblePages(scope);
  const raw=(_poData.user_orders||{})[String(scope)];
  const seq=Array.isArray(raw)?raw.map(String):String(raw||'').split(',');
  const rank={}; seq.forEach((id,i)=>{ if(id && !(id in rank)) rank[id]=i; });
  // sequenced pages first (in sequence order), the rest keep global order after
  return vis.map(p=>p.id).sort((a,b)=>(a in rank?rank[a]:1e9)-(b in rank?rank[b]:1e9));
}
function sldOrderScope(v){
  _poScope=v;
  _poList=_poOrderFor(v);
  _poRender();
}
function _poMove(i,dir){
  const j=i+dir; if(j<0||j>=_poList.length) return;
  const t=_poList[i]; _poList[i]=_poList[j]; _poList[j]=t;
  _poRender();
}
function _poRender(){
  const el=document.getElementById('po_list'); if(!el) return;
  const name=id=>{const p=(_poData.pages||[]).find(x=>x.id===id); return p?p.name:id;};
  if(!_poList.length){ el.innerHTML='<div style="color:#64748b;font-size:.85rem">No pages visible for this selection.</div>'; return; }
  el.innerHTML=_poList.map((id,i)=>`
    <div style="display:flex;align-items:center;gap:10px;padding:7px 10px;border:1px solid #dde3ec;border-radius:8px;margin-bottom:6px;background:#f8fafc">
      <span style="color:#94a3b8;font-size:.78rem;width:18px;text-align:right">${i+1}</span>
      <span style="flex:1;color:#0f1729;font-size:.88rem">${name(id)}</span>
      <button class="btn btn-secondary text-xs px-2 py-1" ${i===0?'disabled':''} onclick="_poMove(${i},-1)" title="Move up">↑</button>
      <button class="btn btn-secondary text-xs px-2 py-1" ${i===_poList.length-1?'disabled':''} onclick="_poMove(${i},1)" title="Move down">↓</button>
    </div>`).join('');
}
async function sldOrderSave(){
  const body={ids:_poList};
  if(_poScope!=='global') body.user_id=_poScope;
  try{
    const r=await fetch('/api/sld/pages/order',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(r=>r.json());
    if(r.error){ alert(r.error); return; }
    // refresh this user's own tab list too (their default page may have changed)
    const pr=await fetch('/api/sld/pages').then(r=>r.json()).catch(()=>null);
    if(pr){ _sldPages=pr.pages||[]; _sldDefaultPage=pr.default_page||''; }
    _renderPageTabs();
    document.getElementById('pageOrderModal').remove();
    if(typeof toast!=='undefined') toast('Page order saved');
  }catch(e){ alert('Could not save order: '+e.message); }
}

/* ── Render all nodes ────────────────────────────────────────────── */
function renderAll(){
  const cv = document.getElementById('sldCanvas');
  // Apply the saved page/canvas background color (admin-set, shared for all).
  if(SLD.bg){ cv.style.background = SLD.bg; }
  // Remove existing node elements (keep #sldEmpty)
  [...cv.querySelectorAll('.sld-node')].forEach(n=>n.remove());
  let inner = document.getElementById('sldInner');
  if(!inner){
    inner = document.createElement('div');
    inner.id = 'sldInner';
    inner.style.cssText = 'position:absolute;top:0;left:0;transform-origin:0 0;';
    cv.appendChild(inner);
  }
  [...inner.querySelectorAll('.sld-node')].forEach(n=>n.remove());
  document.getElementById('sldEmpty').style.display = SLD.nodes.length ? 'none' : 'flex';

  SLD.nodes.forEach((node, idx)=>{
    const el = document.createElement('div');
    el.className = 'sld-node' + (_selNode && _selNode.id===node.id ? ' sld-selected' : '');
    el.dataset.id = node.id;
    el.style.cssText = `position:absolute;left:${node.x}px;top:${node.y}px;z-index:${idx+1};`+
      (_editMode?'cursor:move;':'cursor:default;');
    el.innerHTML = renderNode(node);
    _applyNodeStyle(el, node);
    if(_editMode){
      el.onmousedown = e=>startDrag(e, node);
      el.onclick     = e=>{ e.stopPropagation(); _selectNode(node); };
      el.ondblclick  = ()=>openEditor(node);
    } else {
      // VIEW mode: nodes are display-only — no hover tooltip, and clicking a
      // node does NOT navigate to the meter page.
    }
    inner.appendChild(el);
  });
  // After nodes are laid out, fit the whole diagram to the screen (view mode)
  // or apply the manual zoom (edit mode).
  sldApplyPageSize();
  applyFit();
  sldRefreshSelection();
}

/* Auto-fit: scale the diagram so the entire thing fits inside the canvas with
   no scrollbars. Active in VIEW mode (and when _autoFit is on). In edit mode we
   respect the manual zoom so dragging stays predictable. */
let _autoFit = true;
function applyFit(){
  const cv = document.getElementById('sldCanvas');
  const inner = document.getElementById('sldInner');
  if(!cv || !inner) return;

  if(_editMode || !_autoFit){
    // Manual zoom (edit mode): allow scrolling, honour _sldZoom.
    cv.style.overflow = 'auto';
    inner.style.transform = `scale(${_sldZoom})`;
    return;
  }

  // Compute the bounding box of all nodes.
  if(!SLD.nodes.length){ inner.style.transform='scale(1)'; cv.style.overflow='hidden'; return; }
  let maxX=0, maxY=0;
  inner.querySelectorAll('.sld-node').forEach(el=>{
    const x=parseFloat(el.style.left)||0, y=parseFloat(el.style.top)||0;
    maxX=Math.max(maxX, x+(el.offsetWidth||120));
    maxY=Math.max(maxY, y+(el.offsetHeight||80));
  });
  const pad=24;
  const contentW=maxX+pad, contentH=maxY+pad;
  const availW=cv.clientWidth||1000, availH=cv.clientHeight||600;
  // Scale to fit both dimensions; never upscale past 1 so it doesn't look huge.
  let scale=Math.min(availW/contentW, availH/contentH, 1);
  if(!isFinite(scale) || scale<=0) scale=1;   // guard against bad measurements
  // Phone portrait: cards/text ko bohat chhota na karo. Ek readable minimum
  // scale rakho; agar us se diagram fit nahi hota to scroll allow karo
  // (auto-shrink ki jagah readable + scroll). Desktop/landscape unchanged.
  const pp = document.documentElement.classList.contains('phone-portrait');
  if(pp){
    const MIN_PP_SCALE = 0.55;
    if(scale < MIN_PP_SCALE) scale = MIN_PP_SCALE;
  }
  const fits = (contentW*scale <= availW+1) && (contentH*scale <= availH+1);
  cv.style.overflow = (pp && !fits) ? 'auto' : 'hidden';
  inner.style.transformOrigin='0 0';
  // In phone portrait centre the scaled diagram so the empty space is even
  // (top was flush, bottom looked blank). Desktop/landscape keep top-left.
  const offX = (pp && !fits) ? 0 : (pp ? Math.max(0, (availW - contentW*scale) / 2) : 0);
  const offY = (pp && !fits) ? 0 : (pp ? Math.max(0, (availH - contentH*scale) / 2) : 0);
  inner.style.transform = `translate(${offX}px,${offY}px) scale(${scale})`;
  const lbl=document.getElementById('sldZoomLbl');
  if(lbl) lbl.textContent='Fit '+Math.round(scale*100)+'%';
}

// Re-fit whenever the window/screen size changes (responsive to client screen).
window.addEventListener('resize', ()=>{ if(!_editMode) applyFit(); });
// base.html toggles `html.phone-portrait` on rotate/desktop-site phones;
// re-fit so centering and scale follow the actual portrait state.
window.sldRefit = ()=>{ if(!_editMode) applyFit(); };

/* Single-click selects a node (for Duplicate / Align); double-click edits */
function _selectNode(node, additive=false){
  if(!node) return;
  if(additive){
    if(_selIds.has(node.id)) _selIds.delete(node.id);
    else _selIds.add(node.id);
    _selNode = _selIds.has(node.id) ? node : (SLD.nodes.find(n=>_selIds.has(n.id)) || null);
  } else {
    _selIds = new Set([node.id]);
    _selNode = node;
  }
  sldRefreshSelection();
}
function sldRefreshSelection(){
  const ids = (typeof _selIds !== 'undefined' && _selIds) ? _selIds : null;
  document.querySelectorAll('.sld-node').forEach(el=>{
    el.classList.toggle('sld-selected', !!(ids && ids.has(el.dataset.id)));
  });
}
function sldClearSelection(){
  _selIds = new Set(); _selNode=null; sldRefreshSelection();
}

/* Universal appearance overrides applied to ANY node after it renders, so every
   node type supports: background, border colour/width, width, height, text/value
   colour, label colour and font size — without rewriting each render branch. */
function _applyNodeStyle(el, node){
  const root = el.firstElementChild;
  if(!root) return;
  const s = root.style;
  if(node.bg)            s.background = node.bg;
  if(node.bw != null){   s.borderWidth = node.bw + 'px'; s.borderStyle = (node.bw > 0 ? 'solid' : 'none');
                         if(node.border) s.borderColor = node.border; }
  else if(node.border){  s.borderColor = node.border;
                         if(!parseFloat(getComputedStyle(root).borderWidth)){ s.borderWidth = '1px'; s.borderStyle = 'solid'; } }
  if(node.w){            s.width = node.w + 'px'; s.minWidth = node.w + 'px'; }
  if(node.h){            s.height = node.h + 'px'; }
  const vals = el.querySelectorAll('.sld-val,.sld-formula,.sld-value');
  if(node.textColor){    if(vals.length) vals.forEach(x => x.style.color = node.textColor);
                         else s.color = node.textColor; }
  if(node.fontSize){     if(vals.length) vals.forEach(x => x.style.fontSize = node.fontSize + 'px');
                         else s.fontSize = node.fontSize + 'px'; }
  if(node.labelColor)    el.querySelectorAll('.sld-lbl').forEach(x => x.style.color = node.labelColor);
}

/* Absolute position CSS for value/unit overlays (pos: top/bottom/left/right). */
function _sldPosCss(pos, dx, dy){
  dx=Number(dx||0); dy=Number(dy||0);
  let st='position:absolute;white-space:nowrap;pointer-events:none;';
  if(pos==='top')        st+=`left:calc(50% + ${dx}px);bottom:calc(100% + ${2-dy}px);transform:translateX(-50%);`;
  else if(pos==='left')  st+=`right:calc(100% + ${4-dx}px);top:calc(50% + ${dy}px);transform:translateY(-50%);`;
  else if(pos==='right') st+=`left:calc(100% + ${4+dx}px);top:calc(50% + ${dy}px);transform:translateY(-50%);`;
  else if(pos==='below') st+=`left:calc(50% + ${dx}px);top:calc(100% + ${2+dy}px);transform:translateX(-50%);`;
  else                   st+=`left:calc(50% + ${dx}px);top:calc(100% + ${2+dy}px);transform:translateX(-50%);`;
  return st;
}

function renderNode(node){
  const scale = node.scale || 1;
  const sc = `transform:scale(${scale});transform-origin:top left;`;
  if(node.type==='label'){
    return `<div style="color:${node.color||'#0f1729'};font-size:${node.size||14}px;font-weight:${node.bold?'700':'400'};white-space:nowrap;${sc}">${node.text||'Label'}</div>`;
  }
  if(node.type==='busbar'){
    return `<div style="width:${node.width||300}px;height:${node.thick||4}px;background:${node.color||'#64748b'};border-radius:2px"></div>`;
  }
  if(node.type==='connector'){
    const vertical = node.vertical;
    return vertical
      ? `<div style="width:${node.thick||3}px;height:${node.length||60}px;background:${node.color||'#475569'}"></div>`
      : `<div style="height:${node.thick||3}px;width:${node.length||60}px;background:${node.color||'#475569'}"></div>`;
  }
  if(node.type==='wire'){
    // A power wire that energizes (colour + animated current flow) when its
    // bound meter is online. The flow overlay is a repeating dashed gradient
    // moved with a GPU transform animation (bulletproof in real browsers —
    // keyframes are also JS-injected so a stale stylesheet can't kill it).
    const vertical=node.vertical;
    const len=node.length||120, th=Math.max(2,node.thick||3);
    const off=node.offColor||'#475569';
    const dev=node.device_id||'';
    const spd=node.flowSpeed||2;
    const grad=`repeating-linear-gradient(${vertical?'0deg':'90deg'},transparent 0,transparent 6px,rgba(255,255,255,.55) 6px,rgba(255,255,255,.55) 12px)`;
    const flowCss=node.flow!==false
      ? `width:${vertical?'100%':'calc(100% + 24px)'};height:${vertical?'calc(100% + 24px)':'100%'};background-image:${grad};`
      : `width:100%;height:100%;`;
    const animCss=node.flow!==false
      ? `animation:sldFlow${vertical?'Y':'X'} ${spd}s linear infinite;--sld-flow-dur:${spd}s;`
      : '';
    const wcss=vertical
      ? `width:${th}px;height:${len}px;`
      : `height:${th}px;width:${len}px;`;
    return `<div class="sld-wire" data-dev="${dev}" data-on="${node.onColor||'#047857'}" data-off="${off}"
              data-flow="${node.flow!==false?1:0}" data-spd="${spd}" data-vert="${vertical?1:0}"
              style="position:relative;${wcss}background:${off};border-radius:2px;overflow:hidden;${sc}">
              <div class="sld-wire-flow" style="position:absolute;top:0;left:0;${flowCss}${animCss}opacity:0;
                   will-change:transform;"></div>
            </div>`;
  }
  if(node.type==='breaker'){
    const dev=_devices.find(d=>String(d.id)===String(node.device_id));
    const _bound = !!(node.device_id);
    return `
      <div style="text-align:center;${sc}">
        <div class="sld-breaker" data-dev="${node.device_id||''}"
             style="width:26px;height:26px;border:2px solid #64748b;border-radius:4px;margin:0 auto;display:flex;align-items:center;justify-content:center;background:#dde3ec">
          <span class="sld-breaker-state" style="color:${_bound?'#047857':'#64748b'};font-size:11px;font-weight:700">${_bound?'ON':'--'}</span>
        </div>
        ${node.label?`<div style="color:#64748b;font-size:9px;margin-top:2px">${node.label}</div>`:''}
      </div>`;
  }
  if(node.type==='source'){
    const dev=_devices.find(d=>String(d.id)===String(node.device_id));
    const nm=node.title||(dev?dev.name:'Source');
    const _cbw = (node.cardBw!=null && node.cardBw!=='') ? Number(node.cardBw) : 0;
    // Fixed width: value/title badalne se node ka size na badle (ellipsis).
    const _cw = (node.cardW!=null && node.cardW!=='') ? Number(node.cardW) : 96;
    const bgS = `position:relative;width:${_cw}px;overflow:hidden;` + (node.bg ? `background:${node.bg};` : '')
              + `border-radius:${node.cardRadius!=null?Number(node.cardRadius):10}px;padding:6px;box-sizing:border-box;`
              + (_cbw>0 ? `border:${_cbw}px solid ${node.cardBorder||'#cbd5e1'};` : '');
    const _ell = 'max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
    return `
      <div style="text-align:center;${bgS}${sc}">
        <div style="width:${node.iconBox||48}px;height:${node.iconBox||48}px;border:${node.bw!=null?node.bw:2}px solid ${node.color||'#1d4ed8'};border-radius:50%;margin:0 auto;display:flex;align-items:center;justify-content:center;background:${node.iconBg||'#f8fafc'}">
          <span style="font-size:${node.iconSize||20}px;color:${node.iconColor||'inherit'}">${node.icon||'⚡'}</span>
        </div>
        <div style="color:${node.titleColor||'#0f1729'};font-size:${node.titleSize||10}px;font-weight:${node.titleBold===false?400:600};margin-top:3px;${_ell}" title="${nm}">${nm}</div>
        <div class="sld-val" data-dev="${node.device_id||''}" data-devs="${(node.device_ids||[]).join(',')}" data-field="${node.field||'kW'}" data-unit="${(node.unitPos&&node.unitPos!=='inline')?'':_sldUnit(node.field||'kW')}" data-decimals="${node.valDecimals ?? 'auto'}"
             style="color:${node.valColor||'#b45309'};font-family:monospace;font-size:${node.valSize||13}px;font-weight:700;${_ell}">--</div>
        ${(node.field && node.unitPos && node.unitPos!=='inline')
          ? `<span class="sld-unit" style="color:${node.unitColor||node.valColor||'#b45309'};font-family:monospace;font-size:${Number(node.unitSize||10)}px;font-weight:600;z-index:2;${_sldPosCss(node.unitPos, node.unitDx, node.unitDy)}">${_sldUnit(node.field)}</span>` : ''}
      </div>`;
  }
  if(node.type==='summary'){
    const _bw=(node.bw!=null&&node.bw!=='')?node.bw:1;
    return `
      <div style="min-width:${(node.w||180)}px;background:${node.bg||node.color||'#eef2f7'};border:${_bw}px solid ${node.border||'#cbd5e1'};border-radius:6px;padding:8px 14px;text-align:center;${sc}">
        <div class="sld-lbl" style="color:${node.labelColor||'#334155'};font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px">${node.label||'Summary'}</div>
        <div class="sld-val" data-field="${node.field||'kW'}" data-src="summary" style="color:${node.valColor||'#b45309'};font-family:monospace;font-size:${node.vsize||24}px;font-weight:700;margin-top:2px">--</div>
        <div style="color:${node.textColor&&node.textColor!=='#ffffff'?node.textColor:'#64748b'};font-size:10px">${node.unit||'kW'}</div>
      </div>`;
  }
  if(node.type==='kpi'){
    const dev=_devices.find(d=>String(d.id)===String(node.device_id));
    const lbl=node.label||(dev?dev.name:'Value');
    const _bw=(node.bw!=null&&node.bw!=='')?node.bw:1;
    return `
      <div style="min-width:130px;background:${node.bg||node.color||'#f8fafc'};border:${_bw}px solid ${node.border||'#cbd5e1'};border-radius:6px;padding:8px 14px;text-align:center;${sc}">
        <div class="sld-lbl" style="color:${node.labelColor||'#64748b'};font-size:10px;font-weight:600;text-transform:uppercase">${lbl}</div>
        <div class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:${node.valColor||'#047857'};font-family:monospace;font-size:${node.vsize||22}px;font-weight:700;margin-top:1px">--</div>
        <div style="color:${node.textColor&&node.textColor!=='#ffffff'?node.textColor:'#64748b'};font-size:9px">${node.unit||node.field||''}</div>
      </div>`;
  }
  if(node.type==='lamp'){
    return `
      <div style="text-align:center;${sc}">
        <div class="sld-lamp" data-dev="${node.device_id||''}"
             data-on="${node.onColor||'#047857'}" data-off="${node.offColor||'#475569'}"
             style="width:22px;height:22px;border-radius:50%;margin:0 auto;background:${node.offColor||'#475569'};box-shadow:0 0 6px rgba(0,0,0,.4)"></div>
        ${node.label?`<div style="color:#cbd5e1;font-size:10px;margin-top:2px">${node.label}</div>`:''}
      </div>`;
  }
  if(node.type==='formula'){
    // Departments Detail page ke stat-cell jaisa professional KPI:
    // left accent bar + bara mono value + chhota uppercase label (sab centered).
    const acc = node.accent || node.color || '#f59e0b';
    const w = node.w ? `width:${parseInt(node.w)}px;` : 'min-width:170px;';
    const h = node.h ? `min-height:${parseInt(node.h)}px;` : '';
    // Accent line sirf un cards par jo explicitly chahte hain (top KPI);
    // neeche wale value cards plain hain.
    const accentBar = node.accent
      ? `<div style="position:absolute;left:0;top:0;bottom:0;width:3px;background:${acc}"></div>`
      : '';
    return `
      <div style="position:relative;${w}${h}background:linear-gradient(160deg,#ffffff,#f8fafc);
                  border:1px solid #dde3ec;border-radius:12px;padding:14px 18px;
                  overflow:hidden;text-align:center;box-sizing:border-box;${sc}">
        ${accentBar}
        <div class="sld-formula" data-expr="${encodeURIComponent(node.expr||'')}" data-dec="${node.decimals ?? 1}"
             style="color:${acc};font-family:'JetBrains Mono',monospace;font-size:${node.vsize||22}px;
                    font-weight:800;line-height:1;white-space:nowrap">--</div>
        <div class="sld-lbl" style="color:#64748b;font-size:10.5px;font-weight:600;
             text-transform:uppercase;letter-spacing:.1em;margin-top:6px">${node.label||'Formula'}</div>
      </div>`;
  }
  if(node.type==='image'){
    if(!node.src){
      return `<div style="width:${node.w||120}px;height:${node.h||80}px;border:1px dashed #475569;border-radius:6px;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:10px;${sc}">No image</div>`;
    }
    const w = (parseFloat(node.w)>0) ? parseFloat(node.w) : 160;
    const h = (parseFloat(node.h)>0) ? parseFloat(node.h) : 120;
    // Use a background-image on a concretely-sized div — far more robust than an
    // <img> tag (no height:auto collapse, no inline-load quirks). The image is
    // always shown, scaled to fit (contain) inside the box.
    const safeSrc = String(node.src).replace(/'/g, "%27");
    return `<div style="width:${w}px;height:${h}px;background-image:url('${safeSrc}');background-size:contain;background-repeat:no-repeat;background-position:center;border-radius:6px;${sc}"></div>`;
  }
  if(node.type==='shape'){
    const w=node.w||140,h=node.h||90,fill=node.fill||'#eef2f7',
          bd=node.border||'#cbd5e1',bw=(node.bw==null?1:node.bw),rad=node.radius||8,op=(node.opacity==null?1:node.opacity);
    if(node.shape==='ellipse')
      return `<div style="width:${w}px;height:${h}px;background:${fill};border:${bw}px solid ${bd};border-radius:50%;opacity:${op};${sc}"></div>`;
    if(node.shape==='triangle')
      return `<div style="width:0;height:0;border-left:${w/2}px solid transparent;border-right:${w/2}px solid transparent;border-bottom:${h}px solid ${fill};opacity:${op};${sc}"></div>`;
    if(node.shape==='line')
      return `<div style="width:${w}px;height:${Math.max(bw,2)}px;background:${fill};opacity:${op};${sc}"></div>`;
    return `<div style="width:${w}px;height:${h}px;background:${fill};border:${bw}px solid ${bd};border-radius:${rad}px;opacity:${op};${sc}"></div>`;
  }
  if(node.type==='symbol'){
    const symKey = node.symbol || 'transformer';
    const symObj=SLD_SYMBOLS[symKey]||SLD_SYMBOLS.transformer;
    const svg=symObj.svg(node.color||'#0e7490');
    const valPos = node.valPos || 'bottom';
    const vdx = Number(node.valDx||0), vdy = Number(node.valDy||0);
    const vColor = node.valColor || '#b45309';
    const vSize = Number(node.valSize || 12);
    let vStyle = `color:${vColor};font-family:monospace;font-size:${vSize}px;font-weight:700;position:absolute;white-space:nowrap;pointer-events:none;z-index:2;`;
    if(valPos==='top') vStyle += `left:calc(50% + ${vdx}px);bottom:calc(100% + ${2-vdy}px);transform:translateX(-50%);`;
    else if(valPos==='left') vStyle += `right:calc(100% + ${4-vdx}px);top:calc(50% + ${vdy}px);transform:translateY(-50%);`;
    else if(valPos==='right') vStyle += `left:calc(100% + ${4+vdx}px);top:calc(50% + ${vdy}px);transform:translateY(-50%);`;
    else vStyle += `left:calc(50% + ${vdx}px);top:calc(100% + ${2+vdy}px);transform:translateX(-50%);`; // bottom
    return `
      <div style="text-align:center;position:relative;display:inline-block;${sc}">
        <span class="sld-sym-icon" data-sym="${symKey}" data-sym-on="${node.symbolOn||''}" data-sym-off="${node.symbolOff||''}" data-dev="${node.device_id||''}" data-devs="${(node.device_ids||[]).join(',')}" data-color="${node.color||'#0e7490'}">${svg}</span>
        ${node.label?`<div style="color:#cbd5e1;font-size:10px;font-weight:600;margin-top:1px;white-space:nowrap">${node.label}</div>`:''}
        ${(node.device_id && node.field)?`<div class="sld-val" data-dev="${node.device_id}" data-devs="${(node.device_ids||[]).join(',')}" data-field="${node.field}" data-unit="${(node.unitPos&&node.unitPos!=='inline')?'':_sldUnit(node.field)}" data-decimals="${node.valDecimals ?? 'auto'}"
             style="${vStyle}">--</div>`:''}
        ${(node.device_id && node.field && node.unitPos && node.unitPos!=='inline')
          ? `<span class="sld-unit" style="color:${node.unitColor||node.valColor||'#b45309'};font-family:monospace;font-size:${Number(node.unitSize||10)}px;font-weight:600;z-index:2;${_sldPosCss(node.unitPos, node.unitDx, node.unitDy)}">${_sldUnit(node.field)}</span>` : ''}
      </div>`;
  }
  if(node.type==='gauge'){
    const lbl=node.label||'Gauge';
    return `
      <div style="width:140px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;text-align:center;${sc}">
        <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:4px">${lbl}</div>
        <svg viewBox="0 0 100 60" style="width:100%;height:70px">
          <path d="M10,55 A40,40 0 0,1 90,55" fill="none" stroke="#dde3ec" stroke-width="9" stroke-linecap="round"/>
          <path class="sld-gauge-arc" d="M10,55 A40,40 0 0,1 90,55" fill="none" stroke="${node.color||'#b45309'}" stroke-width="9" stroke-linecap="round"
                stroke-dasharray="126" stroke-dashoffset="126"
                data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
                data-min="${node.min||0}" data-max="${node.max||1000}"/>
        </svg>
        <div class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:${node.color||'#b45309'};font-family:monospace;font-size:18px;font-weight:700;margin-top:-6px">--</div>
        <div style="color:#64748b;font-size:9px">${node.unit||node.field||''}</div>
      </div>`;
  }
  if(node.type==='bar'){
    const lbl=node.label||'Realtime';
    return `
      <div style="width:150px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;${sc}">
        <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:6px">${lbl}</div>
        <div style="height:14px;background:#dde3ec;border-radius:7px;overflow:hidden">
          <div class="sld-bar-fill" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
               data-min="${node.min||0}" data-max="${node.max||1000}"
               style="height:100%;width:0%;background:linear-gradient(90deg,${node.color||'#0e7490'},${node.color||'#0e7490'}aa);transition:width .5s"></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:5px">
          <span class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
                style="color:${node.color||'#0e7490'};font-family:monospace;font-size:15px;font-weight:700">--</span>
          <span style="color:#64748b;font-size:9px;align-self:flex-end">${node.unit||node.field||''}</span>
        </div>
      </div>`;
  }
  if(node.type==='donut'){
    const lbl=node.label||'Donut';
    return `
      <div style="width:130px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;text-align:center;${sc}">
        <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:4px">${lbl}</div>
        <svg viewBox="0 0 60 60" style="width:80px;height:80px">
          <circle cx="30" cy="30" r="24" fill="none" stroke="#dde3ec" stroke-width="7"/>
          <circle class="sld-donut-arc" cx="30" cy="30" r="24" fill="none" stroke="${node.color||'#6d28d9'}" stroke-width="7"
                  stroke-linecap="round" transform="rotate(-90 30 30)"
                  stroke-dasharray="151" stroke-dashoffset="151"
                  data-dev="${node.device_id||''}" data-field="${node.field||'PF'}"
                  data-min="${node.min||0}" data-max="${node.max||1}"/>
        </svg>
        <div class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'PF'}"
             style="color:${node.color||'#6d28d9'};font-family:monospace;font-size:16px;font-weight:700;margin-top:-52px;margin-bottom:30px">--</div>
        <div style="color:#64748b;font-size:9px">${node.unit||node.field||''}</div>
      </div>`;
  }
  if(node.type==='trend'){
    const lbl=node.label||'Trend';
    return `
      <div style="width:200px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;${sc}">
        <div style="display:flex;justify-content:space-between;margin-bottom:4px">
          <span style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase">${lbl}</span>
          <span class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
                style="color:${node.color||'#047857'};font-family:monospace;font-size:13px;font-weight:700">--</span>
        </div>
        <svg class="sld-spark" viewBox="0 0 180 50" preserveAspectRatio="none" style="width:100%;height:50px"
             data-dev="${node.device_id||''}" data-field="${node.field||'kW'}" data-color="${node.color||'#047857'}">
          <polyline fill="none" stroke="${node.color||'#047857'}" stroke-width="2" points=""></polyline>
        </svg>
      </div>`;
  }
  if(node.type==='input'){
    const canWrite=(typeof CAN_WRITE!=='undefined'&&CAN_WRITE)&&node.device_id&&node.tag&&!_editMode;
    if(node.control==='toggle'){
      const on=String(node.value)==='1'||node.value===true;
      return `
        <div style="width:150px;background:${node.color||'#f8fafc'};border:1px solid #cbd5e1;border-radius:8px;padding:10px;${sc}">
          <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:6px">${node.label||'Control'}</div>
          <button data-id="${node.id}" ${canWrite?`onclick="sldWriteToggle('${node.id}')"`:'disabled'}
            style="width:100%;padding:6px;border-radius:6px;border:1px solid ${on?'#16a34a':'#64748b'};
                   background:${on?'#16a34a':'#64748b'};color:#fff;font-weight:700;font-size:13px;cursor:${canWrite?'pointer':'default'}">
            ${on?'● ON':'○ OFF'}</button>
        </div>`;
    }
    return `
      <div style="width:150px;background:${node.color||'#f8fafc'};border:1px solid #cbd5e1;border-radius:8px;padding:10px;${sc}">
        <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:5px">${node.label||'Input'}</div>
        <div style="display:flex;align-items:center;gap:4px">
          <input class="sld-input-field" data-id="${node.id}" value="${node.value||'0'}"
                 ${_editMode?'disabled':'onchange="sldInputChange(this)"'}
                 style="flex:1;background:#dde3ec;border:1px solid #cbd5e1;border-radius:4px;color:${node.valColor||'#b45309'};font-family:monospace;font-size:15px;font-weight:700;padding:3px 6px;width:100%">
          ${canWrite?`<button onclick="sldWriteValue('${node.id}')" title="Write to device"
              style="background:#b45309;border:none;border-radius:4px;color:#ffffff;font-weight:700;font-size:11px;padding:3px 8px;cursor:pointer">Set</button>`:''}
          <span style="color:#64748b;font-size:9px">${node.unit||''}</span>
        </div>
      </div>`;
  }
  // ── 3D Tank (vertical liquid level cylinder) ──────────────────────
  if(node.type==='tank'){
    const c=node.color||'#0e7490';
    const lbl=node.label||(_devices.find(d=>String(d.id)===String(node.device_id))||{}).name||'Tank';
    return `
      <div style="text-align:center;${sc}">
        <div class="sld-lbl" style="color:#64748b;font-size:10px;font-weight:600;text-transform:uppercase;margin-bottom:4px">${lbl}</div>
        <svg width="64" height="120" viewBox="0 0 64 120">
          <defs>
            <linearGradient id="tg${node.id}" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="${c}" stop-opacity="0.55"/>
              <stop offset="0.5" stop-color="${c}" stop-opacity="1"/>
              <stop offset="1" stop-color="${c}" stop-opacity="0.55"/>
            </linearGradient>
            <linearGradient id="tgl${node.id}" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="#dde3ec"/><stop offset="0.5" stop-color="#334155"/><stop offset="1" stop-color="#dde3ec"/>
            </linearGradient>
          </defs>
          <rect x="10" y="8" width="44" height="104" rx="10" fill="url(#tgl${node.id})" stroke="#475569" stroke-width="1.5"/>
          <rect class="sld-tank-fill" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
                data-min="${node.min!=null?node.min:0}" data-max="${node.max!=null?node.max:1000}"
                x="12" y="60" width="40" height="50" rx="8" fill="url(#tg${node.id})"/>
          <ellipse cx="32" cy="8" rx="22" ry="5" fill="#475569"/>
        </svg>
        <div class="sld-tank-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:${c};font-family:monospace;font-size:13px;font-weight:700;margin-top:2px">--<span style="color:#64748b;font-size:9px"> ${node.unit||''}</span></div>
      </div>`;
  }
  // ── 3D LED segment display ────────────────────────────────────────
  if(node.type==='led'){
    const c=node.color||'#0e7490';
    const lbl=node.label||(_devices.find(d=>String(d.id)===String(node.device_id))||{}).name||'';
    return `
      <div style="display:inline-block;background:linear-gradient(145deg,#eef2f7,#e4e9f0);border:1px solid #cbd5e1;border-radius:10px;padding:8px 12px;box-shadow:inset 0 1px 3px rgba(15,23,41,.12),0 1px 2px rgba(15,23,41,.06);${sc}">
        ${lbl?`<div class="sld-lbl" style="color:#64748b;font-size:9px;font-weight:600;text-transform:uppercase;margin-bottom:3px;text-align:center">${lbl}</div>`:''}
        <div class="sld-led-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:${c};font-family:'Courier New',monospace;font-size:${node.vsize||26}px;font-weight:700;letter-spacing:2px;text-shadow:0 0 8px ${c},0 0 16px ${c}88;text-align:center">----</div>
        ${node.unit?`<div style="color:#64748b;font-size:9px;text-align:center;margin-top:2px">${node.unit}</div>`:''}
      </div>`;
  }
  // ── 3D glossy card tile ───────────────────────────────────────────
  if(node.type==='card3d'){
    const c=node.color||'#1d4ed8';
    const lbl=node.label||(_devices.find(d=>String(d.id)===String(node.device_id))||{}).name||'Metric';
    return `
      <div style="width:${node.w||150}px;border-radius:14px;padding:14px 16px;position:relative;overflow:hidden;
                  background:linear-gradient(145deg,${c},${c}cc);
                  box-shadow:0 8px 20px ${c}55,inset 0 1px 0 rgba(255,255,255,.35);${sc}">
        <div style="position:absolute;top:-30px;right:-20px;width:90px;height:90px;border-radius:50%;background:rgba(255,255,255,.12)"></div>
        <div class="sld-lbl" style="color:rgba(255,255,255,.85);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px">${lbl}</div>
        <div class="sld-card3d-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:#fff;font-size:${node.vsize||28}px;font-weight:800;margin-top:6px;text-shadow:0 2px 4px rgba(0,0,0,.3)">--</div>
        <div style="color:rgba(255,255,255,.8);font-size:11px;font-weight:600">${node.unit||''}</div>
      </div>`;
  }

  // meter box
  const dev = _devices.find(d=>String(d.id)===String(node.device_id));
  const name = node.title || (dev?dev.name:'Meter');
  const _bw = (node.bw!=null && node.bw!=='') ? node.bw : 1;
  const _bd = node.border || '#cbd5e1';
  const _lblC = node.labelColor || '#64748b';
  const _fs = node.fontSize || node.vsize || 18;
  const _w = node.w ? `width:${parseInt(node.w)}px;` : `min-width:${120}px;`;
  const _h = node.h ? `min-height:${parseInt(node.h)}px;` : '';
  return `
    <div style="${_w}${_h}background:${node.bg||'#f8fafc'};border:${_bw}px solid ${_bd};border-radius:6px;overflow:hidden;${sc}">
      <div style="background:${node.headColor||'#eef2f7'};padding:3px 8px;text-align:center">
        <span style="color:${node.textColor&&node.textColor!=='#ffffff'?node.textColor:'#0f1729'};font-size:11px;font-weight:600">${name}</span>
      </div>
      <div style="padding:6px 8px;text-align:center">
        <div class="sld-val" data-dev="${node.device_id||''}" data-field="${node.field||'kW'}"
             style="color:${node.valColor||'#b45309'};font-family:monospace;font-size:${_fs}px;font-weight:700">--</div>
        <div style="color:${_lblC};font-size:9px">${node.field||'kW'}</div>
      </div>
      <div class="sld-status" data-dev="${node.device_id||''}"
           style="height:4px;background:#475569"></div>
    </div>`;
}

/* ── Live data polling ───────────────────────────────────────────── */
async function pollLive(){
  // Only poll the meters that are actually on the CURRENTLY OPEN dashboard
  // page. Collect device ids AND the specific tag/field each node shows, so the
  // server reads only those tags live (not all 9/18 tags per meter).
  let devIds = [];
  const tagsByDev = {};   // devId -> Set of tag names this page displays
  const devSeen = new Set(); // every device referenced by any node (even status-only)
  const addTag = (dev, field) => {
    if(!dev) return;
    const k = String(dev);
    devSeen.add(k);
    if(field){ (tagsByDev[k] = tagsByDev[k] || new Set()).add(String(field)); }
  };
  try {
    const s = new Set();
    (SLD.nodes || []).forEach(n => {
      if (n.device_id){ s.add(String(n.device_id)); addTag(n.device_id, n.field); }
      if (Array.isArray(n.device_ids)) n.device_ids.forEach(d => { if(d){ s.add(String(d)); addTag(d, n.field); } });
      if (Array.isArray(n.devices)){ n.devices.forEach(d => { s.add(String(d)); devSeen.add(String(d)); }); }
      // formula tiles reference {id:field} tokens — pull those out too
      if (n.type === 'formula' && n.expr){
        const m = decodeURIComponent(n.expr).matchAll(/\{(\d+):([^}]+)\}/g);
        for (const g of m){ s.add(String(g[1])); addTag(g[1], g[2]); }
      }
    });
    devIds = [...s].filter(x => x && x !== 'undefined');
  } catch(e) {}
  // A device referenced only by a status-only node (breaker/lamp/symbol with no
  // field) still needs SOMETHING to poll — but not all 18 tags. Give it a tiny
  // default set (kW/kWh/PF + power tags) so it stays fast. This is what stops a
  // dashboard page from silently reading every tag just because it has breakers.
  const DEFAULT_STATUS_TAGS = ['kW','KW','kWh','KWH','PF'];
  devSeen.forEach(k => {
    if(!tagsByDev[k] || !tagsByDev[k].size){
      tagsByDev[k] = new Set(DEFAULT_STATUS_TAGS);
    }
  });
  // Build the tags query: dev:tag1|tag2,dev2:tagA|tagB
  let tagsQs = '';
  try {
    const parts = Object.entries(tagsByDev)
      .filter(([d,set]) => devIds.includes(d) && set.size)
      .map(([d,set]) => d + ':' + [...set].map(encodeURIComponent).join('|'));
    if (parts.length) tagsQs = '&tags=' + parts.join(',');
  } catch(e){}
  const qs = devIds.length ? ('?devices=' + devIds.join(',') + tagsQs) : '';
  // Guard + timeout: mark in-flight so overlapping ticks skip, and abort a
  // stuck request after 8s so a slow/cold server can't freeze the page.
  window._sldPolling = true;
  let live = {};
  try {
    const ctl = new AbortController();
    const to = setTimeout(()=>ctl.abort(), 8000);
    live = await fetch('/api/sld/live' + qs, {signal: ctl.signal})
             .then(r=>r.json()).catch(()=>({}));
    clearTimeout(to);
  } catch(e){ live = {}; }
  finally { window._sldPolling = false; }
  window._sldLive = live;
  window._sldPollCount = (window._sldPollCount || 0) + 1;
  // Compute summary aggregates
/* Resolve a widget/formula field (e.g. "kW") against a meter's live record,
   whichever way the tag is actually spelled. Meter tags are UPPERCASE ("KW",
   "KWH", "PF") while dashboard fields are usually lowercase ("kW"), so an exact
   key lookup alone can silently return nothing and the tile shows 0. Order:
   exact key → case-insensitive key → known alias (kW↔KW, kWh↔KWH, …). */
function _fv(d, field){
  if(!d || !field) return null;
  // Freshness gate: for the first few polls after a dashboard page opens, every
  // live tag reads 0 until this meter has a genuinely FRESH reading on THIS page.
  // This stops tiles from flashing the last logged value on login, and stops a
  // value from carrying over when you switch dashboards — it's always 0 → live.
  var _pc = window._sldPollCount||0;
  if(_pc < 4){
    // Every live tag starts at 0 when a dashboard (re)opens, and only becomes a
    // real reading once THIS page has actually read it. So switching from one
    // dashboard to another always shows 0 → live — a value is never carried over
    // from the page you just left, even if the same tag was on both pages.
    if(_pc <= 1) return 0;                                          // first poll: reset all to 0
    if(d.online !== false && (d.age==null || d.age >= 6)) return 0; // not read on this page yet → stay 0
  }
  if(d[field]!=null) return d[field];
  const want=String(field).toLowerCase().trim();
  for(const k in d){
    if(String(k).toLowerCase().trim()===want){
      if(d[k]!=null) return d[k];
    }
  }
  // alias groups: any of these spellings satisfy the others
  const GROUPS=[['kw','activepower','active power'],
                ['kwh','energy'],
                ['pf','powerfactor','power factor'],
                ['todaykwh','today kwh']];
  for(const g of GROUPS){
    if(!g.includes(want)) continue;
    for(const k in d){
      const kk=String(k).toLowerCase().trim();
      if(g.includes(kk) && d[k]!=null) return d[k];
    }
  }
  return null;
}

  let totalKw=0, onlineCount=0, totalCount=0;
  Object.values(live).forEach(d=>{ totalCount++; if(d.online){onlineCount++;} if(d.kW!=null)totalKw+=d.kW; });

  // Value + chhota unit label (KW -> "14.1 kW") taake pata chale kya value hai.
  const _setVal=(el, txt)=>{
    const u=el.dataset.unit||'';
    if(u && txt!=='--'){
      el.innerHTML=_sldEsc(txt)+`<span style="font-size:.68em;font-weight:600;opacity:.75;margin-left:3px">${_sldEsc(u)}</span>`;
    } else {
      el.textContent=txt;
    }
  };
  document.querySelectorAll('.sld-val').forEach(el=>{
    const src=el.dataset.src;
    if(src==='summary'){
      const f=el.dataset.field;
      if(f==='kW') _setVal(el, fmtNum(totalKw, el.dataset.decimals));
      else if(f==='online') _setVal(el, onlineCount+'/'+totalCount);
      else _setVal(el, '--');
      return;
    }
    const devId=el.dataset.dev, field=el.dataset.field;
    const multi=String(el.dataset.devs||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(multi.length>1){
      // Multi-meter link: un sab meters ka total dikhao.
      let sum=0, any=false;
      multi.forEach(id=>{
        const x=_fv(live[id], field);
        if(x!=null && !isNaN(x)){ sum+=parseFloat(x); any=true; }
      });
      _setVal(el, any? fmtNum(sum, el.dataset.decimals) : '--');
      return;
    }
    const v=_fv(live[devId], field);
    _setVal(el, (v==null)? '--' : fmtNum(v, el.dataset.decimals));
  });
  document.querySelectorAll('.sld-status').forEach(el=>{
    const d=live[el.dataset.dev];
    el.style.background = d&&d.online ? '#047857' : '#475569';
  });
  document.querySelectorAll('.sld-breaker').forEach(el=>{
    const devId = el.dataset.dev || '';
    const d = devId ? live[devId] : null;
    const bound = !!devId;
    const on = bound ? !!(d && d.online) : null; // null = not bound
    const st=el.querySelector('.sld-breaker-state');
    if(st){
      if(!bound){ st.textContent='--'; st.style.color='#64748b'; }
      else { st.textContent=on?'ON':'OFF'; st.style.color=on?'#047857':'#be123c'; }
    }
    if(!bound){ el.style.borderColor='#64748b'; }
    else { el.style.borderColor=on?'#047857':'#64748b'; }
    // Alarm/status visuals: a breaker bound to a meter that has gone offline
    // (tripped/dead) blinks red; an energized one gets a steady green glow.
    el.classList.toggle('sld-alarm', bound && !on);
    el.classList.toggle('sld-energized', bound && !!on);
  });
  document.querySelectorAll('.sld-lamp').forEach(el=>{
    const d=live[el.dataset.dev];
    el.style.background = d&&d.online ? (el.dataset.on||'#047857') : (el.dataset.off||'#475569');
  });
  // Symbol live state: for linked symbols show OPEN/CLOSED.
  // Explicit graphic pairs swap both ways (open<->closed). All other linked
  // symbols get a green/red state color so status is visible.
  try {
    const SYM_PAIRS = {
      switch:'switchClosed', switchClosed:'switch',
      isolator:'isolatorClosed', isolatorClosed:'isolator',
      disconnect:'disconnectClosed', disconnectClosed:'disconnect',
      breakerSym:'breakerSymOpen', breakerSymOpen:'breakerSym',
      contactor:'contactorOpen', contactorOpen:'contactor',
      acb:'acbOpen', acbOpen:'acb',
      mccb:'mccbOpen', mccbOpen:'mccb',
      mcb:'mcbOpen', mcbOpen:'mcb',
      vcb:'vcbOpen', vcbOpen:'vcb',
      loadBreak:'loadBreakOpen', loadBreakOpen:'loadBreak',
      fuseSwitch:'fuseSwitchOpen', fuseSwitchOpen:'fuseSwitch',
      earthSwitch:'earthSwitchClosed', earthSwitchClosed:'earthSwitch',
    };
    // Which side of each pair is the "closed/energized" state
    const SYM_CLOSED = new Set(['switchClosed','isolatorClosed','disconnectClosed','breakerSym','contactor','acb','mccb','mcb','vcb','loadBreak','fuseSwitch','earthSwitchClosed']);
    document.querySelectorAll('.sld-sym-icon[data-dev]').forEach(el=>{
      const devId = el.dataset.dev || '';
      if(!devId) return;
      const baseSym = el.dataset.sym || el.getAttribute('data-sym') || '';
      const linked = String(el.dataset.devs||'').split(',').map(x=>x.trim()).filter(Boolean);
      const ids = linked.length ? linked : [devId];
      // Multi-meter: koi bhi meter online ho to symbol ON/closed.
      const on = ids.some(id => { const d = live[id]; return !!(d && d.online); });
      const baseColor = el.dataset.color || '#0e7490';
      const symLib = (typeof SLD_SYMBOLS!=='undefined' ? SLD_SYMBOLS : null);
      if(!symLib) return;

      // If user configured explicit ON/OFF symbols, use them.
      const cfgOn  = (el.dataset.symOn  || '').trim();
      const cfgOff = (el.dataset.symOff || '').trim();
      let want = baseSym;
      let explicitPair = false;
      if(cfgOn || cfgOff){
        want = on ? (cfgOn || baseSym) : (cfgOff || baseSym);
        explicitPair = !!(symLib[want]);
      } else {
        // Determine target symbol (pair swap)
        const paired = Object.prototype.hasOwnProperty.call(SYM_PAIRS, baseSym);
        if(paired){
          const a = baseSym, b = SYM_PAIRS[baseSym];
          // decide which of a/b is "closed"
          const aClosed = SYM_CLOSED.has(a);
          const bClosed = SYM_CLOSED.has(b);
          if(aClosed || bClosed){
            want = on ? (aClosed ? a : b) : (aClosed ? b : a);
          } else {
            // unknown pairing orientation: default original=closed when online
            want = on ? a : b;
          }
        }
        explicitPair = !!(paired && symLib[want]);
      }

      // State color: green when closed/online, red when open/offline
      const stateColor = on ? '#059669' : '#dc2626';

      // Render: if explicit pair exists use it; else recolor original symbol
      const target = explicitPair ? want : baseSym;
      const useColor = explicitPair ? baseColor : stateColor;
      const key = target + '|' + useColor;
      if(el.dataset.symRendered === key) return;
      const symObj = symLib[target] || symLib[baseSym];
      if(symObj && typeof symObj.svg === 'function'){
        el.innerHTML = symObj.svg(useColor);
        el.dataset.symRendered = key;
      }
    });
  } catch(_e) { /* never break live polling */ }
  // Power wires: energize (colour + moving current flow) when the bound meter
  // is online; go dark and stop the flow when it's offline/unbound.
  document.querySelectorAll('.sld-wire').forEach(el=>{
    const dev=el.dataset.dev;
    const d=dev?live[dev]:null;
    const on=!!(d&&d.online);
    el.style.background = on ? (el.dataset.on||'#047857') : (el.dataset.off||'#475569');
    if(on) el.style.boxShadow = '0 0 6px '+(el.dataset.on||'#047857');
    else   el.style.boxShadow = 'none';
    const flow=el.querySelector('.sld-wire-flow');
    if(flow){
      const wantFlow = on && el.dataset.flow==='1';
      flow.style.opacity = wantFlow ? '0.9' : '0';
      flow.style.animationPlayState = wantFlow ? 'running' : 'paused';
    }
  });
  // Formula tiles: expr uses {id:field} tokens e.g. {5:kW}+{6:kW} or {5:kW}-{2:kW}
  document.querySelectorAll('.sld-formula').forEach(el=>{
    const expr=decodeURIComponent(el.dataset.expr||'');
    const dec=parseInt(el.dataset.dec||'1');
    if(!expr){ el.textContent='--'; return; }
    try{
      // Replace {id:field} with live value — field can be any real tag name
      // (e.g. "L1 Volt", "L1-L2 Volt", "L1 Volt THD%"), not just kW/PF/etc.
      const filled=expr.replace(/\{(\d+):([^}]+)\}/g,(m,id,field)=>{
        const v=_fv(live[id], field);
        return (v==null||isNaN(v))? '0' : parseFloat(v);
      });
      // Only allow safe math chars
      if(!/^[-+*/()0-9.\s]+$/.test(filled)){ el.textContent='ERR'; return; }
      const result=Function('"use strict";return ('+filled+')')();
      el.textContent=(isFinite(result))? Number(result).toFixed(dec) : '--';
    }catch(e){ el.textContent='ERR'; }
  });

  // Gauge arcs — fill proportional to (value-min)/(max-min)
  document.querySelectorAll('.sld-gauge-arc').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    const mn=parseFloat(el.dataset.min||'0'), mx=parseFloat(el.dataset.max||'1000');
    let frac=(v==null||isNaN(v))?0:(parseFloat(v)-mn)/(mx-mn);
    frac=Math.max(0,Math.min(1,frac));
    el.style.strokeDashoffset = (126*(1-frac)).toFixed(1);
  });
  // Realtime bar fills
  document.querySelectorAll('.sld-bar-fill').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    const mn=parseFloat(el.dataset.min||'0'), mx=parseFloat(el.dataset.max||'1000');
    let frac=(v==null||isNaN(v))?0:(parseFloat(v)-mn)/(mx-mn);
    frac=Math.max(0,Math.min(1,frac));
    el.style.width=(frac*100).toFixed(1)+'%';
  });
  // Realtime donut arcs (full circle dasharray = 151)
  document.querySelectorAll('.sld-donut-arc').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    const mn=parseFloat(el.dataset.min||'0'), mx=parseFloat(el.dataset.max||'1');
    let frac=(v==null||isNaN(v))?0:(parseFloat(v)-mn)/(mx-mn);
    frac=Math.max(0,Math.min(1,frac));
    el.style.strokeDashoffset = (151*(1-frac)).toFixed(1);
  });
  // Realtime line sparklines — keep a rolling history per node
  document.querySelectorAll('.sld-spark').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    if(!el._hist) el._hist=[];
    el._hist.push((v==null||isNaN(v))?0:parseFloat(v));
    if(el._hist.length>40) el._hist.shift();
    const h=el._hist;
    if(h.length<2) return;
    const mn=Math.min(...h), mx=Math.max(...h), rng=(mx-mn)||1;
    const pts=h.map((y,i)=>{
      const x=(i/(h.length-1))*180;
      const yy=48-((y-mn)/rng)*44;
      return x.toFixed(1)+','+yy.toFixed(1);
    }).join(' ');
    const pl=el.querySelector('polyline');
    if(pl) pl.setAttribute('points',pts);
  });
  // 3D Tank — fill height proportional to value
  document.querySelectorAll('.sld-tank-fill').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    const mn=parseFloat(el.dataset.min||'0'), mx=parseFloat(el.dataset.max||'1000');
    let frac=(v==null||isNaN(v))?0:(parseFloat(v)-mn)/(mx-mn);
    frac=Math.max(0,Math.min(1,frac));
    const fullH=102, y=8+ (fullH*(1-frac));
    el.setAttribute('height',(fullH*frac).toFixed(1));
    el.setAttribute('y', y.toFixed(1));
  });
  document.querySelectorAll('.sld-tank-val').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    const unit=el.querySelector('span');
    el.childNodes[0].nodeValue = (v==null||isNaN(v))?'--':fmtNum(v);
  });
  // 3D LED display
  document.querySelectorAll('.sld-led-val').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    el.textContent = (v==null||isNaN(v))?'----':fmtNum(v);
  });
  // 3D glossy card
  document.querySelectorAll('.sld-card3d-val').forEach(el=>{
    const v=_fv(live[el.dataset.dev], el.dataset.field);
    el.textContent = (v==null||isNaN(v))?'--':fmtNum(v);
  });
}

function fmtNum(v, decimals){
  if(v==null||isNaN(v))return '--';
  const n=parseFloat(v);
  if(decimals !== undefined && decimals !== null && String(decimals).trim() !== '' && String(decimals) !== 'auto'){
    const d = Math.max(0, Math.min(6, parseInt(decimals,10)));
    if(!isNaN(d)) return n.toFixed(d);
  }
  if(Math.abs(n)>=1e6)return (n/1e6).toFixed(2)+'M';
  if(Math.abs(n)>=1e4)return (n/1e3).toFixed(1)+'K';
  if(Math.abs(n)>=1000)return n.toFixed(0);
  return n.toFixed(1);
}

/* Dashboard chart-widget engine removed. */

/* ── Edit mode ───────────────────────────────────────────────────── */
function sldToggleEdit(){
  _editMode=document.getElementById('sldEditMode').checked;
  document.getElementById('sldHint').style.display=_editMode?'block':'none';
  if(_editMode){
    // Editing is easiest at 1:1 with scrolling; auto-fit resumes on exit.
    _sldZoom=1;
    const lbl=document.getElementById('sldZoomLbl'); if(lbl) lbl.textContent='100%';
  } else {
    _autoFit=true;   // back to view mode → fit to screen
    // Leaving edit mode with the node editor still open left it stuck on
    // screen — the Edit Mode checkbox would show OFF while "Edit Node" stayed
    // visible, and neither Cancel nor re-toggling Edit Mode closed it. Close
    // it here too so turning editing off always leaves a clean view.
    sldCloseEditor();
  }
  renderAll();
}

function sldAddNode(type){
  const id='n'+Date.now();
  const base={id,type,x:60,y:60,scale:1};
  // Defaults for newly-added nodes. Darkened text/accent hues (contrast-
  // verified >=4.5:1 on white/light node backgrounds) and light node
  // background fills (#f1f5f9-ish) replacing the old near-black navy
  // (#f8fafc/#eef2f7) tuned for the old dark canvas. Nodes ALREADY placed on
  // an existing saved diagram keep whatever colors they were saved with —
  // these defaults only apply to nodes created from here on.
  if(type==='meter')   Object.assign(base,{device_id:'',field:'kW',title:'',headColor:'#eef2f7',valColor:'#b45309',vsize:18});
  if(type==='source')  Object.assign(base,{device_id:'',field:'kW',title:'',color:'#1d4ed8',icon:'⚡'});
  if(type==='symbol')  Object.assign(base,{symbol:'transformer',color:'#0e7490',label:'',device_id:'',field:'kW'});
  if(type==='breaker') Object.assign(base,{device_id:'',label:''});
  if(type==='label')   Object.assign(base,{text:'New Label',color:'#0f1729',size:16,bold:true});
  if(type==='busbar')  Object.assign(base,{width:300,thick:4,color:'#64748b'});
  if(type==='connector') Object.assign(base,{length:60,thick:3,color:'#475569',vertical:false});
  if(type==='wire')      Object.assign(base,{length:120,thick:3,vertical:false,device_id:'',
                          offColor:'#94a3b8',onColor:'#047857',flow:true,flowSpeed:2});
  if(type==='summary') Object.assign(base,{label:'Total Power',field:'kW',unit:'kW',color:'#eef2f7',vsize:24});
  if(type==='kpi')     Object.assign(base,{device_id:'',field:'kW',label:'',unit:'kW',color:'#f8fafc',valColor:'#047857',vsize:22});
  if(type==='lamp')    Object.assign(base,{device_id:'',label:'',onColor:'#047857',offColor:'#94a3b8'});
  if(type==='formula') Object.assign(base,{expr:'',label:'Formula',unit:'',color:'#f8fafc',valColor:'#b45309',vsize:22,decimals:1});
  if(type==='image')   Object.assign(base,{src:'',w:120,h:120});
  if(type==='shape')   Object.assign(base,{shape:'rect',w:160,h:100,fill:'#eef2f7',border:'#cbd5e1',bw:1,radius:8,opacity:1});
  if(type==='gauge')       Object.assign(base,{device_id:'',field:'kW',label:'',min:0,max:1000,color:'#b45309',unit:'kW'});
  if(type==='bar')         Object.assign(base,{device_id:'',field:'kW',label:'',min:0,max:1000,color:'#0e7490',unit:'kW'});
  if(type==='donut')       Object.assign(base,{device_id:'',field:'PF',label:'',min:0,max:1,color:'#6d28d9',unit:''});
  if(type==='trend')       Object.assign(base,{device_id:'',field:'kW',label:'',color:'#047857',unit:'kW',_hist:[]});
  if(type==='input')       Object.assign(base,{label:'Set Point',value:'0',unit:'',color:'#f8fafc',valColor:'#b45309'});
  if(type==='tank')        Object.assign(base,{device_id:'',field:'kW',label:'',min:0,max:1000,color:'#0e7490',unit:'kW'});
  if(type==='led')         Object.assign(base,{device_id:'',field:'kW',label:'',color:'#0e7490',unit:'kW',vsize:26});
  if(type==='card3d')      Object.assign(base,{device_id:'',field:'kW',label:'',color:'#1d4ed8',unit:'kW',vsize:28,w:150});
  sldPushUndo();
  SLD.nodes.push(base);
  // Cascade position so each new node is clearly visible, not stacked at 60,60
  const cnt=SLD.nodes.length;
  base.x=60+((cnt*28)%320);
  base.y=70+((cnt*24)%240);
  if(!_editMode){
    const cb=document.getElementById('sldEditMode');
    if(cb) cb.checked=true;
    sldToggleEdit();   // turns on edit mode + renderAll
  }
  renderAll();
  pollLive();
}

/* ── Drag ────────────────────────────────────────────────────────── */
let _dragMulti = null;
let _dragSnapshot = null;
function startDrag(e, node){
  if(!_editMode)return;
  e.preventDefault();
  if(e.stopPropagation) e.stopPropagation();
  const additive = e.shiftKey || e.ctrlKey || e.metaKey;
  if(additive){
    _selectNode(node, true);
  } else {
    if(!_selIds.has(node.id)) _selectNode(node, false);
    else { _selNode=node; sldRefreshSelection(); }
  }
  _dragNode=node;
  const cv=document.getElementById('sldCanvas').getBoundingClientRect();
  _dragOff={x:e.clientX-(cv.left+node.x*_sldZoom), y:e.clientY-(cv.top+node.y*_sldZoom)};
  // capture all selected nodes for group drag
  const ids = (_selIds && _selIds.size>1 && _selIds.has(node.id)) ? Array.from(_selIds) : [node.id];
  _dragMulti = ids.map(id=>{
    const n=SLD.nodes.find(x=>x.id===id);
    return n ? {id:n.id, x0:n.x, y0:n.y} : null;
  }).filter(Boolean);
  _dragSnapshot = sldSnapshot();
  document.onmousemove=onDrag;
  document.onmouseup=endDrag;
}
function onDrag(e){
  if(!_dragNode||!_dragMulti)return;
  const cv=document.getElementById('sldCanvas').getBoundingClientRect();
  const nx=Math.max(0,_snap(Math.round((e.clientX-cv.left-_dragOff.x)/_sldZoom)));
  const ny=Math.max(0,_snap(Math.round((e.clientY-cv.top-_dragOff.y)/_sldZoom)));
  const dx = nx - _dragNode.x;
  const dy = ny - _dragNode.y;
  // apply delta based on start positions
  const base = _dragMulti.find(m=>m.id===_dragNode.id);
  const bdx = nx - (base?base.x0:_dragNode.x);
  const bdy = ny - (base?base.y0:_dragNode.y);
  _dragMulti.forEach(m=>{
    const n=SLD.nodes.find(x=>x.id===m.id); if(!n) return;
    n.x=Math.max(0, Math.round(m.x0 + bdx));
    n.y=Math.max(0, Math.round(m.y0 + bdy));
    const el=document.querySelector(`.sld-node[data-id="${n.id}"]`);
    if(el){el.style.left=n.x+'px';el.style.top=n.y+'px';}
  });
}
function endDrag(){
  if(_dragSnapshot && _dragSnapshot !== sldSnapshot()){
    _sldUndo.push(_dragSnapshot);
    if(_sldUndo.length>80) _sldUndo.shift();
    _sldRedo=[];
  }
  _dragSnapshot=null;
  _dragNode=null;_dragMulti=null;document.onmousemove=null;document.onmouseup=null;
}

// Marquee multi-select on canvas background
let _marquee=null;
function sldMarqueeStart(e){
  if(!_editMode) return;
  if(e.button!==0) return;
  const t=e.target;
  if(t.closest && t.closest('.sld-node')) return;
  const cv=document.getElementById('sldCanvas');
  if(!cv) return;
  const r=cv.getBoundingClientRect();
  _marquee={x0:e.clientX-r.left, y0:e.clientY-r.top, x1:e.clientX-r.left, y1:e.clientY-r.top, additive:e.shiftKey||e.ctrlKey||e.metaKey};
  let box=document.getElementById('sldMarquee');
  if(!box){ box=document.createElement('div'); box.id='sldMarquee'; box.style.cssText='position:absolute;border:1px solid #3b82f6;background:rgba(59,130,246,.12);pointer-events:none;z-index:9999;display:none;'; cv.appendChild(box); }
  box.style.display='block';
  box.style.left=_marquee.x0+'px'; box.style.top=_marquee.y0+'px'; box.style.width='0px'; box.style.height='0px';
  const move=(ev)=>{
    if(!_marquee) return;
    _marquee.x1=ev.clientX-r.left; _marquee.y1=ev.clientY-r.top;
    const x=Math.min(_marquee.x0,_marquee.x1), y=Math.min(_marquee.y0,_marquee.y1);
    const w=Math.abs(_marquee.x1-_marquee.x0), h=Math.abs(_marquee.y1-_marquee.y0);
    box.style.left=x+'px'; box.style.top=y+'px'; box.style.width=w+'px'; box.style.height=h+'px';
  };
  const up=(ev)=>{
    document.removeEventListener('mousemove',move);
    document.removeEventListener('mouseup',up);
    if(!_marquee) return;
    const x=Math.min(_marquee.x0,_marquee.x1), y=Math.min(_marquee.y0,_marquee.y1);
    const w=Math.abs(_marquee.x1-_marquee.x0), h=Math.abs(_marquee.y1-_marquee.y0);
    box.style.display='none';
    if(w>3 && h>3){
      if(!_marquee.additive) _selIds = new Set();
      const cvRect=cv.getBoundingClientRect();
      SLD.nodes.forEach(n=>{
        const el=document.querySelector(`.sld-node[data-id="${n.id}"]`);
        if(!el) return;
        const er=el.getBoundingClientRect();
        const nx=er.left-cvRect.left, ny=er.top-cvRect.top, nw=er.width, nh=er.height;
        const hit = nx < x+w && nx+nw > x && ny < y+h && ny+nh > y;
        if(hit) _selIds.add(n.id);
      });
      _selNode = SLD.nodes.find(n=>_selIds.has(n.id)) || null;
      sldRefreshSelection();
    } else if(!_marquee.additive) {
      sldClearSelection();
    }
    _marquee=null;
  };
  document.addEventListener('mousemove',move);
  document.addEventListener('mouseup',up);
}
document.addEventListener('mousedown', (e)=>{
  const c=e.target && e.target.closest ? e.target.closest('#sldCanvas') : null;
  if(c && !(e.target.closest && e.target.closest('.sld-node'))) sldMarqueeStart(e);
});

// Arrow-key nudge + undo/redo shortcuts
document.addEventListener('keydown', (e)=>{
  const tag = (e.target && e.target.tagName || '').toLowerCase();
  const typing = (tag==='input' || tag==='textarea' || tag==='select' || e.target?.isContentEditable);
  if(!typing && (e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key==='z' || e.key==='Z')){
    e.preventDefault(); sldUndo(); return;
  }
  if(!typing && (e.ctrlKey || e.metaKey) && ((e.key==='y' || e.key==='Y') || (e.shiftKey && (e.key==='z' || e.key==='Z')))){
    e.preventDefault(); sldRedo(); return;
  }
  if(!_editMode || !_selNode) return;
  if(typing) return;
  const step = e.shiftKey ? 10 : 1;
  let dx=0, dy=0;
  if(e.key==='ArrowLeft') dx=-step;
  else if(e.key==='ArrowRight') dx=step;
  else if(e.key==='ArrowUp') dy=-step;
  else if(e.key==='ArrowDown') dy=step;
  else return;
  e.preventDefault();
  // push undo once per key burst
  if(!window._nudgeUndoAt || Date.now()-window._nudgeUndoAt>800){ sldPushUndo(); window._nudgeUndoAt=Date.now(); }
  _selNode.x = Math.max(0, Math.round((Number(_selNode.x||0) + dx)));
  _selNode.y = Math.max(0, Math.round((Number(_selNode.y||0) + dy)));
  const el=document.querySelector(`.sld-node[data-id="${_selNode.id}"]`);
  if(el){ el.style.left=_selNode.x+'px'; el.style.top=_selNode.y+'px'; }
  const px=document.getElementById('ed_posX'); if(px) px.value=_selNode.x;
  const py=document.getElementById('ed_posY'); if(py) py.value=_selNode.y;
});

/* Field/tag ka chhota unit label (KW -> kW, L1 Volt -> V, THD -> %) */
function _sldUnit(field){
  const raw=String(field||'').trim();
  const f=raw.toLowerCase();
  if(!f) return '';
  if(f.includes('kwh')) return 'kWh';
  if(f.includes('kvar')) return 'kvar';
  if(f.includes('kva')) return 'kVA';
  if(f==='kw' || f.includes('activepower') || f.includes('active power')) return 'kW';
  if(f==='pf' || f.includes('powerfac')) return 'PF';
  if(f.includes('thd')) return '%';
  if(f.includes('volt') || f==='v') return 'V';
  if(f.includes('amp') || f==='a') return 'A';
  if(f.includes('freq') || f==='hz') return 'Hz';
  return raw;
}

/* ── Node property editor ────────────────────────────────────────── */
// ed_device ab multiple ho sakta hai (symbol multi-meter link). Ye helper
// selected device ids deta hai (khali/none entries hata kar).
function _sldSelectedDeviceIds(){
  const sel = document.getElementById('ed_device');
  if(!sel) return [];
  const opts = sel.multiple ? [...sel.selectedOptions] : [sel.options[sel.selectedIndex]];
  return (opts||[]).map(o=>o?String(o.value||'').trim():'').filter(v=>v && v!=='undefined');
}
/* ── Multi-select checkbox dropdown (device links) ───────────────── */
function sldMsToggle(ev, msId){
  if(ev){ ev.stopPropagation(); }
  const ms=document.getElementById(msId); if(!ms) return;
  const willOpen=!ms.classList.contains('open');
  document.querySelectorAll('.sld-ms.open').forEach(x=>x.classList.remove('open'));
  if(willOpen) ms.classList.add('open');
}
document.addEventListener('click', (e)=>{
  // Menu ke andar ke clicks (checkbox etc.) par menu band na karo.
  if(e.target && e.target.closest && e.target.closest('.sld-ms')) return;
  document.querySelectorAll('.sld-ms.open').forEach(x=>x.classList.remove('open'));
});
function sldMsRender(selId, msId){
  const sel=document.getElementById(selId), list=document.getElementById(msId+'List');
  if(!sel||!list) return;
  const _ms=document.getElementById(msId); if(_ms) _ms.dataset.sel=selId;
  const cur=new Set([...sel.selectedOptions].map(o=>String(o.value)));
  list.innerHTML=[...sel.options].filter(o=>o.value!=='').map(o=>`
    <label class="sld-ms-item">
      <input type="checkbox" value="${_sldEsc(o.value)}" ${cur.has(String(o.value))?'checked':''}
             onchange="sldMsCheck('${selId}','${msId}',this)">
      <span>${_sldEsc(o.textContent)}</span>
    </label>`).join('') || '<div class="sld-ms-empty">No meters</div>';
  sldMsLabel(msId);
  const q=document.getElementById(msId+'Search'); if(q) q.value='';
}
function sldMsCheck(selId, msId, cb){
  const sel=document.getElementById(selId); if(!sel) return;
  for(const o of sel.options){ if(String(o.value)===String(cb.value)) o.selected=cb.checked; }
  sldMsLabel(msId);
  sel.dispatchEvent(new Event('change'));
}
function sldMsLabel(msId){
  const ms=document.getElementById(msId);
  const sel=document.getElementById((ms&&ms.dataset.sel)||'ed_device');
  const lbl=document.getElementById(msId+'Label');
  if(sel&&lbl) lbl.textContent=[...sel.selectedOptions].filter(o=>o.value!=='').length+' selected';
}
function sldMsFilter(msId, q){
  q=String(q||'').toLowerCase().trim();
  document.querySelectorAll('#'+msId+'List .sld-ms-item').forEach(el=>{
    el.style.display=(!q||el.textContent.toLowerCase().includes(q))?'':'none';
  });
}
function sldToggleSymStateFields(){
  const ids = _sldSelectedDeviceIds();
  const hasDev = ids.length > 0;
  const single = document.getElementById('ed_symSingleWrap');
  const stateW = document.getElementById('ed_symStateWrap');
  if(single) single.style.display = hasDev ? 'none' : '';
  if(stateW) stateW.style.display = hasDev ? '' : 'none';
  if(hasDev) sldPreviewSymState();
}
function sldPreviewSymState(){
  if(!_selNode || _selNode.type!=='symbol') return;
  const ids = _sldSelectedDeviceIds();
  if(!ids.length) return;
  const mode = (document.getElementById('ed_symPreview')||{}).value || 'off';
  const offSel = document.getElementById('ed_symbolOff');
  const onSel  = document.getElementById('ed_symbolOn');
  const sym = (mode==='on' ? (onSel?onSel.value:'') : (offSel?offSel.value:'')) || _selNode.symbol || 'switch';
  _selNode.symbol = sym; // preview only; Apply will persist both fields
  // update the rendered node icon
  const el = document.querySelector(`.sld-sym-icon[data-sym][data-dev]`);
  // safer: re-render all
  try { renderAll(); } catch(e){}
}
function openEditor(node){
  _selNode=node;
  _selNode._editSnap={symbol:node.symbol, symbolOn:node.symbolOn, symbolOff:node.symbolOff};
  const box=document.getElementById('sldEditorFields');
  let html='';
  if(node.type==='meter'){
    const opts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div><label class="text-sm text-white">Device</label>
        <select id="ed_device" class="inp w-full mt-1" onchange="_sldLoadFieldOptions(this.value,null,'ed_field')"><option value="">— select —</option>${opts}</select></div>
      <div><label class="text-sm text-white">Custom Title (optional)</label>
        <input id="ed_title" class="inp w-full mt-1" value="${node.title||''}" placeholder="Leave blank for device name"></div>
      <div><label class="text-sm text-white">Value to Display</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="">Loading tags…</option>
        </select></div>
      <div class="grid grid-cols-3 gap-3">
        <div><label class="text-sm text-white">Background</label>
          <input id="ed_bg" type="color" class="inp w-full mt-1 h-9" value="${node.bg||'#f8fafc'}"></div>
        <div><label class="text-sm text-white">Header Color</label>
          <input id="ed_headColor" type="color" class="inp w-full mt-1 h-9" value="${node.headColor||'#eef2f7'}"></div>
        <div><label class="text-sm text-white">Value Color</label>
          <input id="ed_valColor" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#b45309'}"></div>
      </div>`;
  } else if(node.type==='source'){
    const _srcLinked = new Set((Array.isArray(node.device_ids)&&node.device_ids.length?node.device_ids:[node.device_id]).filter(x=>x!=null&&String(x).trim()!=='').map(String));
    const opts=_devices.map(d=>`<option value="${d.id}" ${_srcLinked.has(String(d.id))?'selected':''}>${d.name}</option>`).join('');
    const srcIcons=['⚡','🔋','☀️','🏭','🔌','⚙️','💨','🔥','🌊','🛠️'];
    html=`
      <div><label class="text-sm text-white">Devices</label>
        <!-- hidden native select: filtering + value loading iski selection se chalta hai -->
        <select id="ed_device" multiple size="6" style="display:none" onchange="_sldLoadFieldOptions(this.value,null,'ed_field')"><option value="">— none —</option>${opts}</select>
        <div class="sld-ms" id="ed_devMs">
          <button type="button" class="sld-ms-btn inp w-full mt-1" onclick="sldMsToggle(event,'ed_devMs')">
            <span id="ed_devMsLabel">0 selected</span><span class="sld-ms-caret">▾</span>
          </button>
          <div class="sld-ms-menu" id="ed_devMsMenu">
            <input id="ed_devMsSearch" class="inp text-xs" placeholder="Search meter…" oninput="sldMsFilter('ed_devMsMenu', this.value)">
            <div class="sld-ms-list" id="ed_devMsList"></div>
          </div>
        </div>
        <div class="text-[10px] text-slate-500 mt-1">Value un sab meters ka total hoga.</div></div>
      <div><label class="text-sm text-white">Title</label>
        <input id="ed_title" class="inp w-full mt-1" value="${node.title||''}"></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Icon</label>
          <select id="ed_icon" class="inp w-full mt-1">
            ${srcIcons.map(ic=>`<option ${node.icon===ic?'selected':''}>${ic}</option>`).join('')}
          </select></div>
        <div><label class="text-sm text-white">Icon Size (px)</label>
          <input id="ed_iconSize" type="number" min="8" max="96" class="inp w-full mt-1" value="${Number(node.iconSize||20)}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Icon Color</label>
          <input id="ed_iconColor" type="color" class="inp w-full mt-1 h-9" value="${node.iconColor||'#1e293b'}"></div>
        <div><label class="text-sm text-white">Ring Color</label>
          <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#1d4ed8'}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Ring Width</label>
          <input id="ed_srcBw" type="number" min="0" max="10" class="inp w-full mt-1" value="${node.bw!=null?node.bw:2}"></div>
        <div><label class="text-sm text-white">Icon Box (px)</label>
          <input id="ed_iconBox" type="number" min="20" max="120" class="inp w-full mt-1" value="${Number(node.iconBox||48)}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Icon BG</label>
          <input id="ed_iconBg" type="color" class="inp w-full mt-1 h-9" value="${node.iconBg||'#f8fafc'}"></div>
        <div><label class="text-sm text-white">Card BG</label>
          <input id="ed_bgSrc" type="color" class="inp w-full mt-1 h-9" value="${node.bg||'#ffffff'}"></div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div><label class="text-sm text-white">Card Border</label>
          <input id="ed_cardBorder" type="color" class="inp w-full mt-1 h-9" value="${node.cardBorder||'#cbd5e1'}"></div>
        <div><label class="text-sm text-white">Border Width</label>
          <input id="ed_cardBw" type="number" min="0" max="12" class="inp w-full mt-1" value="${node.cardBw!=null?node.cardBw:0}"></div>
        <div><label class="text-sm text-white">Radius (px)</label>
          <input id="ed_cardRadius" type="number" min="0" max="60" class="inp w-full mt-1" value="${node.cardRadius!=null?node.cardRadius:10}"></div>
        <div><label class="text-sm text-white">Card Width (px)</label>
          <input id="ed_cardW" type="number" min="40" max="400" class="inp w-full mt-1" value="${node.cardW!=null?node.cardW:96}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Title Size (px)</label>
          <input id="ed_titleSize" type="number" min="6" max="48" class="inp w-full mt-1" value="${Number(node.titleSize||10)}"></div>
        <div><label class="text-sm text-white">Title Color</label>
          <input id="ed_titleColor" type="color" class="inp w-full mt-1 h-9" value="${node.titleColor||'#0f1729'}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Value Size (px)</label>
          <input id="ed_valSizeSrc" type="number" min="8" max="72" class="inp w-full mt-1" value="${Number(node.valSize||13)}"></div>
        <div><label class="text-sm text-white">Value Color</label>
          <input id="ed_valColorSrc" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#b45309'}"></div>
      </div>
      <div><label class="text-sm text-white">Value decimals</label>
        <select id="ed_valDecSrc" class="inp w-full mt-1">
          ${[['auto','Auto (default)'],['0','0'],['1','1 (0.0)'],['2','2 (0.00)'],['3','3 (0.000)']].map(([v,l])=>`<option value="${v}" ${String(node.valDecimals??'auto')===v?'selected':''}>${l}</option>`).join('')}
        </select></div>
      <div class="p-2 rounded-lg" style="background:#f8fafc;border:1px solid #e2e8f0">
        <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Unit / sign position</div>
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="text-[11px] text-slate-500">Position</label>
            <select id="ed_unitPos" class="inp w-full mt-1 text-xs">
              ${[['inline','With value'],['top','Above'],['bottom','Below'],['left','Left'],['right','Right']].map(([v,l])=>`<option value="${v}" ${(node.unitPos||'inline')===v?'selected':''}>${l}</option>`).join('')}
            </select>
          </div>
          <div><label class="text-[11px] text-slate-500">X offset</label>
            <input id="ed_unitDx" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.unitDx||0)}"></div>
          <div><label class="text-[11px] text-slate-500">Y offset</label>
            <input id="ed_unitDy" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.unitDy||0)}"></div>
        </div>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <div><label class="text-[11px] text-slate-500">Unit size (px)</label>
            <input id="ed_unitSize" type="number" min="6" max="40" class="inp w-full mt-1 text-xs" value="${Number(node.unitSize||10)}"></div>
          <div><label class="text-[11px] text-slate-500">Unit color</label>
            <input id="ed_unitColor" type="color" class="inp w-full mt-1 h-9" value="${node.unitColor||node.valColor||'#b45309'}"></div>
        </div>
      </div>
      <div><label class="text-sm text-white">Value</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="">Loading tags…</option>
        </select></div>`;
  } else if(node.type==='symbol'){
    const symOpts=(sel)=>Object.keys(SLD_SYMBOLS).map(k=>`<option value="${k}" ${sel===k?'selected':''}>${SLD_SYMBOLS[k].name}</option>`).join('');
    const _linkedIds = new Set((Array.isArray(node.device_ids)&&node.device_ids.length?node.device_ids:[node.device_id]).filter(x=>x!=null&&String(x).trim()!=='').map(String));
    const _devLabel = d=>`${d.name||('Device '+d.id)}${d.department? ' — '+d.department : ''}`;
    const devOptsMulti=_devices.map(d=>`<option value="${d.id}" ${_linkedIds.has(String(d.id))?'selected':''}>${_devLabel(d)}</option>`).join('');
    const hasDev = !!(node.device_id && String(node.device_id).trim()!=='');
    const offSym = node.symbolOff || node.symbol || 'switch';
    const onSym  = node.symbolOn  || node.symbol || 'switch';
    html=`
      <div id="ed_symSingleWrap" style="${hasDev?'display:none':''}">
        <label class="text-sm text-white">Symbol Type</label>
        <select id="ed_symbol" class="inp w-full mt-1">${symOpts(node.symbol||'switch')}</select>
      </div>
      <div id="ed_symStateWrap" style="${hasDev?'':'display:none'}">
        <div class="p-2 rounded-lg" style="background:#f8fafc;border:1px solid #e2e8f0">
          <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Linked device states (preview & set both)</div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="text-[11px] text-slate-600">OFF / Open symbol</label>
              <select id="ed_symbolOff" class="inp w-full mt-1 text-xs" onchange="sldPreviewSymState()">${symOpts(offSym)}</select>
            </div>
            <div>
              <label class="text-[11px] text-slate-600">ON / Closed symbol</label>
              <select id="ed_symbolOn" class="inp w-full mt-1 text-xs" onchange="sldPreviewSymState()">${symOpts(onSym)}</select>
            </div>
          </div>
          <div class="mt-2">
            <label class="text-[11px] text-slate-600">Preview state</label>
            <select id="ed_symPreview" class="inp w-full mt-1 text-xs" onchange="sldPreviewSymState()">
              <option value="off">OFF / Open</option>
              <option value="on">ON / Closed</option>
            </select>
          </div>
          <div class="text-[10px] text-slate-500 mt-2">Preview se aap dono states ka symbol/size/location check kar sakte hain. Location drag se set hoti hai.</div>
        </div>
      </div>
      <div><label class="text-sm text-white">Color</label>
        <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#0e7490'}"></div>
      <div><label class="text-sm text-white">Label (optional)</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div><label class="text-sm text-white">Linked Devices</label>
        <select id="ed_device" multiple size="6" style="display:none" onchange="_sldLoadFieldOptions(this.value,null,'ed_field'); sldToggleSymStateFields()"><option value="">— none —</option>${devOptsMulti}</select>
        <div class="sld-ms" id="ed_symMs">
          <button type="button" class="sld-ms-btn inp w-full mt-1" onclick="sldMsToggle(event,'ed_symMs')">
            <span id="ed_symMsLabel">0 selected</span><span class="sld-ms-caret">▾</span>
          </button>
          <div class="sld-ms-menu" id="ed_symMsMenu">
            <input id="ed_symMsSearch" class="inp text-xs" placeholder="Search meter…" oninput="sldMsFilter('ed_symMsMenu', this.value)">
            <div class="sld-ms-list" id="ed_symMsList"></div>
          </div>
        </div>
        <div class="text-[10px] text-slate-500 mt-1">Value un sab meters ka total hoga; state kisi bhi meter ke online hone par ON.</div></div>
      <div><label class="text-sm text-white">Value field</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="">Loading tags…</option>
        </select></div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="text-[11px] text-slate-500">Value position</label>
          <select id="ed_valPos" class="inp w-full mt-1 text-xs">
            ${[['bottom','Below'],['top','Above'],['left','Left'],['right','Right']].map(([v,l])=>`<option value="${v}" ${(node.valPos||'bottom')===v?'selected':''}>${l}</option>`).join('')}
          </select>
        </div>
        <div>
          <label class="text-[11px] text-slate-500">Value X offset</label>
          <input id="ed_valDx" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.valDx||0)}">
        </div>
        <div>
          <label class="text-[11px] text-slate-500">Value Y offset</label>
          <input id="ed_valDy" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.valDy||0)}">
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[11px] text-slate-500">Value color</label>
          <input id="ed_valColorSym" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#b45309'}">
        </div>
        <div>
          <label class="text-[11px] text-slate-500">Value size (px)</label>
          <input id="ed_valSize" type="number" class="inp w-full mt-1 text-xs" min="8" max="72" value="${Number(node.valSize||12)}">
        </div>
      </div>
      <div>
        <label class="text-[11px] text-slate-500">Value decimals</label>
        <select id="ed_valDecimals" class="inp w-full mt-1 text-xs">
          ${[['auto','Auto (default)'],['0','0'],['1','1 (0.0)'],['2','2 (0.00)'],['3','3 (0.000)']].map(([v,l])=>`<option value="${v}" ${String(node.valDecimals??'auto')===v?'selected':''}>${l}</option>`).join('')}
        </select>
      </div>
      <div class="p-2 rounded-lg" style="background:#f8fafc;border:1px solid #e2e8f0">
        <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Unit / sign position</div>
        <div class="grid grid-cols-3 gap-2">
          <div>
            <label class="text-[11px] text-slate-500">Position</label>
            <select id="ed_unitPos" class="inp w-full mt-1 text-xs">
              ${[['inline','With value'],['top','Above'],['bottom','Below'],['left','Left'],['right','Right']].map(([v,l])=>`<option value="${v}" ${(node.unitPos||'inline')===v?'selected':''}>${l}</option>`).join('')}
            </select>
          </div>
          <div><label class="text-[11px] text-slate-500">X offset</label>
            <input id="ed_unitDx" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.unitDx||0)}"></div>
          <div><label class="text-[11px] text-slate-500">Y offset</label>
            <input id="ed_unitDy" type="number" class="inp w-full mt-1 text-xs" value="${Number(node.unitDy||0)}"></div>
        </div>
        <div class="grid grid-cols-2 gap-2 mt-2">
          <div><label class="text-[11px] text-slate-500">Unit size (px)</label>
            <input id="ed_unitSize" type="number" min="6" max="40" class="inp w-full mt-1 text-xs" value="${Number(node.unitSize||10)}"></div>
          <div><label class="text-[11px] text-slate-500">Unit color</label>
            <input id="ed_unitColor" type="color" class="inp w-full mt-1 h-9" value="${node.unitColor||node.valColor||'#b45309'}"></div>
        </div>
      </div>`;
  } else if(node.type==='breaker'){
    const opts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div><label class="text-sm text-white">Linked Device (for online status)</label>
        <select id="ed_device" class="inp w-full mt-1"><option value="">— none —</option>${opts}</select></div>
      <div><label class="text-sm text-white">Label</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>`;
  } else if(node.type==='label'){
    html=`
      <div><label class="text-sm text-white">Text</label>
        <input id="ed_text" class="inp w-full mt-1" value="${node.text||''}"></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Color</label>
          <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#0f1729'}"></div>
        <div><label class="text-sm text-white">Size (px)</label>
          <input id="ed_size" type="number" class="inp w-full mt-1" value="${node.size||16}"></div>
      </div>
      <label class="text-sm text-white flex items-center gap-2">
        <input id="ed_bold" type="checkbox" class="accent-amber-500" ${node.bold?'checked':''}> Bold</label>`;
  } else if(node.type==='busbar'){
    html=`
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Width (px)</label>
          <input id="ed_width" type="number" class="inp w-full mt-1" value="${node.width||300}"></div>
        <div><label class="text-sm text-white">Thickness (px)</label>
          <input id="ed_thick" type="number" class="inp w-full mt-1" value="${node.thick||4}"></div>
      </div>
      <div><label class="text-sm text-white">Color</label>
        <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#64748b'}"></div>`;
  } else if(node.type==='connector'){
    html=`
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Length (px)</label>
          <input id="ed_length" type="number" class="inp w-full mt-1" value="${node.length||60}"></div>
        <div><label class="text-sm text-white">Thickness (px)</label>
          <input id="ed_thick" type="number" class="inp w-full mt-1" value="${node.thick||3}"></div>
      </div>
      <label class="text-sm text-white flex items-center gap-2">
        <input id="ed_vertical" type="checkbox" class="accent-amber-500" ${node.vertical?'checked':''}> Vertical line</label>
      <div><label class="text-sm text-white">Color</label>
        <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#475569'}"></div>`;
  } else if(node.type==='wire'){
    const wireOpts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Length (px)</label>
          <input id="ed_length" type="number" class="inp w-full mt-1" value="${node.length||120}"></div>
        <div><label class="text-sm text-white">Thickness (px)</label>
          <input id="ed_thick" type="number" class="inp w-full mt-1" value="${node.thick||3}"></div>
      </div>
      <label class="text-sm text-white flex items-center gap-2 mt-1">
        <input id="ed_vertical" type="checkbox" class="accent-amber-500" ${node.vertical?'checked':''}> Vertical wire</label>
      <div class="mt-1"><label class="text-sm text-white">Energized by meter</label>
        <select id="ed_device" class="inp w-full mt-1">
          <option value="">— none (always dark) —</option>${wireOpts}</select>
        <div class="text-xs text-slate-400 mt-1">Wire turns ON (colour + current flow) when this meter is online.</div></div>
      <div class="grid grid-cols-2 gap-3 mt-1">
        <div><label class="text-sm text-white">Energized Color</label>
          <input id="ed_onColor" type="color" class="inp w-full mt-1 h-9" value="${node.onColor||'#047857'}"></div>
        <div><label class="text-sm text-white">Off Color</label>
          <input id="ed_offColor" type="color" class="inp w-full mt-1 h-9" value="${node.offColor||'#475569'}"></div>
      </div>
      <label class="text-sm text-white flex items-center gap-2 mt-2">
        <input id="ed_flow" type="checkbox" class="accent-amber-500" ${node.flow!==false?'checked':''}> Show current-flow animation</label>
      <div class="mt-1"><label class="text-sm text-white">Flow Speed (s) — lower = faster</label>
        <input id="ed_flowSpeed" type="number" step="0.5" min="0.5" max="10" class="inp w-full mt-1" value="${node.flowSpeed||2}"></div>`;
  } else if(node.type==='summary'){
    html=`
      <div><label class="text-sm text-white">Label</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div><label class="text-sm text-white">Aggregate</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="kW" ${node.field==='kW'?'selected':''}>Total kW (all devices)</option>
          <option value="online" ${node.field==='online'?'selected':''}>Online count</option>
        </select></div>
      <div><label class="text-sm text-white">Unit label</label>
        <input id="ed_unit" class="inp w-full mt-1" value="${node.unit||''}"></div>
      <div><label class="text-sm text-white">Background Color</label>
        <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#eef2f7'}"></div>`;
  } else if(node.type==='kpi'){
    const devOpts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div><label class="text-sm text-white">Device</label>
        <select id="ed_device" class="inp w-full mt-1" onchange="_sldLoadFieldOptions(this.value,null,'ed_field')"><option value="">— select —</option>${devOpts}</select></div>
      <div><label class="text-sm text-white">Label (blank = device name)</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div><label class="text-sm text-white">Value</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="">Loading tags…</option>
        </select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Unit label</label>
          <input id="ed_unit" class="inp w-full mt-1" value="${node.unit||''}"></div>
        <div><label class="text-sm text-white">Value Color</label>
          <input id="ed_valColor" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#047857'}"></div>
      </div>`;
  } else if(node.type==='lamp'){
    const devOpts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div><label class="text-sm text-white">Linked Device (online = lit)</label>
        <select id="ed_device" class="inp w-full mt-1"><option value="">— none —</option>${devOpts}</select></div>
      <div><label class="text-sm text-white">Label</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">ON Color</label>
          <input id="ed_onColor" type="color" class="inp w-full mt-1 h-9" value="${node.onColor||'#047857'}"></div>
        <div><label class="text-sm text-white">OFF Color</label>
          <input id="ed_offColor" type="color" class="inp w-full mt-1 h-9" value="${node.offColor||'#475569'}"></div>
      </div>`;
  } else if(node.type==='formula'){
    const devOpts=_devices.map(d=>`<option value="${d.id}">${d.name}</option>`).join('');
    const exprSafe=(node.expr||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    html=`
      <div><label class="text-sm text-white">Label</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div class="border border-slate-700 rounded-lg p-3 mt-1" style="background:rgba(255,255,255,.02)">
        <div class="text-sm text-white mb-1">Formula Expression</div>
        <div class="text-xs text-slate-400 mb-2">
          Type numbers and operators freely. Click <b>⮚ Insert Meter Tag</b> to add a live meter reading at the cursor.
          <br>Example: <code style="color:#b45309">{Meter1:KW} + 100</code> &nbsp;|&nbsp; <code style="color:#b45309">{M1:KW} / {M2:KW} * 100</code>
        </div>
        <!-- Editable textarea — user can type numbers, operators, anything -->
        <textarea id="ed_expr" rows="2" class="inp w-full text-sm mb-2"
                  style="font-family:monospace;background:#f8fafc;resize:vertical"
                  oninput="fbPreview()" placeholder="e.g.  {5:KW} + 100  or  ({5:KW} + {6:KW}) / 2">${exprSafe}</textarea>
        <!-- Meter tag picker: select device + tag, then insert at cursor -->
        <div class="grid grid-cols-2 gap-2 mb-2">
          <select id="fb_dev" class="inp text-sm" onchange="_sldLoadFieldOptions(this.value,null,'fb_field')">${devOpts}</select>
          <select id="fb_field" class="inp text-sm">
            <option value="">Loading tags…</option>
          </select>
        </div>
        <div class="flex flex-wrap gap-1 mb-2">
          <button type="button" onclick="fbInsertMeter()" class="btn btn-amber text-xs px-3 py-1">⮚ Insert Meter Tag</button>
          <button type="button" onclick="fbInsertAt('+')" class="btn btn-secondary text-xs px-2 py-1">＋</button>
          <button type="button" onclick="fbInsertAt('-')" class="btn btn-secondary text-xs px-2 py-1">−</button>
          <button type="button" onclick="fbInsertAt('*')" class="btn btn-secondary text-xs px-2 py-1">×</button>
          <button type="button" onclick="fbInsertAt('/')" class="btn btn-secondary text-xs px-2 py-1">÷</button>
          <button type="button" onclick="fbInsertAt('(')" class="btn btn-secondary text-xs px-2 py-1">(</button>
          <button type="button" onclick="fbInsertAt(')')" class="btn btn-secondary text-xs px-2 py-1">)</button>
          <button type="button" onclick="fbClear()" class="btn btn-secondary text-xs px-2 py-1" style="color:#f87171">✕ Clear</button>
        </div>
        <div id="fb_preview" class="text-xs mt-1 p-2 rounded" style="background:#f4f6fa;border:1px solid #dde3ec;color:#64748b;min-height:22px">Preview will appear here…</div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div><label class="text-sm text-white">Unit</label>
          <input id="ed_unit" class="inp w-full mt-1" value="${node.unit||''}"></div>
        <div><label class="text-sm text-white">Decimals</label>
          <input id="ed_decimals" type="number" min="0" max="4" class="inp w-full mt-1" value="${node.decimals!=null?node.decimals:1}"></div>
        <div><label class="text-sm text-white">Value Color</label>
          <input id="ed_valColor" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#b45309'}"></div>
      </div>`;
  } else if(node.type==='image'){
    html=`
      <div><label class="text-sm text-white">Image</label>
        <button onclick="_sldReplaceImage('${node.id}')" class="btn btn-secondary text-xs w-full mt-1">Choose / Replace Image…</button>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Width (px)</label>
          <input id="ed_w" type="number" min="20" max="800" class="inp w-full mt-1" value="${node.w||140}"></div>
        <div><label class="text-sm text-white">Height (px, 0=auto)</label>
          <input id="ed_h" type="number" min="0" max="800" class="inp w-full mt-1" value="${node.h||0}"></div>
      </div>`;
  } else if(node.type==='shape'){
    const shp=node.shape||'rect';
    const opt=(v,t)=>`<option value="${v}" ${shp===v?'selected':''}>${t}</option>`;
    html=`
      <div><label class="text-sm text-white">Shape</label>
        <select id="ed_shape" class="inp w-full mt-1">
          ${opt('rect','Rectangle')}${opt('ellipse','Ellipse / Circle')}${opt('triangle','Triangle')}${opt('line','Line / Divider')}
        </select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Width (px)</label>
          <input id="ed_w" type="number" min="4" max="2000" class="inp w-full mt-1" value="${node.w||160}"></div>
        <div><label class="text-sm text-white">Height (px)</label>
          <input id="ed_h" type="number" min="2" max="2000" class="inp w-full mt-1" value="${node.h||100}"></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Fill Color</label>
          <input id="ed_fill" type="color" class="inp w-full mt-1 h-9" value="${node.fill||'#eef2f7'}"></div>
        <div><label class="text-sm text-white">Border Color</label>
          <input id="ed_border" type="color" class="inp w-full mt-1 h-9" value="${node.border||'#cbd5e1'}"></div>
      </div>
      <div class="grid grid-cols-3 gap-3">
        <div><label class="text-sm text-white">Border (px)</label>
          <input id="ed_bw" type="number" min="0" max="40" class="inp w-full mt-1" value="${node.bw!=null?node.bw:1}"></div>
        <div><label class="text-sm text-white">Corner (px)</label>
          <input id="ed_radius" type="number" min="0" max="200" class="inp w-full mt-1" value="${node.radius||8}"></div>
        <div><label class="text-sm text-white">Opacity</label>
          <input id="ed_opacity" type="number" min="0.1" max="1" step="0.1" class="inp w-full mt-1" value="${node.opacity!=null?node.opacity:1}"></div>
      </div>`;
  } else if(node.type==='gauge' || node.type==='bar' || node.type==='donut' || node.type==='trend'
            || node.type==='tank' || node.type==='led' || node.type==='card3d'){
    const devOpts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    const isRange=(node.type==='gauge'||node.type==='bar'||node.type==='donut'||node.type==='tank');
    html=`
      <div><label class="text-sm text-white">Device</label>
        <select id="ed_device" class="inp w-full mt-1" onchange="_sldLoadFieldOptions(this.value,null,'ed_field')"><option value="">— select —</option>${devOpts}</select></div>
      <div><label class="text-sm text-white">Label (blank = device name)</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div><label class="text-sm text-white">Value to display</label>
        <select id="ed_field" class="inp w-full mt-1">
          <option value="">Loading tags…</option>
        </select></div>
      ${isRange?`
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Min</label>
          <input id="ed_min" type="number" class="inp w-full mt-1" value="${node.min!=null?node.min:0}"></div>
        <div><label class="text-sm text-white">Max</label>
          <input id="ed_max" type="number" class="inp w-full mt-1" value="${node.max!=null?node.max:1000}"></div>
      </div>`:''}
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Color</label>
          <input id="ed_color" type="color" class="inp w-full mt-1 h-9" value="${node.color||'#0e7490'}"></div>
        <div><label class="text-sm text-white">Unit label</label>
          <input id="ed_unit" class="inp w-full mt-1" value="${node.unit||''}"></div>
      </div>`;
  } else if(node.type==='input'){
    const devOpts=_devices.map(d=>`<option value="${d.id}" ${String(d.id)===String(node.device_id)?'selected':''}>${d.name}</option>`).join('');
    html=`
      <div><label class="text-sm text-white">Label</label>
        <input id="ed_label" class="inp w-full mt-1" value="${node.label||''}"></div>
      <div><label class="text-sm text-white">Write to Device <span class="text-slate-500 text-xs">(HMI — leave blank for display only)</span></label>
        <select id="ed_device" class="inp w-full mt-1" onchange="_sldLoadInputTags(this.value)">
          <option value="">— none —</option>${devOpts}</select></div>
      <div><label class="text-sm text-white">Register / Tag</label>
        <select id="ed_tag" class="inp w-full mt-1"><option value="">— select a device first —</option></select></div>
      <div><label class="text-sm text-white">Control Type</label>
        <select id="ed_control" class="inp w-full mt-1">
          <option value="number" ${node.control!=='toggle'?'selected':''}>Numeric set-point (Holding Register)</option>
          <option value="toggle" ${node.control==='toggle'?'selected':''}>ON / OFF toggle (Coil / bit)</option>
        </select></div>
      <div><label class="text-sm text-white">Write Function <span class="text-slate-500 text-xs">(register writes)</span></label>
        <select id="ed_fc" class="inp w-full mt-1">
          <option value="" ${!node.fc?'selected':''}>Auto (single→FC06, multi→FC10)</option>
          <option value="fc06" ${node.fc==='fc06'?'selected':''}>FC06 — Write Single Register</option>
          <option value="fc10" ${node.fc==='fc10'?'selected':''}>FC10 — Write Multiple Registers</option>
        </select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Unit</label>
          <input id="ed_unit" class="inp w-full mt-1" value="${node.unit||''}"></div>
        <div><label class="text-sm text-white">Value Color</label>
          <input id="ed_valColor" type="color" class="inp w-full mt-1 h-9" value="${node.valColor||'#b45309'}"></div>
      </div>`;
    if(node.device_id) setTimeout(()=>_sldLoadInputTags(node.device_id, node.tag), 0);
  }
  // Scale control for all node types
  html += `
    <div class="border-t border-slate-700 pt-3">
      <label class="text-sm text-white">Size / Scale: <span id="ed_scale_val">${Math.round((node.scale||1)*100)}%</span></label>
      <input id="ed_scale" type="range" min="0.5" max="3" step="0.1" value="${node.scale||1}"
             class="w-full mt-1 accent-amber-500"
             oninput="document.getElementById('ed_scale_val').textContent=Math.round(this.value*100)+'%'">
    </div>`;

  // Universal Appearance controls — colours, border, size & font for every
  // box/widget node (shapes, images, lines and text have their own controls).
  const _noUniversal=['shape','image','busbar','connector','wire','line','label','symbol','breaker','source','lamp'];
  if(!_noUniversal.includes(node.type)){
    html += `
    <div class="border-t border-slate-700 pt-3 mt-1">
      <div class="text-xs text-slate-400 font-semibold uppercase tracking-wide mb-2">Appearance</div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-sm text-white">Background</label>
          <input id="ed_u_bg" type="color" class="inp w-full mt-1 h-9" value="${node.bg||node.color||'#f8fafc'}"></div>
        <div><label class="text-sm text-white">Border color</label>
          <input id="ed_u_border" type="color" class="inp w-full mt-1 h-9" value="${node.border||'#cbd5e1'}"></div>
        <div><label class="text-sm text-white">Text / Value color</label>
          <input id="ed_u_text" type="color" class="inp w-full mt-1 h-9" value="${node.textColor||'#ffffff'}"></div>
        <div><label class="text-sm text-white">Label color</label>
          <input id="ed_u_label" type="color" class="inp w-full mt-1 h-9" value="${node.labelColor||'#94a3b8'}"></div>
      </div>
      <div class="grid grid-cols-4 gap-2 mt-2">
        <div><label class="text-xs text-white">Border px</label>
          <input id="ed_u_bw" type="number" min="0" max="40" class="inp w-full mt-1" value="${node.bw!=null?node.bw:''}" placeholder="auto"></div>
        <div><label class="text-xs text-white">Font px</label>
          <input id="ed_u_font" type="number" min="6" max="140" class="inp w-full mt-1" value="${node.fontSize||''}" placeholder="auto"></div>
        <div><label class="text-xs text-white">Width px</label>
          <input id="ed_u_w" type="number" min="20" max="2000" class="inp w-full mt-1" value="${node.w||''}" placeholder="auto"></div>
        <div><label class="text-xs text-white">Height px</label>
          <input id="ed_u_h" type="number" min="10" max="2000" class="inp w-full mt-1" value="${node.h||''}" placeholder="auto"></div>
      </div>
      <div class="text-[11px] text-slate-500 mt-1">Leave a box blank for automatic. Width/Height resize the node.</div>
    </div>`;
  }

  // Precise position controls (all node types)
  html += `
    <div class="mt-3 p-2 rounded-lg" style="background:#f8fafc;border:1px solid #e2e8f0">
      <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-2">Position (precise)</div>
      <div class="grid grid-cols-2 gap-2">
        <div><label class="text-[11px] text-slate-500">X (px)</label>
          <input id="ed_posX" type="number" class="inp w-full mt-1 text-xs" value="${Math.round(Number(node.x||0))}"></div>
        <div><label class="text-[11px] text-slate-500">Y (px)</label>
          <input id="ed_posY" type="number" class="inp w-full mt-1 text-xs" value="${Math.round(Number(node.y||0))}"></div>
      </div>
      <div class="text-[10px] text-slate-500 mt-1">Tip: Snap 4px. Arrow keys move selected node by 1px (Shift = 10px).</div>
    </div>`;

  box.innerHTML=html;
  if(document.getElementById('ed_devMsList')) sldMsRender('ed_device','ed_devMs');
  if(document.getElementById('ed_symMsList')) sldMsRender('ed_device','ed_symMs');
  // Setup plant/department/device filters for any device selector in this editor.
  sldInitDeviceFilters(node);
  // Populate "Value to display" dropdown with the selected device's real tags
  const devEl   = document.getElementById('ed_device');
  const fieldEl = document.getElementById('ed_field');
  if(devEl && fieldEl){
    const savedField = node.field || '';
    _sldLoadFieldOptions(devEl.value, savedField, 'ed_field');
  }
  // Formula builder field picker — init for currently-selected device
  const fbDev = document.getElementById('fb_dev');
  if(fbDev) _sldLoadFieldOptions(fbDev.value, null, 'fb_field');
  document.getElementById('sldNodeEditor').classList.remove('hidden');
}
/* ── Node editor device filters (plant / department / search) ───────── */
function _sldUniq(vals){ return [...new Set(vals.filter(v=>v && String(v).trim()))].sort((a,b)=>String(a).localeCompare(String(b))); }
function sldInitDeviceFilters(node){
  const wrap=document.getElementById('sldDevFilters');
  const hasDev = !!document.getElementById('ed_device') || !!document.getElementById('fb_dev');
  if(!wrap) return;
  if(!hasDev){ wrap.classList.add('hidden'); return; }
  wrap.classList.remove('hidden');

  // Populate plant/department dropdowns from loaded devices.
  const plants=_sldUniq(_devices.map(d=>d.plant));
  const depts =_sldUniq(_devices.map(d=>d.department));
  const pSel=document.getElementById('sldFPlant');
  const dSel=document.getElementById('sldFDept');
  const sInp=document.getElementById('sldFSearch');
  // Reset filters on each editor open for a clean start.
  if(pSel){
    pSel.innerHTML='<option value="">All plants</option>'+plants.map(p=>`<option value="${_sldEsc(p)}">${_sldEsc(p)}</option>`).join('');
    pSel.value='';
  }
  if(dSel){
    dSel.innerHTML='<option value="">All departments</option>'+depts.map(d=>`<option value="${_sldEsc(d)}">${_sldEsc(d)}</option>`).join('');
    dSel.value='';
  }
  if(sInp) sInp.value='';
  sldApplyDeviceFilters();
}
function sldApplyDeviceFilters(){
  const p=(document.getElementById('sldFPlant')||{}).value||'';
  const d=(document.getElementById('sldFDept')||{}).value||'';
  const q=((document.getElementById('sldFSearch')||{}).value||'').trim().toLowerCase();
  const filtered=_devices.filter(dev=>{
    if(p && String(dev.plant||'')!==String(p)) return false;
    if(d && String(dev.department||'')!==String(d)) return false;
    if(q){
      const hay=((dev.name||'')+' '+(dev.host||'')+' '+(dev.department||'')+' '+(dev.plant||'')).toLowerCase();
      if(!hay.includes(q)) return false;
    }
    return true;
  });
  // Rebuild ed_device (keeps first empty/none option).
  _sldRebuildDeviceSelect('ed_device', filtered);
  if(document.getElementById('ed_devMsList')) sldMsRender('ed_device','ed_devMs');
  if(document.getElementById('ed_symMsList')) sldMsRender('ed_device','ed_symMs');
  // Rebuild formula device picker (no none option).
  _sldRebuildDeviceSelect('fb_dev', filtered, {keepFirst:false, noneLabel:null});
}
function _sldRebuildDeviceSelect(id, devices, opts){
  const sel=document.getElementById(id); if(!sel) return;
  const keepFirst = !(opts && opts.keepFirst===false);
  // Multi-select (symbol multi-meter link) me SAARE selected options bachao.
  const curSet = sel.multiple
    ? new Set([...sel.selectedOptions].map(o=>String(o.value)))
    : new Set([String(sel.value)]);
  const cur = sel.value;
  let firstHtml='';
  if(keepFirst){
    const first = sel.querySelector('option[value=""], option:first-child');
    // Keep the original first option (e.g. "— select —" / "— none —")
    if(first && (first.value==='' || sel.options.length)){
      firstHtml = `<option value="${_sldEsc(first.value)}">${_sldEsc(first.textContent)}</option>`;
    } else {
      firstHtml = '<option value="">— select —</option>';
    }
  }
  const optsHtml = devices.map(dev=>{
    const label = `${dev.name||('Device '+dev.id)}${dev.department? ' — '+dev.department : ''}`;
    return `<option value="${dev.id}" ${curSet.has(String(dev.id))?'selected':''}>${_sldEsc(label)}</option>`;
  }).join('');
  sel.innerHTML = firstHtml + optsHtml;
  // If current selection was filtered out, keep it visible so user doesn't lose it accidentally.
  if(cur && ![...sel.options].some(o=>String(o.value)===String(cur))){
    const orig=_devices.find(x=>String(x.id)===String(cur));
    if(orig){
      const label = `${orig.name||('Device '+orig.id)}${orig.department? ' — '+orig.department : ''} (current)`;
      const opt=document.createElement('option');
      opt.value=orig.id; opt.textContent=label; opt.selected=true;
      sel.appendChild(opt);
    }
  }
}

function sldCloseEditor(applied){
  if(!applied && _selNode && _selNode._editSnap){
    const s=_selNode._editSnap;
    _selNode.symbol=s.symbol; _selNode.symbolOn=s.symbolOn; _selNode.symbolOff=s.symbolOff;
    delete _selNode._editSnap;
    try{renderAll();}catch(e){}
  } else if(_selNode && _selNode._editSnap){
    delete _selNode._editSnap;
  }
  document.getElementById('sldNodeEditor').classList.add('hidden');_selNode=null;
}
// A browser can restore this exact page (with whatever it looked like a
// moment ago) from back/forward cache instead of loading it fresh — that
// doesn't re-run sldInit()'s <script>sldInit()</script> tag, so a node
// editor left open in the cached snapshot would otherwise reappear as-is.
window.addEventListener('pageshow', ()=>{
  const ed=document.getElementById('sldNodeEditor');
  if(ed) ed.classList.add('hidden');
});
document.addEventListener('keydown', (e)=>{
  if(e.key==='Escape'){
    const ed=document.getElementById('sldNodeEditor');
    if(ed && !ed.classList.contains('hidden')) sldCloseEditor();
  }
});
function sldApplyEditor(){
  const n=_selNode; if(!n)return;
  sldPushUndo();
  const g=id=>document.getElementById(id);
  if(n.type==='meter'){
    n.device_id=g('ed_device').value; n.title=g('ed_title').value.trim();
    n.field=g('ed_field').value; n.headColor=g('ed_headColor').value;
    n.valColor=g('ed_valColor').value;
    if(g('ed_bg')) n.bg=g('ed_bg').value;
  } else if(n.type==='source'){
    const _srcIds=_sldSelectedDeviceIds();
    n.device_ids=_srcIds;
    n.device_id=_srcIds[0]||'';
    n.title=g('ed_title').value.trim();
    n.icon=g('ed_icon').value; n.color=g('ed_color').value; n.field=g('ed_field').value;
    if(g('ed_iconSize'))   n.iconSize  = parseFloat(g('ed_iconSize').value)||20;
    if(g('ed_iconColor'))  n.iconColor = g('ed_iconColor').value;
    if(g('ed_srcBw'))      n.bw        = (g('ed_srcBw').value===''? null : (parseFloat(g('ed_srcBw').value)||0));
    if(g('ed_iconBox'))    n.iconBox   = parseFloat(g('ed_iconBox').value)||48;
    if(g('ed_iconBg'))     n.iconBg    = g('ed_iconBg').value;
    if(g('ed_bgSrc'))      n.bg        = g('ed_bgSrc').value;
    if(g('ed_titleSize'))  n.titleSize = parseFloat(g('ed_titleSize').value)||10;
    if(g('ed_titleColor')) n.titleColor= g('ed_titleColor').value;
    if(g('ed_valSizeSrc')) n.valSize   = parseFloat(g('ed_valSizeSrc').value)||13;
    if(g('ed_valColorSrc'))n.valColor  = g('ed_valColorSrc').value;
    if(g('ed_valDecSrc'))  n.valDecimals = g('ed_valDecSrc').value;
    if(g('ed_unitPos'))    n.unitPos   = g('ed_unitPos').value;
    if(g('ed_unitDx'))     n.unitDx    = parseFloat(g('ed_unitDx').value)||0;
    if(g('ed_unitDy'))     n.unitDy    = parseFloat(g('ed_unitDy').value)||0;
    if(g('ed_unitSize'))   n.unitSize  = parseFloat(g('ed_unitSize').value)||10;
    if(g('ed_unitColor'))  n.unitColor = g('ed_unitColor').value;
    if(g('ed_cardBorder')) n.cardBorder = g('ed_cardBorder').value;
    if(g('ed_cardBw'))     n.cardBw     = parseFloat(g('ed_cardBw').value)||0;
    if(g('ed_cardRadius')) n.cardRadius = parseFloat(g('ed_cardRadius').value)||0;
    if(g('ed_cardW'))      n.cardW      = parseFloat(g('ed_cardW').value)||96;
  } else if(n.type==='symbol'){
    n.color=g('ed_color').value;
    n.label=g('ed_label').value.trim();
    const _ids=_sldSelectedDeviceIds();
    n.device_ids=_ids;
    n.device_id=_ids[0]||'';
    n.field=g('ed_field').value;
    n.valPos = g('ed_valPos') ? g('ed_valPos').value : (n.valPos || 'bottom');
    n.valDx = g('ed_valDx') ? (parseFloat(g('ed_valDx').value)||0) : (n.valDx||0);
    n.valDy = g('ed_valDy') ? (parseFloat(g('ed_valDy').value)||0) : (n.valDy||0);
    n.valColor = g('ed_valColorSym') ? g('ed_valColorSym').value : (n.valColor || '#b45309');
    n.valSize = g('ed_valSize') ? (parseFloat(g('ed_valSize').value)||12) : (n.valSize||12);
    n.valDecimals = g('ed_valDecimals') ? g('ed_valDecimals').value : (n.valDecimals ?? 'auto');
    if(g('ed_unitPos'))   n.unitPos   = g('ed_unitPos').value;
    if(g('ed_unitDx'))    n.unitDx    = parseFloat(g('ed_unitDx').value)||0;
    if(g('ed_unitDy'))    n.unitDy    = parseFloat(g('ed_unitDy').value)||0;
    if(g('ed_unitSize'))  n.unitSize  = parseFloat(g('ed_unitSize').value)||10;
    if(g('ed_unitColor')) n.unitColor = g('ed_unitColor').value;
    const hasDev = !!(n.device_id && String(n.device_id).trim()!=='');
    if(hasDev && g('ed_symbolOff') && g('ed_symbolOn')){
      n.symbolOff = g('ed_symbolOff').value || n.symbol || 'switch';
      n.symbolOn  = g('ed_symbolOn').value  || n.symbol || 'switchClosed';
      // keep base symbol as OFF/open for stable rendering baseline
      const previewMode = g('ed_symPreview') ? g('ed_symPreview').value : 'off';
      n.symbol = (previewMode === 'on') ? n.symbolOn : n.symbolOff;
    } else {
      n.symbol = g('ed_symbol') ? g('ed_symbol').value : (n.symbol || 'switch');
      delete n.symbolOff;
      delete n.symbolOn;
    }
  } else if(n.type==='breaker'){
    n.device_id=g('ed_device').value; n.label=g('ed_label').value.trim();
  } else if(n.type==='label'){
    n.text=g('ed_text').value; n.color=g('ed_color').value;
    n.size=parseInt(g('ed_size').value)||16; n.bold=g('ed_bold').checked;
  } else if(n.type==='busbar'){
    n.width=parseInt(g('ed_width').value)||300; n.thick=parseInt(g('ed_thick').value)||4;
    n.color=g('ed_color').value;
  } else if(n.type==='connector'){
    n.length=parseInt(g('ed_length').value)||60; n.thick=parseInt(g('ed_thick').value)||3;
    n.color=g('ed_color').value; n.vertical=g('ed_vertical').checked;
  } else if(n.type==='wire'){
    n.length=parseInt(g('ed_length').value)||120; n.thick=parseInt(g('ed_thick').value)||3;
    n.vertical=g('ed_vertical').checked; n.device_id=g('ed_device').value;
    n.onColor=g('ed_onColor').value; n.offColor=g('ed_offColor').value;
    n.flow=g('ed_flow').checked; n.flowSpeed=parseFloat(g('ed_flowSpeed').value)||2;
  } else if(n.type==='summary'){
    n.label=g('ed_label').value; n.field=g('ed_field').value;
    n.unit=g('ed_unit').value; n.color=g('ed_color').value;
  } else if(n.type==='kpi'){
    n.device_id=g('ed_device').value; n.label=g('ed_label').value;
    n.field=g('ed_field').value; n.unit=g('ed_unit').value;
    n.valColor=g('ed_valColor').value;
  } else if(n.type==='lamp'){
    n.device_id=g('ed_device').value; n.label=g('ed_label').value;
    n.onColor=g('ed_onColor').value; n.offColor=g('ed_offColor').value;
  } else if(n.type==='formula'){
    n.label=g('ed_label').value; n.expr=g('ed_expr').value;
    n.unit=g('ed_unit').value; n.valColor=g('ed_valColor').value;
    n.decimals=parseInt(g('ed_decimals').value)||0;
  } else if(n.type==='image'){
    n.w=parseInt(g('ed_w').value)||140;
    n.h=parseInt(g('ed_h').value)||0;
  } else if(n.type==='shape'){
    n.shape=g('ed_shape').value;
    n.w=parseInt(g('ed_w').value)||160;
    n.h=parseInt(g('ed_h').value)||100;
    n.fill=g('ed_fill').value; n.border=g('ed_border').value;
    n.bw=parseInt(g('ed_bw').value); if(isNaN(n.bw)) n.bw=1;
    n.radius=parseInt(g('ed_radius').value)||0;
    n.opacity=parseFloat(g('ed_opacity').value); if(isNaN(n.opacity)) n.opacity=1;
  } else if(n.type==='gauge' || n.type==='bar' || n.type==='donut' || n.type==='trend'
            || n.type==='tank' || n.type==='led' || n.type==='card3d'){
    n.device_id=g('ed_device').value; n.label=g('ed_label').value;
    n.field=g('ed_field').value; n.color=g('ed_color').value; n.unit=g('ed_unit').value;
    if(g('ed_min')) n.min=parseFloat(g('ed_min').value)||0;
    if(g('ed_max')) n.max=parseFloat(g('ed_max').value)||1;
    if(n.type==='trend') n._hist=[];
  } else if(n.type==='input'){
    n.label=g('ed_label').value;
    n.device_id=g('ed_device')?g('ed_device').value:'';
    n.tag=g('ed_tag')?g('ed_tag').value:'';
    n.control=g('ed_control')?g('ed_control').value:'number';
    n.fc=g('ed_fc')?g('ed_fc').value:'';
    n.unit=g('ed_unit').value; n.valColor=g('ed_valColor').value;
  }
  if(g('ed_scale')) n.scale=parseFloat(g('ed_scale').value)||1;
  if(g('ed_posX')) n.x = Math.max(0, parseFloat(g('ed_posX').value)||0);
  if(g('ed_posY')) n.y = Math.max(0, parseFloat(g('ed_posY').value)||0);
  // Universal appearance (box/widget nodes)
  if(g('ed_u_bg')){
    n.bg=g('ed_u_bg').value;
    n.border=g('ed_u_border').value;
    n.textColor=g('ed_u_text').value;
    n.labelColor=g('ed_u_label').value;
    const _bw=g('ed_u_bw').value;   n.bw       = (_bw===''? null : (parseInt(_bw)||0));
    const _fs=g('ed_u_font').value;  n.fontSize = (_fs===''? null : (parseInt(_fs)||null));
    const _w=g('ed_u_w').value;      n.w        = (_w===''?  undefined : (parseInt(_w)||undefined));
    const _h=g('ed_u_h').value;      n.h        = (_h===''?  undefined : (parseInt(_h)||undefined));
  }
  sldCloseEditor(true); renderAll(); pollLive();
}
function _sldReplaceImage(nodeId){
  const node=SLD.nodes.find(x=>x.id===nodeId); if(!node)return;
  const inp=document.createElement('input');
  inp.type='file'; inp.accept='image/*';
  inp.onchange=()=>{
    const file=inp.files[0]; if(!file)return;
    if(file.size>1500000){ alert('Image too large (max ~1.5MB).'); return; }
    const reader=new FileReader();
    reader.onload=e=>{ node.src=e.target.result; renderAll(); };
    reader.readAsDataURL(file);
  };
  inp.click();
}
function sldDeleteNode(){
  if(!_selNode)return;
  sldPushUndo();
  SLD.nodes=SLD.nodes.filter(n=>n.id!==_selNode.id);
  sldCloseEditor(true); renderAll();
}

/* ── Dashboard extra features ─────────────────────────────────────── */
function sldInputChange(el){
  const node=SLD.nodes.find(x=>x.id===el.dataset.id);
  if(node){ node.value=el.value; }
}

/* ── HMI write: load a device's tags into the input editor ───────── */
function _sldEsc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

/* Dynamically populate a "Value to display" dropdown with EVERY real tag the
   selected meter has (voltages, currents, THD%, kWh, etc.) — plus the virtual
   "Today kWh" option — instead of a fixed kW/PF/L1V shortlist. Called once
   when the editor opens, and again whenever the Device dropdown changes. */
async function _sldLoadFieldOptions(deviceId, currentField, selectId){
  const sel=document.getElementById(selectId); if(!sel) return;
  const cur = (currentField!=null) ? currentField : sel.value;
  const noneOpt = `<option value="" ${(!cur)?'selected':''}>— None (link/status only, no value) —</option>`;
  if(!deviceId){
    sel.innerHTML = noneOpt
      + `<option value="todayKWh" ${cur==='todayKWh'?'selected':''}>\ud83d\udcc5 Today kWh (resets daily)</option>`
      + `<option value="kW" ${cur==='kW'?'selected':''}>kW (Active Power)</option>`
      + `<option value="kWh" ${cur==='kWh'?'selected':''}>Total kWh (cumulative)</option>`
      + `<option value="PF" ${cur==='PF'?'selected':''}>PF (Power Factor)</option>`;
    return;
  }
  sel.innerHTML = '<option value="">Loading tags\u2026</option>';
  try{
    const tags = await fetch('/api/tags').then(r=>r.json()).catch(()=>[]);
    const mine = tags.filter(t=>String(t.device_id)===String(deviceId)).map(t=>t.name);
    let opts = [noneOpt];
    opts.push(`<option value="todayKWh" ${cur==='todayKWh'?'selected':''}>\ud83d\udcc5 Today kWh (resets daily)</option>`);
    if(mine.length){
      opts.push('<optgroup label="This meter\u2019s tags">');
      mine.forEach(nm=>{ opts.push(`<option value="${_sldEsc(nm)}" ${cur===nm?'selected':''}>${_sldEsc(nm)}</option>`); });
      opts.push('</optgroup>');
    }
    // Keep an already-saved legacy alias (kW/kWh/PF/L1V/L1A) selectable even
    // though it isn't a real tag name, so existing widgets don't look blank.
    if(cur && cur!=='todayKWh' && !mine.includes(cur)){
      const aliasLabels={kW:'kW (Active Power, legacy)',kWh:'Total kWh (cumulative, legacy)',PF:'PF (Power Factor, legacy)',L1V:'L1 Voltage (legacy)',L1A:'L1 Current (legacy)'};
      opts.splice(1,0,`<option value="${_sldEsc(cur)}" selected>${_sldEsc(aliasLabels[cur]||cur)}</option>`);
    }
    sel.innerHTML = opts.join('');
  }catch(e){ sel.innerHTML = '<option value="">\u2014 could not load tags \u2014</option>'; }
}

/* ── Chart widget: tag-picker for editor ── */
/* ── HMI write: load a device's tags into the input editor ───────── */
async function _sldLoadInputTags(deviceId, selected){
  const sel=document.getElementById('ed_tag'); if(!sel) return;
  if(!deviceId){ sel.innerHTML='<option value="">— select a device first —</option>'; return; }
  try{
    const tags=await fetch('/api/tags').then(r=>r.json()).catch(()=>[]);
    const mine=tags.filter(t=>String(t.device_id)===String(deviceId));
    sel.innerHTML='<option value="">— select —</option>'+mine.map(t=>{
      const rt=(t.reg_type||'holding');
      const ro=(rt==='input'||rt==='discrete');
      return `<option value="${t.name}" ${String(t.name)===String(selected)?'selected':''} ${ro?'disabled':''}>${t.name} · ${rt}${ro?' (read-only)':''}</option>`;
    }).join('');
  }catch(e){ sel.innerHTML='<option value="">— could not load tags —</option>'; }
}

/* ── HMI write: numeric set-point ────────────────────────────────── */
async function sldWriteValue(nodeId){
  const node=SLD.nodes.find(x=>x.id===nodeId); if(!node||!node.device_id||!node.tag) return;
  const field=document.querySelector(`.sld-input-field[data-id="${nodeId}"]`);
  const val=field?field.value:node.value;
  if(val===''||val==null||isNaN(parseFloat(val))){ alert('Enter a numeric value to write.'); return; }
  const dev=_devices.find(d=>String(d.id)===String(node.device_id))||{};
  if(!confirm(`Write ${val} to "${node.tag}" on ${dev.name||('device '+node.device_id)}?\n\nThis sends a command to live equipment.`)) return;
  await _sldDoWrite(node, parseFloat(val));
}

/* ── HMI write: ON/OFF coil toggle ───────────────────────────────── */
async function sldWriteToggle(nodeId){
  const node=SLD.nodes.find(x=>x.id===nodeId); if(!node||!node.device_id||!node.tag) return;
  const cur=String(node.value)==='1'||node.value===true;
  const next=cur?0:1;
  const dev=_devices.find(d=>String(d.id)===String(node.device_id))||{};
  if(!confirm(`Turn ${node.tag} ${next?'ON':'OFF'} on ${dev.name||('device '+node.device_id)}?\n\nThis sends a command to live equipment.`)) return;
  if(await _sldDoWrite(node, next)){ node.value=next; renderAll(); }
}

async function _sldDoWrite(node, value){
  try{
    const r=await fetch(`/api/device/${node.device_id}/write`,{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({tag:node.tag, value, fc:node.fc||''})
    });
    const j=await r.json().catch(()=>({}));
    if(r.ok && j.ok){
      node.value=value;
      (typeof toast!=='undefined') && toast('Write OK → '+node.tag,'ok');
      return true;
    }
    alert('Write failed: '+(j.message||j.error||('HTTP '+r.status)));
    return false;
  }catch(e){ alert('Write failed: '+e.message); return false; }
}
/* Formula builder — inserts {id:field} tokens so users never type syntax */
function _fbExpr(){ return document.getElementById('ed_expr'); }
function fbInsertAt(text){
  /* Insert text at the textarea cursor position (or append if nothing focused). */
  const el=_fbExpr(); if(!el) return;
  el.focus();
  const s=el.selectionStart, e=el.selectionEnd;
  const v=el.value;
  el.value = v.slice(0,s) + text + v.slice(e);
  el.selectionStart = el.selectionEnd = s + text.length;
  fbPreview();
}
function fbInsertMeter(){
  const dev=document.getElementById('fb_dev');
  const field=document.getElementById('fb_field');
  if(!dev||!field||!dev.value||!field.value){ return; }
  // Use device name short alias {DeviceName:TagName} for human readability in
  // preview, but store as {device_id:field} so live polling can resolve it.
  const token=`{${dev.value}:${field.value}}`;
  fbInsertAt(token);
}
function fbOp(op){ fbInsertAt(op); }  // kept for backward compat
function fbClear(){
  const el=_fbExpr(); if(el){ el.value=''; fbPreview(); }
}
function fbPreview(){
  const el=_fbExpr(); const pv=document.getElementById('fb_preview');
  if(!el||!pv) return;
  const raw = el.value.trim();
  if(!raw){ pv.textContent='Preview will appear here…'; pv.style.color='#64748b'; return; }
  // Human-readable: replace {id:field} with "DeviceName · field"
  const human=raw.replace(/\{(\d+):([^}]+)\}/g,(m,id,f)=>{
    const d=_devices.find(x=>String(x.id)===String(id));
    return '\u300c' + (d?d.name:'#'+id) + ' \u00b7 ' + f + '\u300d';
  });
  // Validate: no raw tag tokens remain after replacement attempt and only safe chars
  const testFill = raw.replace(/\{(\d+):([^}]+)\}/g,'1');
  const safeChars = /^[-+*/()0-9.\s]+$/.test(testFill);
  if(!safeChars){
    pv.innerHTML = '\u26a0\ufe0f Only numbers, meter tags <code>{id:tag}</code>, and operators ( + - * / ) are allowed.';
    pv.style.color='#f87171'; return;
  }
  pv.textContent = '\u2192 ' + human;
  pv.style.color='#94a3b8';
}
function sldDuplicate(){
  if(!_selNode){ alert('Select a node first (click it in Edit Mode).'); return; }
  sldPushUndo();
  const copy=JSON.parse(JSON.stringify(_selNode));
  copy.id='n'+Date.now()+Math.floor(Math.random()*1000);
  copy.x=(copy.x||40)+24; copy.y=(copy.y||40)+24;
  SLD.nodes.push(copy);
  renderAll();
}
/* ── Personal symbol library ───────────────────────────────────────── */
let _symLib=[], _symLibAdded=0;
async function _loadSymLib(){
  try{
    const r=await fetch('/api/symbol_library').then(r=>r.json());
    _symLib=r.symbols||[];
  }catch(e){ _symLib=[]; }
}

// "+ Image" button now opens the symbol library picker.
function sldAddImage(){
  if(!_editMode){ alert('Turn on Edit Mode first.'); return; }
  openSymLib();
}

async function openSymLib(){
  _symLibAdded=0;
  await _loadSymLib();
  let modal=document.getElementById('symLibModal');
  if(!modal){
    modal=document.createElement('div');
    modal.id='symLibModal';
    modal.style.cssText='position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:60;display:flex;align-items:center;justify-content:center';
    document.body.appendChild(modal);
  }
  const isAdmin=(typeof IS_ADMIN!=='undefined' && IS_ADMIN);
  modal.innerHTML=`
    <div style="background:#ffffff;border:1px solid #dde3ec;border-radius:16px;width:100%;max-width:640px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column;margin:16px">
      <div style="padding:16px 20px;border-bottom:1px solid #dde3ec;display:flex;align-items:center;justify-content:between;gap:10px">
        <div style="flex:1">
          <div style="color:#0f1729;font-weight:700;font-size:1.05rem">Symbol Library</div>
          <div style="color:#64748b;font-size:.78rem">Click a symbol to add it. ${isAdmin?'Upload your own (e.g. exported from Symbol Factory).':''}</div>
          <div id="symLibCount" style="color:#047857;font-size:.74rem;font-weight:600;margin-top:2px;display:none"></div>
        </div>
        ${isAdmin?`<button onclick="document.getElementById('symLibFile').click()" class="btn btn-amber text-sm px-3 py-2">＋ Upload Symbols</button>
        <input type="file" id="symLibFile" accept="image/*" multiple style="display:none" onchange="symLibUpload(this)">`:''}
        <button onclick="document.getElementById('symLibModal').remove()" class="btn btn-ghost text-sm px-3 py-2">✕</button>
      </div>
      <div id="symLibGrid" style="padding:16px 20px;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:12px">
        ${_renderSymLibGrid(isAdmin)}
      </div>
    </div>`;
}

function _renderSymLibGrid(isAdmin){
  if(!_symLib.length){
    return `<div style="grid-column:1/-1;text-align:center;color:#64748b;padding:30px 0;font-size:.85rem">
      No saved symbols yet.${isAdmin?'<br>Click <b style="color:#b45309">＋ Upload Symbols</b> to add images (you can select many at once).':''}
      <br><br><span style="color:#475569">Tip: in Symbol Factory, use "Copy as SVG" or "Export as PNG", then upload here.</span>
    </div>`;
  }
  return _symLib.map(s=>`
    <div style="position:relative;background:#f8fafc;border:1px solid #dde3ec;border-radius:10px;padding:8px;text-align:center;cursor:pointer;transition:border .15s"
         onmouseover="this.style.borderColor='#b45309'" onmouseout="if(!this.querySelector('.symlib-added')||this.querySelector('.symlib-added').style.opacity!=='1')this.style.borderColor='#dde3ec'"
         onclick="symLibPlace('${s.id}', event)" title="${s.name}">
      <img src="${s.src}" style="width:100%;height:56px;object-fit:contain" draggable="false">
      <div style="color:#64748b;font-size:.65rem;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.name}</div>
      ${isAdmin?`<button onclick="event.stopPropagation();symLibDelete('${s.id}')"
        style="position:absolute;top:2px;right:2px;background:#7f1d1d;color:#fff;border:none;border-radius:5px;width:18px;height:18px;font-size:11px;cursor:pointer;line-height:1">✕</button>`:''}
    </div>`).join('');
}

async function symLibUpload(inp){
  const files=[...inp.files]; if(!files.length) return;
  const items=[];
  let skipped=0;
  for(const f of files){
    if(f.size>1500000){ skipped++; continue; }
    const src=await new Promise(res=>{ const r=new FileReader(); r.onload=e=>res(e.target.result); r.readAsDataURL(f); });
    items.push({name:f.name.replace(/\.[^.]+$/,'').slice(0,60), src});
  }
  if(!items.length){ alert('No valid images (each must be under ~1.5MB).'); return; }
  try{
    await fetch('/api/symbol_library',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})});
    await _loadSymLib();
    const grid=document.getElementById('symLibGrid');
    if(grid) grid.innerHTML=_renderSymLibGrid(typeof IS_ADMIN!=='undefined'&&IS_ADMIN);
    if(skipped) alert(skipped+' image(s) skipped (over ~1.5MB). The rest were added.');
  }catch(e){ alert('Upload failed — please retry with smaller images.'); }
}

async function symLibDelete(id){
  try{
    await fetch('/api/symbol_library/'+id,{method:'DELETE'});
    _symLib=_symLib.filter(s=>s.id!==id);
    const grid=document.getElementById('symLibGrid');
    if(grid) grid.innerHTML=_renderSymLibGrid(true);
  }catch(e){}
}

function symLibPlace(id, ev){
  const s=_symLib.find(x=>x.id===id);
  if(!s){ alert('Symbol not found — try reopening the library.'); return; }
  // Make sure we're in edit mode BEFORE adding, so the canvas is interactive.
  if(!_editMode){
    const cb=document.getElementById('sldEditMode');
    if(cb){ cb.checked=true; }
    _editMode=true;
    const hint=document.getElementById('sldHint'); if(hint) hint.style.display='block';
  }
  const cnt=SLD.nodes.length;
  const tile=ev&&ev.currentTarget?ev.currentTarget:null;   // capture now (async below)
  const _finish=(w,h)=>{
    const node={id:'n'+Date.now(),type:'image',x:40+((cnt*30)%300),y:40+((cnt*26)%220),
                src:s.src,w:w,h:h,scale:1};
    SLD.nodes.push(node);
    _selNode=node;            // select it so it's highlighted when modal closes
    renderAll();
    // Visual confirmation on the clicked tile so the user knows it worked.
    try{
      if(tile){
        const old=tile.style.borderColor;
        tile.style.borderColor='#047857';
        let badge=tile.querySelector('.symlib-added');
        if(!badge){
          badge=document.createElement('div');
          badge.className='symlib-added';
          badge.textContent='✓ Added';
          badge.style.cssText='position:absolute;bottom:2px;left:2px;right:2px;background:#047857;color:#ffffff;font-size:.6rem;font-weight:700;border-radius:4px;padding:1px 0;text-align:center';
          tile.appendChild(badge);
        }
        badge.style.opacity='1';
        setTimeout(()=>{ tile.style.borderColor=old||'#dde3ec'; if(badge) badge.style.opacity='0'; }, 1000);
      }
    }catch(e){}
    const hdr=document.getElementById('symLibCount');
    if(hdr){ _symLibAdded=(_symLibAdded||0)+1; hdr.textContent=`${_symLibAdded} added to diagram — close ✕ to view & arrange`; hdr.style.display='block'; }
  };
  // Preload the image to get its real pixel size, then place with CONCRETE w/h.
  // (Placing with h:0 / height:auto was leaving some images collapsed to a box.)
  const probe=new Image();
  probe.onload=()=>{
    let w=probe.naturalWidth||140, h=probe.naturalHeight||100;
    const MAX=180;                          // cap initial size; user can resize later
    if(w>MAX||h>MAX){ const k=MAX/Math.max(w,h); w=Math.max(24,Math.round(w*k)); h=Math.max(24,Math.round(h*k)); }
    _finish(w,h);
  };
  probe.onerror=()=>_finish(140,100);
  probe.src=s.src;
}
function sldAlign(dir){
  if(!_selNode){ alert('Select a node first.'); return; }
  sldPushUndo();
  const cv=document.getElementById('sldCanvas');
  if(dir==='left')   _selNode.x=12;
  if(dir==='top')    _selNode.y=12;
  if(dir==='center'){
    const w=cv?cv.clientWidth:1000;
    _selNode.x=Math.max(0,Math.round(w/2/_sldZoom-70));
  }
  renderAll(); sldRefreshSelection();
}

function sldAlignSelected(dir){
  const ids = Array.from(_selIds||[]);
  if(ids.length < 2){ alert('Select 2 or more nodes first (Shift+click or drag-select).'); return; }
  sldPushUndo();
  const nodes = ids.map(id=>SLD.nodes.find(n=>n.id===id)).filter(Boolean);
  if(nodes.length<2) return;
  const ref = _selNode && ids.includes(_selNode.id) ? _selNode : nodes[0];
  if(dir==='h'){ // align horizontally in one line (same Y)
    nodes.forEach(n=>{ n.y = ref.y; });
  } else if(dir==='v'){ // align vertically in one line (same X)
    nodes.forEach(n=>{ n.x = ref.x; });
  }
  renderAll(); sldRefreshSelection();
}
function sldClearAll(){
  if(!SLD.nodes.length){ return; }
  if(!confirm('Remove ALL nodes from the diagram? This cannot be undone (until you re-save).')) return;
  sldPushUndo();
  SLD.nodes=[]; sldCloseEditor(); renderAll();
}
let _zoomActive=true;
function sldZoom(delta){
  _autoFit = false;                 // manual zoom overrides auto-fit
  _sldZoom=Math.min(2,Math.max(0.4,_sldZoom+delta));
  const cv=document.getElementById('sldCanvas');
  const inner=document.getElementById('sldInner')||document.getElementById('sldCanvas');
  if(cv) cv.style.overflow='auto';
  if(inner){
    inner.style.transformOrigin='0 0';
    inner.style.transform=`scale(${_sldZoom})`;
  }
  const lbl=document.getElementById('sldZoomLbl');
  if(lbl) lbl.textContent=Math.round(_sldZoom*100)+'%';
}
/* Re-enable auto-fit (fit the whole diagram to the screen). */
function sldFitScreen(){
  _autoFit = true;
  applyFit();
}
/* Admin: set the dashboard/canvas background color (saved with the layout). */
function sldSetBg(color){
  sldPushUndo();
  SLD.bg = color;
  const cv=document.getElementById('sldCanvas');
  if(cv) cv.style.background = color;
}
/* ── Layering: bring the selected node to front / send to back ───── */
function sldBringFront(){
  if(!_selNode){ alert('Select an item first.'); return; }
  sldPushUndo();
  SLD.nodes = SLD.nodes.filter(n=>n.id!==_selNode.id);
  SLD.nodes.push(_selNode);
  renderAll(); pollLive();
  if(typeof toast!=='undefined') toast('Brought to front');
}
function sldSendBack(){
  if(!_selNode){ alert('Select an item first.'); return; }
  sldPushUndo();
  SLD.nodes = SLD.nodes.filter(n=>n.id!==_selNode.id);
  SLD.nodes.unshift(_selNode);
  renderAll(); pollLive();
  if(typeof toast!=='undefined') toast('Sent to back');
}
/* ── Page size: define a fixed design page (W×H), auto-fit scales it ─ */
function sldApplyPageSize(){
  const inner=document.getElementById('sldInner'); if(!inner) return;
  if(SLD.pageW && SLD.pageH){
    inner.style.width = SLD.pageW+'px';
    inner.style.height = SLD.pageH+'px';
    inner.style.background = SLD.bg || '#f8fafc';
    inner.style.boxShadow = '0 0 0 1px #dde3ec';
  } else {
    inner.style.width=''; inner.style.height=''; inner.style.boxShadow='';
  }
}
function sldSetPageSize(){
  sldPushUndo();
  const w=parseInt(document.getElementById('sldPageW').value)||0;
  const h=parseInt(document.getElementById('sldPageH').value)||0;
  if(w>0 && h>0){ SLD.pageW=w; SLD.pageH=h; } else { SLD.pageW=0; SLD.pageH=0; }
  renderAll();
  if(typeof toast!=='undefined') toast(w>0&&h>0?`Page set to ${w}×${h}`:'Page size cleared (auto)');
}
function sldToggleGrid(){
  const on=document.getElementById('sldGrid').checked;
  const cv=document.getElementById('sldCanvas');
  if(!cv)return;
  if(on){
    cv.style.backgroundImage='linear-gradient(#dde3ec 1px,transparent 1px),linear-gradient(90deg,#dde3ec 1px,transparent 1px)';
    cv.style.backgroundSize='24px 24px';
  } else {
    cv.style.backgroundImage='none';
  }
}
function _snap(v){
  const on=document.getElementById('sldSnap');
  const step = window._sldSnapStep || 4;
  return (on&&on.checked)? Math.round(v/step)*step : v;
}

/* ── Save ────────────────────────────────────────────────────────── */
async function sldSave(){
  const btn=event&&event.target?event.target:null;
  const orig=btn?btn.textContent:'';
  if(btn){ btn.textContent='Saving…'; btn.disabled=true; }
  try{
    SLD.id=_curPageId;
    const body=JSON.stringify(SLD);
    const r=await fetch('/api/sld'+(_curPageId?('?page='+encodeURIComponent(_curPageId)):''),{method:'POST',
      headers:{'Content-Type':'application/json'}, body});
    if(r.ok){
      if(btn){ btn.textContent='✓ Saved'; setTimeout(()=>{btn.textContent=orig;btn.disabled=false;},1200); }
    }else{
      const txt=await r.text().catch(()=>'');
      alert('Could not save the layout (server said '+r.status+').\n'+
            (body.length>2000000?'Your diagram has large images — try smaller images.':txt.slice(0,200)));
      if(btn){ btn.textContent=orig; btn.disabled=false; }
    }
  }catch(e){
    alert('Could not save the layout: '+e.message+
          '\nIf you added images, they may be too large. Use smaller images.');
    if(btn){ btn.textContent=orig; btn.disabled=false; }
  }
}
