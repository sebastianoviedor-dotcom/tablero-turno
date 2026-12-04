/* =====================================================================
   Tablero del turno · conectado a Supabase (PostgREST)
   ===================================================================== */
const CFG = window.APP_CONFIG;
const TZ = "America/Lima";

/* ================= Íconos ================= */
const IC = {
  cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6.5 9.5h.01M17.5 14.5h.01"/>',
  receipt:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  plus:'<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  trash:'<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  smile:'<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  flame:'<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 0 2 1 3 2 3 0-3-1-5.5.5-8z"/>',
  table:'<path d="M3 9h18M6 9v10M18 9v10M7 9 8 5h8l1 4"/>',
  register:'<rect x="4" y="10" width="16" height="10" rx="2"/><path d="M7 10V5h9v5M8 14h2M12 14h2M8 17h8"/>',
  shield:'<path d="M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  sealed:'<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>'
};
const icon = (k, cls="i") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[k]||IC.target}</svg>`;

/* ================= Cliente de la base de datos ================= */
function dbError(status, body){
  const code = body && body.code, msg = (body && (body.message || body.error)) || ("Error " + status);
  if (code === "23505") return "Ya existe un registro igual (nombre o turno duplicado).";
  if (code === "23514") return "Algún dato está fuera de lo permitido (revisa longitudes y valores).";
  if (code === "23503") return "No se puede completar: el dato está relacionado con otros registros.";
  if (code === "P0001") return msg;
  if (status === 401 || status === 403) return "Sin permiso para esta operación.";
  return msg;
}
/* ---------- Autenticación (Supabase Auth, usuario + contraseña) ---------- */
const DOMINIO = "@tablero.local";
const SESSION_KEY = "tablero-sesion";
let SES = null;
try { SES = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch(e){ SES = null; }
const saveSes = s => { SES = s; try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch(e){} };
async function authCall(path, body){
  let res;
  try { res = await fetch(`${CFG.SUPABASE_URL}/auth/v1/${path}`, {method:"POST", headers:{apikey:CFG.SUPABASE_KEY, "Content-Type":"application/json"}, body:JSON.stringify(body)}); }
  catch(e){ throw new Error("Sin conexión con el servidor."); }
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(res.status === 400 || res.status === 401 ? "Usuario o contraseña incorrectos." : (d.msg || d.message || "No se pudo iniciar sesión."));
  return d;
}
const toSes = d => ({access_token:d.access_token, refresh_token:d.refresh_token, expires_at:Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
  usuario:((d.user && d.user.email) || "").replace(DOMINIO, "")});
async function login(usuario, clave){
  const u = usuario.trim().toLowerCase();
  saveSes(toSes(await authCall("token?grant_type=password", {email:u.includes("@") ? u : u + DOMINIO, password:clave})));
}
async function token(){
  if (!SES) throw new Error("Sesión no iniciada");
  if (SES.expires_at - 60 < Date.now() / 1000){
    try { const u = SES.usuario; const s = toSes(await authCall("token?grant_type=refresh_token", {refresh_token:SES.refresh_token})); s.usuario = u; saveSes(s); }
    catch(e){ logout(true); throw new Error("Tu sesión venció. Inicia sesión de nuevo."); }
  }
  return SES.access_token;
}
function logout(expired){
  saveSes(null); S.loaded = false; S.turno = null;
  showLogin(expired ? "Tu sesión venció. Inicia sesión de nuevo." : "");
}

async function api(method, path, body, prefer){
  let res;
  const tk = await token();
  try {
    res = await fetch(`${CFG.SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers:{apikey:CFG.SUPABASE_KEY, Authorization:"Bearer " + tk, "Content-Type":"application/json",
               Prefer: prefer || "return=representation"},
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch(e){ setConn(false); throw new Error("Sin conexión con la base de datos."); }
  setConn(true);
  const txt = await res.text();
  let data = null; try { data = txt ? JSON.parse(txt) : null; } catch(e){}
  if (res.status === 401){ logout(true); throw new Error("Tu sesión venció. Inicia sesión de nuevo."); }
  if (!res.ok) throw new Error(dbError(res.status, data));
  return data;
}
const q = {
  get:(p) => api("GET", p),
  post:(t, row) => api("POST", t, row).then(r => Array.isArray(r) ? r[0] : r),
  patch:(t, filt, row) => api("PATCH", `${t}?${filt}`, row),
  del:(t, filt) => api("DELETE", `${t}?${filt}`),
  rpc:(fn, args) => api("POST", `rpc/${fn}`, args)
};
function setConn(ok){
  const el = document.getElementById("conn"); if (!el) return;
  el.textContent = ok ? "Conectado" : "Sin conexión"; el.className = "conn " + (ok ? "ok" : "err");
}

