/* Pruebas del lector de indicaciones: frases como las escribirías en el móvil. */
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../shared/indicaciones.js');

const P = (t) => I.parseIndicaciones(t).cambios;

test('recortes al principio y al final', () => {
  assert.deepEqual(P('quita los primeros 3 segundos').recorte, { inicio: 3 });
  assert.deepEqual(P('quítale los 5 primeros segundos').recorte, { inicio: 5 });
  assert.deepEqual(P('corta los últimos 2 segundos').recorte, { fin: 2 });
  assert.deepEqual(P('Quita los tres primeros segundos y los dos últimos').recorte, { inicio: 3, fin: 2 });
  assert.deepEqual(P('quita 4 segundos del principio y 1,5 del final').recorte, { inicio: 4, fin: 1.5 });
  assert.deepEqual(P('corta el principio hasta el segundo 6').recorte, { inicio: 6 });
  assert.deepEqual(P('elimina los primeros 2 segundos y medio').recorte, { inicio: 2.5 });
  assert.deepEqual(P('quita medio segundo del final').recorte, { fin: 0.5 });
  assert.deepEqual(P('sobran los 10 primeros segundos').recorte, { inicio: 10 });
  assert.deepEqual(P('quita el primer segundo').recorte, { inicio: 1 });
  assert.deepEqual(P('corta el último segundo y el primer minuto').recorte, { fin: 1, inicio: 60 });
});

test('trozo a usar, trozos a quitar y duración', () => {
  assert.deepEqual(P('usa solo desde el 0:12 hasta el 1:05').recorte, { desde: 12, hasta: 65 });
  assert.deepEqual(P('que empiece en el segundo 4').recorte, { desde: 4 });
  assert.deepEqual(P('que termine en el 1:30').recorte, { hasta: 90 });
  assert.deepEqual(P('quita del 0:20 al 0:35').quitarTramos, [[20, 35]]);
  assert.deepEqual(P('corta entre el segundo 10 y el 15').quitarTramos, [[10, 15]]);
  assert.deepEqual(P('quita desde el segundo 5 hasta el 8').quitarTramos, [[5, 8]]);
  assert.deepEqual(P('usa del minuto 1 al 2').recorte, { desde: 60, hasta: 120 });
  assert.deepEqual(P('que dure como mucho 60 segundos').recorte, { maxDuracion: 60 });
  assert.deepEqual(P('que dure 1 minuto').recorte, { maxDuracion: 60 });
  assert.deepEqual(P('corta a partir del 2:10').recorte, { hasta: 130 });
  assert.deepEqual(P('corta el final desde el 0:58').recorte, { hasta: 58 });
  assert.deepEqual(P('proceso del minuto 2 al 4, a cámara rápida x3').recorte, { desde: 120, hasta: 240 });
});

test('si no queda claro de qué lado cortar, avisa en vez de inventar', () => {
  const r = I.parseIndicaciones('quita 3 segundos');
  assert.equal(r.cambios.recorte, undefined);
  assert.match(r.avisos.join(' '), /principio o del final/);
});

test('formato de pantalla (y que «9:16» no se lea como 9 minutos)', () => {
  const c = P('ponlo en vertical 9:16 y quita los primeros 2 segundos');
  assert.equal(c.formato, 'vertical');
  assert.deepEqual(c.recorte, { inicio: 2 });
  assert.equal(c.quitarTramos, undefined);
  assert.equal(P('en 16:9').formato, 'horizontal');
  assert.equal(P('1:1 para instagram').formato, 'cuadrado');
  assert.deepEqual(P('usa del 8:00 al 9:16').recorte, { desde: 480, hasta: 556 });
  assert.equal(P('usa del 8:00 al 9:16').formato, undefined);
  assert.deepEqual(P('que acabe en el 1:05').recorte, { hasta: 65 });
  assert.equal(P('déjalo en horizontal').formato, 'horizontal');
  assert.equal(P('en formato cuadrado').formato, 'cuadrado');
  assert.equal(P('déjalo tal cual, sin cambiar formato').formato, 'original');
  assert.equal(P('vertical para reels recortando los lados').encuadre, 'recortar');
  assert.equal(P('vertical con fondo difuminado').encuadre, 'difuminado');
});

