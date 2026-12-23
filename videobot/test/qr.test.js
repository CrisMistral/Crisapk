/* El código QR de ⚙️ (shared/qr.js), que lleva al móvil el enlace de la app.
   Se comprueba con un lector escrito aquí aparte, a partir de la norma (no reutiliza nada de qr.js):
   formato y versión con su BCH, casillas fijas, máscara, lectura en zigzag, bloques de corrección
   (Reed-Solomon: todos los síndromes a cero) y el texto de vuelta, para todos los tamaños.
   Además, dos códigos de referencia hechos con otro generador (segno) tienen que salir idénticos.
   (A mano, con OpenCV y zxing-cpp se leyeron bien los 36 casos límite de todos los tamaños.) */
const test = require('node:test');
const assert = require('node:assert/strict');
const QR = require('../shared/qr.js');

/* ── GF(256) con 0x11D, con tablas (el generador usa otra forma de multiplicar) ── */
const EXP = new Array(512), LOG = new Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const por = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const restoPol = (valor, gen) => {
  const g = 31 - Math.clz32(gen);
  for (let i = 31 - Math.clz32(valor); i >= g; i--) if ((valor >>> i) & 1) valor ^= gen << (i - g);
  return valor;
};

// por versión (1-15): codewords en total; y por nivel, corrección por bloque y número de bloques
const TOTAL = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655];
const EC = { L: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22], M: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24] };
const BLOQUES = { L: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6], M: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10] };

function centros(v) {
  if (v === 1) return [];
  const num = Math.floor(v / 7) + 2, n = v * 4 + 17;
  const paso = Math.ceil((v * 4 + 4) / (num * 2 - 2)) * 2;
  const r = [6];
  for (let p = n - 7; r.length < num; p -= paso) r.splice(1, 0, p);
  return r;
}

