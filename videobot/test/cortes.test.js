/* Cortes por palabras (worker/lib/cortes.js) y el reparto en capítulos y cartelitas del
   formato museo (worker/lib/museo.js), sin FFmpeg. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../worker/lib/cortes.js');
const M = require('../worker/lib/museo.js');
const I = require('../shared/indicaciones.js');

/** Palabras seguidas (0,26 s cada una, 0,04 s entre ellas) desde `t`. */
function decir(texto, t = 0.5, { paso = 0.3 } = {}) {
  return texto.split(' ').map((w, i) => ({ t0: +(t + i * paso).toFixed(3), t1: +(t + i * paso + 0.26).toFixed(3), w: ' ' + w }));
}
const medio = (p) => (p.t0 + p.t1) / 2;
const dentro = (t, tramos) => tramos.some(([a, b]) => t >= a && t <= b);

test('fuera los «eh», los tropiezos y los comienzos fallidos; los repetidos a propósito se quedan', () => {
  const quedan = (texto) => C.limpiarPalabras(decir(texto)).map((p) => p.w).join(' ');
  assert.equal(quedan('hola eh qué tal mmm bien'), 'hola qué tal bien');
  assert.equal(quedan('el el cuadro'), 'el cuadro');
  assert.equal(quedan('una pro- propuesta'), 'una propuesta');
  assert.equal(quedan('es muy muy bonito'), 'es muy muy bonito');
  assert.equal(quedan('no, no, eso no'), 'no, no, eso no');
  assert.equal(quedan('sí, sí, claro'), 'sí, sí, claro');
  assert.equal(quedan('ya, ya, lo sé'), 'ya, ya, lo sé');
  assert.equal(quedan('si si vienes'), 'si vienes', '«si» sin tilde repetido es un tropiezo');
  assert.equal(quedan('la idea la idea es tuya'), 'la idea es tuya');
  const m = C.marcarPalabras(decir('hola eh adiós'));
  assert.deepEqual(m.map((p) => p.fuera), [false, true, false], 'marca lo que sobra sin perderlo');
});

test('el «eh» se corta aunque esté pegado a las palabras, y las pausas largas se acortan', () => {
  const ws = decir('esto es eh una prueba');                     // todo seguido, sin pausas
  const base = [[0, 3]];
  const tramos = C.tramosPorPalabras(base, C.marcarPalabras(ws));
  const eh = ws[2];
  assert.ok(!dentro(medio(eh), tramos), 'el «eh» no se oye: ' + JSON.stringify(tramos));
  for (const p of [ws[0], ws[1], ws[3], ws[4]]) assert.ok(dentro(medio(p), tramos), 'se oye «' + p.w.trim() + '»');
  // una pausa de 2 s se queda en menos de medio segundo
  const largas = decir('primera frase.', 0.5).concat(decir('segunda frase', 3.5));
  const t2 = C.tramosPorPalabras([[0, 6]], largas);
  const dur = t2.reduce((s, [a, b]) => s + b - a, 0);
  const habla = largas.reduce((s, p) => s + p.t1 - p.t0, 0);
  assert.ok(dur < habla + 1, 'sin la pausa larga: ' + dur.toFixed(2) + ' s');
  // nunca fuera de lo que pediste (recortes)
  const t3 = C.tramosPorPalabras([[1, 2]], decir('a b c d e f g h', 0.2));
  assert.ok(t3.every(([a, b]) => a >= 1 && b <= 2));
});

test('las palabras pasan bien del vídeo original al editado (y al revés)', () => {
  const tramos = [[1, 2], [3, 4]];
  assert.equal(C.mapear(1.5, tramos), 0.5);
  assert.equal(C.mapear(2.5, tramos), null, 'lo quitado no está');
  assert.equal(C.mapear(3.5, tramos), 1.5);
  assert.equal(C.mapear(3.5, tramos, 2), 0.75, 'a doble velocidad');
  assert.equal(C.mapearSiguiente(2.5, tramos), 1, 'si cae en algo quitado: lo siguiente');
  assert.equal(C.aOriginal(1.5, tramos), 3.5);
  const s = C.palabrasEnSalida([{ t0: 1.2, t1: 1.4, w: 'a' }, { t0: 2.4, t1: 2.6, w: 'b' }, { t0: 3.1, t1: 3.3, w: 'c' }], tramos);
  assert.deepEqual(s.map((p) => p.w), ['a', 'c']);
  assert.ok(s[1].t0 > s[0].t1);
});

