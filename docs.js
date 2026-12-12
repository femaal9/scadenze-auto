"use strict";
// Archivio documenti: PDF e foto salvati sul telefono (IndexedDB), apribili subito anche senza rete.
// Versione 2: le informazioni ("meta") e i byte dei file ("files", come ArrayBuffer) stanno separati:
// la lista si disegna senza caricare i file, e sull'iPhone gli ArrayBuffer sono più affidabili dei Blob.
const DOC_KINDS = {
  assicurazione:{name:"Assicurazione", icon:"🛡️"}, bollo:{name:"Bollo", icon:"🧾"}, libretto:{name:"Libretto", icon:"📗"},
  patente:{name:"Patente", icon:"🪪"}, revisione:{name:"Revisione", icon:"🔧"}, tagliando:{name:"Tagliando / officina", icon:"🛢️"},
  altro:{name:"Altro", icon:"📄"},
};
const KIND_ORDER = Object.keys(DOC_KINDS);
const OK_MIME = /^(application\/pdf|image\/(jpeg|png|webp|gif|heic|heif))$/;
const MAX_DOC = 60e6;     // 60 MB a documento
const MAX_PAGES = 40;     // pagine mostrate nel visore
const MAX_PARTS = 10;    // foto per documento (es. patente fronte e retro)

/* ---------- database ---------- */
let dbP;
function db(){
  return dbP ||= new Promise((ok, ko) => {
    const r = indexedDB.open("vehicle-docs", 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if(!d.objectStoreNames.contains("meta")) d.createObjectStore("meta", {keyPath:"id"});
      if(!d.objectStoreNames.contains("files")) d.createObjectStore("files");
    };
    r.onsuccess = () => {
      const d = r.result;
      // l'iPhone può chiudere la connessione quando l'app va in background: la si riapre alla prossima richiesta
      d.onclose = d.onversionchange = () => { try{ d.close(); }catch(e){} dbP = null; };
      ok(d);
    };
    r.onerror = () => { dbP = null; ko(r.error); };
    r.onblocked = () => toast("Chiudi le altre finestre di Vehicle e riprova.");
  });
}
async function tx(stores, mode, fn){
  let d;
  try{ d = await db(); d.transaction(stores, mode); }
  catch(e){ dbP = null; d = await db(); } // connessione caduta: un secondo tentativo
  return new Promise((ok, ko) => {
    const t = d.transaction(stores, mode), out = {};
    fn(...[].concat(stores).map(s => t.objectStore(s)), out);
    t.oncomplete = () => ok(out.req ? out.req.result : undefined);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error || new Error("abort"));
  });
}
const metaAll = () => tx("meta", "readonly", (m, o) => { o.req = m.getAll(); }).then(a => a || []);
const metaGet = id => tx("meta", "readonly", (m, o) => { o.req = m.get(id); });
const fileGet = id => tx("files", "readonly", (f, o) => { o.req = f.get(id); });
const metaPut = d => tx("meta", "readwrite", m => { m.put(d); });
// un documento può avere più foto: la prima sta sotto "id", le altre sotto "id~2", "id~3"…
// (d.extra = [{mime,size}] per le foto in più)
const partKey = (id, n) => n ? `${id}~${n + 1}` : id;
const docParts = d => 1 + (Array.isArray(d.extra) ? d.extra.length : 0);
const partMime = (d, n) => n ? d.extra[n - 1].mime : d.mime;
const docPutBoth = (d, buf, more = []) => tx(["meta","files"], "readwrite", (m, f) => {
  m.put(d); f.put(buf, d.id); more.forEach((b, n) => f.put(b, partKey(d.id, n + 1)));
});
const docDel = id => tx(["meta","files"], "readwrite", (m, f) => {
  m.delete(id); f.delete(id); for(let n = 1; n < MAX_PARTS; n++) f.delete(partKey(id, n));
});
const filesGet = d => Promise.all(Array.from({length: docParts(d)}, (_, n) => fileGet(partKey(d.id, n))));
// "Fronte" / "Retro" per patente e simili, altrimenti "Foto 1", "Foto 2"…
const partName = (d, n) => docParts(d) === 2 && /^(patente|libretto|altro)$/.test(d.kind) ? ["Fronte", "Retro"][n] : `Pagina ${n + 1}`;
const docLabel = d => {
  const n = docParts(d);
  if(n === 1) return d.mime === "application/pdf" ? "PDF" : "Foto";
  return n === 2 && /^(patente|libretto|altro)$/.test(d.kind) ? "Fronte e retro" : `${n} pagine`;
};

