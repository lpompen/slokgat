// Hoofdlus en koppeling: sim (puur) + weergave + geluid + opslag + schermen + samen spelen.
import { DT, nieuweStaat, stap, hervat, nieuweStaatSamen, stapSamen } from './sim.js';
import { LEVELS, levelOp } from './levels.js';
import { laadRecord, bewaarRecord, markeerGehaald, zetInstelling } from './opslag.js';
import { maakWereld } from './view3d.js';
import { ontgrendel, speel, stopAlles, zetAan } from './audio.js';
import { toonScherm, melding, zetHud, klokTik, zetGeluidTekst, zetInstellingenVelden, zetGehaald, zetMislukt, bouwLevelKaart,
  zetHudModus, zetStand, toonSamenDeel, bouwDierKnoppen, zetGekozen, zetLobby, zetUitslag } from './ui.js';
import { pak, pasToe, beeldStaat, stand } from './samen.js';
import { maakNet, laadQr, codeDieren, codeVan, isCode } from './net.js';

const MAX_STAPPEN = 4;          // accumulator: hoogstens 4 vaste stappen per beeld
const MAX_FRAME = 0.10;         // s; langere beelden worden afgekapt, het overschot vervalt
const EINDE_VERTRAGING = 600;   // ms tussen het eind-event en het eindscherm, zodat de slokanimatie te zien is
const ZEND_TICKS = 2;           // gastheer stuurt elke 2 ticks (30 per seconde) de stand naar de gasten
const VERDER_MS = 6000;         // samen spelen: na de uitslag gaat het vanzelf verder
const params = new URLSearchParams(location.search);
const dev = params.has('dev');
const lokaal = dev || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const $ = (id) => document.getElementById(id);

let rec = laadRecord();
let scherm = 'start';           // start | levels | spelen | pauze | gehaald | mislukt | instellingen | samen | uitslag
let staat = null;
let ronde = 0;                  // id van de ronde: een eindtimer van een vorige ronde doet niets
let eindGepland = false;
let stuur = null;               // {dx, dy} of null
let vinger = null;              // {id, x0, y0}: alleen een verse pointerdown op het veld neemt het stuur over
let acc = 0, laatste = 0;
let mp = null;                  // samen spelen: { modus, ik, gezien, ev, stuur[], laatsteZend, tPakket, gestuurd }
let lobbyInfo = null, dieren = [], qrVoor = '', zoekRonde = 0, verderTimer = 0, aftelTimer = 0;
const canvas = $('spel');
const wereld = maakWereld(canvas);
if (!wereld) melding('Het 3D-beeld start niet op dit apparaat.');

const rustigNu = () => rec.rustig ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
const maxLevel = () => (dev ? LEVELS.length : Math.min(rec.hoogsteLevel, LEVELS.length));

function bewaar() {
  const r = bewaarRecord(rec);
  if (!r.ok) melding('Opslaan lukt even niet. Je kunt gewoon verder spelen.');
}

function ga(naam) {
  scherm = naam;
  toonScherm(naam);
  if (naam === 'start') staat = null;
  if (naam === 'levels') bouwLevelKaart(rec, dev, startLevel);
  if (naam === 'instellingen') zetInstellingenVelden(rec, rustigNu());
}

function nieuweRonde() {
  ronde += 1; eindGepland = false;
  stuur = null; vinger = null; acc = 0; laatste = 0;
  stopAlles();
}

function startLevel(id) {
  const l = levelOp(id);
  if (!l || (!dev && id > rec.hoogsteLevel)) return;
  nieuweRonde();
  mp = null; zetHudModus(null);
  staat = nieuweStaat(l);
  ga('spelen');
  zetHud(staat);
}

function pauzeer() {
  if (mp || scherm !== 'spelen' || !staat || staat.status !== 'spelen') return; // samen: de stad loopt door
  staat = stap(staat, { stuur: null, pauze: true }).staat;
  stuur = null; vinger = null;
  stopAlles();
  ga('pauze');
}

function verder() {
  if (scherm !== 'pauze') return;
  staat = hervat(staat);
  stuur = null; vinger = null; acc = 0; laatste = 0; // wacht op een verse aanraking
  ga('spelen');
}

function eindig(r) {
  setTimeout(() => {
    if (r !== ronde || scherm !== 'spelen') return;
    if (staat.status === 'gehaald') {
      rec = markeerGehaald(rec, staat.levelId, staat.sterren);
      bewaar();
      const baas = staat.baasId !== null ? ' Je slokte de baas op!' : '';
      zetGehaald(staat.sterren, `${staat.punten} punten.${baas}`, staat.levelId >= LEVELS.length);
      ga('gehaald');
    } else {
      zetMislukt(staat.status === 'opgeslokt' ? 'Opgeslokt!' : 'Tijd om!');
      ga('mislukt');
    }
  }, EINDE_VERTRAGING);
}

