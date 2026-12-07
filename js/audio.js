// Slokgat-geluid: alleen WebAudio-synthese, geen audiobestanden.
// Stoer maar prettig: diepe, doffe klanken, lowpass op de hoofdmix, geen scherpe pieken, limiter op -3 dBFS.
const db = d => Math.pow(10, d / 20);

// Constanten: piekniveau (dBFS) en duur (s) per effect.
export const LIMIET_DB = -3;
const MASTER = 0.8;
const TOON_LOWPASS = 4200;                   // hoofdmix: geen schelle top
const EFFECTEN = {
  krak:      { duur: 0.090, piek: -14 },
  groei:     { duur: 0.260, piek: -16 },
  knal:      { duur: 0.180, piek: -12 },
  tik:       { duur: 0.040, piek: -22 },
  baas:      { duur: 0.500, piek: -12 },
  opgeslokt: { duur: 0.600, piek: -12 },
  gehaald:   { duur: 0.400, piek: -16 },
  tijd_om:   { duur: 0.400, piek: -18 },
  ster:      { duur: 0.200, piek: -18 },
};
const PRIORITEIT = ['baas', 'opgeslokt', 'knal', 'gehaald', 'tijd_om', 'groei', 'ster', 'krak', 'tik']; // laag index = hoog
const RESULTAAT = ['opgeslokt', 'gehaald', 'tijd_om'];
const MAX_STEMMEN = 3;
const BUNDEL_MS = 80;                        // krak-events binnen 80 ms bundelen
const STOP_FADE = 0.02;                      // stopAlles: alle stemmen weg binnen 50 ms

export const NAMEN = Object.keys(EFFECTEN);

let ctx = null, master = null, ruisBuf = null, aan = true;
const stemmen = new Set();                   // { naam, einde, delen: [{o, g}] }
let wachtrij = [];                           // [{naam, grootte}]
let laatsteKrak = -1e9, resultaatVast = false, spoelTimer = null;

export function ontgrendel() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = aan ? MASTER : 0;
  const laag = ctx.createBiquadFilter(); laag.type = 'lowpass'; laag.frequency.value = TOON_LOWPASS; laag.Q.value = 0.5;
  const lim = ctx.createDynamicsCompressor();
  lim.threshold.value = LIMIET_DB; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.003; lim.release.value = 0.15;
  master.connect(laag); laag.connect(lim); lim.connect(ctx.destination);
  // donkere (bruine) ruis: sterk gedempt, dus rommelig en niet sissend
  ruisBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = ruisBuf.getChannelData(0);
  for (let i = 0, l = 0; i < d.length; i++) { l = (l + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = l * 6; }
}

export function zetAan(bool) {
  aan = !!bool;
  if (master) master.gain.setTargetAtTime(aan ? MASTER : 0, ctx.currentTime, 0.02);
  if (!aan) stopAlles();
}

// Eén toon met zachte aanzet en exponentiele uitklank.
function toon(f0, f1, dur, niveau, t0, { type = 'sine', aanzet = 0.01, laag = 0 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(niveau, 0.0002), t0 + aanzet);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let uit = o;
  if (laag) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = laag; f.Q.value = 0.6; o.connect(f); uit = f; }
  uit.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.03);
  return { o, g };
}

function ruis(dur, niveau, freq, t0, aanzet = 0.01, freq1 = freq) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = ruisBuf; s.loop = true;
  f.type = 'lowpass'; f.Q.value = 0.5;
  f.frequency.setValueAtTime(freq, t0);
  if (freq1 !== freq) f.frequency.exponentialRampToValueAtTime(freq1, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(niveau, 0.0002), t0 + aanzet);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(t0); s.stop(t0 + dur + 0.03);
  return { o: s, g };
}

