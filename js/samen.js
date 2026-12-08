// Samen spelen, puur deel: de gastheer pakt zijn staat in voor de gasten, een gast zet hem terug.
// Geen DOM en geen netwerk, zodat het in node te testen is.
import { TRAPPEN } from './sim.js';

export const KLEUREN = ['Oranje', 'Blauw', 'Geel', 'Wit'];
export const KLEUR_CSS = ['#ff6a2a', '#3a9cff', '#ffd21a', '#f2f4ff'];
const r2 = (v) => Math.round(v * 100) / 100;

// `gezien` = Set van object-ids waarvan het opslokken al verstuurd is (wordt bijgewerkt).
export function pak(s, gezien, events) {
  const weg = [];
  for (const o of s.objecten) if (o.status !== 'open' && !gezien.has(o.id)) { gezien.add(o.id); weg.push(o.id); }
  return {
    t: 'S', k: s.tick, st: s.status, ster: s.sterren, p: s.punten,
    g: s.gaten.map((g) => [r2(g.x), r2(g.y), g.trap, g.punten, g.terug, g.schild]),
    r: s.rivalen.map((r) => [r2(r.x), r2(r.y), r.trap, r.status === 'open' ? 1 : 0]),
    m: s.objecten.filter((o) => o.pad && o.status === 'open').map((o) => [o.id, r2(o.x), r2(o.y)]),
    o: weg, e: events,
  };
}

const getal = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

// Zet een pakket van de gastheer op de eigen staat (gebouwd met nieuweStaatSamen voor hetzelfde level).
export function pasToe(s, d) {
  const n = { ...s, tick: d.k | 0, status: String(d.st), sterren: d.ster | 0, punten: d.p | 0 };
  n.gaten = s.gaten.map((g, i) => {
    const a = d.g[i]; if (!a) return g;
    const trap = getal(a[2], 0, TRAPPEN.length - 1) | 0;
    return { ...g, x: +a[0], y: +a[1], trap, punten: a[3] | 0, terug: a[4] | 0, schild: a[5] | 0, straal: TRAPPEN[trap].straal };
  });
  n.rivalen = s.rivalen.map((r, i) => {
    const a = d.r[i]; if (!a) return r;
    const trap = getal(a[2], 0, TRAPPEN.length - 1) | 0;
    return { ...r, x: +a[0], y: +a[1], trap, straal: TRAPPEN[trap].straal, status: a[3] ? 'open' : 'opgeslokt' };
  });
  const plek = new Map(s.objecten.map((o, i) => [o.id, i]));
  n.objecten = [...s.objecten];
  const wijzig = (id, f) => { const i = plek.get(id); if (i !== undefined) n.objecten[i] = { ...n.objecten[i], ...f }; };
  for (const [id, x, y] of d.m) wijzig(id, { x: +x, y: +y });
  for (const id of d.o) wijzig(id, { status: 'opgeslokt' });
  return n;
}

// Staat zoals de weergave en de HUD hem willen zien vanaf toestel `ik`.
export function beeldStaat(s, ik) {
  const g = s.gaten[ik] || s.gaten[0];
  return {
    ...s, gat: g, trap: g.trap,
    punten: s.modus === 'tegen' ? g.punten : s.punten,
    status: s.status === 'spelen' && g.terug > 0 ? 'opgeslokt' : s.status,
    anderen: s.gaten.filter((a) => a.id !== g.id),
  };
}

// Uitslag: hoogste punten eerst.
export function stand(s) {
  return s.gaten.map((g) => ({ id: g.id, naam: KLEUREN[g.id], punten: g.punten })).sort((a, b) => b.punten - a.punten || a.id - b.id);
}
