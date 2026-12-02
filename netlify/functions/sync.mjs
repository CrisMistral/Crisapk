// ─── Vincular dispositivos (sincronización de Quico) ────────────────────────
// POST /api/sync  con JSON {a: acción, …}
//   code {s}            → guarda la clave del grupo 10 min bajo un código de 6 letras → {code}
//   pair {code}         → devuelve la clave y borra el código (un solo uso)        → {s}
//   get  {k, have?}     → el paquete cifrado del grupo                              → {rev, iv, ct} | {rev:0}
//                         (con have = el rev que ya tiene el móvil y sin cambios: {rev, same:true}, sin paquete)
//   put  {k, rev, iv, ct} → lo guarda si nadie lo cambió desde «rev»               → {rev} | 409 con lo último
// Los datos llegan CIFRADOS desde el móvil (AES-GCM con una clave que solo tienen
// los dispositivos vinculados): aquí no se pueden leer. «k» es un resumen (hash) de
// esa clave, sirve para encontrar el paquete. La clave solo pasa por aquí al
// vincular, y el código se borra al usarse o caduca a los 10 minutos.
// Persistencia: Netlify Blobs con consistencia FUERTE. Con la normal (eventual), un
// código recién creado podía leerse como «no existe» durante hasta un minuto y el
// otro móvil no conseguía vincularse. Por eso es una función moderna (export default):
// las antiguas (exports.handler) no pueden pedir lecturas fuertes.
// ─────────────────────────────────────────────────────────────────────────────
import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

const CODE_TTL = 10 * 60 * 1000;
const MAX_CT = 4 * 1024 * 1024; // ~4 MB de datos cifrados
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para no confundir
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

const json = (code, o) => new Response(JSON.stringify(o), {
  status: code,
  headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...CORS },
});
const isKey = (k) => typeof k === 'string' && /^[0-9a-f]{64}$/.test(k);
const isSecret = (s) => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
const isCode = (c) => typeof c === 'string' && /^[A-Z2-9]{6}$/.test(c);
function newCode() { const b = crypto.randomBytes(6); let c = ''; for (const x of b) c += ALPHA[x % ALPHA.length]; return c; }

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method' });
  let b;
  try { b = await req.json(); } catch (e) { return json(400, { error: 'bad_json' }); }
  if (!b || typeof b !== 'object') return json(400, { error: 'bad_json' });
  const pairs = getStore({ name: 'quico-pair', consistency: 'strong' });
  const data = getStore({ name: 'quico-sync', consistency: 'strong' });
  const now = Date.now();

  if (b.a === 'code') {
    if (!isSecret(b.s)) return json(400, { error: 'bad_secret' });
    // limpieza de códigos caducados (pocos, solo de vez en cuando)
    try { const { blobs: list } = await pairs.list(); for (const it of list.slice(0, 50)) { const v = await pairs.get(it.key, { type: 'json' }); if (!v || v.exp < now) await pairs.delete(it.key); } } catch (e) {}
    let code = newCode(), tries = 0;
    while (tries++ < 5 && await pairs.get(code)) code = newCode();
    await pairs.setJSON(code, { s: b.s, exp: now + CODE_TTL });
    return json(200, { code, exp: now + CODE_TTL });
  }
  if (b.a === 'pair') {
    const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!isCode(code)) return json(400, { error: 'bad_code' });
    const v = await pairs.get(code, { type: 'json' });
    if (!v || v.exp < now) { if (v) await pairs.delete(code); return json(404, { error: 'not_found' }); }
    await pairs.delete(code);
    return json(200, { s: v.s });
  }
  if (b.a === 'get') {
    if (!isKey(b.k)) return json(400, { error: 'bad_key' });
    const v = await data.get(b.k, { type: 'json' });
    // «¿hay algo nuevo?»: si el móvil ya tiene este rev, no hace falta mandar el paquete entero
    if (v && Number.isFinite(b.have) && b.have === v.rev) return json(200, { rev: v.rev, same: true });
    return json(200, v || { rev: 0 });
  }
  if (b.a === 'put') {
    if (!isKey(b.k) || typeof b.iv !== 'string' || typeof b.ct !== 'string') return json(400, { error: 'bad_put' });
    if (b.ct.length > MAX_CT) return json(413, { error: 'too_big' });
    // leer con su etiqueta (etag) y escribir solo si nadie lo cambió entretanto: dos subidas a la vez no pasan las dos
    let cur = null, etag;
    if (typeof data.getWithMetadata === 'function') { const r = await data.getWithMetadata(b.k, { type: 'json' }); cur = r && r.data; etag = r && r.etag; }
    else cur = await data.get(b.k, { type: 'json' });
    cur = cur || { rev: 0 };
    if ((+b.rev || 0) !== (cur.rev || 0)) return json(409, { rev: cur.rev || 0 }); // otro dispositivo guardó antes: que mezcle y vuelva
    const rev = (cur.rev || 0) + 1;
    const w = await data.setJSON(b.k, { rev, t: now, iv: b.iv, ct: b.ct }, etag ? { onlyIfMatch: etag } : cur.rev ? {} : { onlyIfNew: true });
    if (w && typeof w.modified === 'boolean') { if (!w.modified) return json(409, { rev: cur.rev || 0 }); }
    else {
      // versión de la librería sin escrituras condicionales: se relee; si lo que hay no es lo nuestro, otro escribió encima
      const after = await data.get(b.k, { type: 'json' });
      if (!after || after.rev !== rev || after.iv !== b.iv) return json(409, { rev: (after && after.rev) || 0 });
    }
    return json(200, { rev });
  }
  if (b.a === 'forget') {
    if (!isKey(b.k)) return json(400, { error: 'bad_key' });
    await data.delete(b.k);
    return json(200, { ok: true });
  }
  return json(400, { error: 'bad_action' });
};
