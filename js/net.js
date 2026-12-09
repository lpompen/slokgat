// Samen spelen, netwerkdeel: PeerJS (van cdnjs, pas geladen als iemand samen wil spelen), wifi-ruimte en dierencode.
// De gastheer rekent de stad door; gasten sturen alleen hun stuur en krijgen pakketjes terug.
//
// Wifi-ruimte: een browser kan het wifi niet afzoeken. Toestellen achter hetzelfde wifi delen wel één internetadres,
// dus de ruimte-id is een hash van dat adres (opgevraagd bij ipify). De eerste die de ruimte claimt is gastheer,
// de rest vindt hem daar. Op school of een mobiele hotspot kan een vreemde hetzelfde adres hebben: daarom
// bevestigt de gast eerst ('Spel gevonden, meedoen?'). De dierencode blijft als reserve voor ander internet.
const PREFIX = 'slokgat-v1-';
const PREFIX_WIFI = 'slokgat-w1-';
const PEERJS = 'https://cdnjs.cloudflare.com/ajax/libs/peerjs/1.5.2/peerjs.min.js';
const QRJS = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
const IP_URL = 'https://api.ipify.org?format=json'; // alleen IPv4: IPv6-adressen verschillen per toestel
const LETTERS = 'ABCDEFGHIJKL';
const TERUG_MS = 2500, TERUG_MAX_MS = 60000; // gast: opnieuw verbinden na een onderbreking
export const DIEREN = [['🐶', 'hond'], ['🐱', 'kat'], ['🐰', 'konijn'], ['🦊', 'vos'], ['🐻', 'beer'], ['🐼', 'panda'],
  ['🐸', 'kikker'], ['🐵', 'aap'], ['🦁', 'leeuw'], ['🐯', 'tijger'], ['🐷', 'varken'], ['🐮', 'koe']];
export const MAX_SPELERS = 4;

export const codeDieren = (code) => [...code].map((c) => (DIEREN[LETTERS.indexOf(c)] || ['?'])[0]).join('');
export const codeVan = (dierNummers) => dierNummers.map((i) => LETTERS[i]).join('');
export const isCode = (c) => /^[A-L]{3}$/.test(c);

// FNV-1a: korte, vaste ruimte-id uit het internetadres (het adres zelf gaat niet naar de PeerJS-server).
export function ruimteVan(ip) {
  let h = 0x811c9dc5;
  for (const ch of `slokgat|${ip}`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}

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

async function haalRuimte() {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(IP_URL, { cache: 'no-store', signal: ctl.signal });
    const { ip } = await r.json();
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) ? ruimteVan(ip) : null;
  } catch { return null; } finally { clearTimeout(t); }
}

function mijnId() { // vaste speler-id per toestel, zodat de gastheer je na een onderbreking herkent
  try {
    let id = localStorage.getItem('slokgat-speler');
    if (!id) { id = Math.random().toString(36).slice(2, 10); localStorage.setItem('slokgat-speler', id); }
    return id;
  } catch { return Math.random().toString(36).slice(2, 10); }
}

const geldigStuur = (s) => (Array.isArray(s) && s.length === 2 && s.every(Number.isFinite) ? { dx: s[0], dy: s[1] } : null);

