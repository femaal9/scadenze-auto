"use strict";
// Lettura dei documenti (polizza, libretto, patente, ricevuta del bollo) direttamente sul telefono.
// Il file non lascia il dispositivo: da internet si scaricano solo i programmi di lettura (pdf.js e Tesseract).
const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/";
const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

const DOC_TYPES = {
  assicurazione: {name:"Polizza / certificato assicurazione", kw:/polizz|assicura|r\.?c\.?a\b|r\.?c\. auto|responsabilit[aà] civile|compagnia|premio|contraente|massimal/g},
  libretto: {name:"Libretto (carta di circolazione)", kw:/carta di circolazione|immatricola|motorizzazione|telaio|cilindrata|\bd\.1\b|omologazione|libretto|massa/g},
  patente: {name:"Patente", kw:/patente|driving licen|permis de conduire|f[uü]hrerschein|\b4a\b|\b4b\b|categori/g},
  bollo: {name:"Ricevuta del bollo", kw:/tassa automobilistica|tasse automobilistiche|bollo|pagopa|mesi di validit|validit[aà] mesi|regione|riduzion/g,
    strong:/tass[ae] automobilistic|bollo auto|pagamento bollo/},
  revisione: {name:"Ricevuta / certificato di revisione", kw:/revisione|centro revisioni|esito|regolare|ripetere|prenotazione revisione/g,
    strong:/certificato di revisione|esito\s*:?\s*regolare|centro revisioni/},
  tagliando: {name:"Fattura del tagliando / officina", kw:/tagliando|officina|filtro olio|olio motore|manodopera|ricambi|km\b/g,
    strong:/tagliando/},
};
DOC_TYPES.assicurazione.strong = /quietanza|certificato di assicurazione|polizza (n|r\.?c)/;
DOC_TYPES.patente.strong = /patente di guida/;
DOC_TYPES.libretto.strong = /carta di circolazione/;

// è una ricevuta di pagamento? cerca la data in cui è stato pagato
const PAY_KW = /ricevuta|quietanza|pagamento|pagato|eseguit|esito.{0,15}(positivo|ok)|importo|addebit|transazione|\bcro\b|\btrn\b|iuv|codice avviso|data operazione/;
function paymentDate(text, ds){
  if(!PAY_KW.test(text.toLowerCase())) return null;
  const full = fullOnly(ds).filter(d => daysTo(d.iso) <= 1 && daysTo(d.iso) > -800);
  const tagged = full.filter(d => /pagament|pagat|operazion|eseguit|versament|transazion|addebit|contabil|quietanza|incass|data\s*:?\s*$/.test(before(text, d, 35)));
  const pick = (tagged.length ? tagged : full).sort((a, b) => b.iso.localeCompare(a.iso))[0];
  return pick ? pick.iso : null;
}

/* ---------- caricamento librerie ---------- */
// pdf.js "legacy": funziona anche su iPhone con iOS 16.4–17.3
const TESS_SRI = "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F";
let pdfLib, tessLoaded;
async function getPdf(){
  if(!pdfLib){
    try{ pdfLib = await import(PDFJS + "pdf.min.mjs"); }
    catch(e){ throw new Error("net"); }
    pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.mjs";
    // tiene in memoria anche il "motore" del lettore, così i PDF si aprono pure senza rete
    if(window.caches) caches.open("vehicle-lib-v1").then(c => c.match(PDFJS + "pdf.worker.min.mjs").then(h => h || c.add(PDFJS + "pdf.worker.min.mjs"))).catch(() => {});
  }
  return pdfLib;
}
function getTess(){
  return tessLoaded ||= new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = TESS; s.integrity = TESS_SRI; s.crossOrigin = "anonymous";
    s.onload = () => ok(window.Tesseract); s.onerror = () => { tessLoaded = null; s.remove(); ko(new Error("net")); };
    document.head.append(s);
  });
}

