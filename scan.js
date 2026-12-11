"use strict";
// Lettura dei documenti (polizza, libretto, patente, ricevuta del bollo) direttamente sul telefono.
// Il file non lascia il dispositivo: da internet si scaricano solo i programmi di lettura (pdf.js e Tesseract).
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

const DOC_TYPES = {
  assicurazione: {name:"Polizza / certificato assicurazione", kw:/polizz|assicura|r\.?c\.?a\b|r\.?c\. auto|responsabilit[aà] civile|compagnia|premio|contraente|massimal/g},
  libretto: {name:"Libretto (carta di circolazione)", kw:/carta di circolazione|immatricola|motorizzazione|telaio|cilindrata|\bd\.1\b|omologazione|libretto|massa/g},
  patente: {name:"Patente", kw:/patente|driving licen|permis de conduire|f[uü]hrerschein|\b4a\b|\b4b\b|categori/g},
  bollo: {name:"Ricevuta del bollo", kw:/tassa automobilistica|tasse automobilistiche|bollo|pagopa|mesi di validit|regione/g},
};

/* ---------- caricamento librerie ---------- */
let pdfLib, tessLoaded;
async function getPdf(){
  if(!pdfLib){
    pdfLib = await import(PDFJS + "pdf.min.mjs");
    pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
  }
  return pdfLib;
}
function getTess(){
  return tessLoaded ||= new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = TESS; s.onload = () => ok(window.Tesseract); s.onerror = () => { tessLoaded = null; ko(new Error("net")); };
    document.head.append(s);
  });
}

/* ---------- da file a testo ---------- */
async function imageToCanvas(src){
  const bmp = await createImageBitmap(src);
  const k = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d");
  g.filter = "grayscale(1) contrast(1.35)";
  g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
async function ocr(canvas, progress, base, span){
  const T = await getTess();
  const r = await T.recognize(canvas, "ita", {logger: m => { if(m.status === "recognizing text") progress(base + span * m.progress); }});
  return r.data.text || "";
}
async function fileToText(file, progress){
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  if(isPdf){
    const lib = await getPdf();
    const doc = await lib.getDocument({data: new Uint8Array(await file.arrayBuffer())}).promise;
    const pages = Math.min(doc.numPages, 6);
    let text = "";
    for(let p = 1; p <= pages; p++){
      const tc = await (await doc.getPage(p)).getTextContent();
      text += tc.items.map(i => i.str + (i.hasEOL ? "\n" : " ")).join("") + "\n";
      progress(0.3 * p / pages);
    }
    if(text.replace(/\s/g, "").length > 80) return text;
    // PDF fatto di scansioni: si leggono le immagini delle pagine
    text = "";
    const n = Math.min(doc.numPages, 3);
    for(let p = 1; p <= n; p++){
      const page = await doc.getPage(p), vp = page.getViewport({scale: 2});
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({canvasContext: c.getContext("2d"), viewport: vp}).promise;
      text += await ocr(c, progress, 0.3 + 0.7 * (p - 1) / n, 0.7 / n) + "\n";
    }
    return text;
  }
  return ocr(await imageToCanvas(file), progress, 0.05, 0.95);
}

/* ---------- date nel testo ---------- */
const MESI = {gennaio:1,febbraio:2,marzo:3,aprile:4,maggio:5,giugno:6,luglio:7,agosto:8,settembre:9,ottobre:10,novembre:11,dicembre:12,
  gen:1,feb:2,mar:3,apr:4,mag:5,giu:6,lug:7,ago:8,set:9,ott:10,nov:11,dic:12};
function cleanOcr(t){
  // errori tipici della lettura: O al posto di 0, l/I al posto di 1 vicino ai numeri
  return t.replace(/(?<=\d)[Oo]|[Oo](?=\d)/g, "0").replace(/(?<=\d)[lI|]|[lI|](?=\d[\d\/.\-])/g, "1");
}
const validDate = (y, m, d) => { const t = new Date(y, m - 1, d); return y >= 1950 && y <= 2100 && t.getMonth() === m - 1 && t.getDate() === d; };
function findDates(text){
  const out = [], seen = new Set();
  const push = (y, m, d, idx, kind) => {
    if(y < 100) y += y <= 50 ? 2000 : 1900;
    if(kind === "my" ? !(y >= 1950 && y <= 2100 && m >= 1 && m <= 12) : !validDate(y, m, d)) return;
    const key = idx + kind; if(seen.has(key)) return; seen.add(key);
    out.push({iso: kind === "my" ? `${y}-${pad(m)}` : `${y}-${pad(m)}-${pad(d)}`, y, m, d, idx, kind});
  };
  let r;
  const full = /(?<!\d)(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4}|\d{2})(?!\d)/g;
  while((r = full.exec(text))) push(+r[3], +r[2], +r[1], r.index, "full");
  const words = /(?<!\d)(\d{1,2})\s+(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)\.?\s+(\d{4})/gi;
  while((r = words.exec(text))) push(+r[3], MESI[r[2].toLowerCase()], +r[1], r.index, "full");
  const iso8601 = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g;
  while((r = iso8601.exec(text))) push(+r[1], +r[2], +r[3], r.index, "full");
  const my = /(?<![\d\/.\-])(\d{1,2})\s?[\/\-.]\s?(\d{4})(?![\d\/.\-])/g;
  while((r = my.exec(text))) push(+r[2], +r[1], 1, r.index, "my");
  return out.sort((a, b) => a.idx - b.idx);
}
const before = (text, d, n = 55) => text.slice(Math.max(0, d.idx - n), d.idx).toLowerCase();
const fullOnly = ds => ds.filter(d => d.kind === "full");
function plateIn(text){
  const m = text.toUpperCase().match(/\b([A-Z]{2})\s?(\d{3})\s?([A-Z]{2})\b/);
  return m && !/^(IT|EU)$/.test(m[1]) ? m[1] + m[2] + m[3] : "";
}