const KLANK = { groei: 'groei', knal: 'knal', klok: 'tik', baas: 'baas', ster: 'ster', opgeslokt: 'opgeslokt', gehaald: 'gehaald', tijd_om: 'tijd_om', klaar: 'gehaald' };
const TERUG_TEKST = 'Opgeslokt! Over 3 tellen ben je terug.';
// Samen spelen: alleen geluid voor wat het eigen gat (`ik`) overkomt, plus wat voor iedereen geldt.
function geluid(events, ik = 0) {
  for (const e of events) {
    if (e.type === 'speler_op') {
      if (e.speler === ik) speel('krak', 1);
      else if (e.wie === ik) { speel('opgeslokt'); melding(TERUG_TEKST); }
      continue;
    }
    if (e.speler !== undefined && e.speler !== ik) continue;
    if (e.type === 'ophalen') speel('krak', Math.min(1, e.straal / 3.2));
    else if (e.type === 'rivaal_op') speel('krak', 1);
    else if (KLANK[e.type]) speel(KLANK[e.type]);
    if (e.type === 'klok') klokTik();
    if (mp && e.type === 'opgeslokt') melding(TERUG_TEKST);
  }
}

function hud() {
  if (!mp) { zetHud(staat); return; }
  zetHud(beeldStaat(staat, mp.ik));
  zetStand(staat.gaten, mp.ik);
}

function frame(nu) {
  requestAnimationFrame(frame);
  const t = nu / 1000;
  const dt = laatste ? Math.min(MAX_FRAME, t - laatste) : 0;
  laatste = t;
  const gast = mp && !net.gastheer;
  if (scherm === 'spelen' && staat && staat.status === 'spelen' && !gast) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < MAX_STAPPEN && staat.status === 'spelen') {
      let r;
      if (mp) { const st = mp.stuur.slice(); st[0] = stuur; r = stapSamen(staat, st); mp.ev.push(...r.events); }
      else r = stap(staat, { stuur, pauze: false });
      staat = r.staat; acc -= DT; n += 1;
      geluid(r.events, mp ? mp.ik : 0);
      if (staat.status !== 'spelen' && !eindGepland) { eindGepland = true; stuur = null; vinger = null; (mp ? eindigSamen : eindig)(ronde); }
    }
    if (acc >= DT) acc = 0; // overschot vervalt
    if (mp && (staat.tick - mp.laatsteZend >= ZEND_TICKS || staat.status !== 'spelen')) {
      net.zend(pak(staat, mp.gezien, mp.ev)); mp.ev = []; mp.laatsteZend = staat.tick;
    }
    hud();
  }
  const beeld = staat && mp ? beeldStaat(staat, mp.ik) : staat;
  const alpha = gast ? Math.min(1, (performance.now() - mp.tPakket) / (ZEND_TICKS * DT * 1000)) : acc / DT;
  if (wereld) wereld.toon(['start', 'levels', 'instellingen', 'samen'].includes(scherm) ? null : beeld,
    { rustig: rustigNu(), alpha, ik: mp ? mp.ik : 0 });
}

// ---- samen spelen ----
const net = maakNet({
  lobby(info, toon) { lobbyInfo = info; if (scherm === 'samen' || toon) toonLobby(); },
  start(d) { startSamen(d.level | 0, d.n | 0, d.modus, net.ik); },
  pakket: ontvang,
  stuur(idx, s) { if (mp) mp.stuur[idx] = s; },
  binnen: binnenGekomen,
  verder(ms) { aftellen(ms, 'Volgende ronde'); },
  status(s) {
    if (s === 'terug') melding('Verbinding kwijt. Opnieuw verbinden…');
    // Iemand anders werd net eerder gastheer op dit wifi: dan doen wij bij hem mee.
    if (s === 'wifi-bezet' && net.gastheer && net.info().spelers.length < 2 && scherm === 'samen') zoekWifi();
  },
  fout(tekst) { stopSamen(); ga('samen'); toonSamenDeel('keuze', tekst); },
});