// cb: lobby(info, toon) · start(msg) · pakket(msg) · stuur(idx, stuur) · binnen(idx) · verder(ms) · status(tekst) · fout(tekst)
export function maakNet(cb) {
  const id = mijnId();
  let sessie = 0;                 // elke stop() maakt oude callbacks onschadelijk
  let peers = [], gastheer = false, code = '', wifi = '', hc = null, ik = 0, lobbySpelers = [];
  let doel = '', timer = 0, terugTot = 0, gezien = false, zoeker = null;
  const gasten = new Map();       // peer-id -> { conn, idx, id }
  const plekken = new Map();      // speler-id -> idx (blijft na een onderbreking)
  const instel = { modus: 'tegen', level: 1 };

  const spelers = () => [0, ...[...gasten.values()].map((g) => g.idx)].sort((a, b) => a - b);
  const info = () => ({ gastheer, code, wifi: !!wifi, ik, spelers: gastheer ? spelers() : lobbySpelers, ...instel });
  const veilig = (c, msg) => { if (c && c.open) { try { c.send(msg); } catch { /* verbinding weg */ } } };

  function stop() {
    sessie += 1; clearTimeout(timer);
    for (const p of peers) { try { p.destroy(); } catch { /* al weg */ } }
    peers = []; gasten.clear(); plekken.clear(); hc = null; gastheer = false; code = ''; wifi = ''; ik = 0; lobbySpelers = []; doel = '';
  }

  // ---- gastheer ----
  function lobbyNaarAllen(toon = false) {
    for (const g of gasten.values()) veilig(g.conn, { t: 'lobby', jij: g.idx, spelers: spelers(), ...instel, toon });
  }
  function vanGast(c, d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'hallo') {
      if (gasten.has(c.peer)) return;
      const sid = typeof d.id === 'string' ? d.id.slice(0, 16) : c.peer;
      for (const [p, g] of gasten) if (g.id === sid) gasten.delete(p); // oude, dode verbinding van dezelfde speler
      const bezet = new Set([...gasten.values()].map((g) => g.idx));
      const oud = plekken.get(sid);
      const idx = oud && !bezet.has(oud) ? oud : [1, 2, 3].find((i) => !bezet.has(i));
      if (!idx) { veilig(c, { t: 'vol' }); return; }
      gasten.set(c.peer, { conn: c, idx, id: sid }); plekken.set(sid, idx);
      lobbyNaarAllen(); cb.lobby(info(), false); cb.binnen(idx);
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
  function luister(p, s) {
    p.on('connection', (c) => {
      c.on('data', (d) => { if (sessie === s) vanGast(c, d); });
      c.on('close', () => { if (sessie === s) gastWeg(c); });
      c.on('error', () => { if (sessie === s) gastWeg(c); });
    });
    p.on('disconnected', () => { if (sessie === s) { try { p.reconnect(); } catch { /* later opnieuw */ } } });
  }

  // Maak een spel: altijd met dierencode, en met de wifi-ruimte erbij als die er is.
  async function maak(level = 1, ruimte = '') {
    stop();
    const s = sessie;
    try { await laad(PEERJS); } catch { cb.fout('Samen spelen lukt nu niet. Is er internet?'); return; }
    if (s !== sessie) return;
    gastheer = true; ik = 0; instel.level = level;
    const claimCode = (probeer) => {
      code = Array.from({ length: 3 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
      const p = new window.Peer(PREFIX + code); peers.push(p); luister(p, s);
      p.on('open', () => { if (sessie === s) cb.lobby(info(), true); });
      p.on('error', (e) => {
        if (sessie !== s || e.type === 'peer-unavailable') return;
        if (e.type === 'unavailable-id' && probeer < 4) { peers = peers.filter((q) => q !== p); claimCode(probeer + 1); return; }
        cb.fout(`Spel maken mislukt (${e.type}). Is er internet?`);
      });
    };
    claimCode(0);
    if (ruimte) {
      const p = new window.Peer(PREFIX_WIFI + ruimte); peers.push(p); luister(p, s);
      p.on('open', () => { if (sessie === s) { wifi = ruimte; cb.lobby(info(), false); } });
      p.on('error', (e) => { if (sessie === s && e.type === 'unavailable-id') cb.status('wifi-bezet'); }); // iemand anders was net eerder
    }
  }

  // ---- gast ----
  function verbind(naar, { stil = false } = {}) {
    const s = sessie;
    const p = new window.Peer(); peers.push(p);
    // Bij terugkomen: een poging naar een id die de seinserver nog kent maar die niet meer antwoordt, blijft
    // anders eeuwig hangen (geen open, geen fout). Na 6 s dus opnieuw.
    const hang = gezien ? setTimeout(() => { if (sessie === s && !(hc && hc.open)) kwijt('time-out'); }, 6000) : 0;
    p.on('open', () => {
      if (sessie !== s) return;
      const v = hc = p.connect(naar, { serialization: 'json', reliable: true });
      v.on('open', () => {
        clearTimeout(hang);
        if (sessie !== s) return;
        if (stil && zoeker) { clearTimeout(timer); const z = zoeker; zoeker = null; z('gevonden'); } else veilig(v, { t: 'hallo', id });
      });
      v.on('data', (d) => { if (sessie === s) vanGastheer(d); });
      v.on('close', () => { if (sessie === s) kwijt(); });
    });
    // Alleen fouten die de verbinding raken; een haperende seinserver terwijl de verbinding openstaat negeren we.
    p.on('error', (e) => { if (sessie === s && !(hc && hc.open && e.type !== 'peer-unavailable')) kwijt(e.type); });
  }
  // Verbinding weg of niet gelukt: na een eerdere lobby opnieuw proberen, anders melden.
  function kwijt(soort) {
    if (zoeker) { const z = zoeker; zoeker = null; stop(); z('leeg'); return; }
    if (!gezien || !doel) {
      const naar = doel; stop();
      cb.fout(soort === 'peer-unavailable' ? `Geen spel gevonden${naar.startsWith(PREFIX) ? ` met ${codeDieren(naar.slice(PREFIX.length))}` : ''}.` : 'De verbinding met de gastheer is weg.');
      return;
    }
    if (!terugTot) terugTot = Date.now() + TERUG_MAX_MS;
    if (Date.now() > terugTot) { stop(); cb.fout('De verbinding met de gastheer is weg.'); return; }
    cb.status('terug');
    for (const p of peers) { try { p.destroy(); } catch { /* al weg */ } }
    peers = []; hc = null; sessie += 1;
    clearTimeout(timer); timer = setTimeout(() => verbind(doel), TERUG_MS);
  }
  async function doeMee(naar, opties) {
    stop();
    const s = sessie;
    try { await laad(PEERJS); } catch { cb.fout('Samen spelen lukt nu niet. Is er internet?'); return; }
    if (s !== sessie) return;
    doel = naar; gezien = false; terugTot = 0;
    if (naar.startsWith(PREFIX)) code = naar.slice(PREFIX.length);
    timer = setTimeout(() => { if (sessie === s && !gezien) kwijt('peer-unavailable'); }, 12000);
    verbind(naar, opties);
  }
  function vanGastheer(d) {
    if (!d || typeof d !== 'object') return;
    if (d.t === 'lobby') {
      clearTimeout(timer); gezien = true; terugTot = 0;
      ik = d.jij | 0; lobbySpelers = Array.isArray(d.spelers) ? d.spelers : [];
      instel.modus = d.modus === 'samen' ? 'samen' : 'tegen'; instel.level = d.level | 0 || 1;
      cb.lobby(info(), !!d.toon);
    } else if (d.t === 'start') { ik = d.jij | 0; cb.start(d); }
    else if (d.t === 'S' && Array.isArray(d.g) && Array.isArray(d.r) && Array.isArray(d.m) && Array.isArray(d.o)) cb.pakket(d);
    else if (d.t === 'verder') cb.verder(Math.max(0, Math.min(10000, d.ms | 0)));
    else if (d.t === 'vol') { gezien = false; stop(); cb.fout('Dit spel zit al vol (4 spelers).'); }
  }

  // Zoek een spel op dit wifi. Uitkomst: { soort: 'gevonden' | 'leeg' | 'geen-wifi', ruimte }.
  // Bij 'gevonden' staat de verbinding al open; meld() doet dan echt mee.
  async function zoekWifi() {
    stop();
    const ruimte = await haalRuimte();
    if (!ruimte) return { soort: 'geen-wifi', ruimte: '' };
    try { await laad(PEERJS); } catch { return { soort: 'geen-wifi', ruimte }; }
    return new Promise((klaar) => {
      zoeker = (soort) => klaar({ soort, ruimte });
      doel = PREFIX_WIFI + ruimte; gezien = false; terugTot = 0;
      timer = setTimeout(() => kwijt('peer-unavailable'), 8000); // niemand op deze ruimte (of hij reageert niet)
      verbind(doel, { stil: true });
    });
  }
  function meld() { clearTimeout(timer); veilig(hc, { t: 'hallo', id }); timer = setTimeout(() => { if (!gezien) kwijt('peer-unavailable'); }, 8000); }

  // Terug in beeld (scherm was op slot): meteen opnieuw proberen als de verbinding weg is.
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => {
    if (document.hidden || gastheer || !doel || !gezien || (hc && hc.open)) return;
    clearTimeout(timer); sessie += 1; for (const p of peers) { try { p.destroy(); } catch { /* al weg */ } } peers = []; verbind(doel);
  });

  return {
    maak, doeMee, zoekWifi, meld, stop, info,
    get actief() { return peers.length > 0 || !!doel; },
    get gastheer() { return gastheer; },
    get ik() { return ik; },
    deelLink: () => `${location.href.split('#')[0]}#${code}`,
    doeMeeCode: (c) => doeMee(PREFIX + c),
    zetInstel(modus, level) { instel.modus = modus; instel.level = level; lobbyNaarAllen(); cb.lobby(info(), false); },
    naarLobby() { lobbyNaarAllen(true); cb.lobby(info(), true); },
    // Gastheer: nummer de gasten 1..n-1 opnieuw (na vertrek) en start iedereen. Geeft het aantal spelers terug.
    start() {
      [...gasten.values()].sort((a, b) => a.idx - b.idx).forEach((g, i) => { g.idx = i + 1; plekken.set(g.id, g.idx); });
      const n = gasten.size + 1;
      for (const g of gasten.values()) veilig(g.conn, { t: 'start', jij: g.idx, n, ...instel });
      return n;
    },
    zend(msg) { for (const g of gasten.values()) veilig(g.conn, msg); },
    zendAan(idx, msg) { for (const g of gasten.values()) if (g.idx === idx) veilig(g.conn, msg); },
    stuur(s) { veilig(hc, { t: 'stuur', s: s ? [Math.round(s.dx), Math.round(s.dy)] : null }); },
  };
}
