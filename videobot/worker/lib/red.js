/* ─── Red: pedir cosas a internet, descargar y subir archivos grandes ───
   Sin dependencias. Reintenta fallos de red; las subidas grandes usan el sistema «reanudable»
   de Google (si se corta, pregunta cuánto ha llegado y sigue desde ahí). */
'use strict';
const fs = require('fs');
const http = require('http');
const https = require('https');

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const modulo = (url) => (String(url).startsWith('https:') ? https : http);

/** Petición pequeña. Reintenta fallos de red y respuestas 5xx/429 (salvo `reintentar: false`). */
async function pedir(url, { method = 'GET', headers = {}, json, form, body, intentos = 4, timeout = 90000, reintentar = true } = {}) {
  const h = Object.assign({}, headers);
  let cuerpo = body;
  if (json !== undefined) { cuerpo = JSON.stringify(json); h['Content-Type'] = 'application/json; charset=UTF-8'; }
  if (form) { cuerpo = new URLSearchParams(form).toString(); h['Content-Type'] = 'application/x-www-form-urlencoded'; }
  const max = reintentar ? intentos : 1;
  let ultimo;
  for (let i = 0; i < max; i++) {
    try {
      const r = await fetch(url, { method, headers: h, body: cuerpo, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
      const texto = await r.text();
      const resp = { status: r.status, ok: r.ok, headers: r.headers, texto, json: () => JSON.parse(texto) };
      if ((r.status >= 500 || r.status === 429) && i < max - 1) { ultimo = resp; await espera(1500 * 2 ** i); continue; }
      return resp;
    } catch (e) {
      ultimo = e;
      if (i < max - 1) await espera(1500 * 2 ** i);
    }
  }
  if (ultimo instanceof Error) throw new Error('Sin conexión con ' + new URL(url).host + ' (' + (ultimo.cause && ultimo.cause.code || ultimo.name) + ')');
  return ultimo;
}

/** Explica en palabras un error de una API de Google. */
function errorGoogle(r, que) {
  let j = {};
  try { j = JSON.parse(r.texto); } catch (e) { /* no era JSON */ }
  const e = j.error || {};
  const razon = (e.errors && e.errors[0] && e.errors[0].reason) || e.status || '';
  const msj = e.message || ('HTTP ' + r.status);
  const err = new Error(explicarGoogle(r.status, razon, msj, que));
  err.status = r.status; err.razon = razon;
  return err;
}
function explicarGoogle(status, razon, msj, que) {
  if (status === 401) return `El permiso de Google ha caducado (${que}).`;
  if (/quotaExceeded|uploadLimitExceeded|dailyLimitExceeded|rateLimitExceeded/.test(razon)) return `YouTube dice que has llegado al límite de subidas por hoy. Prueba mañana con «Reintentar».`;
  if (/youtubeSignupRequired/.test(razon)) return 'Esta cuenta de Google no tiene canal de YouTube: créalo en youtube.com con la misma cuenta.';
  if (/notFound/.test(razon) || status === 404) return `No encuentro el archivo en tu Drive (${que}). ¿Lo has borrado?`;
  if (/storageQuotaExceeded/.test(razon)) return 'Tu Google Drive está lleno: libera espacio y dale a «Reintentar».';
  return `${que}: ${msj}`;
}

/** Descarga a un archivo, siguiendo redirecciones. `cabeceras()` da las cabeceras (permiso fresco). */
async function descargar(url, destino, { cabeceras = async () => ({}), alProgreso, intentos = 4 } = {}) {
  let ultimo, nuevo = false;
  for (let i = 0; i < intentos; i++) {
    try {
      return await descargarUnaVez(url, destino, await cabeceras(nuevo), alProgreso, 6);
    } catch (e) {
      ultimo = e;
      nuevo = e.status === 401;                      // permiso caducado: pedir otro
      if ((e.definitivo && !nuevo) || i === intentos - 1) break;
      await espera(nuevo ? 500 : 2000 * 2 ** i);
    }
  }
  throw ultimo;
}

function descargarUnaVez(url, destino, cabeceras, alProgreso, saltos) {
  return new Promise((resolve, reject) => {
    const req = modulo(url).get(url, { headers: cabeceras, timeout: 120000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && saltos > 0) {
        res.resume();
        const siguiente = new URL(res.headers.location, url).toString();
        const mismoSitio = new URL(siguiente).host === new URL(url).host;
        const h = Object.assign({}, cabeceras);
        if (!mismoSitio) delete h.Authorization;   // el permiso no viaja a otros sitios
        return resolve(descargarUnaVez(siguiente, destino, h, alProgreso, saltos - 1));
      }
      if (res.statusCode !== 200) {
        let texto = '';
        res.setEncoding('utf8');
        res.on('data', (c) => { if (texto.length < 20000) texto += c; });
        res.on('end', () => {
          const err = errorGoogle({ status: res.statusCode, texto }, 'descargar el vídeo');
          err.definitivo = res.statusCode >= 400 && res.statusCode < 500 && res.statusCode !== 429;
          reject(err);
        });
        return;
      }
      const total = Number(res.headers['content-length']) || 0;
      let llevo = 0;
      const out = fs.createWriteStream(destino);
      res.on('data', (c) => { llevo += c.length; if (alProgreso) alProgreso(llevo, total); });
      res.on('error', reject);
      out.on('error', reject);
      out.on('finish', () => {
        if (total && llevo !== total) return reject(new Error('La descarga se cortó a medias.'));
        resolve({ bytes: llevo });
      });
      res.pipe(out);
    });
    req.on('timeout', () => req.destroy(new Error('La descarga se ha quedado parada.')));
    req.on('error', reject);
  });
}

/** Subida «reanudable» de Google (YouTube y Drive): crea la sesión y manda el archivo; si se
    corta, pregunta cuánto ha llegado y sigue. Devuelve el JSON final. */
async function subidaReanudable({ inicio, metadatos, archivo, tipo, token, alProgreso, que }) {
  const tam = fs.statSync(archivo).size;
  const r = await pedir(inicio, {
    method: 'POST', json: metadatos, intentos: 4,
    headers: { Authorization: 'Bearer ' + (await token()), 'X-Upload-Content-Length': String(tam), 'X-Upload-Content-Type': tipo },
  });
  if (r.status !== 200 || !r.headers.get('location')) throw errorGoogle(r, que);
  const sesion = r.headers.get('location');
  let desde = 0, nuevo = false;
  for (let intento = 0; intento < 12; intento++) {
    let res = null;
    try {
      res = await enviarBytes(sesion, archivo, desde, tam, tipo, await token(nuevo), alProgreso);
    } catch (e) { res = null; }
    if (res && (res.status === 200 || res.status === 201)) return JSON.parse(res.texto || '{}');
    if (res && res.status === 404) throw new Error(`La subida (${que}) caducó: dale a «Reintentar».`);
    if (res && res.status >= 400 && res.status < 500 && ![401, 408, 429].includes(res.status)) throw errorGoogle(res, que);
    nuevo = !!res && res.status === 401;             // permiso caducado: pedir otro
    await espera(nuevo ? 500 : Math.min(30000, 1000 * 2 ** intento));
    const st = await estadoSubida(sesion, tam, await token(nuevo));
    if (st.json) return st.json;
    desde = st.siguiente;
  }
  throw new Error(`No he podido terminar de subir (${que}).`);
}

function enviarBytes(sesion, archivo, desde, tam, tipo, token, alProgreso) {
  return new Promise((resolve, reject) => {
    const cab = { 'Content-Length': String(tam - desde), 'Content-Type': tipo, Authorization: 'Bearer ' + token };
    if (tam > 0) cab['Content-Range'] = `bytes ${desde}-${tam - 1}/${tam}`;
    const req = modulo(sesion).request(sesion, { method: 'PUT', headers: cab, timeout: 180000 }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (texto.length < 200000) texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, texto, range: res.headers.range }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('La subida se ha quedado parada.')));
    req.on('error', reject);
    if (tam - desde <= 0) return req.end();
    const lector = fs.createReadStream(archivo, { start: desde });
    let llevo = desde;
    lector.on('data', (c) => { llevo += c.length; if (alProgreso) alProgreso(llevo, tam); });
    lector.on('error', (e) => req.destroy(e));
    lector.pipe(req);
  });
}

