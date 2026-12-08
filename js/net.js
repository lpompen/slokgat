// Samen spelen, netwerkdeel: PeerJS (van cdnjs, pas geladen als iemand samen wil spelen) en de dierencode.
// De gastheer rekent de stad door; gasten sturen alleen hun stuur en krijgen pakketjes terug.
const PREFIX = 'slokgat-v1-';
const PEERJS = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.2/peerjs.min.js';
const QRJS = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
const LETTERS = 'ABCDEFGHIJKL';
export const DIEREN = [['🐶', 'hond'], ['🐱', 'kat'], ['🐰', 'konijn'], ['🦊', 'vos'], ['🐻', 'beer'], ['🐼', 'panda'],
  ['🐸', 'kikker'], ['🐵', 'aap'], ['🦁', 'leeuw'], ['🐯', 'tijger'], ['🐷', 'varken'], ['🐮', 'koe']];
export const MAX_SPELERS = 4;

export const codeDieren = (code) => [...code].map((c) => (DIEREN[LETTERS.indexOf(c)] || ['?'])[0]).join('');
export const codeVan = (dierNummers) => dierNummers.map((i) => LETTERS[i]).join('');
export const isCode = (c) => /^[A-L]{3}$/.test(c);

const geladen = new Map();
function laad(url) {
  if (!geladen.has(url)) {
    geladen.set(url, new Promise((ok, mis) => {
      const s = document.createElement('script');
      s.src = url; s.crossOrigin = 'anonymous';
      s.onload = ok; s.onerror = () => { geladen.delete(url); s.remove(); mis(new Error('laden mislukt')); };
      document.head.append(s);
    }));
  }
  return geladen.get(url);
}
export const laadQr = () => laad(QRJS);

const geldigStuur = (s) => (Array.isArray(s) && s.length === 2 && s.every(Number.isFinite) ? { dx: s[0], dy: s[1] } : null);

