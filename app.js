"use strict";
const KEY = "scadenzeauto.v1";
const APP_URL = "https://femaal9.github.io/scadenze-auto/";

/* ---------- regole delle scadenze ---------- */
// optional: non c'è di base, si aggiunge da "＋ Aggiungi un'altra scadenza" (solo a chi serve)
// repeat: "1y" | "2y" | "10y" | "season" (date fisse ogni anno) | "ask" (chiede la nuova data) | "none"
// eom: la scadenza vale fino a fine mese
// fromDone: la prossima si conta dal giorno in cui l'hai fatta (revisione, tagliando), non dalla vecchia scadenza
// alarms: giorni prima della scadenza in cui suona l'avviso (massimo 2: l'iPhone ne mostra 2)
const PRESETS = [
  {id:"assicurazione", name:"Assicurazione RC", icon:"🛡️", color:"#E3EEFF", repeat:"1y", alarms:[20,3],
   tip:"La data è sul contratto o nell'app della compagnia. La polizza non si rinnova da sola: dopo la scadenza sei coperto ancora 15 giorni, poi l'auto non può circolare. Un mese prima è il momento giusto per confrontare i preventivi.",
   done:"Rinnovata"},
  {id:"bollo", name:"Bollo auto", icon:"🧾", color:"#FFF0CC", repeat:"1y", eom:true, alarms:[15,2],
   tip:"Il bollo si paga entro l'ultimo giorno del mese dopo quello di scadenza (es. scade a marzo → paghi entro il 30 aprile; se è festivo, il primo giorno feriale dopo). Inserisci qui la data entro cui pagare. Alcune regioni hanno regole diverse: controlla l'ultima ricevuta. Lo paghi con PagoPA, in tabaccheria, alle Poste o dall'app della banca.",
   done:"Pagato"},
  {id:"revisione", name:"Revisione", icon:"🔧", color:"#DDF3E2", repeat:"2y", eom:true, fromDone:true, alarms:[30,5],
   tip:"La prima revisione va fatta 4 anni dopo l'immatricolazione, entro la fine di quel mese; poi ogni 2 anni, entro la fine del mese in cui hai fatto l'ultima. Non c'è tolleranza. Con esito \"ripetere\" hai un mese per rifarla. La data la trovi sul certificato di revisione o sul Portale dell'Automobilista.",
   done:"Fatta"},
  {id:"tagliando", name:"Tagliando", icon:"🛢️", color:"#FDE3E3", repeat:"1y", fromDone:true, alarms:[20,1],
   tip:"Di solito una volta all'anno oppure ogni 15.000–30.000 km (guarda il libretto di manutenzione). Scrivi nelle note i km dell'ultimo tagliando.",
   done:"Fatto"},
  {id:"invernali", name:"Gomme invernali", icon:"❄️", color:"#E6F6FB", repeat:"season", md:"11-15", alarms:[25,3],
   tip:"Dal 15 novembre al 15 aprile su molte strade servono gomme invernali o catene a bordo. Puoi montarle dal 15 ottobre. Le date possono cambiare per ordinanza locale (alcune strade di montagna partono prima). Se hai gomme 4 stagioni spegni questo promemoria.",
   done:"Montate"},
  {id:"estive", name:"Gomme estive", icon:"☀️", color:"#FFF3DD", repeat:"season", md:"05-15", alarms:[25,3],
   tip:"Le gomme invernali con codice di velocità più basso di quello del libretto vanno tolte entro il 15 maggio (le puoi cambiare dal 15 aprile). Se hai gomme 4 stagioni spegni questo promemoria.",
   done:"Montate"},
  {id:"patente", name:"Patente", icon:"🪪", color:"#EFE7FF", repeat:"ask", alarms:[90,30],
   tip:"La scadenza è sul fronte della patente (campo 4b) e cade nel giorno del tuo compleanno. Dura 10 anni se la rinnovi prima dei 50 anni, 5 anni tra i 50 e i 70, 3 anni tra i 70 e gli 80, 2 anni dopo gli 80. Non c'è tolleranza: prenota la visita medica 2–3 mesi prima.",
   done:"Rinnovata"},
  {id:"metano", name:"Bombole metano", icon:"🫧", color:"#E4F4EC", repeat:"ask", optional:true, alarms:[60,15],
   tip:"Le bombole del metano vanno revisionate: ogni 5 anni quelle italiane (DGM), ogni 4 anni quelle europee (R110). Alcune bombole R110 in materiale composito si controllano insieme alla revisione dell'auto, ogni 2 anni. La data giusta è stampata sul collo della bombola e sul cartellino GFBM, di solito nel vano motore. Con le bombole scadute l'auto non passa la revisione e rischi la multa. La revisione è gratis: paghi solo smontaggio e rimontaggio.",
   done:"Revisionate"},
  {id:"gpl", name:"Serbatoio GPL", icon:"⛽", color:"#FFEFD9", repeat:"10y", fromDone:true, optional:true, alarms:[90,20],
   tip:"Il serbatoio del GPL va sostituito 10 anni dopo il collaudo: se l'impianto è di fabbrica, dalla prima immatricolazione; se l'hai montato dopo, dalla data del collaudo dell'impianto. Con il serbatoio scaduto l'auto non passa la revisione e rischi multa e fermo. Prenota per tempo in un'officina GPL autorizzata.",
   done:"Sostituito"},
  {id:"rimorchio", name:"Revisione rimorchio", icon:"🛞", color:"#ECEAF7", repeat:"2y", eom:true, fromDone:true, optional:true, alarms:[30,5],
   tip:"Rimorchi e carrelli fino a 3,5 tonnellate: prima revisione 4 anni dopo l'immatricolazione, poi ogni 2 anni, entro la fine del mese. Si fa alla Motorizzazione. Oltre 3,5 tonnellate la revisione è ogni anno: in quel caso aggiungi una scadenza tua che si ripete ogni anno.",
   done:"Fatta"},
];

