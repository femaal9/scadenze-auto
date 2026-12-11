"use strict";
// Archivio documenti: PDF e foto salvati sul telefono (IndexedDB), apribili subito anche senza rete.
const DOC_KINDS = {
  assicurazione:{name:"Assicurazione", icon:"🛡️"}, bollo:{name:"Bollo", icon:"🧾"}, libretto:{name:"Libretto", icon:"📗"},
  patente:{name:"Patente", icon:"🪪"}, revisione:{name:"Revisione", icon:"🔧"}, tagliando:{name:"Tagliando / officina", icon:"🛢️"},
  altro:{name:"Altro", icon:"📄"},
};
const KIND_ORDER = Object.keys(DOC_KINDS);

/* ---------- database ---------- */
let dbP;
function db(){
  return dbP ||= new Promise((ok, ko) => {
    const r = indexedDB.open("vehicle-docs", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("docs", {keyPath:"id"});
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
async function tx(mode, fn){
  const d = await db();
  return new Promise((ok, ko) => {
    const t = d.transaction("docs", mode), st = t.objectStore("docs");
    const res = fn(st);
    t.oncomplete = () => ok(res && "result" in res ? res.result : undefined);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error || new Error("abort"));
  });
}
const docsAll = () => tx("readonly", st => st.getAll()).then(a => a || []);
const docGet = id => tx("readonly", st => st.get(id));
const docPut = doc => tx("readwrite", st => st.put(doc));
const docDel = id => tx("readwrite", st => st.delete(id));
let DOCS = []; // elenco senza i file, per disegnare la lista

async function docAdd(file, kind, name){
  const doc = {id:"d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind: DOC_KINDS[kind] ? kind : "altro",
    name: (name || defaultDocName(kind, file)).slice(0, 60), mime: file.type || (/\.pdf$/i.test(file.name) ? "application/pdf" : "image/jpeg"),
    added: iso(today()), size: file.size, blob: file};
  await docPut(doc);
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await docsRender();
  return doc;
}
function defaultDocName(kind, file){
  const k = DOC_KINDS[kind] ? DOC_KINDS[kind].name : "Documento";
  return `${k} ${today().getFullYear()}`;
}

/* ---------- lista nella pagina ---------- */
async function docsRender(){
  try{ DOCS = (await docsAll()).map(({blob, ...d}) => d); }catch(e){ DOCS = []; }
  DOCS.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.added.localeCompare(a.added));
  const box = $("docList");
  if(!DOCS.length){
    box.innerHTML = `<div class="docempty">Qui tieni polizza, libretto, patente e ricevute, sempre a portata di mano. Quando carichi un documento lo salvo qui.</div>`;
    return;
  }
  box.innerHTML = DOCS.map(d => `<button class="doc" data-doc="${esc(d.id)}">
      <span class="dic">${esc(DOC_KINDS[d.kind].icon)}</span>
      <span class="dn">${esc(d.name)}</span>
      <span class="dd">${d.mime === "application/pdf" ? "PDF" : "Foto"} · ${esc(parse(d.added).toLocaleDateString("it-IT", {day:"numeric", month:"short", year:"numeric"}))}</span>
    </button>`).join("");
}
$("docList").addEventListener("click", e => { const b = e.target.closest(".doc"); if(b) docOpen(b.dataset.doc); });

/* ---------- aggiungi senza leggere ---------- */
function docAddSheet(file){
  openSheet(`<h2>📁 Aggiungi un documento</h2>
    ${file ? `<div class="tip">${esc(file.name)}</div>` : `<div class="actions" style="margin-top:8px"><button class="btn sec" id="aPick">Scegli file o fai una foto</button></div>`}
    <input type="file" id="aFile" accept="image/*,application/pdf,.pdf" hidden>
    <label for="aKind">Che documento è?</label>
    <select id="aKind">${KIND_ORDER.map(k => `<option value="${k}">${esc(DOC_KINDS[k].icon + " " + DOC_KINDS[k].name)}</option>`).join("")}</select>
    <label for="aName">Nome</label><input id="aName" maxlength="60" placeholder="es. Carta verde 2026">
    <div class="actions"><button class="btn" id="aOk"${file ? "" : " disabled"}>Salva</button><button class="btn ghost" id="aNo">Chiudi</button></div>`);
  $("aNo").onclick = closeSheet;
  if($("aPick")) $("aPick").onclick = () => $("aFile").click();
  $("aFile").onchange = e => { const f = e.target.files[0]; if(f){ file = f; $("aPick").textContent = "✓ " + f.name; $("aOk").disabled = false; } };
  $("aOk").onclick = async () => {
    if(!file) return;
    try{ await docAdd(file, $("aKind").value, $("aName").value.trim()); closeSheet(); toast("Documento salvato 📁"); }
    catch(e){ toast("Non riesco a salvarlo: forse il telefono è pieno."); }
  };
}
$("docAddBtn").onclick = () => docAddSheet(null);

/* ---------- visore ---------- */
let viewerUrl;
async function docOpen(id){
  const d = await docGet(id);
  if(!d){ docsRender(); return; }
  const v = $("viewer");
  v.innerHTML = `<div class="vbar">
      <button class="vbtn" id="vClose" aria-label="Chiudi">✕</button>
      <div class="vt">${esc(DOC_KINDS[d.kind].icon)} ${esc(d.name)}</div>
      <button class="vbtn" id="vMenu" aria-label="Altro">•••</button>
    </div>
    <div class="vbody" id="vBody"><div class="vload">Apro il documento…</div></div>`;
  v.classList.add("open");
  document.body.style.overflow = "hidden";
  $("vClose").onclick = docClose;
  $("vMenu").onclick = () => docMenu(d);
  const body = $("vBody");
  if(viewerUrl) URL.revokeObjectURL(viewerUrl);
  viewerUrl = URL.createObjectURL(d.blob);
  if(d.mime !== "application/pdf"){
    body.innerHTML = `<img src="${viewerUrl}" alt="${esc(d.name)}">`;
    return;
  }
  try{
    const lib = await getPdf();
    const pdf = await lib.getDocument({data: new Uint8Array(await d.blob.arrayBuffer())}).promise;
    body.innerHTML = "";
    const w = Math.min(body.clientWidth - 16, 900), dpr = Math.min(window.devicePixelRatio || 1, 3);
    for(let p = 1; p <= pdf.numPages; p++){
      if(!$("viewer").classList.contains("open")) return;
      const page = await pdf.getPage(p), base = page.getViewport({scale:1});
      const vp = page.getViewport({scale: w / base.width * dpr});
      const c = document.createElement("canvas");
      c.width = vp.width; c.height = vp.height; c.style.width = w + "px";
      body.append(c);
      await page.render({canvasContext: c.getContext("2d"), viewport: vp}).promise;
    }
  }catch(e){
    // senza il lettore (prima volta offline) si apre con il visore del telefono
    body.innerHTML = `<div class="vload">Non riesco a mostrarlo qui.<br><br><a class="btn" href="${viewerUrl}" target="_blank" rel="noopener">Apri il PDF</a></div>`;
  }
}
function docClose(){ $("viewer").classList.remove("open"); $("viewer").innerHTML = ""; document.body.style.overflow = ""; }
function docMenu(d){
  const ext = d.mime === "application/pdf" ? "pdf" : (d.mime.split("/")[1] || "jpg").replace("jpeg", "jpg");
  const file = new File([d.blob], d.name.replace(/[\\/:*?"<>|]/g, "-") + "." + ext, {type: d.mime});
  const canShare = navigator.canShare && navigator.canShare({files:[file]});
  openSheet(`<h2>${esc(DOC_KINDS[d.kind].icon)} ${esc(d.name)}</h2>
    <div class="tip">Aggiunto il ${esc(itDate(d.added))} · ${d.size < 1048576 ? Math.max(1, Math.round(d.size / 1024)) + " KB" : (d.size / 1048576).toFixed(1).replace(".", ",") + " MB"}</div>
    <label for="mName">Nome</label><input id="mName" value="${esc(d.name)}" maxlength="60">
    <label for="mKind">Tipo</label><select id="mKind">${KIND_ORDER.map(k => `<option value="${k}"${k === d.kind ? " selected" : ""}>${esc(DOC_KINDS[k].icon + " " + DOC_KINDS[k].name)}</option>`).join("")}</select>
    <div class="actions">
      <button class="btn" id="mShare">${canShare ? "Condividi o salva in File" : "Scarica"}</button>
      <button class="btn sec" id="mSave">Salva le modifiche</button>
      <button class="btn danger" id="mDel">Elimina documento</button>
      <button class="btn ghost" id="mNo">Chiudi</button>
    </div>`);
  $("back").style.zIndex = 40;
  const done = () => { $("back").style.zIndex = ""; closeSheet(); };
  $("mNo").onclick = done;
  $("mShare").onclick = async () => {
    if(canShare){ try{ await navigator.share({files:[file], title:d.name}); }catch(e){} return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  };
  $("mSave").onclick = async () => {
    d.name = $("mName").value.trim() || d.name; d.kind = $("mKind").value;
    await docPut(d); await docsRender(); done();
    $("viewer").querySelector(".vt").textContent = DOC_KINDS[d.kind].icon + " " + d.name;
  };
  $("mDel").onclick = () => {
    $("mDel").outerHTML = `<button class="btn danger" id="mDel2" style="background:var(--red);color:#fff">Tocca di nuovo per eliminare</button>`;
    $("mDel2").onclick = async () => { await docDel(d.id); await docsRender(); done(); docClose(); toast("Documento eliminato"); };
  };
}

/* ---------- copia dei dati: anche i documenti ---------- */
const blobToB64 = b => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.readAsDataURL(b); });
async function docsForBackup(){
  const all = await docsAll();
  return Promise.all(all.map(async d => ({id:d.id, kind:d.kind, name:d.name, mime:d.mime, added:d.added, size:d.size, data: await blobToB64(d.blob)})));
}
async function docsFromBackup(list){
  if(!Array.isArray(list)) return 0;
  let n = 0;
  for(const d of list){
    if(!d || typeof d.data !== "string" || !/^(application\/pdf|image\/[a-z0-9.+-]+)$/.test(d.mime || "")) continue;
    try{
      const bin = atob(d.data), u = new Uint8Array(bin.length);
      for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      await docPut({id: String(d.id || "").replace(/[^a-z0-9]/gi, "").slice(0, 30) || "d" + Date.now().toString(36) + n,
        kind: DOC_KINDS[d.kind] ? d.kind : "altro", name: String(d.name || "Documento").slice(0, 60), mime: d.mime,
        added: /^\d{4}-\d{2}-\d{2}$/.test(d.added) ? d.added : iso(today()), size: u.length, blob: new Blob([u], {type: d.mime})});
      n++;
    }catch(e){}
  }
  await docsRender();
  return n;
}

docsRender();
