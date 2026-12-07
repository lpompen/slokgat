// Opslag van het voortgangsrecord. Eén setItem op één sleutel is de atomaire schrijfvorm.
// shortcut: localStorage in plaats van bestandsvervanging, upgrade alleen bij native app of bestandsopslag.
const SLEUTEL = 'slokgat-v1';
const SCHEMA = 1;
const MAX_LEVEL = 20;

export function nieuweRecord() {
  return { schema: SCHEMA, hoogsteLevel: 1, sterren: {}, geluid: true, rustig: null };
}

const geldigLevel = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL;

export function laadRecord(opslag = globalThis.localStorage) {
  const rec = nieuweRecord();
  let ruw;
  try {
    const tekst = opslag.getItem(SLEUTEL);
    if (tekst == null) return rec;
    ruw = JSON.parse(tekst);
  } catch { return rec; }
  if (!ruw || typeof ruw !== 'object' || Array.isArray(ruw)) return rec;
  if (typeof ruw.schema === 'number' && ruw.schema > SCHEMA) return { ...rec, schrijfbaar: false };
  if (geldigLevel(ruw.hoogsteLevel)) rec.hoogsteLevel = ruw.hoogsteLevel;
  if (ruw.sterren && typeof ruw.sterren === 'object' && !Array.isArray(ruw.sterren)) {
    for (const [k, v] of Object.entries(ruw.sterren)) {
      if (geldigLevel(Number(k)) && String(Number(k)) === k && Number.isInteger(v) && v >= 0 && v <= 3) rec.sterren[k] = v;
    }
  }
  if (typeof ruw.geluid === 'boolean') rec.geluid = ruw.geluid;
  if (typeof ruw.rustig === 'boolean' || ruw.rustig === null) rec.rustig = ruw.rustig;
  return rec;
}

export function bewaarRecord(rec, opslag = globalThis.localStorage) {
  if (rec.schrijfbaar === false) return { ok: false, fout: 'bestand van nieuwere versie blijft bewaard' };
  try {
    const { schrijfbaar, ...schoon } = rec;
    opslag.setItem(SLEUTEL, JSON.stringify(schoon));
    return { ok: true };
  } catch (e) {
    return { ok: false, fout: String((e && e.message) || e) };
  }
}

export function markeerGehaald(rec, levelId, sterren) {
  if (!geldigLevel(levelId)) return { ...rec, sterren: { ...rec.sterren } };
  const n = Math.max(0, Math.min(3, Math.floor(sterren) || 0));
  const uit = { ...rec, sterren: { ...rec.sterren } };
  uit.sterren[levelId] = Math.max(uit.sterren[levelId] || 0, n);
  if (n >= 1) uit.hoogsteLevel = Math.max(rec.hoogsteLevel, Math.min(levelId + 1, MAX_LEVEL));
  return uit;
}

export function zetInstelling(rec, sleutel, waarde) {
  if (sleutel === 'geluid' && typeof waarde === 'boolean') return { ...rec, geluid: waarde };
  if (sleutel === 'rustig' && (typeof waarde === 'boolean' || waarde === null)) return { ...rec, rustig: waarde };
  return { ...rec };
}