/* ---------- regole per tipo di documento ---------- */
function guessType(text){
  const t = text.toLowerCase();
  let best = "", score = 0;
  for(const [k, v] of Object.entries(DOC_TYPES)){
    const n = (t.match(v.kw) || []).length;
    if(n > score){ best = k; score = n; }
  }
  return best;
}
function nextFuture(isoStart, years, eom){ // somma "years" anni finché la data non è futura
  let d = isoStart, guard = 0;
  while(daysTo(d) < 0 && guard++ < 60) d = addYears(d, years, eom);
  return d;
}
const eomIso = (y, m) => iso(new Date(y, m, 0)); // ultimo giorno del mese m (1-12)

const ANALYZE = {
  assicurazione(text, ds){
    const cand = fullOnly(ds).map(d => {
      const b = before(text, d);
      let s = 0;
      if(/scaden|scade|fino a|fino al|\bal\s*:?\s*$|\bal\b[^\d]{0,15}$|termine|cessa|validit|copertura.{0,25}$/.test(b)) s += 3;
      if(/\bdal\b[^\d]{0,15}$|decorr|effetto|emissione|emess|nascita|nato|rilascio|stipul|pagamento|incasso/.test(b.slice(-28))) s -= 3;
      if(daysTo(d.iso) >= 0) s += 1;
      if(daysTo(d.iso) > 800) s -= 2;
      return {d, s};
    }).sort((a, b) => b.s - a.s || b.d.iso.localeCompare(a.d.iso));
    if(!cand.length) return [];
    const best = cand[0];
    return [{id:"assicurazione", due:best.d.iso, sure: best.s >= 3,
      why: best.s >= 3 ? "Data di scadenza trovata nella polizza." : "Non ho trovato la scritta \"scadenza\": è la data più probabile, controllala."}];
  },
  libretto(text, ds){
    const out = [], full = fullOnly(ds).filter(d => d.y >= 1970 && daysTo(d.iso) <= 0);
    if(!full.length) return out;
    const imm = full.find(d => /immatricol|\(\s*b\s*\)|(^|[\s\n])b[\s.:)]*$/.test(before(text, d, 30))) || [...full].sort((a, b) => a.iso.localeCompare(b.iso))[0];
    const revs = full.filter(d => /revision|esito|regolare|controllo/.test(before(text, d, 80)) && d.iso > imm.iso).sort((a, b) => b.iso.localeCompare(a.iso));
    let rev, why, sure = revs.length > 0;
    if(revs.length){
      const l = revs[0];
      rev = eomIso(l.y + 2, l.m);
      why = `Ultima revisione letta: ${itDate(l.iso)}. Si rifà ogni 2 anni entro fine mese.`;
      if(daysTo(rev) < 0){
        sure = false;
        why += " Questa data è già passata: se hai fatto una revisione più recente, metti la data giusta; altrimenti va fatta subito.";
      }
    }else{
      const first = eomIso(imm.y + 4, imm.m);
      rev = nextFuture(first, 2, true);
      why = daysTo(first) >= 0 ? `Immatricolata il ${itDate(imm.iso)}: la prima revisione si fa dopo 4 anni.`
        : `Immatricolata il ${itDate(imm.iso)}. Non ho trovato il timbro dell'ultima revisione: ho contato 4 anni + 2 alla volta. Controlla sul libretto o sul Portale dell'Automobilista.`;
    }
    out.push({id:"revisione", due:rev, sure, why});
    // il bollo di solito si paga entro la fine del mese di immatricolazione, ogni anno
    let y = today().getFullYear(), bollo = eomIso(y, imm.m);
    if(daysTo(bollo) < 0) bollo = eomIso(y + 1, imm.m);
    out.push({id:"bollo", due:bollo, sure:false,
      why:`Stima dal mese di immatricolazione (${parse(imm.iso).toLocaleDateString("it-IT", {month:"long"})}). Alcune regioni hanno date diverse: controlla sull'ultima ricevuta.`});
    return out;
  },
  patente(text, ds){
    const full = fullOnly(ds);
    if(!full.length) return [];
    const tagged = full.find(d => /4\s?b[\s.:)]*$/.test(before(text, d, 12)));
    const d = tagged || [...full].sort((a, b) => b.iso.localeCompare(a.iso))[0];
    return [{id:"patente", due:d.iso, sure: !!tagged || daysTo(d.iso) > 0,
      why: tagged ? "Data letta nel campo 4b (scadenza)." : "È la data più lontana sulla patente, di solito è la scadenza (campo 4b)."}];
  },
  bollo(text, ds){
    const scad = ds.filter(d => /scaden|validit|fino a/.test(before(text, d, 40))).sort((a, b) => b.iso.localeCompare(a.iso))[0];
    if(!scad) return [];
    // la ricevuta indica il mese in cui scade il bollo pagato: il prossimo va pagato entro la fine del mese dopo
    let due = eomIso(scad.y, scad.m + 1);
    due = nextFuture(due, 1, true);
    return [{id:"bollo", due, sure:true, why:`Il bollo pagato scade a ${parse(scad.kind === "my" ? scad.iso + "-01" : scad.iso).toLocaleDateString("it-IT", {month:"long", year:"numeric"})}: il prossimo si paga entro la fine del mese dopo.`}];
  },
};

