/* ================================================================
   app.js — shared client utilities for the Energy SCADA UI
   ================================================================ */

/* ---- Sidebar: hidden by default, arrow shows/hides it ---------- */
(function () {
  const sidebar = document.getElementById('sidebar');
  const arrow   = document.getElementById('sidebarArrow');   // floating ›  (show)
  const hideBtn = document.getElementById('sidebarToggle');   // in-menu  ‹  (hide)
  if (!sidebar) return;

  const apply = (shown) => {
    sidebar.classList.toggle('hidden', !shown);
    if (arrow) {
      // One button at the top handles both directions: it flips to point the
      // other way and stays put, instead of a separate "Hide" button buried
      // in the menu footer.
      arrow.classList.toggle('open', shown);
      arrow.title = shown ? 'Hide menu' : 'Show menu';
      arrow.setAttribute('aria-label', arrow.title);
    }
  };
  // Always start hidden — every page load (and every fresh login) opens with
  // the full width available for the plant screens. The previous state is
  // deliberately NOT remembered.
  apply(false);

  if (arrow) arrow.addEventListener('click', (e) => {
    e.stopPropagation();
    apply(sidebar.classList.contains('hidden'));   // toggle
  });
  if (hideBtn) hideBtn.addEventListener('click', (e) => { e.stopPropagation(); apply(false); });

  // Clicking anywhere in the page content closes the menu again, so it
  // behaves like an overlay: open it, pick a page or glance at it, then click
  // away. Clicks INSIDE the sidebar are ignored so links still work.
  document.addEventListener('click', (e) => {
    if (sidebar.classList.contains('hidden')) return;
    if (sidebar.contains(e.target)) return;
    if (arrow && arrow.contains(e.target)) return;
    apply(false);
  });

  // Esc closes the menu
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sidebar.classList.contains('hidden')) apply(false);
  });
})();

/* ---- Live clock ------------------------------------------------ */
(function () {
  const el = document.getElementById('clock');
  if (!el) return;
  const tick = () => { el.textContent = new Date().toLocaleTimeString(); };
  tick(); setInterval(tick, 1000);
})();

/* ---- Toast notifications --------------------------------------- */
function toast(msg, type = 'ok') {
  const wrap = document.getElementById('toasts');
  if (!wrap) return alert(msg);
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3200);
}

/* ---- Tiny fetch wrapper ---------------------------------------- */
const api = {
  async get(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.json();
  },
  async send(method, url, body) {
    const r = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
  },
  post(u, b) { return this.send('POST', u, b); },
  put(u, b) { return this.send('PUT', u, b); },
  del(u) { return this.send('DELETE', u); },
};

/* ---- Loading skeletons ----------------------------------------- *
   Any element with data-skeleton="type:count" is filled with shimmer
   placeholders on page load; the page's own render (innerHTML=…) then
   replaces them the moment real data arrives. Types: card | kpi | group.
   ---------------------------------------------------------------- */
(function () {
  const shapes = {
    card: () =>
      '<div class="skeleton sk-card">' +
        '<div class="sk-line w50"></div><div class="sk-val"></div>' +
        '<div class="sk-line w70"></div><div class="sk-line w40"></div></div>',
    kpi: () =>
      '<div class="skeleton" style="border-radius:14px;padding:18px 22px">' +
        '<div class="sk-line w40"></div>' +
        '<div class="sk-val" style="height:30px;width:72%;margin-top:14px"></div></div>',
    group: () =>
      '<div class="skeleton" style="border-radius:12px;padding:14px 16px">' +
        '<div class="sk-line w30" style="margin-bottom:14px"></div>' +
        '<div class="sk-line w70"></div><div class="sk-line w50"></div>' +
        '<div class="sk-line w70"></div><div class="sk-line w40"></div></div>',
  };
  window.Skeleton = {
    fill(el, type = 'card', n = 6) {
      if (!el) return;
      const make = shapes[type] || shapes.card;
      el.innerHTML = Array.from({ length: Math.max(1, n) }, make).join('');
    },
  };
  // Auto-inject into declared containers (app.js runs after the markup).
  document.querySelectorAll('[data-skeleton]').forEach(el => {
    const [type, n] = (el.getAttribute('data-skeleton') || '').split(':');
    window.Skeleton.fill(el, type || 'card', parseInt(n, 10) || 6);
  });
})();

