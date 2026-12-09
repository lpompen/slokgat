// Slokgat: pure simulatie. Geen DOM, geen klok, geen toeval buiten de zaad-RNG in de staat.
export const VELD = { breedte: 32, hoogte: 24 };
export const DT = 1 / 60;
export const SNELHEID = 2.8;
export const MAX_STAP_WE = 0.05;
export const DEADZONE_PT = 8;
export const ANIM_TICKS = 12;
export const RIVAAL_SNELHEID = 1.7;
export const RIVAAL_ZICHT = 6;
export const KLOK_WAARSCHUW_TICKS = 600;

export const TRAPPEN = [
  { straal: 0.6, punten: 0 }, { straal: 0.9, punten: 8 }, { straal: 1.3, punten: 20 },
  { straal: 1.8, punten: 40 }, { straal: 2.4, punten: 70 }, { straal: 3.2, punten: 110 },
];

export const SOORTEN = {
  pion: { straal: 0.25, punten: 1, gevaar: false },
  brandkraan: { straal: 0.30, punten: 2, gevaar: false },
  auto: { straal: 0.45, punten: 3, gevaar: false },
  bus: { straal: 0.70, punten: 5, gevaar: false },
  huis: { straal: 1.10, punten: 8, gevaar: false },
  bom: { straal: 0.35, punten: 3, gevaar: true },
  stekelbal: { straal: 0.30, punten: 3, gevaar: true },
  patrouille: { straal: 0.50, punten: 3, gevaar: true },
  baas: { straal: 2.00, punten: 30, gevaar: false },
};

const EPS = 0.000001;
const RIVAAL_PUNTEN_BONUS = 10;
const RIVAAL_HERZOEK_TICKS = 30;
const RIVAAL_DOEL_BEREIKT = 0.2;
const RIVAAL_WILLEKEUR_KOERS = 240;

export function trapVan(punten) {
  let t = 0;
  for (let i = 0; i < TRAPPEN.length; i++) if (punten >= TRAPPEN[i].punten) t = i;
  return t;
}
export function ringStraal(trap) { return TRAPPEN[trap].straal; }
export function sterrenVan(punten, drempels) { return drempels.filter((d) => d <= punten).length; }

// mulberry32: geeft [waarde in [0,1), nieuwe uint32-staat]
function rngVolgende(rng) {
  const a = (rng + 0x6D2B79F5) >>> 0;
  let t = a;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, a];
}