// Eén tik: spel op dit wifi gevonden -> vragen of je meedoet; niets gevonden -> zelf gastheer worden.
async function zoekWifi() {
  const z = ++zoekRonde;
  stopSamen(); lobbyInfo = null;
  if (scherm !== 'samen') ga('samen');
  toonSamenDeel('zoek', 'Zoeken naar een spel op jouw wifi…');
  const r = await net.zoekWifi();
  if (z !== zoekRonde || scherm !== 'samen') return;
  if (r.soort === 'gevonden') toonSamenDeel('gevonden');
  else if (r.soort === 'leeg') { toonSamenDeel('zoek', 'Spel wordt gemaakt…'); net.maak(maxLevel(), r.ruimte); }
  else toonSamenDeel('keuze', 'Zoeken op wifi lukte niet. Maak een spel of doe mee met dieren.');
}

// Gastheer: een speler komt (terug) binnen tijdens een ronde en neemt zijn eigen gat weer over.
function binnenGekomen(idx) {
  if (net.gastheer && scherm === 'samen') { net.naarLobby(); return; } // terugkomer uit een oude ronde: naar de lobby
  if (!mp || !net.gastheer || !staat || scherm !== 'spelen' || staat.status !== 'spelen' || idx >= staat.gaten.length) return;
  net.zendAan(idx, { t: 'start', jij: idx, n: staat.gaten.length, modus: staat.modus, level: staat.levelId });
  net.zendAan(idx, pak(staat, new Set(), [])); // volledige stand, ook wat al eerder opgeslokt was
}

function stopVerder() { clearTimeout(verderTimer); clearInterval(aftelTimer); }
function aftellen(ms, tekst) {
  clearInterval(aftelTimer);
  const eind = performance.now() + ms, w = $('uitslag-wacht');
  const tik = () => {
    const s = Math.ceil((eind - performance.now()) / 1000);
    w.hidden = false; w.textContent = s > 0 ? `${tekst} over ${s}…` : `${tekst}…`;
    if (s <= 0) clearInterval(aftelTimer);
  };
  tik(); aftelTimer = setInterval(tik, 250);
}

function stopSamen() {
  stopVerder(); mp = null; zetHudModus(null); stopAlles(); qrVoor = ''; $('samen-qr').textContent = '';
  if (scherm === 'spelen' || scherm === 'uitslag') staat = null;
}
function verlaat() { net.stop(); stopSamen(); ga('start'); }

function toonLobby() {
  const info = lobbyInfo;
  if (!info) return;
  stopVerder();
  if (mp) { mp = null; zetHudModus(null); stopAlles(); }
  zetLobby(info, info.code ? codeDieren(info.code) : '📶', maxLevel(), info.spelers.length >= 2 || dev);
  const uitnodiging = info.wifi ? 'Zelfde wifi: tik op Samen spelen. Anders: kies deze dieren.' : 'Vriend: tik op Doe mee en kies deze dieren.';
  toonSamenDeel('lobby', info.gastheer
    ? (info.spelers.length < 2 ? uitnodiging : 'Klaar? Tik op Start!')
    : 'Wacht tot de gastheer op Start tikt.');
  if (scherm !== 'samen') ga('samen');
  if (info.gastheer) toonQr(info.code);
  else { qrVoor = ''; $('samen-qr').textContent = ''; }
}

async function toonQr(code) {
  if (qrVoor === code) return;
  qrVoor = code;
  const q = $('samen-qr'); q.textContent = '';
  try {
    await laadQr();
    if (qrVoor !== code) return;
    new window.QRCode(q, { text: net.deelLink(), width: 240, height: 240, correctLevel: window.QRCode.CorrectLevel.M });
  } catch { q.textContent = ''; }
}

function startSamen(id, n, modus, ik) {
  const l = levelOp(id);
  if (!l) return;
  nieuweRonde(); stopVerder();
  staat = nieuweStaatSamen(l, Math.max(1, Math.min(4, n)), modus);
  mp = { modus: staat.modus, ik, gezien: new Set(), ev: [], stuur: [], laatsteZend: 0, tPakket: performance.now(), gestuurd: '' };
  zetHudModus(mp);
  ga('spelen');
  hud();
}
function startAlsGastheer() {
  if (!net.gastheer) return;
  const n = net.start(), i = net.info();
  startSamen(i.level, n, i.modus, 0);
}