test('silencios, subtítulos, velocidad y sonido', () => {
  assert.equal(P('quita los silencios').silencios, true);
  assert.equal(P('quítale las pausas').silencios, true);
  assert.equal(P('no quites los silencios').silencios, false);
  assert.equal(P('ponle subtítulos').subtitulos, true);
  assert.equal(P('sin subtítulos').subtitulos, false);
  assert.equal(P('ponle subtítulos en inglés').idioma, 'en');
  assert.equal(P('ponle subtítulos').idioma, undefined);
  assert.equal(I.normalizarPlan({}).idioma, 'es');
  assert.equal(I.normalizarPlan({ idioma: 'klingon' }).idioma, 'es');
  assert.equal(P('a velocidad 1,5').velocidad, 1.5);
  assert.equal(P('x2').velocidad, 2);
  assert.equal(P('un poco más rápido').velocidad, 1.1);
  assert.equal(P('a cámara lenta').velocidad, 0.5);
  assert.equal(P('quita el ruido de fondo').ruido, true);
  assert.equal(P('no toques el volumen').volumen, false);
  assert.equal(P('quítale el sonido').sinAudio, true);
});

test('dónde se sube y cómo', () => {
  assert.deepEqual(P('súbelo solo a YouTube').instagram, { activo: false });
  assert.deepEqual(P('súbelo solo a YouTube').youtube, { activo: true });
  assert.deepEqual(P('solo instagram').youtube, { activo: false });
  assert.equal(P('en YouTube público').youtube.privacidad, 'public');
  assert.equal(P('en youtube como oculto').youtube.privacidad, 'unlisted');
  assert.equal(P('privado, ya lo termino yo').youtube.privacidad, 'private');
  assert.equal(P('en instagram déjalo preparado, lo publico yo').instagram.modo, 'preparar');
  assert.equal(P('no lo subas a instagram').instagram.activo, false);
});

test('título, texto y hashtags respetan mayúsculas y tildes', () => {
  const c = P('Título: Mi rutina de mañana. Quita los silencios #rutina #TDAH');
  assert.equal(c.titulo, 'Mi rutina de mañana');
  assert.deepEqual(c.hashtags, ['#rutina', '#TDAH']);
  assert.equal(c.silencios, true);
  assert.equal(P('ponle de título "Cómo me organizo" y súbelo').titulo, 'Cómo me organizo');
  assert.equal(P('título Día 1 en vertical').titulo, 'Día 1');
  assert.equal(P('Texto: Hoy os enseño mi escritorio ✨').texto, 'Hoy os enseño mi escritorio ✨');
  assert.deepEqual(P('hashtags: rutina, mañana, vlog').hashtags, ['#rutina', '#mañana', '#vlog']);
  assert.equal(P('quedamos a las 5#3').hashtags, undefined);
});

test('una indicación larga de verdad', () => {
  const r = I.parseIndicaciones('Quita los 3 primeros segundos y los últimos 2, quita los silencios, ponle subtítulos, en vertical. Súbelo a YouTube en privado que ya lo termino yo y a Instagram publícalo. Título: Mi mañana #rutina');
  const c = r.cambios;
  assert.deepEqual(c.recorte, { inicio: 3, fin: 2 });
  assert.equal(c.silencios, true);
  assert.equal(c.subtitulos, true);
  assert.equal(c.formato, 'vertical');
  assert.equal(c.youtube.privacidad, 'private');
  assert.equal(c.instagram.modo, 'publicar');
  assert.equal(c.titulo, 'Mi mañana');
  assert.deepEqual(c.hashtags, ['#rutina']);
  assert.equal(r.avisos.length, 0);
});