/* ---- Role helper ----------------------------------------------- */
const canEdit = () => ['Admin'].includes(window.CURRENT_ROLE);

/* ---- Generic modal builder ------------------------------------- *
   buildModal({ title, fields, onSubmit }) renders a form modal.
   fields: [{ name, label, type, options?, value?, required? }]
   ---------------------------------------------------------------- */
function openModal({ title, fields, values = {}, submitText = 'Save', onSubmit }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg show';
  const fieldHtml = fields.map(f => {
    const val = values[f.name] ?? f.value ?? '';
    if (f.type === 'select') {
      const opts = f.options.map(o => {
        const [v, lbl] = Array.isArray(o) ? o : [o, o];
        return `<option value="${v}" ${String(v) === String(val) ? 'selected' : ''}>${lbl}</option>`;
      }).join('');
      return `<label class="fld"><span>${f.label}</span>
              <select class="inp" name="${f.name}">${opts}</select></label>`;
    }
    return `<label class="fld"><span>${f.label}${f.required ? ' *' : ''}</span>
            <input class="inp" name="${f.name}" type="${f.type || 'text'}"
                   value="${val}" ${f.required ? 'required' : ''} ${f.attrs || ''}></label>`;
  }).join('');

  bg.innerHTML = `
    <div class="modal">
      <div class="panel-h"><h2>${title}</h2>
        <button class="btn btn-sm btn-ghost" data-close>✕</button></div>
      <form class="panel-pad" id="modalForm">
        ${fieldHtml}
        <div class="flex justify-end gap-2 mt-2">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button type="submit" class="btn btn-amber">${submitText}</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(bg);

  const close = () => bg.remove();
  bg.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  bg.addEventListener('click', e => { if (e.target === bg) close(); });
  bg.querySelector('#modalForm').addEventListener('submit', async e => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try { await onSubmit(fd); close(); }
    catch (err) { toast(err.message, 'err'); }
  });
}

/* ---- Confirm dialog -------------------------------------------- */
async function confirmDelete(name) {
  return window.confirm(`Delete "${name}"? This cannot be undone.`);
}

/* small inline-svg icons reused across pages */
const ICON = {
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
};

// --- Hub Energy: live server status banner (local loopback) ---
(function(){
  function ensureBanner(){
    var b=document.getElementById('hub-server-status');
    if(b) return b;
    b=document.createElement('div');
    b.id='hub-server-status';
    b.style.cssText='position:fixed;left:10px;bottom:10px;z-index:99999;padding:6px 10px;border-radius:999px;font:600 12px/1.2 sans-serif;color:#fff;background:#b45309;box-shadow:0 2px 8px rgba(0,0,0,.25);display:none';
    b.textContent='Server offline';
    document.addEventListener('DOMContentLoaded', function(){ document.body.appendChild(b); });
    if(document.body) document.body.appendChild(b);
    return b;
  }
  async function check(){
    try{
      var r = await fetch('/__hub_status__', {cache:'no-store'});
      var j = await r.json();
      var b=ensureBanner();
      if(j && j.online){ b.style.display='none'; b.textContent='Server online'; b.style.background='#15803d'; }
      else { b.style.display='block'; b.textContent='Server offline — live data unavailable (showing cached pages)'; b.style.background='#b45309'; }
    }catch(e){
      var b=ensureBanner(); b.style.display='block'; b.textContent='Server offline — live data unavailable'; b.style.background='#b45309';
    }
  }
  check();
  setInterval(check, 10000);
})();
