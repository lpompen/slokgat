// Slokgat: 20 levels in 4 wijken van 32 × 24 we (x naar rechts, y naar beneden, vanaf linksboven).
// Elk level is een stad: straten met kruispunten (auto's geparkeerd op de rijbaan, rijen pionnen op de stoep,
// brandkranen op de hoeken), daartussen blokken met huizen, pleinen, parkeerplaatsen en busremises.
// plaats() laat vervallen wat te dicht op iets eerders staat, dus de volgorde in een level is de voorrang:
// baas en gevaren eerst, dan de eigen onderdelen, dan de blokken, dan de straten.

const STRAAL = { pion: 0.25, brandkraan: 0.30, auto: 0.45, bus: 0.70, huis: 1.10, bom: 0.35, stekelbal: 0.30, patrouille: 0.50, baas: 2.00 };
const PUNTEN = { pion: 1, brandkraan: 2, auto: 3, bus: 5, huis: 8, baas: 30 };
const GEVAAR = new Set(['bom', 'stekelbal', 'patrouille']);
const B = 32, H = 24;
const r2 = (v) => Math.round(v * 100) / 100;
const afst = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const WERELDEN = [
  { welt: 1, naam: 'Havenwijk', hemel: '#2a1b3d', straat: '#3b3644', accent: '#ff7a1a' },
  { welt: 2, naam: 'Oude Stad', hemel: '#3b1f33', straat: '#47393b', accent: '#ff9a3c' },
  { welt: 3, naam: 'Industriewijk', hemel: '#35211b', straat: '#3c3b3d', accent: '#ff5a1f' },
  { welt: 4, naam: 'Villapark', hemel: '#251f42', straat: '#3e3a4a', accent: '#ffb347' },
];

// ---- bouwstenen ----
const rij = (soort, x0, y0, x1, y1, n) => Array.from({ length: n }, (_, i) => {
  const t = n === 1 ? 0.5 : i / (n - 1);
  return { soort, x: r2(x0 + (x1 - x0) * t), y: r2(y0 + (y1 - y0) * t) };
});
const ring = (soort, cx, cy, r, n, fase = 0) => Array.from({ length: n }, (_, i) => {
  const a = fase + (i / n) * Math.PI * 2;
  return { soort, x: r2(cx + Math.cos(a) * r), y: r2(cy + Math.sin(a) * r) };
});
const rijdt = (soort, pad, snelheid, minTrap) => ({
  soort, x: pad[0][0], y: pad[0][1], pad: pad.map(([x, y]) => ({ x, y })), snelheid,
  ...(minTrap ? { minTrap } : {}),
});
// Startplein: binnenring auto's en buitenring bussen. Wie meteen opslokt, is in een paar seconden trap 3
// en dus groter dan een rivaal die net begint; zo kun je de rivalen eerst zelf opjagen.
const startplein = (x, y) => [...ring('auto', x, y, 2.0, 8), ...ring('bus', x, y, 3.6, 8, Math.PI / 8)];
const gevaar = (soort, x, y, minTrap) => ({ soort, x, y, minTrap });
const baas = (naam, x, y) => ({ soort: 'baas', x, y, naam });

// Rooster dat in een rechthoek gecentreerd wordt, met een maximum aantal kolommen en rijen.
function vulRaster(soort, [x0, x1, y0, y1], stap, maxK, maxR) {
  const r = STRAAL[soort];
  const k = Math.max(0, Math.min(maxK, Math.floor((x1 - x0 - 2 * r) / stap) + 1));
  const n = Math.max(0, Math.min(maxR, Math.floor((y1 - y0 - 2 * r) / stap) + 1));
  const cx = (x0 + x1) / 2 - ((k - 1) * stap) / 2, cy = (y0 + y1) / 2 - ((n - 1) * stap) / 2;
  const uit = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < k; i++) uit.push({ soort, x: r2(cx + i * stap), y: r2(cy + j * stap) });
  return uit;
}