/* ---------- da file a testo ---------- */
// passa da <img>: rispetta la rotazione delle foto dell'iPhone e legge anche le HEIC
function loadImage(file){
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); ok(img); };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error("img")); };
    img.src = url;
  });
}
// bianco e nero con un po' di contrasto: la lettura viene meglio (fatto a mano, l'iPhone non supporta ctx.filter)
function boost(c){
  const g = c.getContext("2d", {willReadFrequently:true}), im = g.getImageData(0, 0, c.width, c.height), p = im.data;
  for(let i = 0; i < p.length; i += 4){
    let y = 0.299 * p[i] + 0.587 * p[i+1] + 0.114 * p[i+2];
    y = (y - 128) * 1.35 + 128;
    p[i] = p[i+1] = p[i+2] = y < 0 ? 0 : y > 255 ? 255 : y;
  }
  g.putImageData(im, 0, 0);
  return c;
}
async function imageToCanvas(file){
  const img = await loadImage(file);
  const w = img.naturalWidth, h = img.naturalHeight;
  const k = Math.min(1, 2200 / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return boost(c);
}
// un solo "lettore" per tutto il documento, chiuso alla fine
async function withOcr(fn){
  const T = await getTess();
  let worker;
  try{ worker = await T.createWorker("ita"); }
  catch(e){ throw new Error("net"); }
  try{ return await fn(worker); }
  finally{ worker.terminate().catch(() => {}); }
}
async function ocr(worker, canvas, progress, base, span){
  const timer = setInterval(() => progress(base + span * 0.5), 1500); // la versione 5 non dà l'avanzamento della singola pagina
  try{ const r = await worker.recognize(canvas); return r.data.text || ""; }
  finally{ clearInterval(timer); progress(base + span); c0(canvas); }
}
const c0 = c => { c.width = c.height = 0; };
async function fileToText(file, progress){
  if(file.size > 60e6) throw new Error("big");
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const isPdf = String.fromCharCode(...head) === "%PDF-" || file.type === "application/pdf";
  if(isPdf){
    const lib = await getPdf();
    const doc = await lib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported:false, enableXfa:false}).promise;
    try{
      const pages = Math.min(doc.numPages, 6);
      let text = "";
      for(let p = 1; p <= pages; p++){
        const tc = await (await doc.getPage(p)).getTextContent();
        text += tc.items.map(i => i.str + (i.hasEOL ? "\n" : " ")).join("") + "\n";
        progress(0.3 * p / pages);
      }
      if(text.replace(/\s/g, "").length > 80) return text;
      // PDF fatto di scansioni: si leggono le immagini delle pagine
      const n = Math.min(doc.numPages, 3);
      return await withOcr(async w => {
        let t = "";
        for(let p = 1; p <= n; p++){
          const page = await doc.getPage(p), base = page.getViewport({scale:1});
          const vp = page.getViewport({scale: Math.min(2, 2400 / Math.max(base.width, base.height))});
          const c = document.createElement("canvas"); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
          await page.render({canvasContext: c.getContext("2d"), viewport: vp}).promise;
          t += await ocr(w, boost(c), progress, 0.3 + 0.7 * (p - 1) / n, 0.7 / n) + "\n";
        }
        return t;
      });
    }finally{ doc.destroy(); }
  }
  progress(0.05);
  const c = await imageToCanvas(file);
  return withOcr(w => ocr(w, c, progress, 0.1, 0.9));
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
  // mese scritto a parole senza giorno (es. "scadenza MARZO 2026")
  const monthYear = /(?<!\d\s{0,2})\b(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)\s*[\/\-]?\s*(\d{4})/gi;
  while((r = monthYear.exec(text))) push(+r[2], MESI[r[1].toLowerCase()], 1, r.index, "my");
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
    const n = (t.match(v.kw) || []).length + (v.strong && v.strong.test(t) ? 10 : 0);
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
    const paid = /quietanza|pagat|ricevuta/.test(text.toLowerCase()) ? paymentDate(text, ds) : null;
    return [{id:"assicurazione", due:best.d.iso, sure: best.s >= 3, paid,
      why: (paid ? `Pagata ${ilData(paid)}. ` : "") + (best.s >= 3 ? "Data di scadenza trovata nella polizza." : "Non ho trovato la scritta \"scadenza\": è la data più probabile, controllala.")}];
  },
  libretto(text, ds){
    const out = [], full = fullOnly(ds).filter(d => d.y >= 1970 && daysTo(d.iso) <= 0);
    if(!full.length) return out;
    const notI = full.filter(d => !/(^|[\s(])i[\s.:)]*$/.test(before(text, d, 8)));
    const imm = notI.find(d => /prima immatricol|\(\s*b\s*\)|(^|[\s\n])b[\s.:)]*$/.test(before(text, d, 30)))
      || notI.find(d => /immatricol/.test(before(text, d, 30)))
      || [...(notI.length ? notI : full)].sort((a, b) => a.iso.localeCompare(b.iso))[0];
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
      why = daysTo(first) >= 0 ? `Immatricolata ${ilData(imm.iso)}: la prima revisione si fa dopo 4 anni.`
        : `Immatricolata ${ilData(imm.iso)}. Non ho trovato il timbro dell'ultima revisione: ho contato 4 anni + 2 alla volta. Controlla sul libretto o sul Portale dell'Automobilista.`;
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
    const birth = full.find(x => /(^|[\s\n])3[\s.:)]*$/.test(before(text, x, 8))) || [...full].sort((a, b) => a.iso.localeCompare(b.iso))[0];
    const sameDay = birth && birth !== d && birth.m === d.m && birth.d === d.d;
    return [{id:"patente", due:d.iso, sure: (!!tagged || daysTo(d.iso) > 0) && (sameDay || !!tagged),
      why: tagged ? "Data letta nel campo 4b (scadenza)." : "È la data più lontana sulla patente, di solito è la scadenza (campo 4b)."}];
  },
  bollo(text, ds){
    const t = text.toLowerCase();
    const paid = paymentDate(text, ds);
    const mm = t.match(/(?:mesi\s*(?:di\s*)?validit[aà]|validit[aà]\s*(?:in\s*)?mesi|n\.?\s*mesi|mesi\s*pagati)\D{0,6}(\d{1,2})/)
      || t.match(/validit[aà]\D{0,4}(\d{1,2})\s*mesi/);
    const months = mm && +mm[1] >= 1 && +mm[1] <= 12 ? +mm[1] : 12;
    // il mese di scadenza: "scadenza 03/2026", "scadenza marzo 2026", "valido fino al 31/03/2027"...
    const cand = ds.filter(d => /scaden|scad\.|validit|fino a|valido/.test(before(text, d, 45)) && d.y >= 2000
        && d.iso !== paid && !/pagament|pagat|operazion|addebit|versament|eseguit|ore\s*$/.test(before(text, d, 22)))
      .map(d => ({d, end: /fino a|valido|validit[aà] fino/.test(before(text, d, 30))}))
      .sort((a, b) => (a.d.kind === "my" ? 0 : 1) - (b.d.kind === "my" ? 0 : 1) || b.d.iso.localeCompare(a.d.iso));
    const ref = paid ? parse(paid) : today();
    if(!cand.length){
      if(!paid) return [];
      // c'è solo la data del pagamento: si suppone 12 mesi da quel mese
      const p = parse(paid);
      return [{id:"bollo", due: eomIso(p.getFullYear() + 1, p.getMonth() + 1), sure:false, paid,
        why:`Pagato ${ilData(paid)}. Non ho trovato il mese di scadenza: ho contato un anno dal pagamento, controlla.`}];
    }
    const {d, end} = cand[0];
    const monthsBetween = (d.y - ref.getFullYear()) * 12 + (d.m - 1 - ref.getMonth());
    // se la scadenza è vicina alla data del pagamento è quella appena pagata: si aggiungono i mesi di validità.
    // se è parecchio dopo, è già la fine del periodo coperto.
    let endY = d.y, endM = d.m;
    if(!end && monthsBetween < Math.max(1, months - 3)){ endM += months; endY += Math.floor((endM - 1) / 12); endM = (endM - 1) % 12 + 1; }
    const due = eomIso(endY, endM + 1);
    const nome = m => new Date(endY, m - 1, 1).toLocaleDateString("it-IT", {month:"long", year:"numeric"});
    return [{id:"bollo", due, sure:true, paid,
      why:`${paid ? `Pagato ${ilData(paid)}. ` : ""}Il bollo pagato vale fino a ${nome(endM)}: il prossimo si paga entro la fine del mese dopo.`}];
  },
  revisione(text, ds){
    const t = text.toLowerCase();
    const nextTag = ds.find(d => /prossima revisione|entro (il|la fine)|scadenza/.test(before(text, d, 40)) && daysTo(d.kind === "my" ? d.iso + "-01" : d.iso) > -400);
    const ripetere = /esito\W{0,12}(da\s*)?(ripetere|sospes)/.test(t);
    const done = fullOnly(ds).filter(d => daysTo(d.iso) <= 1 && daysTo(d.iso) > -1500).sort((a, b) => b.iso.localeCompare(a.iso));
    const tagged = done.find(d => d !== nextTag && /revision|esito|eseguit|effettuat|controllo|data (della )?revisione/.test(before(text, d, 40)))
      || done.find(d => d !== nextTag && /data/.test(before(text, d, 15)));
    const l = tagged || done.find(d => d !== nextTag);
    if(!l) return [];
    if(ripetere){
      const m1 = new Date(l.y, l.m, l.d); // un mese dopo
      return [{id:"revisione", due: iso(m1), sure:false,
        why:`Attenzione: l'esito è "da ripetere". Hai un mese per rifarla (entro ${itDate(iso(m1))}). Dopo, segna la nuova revisione.`}];
    }
    if(nextTag){
      const due = nextTag.kind === "my" ? eomIso(nextTag.y, nextTag.m) : nextTag.iso;
      return [{id:"revisione", due, sure:true, paid:l.iso, why:`Revisione fatta ${ilData(l.iso)}. La prossima scadenza è scritta sul certificato.`}];
    }
    return [{id:"revisione", due: eomIso(l.y + 2, l.m), sure:true, paid: l.iso,
      why:`Revisione fatta ${ilData(l.iso)}: la prossima entro la fine del mese, tra 2 anni.`}];
  },
  tagliando(text, ds){
    const p = paymentDate(text, ds) || (fullOnly(ds).filter(d => daysTo(d.iso) <= 1).sort((a, b) => b.iso.localeCompare(a.iso))[0] || {}).iso;
    if(!p) return [];
    const km = (text.match(/km\D{0,5}(\d{1,3}(?:[.\s]?\d{3})+|\d{4,6})/i) || [])[1];
    return [{id:"tagliando", due: addYears(p, 1), sure:false, paid:p, note: km ? `Tagliando a ${km.replace(/\s/g, ".")} km` : "",
      why:`Tagliando fatto ${ilData(p)}${km ? ` a ${km} km` : ""}: il prossimo tra un anno (o prima, se arrivi ai km del libretto).`}];
  },
};