// Gast: stand van de gastheer overnemen.
function ontvang(d) {
  if (!mp || net.gastheer || !staat || scherm !== 'spelen' || staat.status !== 'spelen') return;
  staat = pasToe(staat, d); mp.tPakket = performance.now();
  if (Array.isArray(d.e)) geluid(d.e.filter((e) => e && typeof e === 'object'), mp.ik);
  hud();
  if (staat.status !== 'spelen' && !eindGepland) { eindGepland = true; stuur = null; vinger = null; eindigSamen(ronde); }
}
setInterval(() => { // gast: stuur naar de gastheer, alleen als het veranderd is
  if (!mp || net.gastheer || scherm !== 'spelen') return;
  const k = stuur ? `${Math.round(stuur.dx)},${Math.round(stuur.dy)}` : '';
  if (k !== mp.gestuurd) { mp.gestuurd = k; net.stuur(stuur); }
}, 50);

function eindigSamen(r) {
  setTimeout(() => {
    if (r !== ronde || !mp || scherm !== 'spelen') return;
    const tegen = mp.modus === 'tegen', gehaald = staat.status === 'gehaald', rijen = stand(staat);
    if (gehaald) { rec = markeerGehaald(rec, staat.levelId, staat.sterren); bewaar(); }
    const gelijk = rijen.length > 1 && rijen[0].punten === rijen[1].punten;
    const kop = tegen ? (gelijk ? 'Gelijkspel!' : rijen[0].id === mp.ik ? 'Jij wint!' : `${rijen[0].naam} wint!`)
      : gehaald ? 'Samen gehaald!' : 'Tijd om!';
    zetUitslag({ kop, sterren: tegen ? null : staat.sterren, rijen, ik: mp.ik, gastheer: net.gastheer,
      volgende: !tegen && gehaald && staat.levelId < LEVELS.length });
    ga('uitslag');
    if (!net.gastheer || net.info().spelers.length < 2 || (gehaald && staat.levelId >= LEVELS.length)) return;
    const lvl = !tegen && gehaald ? staat.levelId + 1 : staat.levelId, modus = mp.modus;
    const tekst = lvl > staat.levelId ? 'Volgende level' : 'Nog een keer';
    net.zend({ t: 'verder', ms: VERDER_MS });
    aftellen(VERDER_MS, tekst);
    verderTimer = setTimeout(() => { if (scherm === 'uitslag' && net.gastheer) { net.zetInstel(modus, lvl); startAlsGastheer(); } }, VERDER_MS);
  }, EINDE_VERTRAGING);
}

function kiesDier(i) {
  if (dieren.length >= 3) return;
  dieren.push(i); zetGekozen(dieren);
  if (dieren.length === 3) { const code = codeVan(dieren); toonSamenDeel('dieren', `Verbinden met ${codeDieren(code)} …`); net.doeMeeCode(code); }
}
function doeMee() { dieren = []; zetGekozen(dieren); bouwDierKnoppen(kiesDier); toonSamenDeel('dieren'); }

// ---- invoer ----
const vlak = $('vlak');
vlak.addEventListener('pointerdown', (e) => {
  ontgrendel();
  if (scherm !== 'spelen' || !staat || staat.status !== 'spelen') return;
  if (e.target.closest('button, label, input')) return;   // knopcontact stuurt nooit
  if (vinger) return;                                      // tweede vinger negeren
  vinger = { id: e.pointerId, x0: e.clientX, y0: e.clientY };
  stuur = { dx: 0, dy: 0 };
});
vlak.addEventListener('pointermove', (e) => {
  if (vinger && e.pointerId === vinger.id) stuur = { dx: e.clientX - vinger.x0, dy: e.clientY - vinger.y0 };
});
const los = (e) => { if (vinger && e.pointerId === vinger.id) { vinger = null; stuur = null; } };
vlak.addEventListener('pointerup', los);
vlak.addEventListener('pointercancel', los);

// ---- pauze-aanleidingen ----
document.addEventListener('visibilitychange', () => { if (document.hidden) pauzeer(); });
window.addEventListener('blur', pauzeer);
const staand = matchMedia('(orientation: portrait)');
const staandCheck = () => { if (staand.matches) pauzeer(); };
staand.addEventListener('change', staandCheck);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') pauzeer(); });