/* ================= Estado ================= */
const $ = s => document.querySelector(s);
const lsGet = k => { try { return localStorage.getItem(k); } catch(e){ return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch(e){} };
const hoy = () => new Date().toLocaleDateString("en-CA", {timeZone:TZ});

const S = {
  local:null, encargados:[], areas:[], turno:null, metas:[], cl:{apertura:null, cierre:null}, hist:[],
  fecha:hoy(), tipo:["Mañana","Tarde","Noche"].includes(lsGet("tablero-tipo")) ? lsGet("tablero-tipo") : "Mañana",
  loaded:false
};
let mode = "operar", tab = ["metas","apertura","cierre","historial","ajustes"].includes(lsGet("tablero-tab")) ? lsGet("tablero-tab") : "metas";
const readOnly = false;

/* ================= Utilidades ================= */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const nf = n => (Math.round(n * 100) / 100).toLocaleString("es-PE", {maximumFractionDigits:2});
const cur = () => (S.local && S.local.moneda) || "S/";
function fmt(m, v){
  if (m.tipo === "money") return `${cur()} ${nf(v)}`.trim();
  if (m.tipo === "min") return `${nf(v)} min`;
  if (m.tipo === "pct") return `${nf(v)} %`;
  return nf(v);
}
const hhmm = d => new Date(d).toLocaleTimeString("es-PE", {hour:"2-digit", minute:"2-digit", hour12:false, timeZone:TZ});
const fechaCorta = f => new Date(f + "T12:00:00").toLocaleDateString("es-PE", {weekday:"short", day:"2-digit", month:"short", year:"numeric"});
const byOrden = (a, b) => (a.orden ?? 0) - (b.orden ?? 0);
function toast(t){ const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove("show"), 3200); }
function modal(title, text, actions){
  $("#m-title").textContent = title; $("#m-text").textContent = text;
  const row = $("#m-actions"); row.innerHTML = "";
  actions.forEach(a => {
    const b = document.createElement("button"); b.className = "tool " + (a.cls || ""); b.textContent = a.label;
    b.onclick = () => { $("#modal").classList.remove("show"); a.fn && a.fn(); };
    row.appendChild(b);
  });
  $("#modal").classList.add("show");
  row.lastChild && row.lastChild.focus();
}
const confirmar = (title, text, label, fn) => modal(title, text, [{label:"Cancelar"}, {label, cls:"danger", fn}]);
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") $("#modal").classList.remove("show"); });

/* Ejecuta una operación contra la base; ante error avisa y recarga el estado real */
let working = 0;
async function run(fn, {reload = true, ok} = {}){
  working++;
  try { const r = await fn(); if (ok) toast(ok); if (reload) await loadTurno(); return r; }
  catch(e){ toast(e.message || "No se pudo guardar el cambio"); try { await loadTurno(); } catch(_){} }
  finally { working--; }
}

function metaState(m){
  const a = +m.valor_actual || 0, t = +m.valor_meta || 0;
  if (m.objetivo === "down"){
    if (!a) return {pct:0, cls:"", txt:`Límite <b>${fmt(m, t)}</b>. Aún sin registro.`, ok:false};
    const pct = t ? Math.min(1, a / t) : 1;
    return a <= t ? {pct, cls:"ok", txt:`<b>Dentro del límite</b> (margen ${fmt(m, t - a)})`, ok:true}
                  : {pct:1, cls:"over", txt:`<b>Excede por ${fmt(m, a - t)}</b>`, ok:false};
  }
  const pct = t ? Math.min(1, a / t) : 0;
  return a >= t && t > 0 ? {pct, cls:"ok", txt:`<b>Meta lograda</b>${a > t ? ` (+${fmt(m, a - t)})` : ""}`, ok:true}
                         : {pct, cls:"", txt:`Faltan <b>${fmt(m, t - a)}</b> (${Math.round(pct * 100)} %)`, ok:false};
}
function clStats(c){
  const items = c ? c.tareas : [];
  const done = items.filter(i => i.completada).length;
  return {total:items.length, done, critPend:items.filter(i => i.critica && !i.completada).length, pend:items.length - done};
}

/* ================= Carga de datos ================= */
async function loadBase(){
  let loc = (await q.get("locales?select=*&order=created_at.asc&limit=1"))[0];
  if (!loc) loc = await q.post("locales", {nombre:"Mi restaurante", moneda:"S/"});
  S.local = loc;
  const [enc, areas] = await Promise.all([
    q.get(`encargados?local_id=eq.${loc.id}&select=*&order=nombre.asc`),
    q.get(`areas?local_id=eq.${loc.id}&select=*&order=orden.asc`)
  ]);
  S.encargados = enc; S.areas = areas;
}
async function loadTurno(){
  if (!S.local) return;
  const sel = "*,encargados(id,nombre),turno_metas(*),turno_checklists(*,turno_tareas(*))";
  const rows = await q.get(`turnos?local_id=eq.${S.local.id}&fecha=eq.${S.fecha}&tipo=eq.${encodeURIComponent(S.tipo)}&select=${encodeURIComponent(sel)}`);
  const t = rows[0] || null;
  S.turno = t;
  S.metas = t ? t.turno_metas.slice().sort(byOrden) : [];
  S.cl = {apertura:null, cierre:null};
  if (t) t.turno_checklists.forEach(c => { c.tareas = (c.turno_tareas || []).slice().sort((a, b) => (a.area_orden - b.area_orden) || byOrden(a, b)); S.cl[c.tipo] = c; });
  S.loaded = true;
  const [enc, areas] = await Promise.all([
    q.get(`encargados?local_id=eq.${S.local.id}&select=*&order=nombre.asc`),
    q.get(`areas?local_id=eq.${S.local.id}&select=*&order=orden.asc`)
  ]);
  S.encargados = enc; S.areas = areas;
  if (tab === "historial") await loadHist();
  render();
}
async function loadHist(){
  S.hist = await q.get(`v_resumen_turno?local_id=eq.${S.local.id}&select=*&order=fecha.desc&limit=60`);
}