/* ---------- interfaccia ---------- */
function scanStart(){
  openSheet(`<h2>📷 Leggi un documento</h2>
    <div class="tip">Carica il PDF della polizza oppure fai una foto al libretto, alla patente o alla ricevuta del bollo. Trovo le date e calcolo le scadenze; prima di salvare te le faccio controllare.<br><br>
    🔒 Il documento viene letto qui sul telefono e non viene mandato a nessuno.</div>
    <div class="tip">Per le foto: mettilo su un tavolo con buona luce, inquadra solo il documento, niente riflessi.</div>
    <div class="actions">
      <button class="btn" id="sPick">Scegli file o fai una foto</button>
      <button class="btn ghost" id="sNo">Chiudi</button>
    </div>
    <input type="file" id="sFile" accept="image/*,application/pdf,.pdf" hidden>`);
  $("sNo").onclick = closeSheet;
  $("sPick").onclick = () => $("sFile").click();
  $("sFile").onchange = e => { const f = e.target.files[0]; if(f) scanRun(f); };
}
async function scanRun(file){
  openSheet(`<h2>🔎 Sto leggendo…</h2>
    <div class="tip" id="sMsg">${/pdf/i.test(file.type) ? "Apro il PDF…" : "Leggo la foto: la prima volta ci mette un po' (scarica il lettore, circa 15 MB)."}</div>
    <div style="height:12px;background:#fff;border-radius:99px;overflow:hidden"><div id="sBar" style="height:100%;width:3%;background:var(--orange);transition:width .3s"></div></div>`);
  const progress = p => { const b = $("sBar"); if(b) b.style.width = Math.max(3, Math.round(p * 100)) + "%"; };
  let text;
  try{ text = cleanOcr(await fileToText(file, progress)); }
  catch(err){
    console.error(err);
    openSheet(`<h2>Non riesco a leggerlo 😕</h2><div class="tip">${err && err.message === "net" ? "Per leggere il documento la prima volta serve internet. Riprova quando sei connesso." : "Il file non si apre. Prova con una foto più nitida o con il PDF originale."}</div>
      <div class="actions"><button class="btn" id="sAgain">Riprova</button><button class="btn ghost" id="sNo">Chiudi</button></div>`);
    $("sAgain").onclick = scanStart; $("sNo").onclick = closeSheet;
    return;
  }
  scanResult(text, guessType(text));
}
function scanResult(text, type){
  const ds = findDates(text);
  const props = type ? ANALYZE[type](text, ds) : [];
  const plate = plateIn(text);
  const datesList = [...new Set(fullOnly(ds).map(d => d.iso))].sort();
  openSheet(`<h2>${props.length ? "Ecco cosa ho trovato" : "Non sono riuscito a capire le date"}</h2>
    <label for="rType">Che documento è?</label>
    <select id="rType"><option value="">— scegli —</option>${Object.entries(DOC_TYPES).map(([k, v]) => `<option value="${k}"${k === type ? " selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
    ${props.map((p, n) => { const m = meta(S.items.find(i => i.id === p.id) || {id:p.id}); return `
      <div class="tip" style="margin-top:14px">
        <label class="toggle" style="margin:0 0 8px;padding:0"><span>${esc(m.icon)} ${esc(m.name)}${p.sure ? "" : ' <span class="pill p-warn" style="font-size:11px;padding:3px 8px">da controllare</span>'}</span><input type="checkbox" id="rOn${n}" checked></label>
        <input type="date" id="rDue${n}" value="${esc(p.due)}">
        <div style="font-size:13.5px;color:var(--muted);margin-top:8px">${esc(p.why)}</div>
      </div>`; }).join("")}
    ${plate && !S.car.plate ? `<label class="toggle">Salva la targa ${esc(plate)}<input type="checkbox" id="rPlate" checked></label>` : ""}
    ${!props.length ? `<div class="tip">${datesList.length ? "Ho letto queste date, ma non so a cosa corrispondono. Scegli il tipo di documento qui sopra oppure inseriscile a mano toccando la voce giusta." : "Non ho trovato date. Riprova con una foto più nitida, più vicina e con più luce."}</div>` : ""}
    ${datesList.length ? `<details style="margin-top:12px"><summary style="color:var(--muted);font-size:14px">Date lette nel documento (${datesList.length})</summary><p style="font-size:14px">${datesList.map(d => esc(itDate(d))).join(" · ")}</p></details>` : ""}
    <div class="actions">
      ${props.length ? `<button class="btn" id="rOk">Salva le scadenze</button>` : ""}
      <button class="btn sec" id="rAgain">Leggi un altro documento</button>
      <button class="btn ghost" id="rNo">Chiudi</button>
    </div>`);
  $("rType").onchange = e => scanResult(text, e.target.value);
  $("rAgain").onclick = scanStart;
  $("rNo").onclick = closeSheet;
  if($("rOk")) $("rOk").onclick = () => {
    const saved = [];
    props.forEach((p, n) => {
      const v = $("rDue" + n).value;
      if(!$("rOn" + n).checked || !v) return;
      const it = S.items.find(i => i.id === p.id);
      if(it){ it.due = v; it.on = true; saved.push(it); }
    });
    if($("rPlate") && $("rPlate").checked) S.car.plate = plate;
    save(); render();
    if(!saved.length){ closeSheet(); return; }
    openSheet(`<h2>Fatto 👍</h2><div class="tip">Ho aggiornato: ${saved.map(i => esc(meta(i).name) + " (" + esc(itDate(i.due)) + ")").join(", ")}.<br><br>Mettile nel Calendario così ti arrivano gli avvisi.</div>
      <div class="actions"><button class="btn" id="dCal">📅 Metti nel Calendario</button><button class="btn sec" id="dMore">Leggi un altro documento</button><button class="btn ghost" id="dNo">Dopo</button></div>`);
    $("dCal").onclick = () => { addToCalendar(saved); closeSheet(); };
    $("dMore").onclick = scanStart;
    $("dNo").onclick = closeSheet;
  };
}
$("scanBtn").onclick = scanStart;
