/* Un Apps Script de mentira para probar Codigo.gs en Node: Utilities, Propiedades, Drive,
   UrlFetchApp… hacen lo mínimo, en memoria. Datos inventados. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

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

  const Utilities = {
    DigestAlgorithm: { SHA_256: 'sha256' },
    computeHmacSha256Signature: (valor, clave) => firmados(crypto.createHmac('sha256', aBuffer(clave)).update(aBuffer(valor)).digest()),
    computeDigest: (alg, valor) => firmados(crypto.createHash(alg).update(String(valor), 'utf8').digest()),
    base64EncodeWebSafe: (b) => aBuffer(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
    base64DecodeWebSafe: (s) => firmados(Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
    newBlob: (d) => {
      const buf = typeof d === 'string' ? Buffer.from(d, 'utf8') : aBuffer(d);
      return { getBytes: () => firmados(buf), getDataAsString: () => buf.toString('utf8') };
    },
    getUuid: () => crypto.randomUUID(),
  };
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (k) => (props.has(k) ? props.get(k) : null),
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
  const ctx = {
    Utilities, PropertiesService, Drive,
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
  return { gs: ctx, props, archivos, llamadas, sesion, red, disparadores };
}

module.exports = { crear };