/* ================= Render ================= */
function render(){
  const ae = document.activeElement, fKey = ae && ae.dataset ? ae.dataset.f : null;
  const fVal = fKey && "value" in ae ? ae.value : null, sel = fKey && ae.selectionStart != null ? [ae.selectionStart, ae.selectionEnd] : null;

  document.body.dataset.mode = mode;
  const editing = mode === "editar" && !!S.turno;
  $("#btn-mode").textContent = mode === "editar" ? "Listo, volver al turno" : "Editar plantillas";
  $("#btn-mode").classList.toggle("on", mode === "editar");
  $("#btn-mode").setAttribute("aria-pressed", mode === "editar");

  const loc = $("#local"); loc.textContent = S.local ? S.local.nombre : "Mi restaurante";
  const enc = $("#encargado");
  if (document.activeElement !== enc) enc.value = S.turno && S.turno.encargados ? S.turno.encargados.nombre : "";
  enc.disabled = !S.turno;
  $("#lista-enc").innerHTML = S.encargados.filter(e => e.activo).map(e => `<option value="${esc(e.nombre)}">`).join("");
  if (document.activeElement !== $("#fecha")) $("#fecha").value = S.fecha;
  $("#turnos").innerHTML = ["Mañana","Tarde","Noche"].map(t => `<button data-turno="${t}" aria-pressed="${S.tipo === t}">${t}</button>`).join("");

  // KPIs
  const v = S.metas.find(m => /^venta del turno/i.test(m.nombre)) || S.metas.find(m => m.tipo === "money" && m.objetivo === "up");
  const tk = S.metas.find(m => /^tickets/i.test(m.nombre));
  $("#k-venta").textContent = v ? fmt(v, v.valor_actual || 0) : "–";
  $("#k-tickets").textContent = tk ? nf(tk.valor_actual || 0) : "–";
  $("#k-prom").textContent = v && tk && +tk.valor_actual ? fmt(v, (+v.valor_actual || 0) / tk.valor_actual) : "–";
  const ms = S.metas.map(metaState);
  $("#k-metas").textContent = `${ms.filter(s => s.ok).length}/${ms.length}`;
  const f = $("#track-fill");
  if (v){
    const st = metaState(v);
    f.style.width = (st.pct * 100).toFixed(1) + "%";
    f.textContent = st.pct >= .12 ? Math.round(st.pct * 100) + " %" : "";
    f.classList.toggle("done", st.ok);
    $("#k-falta").textContent = st.ok ? "Meta de venta lograda" : `Meta ${fmt(v, v.valor_meta)}`;
  } else { f.style.width = "0%"; f.textContent = ""; $("#k-falta").textContent = ""; }
  [["#k-ap","#t-ap",S.cl.apertura],["#k-ci","#t-ci",S.cl.cierre]].forEach(([k, t, c]) => {
    const s = clStats(c), signed = c && c.firmado_en;
    $(k).textContent = signed ? "Firmado" : `${s.done}/${s.total}`; $(k).classList.toggle("ok", !!signed);
    $(t).textContent = signed ? "Firmado" : `${s.done}/${s.total}`; $(t).classList.toggle("ok", !!signed);
  });
  document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === tab));
  $("#btn-new").disabled = !S.loaded;
  tick();

  let html;
  if (!S.loaded) html = `<div class="loading">Cargando datos…</div>`;
  else if (tab === "historial") html = renderHist();
  else if (tab === "ajustes") html = renderAjustes();
  else if (!S.turno) html = renderSinTurno();
  else html = tab === "metas" ? renderMetas(editing) : renderChecklist(tab, editing);
  $("#app").innerHTML = html;

  if (fKey){
    const el = document.querySelector(`[data-f="${CSS.escape(fKey)}"]`);
    if (el && el !== document.activeElement && !el.isContentEditable){
      if (fVal != null && "value" in el) el.value = fVal;
      el.focus({preventScroll:true});
      if (sel && el.setSelectionRange) try { el.setSelectionRange(sel[0], sel[1]); } catch(e){}
    }
  }
}

function renderSinTurno(){
  return `<div class="panel"><h2>No hay turno ${esc(S.tipo)} el ${esc(fechaCorta(S.fecha))}</h2>
    <p class="sub">Al crearlo se copian las metas y los checklists configurados en las plantillas.</p>
    <button class="tool primary btn-sign" id="btn-crear">Crear turno ${esc(S.tipo)}</button></div>`;
}

function renderMetas(editing){
  const cards = S.metas.map(m => {
    const st = metaState(m), id = m.id;
    const goal = m.objetivo === "down" ? `Límite ${fmt(m, m.valor_meta)}` : `Meta ${fmt(m, m.valor_meta)}`;
    return `<article class="meta ${st.cls}">
      <div class="meta-head">${icon(m.icono)}
        <span class="meta-name" contenteditable="${editing}" data-edit-meta="${id}">${esc(m.nombre)}</span>
        <span class="chip">${goal}</span>
        <button class="del" data-del-meta="${id}" aria-label="Quitar meta">✕</button>
      </div>
      <div class="meta-body">
        <div class="big"><b>${fmt(m, m.valor_actual || 0)}</b><span>${m.objetivo === "down" ? "registrado" : "de " + fmt(m, m.valor_meta)}</span></div>
        <div class="bar"><i style="width:${(st.pct * 100).toFixed(1)}%"></i></div>
        <div class="status">${st.txt}</div>
        <div class="stepper">
          <button data-step="${id}" data-d="-1" aria-label="Restar ${esc(fmt(m, m.paso || 1))}">−</button>
          <input type="number" inputmode="decimal" min="0" step="any" value="${+m.valor_actual || 0}" data-f="act-${id}" data-actual="${id}" aria-label="Valor actual de ${esc(m.nombre)}">
          <button class="plus" data-step="${id}" data-d="1" aria-label="Sumar ${esc(fmt(m, m.paso || 1))}">+</button>
        </div>
        <div class="cfg">
          <label>${m.objetivo === "down" ? "Límite" : "Meta"}<input type="number" inputmode="decimal" min="0" step="any" value="${+m.valor_meta || 0}" data-f="tg-${id}" data-cfg="${id}" data-k="valor_meta"></label>
          <label>Paso de + / −<input type="number" inputmode="decimal" min="0.01" step="any" value="${+m.paso || 1}" data-f="st-${id}" data-cfg="${id}" data-k="paso"></label>
          <label>Tipo<select data-cfg="${id}" data-k="tipo">
            ${[["money","Dinero"],["count","Cantidad"],["min","Minutos"],["pct","Porcentaje"]].map(([k, l]) => `<option value="${k}" ${m.tipo === k ? "selected" : ""}>${l}</option>`).join("")}
          </select></label>
          <label>Objetivo<select data-cfg="${id}" data-k="objetivo">
            <option value="up" ${m.objetivo === "up" ? "selected" : ""}>Llegar a la meta</option>
            <option value="down" ${m.objetivo === "down" ? "selected" : ""}>No pasar el límite</option>
          </select></label>
        </div>
      </div>
    </article>`;
  }).join("");
  const t = S.turno;
  return `<section class="metas">${cards || `<div class="empty">No hay metas para este turno. Toca "Editar plantillas" para agregar la primera.</div>`}
      <button class="add" id="add-meta">+ Agregar meta</button></section>
    <section class="notes">
      <h2>Novedades del turno</h2>
      <p>Faltantes, equipos con falla, incidencias con clientes o lo que el siguiente turno debe saber.</p>
      <textarea data-f="notas" id="notas" maxlength="5000" placeholder="Ej.: Se acabó la salsa de ají a las 13:20. Freidora 2 calienta lento.">${esc(t.novedades)}</textarea>
    </section>`;
}