/* ---------- interfaccia ---------- */
function scanStart(){
  openSheet(`<h2>📷 Leggi un documento</h2>
    <div class="tip">Polizza, libretto, patente o una ricevuta (bollo, assicurazione, revisione, tagliando): trovo le date e, se è una ricevuta, la segno come pagata. Prima di salvare te le faccio controllare.<br><br>
    🔒 Il documento viene letto qui sul telefono e non viene mandato a nessuno.</div>
    <div class="tip">Per le foto: documento su un tavolo, buona luce, niente riflessi.</div>
    <div class="actions">
      <button class="btn" id="sPick">Scegli file o fai una foto</button>
    </div>
    <input type="file" id="sFile" accept="image/*,application/pdf,.pdf" hidden>`);
  $("sPick").onclick = () => $("sFile").click();
  $("sFile").onchange = e => { const f = e.target.files[0]; if(f) scanRun(f); };
}
async function scanRun(file){
  openSheet(`<h2>🔎 Sto leggendo…</h2>
    <div class="tip" id="sMsg">${/pdf/i.test(file.type) ? "Apro il PDF…" : "Leggo la foto: la prima volta ci mette un po' (scarica il lettore, circa 15 MB). Tieni l'app aperta."}</div>
    <div style="height:12px;background:#fff;border-radius:99px;overflow:hidden"><div id="sBar" style="height:100%;width:3%;background:var(--orange);transition:width .3s"></div></div>`);
  const my = sheetSeq; // se nel frattempo apri altro, il risultato non ti copre la scheda
  const progress = p => { const b = $("sBar"); if(b && my === sheetSeq) b.style.width = Math.max(3, Math.round(p * 100)) + "%"; };
  let text;
  try{ text = cleanOcr(await fileToText(file, progress)); }
  catch(err){
    console.error(err);
    if(my !== sheetSeq) return;
    openSheet(`<h2>Non riesco a leggerlo 😕</h2><div class="tip">${err && err.message === "net" ? "Per leggere il documento la prima volta serve internet. Riprova quando sei connesso." : err && err.message === "big" ? "Il file è troppo grande (massimo 60 MB)." : "Il file non si apre. Prova con una foto più nitida o con il PDF originale."}</div>
      <div class="actions"><button class="btn" id="sAgain">Riprova</button></div>`);
    $("sAgain").onclick = scanStart;
    return;
  }
  if(my !== sheetSeq){ toast("Ho finito di leggere il documento, ma hai chiuso la scheda: ricaricalo quando vuoi."); return; }
  scanResult(text, guessType(text), file);
}
function scanResult(text, type, file){
  const ds = findDates(text);
  const props = type ? ANALYZE[type](text, ds) : [];
  const plate = plateIn(text);
  const datesList = [...new Set(fullOnly(ds).map(d => d.iso))].sort();
  openSheet(`<h2>${props.length ? "Ecco cosa ho trovato" : "Non sono riuscito a capire le date"}</h2>
    <label for="rType">Che documento è?</label>
    <select id="rType"><option value="">— scegli —</option>${Object.entries(DOC_TYPES).map(([k, v]) => `<option value="${k}"${k === type ? " selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
    ${props.map((p, n) => { const m = meta(S.items.find(i => i.id === p.id) || {id:p.id}); return `
      <div class="tip" style="margin-top:14px">
        <label class="toggle" style="margin:0 0 8px;padding:0"><span><span aria-hidden="true">${esc(m.icon)}</span> ${esc(m.name)}${p.sure ? "" : ' <span class="pill p-warn" style="font-size:11px;padding:3px 8px">da controllare</span>'}</span><input type="checkbox" id="rOn${n}" checked></label>
        ${p.paid ? `<div class="pill p-ok" style="display:inline-block;margin-bottom:8px">✓ ${esc(m.done || "Fatto")} ${esc(ilData(p.paid))}</div>` : ""}
        <div style="font-size:13px;font-weight:600;color:var(--muted);margin-bottom:4px">${p.paid ? "Prossima scadenza" : "Scadenza"}</div>
        <input type="date" id="rDue${n}" value="${esc(p.due)}">
        <div style="font-size:13.5px;color:var(--muted);margin-top:8px">${esc(p.why)}</div>
      </div>`; }).join("")}
    ${plate && !S.car.plate ? `<label class="toggle">Salva la targa ${esc(plate)}<input type="checkbox" id="rPlate" checked></label>` : ""}
    ${!props.length ? `<div class="tip">${datesList.length ? "Ho letto queste date, ma non so a cosa corrispondono. Scegli il tipo di documento qui sopra oppure inseriscile a mano toccando la voce giusta." : "Non ho trovato date. Riprova con una foto più nitida, più vicina e con più luce."}</div>` : ""}
    ${file ? `<label class="toggle">📁 Tieni il documento nell'app<input type="checkbox" id="rKeep" checked></label>` : ""}
    ${file && (type === "patente" || type === "libretto") ? `<div class="actions" style="margin-top:4px"><button class="btn sec" id="rBack">📷 Aggiungi la foto del retro (facoltativa)</button></div><input type="file" id="rBackFile" accept="image/*,application/pdf,.pdf" hidden>` : ""}
    ${datesList.length ? `<details style="margin-top:12px"><summary style="color:var(--muted);font-size:14px">Date lette nel documento (${datesList.length})</summary><p style="font-size:14px">${datesList.map(d => esc(itDate(d))).join(" · ")}</p></details>` : ""}
    <div class="actions">
      ${props.length ? `<button class="btn" id="rOk">Salva le scadenze</button>` : file ? `<button class="btn" id="rOnly">Salva solo il documento</button>` : ""}
      <button class="btn sec" id="rAgain">Leggi un altro documento</button>
    </div>`);
  $("rType").onchange = e => scanResult(text, e.target.value, file);
  let back = null;
  if($("rBack")){
    $("rBack").onclick = () => $("rBackFile").click();
    $("rBackFile").onchange = e => { const f = e.target.files[0]; if(f){ back = f; $("rBack").textContent = "✓ Retro: " + f.name; if($("rKeep")) $("rKeep").checked = true; } };
  }
  const keepDoc = async () => {
    if(!file || !$("rKeep") || !$("rKeep").checked || typeof docAdd !== "function") return;
    const when = props.find(p => p.paid)?.paid;
    const kind = type || "altro", y = (when ? parse(when) : today()).getFullYear();
    const label = {assicurazione:"Assicurazione", bollo:"Ricevuta bollo", libretto:"Libretto", patente:"Patente", revisione:"Revisione", tagliando:"Tagliando"}[kind] || "Documento";
    try{ await docAdd(file, kind, kind === "libretto" || kind === "patente" ? label : `${label} ${y}`, back); return true; }
    catch(e){ toast(typeof docErr === "function" ? docErr(e) : "Non sono riuscito a salvare il documento."); return false; }
  };
  if($("rOnly")) once($("rOnly"), async () => { if(await keepDoc()){ closeSheet(); toast("Documento salvato 📁"); } });
  $("rAgain").onclick = scanStart;
  if($("rOk")) once($("rOk"), async () => {
    // si leggono i valori prima di qualsiasi attesa: la scheda potrebbe cambiare
    const vals = props.map((p, n) => ({p, v: $("rDue" + n).value, on: $("rOn" + n).checked}));
    const savePlate = $("rPlate") && $("rPlate").checked;
    await keepDoc();
    const saved = [];
    vals.forEach(({p, v, on}) => {
      if(!on || !v) return;
      const it = S.items.find(i => i.id === p.id);
      if(it){
        remember(it, snapshot(it, "Letto dal documento"));
        it.due = v; it.on = true;
        if(p.paid) it.last = p.paid;
        if(p.note && !it.note.includes(p.note)) it.note = (it.note ? it.note + "\n" : "") + p.note;
        saved.push(it);
      }
    });
    if(savePlate) S.car.plate = plate;
    save(); render();
    if(!saved.length){ closeSheet(); return; }
    openSheet(`<h2>Fatto 👍</h2><div class="tip">Ho aggiornato:<br>${saved.map(i => `<b>${esc(meta(i).name)}</b>${i.last === props.find(p => p.id === i.id)?.paid && i.last ? ` — ${esc(meta(i).done.toLowerCase())} ${esc(ilData(i.last))}` : ""}, prossima scadenza ${esc(itDate(i.due))}`).join("<br>")}.<br><br>Mettile nel Calendario così ti arrivano gli avvisi.</div>
      <div class="actions"><button class="btn" id="dCal">📅 Metti nel Calendario</button><button class="btn sec" id="dMore">Leggi un altro documento</button><button class="btn ghost" id="dNo">Dopo</button>
      <button class="btn sec" id="dUndo">↩︎ Annulla, ${saved.length === 1 ? "rimetti com'era" : "rimetti tutto com'era"}</button></div>`);
    $("dUndo").onclick = () => { closeSheet(); saved.forEach(undo); };
    $("dCal").onclick = () => addToCalendar(saved);
    $("dMore").onclick = scanStart;
    $("dNo").onclick = closeSheet;
  });
}
$("scanBtn").onclick = scanStart;