const opId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const afstand = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const begrens = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function padPunt(pad, d0) {
  const n = pad.length;
  const lens = pad.map((p, i) => afstand(p, pad[(i + 1) % n]));
  const totaal = lens.reduce((s, l) => s + l, 0);
  if (!(totaal > 0)) return { x: pad[0].x, y: pad[0].y };
  let d = d0 % totaal;
  for (let i = 0; i < n; i++) {
    if (d <= lens[i]) {
      const t = lens[i] > 0 ? d / lens[i] : 0;
      const a = pad[i], b = pad[(i + 1) % n];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    d -= lens[i];
  }
  return { x: pad[0].x, y: pad[0].y };
}

export function nieuweStaat(level) {
  const objecten = level.objecten.map((o) => {
    const soort = SOORTEN[o.soort];
    return {
      id: o.id, soort: o.soort, x: o.x, y: o.y, straal: soort.straal, punten: soort.punten,
      gevaar: soort.gevaar, minTrap: soort.gevaar ? (o.minTrap ?? 1) : null,
      pad: o.pad ? o.pad.map((p) => ({ x: p.x, y: p.y })) : null, snelheid: o.snelheid ?? 0,
      voortgang: 0, naam: o.naam ?? null, status: 'open', anim: 0,
    };
  }).sort(opId);
  const rivalen = (level.rivalen || []).map((r) => ({
    id: r.id, x: r.x, y: r.y, trap: r.trap, straal: TRAPPEN[r.trap].straal, punten: TRAPPEN[r.trap].punten,
    status: 'open', doel: null, koers: 0, anim: 0,
  })).sort(opId);
  return {
    levelId: level.id, welt: level.welt, tick: 0, status: 'spelen', limiet: level.tijd * 60,
    gat: { x: level.start.x, y: level.start.y, trap: 0, punten: 0, straal: TRAPPEN[0].straal },
    punten: 0, trap: 0, sterren: 0, drempels: [...level.sterren], baasId: level.baasId ?? null,
    rng: level.zaad >>> 0, objecten, rivalen,
  };
}

function zoekRivaalDoel(r, s, gaten) {
  let best = null, bestD = Infinity;
  for (const o of s.objecten) {
    if (o.status !== 'open' || o.gevaar || o.soort === 'baas' || !(o.straal < r.straal)) continue;
    const d = afstand(r, o);
    if (d <= RIVAAL_ZICHT && d < bestD) { best = o; bestD = d; }
  }
  if (best) return { x: best.x, y: best.y };
  let prooi = null, prooiD = Infinity;
  for (const g of gaten) {
    const d = afstand(r, g);
    if (g.straal < r.straal && d <= RIVAAL_ZICHT && d < prooiD) { prooi = g; prooiD = d; }
  }
  return prooi ? { x: prooi.x, y: prooi.y } : null;
}

// ---- stappen die solo en samen delen ----
function stuurGat(g, st, R) {
  if (st) {
    const d = Math.hypot(st.dx, st.dy);
    if (d >= DEADZONE_PT) {
      const l = Math.min(SNELHEID * DT, MAX_STAP_WE);
      g.x += (st.dx / d) * l;
      g.y += (st.dy / d) * l;
    }
  }
  g.x = begrens(g.x, R, VELD.breedte - R);
  g.y = begrens(g.y, R, VELD.hoogte - R);
}

function beweegObjecten(s) {
  for (const o of s.objecten) {
    if (o.status !== 'open' || !o.pad) continue;
    o.voortgang += o.snelheid * DT;
    const p = padPunt(o.pad, o.voortgang);
    o.x = p.x; o.y = p.y;
  }
}

function beweegRivalen(s, gaten) {
  for (const r of s.rivalen) {
    if (r.status !== 'open') continue;
    if (r.koers > 0) r.koers -= 1;
    const bereikt = r.doel !== null && afstand(r, r.doel) < RIVAAL_DOEL_BEREIKT;
    if (r.doel === null || s.tick % RIVAAL_HERZOEK_TICKS === 0 || bereikt || r.koers === 0) {
      const cand = zoekRivaalDoel(r, s, gaten);
      if (cand) { r.doel = cand; r.koers = 0; }
      else if (r.doel === null || bereikt || r.koers === 0) {
        const [vx, n1] = rngVolgende(s.rng);
        const [vy, n2] = rngVolgende(n1);
        s.rng = n2;
        r.doel = { x: 2 + vx * 28, y: 2 + vy * 20 };
        r.koers = RIVAAL_WILLEKEUR_KOERS;
      }
    }
    const d = afstand(r, r.doel);
    const l = Math.min(RIVAAL_SNELHEID * DT, d);
    if (d > 0) { r.x += ((r.doel.x - r.x) / d) * l; r.y += ((r.doel.y - r.y) / d) * l; }
    r.x = begrens(r.x, r.straal, VELD.breedte - r.straal);
    r.y = begrens(r.y, r.straal, VELD.hoogte - r.straal);
  }
}

// Gat g (straal R van vóór de tick) eet objecten en kleinere rivalen. `wie` = {speler} bij samen spelen.
function gatEet(s, g, R, events, wie) {
  const basis = g.basis ?? 0;
  for (const o of s.objecten) {
    if (o.status !== 'open' || afstand(g, o) + o.straal > R + EPS) continue;
    o.status = 'opgeslokt'; o.anim = ANIM_TICKS;
    if (o.gevaar && g.trap < o.minTrap) {
      g.trap = Math.max(0, g.trap - 1);
      g.punten = basis + TRAPPEN[g.trap].punten;
      events.push({ type: 'knal', id: o.id, soort: o.soort, trap: g.trap, ...wie });
    } else {
      g.punten += o.punten;
      events.push(o.soort === 'baas' ? { type: 'baas', id: o.id, naam: o.naam, ...wie }
        : { type: 'ophalen', id: o.id, soort: o.soort, straal: o.straal, ...wie });
    }
  }
  for (const r of s.rivalen) {
    if (r.status !== 'open' || !(r.straal < R) || afstand(g, r) + r.straal > R + EPS) continue;
    r.status = 'opgeslokt'; r.anim = ANIM_TICKS;
    g.punten += RIVAAL_PUNTEN_BONUS + Math.floor(r.punten / 2);
    events.push({ type: 'rivaal_op', id: r.id, ...wie });
  }
}

function rivalenEten(s) {
  for (const r of s.rivalen) {
    if (r.status !== 'open') continue;
    const r0 = r.straal;
    for (const o of s.objecten) {
      if (o.status !== 'open' || o.gevaar || o.soort === 'baas' || !(o.straal < r0)) continue;
      if (afstand(r, o) + o.straal > r0 + EPS) continue;
      o.status = 'opgeslokt'; o.anim = ANIM_TICKS; r.punten += o.punten;
    }
    r.trap = trapVan(r.punten); r.straal = TRAPPEN[r.trap].straal;
  }
}

function animeer(s) {
  for (const o of s.objecten) if (o.status === 'opgeslokt' && o.anim > 0) o.anim -= 1;
  for (const r of s.rivalen) if (r.status === 'opgeslokt' && r.anim > 0) r.anim -= 1;
}

function sterEnKlok(s, events, metSterren = true) {
  // hoogste bereikte aantal sterren blijft staan, ook na een knal
  const n = metSterren ? sterrenVan(s.punten, s.drempels) : 0;
  if (n > s.sterren) { s.sterren = n; events.push({ type: 'ster', aantal: n }); }
  const rest = s.limiet - s.tick;
  if (rest > 0 && rest <= KLOK_WAARSCHUW_TICKS && rest % 60 === 0) events.push({ type: 'klok', resterend: rest / 60 });
}

const baasOkVan = (s) => s.baasId === null || s.objecten.some((o) => o.id === s.baasId && o.status === 'opgeslokt');
const leegVan = (s) => !s.objecten.some((o) => o.status === 'open' && !o.gevaar) && !s.rivalen.some((r) => r.status === 'open');

function kopie(staat) {
  return {
    ...staat, drempels: [...staat.drempels],
    objecten: staat.objecten.map((o) => ({ ...o })).sort(opId),
    rivalen: staat.rivalen.map((r) => ({ ...r, doel: r.doel ? { ...r.doel } : null })).sort(opId),
  };
}

export function stap(staat, invoer = {}) {
  if (staat.status !== 'spelen') return { staat, events: [] };
  if (invoer.pauze) return { staat: { ...staat, status: 'pauze' }, events: [{ type: 'pauze' }] };

  const events = [];
  const s = kopie(staat);
  const g = s.gat = { ...staat.gat };
  const R = g.straal; // straal van vóór deze tick geldt voor sturen, eten en opgeslokt worden

  s.tick += 1;
  stuurGat(g, invoer.stuur, R);
  beweegObjecten(s);
  beweegRivalen(s, [g]);
  gatEet(s, g, R, events);
  rivalenEten(s);

  // speler opgeslokt
  for (const r of s.rivalen) {
    if (r.status === 'open' && r.straal > R && afstand(g, r) + R <= r.straal + EPS) {
      s.status = 'opgeslokt';
      events.push({ type: 'opgeslokt', door: r.id });
      s.punten = g.punten; s.trap = g.trap;
      return { staat: s, events };
    }
  }

  // groei
  const nieuw = trapVan(g.punten);
  for (let t = g.trap + 1; t <= nieuw; t++) events.push({ type: 'groei', trap: t });
  g.trap = nieuw; g.straal = TRAPPEN[nieuw].straal;
  s.punten = g.punten; s.trap = g.trap;

  animeer(s);
  sterEnKlok(s, events);

  // einde
  const baasOk = baasOkVan(s);
  if (s.sterren === 3 && baasOk) {
    s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: 3 });
  } else if (s.tick >= s.limiet || leegVan(s)) {
    if (s.sterren >= 1 && baasOk) { s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: s.sterren }); }
    else { s.status = 'tijd_om'; events.push({ type: 'tijd_om' }); }
  }
  return { staat: s, events };
}