function renderChecklist(key, editing){
  const c = S.cl[key]; if (!c) return `<div class="empty">Este turno no tiene checklist de ${key}.</div>`;
  const s = clStats(c), signed = !!c.firmado_en, locked = signed;
  const head = `<div class="cl-head">
      <div class="grow">
        <h2>Checklist de ${key}</h2>
        <p>${s.critPend ? `${s.critPend} ${s.critPend === 1 ? "tarea crítica pendiente" : "tareas críticas pendientes"}: hay que cumplirlas para firmar.` : s.pend ? "Críticas listas. Completa el resto o firma con pendientes." : s.total ? "Todo completo. Ya puedes firmar." : "No hay tareas en este checklist."}</p>
      </div>
      <div class="cl-prog"><div class="bar"><i style="width:${s.total ? (s.done / s.total * 100).toFixed(1) : 0}%"></i></div>${s.done}/${s.total}</div>
      ${signed ? "" : `<button class="tool primary btn-sign" id="btn-sign" ${editing ? "disabled" : ""}>Firmar ${key}</button>`}
    </div>`;
  const banner = signed ? `<div class="signed">${icon("sealed")}
      <div>${key[0].toUpperCase() + key.slice(1)} firmada por <b>${esc(c.firmado_por)}</b> a las ${hhmm(c.firmado_en)}
      <small>${c.tareas_pendientes ? `Firmada con ${c.tareas_pendientes} ${c.tareas_pendientes === 1 ? "tarea pendiente" : "tareas pendientes"}` : "Todas las tareas completas"}</small></div>
      <button class="tool" id="btn-reopen">Reabrir checklist</button></div>` : "";

  const areas = S.areas.filter(a => a.checklist === key).sort(byOrden);
  const known = new Set(areas.map(a => a.id));
  const groups = areas.map(a => ({id:a.id, nombre:a.nombre, icono:a.icono, tareas:c.tareas.filter(t => t.area_id === a.id)}));
  const orphans = c.tareas.filter(t => !t.area_id || !known.has(t.area_id));
  if (orphans.length) groups.push({id:null, nombre:"Otras tareas", icono:"target", tareas:orphans});

  const lanes = groups.map(g => {
    const dn = g.tareas.filter(i => i.completada).length;
    const rows = g.tareas.map(it => editing
      ? `<div class="edit-row">
          <span class="txt" contenteditable="true" data-edit-item="${it.id}">${esc(it.texto)}</span>
          <button class="mini ${it.critica ? "crit" : ""}" data-crit="${it.id}" aria-pressed="${!!it.critica}" title="Marcar como crítica">${it.critica ? "Crítica" : "Normal"}</button>
          <button class="mini x" data-del-item="${it.id}" aria-label="Quitar tarea">✕</button>
        </div>`
      : `<button class="item ${it.completada ? "done" : ""}" data-item="${it.id}" aria-pressed="${!!it.completada}" ${locked ? "disabled" : ""}>
          <span class="box">${icon("check", "")}</span>
          <span class="txt">${esc(it.texto)}</span>
          <span class="meta-line">${it.critica ? `<span class="tag">Crítica</span>` : ""}${it.completada && it.completada_en ? `<span class="time">${hhmm(it.completada_en)}</span>` : ""}</span>
        </button>`).join("");
    return `<section class="lane">
        <h3>${icon(g.icono)}<span class="t" contenteditable="${editing && !!g.id}" data-edit-group="${g.id || ""}">${esc(g.nombre)}</span>
          <span class="cnt ${g.tareas.length && dn === g.tareas.length ? "ok" : ""}">${dn}/${g.tareas.length}</span></h3>
        <div class="items">${rows || `<div class="empty" style="min-height:60px">Sin tareas en esta área</div>`}</div>
        ${g.id ? `<button class="add" data-add-item="${g.id}">+ Agregar tarea</button>
        <div class="area-tools"><button class="mini x" data-del-area="${g.id}">Eliminar área</button></div>` : ""}
      </section>`;
  }).join("");
  const addArea = editing ? `<button class="add" id="add-area" style="margin-top:16px">+ Agregar área</button>` : "";
  return head + banner + `<div class="lanes">${lanes}</div>` + addArea;
}

