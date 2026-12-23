/* ─── Sello: cifrar y firmar mensajes entre Google (Apps Script) y el robot ───
   El repositorio es público: lo que viaja por GitHub (datos del trabajo, llaves de Google
   e Instagram) va cerrado con la llave VIDEOBOT_KEY, que solo conocen tu Apps Script y el
   secreto de GitHub.
   Apps Script no tiene AES, así que se usa lo que tiene, HMAC-SHA256:
     cifrado  = bloques HMAC(kc, nonce‖contador) mezclados (XOR) con el texto
     firma    = HMAC(kf, nonce‖cifrado)       (se comprueba antes de descifrar)
     resultado = base64url(nonce[16] ‖ cifrado ‖ firma[32])
   La misma receta está en apps-script/Codigo.gs (sellar_/abrir_); las pruebas comprueban
   que los dos lados se entienden. */
'use strict';
const crypto = require('crypto');

const hmac = (clave, ...partes) => {
  const h = crypto.createHmac('sha256', clave);
  for (const p of partes) h.update(p);
  return h.digest();
};
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function claves(llave) {
  const maestra = deB64url(String(llave || '').trim());
  if (maestra.length < 32) throw new Error('La llave VIDEOBOT_KEY no es válida (copia la que te da la herramienta en ⚙️ Ajustes).');
  return { kc: hmac(maestra, 'videobot-cifrar'), kf: hmac(maestra, 'videobot-firmar') };
}

function flujo(kc, nonce, n) {
  const out = Buffer.alloc(n);
  for (let i = 0, off = 0; off < n; i++, off += 32) {
    const c = Buffer.alloc(4); c.writeUInt32BE(i);
    hmac(kc, nonce, c).copy(out, off, 0, Math.min(32, n - off));
  }
  return out;
}

function sellar(llave, datos) {
  const { kc, kf } = claves(llave);
  const nonce = crypto.randomBytes(16);
  const claro = Buffer.from(JSON.stringify(datos), 'utf8');
  const ks = flujo(kc, nonce, claro.length);
  const cifrado = Buffer.alloc(claro.length);
  for (let i = 0; i < claro.length; i++) cifrado[i] = claro[i] ^ ks[i];
  return b64url(Buffer.concat([nonce, cifrado, hmac(kf, nonce, cifrado)]));
}

function abrir(llave, sello) {
  const { kc, kf } = claves(llave);
  const todo = deB64url(sello);
  if (todo.length < 48) throw new Error('Mensaje sellado roto.');
  const nonce = todo.subarray(0, 16), cifrado = todo.subarray(16, todo.length - 32), firma = todo.subarray(todo.length - 32);
  if (!crypto.timingSafeEqual(firma, hmac(kf, nonce, cifrado))) throw new Error('El sello no coincide: ¿la llave VIDEOBOT_KEY de GitHub es la misma que la de ⚙️ Ajustes?');
  const ks = flujo(kc, nonce, cifrado.length);
  const claro = Buffer.alloc(cifrado.length);
  for (let i = 0; i < cifrado.length; i++) claro[i] = cifrado[i] ^ ks[i];
  return JSON.parse(claro.toString('utf8'));
}

module.exports = { sellar, abrir, b64url, deB64url };