// sposta i documenti salvati con la versione 1 (Blob nello store "docs")
async function migrate(){
  const d = await db();
  if(!d.objectStoreNames.contains("docs")) return;
  const old = await tx("docs", "readonly", (s, o) => { o.req = s.getAll(); }).catch(() => []);
  for(const x of old || []){
    try{
      const buf = await x.blob.arrayBuffer();
      const {blob, ...m} = x;
      await docPutBoth({...m, size: buf.byteLength}, buf);
      await tx("docs", "readwrite", s => { s.delete(x.id); });
    }catch(e){ console.error("migrazione", e); }
  }
}

/* ---------- controllo dei file ---------- */
// guarda i primi byte: deve essere davvero un PDF o un'immagine
function sniff(buf){
  const b = new Uint8Array(buf.slice(0, 16));
  const s = String.fromCharCode(...b);
  if(s.startsWith("%PDF")) return "application/pdf";
  if(b[0] === 0xFF && b[1] === 0xD8) return "image/jpeg";
  if(s.startsWith("\x89PNG")) return "image/png";
  if(s.startsWith("GIF8")) return "image/gif";
  if(s.startsWith("RIFF") && s.slice(8, 12) === "WEBP") return "image/webp";
  if(s.slice(4, 8) === "ftyp" && /heic|heix|mif1|msf1|heim|heis|hevc/.test(s.slice(8, 12))) return "image/heic";
  return "";
}
const newId = () => "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function readPart(file){
  if(file.size > MAX_DOC) throw new Error("big");
  const buf = await file.arrayBuffer();
  const mime = sniff(buf);
  if(!mime) throw new Error("type");
  return {buf, mime};
}
// back: foto del retro (facoltativa)
async function docAdd(file, kind, name, back){
  const a = await readPart(file), b = back ? await readPart(back) : null;
  if(b && a.buf.byteLength + b.buf.byteLength > MAX_DOC) throw new Error("big");
  const doc = {id:newId(), kind: DOC_KINDS[kind] ? kind : "altro",
    name: String(name || defaultDocName(kind)).slice(0, 60), mime: a.mime, added: iso(today()), car: kind === "patente" ? "" : curVid(),
    size: a.buf.byteLength + (b ? b.buf.byteLength : 0)};
  if(b) doc.extra = [{mime: b.mime, size: b.buf.byteLength}];
  await docPutBoth(doc, a.buf, b ? [b.buf] : []);
  if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await docsRender();
  return doc;
}
// aggiunge una foto (es. il retro) a un documento già salvato
async function docAddPage(d, file){
  if(docParts(d) >= MAX_PARTS) throw new Error("many");
  const p = await readPart(file);
  if(d.size + p.buf.byteLength > MAX_DOC) throw new Error("big");
  const n = docParts(d);
  const nd = {...d, extra: [...(d.extra || []), {mime: p.mime, size: p.buf.byteLength}], size: d.size + p.buf.byteLength};
  await tx(["meta","files"], "readwrite", (m, f) => { m.put(nd); f.put(p.buf, partKey(d.id, n)); });
  await docsRender();
  return nd;
}
async function docDropPage(d){
  const n = docParts(d) - 1;
  if(n < 1) return d;
  const gone = d.extra[n - 1];
  const nd = {...d, extra: d.extra.slice(0, -1), size: Math.max(0, d.size - gone.size)};
  if(!nd.extra.length) delete nd.extra;
  await tx(["meta","files"], "readwrite", (m, f) => { m.put(nd); f.delete(partKey(d.id, n)); });
  await docsRender();
  return nd;
}
const defaultDocName = kind => `${DOC_KINDS[kind] ? DOC_KINDS[kind].name : "Documento"} ${today().getFullYear()}`;
const docErr = e => e && e.message === "big" ? "Il file è troppo grande (massimo 60 MB)."
  : e && e.message === "type" ? "Questo file non è un PDF o una foto."
  : e && e.message === "many" ? `Al massimo ${MAX_PARTS} foto per documento.` : "Non riesco a salvarlo: forse il telefono è pieno.";