// ---- knoppen ----
const klik = (id, f) => $(id).addEventListener('click', () => { ontgrendel(); f(); });
const opnieuw = () => { if (staat) startLevel(staat.levelId); };
klik('knop-speel', () => startLevel(Math.min(rec.hoogsteLevel, LEVELS.length)));
klik('knop-levels', () => ga('levels'));
klik('knop-instellingen', () => ga('instellingen'));
klik('knop-levels-terug', () => ga('start'));
klik('knop-instellingen-terug', () => ga('start'));
klik('knop-pauze', () => (mp ? verlaat() : pauzeer()));
klik('knop-verder', verder);
klik('knop-pauze-opnieuw', () => { if (scherm === 'pauze') opnieuw(); });
klik('knop-pauze-levels', () => { if (scherm === 'pauze') ga('levels'); });
klik('knop-volgende', () => {
  if (scherm !== 'gehaald') return;                        // dubbele tik = één overgang
  if (staat.levelId >= LEVELS.length) ga('levels'); else startLevel(staat.levelId + 1);
});
klik('knop-gehaald-opnieuw', () => { if (scherm === 'gehaald') opnieuw(); });
klik('knop-gehaald-levels', () => { if (scherm === 'gehaald') ga('levels'); });
klik('knop-mislukt-opnieuw', () => { if (scherm === 'mislukt') opnieuw(); });
klik('knop-mislukt-levels', () => { if (scherm === 'mislukt') ga('levels'); });

klik('knop-samen', () => { if (net.actief && lobbyInfo) { ga('samen'); toonLobby(); } else zoekWifi(); });
klik('knop-wifi', zoekWifi);
klik('knop-wifi-ja', () => { toonSamenDeel('zoek', 'Meedoen…'); net.meld(); });
klik('knop-wifi-nee', () => { zoekRonde += 1; net.stop(); toonSamenDeel('keuze'); });
klik('knop-maak', () => { zoekRonde += 1; toonSamenDeel('zoek', 'Spel wordt gemaakt…'); net.maak(maxLevel()); });
klik('knop-doemee', () => { zoekRonde += 1; net.stop(); doeMee(); });
klik('knop-dier-wis', () => { if (!net.actief) { dieren = []; zetGekozen(dieren); toonSamenDeel('dieren'); } });
klik('knop-samen-terug', () => { zoekRonde += 1; lobbyInfo = null; verlaat(); });
klik('knop-tegen', () => { if (net.gastheer) net.zetInstel('tegen', net.info().level); });
klik('knop-met', () => { if (net.gastheer) net.zetInstel('samen', net.info().level); });
klik('knop-level-min', () => { const i = net.info(); if (net.gastheer) net.zetInstel(i.modus, Math.max(1, i.level - 1)); });
klik('knop-level-plus', () => { const i = net.info(); if (net.gastheer) net.zetInstel(i.modus, Math.min(maxLevel(), i.level + 1)); });
klik('knop-samen-start', () => { if (scherm === 'samen') startAlsGastheer(); });
klik('knop-uitslag-verder', () => {
  if (scherm !== 'uitslag' || !net.gastheer) return;
  stopVerder();
  net.zetInstel(net.info().modus, Math.min(LEVELS.length, staat.levelId + 1));
  startAlsGastheer();
});
klik('knop-uitslag-opnieuw', () => { if (scherm === 'uitslag') { stopVerder(); startAlsGastheer(); } });
klik('knop-uitslag-lobby', () => { if (scherm === 'uitslag' && net.gastheer) net.naarLobby(); });
klik('knop-uitslag-stop', () => { lobbyInfo = null; verlaat(); });

function zetGeluid(aan) {
  rec = zetInstelling(rec, 'geluid', aan);
  zetAan(aan); zetGeluidTekst(aan); bewaar();
}
klik('knop-geluid', () => zetGeluid(!rec.geluid));
$('inst-geluid').addEventListener('change', (e) => zetGeluid(e.target.checked));
$('inst-rustig').addEventListener('change', (e) => { rec = zetInstelling(rec, 'rustig', e.target.checked); bewaar(); });

// ---- start ----
zetAan(rec.geluid);
zetGeluidTekst(rec.geluid);
ga('start');
function vanLink() { // deellink of QR (#ABC): meteen meedoen, ook als de pagina al open stond
  const code = location.hash.slice(1).toUpperCase();
  if (!isCode(code) || (net.actief && net.info().code === code)) return;
  zoekRonde += 1;
  stopSamen(); ga('samen'); toonSamenDeel('dieren', `Verbinden met ${codeDieren(code)} …`);
  bouwDierKnoppen(kiesDier); dieren = [...code].map((c) => c.charCodeAt(0) - 65); zetGekozen(dieren);
  net.doeMeeCode(code);
}
vanLink();
window.addEventListener('hashchange', vanLink);
if (dev) window.__slokgat = { levels: LEVELS, kies: startLevel, staat: () => staat, samen: () => ({ mp, net: net.info() }), net };
if ('serviceWorker' in navigator) {
  if (lokaal) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  else navigator.serviceWorker.register('sw.js').catch(() => {});
}
requestAnimationFrame(frame);