function renderHist(){
  const rows = S.hist.map(h => {
    const cur_ = h.fecha === S.fecha && h.tipo === S.tipo;
    return `<tr class="${cur_ ? "cur" : ""}">
      <td>${esc(fechaCorta(h.fecha))}</td><td>${esc(h.tipo)}</td><td>${esc(h.encargado || "–")}</td>
      <td>${esc(cur())} ${nf(h.venta)}</td><td>${h.metas_logradas}/${h.total_metas}</td>
      <td>${h.apertura_ok}/${h.apertura_total}</td><td>${h.cierre_ok}/${h.cierre_total}</td>
      <td><span class="badge ${h.estado === "cerrado" ? "ok" : ""}">${esc(h.estado)}</span></td>
      <td class="act"><button class="mini" data-open-turno="${h.turno_id}" data-fecha="${h.fecha}" data-tipo="${esc(h.tipo)}">Abrir</button>
      <button class="mini x" data-del-turno="${h.turno_id}" data-lbl="${esc(h.tipo)} del ${esc(h.fecha)}" aria-label="Eliminar turno">✕</button></td></tr>`;
  }).join("");
  return `<div class="panel"><h2>Historial de turnos</h2>
    <p class="sub">Todos los turnos guardados en la base de datos. Puedes abrirlos para consultarlos o corregirlos, o eliminarlos.</p>
    <div class="tbl-wrap"><table class="t"><thead><tr><th>Fecha</th><th>Turno</th><th>Encargado</th><th>Venta</th><th>Metas</th><th>Apertura</th><th>Cierre</th><th>Estado</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="9" class="empty">Aún no hay turnos registrados.</td></tr>`}</tbody></table></div></div>`;
}

function renderAjustes(){
  const l = S.local;
  const rows = S.encargados.map(e => `<tr>
      <td><span contenteditable="true" data-edit-enc="${e.id}" style="display:inline-block;min-width:160px">${esc(e.nombre)}</span></td>
      <td><button class="mini" data-toggle-enc="${e.id}" aria-pressed="${e.activo}">${e.activo ? "Activo" : "Inactivo"}</button></td>
      <td class="act"><button class="mini x" data-del-enc="${e.id}" aria-label="Eliminar encargado">✕</button></td></tr>`).join("");
  return `<div class="panel"><h2>Datos del local</h2>
      <p class="sub">El nombre aparece en el encabezado y la moneda en todos los montos.</p>
      <div class="form-row">
        <label>Nombre del local<input id="loc-nombre" maxlength="80" value="${esc(l.nombre)}" data-f="loc-nombre"></label>
        <label>Moneda<input id="loc-moneda" maxlength="5" size="6" value="${esc(l.moneda)}" data-f="loc-moneda"></label>
        <button class="tool primary" id="btn-save-local" style="min-height:48px">Guardar</button>
      </div><div class="field-err" id="err-local"></div></div>
    <div class="panel"><h2>Encargados</h2>
      <p class="sub">Personas que lideran y firman los turnos. Toca un nombre para editarlo.</p>
      <div class="form-row">
        <label>Nuevo encargado<input id="enc-nuevo" maxlength="80" placeholder="Nombre y apellido" data-f="enc-nuevo"></label>
        <button class="tool primary" id="btn-add-enc" style="min-height:48px">Agregar</button>
      </div><div class="field-err" id="err-enc"></div>
      <div class="tbl-wrap"><table class="t"><thead><tr><th>Nombre</th><th>Estado</th><th></th></tr></thead>
      <tbody>${rows || `<tr><td colspan="3" class="empty">No hay encargados registrados.</td></tr>`}</tbody></table></div></div>`;
}

/* ================= Interacción: barra superior ================= */
$("#turnos").addEventListener("click", async e => {
  const b = e.target.closest("[data-turno]"); if (!b) return;
  S.tipo = b.dataset.turno; lsSet("tablero-tipo", S.tipo); await loadTurno();
});
$("#fecha").addEventListener("change", async e => {
  if (!e.target.value) { e.target.value = S.fecha; return; }
  S.fecha = e.target.value; await loadTurno();
});
document.querySelectorAll(".tab").forEach(b => b.addEventListener("click", async () => {
  tab = b.dataset.tab; lsSet("tablero-tab", tab);
  if (tab === "historial"){ try { await loadHist(); } catch(e){ toast(e.message); } }
  render(); window.scrollTo({top:0});
}));
$("#btn-mode").addEventListener("click", () => { mode = mode === "editar" ? "operar" : "editar"; render(); });
$("#btn-theme").addEventListener("click", () => {
  const c = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  setTheme(c === "dark" ? "light" : "dark");
});
function setTheme(t){
  document.documentElement.dataset.theme = t; lsSet("tablero-turno-tema", t);
  $("#btn-theme").textContent = t === "dark" ? "Tema claro" : "Tema oscuro";
}
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.isContentEditable){ e.preventDefault(); e.target.blur(); }
  if (e.key === "Escape") $("#modal").classList.remove("show");
});

async function crearTurno(){
  if (S.turno){ toast("Ya existe un turno " + S.tipo + " para esa fecha. Cambia la fecha o el turno para crear otro."); return; }
  await run(() => q.rpc("crear_turno", {p_local:S.local.id, p_tipo:S.tipo, p_fecha:S.fecha}), {ok:"Turno creado. Empieza por el checklist de apertura."});
  if (S.turno){ tab = "apertura"; render(); }
}
$("#btn-new").addEventListener("click", () => {
  if (S.turno) return toast("Ya existe un turno " + S.tipo + " en esa fecha. Elige otra fecha u otro turno en la barra superior.");
  crearTurno();
});

/* Encargado: se busca o se crea en la tabla encargados y se asigna al turno */
$("#encargado").addEventListener("change", async e => {
  if (!S.turno) return;
  const nombre = e.target.value.trim().replace(/\s+/g, " ");
  await run(async () => {
    if (!nombre){ await q.patch("turnos", `id=eq.${S.turno.id}`, {encargado_id:null}); return; }
    if (nombre.length > 80) throw new Error("El nombre es demasiado largo (máx. 80).");
    let enc = S.encargados.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
    if (!enc) enc = await q.post("encargados", {local_id:S.local.id, nombre});
    else if (!enc.activo) await q.patch("encargados", `id=eq.${enc.id}`, {activo:true});
    await q.patch("turnos", `id=eq.${S.turno.id}`, {encargado_id:enc.id});
  });
});

/* ================= Interacción: contenido ================= */
const app = $("#app");
const numOr = (v, d = 0) => { const n = parseFloat(String(v).replace(",", ".")); return isFinite(n) ? n : d; };

app.addEventListener("click", async e => {
  const t = e.target; let b;

  if (t.closest("#btn-crear")) return crearTurno();

  /* ---- metas ---- */
  if ((b = t.closest("[data-step]"))){
    const m = S.metas.find(x => x.id === b.dataset.step); if (!m) return;
    const n = Math.max(0, Math.round(((+m.valor_actual || 0) + (+b.dataset.d) * (+m.paso || 1)) * 100) / 100);
    m.valor_actual = n; render();
    return run(() => q.patch("turno_metas", `id=eq.${m.id}`, {valor_actual:n}), {reload:false});
  }
  if ((b = t.closest("[data-del-meta]"))){
    const m = S.metas.find(x => x.id === b.dataset.delMeta);
    return confirmar("¿Quitar esta meta?", `"${m.nombre}" se elimina de este turno y de la plantilla (los turnos anteriores la conservan).`, "Quitar meta",
      () => run(async () => {
        await q.del("turno_metas", `id=eq.${m.id}`);
        if (m.plantilla_meta_id) await q.del("plantilla_metas", `id=eq.${m.plantilla_meta_id}`);
      }, {ok:"Meta eliminada"}));
  }
  if (t.closest("#add-meta")){
    return run(async () => {
      const orden = S.metas.length ? Math.max(...S.metas.map(m => m.orden)) + 1 : 0;
      const base = {nombre:"Nueva meta", tipo:"count", objetivo:"up", valor_meta:10, paso:1, icono:"target", orden};
      const pm = await q.post("plantilla_metas", {local_id:S.local.id, ...base});
      await q.post("turno_metas", {turno_id:S.turno.id, plantilla_meta_id:pm.id, ...base});
    }, {ok:"Meta agregada: ponle nombre y valor"});
  }

  /* ---- checklist ---- */
  if ((b = t.closest("[data-item]"))){
    const c = S.cl[tab], it = c.tareas.find(x => x.id === b.dataset.item); if (!it || c.firmado_en) return;
    const done = !it.completada; it.completada = done; it.completada_en = done ? new Date().toISOString() : null; render();
    if (done){ const el = app.querySelector(`[data-item="${it.id}"]`); el && el.classList.add("pop"); }
    return run(() => q.patch("turno_tareas", `id=eq.${it.id}`, {completada:done, completada_en:it.completada_en}), {reload:false});
  }
  if (t.closest("#btn-sign")) return sign(tab);
  if (t.closest("#btn-reopen")){
    return modal("¿Reabrir el checklist?", "Se quita la firma y se pueden volver a marcar tareas. Lo ya marcado se mantiene.",
      [{label:"Cancelar"}, {label:"Reabrir", cls:"primary", fn:() => run(async () => {
        const c = S.cl[tab];
        await q.patch("turno_checklists", `id=eq.${c.id}`, {firmado_por:null, firmado_en:null, tareas_pendientes:null});
        if (tab === "cierre") await q.patch("turnos", `id=eq.${S.turno.id}`, {estado:"abierto", fin:null});
      })}]);
  }
  if ((b = t.closest("[data-crit]"))){
    const it = S.cl[tab].tareas.find(x => x.id === b.dataset.crit), val = !it.critica;
    return run(async () => {
      await q.patch("turno_tareas", `id=eq.${it.id}`, {critica:val});
      if (it.plantilla_tarea_id) await q.patch("plantilla_tareas", `id=eq.${it.plantilla_tarea_id}`, {critica:val});
    });
  }
  if ((b = t.closest("[data-del-item]"))){
    const it = S.cl[tab].tareas.find(x => x.id === b.dataset.delItem);
    return confirmar("¿Quitar esta tarea?", `"${it.texto}" se elimina de este turno y de la plantilla.`, "Quitar tarea",
      () => run(async () => {
        await q.del("turno_tareas", `id=eq.${it.id}`);
        if (it.plantilla_tarea_id) await q.del("plantilla_tareas", `id=eq.${it.plantilla_tarea_id}`);
      }));
  }
  if ((b = t.closest("[data-add-item]"))){
    const area = S.areas.find(a => a.id === b.dataset.addItem), c = S.cl[tab];
    return run(async () => {
      const orden = c.tareas.filter(x => x.area_id === area.id).reduce((mx, x) => Math.max(mx, x.orden + 1), 0);
      const pt = await q.post("plantilla_tareas", {area_id:area.id, texto:"Nueva tarea", critica:false, orden});
      await q.post("turno_tareas", {checklist_id:c.id, plantilla_tarea_id:pt.id, area_id:area.id, area_nombre:area.nombre,
        area_icono:area.icono, area_orden:area.orden, texto:"Nueva tarea", critica:false, orden});
    });
  }
  if (t.closest("#add-area")){
    return run(async () => {
      const orden = S.areas.filter(a => a.checklist === tab).reduce((mx, a) => Math.max(mx, a.orden + 1), 0);
      await q.post("areas", {local_id:S.local.id, checklist:tab, nombre:"Nueva área", icono:"target", orden});
    }, {ok:"Área agregada: cámbiale el nombre y agrega tareas"});
  }
  if ((b = t.closest("[data-del-area]"))){
    const area = S.areas.find(a => a.id === b.dataset.delArea), c = S.cl[tab];
    const n = c.tareas.filter(x => x.area_id === area.id).length;
    return confirmar("¿Eliminar el área?", `"${area.nombre}" y sus ${n} tareas se quitan de la plantilla y de este turno.`, "Eliminar área",
      () => run(async () => {
        await q.del("turno_tareas", `area_id=eq.${area.id}&checklist_id=eq.${c.id}`);
        await q.del("areas", `id=eq.${area.id}`);
      }, {ok:"Área eliminada"}));
  }

  /* ---- historial ---- */
  if ((b = t.closest("[data-open-turno]"))){
    S.fecha = b.dataset.fecha; S.tipo = b.dataset.tipo; lsSet("tablero-tipo", S.tipo); tab = "metas"; lsSet("tablero-tab", tab);
    return loadTurno();
  }
  if ((b = t.closest("[data-del-turno]"))){
    const id = b.dataset.delTurno, lbl = b.dataset.lbl;
    return confirmar("¿Eliminar este turno?", `Se borra el turno ${lbl} con todas sus metas, tareas y firmas. No se puede deshacer.`, "Eliminar turno",
      () => run(async () => { await q.del("turnos", `id=eq.${id}`); await loadHist(); }, {ok:"Turno eliminado"}));
  }

  /* ---- ajustes: local y encargados ---- */
  if (t.closest("#btn-save-local")){
    const nombre = $("#loc-nombre").value.trim(), moneda = $("#loc-moneda").value.trim(), err = $("#err-local");
    if (!nombre) return err.textContent = "El nombre del local es obligatorio.";
    if (!moneda) return err.textContent = "La moneda es obligatoria (ej.: S/).";
    err.textContent = "";
    return run(async () => { S.local = (await q.patch("locales", `id=eq.${S.local.id}`, {nombre, moneda}))[0]; }, {ok:"Datos del local guardados"});
  }
  if (t.closest("#btn-add-enc")){
    const nombre = $("#enc-nuevo").value.trim().replace(/\s+/g, " "), err = $("#err-enc");
    if (!nombre) return err.textContent = "Escribe el nombre del encargado.";
    if (S.encargados.some(x => x.nombre.toLowerCase() === nombre.toLowerCase())) return err.textContent = "Ese encargado ya existe.";
    err.textContent = "";
    return run(() => q.post("encargados", {local_id:S.local.id, nombre}), {ok:"Encargado agregado"});
  }
  if ((b = t.closest("[data-toggle-enc]"))){
    const en = S.encargados.find(x => x.id === b.dataset.toggleEnc);
    return run(() => q.patch("encargados", `id=eq.${en.id}`, {activo:!en.activo}));
  }
  if ((b = t.closest("[data-del-enc]"))){
    const en = S.encargados.find(x => x.id === b.dataset.delEnc);
    return confirmar("¿Eliminar encargado?", `"${en.nombre}" se elimina. Los turnos donde figura quedarán sin encargado asignado.`, "Eliminar",
      () => run(() => q.del("encargados", `id=eq.${en.id}`), {ok:"Encargado eliminado"}));
  }
});

app.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.actual){
    const n = Math.max(0, numOr(t.value));
    if (n > 99999999) { toast("Valor demasiado grande"); return render(); }
    return run(() => q.patch("turno_metas", `id=eq.${t.dataset.actual}`, {valor_actual:n}));
  }
  if (t.dataset.cfg){
    const m = S.metas.find(x => x.id === t.dataset.cfg), k = t.dataset.k;
    let val = t.tagName === "SELECT" ? t.value : numOr(t.value);
    if (k === "valor_meta") val = Math.max(0, val);
    if (k === "paso" && val <= 0){ toast("El paso debe ser mayor que cero"); return render(); }
    return run(async () => {
      await q.patch("turno_metas", `id=eq.${m.id}`, {[k]:val});
      if (m.plantilla_meta_id) await q.patch("plantilla_metas", `id=eq.${m.plantilla_meta_id}`, {[k]:val});
    });
  }
});

let notasT;
app.addEventListener("input", e => {
  if (e.target.id === "notas"){
    clearTimeout(notasT); const v = e.target.value, id = S.turno.id;
    S.turno.novedades = v;
    notasT = setTimeout(() => run(() => q.patch("turnos", `id=eq.${id}`, {novedades:v}), {reload:false}), 600);
  }
});

app.addEventListener("focusout", e => {
  const t = e.target; if (!t.isContentEditable) return;
  const v = t.textContent.trim().replace(/\s+/g, " ");
  if (t.dataset.editMeta){
    const m = S.metas.find(x => x.id === t.dataset.editMeta);
    if (!v){ toast("El nombre no puede quedar vacío"); return render(); }
    if (v.length > 100){ toast("Nombre demasiado largo (máx. 100)"); return render(); }
    if (v !== m.nombre) run(async () => {
      await q.patch("turno_metas", `id=eq.${m.id}`, {nombre:v});
      if (m.plantilla_meta_id) await q.patch("plantilla_metas", `id=eq.${m.plantilla_meta_id}`, {nombre:v});
    });
  } else if (t.dataset.editItem){
    const it = S.cl[tab].tareas.find(x => x.id === t.dataset.editItem);
    if (!v){ toast("La tarea no puede quedar vacía"); return render(); }
    if (v.length > 200){ toast("Texto demasiado largo (máx. 200)"); return render(); }
    if (v !== it.texto) run(async () => {
      await q.patch("turno_tareas", `id=eq.${it.id}`, {texto:v});
      if (it.plantilla_tarea_id) await q.patch("plantilla_tareas", `id=eq.${it.plantilla_tarea_id}`, {texto:v});
    });
  } else if (t.dataset.editGroup){
    const a = S.areas.find(x => x.id === t.dataset.editGroup); if (!a) return;
    if (!v){ toast("El nombre del área no puede quedar vacío"); return render(); }
    if (v.length > 60){ toast("Nombre demasiado largo (máx. 60)"); return render(); }
    if (v !== a.nombre) run(async () => {
      await q.patch("areas", `id=eq.${a.id}`, {nombre:v});
      await q.patch("turno_tareas", `area_id=eq.${a.id}&checklist_id=eq.${S.cl[tab].id}`, {area_nombre:v});
    });
  } else if (t.dataset.editEnc){
    const en = S.encargados.find(x => x.id === t.dataset.editEnc);
    if (!v){ toast("El nombre no puede quedar vacío"); return render(); }
    if (v.length > 80){ toast("Nombre demasiado largo (máx. 80)"); return render(); }
    if (v !== en.nombre) run(() => q.patch("encargados", `id=eq.${en.id}`, {nombre:v}), {ok:"Encargado actualizado"});
  }
});

function sign(key){
  const c = S.cl[key], s = clStats(c), name = key;
  const by = S.turno.encargados ? S.turno.encargados.nombre : "";
  if (!by){ toast("Escribe el nombre del encargado antes de firmar"); $("#encargado").focus(); return; }
  if (s.critPend){ toast(`Faltan ${s.critPend} ${s.critPend === 1 ? "tarea crítica" : "tareas críticas"} para poder firmar`); return; }
  const doSign = () => run(async () => {
    await q.patch("turno_checklists", `id=eq.${c.id}`, {firmado_por:by, firmado_en:new Date().toISOString(), tareas_pendientes:s.pend});
    if (key === "cierre") await q.patch("turnos", `id=eq.${S.turno.id}`, {estado:"cerrado", fin:new Date().toISOString()});
  }, {ok:`${name[0].toUpperCase() + name.slice(1)} firmada`});
  if (s.pend) modal(`Quedan ${s.pend} ${s.pend === 1 ? "tarea" : "tareas"} sin marcar`,
    `Puedes volver a la lista o firmar la ${name} con pendientes. Quedará registrado en la firma.`,
    [{label:"Volver a la lista"}, {label:"Firmar con pendientes", cls:"primary", fn:doSign}]);
  else doSign();
}

/* ================= Reloj y sincronización ================= */
function tick(){
  const d = new Date();
  const dia = d.toLocaleDateString("es-PE", {weekday:"long", day:"numeric", month:"long", timeZone:TZ});
  const ini = S.turno && S.turno.inicio ? `, turno desde las ${hhmm(S.turno.inicio)}` : "";
  $("#clock").textContent = `${dia[0].toUpperCase() + dia.slice(1)}, ${hhmm(d)}${ini}`;
}
setInterval(tick, 15000);

/* Refresco periódico para ver cambios de otros dispositivos (sin interrumpir la edición) */
setInterval(async () => {
  const ae = document.activeElement;
  const busy = working || (ae && (ae.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) || $("#modal").classList.contains("show") || document.hidden;
  if (busy || !S.loaded || !SES) return;
  try { await loadTurno(); } catch(e){}
}, 12000);

/* ================= Login ================= */
function showLogin(msg){
  $("#login").classList.add("show"); document.body.classList.add("locked");
  $("#login-err").textContent = msg || "";
  $("#demo-box").hidden = !CFG.SHOW_DEMO_ACCESS;
  $("#lg-user").focus();
}
function hideLogin(){ $("#login").classList.remove("show"); document.body.classList.remove("locked"); }
$("#login-form").addEventListener("submit", async e => {
  e.preventDefault();
  const u = $("#lg-user").value, p = $("#lg-pass").value, btn = $("#lg-btn"), err = $("#login-err");
  if (!u.trim() || !p){ err.textContent = "Escribe tu usuario y contraseña."; return; }
  btn.disabled = true; btn.textContent = "Ingresando…"; err.textContent = "";
  try { await login(u, p); $("#lg-pass").value = ""; hideLogin(); await start(); }
  catch(ex){ err.textContent = ex.message; }
  finally { btn.disabled = false; btn.textContent = "Ingresar"; }
});
document.querySelectorAll("[data-fill]").forEach(b => b.addEventListener("click", () => {
  $("#lg-user").value = b.dataset.fill; $("#lg-pass").value = b.dataset.pass; $("#lg-pass").focus();
}));
$("#btn-logout").addEventListener("click", () => confirmar("¿Cerrar sesión?", "Tendrás que ingresar de nuevo con tu usuario y contraseña.", "Cerrar sesión", () => logout(false)));

/* ================= Inicio ================= */
async function start(){
  $("#user-name").textContent = SES ? SES.usuario : "";
  S.loaded = false; render();
  try { await loadBase(); await loadTurno(); }
  catch(e){ if (!SES) return; S.loaded = true; setConn(false); toast(e.message || "No se pudo conectar"); $("#app").innerHTML = `<div class="panel"><h2>No se pudo cargar</h2><p class="sub">${esc(e.message)}</p><button class="tool primary" onclick="location.reload()">Reintentar</button></div>`; }
}
(function init(){
  const th = lsGet("tablero-turno-tema");
  if (th === "dark" || th === "light") setTheme(th);
  else $("#btn-theme").textContent = matchMedia("(prefers-color-scheme: dark)").matches ? "Tema claro" : "Tema oscuro";
  if (SES){ hideLogin(); start(); } else { render(); showLogin(); }
})();