/* ---------- lista nella pagina ---------- */
let DOCS = [], renderSeq = 0;
// ogni veicolo vede i suoi documenti; la patente si vede in tutti.
// Un documento senza veicolo (o di un veicolo eliminato) va col primo.
const curVid = () => typeof S !== "undefined" && S.V ? S.V.id : "";
function docVisible(d){
  if(typeof S === "undefined" || !S.cars || d.kind === "patente") return true;
  const owner = S.cars.some(c => c.id === d.car) ? d.car : S.cars[0].id;
  return owner === S.V.id;
}
async function docsRender(){
  const my = ++renderSeq;
  let list = [];
  try{ list = await metaAll(); }catch(e){ console.error(e); }
  if(my !== renderSeq) return; // è arrivata una lista più nuova
  DOCS = list.filter(docVisible).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.added.localeCompare(a.added));
  const box = $("docList");
  if(!DOCS.length){
    box.innerHTML = `<button class="docempty" id="docFirst"><b>📁 Aggiungi il primo documento</b><br>Polizza, libretto, patente, ricevute: li apri in un attimo, anche senza rete.</button>`;
    $("docFirst").onclick = () => docAddSheet(null);
    return;
  }
  box.innerHTML = DOCS.map(d => `<button class="doc" data-doc="${esc(d.id)}">
      <span class="dic" aria-hidden="true">${esc((DOC_KINDS[d.kind] || DOC_KINDS.altro).icon)}</span>
      <span class="dn">${esc(d.name)}</span>
      <span class="dd">${esc(docLabel(d))} · ${esc(parse(d.added).toLocaleDateString("it-IT", {day:"numeric", month:"short", year:"numeric"}))}</span>
    </button>`).join("") + `<button class="doc add" id="docPlus" aria-label="Aggiungi un documento"><span aria-hidden="true">＋</span>Aggiungi</button>`;
  $("docPlus").onclick = () => docAddSheet(null);
}
$("docList").addEventListener("click", e => { const b = e.target.closest(".doc[data-doc]"); if(b) docOpen(b.dataset.doc); });