// Blokken tussen de straten, rij voor rij van linksboven; plan = één letter per blok:
// H huizen · M twee huizen met een rij pionnen · P plein met pionnen · K brandkranen · A parkeerplaats
// B busremise · . leeg (plein voor rivalen of de baas)
function blokken(h, v, plan) {
  const xs = [0, ...v, B], ys = [0, ...h, H];
  const uit = [];
  let i = 0;
  for (let yj = 0; yj < ys.length - 1; yj++) for (let xi = 0; xi < xs.length - 1; xi++) {
    const rect = [
      xs[xi] === 0 ? 0.6 : xs[xi] + 2.0, xs[xi + 1] === B ? B - 0.6 : xs[xi + 1] - 2.0,
      ys[yj] === 0 ? 0.6 : ys[yj] + 2.0, ys[yj + 1] === H ? H - 0.6 : ys[yj + 1] - 2.0,
    ];
    const c = plan[i++] ?? '.';
    if (c === 'H') uit.push(...vulRaster('huis', rect, 3.0, 3, 2));
    if (c === 'M') {
      const [x0, x1, y0, y1] = rect, my = (y0 + y1) / 2;
      uit.push(...vulRaster('huis', [x0, x1, y0, my + 0.4], 3.0, 2, 1));
      uit.push(...vulRaster('pion', [x0, x1, my + 0.6, y1], 0.8, 6, 1));
    }
    if (c === 'P') uit.push(...vulRaster('pion', rect, 1.1, 5, 3));
    if (c === 'K') uit.push(...vulRaster('brandkraan', rect, 1.6, 4, 2));
    if (c === 'A') uit.push(...vulRaster('auto', rect, 1.3, 4, 2));
    if (c === 'B') uit.push(...vulRaster('bus', rect, 1.8, 3, 1));
  }
  return uit;
}

// Straten: rijbaan 2 we breed rond de middellijn, auto's geparkeerd op één rijstrook, op de stoep een rij
// pionnen midden in elk straatdeel en brandkranen bij de hoeken. De andere rijstrook is vrij voor verkeer.
function straten({ h = [], v = [], auto = 0, pion = 0, kraan = false }) {
  const delen = (kruis, max) => {
    const g = [0, ...kruis, max];
    return g.slice(1).map((b, i) => [g[i] === 0 ? 0.8 : g[i] + 1.6, b === max ? max - 0.8 : b - 1.6]);
  };
  const uit = [];
  for (const y of h) for (const [a, b] of delen(v, B)) {
    if (auto) for (let x = a + 0.7; x <= b - 0.7; x += auto) uit.push({ soort: 'auto', x: r2(x), y: r2(y + 0.55) });
    if (pion) { const m = (a + b) / 2, d = ((pion - 1) * 0.75) / 2; uit.push(...rij('pion', m - d, y - 1.6, m + d, y - 1.6, pion)); }
    if (kraan) uit.push({ soort: 'brandkraan', x: r2(a + 0.4), y: r2(y + 1.7) }, { soort: 'brandkraan', x: r2(b - 0.4), y: r2(y - 1.7) });
  }
  for (const x of v) for (const [a, b] of delen(h, H)) {
    if (auto) for (let y = a + 0.7; y <= b - 0.7; y += auto) uit.push({ soort: 'auto', x: r2(x + 0.55), y: r2(y) });
    if (pion) { const m = (a + b) / 2, d = ((pion - 1) * 0.75) / 2; uit.push(...rij('pion', x - 1.6, m - d, x - 1.6, m + d, pion)); }
    if (kraan) uit.push({ soort: 'brandkraan', x: r2(x + 1.7), y: r2(a + 0.4) }, { soort: 'brandkraan', x: r2(x - 1.7), y: r2(b - 0.4) });
  }
  return uit;
}