async function estadoSubida(sesion, tam, token) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await new Promise((resolve, reject) => {
        const req = modulo(sesion).request(sesion, { method: 'PUT', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${tam}`, Authorization: 'Bearer ' + token }, timeout: 60000 }, (res) => {
          let texto = '';
          res.setEncoding('utf8');
          res.on('data', (c) => { texto += c; });
          res.on('end', () => resolve({ status: res.statusCode, texto, range: res.headers.range }));
        });
        req.on('timeout', () => req.destroy(new Error('sin respuesta')));
        req.on('error', reject);
        req.end();
      });
      if (r.status === 200 || r.status === 201) return { json: JSON.parse(r.texto || '{}') };
      if (r.status === 401) throw Object.assign(new Error(`El permiso de Google ha caducado y no he podido renovarlo.`), { definitivo: true });
      if (r.status === 308) {
        const m = /bytes=0-(\d+)/.exec(r.range || '');
        return { siguiente: m ? Number(m[1]) + 1 : 0 };
      }
      if (r.status === 404) throw Object.assign(new Error('La subida caducó: dale a «Reintentar».'), { definitivo: true });
    } catch (e) {
      if (e.definitivo) throw e;
    }
    await espera(2000 * 2 ** i);
  }
  throw new Error('No consigo saber cuánto se ha subido.');
}

module.exports = { pedir, descargar, subidaReanudable, errorGoogle, espera };