/* ---------- aggiungi senza leggere ---------- */
const hasBack = k => k === "patente" || k === "libretto";
function docAddSheet(file, kind){
  let back = null;
  kind = DOC_KINDS[kind] ? kind : "";
  openSheet(`<h2>📁 Aggiungi ${kind === "patente" ? "la patente" : "un documento"}</h2>
    <label for="aKind">Che documento è?</label>
    <select id="aKind">${KIND_ORDER.map(k => `<option value="${k}"${k === kind ? " selected" : ""}>${esc(DOC_KINDS[k].icon + " " + DOC_KINDS[k].name)}</option>`).join("")}</select>
    <div class="actions" style="margin-top:12px"><button class="btn sec" id="aPick"></button><button class="btn sec" id="aBack"></button></div>
    <input type="file" id="aFile" accept="image/*,application/pdf,.pdf" hidden>
    <input type="file" id="aFile2" accept="image/*,application/pdf,.pdf" hidden>
    <label for="aName">Nome</label><input id="aName" maxlength="60" placeholder="es. Carta verde 2026">
    <div class="actions"><button class="btn" id="aOk"${file ? "" : " disabled"}>Salva</button></div>`);
  const labels = () => {
    const k = $("aKind").value, fb = hasBack(k);
    $("aPick").textContent = file ? "✓ " + (fb ? "Fronte: " : "") + file.name : fb ? "📷 Foto del fronte" : "Scegli file o fai una foto";
    $("aBack").textContent = back ? "✓ Retro: " + back.name : fb ? "📷 Foto del retro (facoltativa)" : "＋ Seconda foto (facoltativa)";
  };
  labels();
  $("aKind").onchange = labels;
  $("aPick").onclick = () => $("aFile").click();
  $("aBack").onclick = () => $("aFile2").click();
  $("aFile").onchange = e => { const f = e.target.files[0]; if(f){ file = f; $("aOk").disabled = false; labels(); } };
  $("aFile2").onchange = e => { const f = e.target.files[0]; if(f){ back = f; labels(); } };
  once($("aOk"), async () => {
    if(!file) return;
    const k = $("aKind").value;
    try{ await docAdd(file, k, $("aName").value.trim() || (k === "patente" || k === "libretto" ? DOC_KINDS[k].name : ""), back); closeSheet(); toast("Documento salvato 📁"); }
    catch(e){ toast(docErr(e)); }
  });
}
$("docAddBtn").onclick = () => docAddSheet(null);
$("docManBtn").onclick = () => docManage();

/* ---------- eliminare ---------- */
async function docRemove(d){
  try{ await docDel(d.id); }catch(e){ toast("Non riesco a eliminarlo. Riprova."); return false; }
  await docsRender();
  return true;
}
// conferma con una scheda: si elimina solo toccando il pulsante rosso
function docAskDelete(d, after){
  openSheet(`<h2>Eliminare il documento?</h2>
    <div class="tip"><b>${esc((DOC_KINDS[d.kind] || DOC_KINDS.altro).icon)} ${esc(d.name)}</b><br>Viene tolto da questo telefono e non si può recuperare (a meno che sia in una copia dei dati).</div>
    <div class="actions"><button class="btn danger strong" id="xYes">Elimina</button><button class="btn ghost" id="xNo">No, tienilo</button></div>`);
  $("back").style.zIndex = 40; // sopra il visore
  $("xNo").onclick = closeSheet;
  once($("xYes"), async () => {
    if(!(await docRemove(d))) return;
    closeSheet(); if(after) after(); toast("Documento eliminato");
  });
}
// elenco di tutti i documenti, con "Elimina" su ognuno
function docManage(){
  if(!DOCS.length){ toast("Non hai ancora documenti."); return; }
  openSheet(`<h2>📁 I tuoi documenti</h2>
    <div class="tip">Tocca <b>Elimina</b> e poi <b>Sicuro?</b> per toglierne uno. Per aprirlo tocca il nome.</div>
    <div class="mlist">${DOCS.map(d => `<div class="mrow" data-id="${esc(d.id)}">
      <button class="mopen"><span aria-hidden="true">${esc((DOC_KINDS[d.kind] || DOC_KINDS.altro).icon)}</span> <span>${esc(d.name)}<small>${esc(docLabel(d))} · ${esc(parse(d.added).toLocaleDateString("it-IT", {day:"numeric", month:"short", year:"numeric"}))}</small></span></button>
      <button class="mdel" aria-label="Elimina ${esc(d.name)}">Elimina</button></div>`).join("")}</div>`);
  $("sheet").querySelectorAll(".mrow").forEach(row => {
    const d = DOCS.find(x => x.id === row.dataset.id);
    row.querySelector(".mopen").onclick = () => { closeSheet(); docOpen(d.id); };
    const del = row.querySelector(".mdel");
    del.onclick = async () => {
      if(!del.classList.contains("sure")){ del.classList.add("sure"); del.textContent = "Sicuro?"; return; }
      del.disabled = true;
      if(await docRemove(d)){
        row.remove(); toast("Documento eliminato");
        if(!DOCS.length) closeSheet();
      }else del.disabled = false;
    };
  });
}

