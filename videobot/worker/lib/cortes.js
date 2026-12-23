/* ─── Cortes por palabras ───
   Con las palabras que ha oído Whisper (cada una con su inicio y su fin) decide qué trozos
   del vídeo se quedan: fuera los «eh», las palabras repetidas por tropiezo («el, el»), los
   comienzos fallidos («autor-») y las pausas largas. Deja una pausa breve en las comas y
   un respiro al final de cada frase, para que suene seguido pero natural.
   Todo en segundos del vídeo ORIGINAL. */
'use strict';

const MULETILLA = /^(?:e+h*m*|e+m+|m{2,}|h+m+|a+h+|u+h+|u+m+|o+h+|ehm+|mm+h*)$/;
// palabras cortas que, repetidas seguidas, son siempre un tropiezo
const FUNCION = new Set(['el', 'la', 'los', 'las', 'lo', 'le', 'les', 'un', 'una', 'unos', 'unas', 'de', 'del', 'que', 'y', 'e',
  'o', 'u', 'en', 'a', 'al', 'es', 'se', 'me', 'te', 'nos', 'por', 'para', 'con', 'su', 'sus', 'mi', 'mis', 'tu', 'tus', 'como',
  'pero', 'porque', 'pues', 'este', 'esta', 'eso', 'esto', 'yo', 'si', 'cuando', 'donde']);
// repetirlas sí puede ser a propósito («muy muy», «no, no», «sí, sí»). Sin tildes, como `norm`;
// «sí» y «más» solo con tilde («si, si» o «mas mas» son tropiezos)
const ENFASIS = new Set(['muy', 'no', 'si', 'ya', 'mas', 'nunca', 'jamas', 'nada', 'todo', 'bien', 'vale']);
const enfasis = (p) => ENFASIS.has(p.n) && ((p.n !== 'si' && p.n !== 'mas') || /[íá]/i.test(p.w));