// ---- samen spelen (2-4 gaten; de gastheer rekent) ----
// modus 'samen': punten tellen op voor de sterren, gaten eten elkaar niet.
// modus 'tegen': een groter gat slokt een kleiner gat op; einde op de klok, status 'klaar'.
// Opgeslokt (door rivaal of speler): helft van de punten kwijt, na TERUG_TICKS klein terug op de startplek,
// dan SCHILD_TICKS lang onopslokbaar. `basis` = punten bij terugkomst; de groei telt vanaf daar.
export const TERUG_TICKS = 180;
export const SCHILD_TICKS = 120;
const STARTPLEK = [[-0.8, -0.8], [0.8, 0.8], [0.8, -0.8], [-0.8, 0.8]];

function startPlek(start, i) {
  const [dx, dy] = STARTPLEK[i % STARTPLEK.length], r = TRAPPEN[0].straal;
  return { x: begrens(start.x + dx, r, VELD.breedte - r), y: begrens(start.y + dy, r, VELD.hoogte - r) };
}

export function nieuweStaatSamen(level, aantal, modus) {
  const { gat, ...s } = nieuweStaat(level);
  const gaten = [];
  for (let i = 0; i < aantal; i++) {
    gaten.push({ id: i, ...startPlek(level.start, i), trap: 0, punten: 0, basis: 0, straal: TRAPPEN[0].straal, terug: 0, schild: 0 });
  }
  return { ...s, modus: modus === 'tegen' ? 'tegen' : 'samen', start: { ...level.start }, gaten };
}