/* ---------- dove trovare le date ---------- */
const PORTALE = "https://www.ilportaledellautomobilista.it";
const IPATENTE = "https://apps.apple.com/it/app/ipatente/id417705371";
const APPIO = "https://io.italia.it";
const WHERE = {
  assicurazione: [
    {t:"Sul certificato o sul contratto della polizza, oppure nell'app o nell'area clienti della tua compagnia."},
    {t:"Gratis, con la sola targa: Portale dell'Automobilista → Servizi online → \"Verifica copertura RCA\". Ti dice la compagnia e fino a quando sei coperto.", url:PORTALE, l:"Portale dell'Automobilista"},
    {t:"Nell'app iPatente del Ministero, tra i tuoi veicoli (serve registrarsi).", url:IPATENTE, l:"iPatente su App Store"},
  ],
  bollo: [
    {t:"Sull'ultima ricevuta: c'è il mese di scadenza e quanti mesi copre."},
    {t:"Sul sito ACI → Bollo auto: con targa e regione vedi importo e scadenza. Con SPID o CIE vedi anche i pagamenti degli ultimi anni.", url:"https://aci.gov.it/servizi/bollo-auto/", l:"Bollo auto su ACI"},
    {t:"Se abiti in Friuli Venezia Giulia, Marche o Calabria usa il sito della tua regione."},
  ],
  revisione: [
    {t:"Sul certificato dell'ultima revisione (sulle auto più vecchie anche sull'etichetta del libretto)."},
    {t:"Gratis, con la sola targa: Portale dell'Automobilista → \"Verifica ultima revisione\". Mostra data, esito e prossima scadenza (revisioni dal 2018 in poi).", url:PORTALE, l:"Portale dell'Automobilista"},
    {t:"Nell'app iPatente o nell'app IO, tra i dati del tuo veicolo.", url:IPATENTE, l:"iPatente su App Store"},
  ],
  tagliando: [
    {t:"Sul libretto di manutenzione (nel cassetto dell'auto) o nell'app della casa automobilistica: ci sono ogni quanto tempo e ogni quanti km."},
    {t:"Sulla fattura dell'ultimo tagliando, oppure chiedi in officina: hanno lo storico della tua auto."},
    {t:"Alcune auto lo mostrano anche sul cruscotto (\"service\" o la chiave inglese)."},
  ],
  invernali: [
    {t:"Le date sono fisse per legge: obbligo dal 15 novembre al 15 aprile."},
    {t:"Alcune strade (soprattutto in montagna) hanno date diverse: lo dicono i cartelli all'inizio della strada e il sito del Comune, della Provincia o di ANAS."},
  ],
  estive: [
    {t:"Data fissa: entro il 15 maggio togli le invernali, se hanno un codice di velocità più basso di quello scritto sul libretto."},
    {t:"Il codice di velocità è l'ultima lettera della sigla sulla gomma (es. 205/55 R16 91 H → H)."},
  ],
  metano: [
    {t:"Sul collo di ogni bombola è stampata la data (o la scadenza) del collaudo: guardala nel bagagliaio o sotto l'auto."},
    {t:"Sul cartellino GFBM, di solito nel vano motore, e sul libretto: chiedi all'officina del metano se non lo trovi."},
  ],
  gpl: [
    {t:"Sull'etichetta del serbatoio c'è la data di collaudo: la scadenza è 10 anni dopo."},
    {t:"Sul libretto (carta di circolazione) è annotato l'impianto GPL con la sua data di collaudo."},
  ],
  rimorchio: [
    {t:"Sul libretto del rimorchio, o sul certificato dell'ultima revisione."},
    {t:"Gratis, con la targa del rimorchio: Portale dell'Automobilista → \"Verifica ultima revisione\".", url:PORTALE, l:"Portale dell'Automobilista"},
  ],
  patente: [
    {t:"Sul fronte della patente, al punto 4b."},
    {t:"Nell'app IO (patente digitale) o nell'app iPatente: vedi scadenza e punti, e puoi attivare un avviso.", url:APPIO, l:"App IO"},
    {t:"Sul Portale dell'Automobilista, entrando con SPID o CIE.", url:PORTALE, l:"Portale dell'Automobilista"},
  ],
};

/* ---------- date ---------- */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = n => String(n).padStart(2,"0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parse = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };
const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
const daysTo = s => Math.round((parse(s) - today()) / 864e5);
const itDate = s => parse(s).toLocaleDateString("it-IT", {day:"numeric", month:"long", year:"numeric"});
// "il 5 marzo", ma "l'8 marzo" e "l'11 marzo"
const ilData = s => { const t = itDate(s); return /^(8|11) /.test(t) ? "l'" + t : "il " + t; };
const endOfMonth = d => new Date(d.getFullYear(), d.getMonth()+1, 0);
function addYears(s, n, eom){
  const d = parse(s), y = d.getFullYear()+n, m = d.getMonth();
  let r = new Date(y, m, Math.min(d.getDate(), new Date(y, m+1, 0).getDate()));
  if(eom) r = endOfMonth(r);
  return iso(r);
}
function nextSeason(md, after){ // prossima data fissa (MM-GG) dopo "after"
  const a = after ? parse(after) : today();
  let d = new Date(a.getFullYear(), Number(md.slice(0,2))-1, Number(md.slice(3)));
  if(after ? d <= a : d < a) d.setFullYear(d.getFullYear()+1);
  return iso(d);
}

/* ---------- dati ---------- */
// Più veicoli: S.cars = [{id,name,plate,type,items}], S.cur = veicolo aperto.
// S.car e S.items indicano sempre il veicolo aperto. La patente è della persona: sta solo nel primo veicolo.
const cleanId = s => String(s ?? "").replace(/[^a-z0-9_-]/gi, "").slice(0, 40);
const VTYPES = {auto:{icon:"🚗", name:"Auto"}, moto:{icon:"🏍️", name:"Moto"}, furgone:{icon:"🚐", name:"Furgone / camper"}};
const MAX_CARS = 10;
const newVid = () => "v" + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 4);
const freshItem = (p, type) => ({id:p.id, on: !(type === "moto" && p.repeat === "season"), due: p.repeat === "season" ? nextSeason(p.md) : "", note:"", last:"", cal:""});
class State{
  constructor(o){ Object.assign(this, o); }
  get V(){ return this.cars.find(c => c.id === this.cur) || this.cars[0]; }
  get car(){ return this.V; }
  get items(){ return this.V.items; }
  set items(v){ this.V.items = v; }
}
// rende sicure le voci di un veicolo (anche da versioni vecchie o da una copia): una voce rovinata non deve cancellare le altre
function fixItems(list, main, type){
  const seen = new Set(), items = [];
  for(const i of Array.isArray(list) ? list : []){
    if(!i || typeof i !== "object") continue;
    const id = cleanId(i.id);
    if(!id || seen.has(id) || (!main && id === "patente")) continue;
    seen.add(id);
    const it = {id, on: i.on !== false, due: DATE_RE.test(i.due) ? i.due : "", note: String(i.note ?? "").slice(0, 400),
      last: DATE_RE.test(i.last) ? i.last : "", cal: DATE_RE.test(i.cal) ? i.cal : ""};
    // storico per "Annulla" (fino a 10 passi); "prev" era il formato a un solo passo
    const hist = (Array.isArray(i.hist) ? i.hist : i.prev ? [i.prev] : [])
      .filter(p => p && typeof p === "object" && (DATE_RE.test(p.due) || p.due === "")).slice(-10)
      .map(p => ({due:p.due, last: DATE_RE.test(p.last) ? p.last : "", cal: DATE_RE.test(p.cal) ? p.cal : "", on: p.on !== false,
        at: DATE_RE.test(p.at) ? p.at : "", what: String(p.what ?? "").slice(0, 24),
        ...(typeof p.note === "string" ? {note: p.note.slice(0, 400)} : {})}));
    if(hist.length) it.hist = hist;
    if(!PRESETS.some(p => p.id === id)){
      it.name = String(i.name ?? "").slice(0, 40);
      it.repeat = ["1y","2y","none"].includes(i.repeat) ? i.repeat : "1y";
    }
    items.push(it);
  }
  for(const p of PRESETS) if(!seen.has(p.id) && !p.optional && (main || p.id !== "patente")) items.push(freshItem(p, type));
  return items;
}
function fix(s){
  s = s && typeof s === "object" ? s : {};
  const old = s.car && typeof s.car === "object" ? s.car : {};
  let list = Array.isArray(s.cars) && s.cars.length ? s.cars : [{id:"main", name:old.name, plate:old.plate, items:s.items}];
  list = list.filter(c => c && typeof c === "object").slice(0, MAX_CARS);
  if(!list.length) list = [{id:"main"}];
  const ids = new Set();
  const cars = list.map((c, k) => {
    let id = cleanId(c.id).slice(0, 12) || newVid();
    if(ids.has(id)) id = newVid();
    ids.add(id);
    const type = VTYPES[c.type] ? c.type : "auto";
    return {id, name: String(c.name ?? "").slice(0, 30), plate: String(c.plate ?? "").slice(0, 10), type, items: fixItems(c.items, k === 0, type)};
  });
  return new State({cars, cur: cars.some(c => c.id === s.cur) ? s.cur : cars[0].id, calHelp: !!s.calHelp, hint: !!s.hint});
}
const blank = () => fix({});
const isBackup = s => s && typeof s === "object" && (Array.isArray(s.items) || Array.isArray(s.cars));
function load(){
  const raw = localStorage.getItem(KEY);
  if(!raw) return blank();
  try{
    const s = JSON.parse(raw);
    if(isBackup(s)) return fix(s);
  }catch(e){}
  // dati illeggibili: si tiene una copia invece di cancellarli
  try{ localStorage.setItem(KEY + ".corrupt", raw); }catch(e){}
  return blank();
}
let S = load();
function save(){
  try{ localStorage.setItem(KEY, JSON.stringify(S)); }
  catch(e){ toast("Non riesco a salvare: la memoria del telefono è piena."); }
}
// veicolo a cui appartiene una voce; la patente si cerca sempre nel primo
const vOf = i => S.cars.find(c => c.items.includes(i)) || S.V;
const itemFor = id => id === "patente" ? S.cars[0].items.find(i => i.id === id) : S.items.find(i => i.id === id);
const vIcon = v => (VTYPES[v.type] || VTYPES.auto).icon;
const vName = v => v.name || (v.type === "moto" ? "La mia moto" : v.type === "furgone" ? "Il mio furgone" : "La mia auto");
const preset = id => PRESETS.find(p => p.id === id);
const meta = i => preset(i.id) || {name:i.name || "Nuova scadenza", icon:"📌", color:"#EEF0F4", repeat:i.repeat || "none", alarms:[14,1], done:"Fatto",
  tip:"Una scadenza tua: scegli la data e ogni quanto si ripete."};

