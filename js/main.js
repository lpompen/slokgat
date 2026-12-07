// Hoofdlus en koppeling: sim (puur) + weergave + geluid + opslag + schermen.
import { DT, nieuweStaat, stap, hervat } from './sim.js';
import { LEVELS, levelOp } from './levels.js';
import { laadRecord, bewaarRecord, markeerGehaald, zetInstelling } from './opslag.js';
import { maakWereld } from './view3d.js';
import { ontgrendel, speel, stopAlles, zetAan } from './audio.js';
import { toonScherm, melding, zetHud, klokTik, zetGeluidTekst, zetInstellingenVelden, zetGehaald, zetMislukt, bouwLevelKaart } from './ui.js';

const MAX_STAPPEN = 4;          // accumulator: hoogstens 4 vaste stappen per beeld
const MAX_FRAME = 0.10;         // s; langere beelden worden afgekapt, het overschot vervalt
const EINDE_VERTRAGING = 600;   // ms tussen het eind-event en het eindscherm, zodat de slokanimatie te zien is
const params = new URLSearchParams(location.search);
const dev = params.has('dev');
const lokaal = dev || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const $ = (id) => document.getElementById(id);

let rec = laadRecord();
let scherm = 'start';           // start | levels | spelen | pauze | gehaald | mislukt | instellingen
let staat = null;
let ronde = 0;                  // id van de ronde: een eindtimer van een vorige ronde doet niets
let eindGepland = false;
let stuur = null;               // {dx, dy} of null
let vinger = null;              // {id, x0, y0}: alleen een verse pointerdown op het veld neemt het stuur over
let acc = 0, laatste = 0;
const canvas = $('spel');
const wereld = maakWereld(canvas);
if (!wereld) melding('Het 3D-beeld start niet op dit apparaat.');

const rustigNu = () => rec.rustig ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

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

function startLevel(id) {
  const l = levelOp(id);
  if (!l || (!dev && id > rec.hoogsteLevel)) return;
  ronde += 1; eindGepland = false;
  staat = nieuweStaat(l);
  stuur = null; vinger = null; acc = 0; laatste = 0;
  stopAlles();
  ga('spelen');
  zetHud(staat);
}

function pauzeer() {
  if (scherm !== 'spelen' || !staat || staat.status !== 'spelen') return;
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

const KLANK = { groei: 'groei', knal: 'knal', klok: 'tik', baas: 'baas', ster: 'ster', opgeslokt: 'opgeslokt', gehaald: 'gehaald', tijd_om: 'tijd_om' };
function geluid(events) {
  for (const e of events) {
    if (e.type === 'ophalen') speel('krak', Math.min(1, e.straal / 3.2));
    else if (e.type === 'rivaal_op') speel('krak', 1);
    else if (KLANK[e.type]) speel(KLANK[e.type]);
    if (e.type === 'klok') klokTik();
  }
}

function frame(nu) {
  requestAnimationFrame(frame);
  const t = nu / 1000;
  const dt = laatste ? Math.min(MAX_FRAME, t - laatste) : 0;
  laatste = t;
  if (scherm === 'spelen' && staat && staat.status === 'spelen') {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < MAX_STAPPEN && staat.status === 'spelen') {
      const r = stap(staat, { stuur, pauze: false });
      staat = r.staat; acc -= DT; n += 1;
      geluid(r.events);
      if (staat.status !== 'spelen' && !eindGepland) { eindGepland = true; stuur = null; vinger = null; eindig(ronde); }
    }
    if (acc >= DT) acc = 0; // overschot vervalt
    zetHud(staat);
  }
  if (wereld) wereld.toon(scherm === 'start' || scherm === 'levels' || scherm === 'instellingen' ? null : staat,
    { rustig: rustigNu(), alpha: acc / DT });
}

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
klik('knop-pauze', pauzeer);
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
if (dev) window.__slokgat = { levels: LEVELS, kies: startLevel, staat: () => staat };
if ('serviceWorker' in navigator) {
  if (lokaal) navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister())).catch(() => {});
  else navigator.serviceWorker.register('sw.js').catch(() => {});
}
requestAnimationFrame(frame);
