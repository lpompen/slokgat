// Schermen, HUD, levelkaart en instellingen. Alleen DOM; geen spellogica.
import { LEVELS, WERELDEN } from './levels.js';

const $ = (id) => document.getElementById(id);
import { KLEUREN, KLEUR_CSS } from './samen.js';
import { DIEREN } from './net.js';

const SCHERMEN = ['start', 'levels', 'spelen', 'pauze', 'gehaald', 'mislukt', 'instellingen', 'samen', 'uitslag'];
const MET_HUD = new Set(['spelen', 'pauze', 'gehaald', 'mislukt', 'uitslag']);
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
  const over = Math.max(0, Math.ceil(rest / 60));
  zet('tijd', over, (v) => {
    $('hud-tijd-waarde').textContent = `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
    $('hud-tijd').classList.toggle('krap', v <= 10);
  });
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

// ---- samen spelen ----
const stip = (i) => { const s = document.createElement('span'); s.className = 'stip'; s.style.color = KLEUR_CSS[i]; return s; };

// mp = null (alleen) of { modus }. Tegen elkaar: geen sterren; pauzeknop wordt Stop.
export function zetHudModus(mp) {
  $('hud-stand').hidden = !mp;
  $('hud').classList.toggle('mp', !!mp);
  $('hud-punten-blok').hidden = !!mp && mp.modus === 'tegen'; // eigen punten staan al in de stand
  $('hud-sterren').hidden = !!mp && mp.modus === 'tegen';
  $('knop-pauze').innerHTML = mp ? '<span aria-hidden="true">&#9632;</span> Stop' : '<span aria-hidden="true">&#10074;&#10074;</span> Pauze';
  cache.stand = null;
}

export function zetStand(gaten, ik) {
  zet('stand', gaten.map((g) => `${g.punten}${g.terug ? 'w' : ''}`).join() + '|' + ik, () => {
    const st = $('hud-stand'); st.textContent = '';
    for (const g of gaten) {
      const s = document.createElement('span'); s.className = 'speler' + (g.id === ik ? ' ik' : '');
      s.setAttribute('aria-label', `${KLEUREN[g.id]}${g.id === ik ? ' (jij)' : ''}: ${g.punten}`);
      s.append(stip(g.id), String(g.punten));
      if (g.terug) s.style.opacity = '.45';
      st.append(s);
    }
  });
}

export function toonSamenDeel(deel, bericht = '') {
  for (const d of ['zoek', 'gevonden', 'keuze', 'dieren', 'lobby']) $('samen-' + d).hidden = d !== deel;
  $('scherm-samen').dataset.deel = deel;
  $('samen-bericht').textContent = bericht;
}

export function bouwDierKnoppen(kies) {
  const bx = $('dier-knoppen');
  if (bx.childElementCount) return;
  DIEREN.forEach(([teken, naam], i) => {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = teken; b.setAttribute('aria-label', naam);
    b.addEventListener('click', () => kies(i));
    bx.append(b);
  });
}

export function zetGekozen(nummers) {
  $('dier-gekozen').querySelectorAll('span').forEach((s, i) => { s.textContent = nummers[i] === undefined ? '' : DIEREN[nummers[i]][0]; });
}

const UITLEG = {
  tegen: 'Wie het grootst is, slokt de ander op! Meeste punten als de tijd om is, wint.',
  samen: 'Haal samen de sterren. Jullie punten tellen bij elkaar op.',
};
export function zetLobby(info, codeTekst, maxLevel, magStarten) {
  $('samen-code').textContent = codeTekst;
  const lijst = $('samen-spelers'); lijst.textContent = '';
  for (const i of info.spelers) {
    const li = document.createElement('li');
    li.append(stip(i), ` ${KLEUREN[i]}${i === info.ik ? ' (jij)' : ''}`);
    lijst.append(li);
  }
  $('knop-tegen').setAttribute('aria-pressed', String(info.modus === 'tegen'));
  $('knop-met').setAttribute('aria-pressed', String(info.modus === 'samen'));
  $('samen-uitleg').textContent = UITLEG[info.modus];
  $('samen-level-nr').textContent = info.level;
  for (const id of ['knop-tegen', 'knop-met', 'knop-level-min', 'knop-level-plus']) $(id).disabled = !info.gastheer;
  if (info.gastheer) { $('knop-level-min').disabled = info.level <= 1; $('knop-level-plus').disabled = info.level >= maxLevel; }
  $('knop-samen-start').hidden = !info.gastheer;
  $('knop-samen-start').disabled = !magStarten;
}

// rijen = [{id, naam, punten}] (hoogste eerst); sterren = null bij tegen elkaar.
export function zetUitslag({ kop, sterren, rijen, ik, gastheer, volgende }) {
  $('uitslag-kop').textContent = kop;
  $('uitslag-sterren').hidden = sterren === null;
  $('uitslag-sterren').querySelectorAll('.ster').forEach((s, i) => s.classList.toggle('aan', i < (sterren || 0)));
  const ol = $('uitslag-lijst'); ol.textContent = '';
  for (const r of rijen) {
    const li = document.createElement('li');
    li.append(stip(r.id), ` ${r.naam}${r.id === ik ? ' (jij)' : ''}: ${r.punten}`);
    ol.append(li);
  }
  $('uitslag-gastheer').hidden = !gastheer;
  $('knop-uitslag-verder').hidden = !volgende;
  $('uitslag-wacht').hidden = gastheer;
}