// Laat vallen wat buiten het veld, te dicht op de start, op een rivaal of op een eerder statisch object staat.
function plaats(lijst, start, rivalen) {
  const gekozen = [];
  for (const o of lijst) {
    const r = STRAAL[o.soort];
    if (o.x - r < 0 || o.x + r > B || o.y - r < 0 || o.y + r > H) continue;
    if (afst(o, start) < 1.6) continue;
    if (rivalen.some((rv) => afst(o, rv) < 2.1)) continue;
    if (!o.pad && gekozen.some((p) => !p.pad && afst(p, o) < r + STRAAL[p.soort] + 0.15)) continue;
    gekozen.push(o);
  }
  return gekozen.map((o, i) => ({ id: i + 1, ...o }));
}

// Meer tegenstanders (wens gebruiker 09-12): wijk 1-2 minstens 3 rivalen, wijk 3-4 vier. Extra rivalen komen op de
// vrije plek die het verst van de start en van de andere rivalen ligt. Ze eten mee, dus de sterren zakken per extra rivaal.
const STER_KORTING = 0.15;
const RIVAAL_PLEKKEN = [[3, 3], [29, 3], [3, 21], [29, 21], [16, 3], [16, 21], [3, 12], [29, 12]];
function vulRivalen(rivalen, st, id) {
  const doel = id > 10 ? 4 : 3, trap = 0; // extra rivalen beginnen even klein als de speler
  const uit = [...rivalen];
  while (uit.length < doel) {
    let best = null, bestD = -1;
    for (const [x, y] of RIVAAL_PLEKKEN) {
      const p = { x, y };
      if (afst(p, st) < 10) continue;
      const d = Math.min(afst(p, st), ...uit.map(([rx, ry]) => afst(p, { x: rx, y: ry })));
      if (d > bestD) { bestD = d; best = [x, y, trap]; }
    }
    if (!best) break;
    uit.push(best);
  }
  return uit;
}

// Sterren: s1 ruim haalbaar, s3 vraagt bijna alles wat de rivalen laten liggen (max 60 % van het totaal).
// Op een baas-level telt een ster pas met de baas op, dus s1 = 100 (trap 4 = 70 punten plus de baas).
function level(id, naam, { tijd, start, rivalen = [], stad, plan, delen = [], f = [0.18, 0.34, 0.52] }) {
  // Balans na kindmodel (tests/kind.js): wijk 3 en 4 iets meer tijd en een lagere eerste ster.
  if (id > 10) { tijd = Math.min(90, tijd + 15); f = [Math.min(f[0], 0.13), f[1], f[2]]; }
  const st = { x: start[0], y: start[1] };
  const extra = vulRivalen(rivalen, st, id).length - rivalen.length;
  f = f.map((v) => v * (1 - STER_KORTING * extra));
  const rv = vulRivalen(rivalen, st, id).map(([x, y, trap], i) => ({ id: i + 1, x, y, trap }));
  const objecten = plaats([...delen.flat(), ...blokken(stad.h, stad.v, plan), ...straten(stad)], st, rv);
  const totaal = objecten.filter((o) => !GEVAAR.has(o.soort)).reduce((s, o) => s + PUNTEN[o.soort], 0);
  const b = objecten.find((o) => o.soort === 'baas');
  const sterren = f.map((v) => Math.round(v * totaal));
  sterren[2] = Math.min(sterren[2], Math.floor(0.6 * totaal));
  if (b) { sterren[0] = 100; sterren[1] = Math.max(sterren[1], 125); sterren[2] = Math.min(Math.max(sterren[2], sterren[1] + 15), Math.floor(0.6 * totaal)); }
  return {
    id, welt: Math.floor((id - 1) / 5) + 1, naam, tijd, zaad: 52000 + id * 977, start: st, sterren,
    baasId: b ? b.id : null, objecten, rivalen: rv,
  };
}