// n = piekniveau (lineair), x = grootte 0..1 (alleen krak)
const BOUW = {
  krak(t, n, x) { // diepe krak/knars: bijt (ruis) + dof lijf; groter = lager en zwaarder
    const f = 1500 - 1000 * x, l = 170 - 90 * x;
    return [ruis(0.09, n * (0.5 + 0.35 * x), f, t, 0.004, f * 0.4),
      toon(l, l * 0.55, 0.09, n * (0.6 + 0.3 * x), t, { type: 'triangle', aanzet: 0.005 }),
      toon(l * 1.9, l, 0.07, n * 0.3, t, { type: 'sawtooth', aanzet: 0.004, laag: 600 })];
  },
  groei(t, n) { // rommel + zachte sinus-aanzet omhoog
    return [ruis(0.26, n * 0.5, 500, t, 0.05, 220), toon(90, 150, 0.26, n * 0.8, t, { aanzet: 0.06 }),
      toon(180, 300, 0.2, n * 0.35, t + 0.04, { aanzet: 0.06 })];
  },
  knal(t, n) { // doffe knal: gedempte ruis met lage filter plus dalende bas
    return [ruis(0.18, n, 420, t, 0.004, 120), toon(110, 45, 0.16, n * 0.8, t, { aanzet: 0.004 })];
  },
  tik(t, n) { // houten tik
    return [toon(380, 240, 0.04, n, t, { type: 'triangle', aanzet: 0.003 }), ruis(0.03, n * 0.3, 900, t, 0.002)];
  },
  baas(t, n) { // laag gegrom: gefilterde zaagtand met trage trilling
    const a = toon(62, 48, 0.5, n * 0.9, t, { type: 'sawtooth', aanzet: 0.08, laag: 320 });
    const b = toon(93, 70, 0.45, n * 0.45, t, { type: 'sawtooth', aanzet: 0.08, laag: 280 });
    const lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 13; lg.gain.value = 6; lfo.connect(lg); lg.connect(a.o.frequency);
    lfo.start(t); lfo.stop(t + 0.55);
    return [a, b, ruis(0.5, n * 0.3, 300, t, 0.1, 150)];
  },
  opgeslokt(t, n) { // dalende glijtoon met rommel
    return [toon(260, 50, 0.6, n * 0.9, t, { aanzet: 0.02, laag: 900 }), ruis(0.6, n * 0.5, 600, t, 0.03, 120)];
  },
  gehaald(t, n) { // drie oplopende, zachte tonen
    return [toon(262, 262, 0.2, n, t, { type: 'triangle', laag: 1800 }), toon(330, 330, 0.2, n, t + 0.1, { type: 'triangle', laag: 1800 }),
      toon(392, 392, 0.2, n, t + 0.2, { type: 'triangle', laag: 1800 })];
  },
  tijd_om(t, n) { // rustige dalende toon
    return [toon(220, 130, 0.4, n, t, { aanzet: 0.03, laag: 1200 })];
  },
  ster(t, n) { // korte heldere (maar zachte) bel
    return [toon(784, 770, 0.2, n, t, { aanzet: 0.004 }), toon(1568, 1540, 0.1, n * 0.2, t, { aanzet: 0.004 })];
  },
};

const rang = naam => PRIORITEIT.indexOf(naam);

function start(naam, grootte) {
  const e = EFFECTEN[naam], t = ctx.currentTime;
  for (const s of [...stemmen]) if (s.einde < t) stemmen.delete(s);
  if (stemmen.size >= MAX_STEMMEN) {
    const laagste = [...stemmen].sort((a, b) => rang(b.naam) - rang(a.naam))[0];
    if (rang(naam) >= rang(laagste.naam)) return;
    knip(laagste);
  }
  const delen = BOUW[naam](t + 0.005, db(e.piek), grootte);
  const s = { naam, einde: t + e.duur + 0.04, delen };
  stemmen.add(s);
  delen[0].o.onended = () => stemmen.delete(s);
  if (RESULTAAT.includes(naam)) resultaatVast = true;
}

function knip(s) {
  const t = ctx.currentTime;
  for (const { o, g } of s.delen) {
    try { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0.0001, t, STOP_FADE / 3); o.stop(t + STOP_FADE + 0.01); } catch (_) {}
  }
  stemmen.delete(s);
}

// Events binnen hetzelfde moment: op prioriteit sorteren en samen spelen (maximaal drie stemmen).
function spoel() {
  spoelTimer = null;
  if (!ctx || !aan) { wachtrij = []; return; }
  const lijst = wachtrij.sort((a, b) => rang(a.naam) - rang(b.naam));
  wachtrij = [];
  const eind = lijst.find(w => RESULTAAT.includes(w.naam));
  for (const w of eind ? [eind] : lijst) start(w.naam, w.grootte);
}

export function speel(naam, grootte = 0) {
  if (!ctx || !aan || !EFFECTEN[naam]) return;
  if (resultaatVast && !RESULTAAT.includes(naam)) return; // resultaatklank wint tot stopAlles()
  if (naam === 'krak') {
    const nu = performance.now();
    if (nu - laatsteKrak < BUNDEL_MS) return;
    laatsteKrak = nu;
  }
  wachtrij.push({ naam, grootte: Math.min(1, Math.max(0, +grootte || 0)) });
  if (!spoelTimer) spoelTimer = setTimeout(spoel, 0);
}

export function stopAlles() {
  wachtrij = [];
  resultaatVast = false;
  laatsteKrak = -1e9;
  if (spoelTimer) { clearTimeout(spoelTimer); spoelTimer = null; }
  if (ctx) for (const s of [...stemmen]) knip(s);
}
