/* Un Apps Script de mentira para probar Codigo.gs en Node: Utilities, Propiedades, Drive,
   UrlFetchApp… hacen lo mínimo, en memoria. Datos inventados. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const zlib = require('zlib');

const firmados = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const aBuffer = (arr) => Buffer.from(Array.from(arr, (b) => b & 255));

function crear(opciones = {}) {
  const props = new Map(Object.entries(opciones.propiedades || {}));
  const archivos = new Map();
  const llamadas = [];
  const sesion = { activo: 'yo@ejemplo.com', efectivo: 'yo@ejemplo.com' };
  let tokens = 0;
  const disparadores = [];
  const red = { responder: opciones.red || (() => ({ code: 404, body: '' })) };
  // cuántas veces seguidas falla Propiedades o computeDigest (como cuando Google va mal)
  const averias = { propiedades: 0, digest: 0 };

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeHmacSha256Signature: (valor, clave) => firmados(crypto.createHmac('sha256', aBuffer(clave)).update(aBuffer(valor)).digest()),
    computeDigest: (alg, valor) => {
      if (averias.digest > 0) { averias.digest--; throw new Error('Servicio no disponible por ahora: Utilities'); }
      return firmados(crypto.createHash(alg).update(String(valor), 'utf8').digest());
    },
    base64EncodeWebSafe: (b) => aBuffer(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64DecodeWebSafe: (s) => firmados(Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    newBlob: (d) => {
      const buf = typeof d === 'string' ? Buffer.from(d, 'utf8') : aBuffer(d);
      return { getBytes: () => firmados(buf), getDataAsString: () => buf.toString('utf8') };
    },
    getUuid: () => crypto.randomUUID(),
    gzip: (blob) => Utilities.newBlob(firmados(zlib.gzipSync(aBuffer(blob.getBytes())))),
  };
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => {
        if (averias.propiedades > 0) { averias.propiedades--; throw new Error('Servicio no disponible por ahora: Propiedades'); }
        return props.has(k) ? props.get(k) : null;
      },
      setProperty: (k, v) => { if (String(v).length > 9216) throw new Error('propiedad demasiado grande'); props.set(k, String(v)); },
      setProperties: (o) => { for (const [k, v] of Object.entries(o)) props.set(k, String(v)); },
      deleteProperty: (k) => props.delete(k),
      getProperties: () => Object.fromEntries(props),
    }),
  };
  const Drive = {
    Files: {
      get: (id) => { if (!archivos.has(id)) throw new Error('File not found: ' + id); return Object.assign({}, archivos.get(id)); },
      create: (meta) => { const id = 'carpeta' + (archivos.size + 1) + 'xxxxxxxx'; archivos.set(id, Object.assign({ id, trashed: false }, meta)); return { id }; },
      update: (cambio, id) => { Object.assign(archivos.get(id), cambio); return archivos.get(id); },
    },
  };
  const cache = new Map();
  const CacheService = {
    getScriptCache: () => ({
      get: (k) => { const v = cache.get(k); return v && v.hasta > Date.now() ? v.valor : null; },
      put: (k, v, segundos) => { cache.set(k, { valor: String(v), hasta: Date.now() + (segundos || 600) * 1000 }); },
    }),
  };
  const ctx = {
    Utilities, PropertiesService, Drive, CacheService,
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Session: {
      getActiveUser: () => ({ getEmail: () => sesion.activo }),
      getEffectiveUser: () => ({ getEmail: () => sesion.efectivo }),
    },
    ScriptApp: {
      getOAuthToken: () => 'token-google-' + (++tokens),
      getProjectTriggers: () => disparadores.map((f) => ({ getHandlerFunction: () => f })),
      newTrigger: (f) => { const c = { timeBased: () => c, everyDays: () => c, atHour: () => c, create: () => disparadores.push(f) }; return c; },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (t) => ({ texto: t, setMimeType() { return this; }, getContent() { return t; } }),
    },
    HtmlService: {
      createHtmlOutputFromFile: (n) => { const o = { archivo: n, setTitle: () => o, addMetaTag: () => o }; return o; },
      createHtmlOutput: (html) => { const o = { html, setTitle: () => o, addMetaTag: () => o, getContent: () => html }; return o; },
    },
    UrlFetchApp: {
      fetch: (url, o = {}) => {
        llamadas.push({ url, opciones: o });
        const r = red.responder(url, o) || { code: 404, body: '' };
        return { getResponseCode: () => r.code, getContentText: () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
      },
    },
    YouTube: { Channels: { list: () => ({ items: [{ snippet: { title: 'Canal de prueba' } }] }) } },
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Codigo.gs'), 'utf8'), ctx, { filename: 'Codigo.gs' });
  return { gs: ctx, props, archivos, llamadas, sesion, red, disparadores, averias };
}

module.exports = { crear };
