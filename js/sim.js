// Slokgat: pure simulatie. Geen DOM, geen klok, geen toeval buiten de zaad-RNG in de staat.
export const VELD = { breedte: 32, hoogte: 24 };
export const DT = 1 / 60;
export const SNELHEID = 2.8;
export const MAX_STAP_WE = 0.05;
export const DEADZONE_PT = 8;
export const ANIM_TICKS = 12;
export const RIVAAL_SNELHEID = 2.0;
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

function zoekRivaalDoel(r, s) {
  let best = null, bestD = Infinity;
  for (const o of s.objecten) {
    if (o.status !== 'open' || o.gevaar || o.soort === 'baas' || !(o.straal < r.straal)) continue;
    const d = afstand(r, o);
    if (d <= RIVAAL_ZICHT && d < bestD) { best = o; bestD = d; }
  }
  if (best) return { x: best.x, y: best.y };
  if (s.gat.straal < r.straal && afstand(r, s.gat) <= RIVAAL_ZICHT) return { x: s.gat.x, y: s.gat.y };
  return null;
}

export function stap(staat, invoer = {}) {
  if (staat.status !== 'spelen') return { staat, events: [] };
  if (invoer.pauze) return { staat: { ...staat, status: 'pauze' }, events: [{ type: 'pauze' }] };

  const events = [];
  const s = {
    ...staat, gat: { ...staat.gat }, drempels: [...staat.drempels],
    objecten: staat.objecten.map((o) => ({ ...o })).sort(opId),
    rivalen: staat.rivalen.map((r) => ({ ...r, doel: r.doel ? { ...r.doel } : null })).sort(opId),
  };
  const g = s.gat;
  const R = g.straal; // straal van vóór deze tick geldt voor stappen 2, 5, 6 en 8

  // 1 tick
  s.tick += 1;

  // 2 speler
  const st = invoer.stuur;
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

  // 3 bewegende objecten
  for (const o of s.objecten) {
    if (o.status !== 'open' || !o.pad) continue;
    o.voortgang += o.snelheid * DT;
    const p = padPunt(o.pad, o.voortgang);
    o.x = p.x; o.y = p.y;
  }

  // 4 rivalen
  for (const r of s.rivalen) {
    if (r.status !== 'open') continue;
    if (r.koers > 0) r.koers -= 1;
    const bereikt = r.doel !== null && afstand(r, r.doel) < RIVAAL_DOEL_BEREIKT;
    if (r.doel === null || s.tick % RIVAAL_HERZOEK_TICKS === 0 || bereikt || r.koers === 0) {
      const cand = zoekRivaalDoel(r, s);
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

  // 5 speler eet objecten
  for (const o of s.objecten) {
    if (o.status !== 'open' || afstand(g, o) + o.straal > R + EPS) continue;
    o.status = 'opgeslokt'; o.anim = ANIM_TICKS;
    if (o.gevaar && g.trap < o.minTrap) {
      g.trap = Math.max(0, g.trap - 1);
      g.punten = TRAPPEN[g.trap].punten;
      events.push({ type: 'knal', id: o.id, soort: o.soort, trap: g.trap });
    } else {
      g.punten += o.punten;
      events.push(o.soort === 'baas' ? { type: 'baas', id: o.id, naam: o.naam }
        : { type: 'ophalen', id: o.id, soort: o.soort, straal: o.straal });
    }
  }

  // 6 speler eet rivalen
  for (const r of s.rivalen) {
    if (r.status !== 'open' || !(r.straal < R) || afstand(g, r) + r.straal > R + EPS) continue;
    r.status = 'opgeslokt'; r.anim = ANIM_TICKS;
    g.punten += RIVAAL_PUNTEN_BONUS + Math.floor(r.punten / 2);
    events.push({ type: 'rivaal_op', id: r.id });
  }

  // 7 rivalen eten objecten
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

  // 8 speler opgeslokt
  for (const r of s.rivalen) {
    if (r.status === 'open' && r.straal > R && afstand(g, r) + R <= r.straal + EPS) {
      s.status = 'opgeslokt';
      events.push({ type: 'opgeslokt', door: r.id });
      s.punten = g.punten; s.trap = g.trap;
      return { staat: s, events };
    }
  }

  // 9 groei
  const nieuw = trapVan(g.punten);
  for (let t = g.trap + 1; t <= nieuw; t++) events.push({ type: 'groei', trap: t });
  g.trap = nieuw; g.straal = TRAPPEN[nieuw].straal;
  s.punten = g.punten; s.trap = g.trap;

  // 10 animaties
  for (const o of s.objecten) if (o.status === 'opgeslokt' && o.anim > 0) o.anim -= 1;
  for (const r of s.rivalen) if (r.status === 'opgeslokt' && r.anim > 0) r.anim -= 1;

  // 11 sterren (hoogste bereikte aantal blijft staan, ook na een knal)
  const n = sterrenVan(s.punten, s.drempels);
  if (n > s.sterren) { s.sterren = n; events.push({ type: 'ster', aantal: n }); }

  // 12 klok
  const rest = s.limiet - s.tick;
  if (rest > 0 && rest <= KLOK_WAARSCHUW_TICKS && rest % 60 === 0) events.push({ type: 'klok', resterend: rest / 60 });

  // 13 einde
  const baasOk = s.baasId === null || s.objecten.some((o) => o.id === s.baasId && o.status === 'opgeslokt');
  const leeg = !s.objecten.some((o) => o.status === 'open' && !o.gevaar) && !s.rivalen.some((r) => r.status === 'open');
  if (s.sterren === 3 && baasOk) {
    s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: 3 });
  } else if (s.tick >= s.limiet || leeg) {
    if (s.sterren >= 1 && baasOk) { s.status = 'gehaald'; events.push({ type: 'gehaald', sterren: s.sterren }); }
    else { s.status = 'tijd_om'; events.push({ type: 'tijd_om' }); }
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