// cb: lobby(info, toon) · start(msg) · pakket(msg) · stuur(idx, stuur) · fout(tekst)
export function maakNet(cb) {
  let peer = null, gastheer = false, code = '', hc = null, ik = 0, timer = 0, lobbySpelers = [];
  const gasten = new Map(); // peer-id -> { conn, idx }
  const instel = { modus: 'tegen', level: 1 };

  const spelers = () => [0, ...[...gasten.values()].map((g) => g.idx)].sort((a, b) => a - b);
  const info = () => ({ gastheer, code, ik, spelers: gastheer ? spelers() : lobbySpelers, ...instel });
  const veilig = (c, msg) => { if (c && c.open) { try { c.send(msg); } catch { /* verbinding weg */ } } };

  function stop() {
    clearTimeout(timer);
    const p = peer; peer = null;
    if (p) { try { p.destroy(); } catch { /* al weg */ } }
    gasten.clear(); hc = null; gastheer = false; code = ''; ik = 0; lobbySpelers = [];
  }

  function lobbyNaarAllen(toon = false) {
    for (const g of gasten.values()) veilig(g.conn, { t: 'lobby', jij: g.idx, spelers: spelers(), ...instel, toon });
  }

  function vanGast(c, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'hallo') {
      if (gasten.has(c.peer)) return;
      const bezet = new Set([...gasten.values()].map((g) => g.idx));
      const vrij = [1, 2, 3].find((i) => !bezet.has(i));
      if (!vrij) { veilig(c, { t: 'vol' }); return; }
      gasten.set(c.peer, { conn: c, idx: vrij });
      lobbyNaarAllen(); cb.lobby(info(), false);
    } else if (d.t === 'stuur') {
      const g = gasten.get(c.peer);
      if (g) cb.stuur(g.idx, geldigStuur(d.s));
    }
  }
  function gastWeg(c) {
    const g = gasten.get(c.peer);
    if (!g) return;
    gasten.delete(c.peer);
    cb.stuur(g.idx, null);
    lobbyNaarAllen(); cb.lobby(info(), false);
  }

  async function maak(level = 1, probeer = 0) {
    stop();
    try { await laad(PEERJS); } catch { cb.fout('Samen spelen lukt nu niet. Is er internet?'); return; }
    gastheer = true; ik = 0; instel.level = level;
    code = Array.from({ length: 3 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
    const p = peer = new window.Peer(PREFIX + code);
    p.on('open', () => { if (peer === p) cb.lobby(info(), true); });
    p.on('connection', (c) => {
      c.on('data', (d) => { if (peer === p) vanGast(c, d); });
      c.on('close', () => { if (peer === p) gastWeg(c); });
      c.on('error', () => { if (peer === p) gastWeg(c); });
    });
    p.on('error', (e) => {
      if (peer !== p) return;
      if (e.type === 'unavailable-id' && probeer < 4) { maak(level, probeer + 1); return; }
      if (e.type === 'peer-unavailable') return;
      cb.fout(`Spel maken mislukt (${e.type}). Is er internet?`);
    });
    p.on('disconnected', () => { if (peer === p) { try { p.reconnect(); } catch { /* later opnieuw */ } } });
  }

  async function doeMee(c) {
    stop();
    try { await laad(PEERJS); } catch { cb.fout('Samen spelen lukt nu niet. Is er internet?'); return; }
    code = c;
    const nietGevonden = `Geen spel gevonden met ${codeDieren(c)}. Kloppen de dieren?`;
    const p = peer = new window.Peer();
    const mislukt = (tekst) => { if (peer !== p) return; stop(); cb.fout(tekst); };
    timer = setTimeout(() => mislukt(nietGevonden), 12000);
    p.on('open', () => {
      if (peer !== p) return;
      const v = hc = p.connect(PREFIX + c, { serialization: 'json', reliable: true });
      v.on('open', () => veilig(v, { t: 'hallo' }));
      v.on('data', (d) => { if (peer === p) vanGastheer(d); });
      v.on('close', () => mislukt('De verbinding met de gastheer is weg.'));
    });
    p.on('error', (e) => mislukt(e.type === 'peer-unavailable' ? nietGevonden : `Verbinden mislukt (${e.type}).`));
  }

  function vanGastheer(d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'lobby') {
      clearTimeout(timer);
      ik = d.jij | 0; lobbySpelers = Array.isArray(d.spelers) ? d.spelers : [];
      instel.modus = d.modus === 'samen' ? 'samen' : 'tegen'; instel.level = d.level | 0 || 1;
      cb.lobby(info(), !!d.toon);
    } else if (d.t === 'start') { ik = d.jij | 0; cb.start(d); }
    else if (d.t === 'S' && Array.isArray(d.g) && Array.isArray(d.r) && Array.isArray(d.m) && Array.isArray(d.o)) cb.pakket(d);
    else if (d.t === 'vol') { stop(); cb.fout('Dit spel zit al vol (4 spelers).'); }
  }

  return {
    maak, doeMee, stop, info,
    get actief() { return peer !== null; },
    get gastheer() { return gastheer; },
    get ik() { return ik; },
    deelLink: () => `${location.href.split('#')[0]}#${code}`,
    zetInstel(modus, level) { instel.modus = modus; instel.level = level; lobbyNaarAllen(); cb.lobby(info(), false); },
    naarLobby() { lobbyNaarAllen(true); cb.lobby(info(), true); },
    // Gastheer: nummer de gasten 1..n-1 opnieuw (na vertrek) en start iedereen. Geeft het aantal spelers terug.
    start() {
      [...gasten.values()].sort((a, b) => a.idx - b.idx).forEach((g, i) => { g.idx = i + 1; });
      const n = gasten.size + 1;
      for (const g of gasten.values()) veilig(g.conn, { t: 'start', jij: g.idx, n, ...instel });
      return n;
    },
    zend(msg) { for (const g of gasten.values()) veilig(g.conn, msg); },
    stuur(s) { veilig(hc, { t: 'stuur', s: s ? [Math.round(s.dx), Math.round(s.dy)] : null }); },
  };
}