function slokGat(g) {
  const verlies = Math.floor(g.punten / 2);
  g.punten -= verlies; g.basis = g.punten;
  g.trap = 0; g.straal = TRAPPEN[0].straal; g.terug = TERUG_TICKS; g.schild = 0;
  return verlies;
}

// stuur[i] = {dx, dy} of null voor gat i.
export function stapSamen(staat, stuur = []) {
  if (staat.status !== 'spelen') return { staat, events: [] };
  const events = [];
  const s = kopie(staat);
  s.gaten = staat.gaten.map((g) => ({ ...g }));
  const tegen = s.modus === 'tegen';
  const R = s.gaten.map((g) => g.straal);

  s.tick += 1;
  for (const g of s.gaten) {
    if (g.terug > 0) {
      g.terug -= 1;
      if (g.terug === 0) { Object.assign(g, startPlek(s.start, g.id)); g.schild = SCHILD_TICKS; events.push({ type: 'terug', speler: g.id }); }
      continue;
    }
    if (g.schild > 0) g.schild -= 1;
    stuurGat(g, stuur[g.id], R[g.id]);
  }
  const open = s.gaten.filter((g) => g.terug === 0);
  beweegObjecten(s);
  beweegRivalen(s, open.filter((g) => g.schild === 0));
  for (const g of open) gatEet(s, g, R[g.id], events, { speler: g.id });

  if (tegen) {
    for (const a of open) for (const b of open) {
      if (a === b || a.terug > 0 || b.terug > 0 || b.schild > 0) continue;
      if (!(R[b.id] < R[a.id]) || afstand(a, b) + R[b.id] > R[a.id] + EPS) continue;
      a.punten += RIVAAL_PUNTEN_BONUS + slokGat(b);
      events.push({ type: 'speler_op', speler: a.id, wie: b.id });
    }
  }
  rivalenEten(s);
  for (const g of open) {
    if (g.terug > 0 || g.schild > 0) continue;
    const r = s.rivalen.find((q) => q.status === 'open' && q.straal > R[g.id] && afstand(g, q) + R[g.id] <= q.straal + EPS);
    if (r) { slokGat(g); events.push({ type: 'opgeslokt', speler: g.id, door: r.id }); }
  }

  for (const g of s.gaten) {
    if (g.terug > 0) continue;
    const nieuw = trapVan(g.punten - g.basis);
    for (let t = g.trap + 1; t <= nieuw; t++) events.push({ type: 'groei', trap: t, speler: g.id });
    g.trap = nieuw; g.straal = TRAPPEN[nieuw].straal;
  }
  s.punten = s.gaten.reduce((t, g) => t + g.punten, 0);
  s.trap = Math.max(...s.gaten.map((g) => g.trap));

  animeer(s);
  sterEnKlok(s, events, !tegen); // geen sterren bij tegen elkaar

  const leeg = leegVan(s);
  if (tegen) {
    if (s.tick >= s.limiet || leeg) { s.status = 'klaar'; events.push({ type: 'klaar' }); }
  } else {
    const baasOk = baasOkVan(s);
    if (s.sterren === 3 && baasOk) { s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: 3 }); }
    else if (s.tick >= s.limiet || leeg) {
      if (s.sterren >= 1 && baasOk) { s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: s.sterren }); }
      else { s.status = 'tijd_om'; events.push({ type: 'tijd_om' }); }
    }
  }
  return { staat: s, events };
}

export function hervat(staat) {
  return staat.status === 'pauze' ? { ...staat, status: 'spelen' } : staat;
}

export function resultaat(staat) {
  const baas = staat.baasId !== null && staat.objecten.some((o) => o.id === staat.baasId && o.status === 'opgeslokt');
  return { levelId: staat.levelId, status: staat.status, tick: staat.tick, punten: staat.punten, sterren: staat.sterren, baasOp: baas };
}