/** Lee un QR (filas de true/false) como lo haría un móvil. Devuelve { texto, version, nivel, mascara }. */
function leer(m) {
  const n = m.length, v = (n - 17) / 4;
  assert.ok(Number.isInteger(v) && v >= 1 && v <= 15, 'tamaño ' + n);
  m.forEach((fila) => assert.equal(fila.length, n));
  // buscadores y líneas de tiempo
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      assert.equal(m[y][x], d <= 1 || d === 3, `buscador (${x},${y})`);
    }
  }
  for (let i = 8; i < n - 8; i++) { assert.equal(m[6][i], i % 2 === 0); assert.equal(m[i][6], i % 2 === 0); }
  // formato: dos copias iguales, BCH correcto
  const p1 = [], p2 = [];
  for (let i = 0; i <= 5; i++) p1.push([8, i]);
  p1.push([8, 7], [8, 8], [7, 8]);
  for (let i = 9; i < 15; i++) p1.push([14 - i, 8]);
  for (let i = 0; i < 8; i++) p2.push([n - 1 - i, 8]);
  for (let i = 8; i < 15; i++) p2.push([8, n - 15 + i]);
  const bits = (ps) => ps.reduce((a, [x, y], i) => a | ((m[y][x] ? 1 : 0) << i), 0);
  assert.equal(bits(p1), bits(p2), 'las dos copias del formato');
  const f = bits(p1) ^ 0x5412;
  assert.equal(restoPol(f, 0x537), 0, 'BCH del formato');
  assert.equal(m[n - 8][8], true, 'la casilla siempre negra');
  const nivel = ['M', 'L', 'H', 'Q'][f >>> 13], mascara = (f >>> 10) & 7;
  assert.ok(nivel === 'M' || nivel === 'L', nivel);
  // versión (desde la 7): dos copias, BCH, y que diga la versión que es
  if (v >= 7) {
    let a = 0, b = 0;
    for (let i = 0; i < 18; i++) {
      const x = n - 11 + (i % 3), y = Math.floor(i / 3);
      a |= (m[y][x] ? 1 : 0) << i;
      b |= (m[x][y] ? 1 : 0) << i;
    }
    assert.equal(a, b, 'las dos copias de la versión');
    assert.equal(restoPol(a, 0x1f25), 0, 'BCH de la versión');
    assert.equal(a >>> 12, v);
  }
  // casillas fijas (y las de alineación, que tienen que estar dibujadas)
  const al = centros(v), k = al.length;
  const alineacion = (x, y) => al.some((cx, i) => al.some((cy, j) =>
    !((i === 0 && j === 0) || (i === 0 && j === k - 1) || (i === k - 1 && j === 0)) && Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2));
  al.forEach((cx, i) => al.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === k - 1) || (i === k - 1 && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
      assert.equal(m[cy + dy][cx + dx], Math.max(Math.abs(dx), Math.abs(dy)) !== 1, `alineación (${cx + dx},${cy + dy})`);
  }));
  const fija = (x, y) => (x < 9 && y < 9) || (x >= n - 8 && y < 9) || (x < 9 && y >= n - 8) || x === 6 || y === 6 ||
    (v >= 7 && ((x >= n - 11 && x < n - 8 && y < 6) || (y >= n - 11 && y < n - 8 && x < 6))) || alineacion(x, y);
  // máscara de la norma, en fila (i) y columna (j)
  const MASC = [(i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0,
    (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
    (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0, (i, j) => (((i + j) % 2) + ((i * j) % 3)) % 2 === 0][mascara];
  // zigzag: de dos en dos columnas, desde la derecha, subiendo y bajando
  const lidos = [];
  let sube = true;
  for (let der = n - 1; der >= 1; der -= 2) {
    if (der === 6) der = 5;
    for (let paso = 0; paso < n; paso++) {
      const y = sube ? n - 1 - paso : paso;
      for (const x of [der, der - 1]) if (!fija(x, y)) lidos.push((m[y][x] ? 1 : 0) ^ (MASC(y, x) ? 1 : 0));
    }
    sube = !sube;
  }
  assert.equal(Math.floor(lidos.length / 8), TOTAL[v], 'casillas de datos');
  const cw = [];
  for (let i = 0; i + 8 <= lidos.length; i += 8) cw.push(lidos.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // bloques: los cortos primero; datos entrelazados y luego la corrección
  const ec = EC[nivel][v], nb = BLOQUES[nivel][v], total = TOTAL[v];
  const cortos = nb - (total % nb), largoCorto = Math.floor(total / nb);
  const bloques = [];
  for (let b = 0; b < nb; b++) bloques.push({ datos: largoCorto - ec + (b < cortos ? 0 : 1), cw: [] });
  let pos = 0;
  for (let i = 0; i < largoCorto - ec + 1; i++) for (const b of bloques) if (i < b.datos) b.cw.push(cw[pos++]);
  for (let i = 0; i < ec; i++) for (const b of bloques) b.cw.push(cw[pos++]);
  assert.equal(pos, total);
  for (const b of bloques) {
    for (let j = 0; j < ec; j++) {
      let s = 0;
      for (const c of b.cw) s = por(s, EXP[j]) ^ c;
      assert.equal(s, 0, `síndrome ${j} de un bloque`);
    }
  }
  // los datos: modo bytes, longitud, texto, fin
  const datos = [].concat(...bloques.map((b) => b.cw.slice(0, b.datos)));
  const flujo = datos.map((b) => b.toString(2).padStart(8, '0')).join('');
  let i = 0;
  const toma = (k) => { const r = parseInt(flujo.slice(i, i + k), 2); i += k; return r; };
  assert.equal(toma(4), 4, 'modo bytes');
  const largo = toma(v < 10 ? 8 : 16);
  const bytes = [];
  for (let j = 0; j < largo; j++) bytes.push(toma(8));
  const resto = flujo.slice(i);
  assert.match(resto.slice(0, 4), /^0{0,4}$/, 'marca de fin');
  return { texto: Buffer.from(bytes).toString('utf8'), version: v, nivel, mascara };
}

const relleno = (n) => { let s = ''; const a = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_'; for (let i = 0; i < n; i++) s += a[(i * 7 + n) % a.length]; return s; };

test('el QR se lee bien en todos los tamaños (1 a 15) y con los dos niveles', () => {
  const vistos = new Set();
  for (let len = 1; len <= 520; len += (len < 40 ? 1 : 7)) {
    const texto = 'https://ejemplo.org/app/#c=v1.'.slice(0, len) + relleno(Math.max(0, len - 30));
    const r = leer(QR.matriz(texto));
    assert.equal(r.texto, texto, 'letras: ' + len);
    vistos.add(r.nivel + r.version);
    if (len <= 412) assert.equal(r.nivel, 'M', 'si cabe, con corrección M');
  }
  for (let v = 1; v <= 15; v++) assert.ok(vistos.has('M' + v), 'tamaño M' + v);
  for (const v of [13, 14, 15]) assert.ok(vistos.has('L' + v), 'tamaño L' + v);
});

test('el QR lleva bien los acentos y los emojis (UTF-8), y el enlace de verdad de la app', () => {
  for (const texto of ['Señora del ñandú 🎬 — prueba', 'https://fantastic-arithmetic-ef000d.netlify.app/videobot/app/#c=v1.' + relleno(72) + '.' + relleno(43),
    'https://fantastic-arithmetic-ef000d.netlify.app/videobot/app/#c=v2.' + relleno(150) + '.' + relleno(43)]) {
    assert.equal(leer(QR.matriz(texto)).texto, texto);
  }
  assert.throws(() => QR.matriz('x'.repeat(600)), /Demasiado texto/);
});

test('el QR sale idéntico al de otro generador (segno), en versión 2 y en versión 7', () => {
  const ORO = [
    { texto: 'Hola, esto es una prueba!!', lado: 25, b64: '/jg/wRjQbqpLt1Hl26+q7BRJB/qq/gFRAL5ePhQNSQ27cXqMOiD3+/emVKKbDOcwFkmvj/4ATMV/gKtwVXGLrv/l1cfu65RTBJHh/q53gA==' },
    { texto: 'https://ejemplo.org/videobot/app/#c=v1.AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdEfG', lado: 45,
      b64: '/n30Vkv8EtosDpBuvrxv9Lt1zNMANdurSPjvrsF09H0BB/qqqqqv4BexH5AAvknv9hPjCWWyeEXpmZJ5u8yQSKPVvEg3D2lQwOhjimWOiChDnhWYyD9uG5IcvkFkRQVgIr7aUsnVxPbsDd0xdSJv6fD8r/xB/VRrHE+MfusTquDq0RJJG70cb+m/pH/E7an68Kpfs5MMuTQ6EvPcvlP+cw02KLK41e0NDp9tmpUlxCkB+rNvZ7whIWTcKGXq+lGCxkMEaiTwBqfz/tmjofwm/wBb/GMsf/mCq2jq0FYLFXMeutpPxh/F1uZKfMXup4HqXtUEDRndg8/tDXtz+QA=' },
  ];
  for (const o of ORO) {
    const b = Buffer.from(o.b64, 'base64');
    const oro = [];
    for (let y = 0; y < o.lado; y++) {
      const fila = [];
      for (let x = 0; x < o.lado; x++) { const k = y * o.lado + x; fila.push(((b[k >> 3] >> (7 - (k & 7))) & 1) === 1); }
      oro.push(fila);
    }
    assert.deepEqual(QR.matriz(o.texto), oro);
  }
});

test('el dibujo: fondo blanco, margen de 4 casillas y una casilla negra por cada una de la matriz', () => {
  const texto = 'https://ejemplo.org/app/#c=prueba';
  const m = QR.matriz(texto), n = m.length;
  const s = QR.svg(texto);
  assert.match(s, new RegExp(`^<svg [^>]*viewBox="0 0 ${n + 8} ${n + 8}"`));
  assert.match(s, /role="img" aria-label="Código QR"/);
  assert.match(s, /<rect width="\d+" height="\d+" fill="#fff"\/>/);
  const negras = m.flat().filter(Boolean).length;
  assert.equal((s.match(/M\d+ \d+h1v1h-1z/g) || []).length, negras);
  assert.ok(s.includes(`M${4 + 0} ${4 + 0}h1v1h-1z`), 'la esquina del buscador, tras el margen');
});