export const LEVELS = [
  // ---- Wijk 1 · Havenwijk: brede kades, veel pionnen, de eerste rivaal en de eerste baas ----
  level(1, 'De kade', {
    tijd: 90, start: [16, 12], stad: { h: [12], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: 'PHKH', f: [0.14, 0.30, 0.48],
    delen: [ring('pion', 16, 12, 2.2, 10, 0.3), rij('bus', 20, 17, 29, 17, 4)],
  }),
  level(2, 'Vissersstraat', {
    tijd: 90, start: [12, 8], stad: { h: [8, 16], v: [12], auto: 3.0, pion: 5, kraan: true },
    plan: 'PMHKAH', f: [0.15, 0.31, 0.49],
    delen: [ring('pion', 12, 8, 2.0, 8), ring('brandkraan', 12, 8, 3.2, 6, 0.5)],
  }),
  level(3, 'Het veer', {
    tijd: 85, start: [10, 12], rivalen: [[28, 21, 1]], stad: { h: [12], v: [10, 22], auto: 3.0, pion: 5, kraan: true },
    plan: 'PHM.K.', f: [0.16, 0.32, 0.50],
    delen: [ring('pion', 10, 12, 2.1, 9), rij('bus', 13, 15, 19, 15, 3)],
  }),
  level(4, 'Lichtbaken', {
    tijd: 85, start: [10, 8], rivalen: [[28, 20, 1]], stad: { h: [8, 16], v: [10, 22], auto: 3.6, pion: 4, kraan: true },
    plan: 'PHM.AH.B.', f: [0.17, 0.33, 0.51],
    delen: [
      gevaar('bom', 16, 12, 1), gevaar('stekelbal', 4, 20, 2), gevaar('bom', 27, 4, 2),
      startplein(10, 8),
    ],
  }),
  level(5, 'Tank op de pier', {
    tijd: 90, start: [8, 6], rivalen: [[28, 3, 1]], stad: { h: [6], v: [8, 24], auto: 3.0, pion: 6, kraan: true },
    plan: 'PK.HHK', f: [0, 0.40, 0.56],
    delen: [
      baas('Tank', 16, 17), gevaar('bom', 16, 12.5, 2), gevaar('stekelbal', 3, 20, 3),
      rijdt('patrouille', [[2, 5.45], [30, 5.45]], 1.2, 2),
      startplein(8, 6), rij('bus', 11, 10.5, 21, 10.5, 5),
    ],
  }),

  // ---- Wijk 2 · Oude Stad: smalle straten, pleinen, twee rivalen ----
  level(6, 'Marktplein', {
    tijd: 80, start: [16, 12], rivalen: [[3, 3, 1]], stad: { h: [12], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: '.HPH', f: [0.15, 0.32, 0.50],
    delen: [
      gevaar('bom', 8, 18, 2), gevaar('stekelbal', 24, 6, 2),
      ring('pion', 16, 12, 2.2, 10), ring('brandkraan', 16, 12, 3.4, 8, 0.4),
    ],
  }),
  level(7, 'Klokkensteeg', {
    tijd: 80, start: [11, 7], rivalen: [[28, 21, 1]], stad: { h: [7, 17], v: [11, 21], auto: 3.6, pion: 4, kraan: true },
    plan: 'PMH.HA...', f: [0.18, 0.34, 0.53],
    delen: [
      gevaar('bom', 16, 12, 2), gevaar('stekelbal', 5, 12, 2),
      rijdt('auto', [[1, 6.45], [31, 6.45]], 1.5),
      startplein(11, 7),
    ],
  }),
  level(8, 'Grachtenbrug', {
    tijd: 75, start: [8, 12], rivalen: [[28, 20, 1]], stad: { h: [12], v: [8, 16, 24], auto: 3.0, pion: 5, kraan: true },
    plan: 'PHK.MAH.', f: [0.19, 0.35, 0.53],
    delen: [
      gevaar('stekelbal', 12, 6, 1), gevaar('bom', 20, 18, 3),
      rijdt('patrouille', [[16.55, 1], [16.55, 23]], 1.3, 2),
      startplein(8, 12),
    ],
  }),
  level(9, 'Torenwijk', {
    tijd: 75, start: [16, 8], rivalen: [[4, 20, 1], [28, 20, 1]], stad: { h: [8, 16], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: 'PPHH..', f: [0.17, 0.35, 0.54],
    delen: [
      gevaar('bom', 8, 12, 2), gevaar('bom', 24, 12, 2), gevaar('stekelbal', 16, 21, 3),
      rijdt('auto', [[1, 15.45], [31, 15.45]], 1.6),
      startplein(16, 8),
    ],
  }),
  level(10, 'Robot op het plein', {
    tijd: 90, start: [8, 6], rivalen: [[28, 3, 1]], stad: { h: [6, 18], v: [8, 24], auto: 3.6, pion: 5, kraan: true },
    plan: 'PH.H.H.HK', f: [0, 0.40, 0.57],
    delen: [
      baas('Robot', 16, 12), gevaar('bom', 4, 12, 2), gevaar('stekelbal', 28, 12, 3),
      rijdt('patrouille', [[1, 17.45], [31, 17.45]], 1.3, 3),
      startplein(8, 6),
    ],
  }),

  // ---- Wijk 3 · Industriewijk: loodsen, busremises, patrouilles, drie rivalen ----
  level(11, 'Loodsen', {
    tijd: 75, start: [11, 12], rivalen: [[27, 20, 1]], stad: { h: [12], v: [11, 21], auto: 3.0, pion: 5, kraan: true },
    plan: 'PB.AH.', f: [0.20, 0.36, 0.54],
    delen: [
      gevaar('bom', 16, 6, 2), gevaar('stekelbal', 16, 18, 2),
      rijdt('patrouille', [[21.55, 1], [21.55, 23]], 1.4, 2),
      startplein(11, 12),
    ],
  }),
  level(12, 'Schoorsteenlaan', {
    tijd: 70, start: [16, 6], rivalen: [[4, 21, 1], [28, 21, 1]], stad: { h: [6, 18], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: 'P.BH..', f: [0.20, 0.36, 0.55],
    delen: [
      gevaar('bom', 8, 12, 2), gevaar('bom', 24, 12, 3), gevaar('stekelbal', 16, 21.5, 2),
      rijdt('auto', [[1, 17.45], [31, 17.45]], 1.6),
      startplein(16, 6),
    ],
  }),
  level(13, 'Rangeerterrein', {
    tijd: 70, start: [8, 8], rivalen: [[28, 4, 1], [4, 21, 1]], stad: { h: [8, 16], v: [8, 24], auto: 3.6, pion: 5, kraan: true },
    plan: 'P..HBH.HM', f: [0.20, 0.36, 0.55],
    delen: [
      gevaar('stekelbal', 16, 12, 2), gevaar('bom', 16, 21, 3), gevaar('bom', 28, 12, 2),
      rijdt('patrouille', [[1, 15.45], [31, 15.45]], 1.5, 3),
      startplein(8, 8),
    ],
  }),
  level(14, 'Gieterij', {
    tijd: 70, start: [8, 12], rivalen: [[28, 4, 1], [28, 20, 1]], stad: { h: [12], v: [8, 16, 24], auto: 3.0, pion: 5, kraan: true },
    plan: 'PHB.AH..', f: [0.21, 0.37, 0.56],
    delen: [
      gevaar('bom', 12, 6, 2), gevaar('stekelbal', 12, 18, 3), gevaar('bom', 4, 20, 2),
      rijdt('patrouille', [[16.55, 1], [16.55, 23]], 1.5, 2),
      startplein(8, 12),
    ],
  }),
  level(15, 'Hijskraan op de werf', {
    tijd: 85, start: [10, 7], rivalen: [[28, 3, 1]], stad: { h: [7], v: [10, 22], auto: 3.0, pion: 6, kraan: true },
    plan: 'PBH.HH', f: [0, 0.40, 0.57],
    delen: [
      baas('Hijskraan', 16, 16.5), gevaar('bom', 16, 11, 2), gevaar('stekelbal', 4, 12, 3), gevaar('bom', 28, 12, 3),
      rijdt('patrouille', [[1, 6.45], [31, 6.45]], 1.4, 3),
      startplein(10, 7),
    ],
  }),

  // ---- Wijk 4 · Villapark: villa's, lanen, grotere rivalen ----
  level(16, 'Lindelaan', {
    tijd: 70, start: [12, 12], rivalen: [[27, 4, 1], [27, 20, 1]], stad: { h: [12], v: [12, 20], auto: 3.0, pion: 6, kraan: true },
    plan: 'PH.MK.', f: [0.21, 0.37, 0.56],
    delen: [
      gevaar('bom', 16, 6, 2), gevaar('stekelbal', 16, 18, 2), gevaar('bom', 5, 20, 3),
      rijdt('auto', [[12.55, 1], [12.55, 23]], 1.6),
      startplein(12, 12),
    ],
  }),
  level(17, 'Vijverpark', {
    tijd: 70, start: [16, 8], rivalen: [[4, 21, 1], [28, 21, 1]], stad: { h: [8, 16], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: 'HPKH..', f: [0.21, 0.37, 0.57],
    delen: [
      gevaar('bom', 8, 12, 3), gevaar('stekelbal', 24, 12, 2),
      rijdt('patrouille', [[1, 15.45], [31, 15.45]], 1.6, 3),
      startplein(16, 8),
    ],
  }),
  level(18, 'Heuvelrand', {
    tijd: 65, start: [11, 6], rivalen: [[28, 3, 1], [4, 21, 1], [28, 21, 1]], stad: { h: [6, 18], v: [11, 21], auto: 3.6, pion: 4, kraan: true },
    plan: 'PH.HKH.H.', f: [0.22, 0.38, 0.57],
    delen: [
      gevaar('stekelbal', 16, 12, 2), gevaar('bom', 5, 12, 3), gevaar('bom', 26, 12, 2),
      rijdt('patrouille', [[1, 17.45], [31, 17.45]], 1.6, 3),
      startplein(11, 6),
    ],
  }),
  level(19, 'Tuinpoort', {
    tijd: 65, start: [8, 12], rivalen: [[28, 4, 1], [28, 20, 2]], stad: { h: [12], v: [8, 24], auto: 3.0, pion: 6, kraan: true },
    plan: 'PH..M.', f: [0.22, 0.38, 0.58],
    delen: [
      gevaar('bom', 16, 6, 3), gevaar('stekelbal', 16, 18, 2), gevaar('bom', 4, 4, 2),
      rijdt('patrouille', [[24.55, 1], [24.55, 23]], 1.6, 3),
      startplein(8, 12),
    ],
  }),
  level(20, 'Tank in het park', {
    tijd: 85, start: [16, 4], rivalen: [[28, 3, 1]], stad: { h: [8], v: [16], auto: 3.0, pion: 6, kraan: true },
    plan: 'P.', f: [0, 0.40, 0.58],
    delen: [
      baas('Tank', 16, 17), gevaar('bom', 8, 14, 3), gevaar('stekelbal', 24, 14, 3), gevaar('bom', 16, 12.5, 2),
      rijdt('patrouille', [[1, 7.45], [31, 7.45]], 1.5, 3),
      startplein(16, 4),
      vulRaster('huis', [0.6, 14, 10, 23.4], 3.0, 3, 3), vulRaster('huis', [18, 31.4, 10, 23.4], 3.0, 3, 3),
    ],
  }),
];

export function levelOp(id) {
  return LEVELS.find((l) => l.id === id) ?? null;
}
