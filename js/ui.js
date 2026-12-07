// Schermen, HUD, levelkaart en instellingen. Alleen DOM; geen spellogica.
import { LEVELS, WERELDEN } from './levels.js';

const $ = (id) => document.getElementById(id);
const SCHERMEN = ['start', 'levels', 'spelen', 'pauze', 'gehaald', 'mislukt', 'instellingen'];
const MET_HUD = new Set(['spelen', 'pauze', 'gehaald', 'mislukt']);
let meldTimer = null;
const cache = {};
const zet = (sleutel, waarde, doe) => { if (cache[sleutel] !== waarde) { cache[sleutel] = waarde; doe(waarde); } };

export function toonScherm(naam) {
  for (const n of SCHERMEN) $('scherm-' + n).hidden = n !== naam;
  $('hud').hidden = !MET_HUD.has(naam);
}

export function melding(tekst) {
  const m = $('melding');
  m.textContent = tekst; m.hidden = false;
  clearTimeout(meldTimer);
  meldTimer = setTimeout(() => { m.hidden = true; }, 3500);
}

// Vernieuwt alleen wat veranderd is.
export function zetHud(staat) {
  zet('punten', staat.punten, (v) => { $('hud-punten').textContent = v; });
  zet('trap', staat.trap, (v) => $('hud-groeimeter').querySelectorAll('.seg').forEach((s, i) => s.classList.toggle('aan', i <= v)));
  const sterren = $('hud-sterren').querySelectorAll('.ster');
  zet('drempels', staat.drempels.join(), () => sterren.forEach((s, i) => { s.querySelector('.drempel').textContent = staat.drempels[i]; }));
  zet('sterren', staat.sterren, (v) => sterren.forEach((s, i) => s.classList.toggle('aan', i < v)));
  const rest = staat.limiet - staat.tick;
  const sec = rest > 0 && rest <= 600 ? Math.ceil(rest / 60) : 0;
  zet('klok', sec, (v) => { $('hud-klok').hidden = !v; if (v) $('hud-klok').textContent = v; });
  const baas = staat.baasId === null ? null : staat.objecten.find((o) => o.id === staat.baasId);
  const tekst = baas && baas.status === 'open' ? (staat.trap >= 4 ? `Slok de ${baas.naam} op!` : `Baas: ${baas.naam} (groei eerst!)`) : '';
  zet('baas', tekst, (v) => { $('hud-baas').hidden = !v; $('hud-baas').textContent = v; });
}

export function klokTik() {
  const k = $('hud-klok');
  k.classList.remove('tik'); void k.offsetWidth; k.classList.add('tik');
}

export function zetGeluidTekst(aan) {
  $('geluid-tekst').textContent = aan ? 'Geluid aan' : 'Geluid uit';
  $('knop-geluid').setAttribute('aria-pressed', String(aan));
}

export function zetInstellingenVelden(rec, rustig) {
  $('inst-geluid').checked = rec.geluid;
  $('inst-rustig').checked = rustig;
}

export function zetGehaald(sterren, tekst, laatsteLevel) {
  $('gehaald-sterren').querySelectorAll('.ster').forEach((s, i) => s.classList.toggle('aan', i < sterren));
  $('gehaald-tekst').textContent = tekst;
  $('knop-volgende').innerHTML = laatsteLevel
    ? '<span aria-hidden="true">&#9776;</span> Levels' : '<span aria-hidden="true">&#9654;</span> Volgende';
}

export function zetMislukt(reden) {
  $('mislukt-kop').textContent = 'Probeer nog eens';
  $('mislukt-tekst').textContent = reden;
}

// 4 wijken x 5 levels; slot = disabled. alles = ?dev (alle levels open).
export function bouwLevelKaart(rec, alles, kies) {
  const kaart = $('levels-kaart');
  kaart.textContent = '';
  for (const w of WERELDEN) {
    const wereld = document.createElement('div'); wereld.className = 'wereld';
    const kop = document.createElement('h3'); kop.textContent = w.naam;
    const pad = document.createElement('div'); pad.className = 'pad';
    for (const l of LEVELS.filter((x) => x.welt === w.welt)) {
      const open = alles || l.id <= rec.hoogsteLevel;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'rondje'; b.disabled = !open;
      b.setAttribute('aria-label', open ? `Level ${l.id}${l.baasId ? ', baas' : ''}` : `Level ${l.id}, op slot`);
      const nr = document.createElement('span'); nr.textContent = open ? l.id : '\u{1F512}';
      b.append(nr);
      const n = rec.sterren[l.id] || 0;
      if (open) {
        const st = document.createElement('span'); st.className = 'sterren';
        st.textContent = '★'.repeat(n) + '☆'.repeat(3 - n); b.append(st);
      }
      if (l.baasId !== null) { const bi = document.createElement('span'); bi.className = 'baas-icoon'; bi.textContent = 'BAAS'; b.append(bi); }
      if (open) b.addEventListener('click', () => kies(l.id));
      pad.append(b);
    }
    wereld.append(kop, pad); kaart.append(wereld);
  }
}