test('formato museo: capítulos, cartelitas y subtítulos en su sitio', () => {
  const plan = I.normalizarPlan({
    titulo: 'Una idea inventada',
    museo: {
      capitulos: [{ t: 0, titulo: 'Primero' }, { t: 3, titulo: 'Después' }],
      cartelas: [{ t: 1.5, l1: 'Persona inventada', l2: 'Obra, 1917' }, { t: 4, l1: 'Otra persona', l2: 'Otra obra, 1920' }],
    },
  });
  const palabras = decir('¿Quién lo pinta? Nadie lo sabe todavía y seguimos hablando un rato más.', 0.2, { paso: 0.4 });
  const tramos = [[0, 2.5], [2.7, 6]];
  const g = M.porCapitulos(tramos, plan.museo.capitulos);
  assert.deepEqual(g.map((x) => x.cap && x.cap.n), ['I', 'II']);
  assert.deepEqual(g[0].tramos, [[0, 2.5], [2.7, 3]], 'el trozo que cruza el capítulo se parte');
  assert.deepEqual(g[1].tramos, [[3, 6]]);
  const e = M.encargo({ plan, tramos, palabras, lienzo: 'vertical', anio: 2026, conPortada: true, salida: '/tmp/x', fuentesDir: '/tmp/f', semilla: 3 });
  assert.deepEqual(e.segmentos.map((s) => s.tipo), ['capitulo', 'charla', 'capitulo', 'charla']);
  const [c1, ch1, c2, ch2] = e.segmentos;
  assert.equal(c1.titulo, 'Primero');
  assert.equal(c2.n, 'II');
  // cartelita: empieza con el título y cambia en su momento (y sigue en el capítulo siguiente)
  assert.deepEqual(ch1.cartelas.map((c) => c.l1), ['Una idea inventada', 'Persona inventada']);
  assert.equal(ch1.cartelas[0].l2, 'Técnica mixta, 2026');
  assert.equal(ch1.cartelas[1].t, 1.5, 'en el segundo 1,5 del original = 1,5 del trozo');
  assert.deepEqual(ch2.cartelas.map((c) => c.l1), ['Persona inventada', 'Otra persona']);
  // la pregunta corta va en grande
  assert.ok(ch1.subtitulos.some((s) => s.clave && /¿Quién lo pinta\?/.test(s.txt)), JSON.stringify(ch1.subtitulos));
  // duración total = cartelas de capítulo + charla; los capítulos para YouTube empiezan donde toca
  const charla = ch1.dur + ch2.dur;
  assert.ok(Math.abs(e.duracion - (c1.dur + c2.dur + charla)) < 1e-6);
  assert.deepEqual(e.capitulos.map((c) => [Math.round(c.t * 10) / 10, c.titulo]), [[0, 'Primero'], [Math.round((c1.dur + ch1.dur) * 10) / 10, 'Después']]);
  // la música sabe cuándo hablas (para bajar), y la portada lleva su frase
  assert.ok(e.datos.musica.habla.length > 0 && e.datos.musica.habla.every(([a, b]) => b > a));
  assert.equal(e.datos.portada.frase, 'Una idea inventada');
  assert.ok(['rosa', 'menta', 'cielo', 'lila'].includes(e.datos.pared));
});

test('formato museo: una cartelita justo antes de un capítulo sale en el capítulo', () => {
  const plan = I.normalizarPlan({
    titulo: 'Una idea inventada',
    museo: { capitulos: [{ t: 3, titulo: 'Después' }], cartelas: [{ t: 2.9, l1: 'Persona inventada', l2: 'Obra, 1917' }] },
  });
  const e = M.encargo({ plan, tramos: [[0, 6]], palabras: [], lienzo: 'vertical', anio: 2026, conPortada: false, salida: '/tmp/x', fuentesDir: '/tmp/f', semilla: 1 });
  const charlas = e.segmentos.filter((s) => s.tipo === 'charla');
  assert.deepEqual(charlas[0].cartelas.map((c) => c.l1), ['Una idea inventada'], 'a 0,1 s del final no daría tiempo a verla');
  assert.deepEqual(charlas[1].cartelas.map((c) => c.l1), ['Persona inventada'], 'sale al empezar el capítulo');
});

test('formato museo: «sin música» y la pared que digas', () => {
  const plan = I.normalizarPlan({ museo: { musica: 'ninguna', pared: 'mostaza' } });
  const e = M.encargo({ plan, tramos: [[0, 2]], palabras: [], lienzo: 'horizontal', anio: 2026, conPortada: false, salida: '/tmp/x', fuentesDir: '/tmp/f', semilla: 1 });
  assert.equal(e.datos.musica, null);
  assert.equal(e.datos.pared, 'mostaza');
  assert.equal(e.datos.portada, null);
  assert.deepEqual(e.segmentos.map((s) => s.tipo), ['charla']);
  assert.equal(e.segmentos[0].cartelas[0].l1, 'Sin título');
});