/* ---------- vista ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;

function status(i){
  if(!i.on) return {cls:"p-none", txt:"Spento"};
  if(!i.due) return {cls:"p-none", txt:"Metti la data"};
  const n = daysTo(i.due);
  if(n < 0) return {cls:"p-bad", txt: n === -1 ? "Scaduta ieri" : `Scaduta da ${-n} gg`};
  if(n === 0) return {cls:"p-bad", txt:"Oggi!"};
  if(n <= 7) return {cls:"p-bad", txt: n === 1 ? "Domani" : `Tra ${n} gg`};
  if(n <= 30) return {cls:"p-warn", txt:`Tra ${n} gg`};
  if(n <= 60) return {cls:"p-ok", txt:`Tra ${n} gg`};
  const mesi = Math.round(n/30.4);
  if(mesi < 12) return {cls:"p-ok", txt:`Tra ${mesi} mesi`};
  const anni = Math.round(n/365*10)/10;
  return {cls:"p-ok", txt: anni < 1.05 ? "Tra 1 anno" : `Tra ${String(Math.round(anni*2)/2).replace(".",",")} anni`};
}
// dopo il primo uso del Calendario, segnala le voci la cui data non è ancora lì
const calState = i => !S.calHelp || !i.on || !i.due || daysTo(i.due) < -15 ? "" : i.cal === i.due ? "ok" : "todo";
function sorted(){
  return [...S.items].sort((a,b) => {
    if(a.on !== b.on) return a.on ? -1 : 1;
    if(!a.due !== !b.due) return a.due ? -1 : 1;
    return (a.due || "").localeCompare(b.due || "");
  });
}
function vDot(v){
  const ds = v.items.filter(i => i.on && i.due).map(i => daysTo(i.due));
  return ds.some(d => d <= 7) ? "bad" : ds.some(d => d <= 30) ? "warn" : "";
}
function render(){
  const c = S.car, multi = S.cars.length > 1;
  $("carBtn").innerHTML = c.name || c.plate || multi ? `${multi ? `<span aria-hidden="true">${esc(vIcon(c))}</span> ` : ""}<b>${esc(vName(c))}</b>${c.plate ? " · " + esc(c.plate.toUpperCase()) : ""} <span aria-hidden="true">✎</span>` : `Tocca per dare un nome ${c.type === "auto" ? "alla tua auto" : "al tuo veicolo"} <span aria-hidden="true">✎</span>`;
  $("vrow").hidden = !multi;
  $("vrow").innerHTML = multi ? S.cars.map(v => { const dot = vDot(v); return `<button class="vchip${v === c ? " on" : ""}" data-v="${esc(v.id)}" aria-pressed="${v === c}"><span aria-hidden="true">${esc(vIcon(v))}</span>${esc(vName(v))}${dot ? `<i class="vdot ${dot}" aria-label="${dot === "bad" ? "scadenza molto vicina" : "scadenza vicina"}"></i>` : ""}</button>`; }).join("")
    + (S.cars.length < MAX_CARS ? `<button class="vchip add" data-add="1" aria-label="Aggiungi un veicolo">＋</button>` : "") : "";
  $("vAddBtn").hidden = multi || S.cars.length >= MAX_CARS;

  const on = S.items.filter(i => i.on);
  const real = on.filter(i => meta(i).repeat !== "season"); // le gomme hanno già la data: non contano per capire se è il primo avvio
  const missing = real.filter(i => !i.due);
  const dated = on.filter(i => i.due).sort((a,b) => a.due.localeCompare(b.due));
  const late = dated.filter(i => daysTo(i.due) < 0);
  const hero = $("hero");
  const manca = missing.length === 1 ? "manca 1 data da inserire" : `mancano ${missing.length} date da inserire`;
  if(late.length){
    hero.className = "hero bad";
    hero.innerHTML = `<small>Attenzione</small><div class="big">${late.length === 1 ? "Scadenza passata: " + esc(meta(late[0]).name) : late.length + " scadenze passate"}</div><small>Sistemala, poi apri la voce e tocca "${esc(meta(late[0]).done)}".</small>`;
  }else if(real.length && missing.length === real.length){
    hero.className = "hero start";
    hero.innerHTML = `<small>Benvenuto 👋</small><div class="big">Iniziamo dalle date</div><small>Carica la polizza o fai una foto al libretto: le date le trovo io. Oppure tocca una voce qui sotto e scrivila.</small>`;
  }else if(dated.length){
    const n = dated[0], d = daysTo(n.due);
    hero.className = "hero " + (d <= 7 ? "bad" : d <= 30 ? "warn" : "ok");
    hero.innerHTML = `<small>Prossima scadenza</small><div class="big">${esc(meta(n).name)} · ${d === 0 ? "oggi" : d === 1 ? "domani" : "tra " + d + " giorni"}</div><small>${esc(itDate(n.due))}${missing.length ? " · " + manca : ""}</small>`;
  }else{
    hero.className = "hero start";
    hero.innerHTML = `<small>Vehicle</small><div class="big">Nessuna scadenza attiva</div><small>Accendi le voci che ti servono qui sotto.</small>`;
  }
  $("list").innerHTML = sorted().map(i => {
    const m = meta(i), st = status(i), cs = calState(i);
    return `<button class="item${i.on ? "" : " off"}" data-id="${esc(i.id)}">
      <span class="ic" style="background:${esc(m.color)}" aria-hidden="true">${esc(m.icon)}</span>
      <span class="txt"><span class="t">${esc(m.name)}</span><br><span class="d">${i.due && i.on ? esc(itDate(i.due)) : i.on ? "Data non inserita" : "Promemoria spento"}</span>${i.last && i.on ? `<br><span class="d paid">✓ ${esc(m.done.toLowerCase())} ${esc(ilData(i.last))}</span>` : ""}${cs === "todo" ? `<br><span class="d caltodo">📅 manca nel Calendario</span>` : ""}</span>
      <span class="pill ${st.cls}">${esc(st.txt)}</span></button>`;
  }).join("");
  const todo = S.items.filter(i => calState(i) === "todo").length;
  $("calAll").disabled = !dated.length;
  $("calAll").textContent = todo ? `📅 Metti nel Calendario (${todo} da aggiornare)` : "📅 Rimetti tutte le scadenze nel Calendario";
  $("calAll").className = todo ? "btn" : "btn sec";
  $("hint").hidden = !(isIOS && !standalone && !S.hint);
}

/* ---------- schede (finestre dal basso) ---------- */
let sheetSeq = 0, lastFocus = null, draftId = null;
function dropDraft(){
  if(!draftId) return;
  const d = S.items.find(x => x.id === draftId);
  if(d && !d.name && !d.due){ S.items = S.items.filter(x => x !== d); save(); render(); }
  draftId = null;
}
function openSheet(html, keepDraft){
  sheetSeq++;
  if(!keepDraft) dropDraft();
  if(!$("back").classList.contains("open")) lastFocus = document.activeElement;
  const sh = $("sheet");
  sh.innerHTML = `<div class="grab" aria-hidden="true"></div><button class="x" id="sheetX" aria-label="Chiudi">✕</button>` + html;
  const h = sh.querySelector("h2"); if(h) h.id = "sheetT";
  $("back").classList.add("open");
  document.body.classList.add("lock");
  sh.scrollTop = 0;
  $("sheetX").onclick = closeSheet;
  sh.focus({preventScroll:true});
}
function closeSheet(){
  sheetSeq++;
  dropDraft();
  $("back").classList.remove("open");
  $("back").style.zIndex = "";
  if(!$("viewer").classList.contains("open")) document.body.classList.remove("lock");
  if(lastFocus && lastFocus.focus) lastFocus.focus({preventScroll:true});
}
$("back").addEventListener("click", e => { if(e.target.id === "back") closeSheet(); });
document.addEventListener("keydown", e => {
  if(e.key === "Escape"){
    if($("back").classList.contains("open")) closeSheet();
    else if($("viewer").classList.contains("open") && typeof docClose === "function") docClose();
  }
  // tiene il focus dentro la scheda aperta
  if(e.key === "Tab" && $("back").classList.contains("open")){
    const f = [...$("sheet").querySelectorAll("button,input,select,textarea,a[href],summary")].filter(x => !x.disabled && x.offsetParent);
    if(!f.length) return;
    if(e.shiftKey && document.activeElement === f[0]){ e.preventDefault(); f[f.length-1].focus(); }
    else if(!e.shiftKey && document.activeElement === f[f.length-1]){ e.preventDefault(); f[0].focus(); }
  }
});
// evita doppi tocchi su pulsanti che salvano
function once(btn, fn){
  btn.onclick = async e => {
    if(btn.disabled) return;
    btn.disabled = true;
    try{ await fn(e); } finally{ if(btn.isConnected) btn.disabled = false; }
  };
}