const norm = (w) => String(w || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\p{L}\p{N}-]+/gu, '').replace(/^-+|-+$/g, '');
const finFrase = (w) => /[.!?…]["»”']?\s*$/.test(String(w || '').trim());
const finComa = (w) => /[,;:—–]["»”']?\s*$/.test(String(w || '').trim());

/** Todas las palabras, en orden, con `fuera: true` las que sobran (muletillas, tropiezos y
    comienzos fallidos). Hacen falta las dos cosas: lo que se queda y lo que hay que cortar. */
function marcarPalabras(palabras) {
  const todas = (palabras || []).filter((p) => p && p.t1 > p.t0 && String(p.w || '').trim())
    .map((p) => ({ t0: p.t0, t1: p.t1, w: String(p.w).trim(), n: norm(p.w), fuera: false }))
    .sort((a, b) => a.t0 - b.t0);
  for (const p of todas) if (!p.n || MULETILLA.test(p.n) || /[-–]$/.test(p.w.replace(/[.,]+$/, ''))) p.fuera = true;
  const ws = todas.filter((p) => !p.fuera);
  // «el, el», «de de»: se queda la última vez
  for (let i = 0; i < ws.length - 1; i++) {
    const a = ws[i], b = ws[i + 1];
    if (a.n !== b.n || b.t0 - a.t1 > 1.2) continue;
    if (enfasis(a)) continue;
    const pausa = b.t0 - a.t1 >= 0.25 || finComa(a.w);
    if (FUNCION.has(a.n) || pausa || a.n.length <= 2) a.fuera = true;
  }
  // «la idea, la idea»: dos palabras repetidas
  for (let i = 0; i < ws.length - 3; i++) {
    if (ws[i].fuera || ws[i + 1].fuera) continue;
    if (ws[i].n === ws[i + 2].n && ws[i + 1].n === ws[i + 3].n && ws[i + 2].t0 - ws[i + 1].t1 < 1.2) { ws[i].fuera = true; ws[i + 1].fuera = true; }
  }
  return todas.map(({ t0, t1, w, fuera }) => ({ t0, t1, w, fuera }));
}

/** Solo las palabras que se quedan (para los subtítulos). */
function limpiarPalabras(palabras) {
  return marcarPalabras(palabras).filter((p) => !p.fuera).map(({ t0, t1, w }) => ({ t0, t1, w }));
}

/** ¿Hay suficiente voz para cortar por palabras? (si es música o casi no se habla, no) */
function hayVoz(palabras, duracion) {
  if (!palabras || palabras.length < 4) return false;
  const habla = palabras.reduce((s, p) => s + Math.max(0, p.t1 - p.t0), 0);
  return habla >= Math.min(3, duracion * 0.15);
}

/** Trozos que se quedan: cada palabra con un poco de aire; las pausas largas se acortan y lo
    que sobra («eh», tropiezos) se corta aunque esté pegado. Acepta las palabras de
    marcarPalabras (con `fuera`) o solo las que se quedan. */
function tramosPorPalabras(base, palabras, { antes = 0.1, despues = 0.14, pausaMax = 0.4, coma = 0.24, punto = 0.42, corta = 0.16 } = {}) {
  const medio = (p) => (p.t0 + p.t1) / 2;
  const todas = palabras.filter((p) => base.some(([a, b]) => medio(p) >= a && medio(p) <= b)).sort((a, b) => a.t0 - b.t0);
  const ws = todas.filter((p) => !p.fuera), sobran = todas.filter((p) => p.fuera);
  const entre = (x, y) => sobran.filter((r) => medio(r) > x && medio(r) < y);
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    const p = ws[i], q = ws[i + 1];
    let ini = p.t0 - antes;
    let fin = p.t1 + despues;
    // lo que sobra justo antes (desde la palabra anterior): no se cuela por el margen
    const antesDe = entre(i ? medio(ws[i - 1]) : -Infinity, medio(p));
    if (antesDe.length) ini = Math.min(p.t0, Math.max(ini, antesDe[antesDe.length - 1].t1 + 0.02));
    const despuesDe = entre(medio(p), q ? medio(q) : Infinity);
    if (despuesDe.length) fin = Math.max(p.t1, Math.min(fin, despuesDe[0].t0 - 0.02));   // corte: fuera lo que sobra
    else if (q) {
      const hueco = q.t0 - p.t1;
      if (hueco <= pausaMax) fin = q.t0 - antes;                     // pausa natural: se queda entera
      else fin = p.t1 + Math.max(despues, (finFrase(p.w) ? punto : finComa(p.w) ? coma : corta) - antes);
    }
    const prev = out[out.length - 1];
    if (prev && ini <= prev[1] + 0.02) prev[1] = Math.max(prev[1], fin);
    else out.push([ini, fin]);
  }
  // dentro de lo que se pidió (recortes, trozos quitados)
  const res = [];
  for (const [x, y] of out) {
    for (const [a, b] of base) {
      const u = Math.max(x, a), v = Math.min(y, b);
      if (v - u >= 0.12) res.push([u, v]);
    }
  }
  return res.sort((s, t) => s[0] - t[0]);
}

/** Momento en el vídeo final de un momento del original (null si cae en algo que se quitó). */
function mapear(t, tramos, velocidad = 1) {
  let off = 0;
  for (const [a, b] of tramos) {
    if (t < a) return null;
    if (t <= b) return off + (t - a) / velocidad;
    off += (b - a) / velocidad;
  }
  return null;
}
/** Igual, pero si cae en algo quitado, devuelve el principio de lo siguiente que se queda. */
function mapearSiguiente(t, tramos, velocidad = 1) {
  let off = 0;
  for (const [a, b] of tramos) {
    if (t <= a) return off;
    if (t <= b) return off + (t - a) / velocidad;
    off += (b - a) / velocidad;
  }
  return off;
}

/** Las palabras, con sus tiempos en el vídeo final. Las que caen en trozos quitados, fuera. */
function palabrasEnSalida(palabras, tramos, velocidad = 1) {
  const out = [];
  for (const p of palabras || []) {
    const m = mapear((p.t0 + p.t1) / 2, tramos, velocidad);
    if (m == null) continue;
    const t0 = mapear(p.t0, tramos, velocidad), t1 = mapear(p.t1, tramos, velocidad);
    const a = t0 == null ? m - Math.min(0.15, (p.t1 - p.t0) / 2 / velocidad) : t0;
    const b = t1 == null ? m + Math.min(0.15, (p.t1 - p.t0) / 2 / velocidad) : t1;
    out.push({ t0: Math.max(0, a), t1: Math.max(a + 0.05, b), w: p.w });
  }
  return out;
}

/** Del tiempo del sonido recortado (lo que oyó Whisper) al tiempo del original. */
function aOriginal(t, tramos) {
  let off = 0;
  for (const [a, b] of tramos) {
    if (t <= off + (b - a)) return a + (t - off);
    off += b - a;
  }
  const u = tramos[tramos.length - 1];
  return u ? u[1] : t;
}

module.exports = { marcarPalabras, limpiarPalabras, hayVoz, tramosPorPalabras, mapear, mapearSiguiente, palabrasEnSalida, aOriginal, norm, MULETILLA };