/* ---------- zoom nel visore (pizzico con due dita e doppio tocco) ---------- */
let vzoom = 1;
function setZoom(z, cx, cy){
  const body = $("vBody");
  if(!body) return;
  z = Math.max(1, Math.min(4, z));
  const r = body.getBoundingClientRect();
  cx = (cx ?? r.left + r.width / 2) - r.left; cy = (cy ?? r.top + r.height / 2) - r.top;
  // il punto sotto le dita resta fermo
  const px = (body.scrollLeft + cx) / vzoom, py = (body.scrollTop + cy) / vzoom;
  vzoom = z;
  body.querySelectorAll("canvas[data-w], img[data-w]").forEach(el => { el.style.width = (+el.dataset.w * z) + "px"; });
  body.scrollLeft = px * z - cx; body.scrollTop = py * z - cy;
}
function zoomHint(){
  const v = $("viewer");
  if(!v.classList.contains("open") || localStorage.getItem("vehicle.zoomHint")) return;
  localStorage.setItem("vehicle.zoomHint", "1");
  v.insertAdjacentHTML("beforeend", `<div class="vhint" id="vHint">Allarga con due dita o tocca due volte per ingrandire</div>`);
  setTimeout(() => { const h = $("vHint"); if(h){ h.style.opacity = 0; setTimeout(() => h.remove(), 500); } }, 3500);
}
(function(){
  const v = $("viewer");
  let pinch = null, lastTap = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  v.addEventListener("touchstart", e => {
    if(!e.target.closest("#vBody")) return;
    if(e.touches.length === 2){
      pinch = {d: dist(e.touches), z: vzoom};
      e.preventDefault();
    }
  }, {passive:false});
  v.addEventListener("touchmove", e => {
    if(pinch && e.touches.length === 2){
      e.preventDefault();
      const t = e.touches;
      setZoom(pinch.z * dist(t) / pinch.d, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
    }
  }, {passive:false});
  v.addEventListener("touchend", e => {
    if(e.touches.length < 2) pinch = null;
    if(!e.target.closest("#vBody") || e.changedTouches.length !== 1 || e.touches.length) return;
    const now = Date.now(), t = e.changedTouches[0];
    if(now - lastTap < 300){ e.preventDefault(); setZoom(vzoom > 1.2 ? 1 : 2.5, t.clientX, t.clientY); lastTap = 0; }
    else lastTap = now;
  }, {passive:false});
  // sul computer: Ctrl/⌘ + rotellina, o doppio clic
  v.addEventListener("wheel", e => { if((e.ctrlKey || e.metaKey) && e.target.closest("#vBody")){ e.preventDefault(); setZoom(vzoom * (e.deltaY < 0 ? 1.15 : 1/1.15), e.clientX, e.clientY); } }, {passive:false});
  v.addEventListener("dblclick", e => { if(e.target.closest("#vBody")) setZoom(vzoom > 1.2 ? 1 : 2.5, e.clientX, e.clientY); });
})();

/* ---------- visore ---------- */
let viewSeq = 0;
async function docOpen(id){
  const my = ++viewSeq;
  let d, bufs;
  try{ d = await metaGet(id); bufs = d ? await filesGet(d) : null; }
  catch(e){ console.error(e); toast("Non riesco ad aprire il documento. Riprova."); return; }
  if(my !== viewSeq) return;
  if(!d || !bufs || !bufs[0]){ toast("Documento non trovato."); docsRender(); return; }
  bufs = bufs.map(b => b || new ArrayBuffer(0));
  const v = $("viewer");
  if(v.classList.contains("open")) docFree();
  v.innerHTML = `<div class="vbar">
      <button class="vbtn" id="vClose" aria-label="Chiudi">✕</button>
      <div class="vt">${esc((DOC_KINDS[d.kind] || DOC_KINDS.altro).icon)} ${esc(d.name)}</div>
      <button class="vbtn" id="vDel" aria-label="Elimina documento">🗑</button>
      <button class="vbtn" id="vMenu" aria-label="Opzioni documento">•••</button>
    </div>
    <div class="vbody" id="vBody"><div class="vload">Apro il documento…</div></div>`;
  v.classList.add("open");
  document.body.classList.add("lock");
  $("vClose").onclick = docClose;
  $("vMenu").onclick = () => docMenu(d, bufs);
  $("vDel").onclick = () => docAskDelete(d, () => docClose());
  $("vClose").focus({preventScroll:true});
  const body = $("vBody"), multi = bufs.length > 1;
  const w = Math.min(body.clientWidth - 16, 900);
  let shown = 0, total = 0, cleared = false, failed = null;
  const clear = () => { if(!cleared){ body.innerHTML = ""; cleared = true; } };
  for(let n = 0; n < bufs.length; n++){
    if(my !== viewSeq) return;
    const mime = partMime(d, n), buf = bufs[n];
    if(mime !== "application/pdf"){
      clear();
      if(multi) body.insertAdjacentHTML("beforeend", `<div class="vcap">${esc(partName(d, n))}</div>`);
      const url = URL.createObjectURL(new Blob([buf], {type:mime}));
      viewerUrls.push(url);
      const img = new Image();
      img.alt = multi ? `${d.name} – ${partName(d, n)}` : d.name;
      img.onload = () => { const iw = Math.min(img.naturalWidth, w); img.dataset.w = iw; img.style.width = (iw * vzoom) + "px"; zoomHint(); };
      img.src = url;
      body.append(img);
      continue;
    }
    try{
      const lib = await getPdf();
      if(my !== viewSeq) return;
      const pdf = await lib.getDocument({data: new Uint8Array(buf.slice(0)), isEvalSupported:false, enableXfa:false}).promise;
      viewerPdfs.push(pdf);
      if(my !== viewSeq) return;
      clear();
      if(multi) body.insertAdjacentHTML("beforeend", `<div class="vcap">${esc(partName(d, n))}</div>`);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      total += pdf.numPages;
      const pages = Math.min(pdf.numPages, Math.max(0, MAX_PAGES - shown));
      for(let p = 1; p <= pages; p++){
        const page = await pdf.getPage(p);
        if(my !== viewSeq) return;
        const base = page.getViewport({scale:1});
        // sotto i limiti delle immagini dell'iPhone (circa 16 milioni di pixel)
        const scale = Math.min(w / base.width * dpr, Math.sqrt(16e6 / (base.width * base.height)));
        const vp = page.getViewport({scale});
        const c = document.createElement("canvas");
        c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); c.style.width = (w * vzoom) + "px"; c.dataset.w = w;
        c.setAttribute("aria-label", `Pagina ${p}`);
        body.append(c);
        await page.render({canvasContext: c.getContext("2d"), viewport: vp}).promise;
        page.cleanup();
        shown++;
      }
      if(my === viewSeq) zoomHint();
    }catch(e){ console.error(e); failed = e; }
  }
  if(my !== viewSeq) return;
  if(total > shown){
    body.insertAdjacentHTML("beforeend", `<div class="vload" style="margin:16px 0">Mostro le prime ${shown} pagine su ${total}. Per vederle tutte usa ••• → Condividi.</div>`);
  }
  if(failed){
    if(!cleared) body.innerHTML = "";
    body.insertAdjacentHTML("beforeend", `<div class="vload"${cleared ? ' style="margin:16px 0"' : ""}>Non riesco a mostrar${cleared ? "e una parte" : "lo"} qui${navigator.onLine ? "" : " senza internet (la prima volta serve la rete)"}.<br><br><button class="btn" id="vShare">Apri con un'altra app</button></div>`);
    $("vShare").onclick = () => shareDoc(d, bufs);
  }
}
let viewerUrls = [], viewerPdfs = [];
function docFree(){
  $("viewer").querySelectorAll("canvas").forEach(c => { c.width = c.height = 0; }); // libera la memoria subito
  viewerPdfs.forEach(p => { try{ p.destroy(); }catch(e){} }); viewerPdfs = [];
  viewerUrls.forEach(u => URL.revokeObjectURL(u)); viewerUrls = [];
}
function docClose(){
  viewSeq++;
  vzoom = 1;
  const v = $("viewer");
  docFree();
  v.classList.remove("open"); v.innerHTML = "";
  if(!$("back").classList.contains("open")) document.body.classList.remove("lock");
}
function docFile(d, buf, n = 0){
  const mime = partMime(d, n);
  const ext = mime === "application/pdf" ? "pdf" : (mime.split("/")[1] || "jpg").replace("jpeg", "jpg");
  const suffix = docParts(d) > 1 ? " - " + partName(d, n).toLowerCase() : "";
  return new File([buf], d.name.replace(/[\\/:*?"<>|]/g, "-") + suffix + "." + ext, {type: mime});
}
const docFiles = (d, bufs) => bufs.map((b, n) => docFile(d, b, n));
async function shareDoc(d, bufs){
  const files = docFiles(d, bufs);
  if(navigator.canShare && navigator.canShare({files})){
    try{ await navigator.share({files, title:d.name}); }catch(e){}
    return;
  }
  files.forEach((file, n) => setTimeout(() => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }, n * 400));
}
function docMenu(d, bufs){
  const canShare = navigator.canShare && navigator.canShare({files: docFiles(d, bufs)});
  const size = d.size < 1048576 ? Math.max(1, Math.round(d.size / 1024)) + " KB" : (d.size / 1048576).toFixed(1).replace(".", ",") + " MB";
  const n = docParts(d);
  openSheet(`<h2><span aria-hidden="true">${esc((DOC_KINDS[d.kind] || DOC_KINDS.altro).icon)}</span> ${esc(d.name)}</h2>
    <div class="tip">Aggiunto ${esc(ilData(d.added))} · ${n > 1 ? esc(docLabel(d).toLowerCase()) + " · " : ""}${size}</div>
    <div class="actions" style="margin-top:6px">
      <button class="btn" id="mShare">${canShare ? "Condividi o salva in File" : "Scarica"}</button>
      ${n < MAX_PARTS ? `<button class="btn sec" id="mPage">${n === 1 ? "＋ Aggiungi il retro / un'altra foto" : "＋ Aggiungi un'altra foto"}</button>` : ""}
      ${n > 1 ? `<button class="btn ghost" id="mDrop">Togli l'ultima foto (${esc(partName(d, n - 1).toLowerCase())})</button>` : ""}
    </div>
    <input type="file" id="mFile" accept="image/*,application/pdf,.pdf" hidden>
    <label for="mName">Nome</label><input id="mName" value="${esc(d.name)}" maxlength="60">
    <label for="mKind">Tipo</label><select id="mKind">${KIND_ORDER.map(k => `<option value="${k}"${k === d.kind ? " selected" : ""}>${esc(DOC_KINDS[k].icon + " " + DOC_KINDS[k].name)}</option>`).join("")}</select>
    <div class="actions">
      <button class="btn sec" id="mSave">Salva le modifiche</button>
      <button class="btn danger" id="mDel">Elimina documento</button>
    </div>`);
  $("back").style.zIndex = 40; // sopra il visore; closeSheet lo rimette a posto
  $("mShare").onclick = () => shareDoc(d, bufs);
  if($("mPage")){
    $("mPage").onclick = () => $("mFile").click();
    $("mFile").onchange = async e => {
      const f = e.target.files[0]; if(!f) return;
      try{ await docAddPage(d, f); }catch(err){ toast(docErr(err)); return; }
      closeSheet(); docOpen(d.id); toast(n === 1 ? "Foto aggiunta 📁" : "Foto aggiunta");
    };
  }
  if($("mDrop")) $("mDrop").onclick = () => {
    $("mDrop").outerHTML = `<button class="btn danger strong" id="mDrop2">Tocca di nuovo per togliere la foto</button>`;
    once($("mDrop2"), async () => {
      try{ await docDropPage(d); }catch(e){ toast("Non riesco a toglierla."); return; }
      closeSheet(); docOpen(d.id); toast("Foto tolta");
    });
  };
  once($("mSave"), async () => {
    d.name = $("mName").value.trim() || d.name; d.kind = DOC_KINDS[$("mKind").value] ? $("mKind").value : "altro";
    try{ await metaPut(d); }catch(e){ toast("Non riesco a salvare."); return; }
    await docsRender(); closeSheet();
    const t = $("viewer").querySelector(".vt"); if(t) t.textContent = DOC_KINDS[d.kind].icon + " " + d.name;
  });
  $("mDel").onclick = () => {
    $("mDel").outerHTML = `<button class="btn danger strong" id="mDel2">Tocca di nuovo per eliminare</button>`;
    once($("mDel2"), async () => {
      try{ await docDel(d.id); }catch(e){ toast("Non riesco a eliminarlo."); return; }
      await docsRender(); closeSheet(); docClose(); toast("Documento eliminato");
    });
  };
}

/* ---------- copia dei dati: anche i documenti ---------- */
function bufToB64(buf){
  const b = new Uint8Array(buf);
  if(b.toBase64) return b.toBase64();
  let s = "";
  for(let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(s);
}
// aggiunge i documenti alla copia un pezzo alla volta (niente stringa gigante in memoria)
async function docsBackupParts(parts){
  const list = await metaAll();
  let n = 0;
  for(const d of list){
    const bufs = await filesGet(d).catch(() => null);
    if(!bufs || !bufs[0]) continue;
    parts.push(n ? "," : "", JSON.stringify({id:d.id, kind:d.kind, name:d.name, mime:d.mime, added:d.added, car:d.car || "", data:""}).replace(/""}$/, '"'), bufToB64(bufs[0]), '"');
    const more = bufs.slice(1).filter(Boolean);
    if(more.length){
      parts.push(',"extra":[');
      more.forEach((b, k) => parts.push(k ? ',"' : '"', bufToB64(b), '"'));
      parts.push("]");
    }
    parts.push("}");
    n++;
  }
  return n;
}
function b64ToBuf(s){
  if(Uint8Array.fromBase64) return Uint8Array.fromBase64(s).buffer;
  const bin = atob(s), u = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
}
async function docsFromBackup(list){
  if(!Array.isArray(list)) return 0;
  let n = 0;
  for(const d of list.slice(0, 300)){
    if(!d || typeof d.data !== "string" || d.data.length > MAX_DOC * 1.4) continue;
    try{
      const buf = b64ToBuf(d.data), mime = sniff(buf);
      if(!mime || !OK_MIME.test(mime)) continue;
      const id = String(d.id || "").replace(/[^a-z0-9]/gi, "").slice(0, 30) || newId();
      const more = [], extra = [];
      let size = buf.byteLength;
      for(const x of (Array.isArray(d.extra) ? d.extra : []).slice(0, MAX_PARTS - 1)){
        if(typeof x !== "string" || x.length > MAX_DOC * 1.4) continue;
        const b = b64ToBuf(x), m = sniff(b);
        if(!m || !OK_MIME.test(m)) continue;
        more.push(b); extra.push({mime: m, size: b.byteLength}); size += b.byteLength;
      }
      const doc = {id, kind: DOC_KINDS[d.kind] ? d.kind : "altro", name: String(d.name || "Documento").slice(0, 60), mime,
        added: DATE_RE.test(d.added) ? d.added : iso(today()), size, car: String(d.car || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 12)};
      if(extra.length) doc.extra = extra;
      await docDel(id).catch(() => {}); // niente foto vecchie rimaste sotto lo stesso id
      await docPutBoth(doc, buf, more);
      n++;
    }catch(e){ console.error(e); }
  }
  await docsRender();
  return n;
}

migrate().catch(e => console.error(e)).finally(docsRender);