/* ---------- annulla ---------- */
// prima di segnare "fatto/pagato/rinnovato" si tiene com'era, così si può tornare indietro anche giorni dopo
const snapshot = (i, what, withNote) => ({due:i.due, last:i.last, cal:i.cal, on:i.on, at:iso(today()), what: what || meta(i).done, ...(withNote ? {note:i.note} : {})});
function remember(i, snap){ i.hist = [...(i.hist || []), snap].slice(-10); }
const lastStep = i => i.hist && i.hist.length ? i.hist[i.hist.length - 1] : null;
function undo(i, quiet){
  const p = lastStep(i);
  if(!p) return;
  i.due = p.due; i.last = p.last; i.cal = p.cal; i.on = p.on;
  if(typeof p.note === "string") i.note = p.note;
  i.hist.pop();
  if(!i.hist.length) delete i.hist;
  save(); render();
  if(quiet) return;
  const more = i.hist ? i.hist.length : 0;
  toast(`Annullato ↩︎ ${meta(i).name}: ${i.due ? "scadenza " + ilData(i.due) : "com'era prima"}.${more ? " Puoi annullare ancora." : ""}`);
}

// "Non l'ho fatto": toglie la data segnata e, se serve, riporta indietro anche la scadenza
function prevDue(i){
  const m = meta(i);
  if(!i.due) return "";
  if(m.repeat === "1y") return addYears(i.due, -1, m.eom);
  if(m.repeat === "2y") return addYears(i.due, -2, m.eom);
  if(m.repeat === "10y") return addYears(i.due, -10, m.eom);
  if(m.repeat === "season") return addYears(i.due, -1);
  return "";
}
function notDone(i){
  const m = meta(i), back = m.fromDone ? "" : prevDue(i);
  const apply = moveBack => {
    remember(i, snapshot(i, "Non l'ho fatto"));
    i.last = "";
    if(moveBack && back) i.due = back;
    save(); render(); edit(i.id);
    toast(moveBack && back ? `Fatto: scadenza riportata ${ilData(back)}.` : "Tolto ✓", "Annulla", () => { undo(i, true); edit(i.id); });
  };
  openSheet(`<h2>Non l'hai fatto?</h2>
    <div class="tip">Tolgo la scritta "${esc(m.done.toLowerCase())} ${esc(ilData(i.last))}".${back ? `<br><br>Quando l'hai segnata, la scadenza è andata avanti ed è diventata <b>${esc(ilData(i.due))}</b>. Prima era probabilmente <b>${esc(ilData(back))}</b>.` : `<br><br>Poi controlla che la data di scadenza sia giusta: se serve, correggila a mano.`}</div>
    <div class="actions">
      ${back ? `<button class="btn" id="nd1">Riporta la scadenza ${esc(ilData(back))}</button>
      <button class="btn sec" id="nd2">Togli solo la scritta, la data è giusta</button>` : `<button class="btn" id="nd2">Togli la scritta</button>`}
      <button class="btn ghost" id="nd0">Lascia com'è</button>
    </div>`);
  if($("nd1")) $("nd1").onclick = () => apply(true);
  $("nd2").onclick = () => apply(false);
  $("nd0").onclick = () => edit(i.id);
}

// "Azzera questa voce": torna come nuova (si può annullare; i documenti eliminati no)
function resetSheet(i){
  const m = meta(i);
  const docs = typeof DOCS !== "undefined" ? DOCS.filter(d => d.kind === i.id) : [];
  const fresh = m.repeat === "season" ? nextSeason(m.md) : "";
  openSheet(`<h2>Azzerare ${esc(m.name)}?</h2>
    <div class="tip">La voce torna come nuova: ${fresh ? `data ${esc(ilData(fresh))} (quella fissa per legge)` : "senza data"}, senza "${esc(m.done.toLowerCase())} il…" e da rimettere nel Calendario. Si può annullare.</div>
    ${i.note ? `<label class="toggle">Cancella anche le note<input type="checkbox" id="rsNote"></label>` : ""}
    ${docs.length ? `<label class="toggle">Elimina anche ${docs.length === 1 ? "il documento" : `i ${docs.length} documenti`} di questa voce<input type="checkbox" id="rsDocs"></label>
      <p class="foot" style="text-align:left">${docs.map(d => esc(d.name)).join(", ")}. I documenti eliminati non si possono recuperare.</p>` : ""}
    <div class="actions"><button class="btn danger strong" id="rsYes">Azzera</button><button class="btn ghost" id="rsNo">No, lascia com'è</button></div>`);
  $("rsNo").onclick = () => edit(i.id);
  once($("rsYes"), async () => {
    const delNote = $("rsNote") && $("rsNote").checked, delDocs = $("rsDocs") && $("rsDocs").checked;
    remember(i, snapshot(i, "Azzerata", true));
    i.due = fresh; i.last = ""; i.cal = ""; i.on = true;
    if(delNote) i.note = "";
    save(); render();
    let n = 0;
    if(delDocs) for(const d of docs) if(await docRemove(d)) n++;
    edit(i.id);
    toast(`Voce azzerata: ${m.name}${n ? ` e ${n} ${n === 1 ? "documento eliminato" : "documenti eliminati"}` : ""}.`, "Annulla", () => { undo(i, true); edit(i.id); });
  });
}

/* ---------- scheda di una scadenza ---------- */
function nextDue(i, doneOn){
  const m = meta(i);
  if(!i.due) return "";
  const base = m.fromDone ? (doneOn || iso(today())) : i.due;
  if(m.repeat === "1y") return addYears(base, 1, m.eom);
  if(m.repeat === "2y") return addYears(base, 2, m.eom);
  if(m.repeat === "10y") return addYears(base, 10, m.eom);
  if(m.repeat === "season") return nextSeason(m.md, i.due < iso(today()) ? iso(today()) : i.due);
  return "";
}
const repeatLabel = r => ({"1y":"ogni anno","2y":"ogni 2 anni","none":"una volta sola"}[r]);

function edit(id){
  const i = S.items.find(x => x.id === id);
  if(!i) return;
  const m = meta(i), custom = !preset(id), removable = custom || m.optional;
  const nd = nextDue(i);
  openSheet(`
    <h2><span class="ic" style="background:${esc(m.color)};width:40px;height:40px;font-size:21px" aria-hidden="true">${esc(m.icon)}</span>${esc(m.name)}</h2>
    <div class="tip">${esc(m.tip)}</div>
    ${WHERE[id] ? `<details class="where"${i.due ? "" : " open"}><summary>🔎 Dove la trovo</summary><ul>${WHERE[id].map(w => `<li>${esc(w.t)}${w.url ? `<br><a href="${esc(w.url)}" target="_blank" rel="noopener noreferrer">${esc(w.l)} ↗</a>` : ""}</li>`).join("")}</ul></details>` : ""}
    ${custom ? `<label for="fName">Nome</label><input id="fName" value="${esc(i.name)}" maxlength="40" placeholder="es. Telepass, permesso ZTL…">
      <label for="fRep">Si ripete</label><select id="fRep">
        ${["1y","2y","none"].map(r => `<option value="${r}"${i.repeat === r ? " selected" : ""}>${repeatLabel(r)}</option>`).join("")}</select>` : ""}
    ${id === "patente" && typeof docAddSheet === "function" ? (d => d
      ? `<div class="actions" style="margin-top:12px"><button class="btn sec" id="bDoc" data-doc="${esc(d.id)}">🪪 Apri la patente salvata</button></div>`
      : `<div class="actions" style="margin-top:12px"><button class="btn sec" id="bDoc">📷 Salva le foto della patente (fronte e retro)</button></div>`)((typeof DOCS !== "undefined" ? DOCS : []).find(x => x.kind === "patente")) : ""}
    <label for="fDue">${id === "bollo" ? "Da pagare entro il" : "Scade il"}</label>
    <input type="date" id="fDue" value="${esc(i.due)}">
    ${i.due && i.on ? `<button class="btn done" id="bDone">Segna come ${esc(m.done.toLowerCase())}${m.repeat !== "ask" && nd ? `<small>tocca quando l'hai fatto: la scadenza diventa ${esc(ilData(nd))}</small>` : `<small>tocca quando l'hai fatto</small>`}</button>` : ""}
    <label for="fNote">Note (compagnia, importo, km, officina…)</label>
    <textarea id="fNote" maxlength="400">${esc(i.note)}</textarea>
    ${i.last ? `<div class="lastrow"><span>${esc(m.done)} ${esc(ilData(i.last))}</span><button id="bNotDone">Non l'ho fatto</button></div>` : ""}
    ${lastStep(i) ? (p => `<button class="btn sec undo" id="bUndo">↩︎ Annulla "${esc(p.what)}"<small>segnato ${esc(ilData(p.at || iso(today())))} · torna ${p.due ? "la scadenza " + esc(ilData(p.due)) : "com'era prima"}${i.hist.length > 1 ? ` · altri ${i.hist.length - 1} passi indietro possibili` : ""}</small></button>`)(lastStep(i)) : ""}
    <label class="toggle">Avvisami per questa scadenza<input type="checkbox" id="fOn"${i.on ? " checked" : ""}></label>
    <div class="actions">
      <button class="btn" id="bSave">Salva</button>
      ${i.due && i.on ? `<button class="btn sec" id="bCal">📅 Metti nel Calendario</button>` : ""}
      ${removable ? `<button class="btn danger" id="bDel">Elimina questa scadenza</button>` : `<button class="btn danger" id="bReset">Azzera questa voce</button>`}
    </div>`, true);

  const read = () => {
    i.due = $("fDue").value; i.note = $("fNote").value.trim(); i.on = $("fOn").checked;
    if(custom){ i.name = $("fName").value.trim() || (i.due ? "Scadenza" : ""); i.repeat = $("fRep").value; }
  };
  const before = i.due;
  $("bSave").onclick = () => {
    read(); draftId = null; save(); render(); closeSheet();
    if(i.due && i.on && i.due !== before) toastCal("Salvato. La data è cambiata:", [i]); else toast("Salvato ✓");
  };
  if($("bDel")) $("bDel").onclick = () => {
    $("bDel").outerHTML = `<button class="btn danger strong" id="bDel2">Tocca di nuovo per eliminare</button>`;
    $("bDel2").onclick = () => { S.items = S.items.filter(x => x.id !== id); draftId = null; save(); render(); closeSheet(); toast("Scadenza eliminata"); };
  };
  if($("bCal")) $("bCal").onclick = () => { read(); draftId = null; save(); render(); addToCalendar([i]); };
  if($("bReset")) $("bReset").onclick = () => resetSheet(i);
  if($("bDoc")) $("bDoc").onclick = () => { const dd = $("bDoc").dataset.doc; read(); draftId = null; save(); render(); if(dd){ closeSheet(); docOpen(dd); } else docAddSheet(null, "patente"); };
  if($("bNotDone")) $("bNotDone").onclick = () => notDone(i);
  if($("bUndo")) $("bUndo").onclick = () => { undo(i, true); edit(id); toast("Annullato ↩︎"); };
  if($("bDone")) once($("bDone"), () => {
    const snap = snapshot(i); // com'era prima del tocco
    read(); draftId = null;
    if(m.repeat === "ask"){ askNewDate(i, snap); return; }
    remember(i, snap);
    i.last = iso(today());
    const n = nextDue(i, i.last);
    if(n){ i.due = n; save(); render(); doneSheet(i); }
    else { i.due = ""; if(custom) i.on = false; save(); render(); closeSheet(); toast("Segnato come fatto 👍", "Annulla", () => undo(i)); }
  });
}
function askNewDate(i, snap){
  const m = meta(i);
  openSheet(`<h2><span aria-hidden="true">${esc(m.icon)}</span> ${esc(m.name)}: ${esc(m.done.toLowerCase())} 🎉</h2>
    <div class="tip">Scrivi la nuova data di scadenza che trovi ${i.id === "metano" ? "stampata sulle bombole o sul cartellino GFBM" : "sul documento nuovo"}.</div>
    <label for="nDue">Nuova scadenza</label><input type="date" id="nDue">
    <div class="actions"><button class="btn" id="nOk">Salva</button></div>`);
  once($("nOk"), () => {
    const v = $("nDue").value; if(!v){ $("nDue").focus(); return; }
    remember(i, snap || snapshot(i)); i.last = iso(today()); i.due = v; save(); render(); doneSheet(i);
  });
}
function doneSheet(i){
  const m = meta(i);
  openSheet(`<h2>Fatto 👍</h2>
    <div class="tip">${esc(m.name)}: la prossima scadenza è ${esc(ilData(i.due))}.<br><br>Mettila subito nel Calendario, così ti arriva l'avviso. Se avevi già l'evento vecchio, viene aggiornato.</div>
    <div class="actions"><button class="btn" id="dCal">📅 Metti nel Calendario</button><button class="btn ghost" id="dNo">Dopo</button>
      <button class="btn sec" id="dUndo">↩︎ Annulla, l'ho toccato per sbaglio</button></div>`);
  $("dCal").onclick = () => addToCalendar([i]);
  $("dNo").onclick = closeSheet;
  $("dUndo").onclick = () => { closeSheet(); undo(i); };
}

const typeSelect = t => `<label for="cType">Tipo</label><select id="cType">${Object.entries(VTYPES).map(([k, v]) => `<option value="${k}"${k === t ? " selected" : ""}>${esc(v.icon + " " + v.name)}</option>`).join("")}</select>`;
function editCar(){
  const v = S.V, multi = S.cars.length > 1;
  openSheet(`<h2><span aria-hidden="true">${esc(vIcon(v))}</span> ${esc(multi ? vName(v) : v.type === "auto" ? "La tua auto" : "Il tuo veicolo")}</h2>
    <label for="cName">Nome (es. Panda, Golf, Vespa…)</label><input id="cName" value="${esc(v.name)}" maxlength="30">
    <label for="cPlate">Targa</label><input id="cPlate" value="${esc(v.plate)}" maxlength="10" autocapitalize="characters" autocomplete="off">
    ${typeSelect(v.type)}
    <div class="actions"><button class="btn" id="cOk">Salva</button>
      ${S.cars.length < MAX_CARS ? `<button class="btn sec" id="cAdd">＋ Aggiungi un altro veicolo</button>` : ""}
      ${multi ? `<button class="btn danger" id="cDel">Elimina questo veicolo</button>` : ""}</div>`);
  $("cOk").onclick = () => { v.name = $("cName").value.trim(); v.plate = $("cPlate").value.trim().toUpperCase(); v.type = VTYPES[$("cType").value] ? $("cType").value : "auto"; save(); render(); closeSheet(); };
  if($("cAdd")) $("cAdd").onclick = addVehicle;
  if($("cDel")) $("cDel").onclick = () => deleteVehicle(v);
}
function switchVehicle(id){
  if(!S.cars.some(c => c.id === id) || S.cur === id) return;
  S.cur = id; save(); render();
  if(typeof docsRender === "function") docsRender();
  window.scrollTo({top:0});
}
function addVehicle(){
  if(S.cars.length >= MAX_CARS){ toast(`Al massimo ${MAX_CARS} veicoli.`); return; }
  openSheet(`<h2>＋ Aggiungi un veicolo</h2>
    <div class="tip">Avrà le sue scadenze e i suoi documenti. La patente resta una sola${S.cars[0].name ? `, insieme a ${esc(S.cars[0].name)}` : ""}.</div>
    ${typeSelect("auto")}
    <label for="cName">Nome (es. Panda, Golf, Vespa…)</label><input id="cName" maxlength="30">
    <label for="cPlate">Targa (facoltativa)</label><input id="cPlate" maxlength="10" autocapitalize="characters" autocomplete="off">
    <div class="actions"><button class="btn" id="cOk">Aggiungi</button></div>`);
  once($("cOk"), () => {
    const type = VTYPES[$("cType").value] ? $("cType").value : "auto";
    const v = {id:newVid(), name:$("cName").value.trim(), plate:$("cPlate").value.trim().toUpperCase(), type,
      items: PRESETS.filter(p => p.id !== "patente" && !p.optional).map(p => freshItem(p, type))};
    S.cars.push(v); S.cur = v.id; save(); render();
    if(typeof docsRender === "function") docsRender();
    closeSheet(); window.scrollTo({top:0});
    toast(`${vName(v)} aggiunta. Cambi veicolo con i tasti in alto.`.replace(/aggiunta/, v.type === "auto" || v.type === "moto" ? "aggiunta" : "aggiunto"));
  });
}
function deleteVehicle(v){
  if(S.cars.length < 2) return;
  const docs = (typeof DOCS !== "undefined" ? DOCS : []).filter(d => d.kind !== "patente");
  const first = S.cars[0] === v;
  openSheet(`<h2>Eliminare ${esc(vName(v))}?</h2>
    <div class="tip">Spariscono le sue scadenze. Non si può annullare.${first ? `<br><br>La patente passa a ${esc(vName(S.cars[1]))}.` : ""}<br><br>Gli eventi già messi nel Calendario restano: se vuoi, cancellali dal Calendario.</div>
    ${docs.length ? `<label class="toggle">Elimina anche ${docs.length === 1 ? "il suo documento" : `i suoi ${docs.length} documenti`}<input type="checkbox" id="vdDocs" checked></label>` : ""}
    <div class="actions"><button class="btn danger strong" id="vdYes">Elimina il veicolo</button><button class="btn ghost" id="vdNo">No, tienilo</button></div>`);
  $("vdNo").onclick = editCar;
  once($("vdYes"), async () => {
    const delDocs = $("vdDocs") && $("vdDocs").checked;
    if(delDocs) for(const d of docs) await docRemove(d);
    const pat = v.items.find(i => i.id === "patente");
    S.cars = S.cars.filter(c => c !== v);
    if(first && pat){ S.cars[0].items = S.cars[0].items.filter(i => i.id !== "patente"); S.cars[0].items.push(pat); }
    S.cur = S.cars[0].id;
    save(); render();
    if(typeof docsRender === "function") await docsRender();
    closeSheet(); toast("Veicolo eliminato");
  });
}
// "＋ Aggiungi un'altra scadenza": prima le voci pronte che non hai ancora, poi quella scritta da te
function addCustom(){
  const extra = PRESETS.filter(p => p.optional && !S.items.some(i => i.id === p.id));
  if(!extra.length){ addOwn(); return; }
  openSheet(`<h2>＋ Aggiungi una scadenza</h2>
    <div class="mlist">${extra.map(p => `<button class="mopen pick" data-p="${esc(p.id)}"><span class="ic" style="background:${esc(p.color)}" aria-hidden="true">${esc(p.icon)}</span> <span>${esc(p.name)}<small>${esc(PICK_HINT[p.id] || "")}</small></span></button>`).join("")}
      <button class="mopen pick" data-p=""><span class="ic" style="background:#EEF0F4" aria-hidden="true">✏️</span> <span>Un'altra scadenza<small>la scrivi tu: Telepass, ZTL, abbonamento parcheggio…</small></span></button></div>`);
  $("sheet").querySelectorAll(".pick").forEach(b => b.onclick = () => {
    const p = preset(b.dataset.p);
    if(!p){ addOwn(); return; }
    S.items.push(freshItem(p, S.V.type));
    draftId = p.id; // se chiudi senza mettere la data, non resta nella lista
    edit(p.id);
  });
}
const PICK_HINT = {metano:"revisione ogni 4 o 5 anni", gpl:"da sostituire ogni 10 anni", rimorchio:"o carrello: ogni 2 anni"};
function addOwn(){
  const id = "x" + Date.now().toString(36);
  S.items.push({id, name:"", repeat:"1y", on:true, due:"", note:"", last:"", cal:""});
  draftId = id;
  edit(id);
  $("fName").focus();
}

/* ---------- calendario (.ics) ---------- */
const icsEsc = s => String(s).replace(/[\x00-\x08\x0B-\x1F\x7F]/g, m => m === "\r" ? "\r" : "").replace(/\\/g,"\\\\").replace(/;/g,"\\;").replace(/,/g,"\\,").replace(/\r\n|\r|\n/g,"\\n");
function fold(line){
  const enc = new TextEncoder(), out = []; let cur = "", n = 0;
  for(const ch of line){
    const b = enc.encode(ch).length;
    if(n + b > (out.length ? 74 : 75)){ out.push(cur); cur = ""; n = 0; }
    cur += ch; n += b;
  }
  out.push(cur); return out.join("\r\n ");
}
// avviso alle 9 di mattina, "d" giorni prima
const trigger = d => d === 0 ? "PT9H" : d === 1 ? "-PT15H" : `-P${d-1}DT15H`;
function buildIcs(items){
  const now = new Date(), stamp = now.toISOString().replace(/[-:]/g,"").replace(/\.\d+Z$/,"Z");
  const seq = Math.floor(now / 1000) - 1.7e9 | 0; // cresce nel tempo: il Calendario aggiorna l'evento invece di duplicarlo
  const L = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Vehicle//IT","CALSCALE:GREGORIAN","METHOD:PUBLISH"];
  for(const i of items){
    const m = meta(i), day = i.due.replace(/-/g,""), d = parse(i.due), v = vOf(i);
    const carTxt = i.id === "patente" ? "" : [v.name, String(v.plate || "").toUpperCase()].filter(Boolean).join(" ") || (S.cars.length > 1 ? vName(v) : "");
    const car = carTxt ? ` (${carTxt})` : "";
    const end = iso(new Date(d.getFullYear(), d.getMonth(), d.getDate()+1)).replace(/-/g,"");
    const title = `${m.icon} Scadenza ${m.name}${car}`;
    const desc = [i.note, m.tip, "Quando hai fatto, segnalo nell'app Vehicle: " + APP_URL].filter(Boolean).join("\n\n");
    L.push("BEGIN:VEVENT", `UID:${calKind(i)}@vehicle-scadenze`, `SEQUENCE:${Math.max(0, seq)}`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day}`, `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsEsc(title)}`, `DESCRIPTION:${icsEsc(desc)}`, `URL:${APP_URL}`, "TRANSP:TRANSPARENT");
    for(const a of m.alarms){
      const what = a === 0 ? `Oggi: ${m.name}` : a === 1 ? `${m.name}: scadenza domani` : `${m.name}: scadenza tra ${a} giorni`;
      L.push("BEGIN:VALARM","ACTION:DISPLAY",`DESCRIPTION:${icsEsc(what)}`,`TRIGGER:${trigger(a)}`,"END:VALARM");
    }
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
// sull'iPhone l'app sulla Home non apre un .ics creato sul telefono: serve un link a un indirizzo vero
const ICS_API = "https://rig-book.pages.dev/api/vehicle-ics";
// nome dell'evento nel Calendario: il primo veicolo tiene i nomi di sempre (così gli eventi già messi si aggiornano),
// gli altri hanno il loro codice davanti
// le voci aggiunte (metano, GPL, rimorchio) vanno al server come voci "x…" con il loro nome
const calKind = i => {
  const v = vOf(i), plain = v === S.cars[0] || i.id === "patente", opt = (preset(i.id) || {}).optional;
  if(plain && !opt) return cleanId(i.id);
  return ("x" + ((plain ? "" : v.id) + i.id).replace(/[^a-z0-9]/gi, "")).slice(0, 31);
};
function icsLink(items){
  const q = new URLSearchParams();
  for(const i of items){
    const m = meta(i), v = vOf(i), kind = calKind(i), custom = kind[0] === "x";
    // al server va il nome del veicolo, mai la targa
    const label = S.cars.length > 1 && i.id !== "patente" ? vName(v) : "";
    const name = custom ? (label ? `${m.name} (${label})` : m.name) : label;
    q.append("e", [kind, i.due, m.alarms.join("."), String(name).replace(/~/g, "-").slice(0, 40)].join("~").replace(/~$/, ""));
  }
  return ICS_API + "?" + q;
}
function addToCalendar(items){
  items = items.filter(i => i.on && i.due && daysTo(i.due) >= -15);
  if(!items.length){ toast("Non ci sono date da mettere nel Calendario."); return; }
  const text = buildIcs(items);
  const name = items.length === 1 ? `scadenza-${calKind(items[0])}.ics` : "scadenze-vehicle.ics";
  const file = new File([text], name, {type:"text/calendar"});
  const markDone = () => { for(const i of items) i.cal = i.due; S.calHelp = true; save(); render(); };
  if(!isIOS){
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    markDone(); closeSheet();
    toast("File scaricato: aprilo per aggiungerlo al Calendario.");
    return;
  }
  // iPhone: un tocco vero sul link apre "Aggiungi al calendario". Se non si apre, si condivide il file.
  const canShare = navigator.canShare && navigator.canShare({files:[file]});
  openSheet(`<h2>📅 Avvisi nel Calendario</h2>
    <div class="tip">${items.length === 1 ? `${esc(meta(items[0]).name)}: ${esc(itDate(items[0].due))}.` : `${items.length} scadenze.`}
      Tocca il pulsante: si apre il Calendario dell'iPhone, poi tocca <b>${items.length === 1 ? "Aggiungi al calendario" : "Aggiungi tutti"}</b>.
      Gli avvisi arrivano anche se Vehicle è chiusa.</div>
    <div class="actions">
      <a class="btn" id="kOpen" href="${esc(icsLink(items))}">Apri il Calendario</a>
      ${canShare ? `<button class="btn sec" id="kShare">Non si apre? Condividi il file</button>` : ""}
    </div>
    <p class="foot">Per creare l'evento, nome e data della scadenza passano un attimo dal server di Vehicle (niente note, targa o documenti, e non viene salvato nulla).${canShare ? ` Con "Condividi": scegli "Salva in File", poi apri il file da File e tocca "Aggiungi tutti".` : ""}</p>`);
  $("kOpen").addEventListener("click", () => { markDone(); setTimeout(closeSheet, 400); });
  if($("kShare")) $("kShare").onclick = async () => {
    try{ await navigator.share({files:[file]}); markDone(); closeSheet(); }catch(e){}
  };
}
// avviso dopo un cambio di data, con il pulsante per aggiornare il Calendario
function toastCal(msg, items){
  toast(msg, "Aggiorna Calendario", () => addToCalendar(items));
}

/* ---------- copia dei dati ---------- */
once($("expBtn"), async () => {
  toast("Preparo la copia…");
  try{
    const parts = ['{"app":"vehicle","v":3,"cars":', JSON.stringify(S.cars), ',"cur":', JSON.stringify(S.cur), ',"docs":['];
    let n = 0;
    if(typeof docsBackupParts === "function") n = await docsBackupParts(parts);
    parts.push("]}");
    const file = new File(parts, `vehicle-copia-${iso(today())}.json`, {type:"application/json"});
    if(navigator.canShare && navigator.canShare({files:[file]})){
      try{ await navigator.share({files:[file], title:"Copia Vehicle"}); }catch(e){}
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    toast(`Copia salvata${n ? ` con ${n} documenti` : ""} ✓`);
  }catch(e){
    console.error(e);
    toast("Non sono riuscito a fare la copia. Riprova, o elimina qualche documento molto grande.");
  }
});
$("impBtn").onclick = () => $("impFile").click();
$("impFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if(!f) return;
  if(f.size > 400e6){ toast("Il file è troppo grande."); return; }
  let s;
  try{
    s = JSON.parse(await f.text());
    if(!isBackup(s)) throw 0;
  }catch(err){ toast("Questo file non è una copia di Vehicle."); return; }
  const nd = Array.isArray(s.docs) ? s.docs.length : 0, nc = Array.isArray(s.cars) ? s.cars.length : 1;
  openSheet(`<h2>Ripristinare la copia?</h2>
    <div class="tip">Le scadenze di adesso vengono sostituite con quelle della copia${nc > 1 ? ` (${nc} veicoli)` : ""}${nd ? `, e aggiungo ${nd} documenti (quelli uguali vengono sovrascritti)` : ""}.</div>
    <div class="actions"><button class="btn" id="iOk">Sì, ripristina</button><button class="btn ghost" id="iNo">Annulla</button></div>`);
  $("iNo").onclick = closeSheet;
  once($("iOk"), async () => {
    S = fix(s); save(); render();
    if(typeof docsRender === "function") docsRender();
    $("iOk").textContent = "Ripristino…";
    let n = 0;
    try{ n = typeof docsFromBackup === "function" ? await docsFromBackup(s.docs) : 0; }catch(err){ console.error(err); }
    closeSheet();
    toast("Dati ripristinati ✓" + (n ? ` (${n} documenti)` : ""));
  });
};

/* ---------- niente zoom nell'app ---------- */
// Safari sull'iPhone ignora user-scalable=no: si bloccano a mano il pizzico e il doppio tocco.
// Nel visore dei documenti lo zoom c'è, ma è gestito da docs.js.
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("gesturechange", e => e.preventDefault());
document.addEventListener("touchmove", e => { if(e.touches.length > 1) e.preventDefault(); }, {passive:false});

/* ---------- avvio ---------- */
let tt;
function toast(msg, action, fn){
  const t = $("toast");
  t.innerHTML = esc(msg) + (action ? ` <button id="toastBtn">${esc(action)}</button>` : "");
  if(action) $("toastBtn").onclick = () => { t.classList.remove("show"); fn(); };
  t.classList.add("show");
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove("show"), action ? 6000 : 3200);
}
$("list").addEventListener("click", e => { const b = e.target.closest(".item"); if(b) edit(b.dataset.id); });
$("carBtn").onclick = editCar;
$("vAddBtn").onclick = addVehicle;
$("vrow").addEventListener("click", e => { const b = e.target.closest(".vchip"); if(!b) return; if(b.dataset.add) addVehicle(); else switchVehicle(b.dataset.v); });
$("addBtn").onclick = addCustom;
$("calAll").onclick = () => addToCalendar(S.items);
$("hintX").onclick = () => { S.hint = true; save(); render(); };
render();
document.addEventListener("visibilitychange", () => { if(!document.hidden && !$("back").classList.contains("open")) render(); });
if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if("serviceWorker" in navigator && location.protocol === "https:"){
  navigator.serviceWorker.register("sw.js").then(reg => {
    document.addEventListener("visibilitychange", () => { if(!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  // quando arriva una versione nuova si ricarica, ma solo se non stai facendo qualcosa
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller; // al primo avvio non serve ricaricare
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if(reloading || !hadController) return;
    const busy = () => $("back").classList.contains("open") || $("viewer").classList.contains("open");
    const go = () => { if(!busy()){ reloading = true; location.reload(); } };
    if(busy()) document.addEventListener("visibilitychange", function w(){ if(document.hidden) return; document.removeEventListener("visibilitychange", w); go(); });
    else go();
  });
}