test('capítulos: uno sin momento empieza al principio; si dos empiezan a la vez, pregunta', () => {
  let r = I.parseIndicaciones('capítulo: Primero\ncapítulo: Segundo');
  assert.deepEqual(r.cambios.museo.capitulos, [{ t: 0, titulo: 'Primero' }]);
  assert.match(r.avisos.join(' '), /¿Cuándo empieza el capítulo «Segundo»\? Escribe: «capítulo en 1:20: Segundo»/);
  r = I.parseIndicaciones('capítulo: Primero\ncapítulo en 1:20: Segundo');
  assert.deepEqual(r.cambios.museo.capitulos, [{ t: 0, titulo: 'Primero' }, { t: 80, titulo: 'Segundo' }]);
  assert.deepEqual(r.avisos, []);
  // y el plan nunca lleva dos capítulos en el mismo segundo (se queda el primero)
  const p = I.normalizarPlan({ museo: { capitulos: [{ t: 0, titulo: 'A' }, { t: 0, titulo: 'B' }, { t: 5, titulo: 'C' }] } });
  assert.deepEqual(p.museo.capitulos.map((c) => c.titulo), ['A', 'C']);
});

test('sin indicaciones no cambia nada', () => {
  const r = I.parseIndicaciones('');
  assert.deepEqual(r.cambios, {});
  assert.deepEqual(r.avisos, []);
  assert.match(I.parseIndicaciones('hola qué tal').avisos[0], /No he reconocido/);
});

test('aplicar + normalizar: opciones de abajo y texto juntos, con límites', () => {
  const base = I.aplicar(I.PLAN_DEFECTO, { silencios: true, hashtags: ['#a'] });
  const p = I.normalizarPlan(I.aplicar(base, { velocidad: 9, hashtags: ['#a', 'b c'], recorte: { inicio: -3 }, youtube: { privacidad: 'raro' } }));
  assert.equal(p.silencios, true);
  assert.equal(p.velocidad, 9);
  assert.equal(I.normalizarPlan({ velocidad: 50 }).velocidad, 10);
  assert.deepEqual(p.hashtags, ['#a', '#bc']);
  assert.equal(p.recorte.inicio, 0);
  assert.equal(p.youtube.privacidad, 'private');
  assert.equal(p.youtube.activo, true);
  assert.equal(I.normalizarPlan(null).formato, 'vertical');
});

test('frases para enseñar y texto del post', () => {
  const p = I.normalizarPlan(I.aplicar(I.PLAN_DEFECTO, P('quita los primeros 3 segundos, subtítulos, título: Hola #uno #dos')));
  const f = I.describirPlan(p).join('\n');
  assert.match(f, /Quitar 3 s del principio/);
  assert.match(f, /Subtítulos/);
  assert.match(f, /YouTube: privado/);
  assert.match(f, /#️⃣ #uno #dos/);
  assert.equal(I.textoPost({ texto: 'Hola', hashtags: ['#uno', '#dos'] }), 'Hola\n\n#uno #dos');
  assert.ok(I.textoPost({ texto: 'x'.repeat(5000), hashtags: ['#a'] }).length <= 2200);
});

test('las frases de los ejemplos de la guía', () => {
  const plan = (t) => I.normalizarPlan(I.aplicar(I.PLAN_DEFECTO, P(t)));
  assert.equal(P('recórtalo para que llene la pantalla').encuadre, 'recortar');
  assert.equal(P('que ocupe la pantalla').encuadre, 'recortar');
  assert.equal(P('fondo negro').encuadre, 'negro');
  for (const t of ['no subas nada', 'solo editarlo', 'solo guárdalo en Drive']) {
    const p = plan(t);
    assert.equal(p.youtube.activo, false, t);
    assert.equal(p.instagram.activo, false, t);
  }
  assert.deepEqual(P('usa solo del 0:12 al 1:05').recorte, { desde: 12, hasta: 65 });
  assert.equal(P('que dure como mucho 60 segundos').recorte.maxDuracion, 60);
  assert.equal(P('Instagram lo publico yo').instagram.modo, 'preparar');
  assert.equal(P('subtítulos en inglés').idioma, 'en');
  // y lo normal no se ve afectado
  assert.equal(plan('solo a YouTube').youtube.activo, true);
  assert.equal(plan('quita los silencios').youtube.activo, true);
  assert.equal(P('recorta los 3 primeros segundos').encuadre, undefined);
});
