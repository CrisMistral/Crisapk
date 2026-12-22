/* ─── VideoBot · Tu parte en Google (Apps Script) ───
   Se pega en script.google.com con la cuenta de Google de tu canal (ver videobot/GUIA.md).
   1. doGet: la pantalla del móvil (App.html), solo para ti.
   2. Las funciones sin «_» al final las llama esa pantalla: guardan tus trabajos y
      despiertan al robot de GitHub. Todas comprueban antes que eres tú.
   3. doPost: el robot pregunta y cuenta cómo va, con mensajes sellados con tu llave
      (VIDEOBOT_KEY): sin la llave no se puede leer ni falsificar nada.
   Ajustes guardados en «Propiedades del script»: VIDEOBOT_KEY, GITHUB_TOKEN, GITHUB_REPO,
   INSTAGRAM_TOKEN, API_URL y las carpetas de Drive. Nunca en el código. */

var VB = {
  REPO: 'CrisMistral/Crisapk',
  FLUJO: 'videobot.yml',
  RAMA: 'main',
  IG: 'https://graph.instagram.com',
  MAX_TRABAJOS: 30,
  DIAS_ORIGINAL: 7,
  VENTANA_MS: 10 * 60 * 1000,      // un mensaje del robot vale 10 minutos
  COLA_MAX_MS: 45 * 60 * 1000,     // si el robot no arranca en 45 min, algo va mal
  PARADO_MS: 25 * 60 * 1000        // si el robot no da señales en 25 min, se ha parado
};

/* ══════════ Pantalla ══════════ */

function doGet() {
  if (!soyYo_()) return ContentService.createTextOutput('VideoBot');
  return HtmlService.createHtmlOutputFromFile('App')
    .setTitle('VideoBot')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

function soyYo_() {
  try {
    var a = Session.getActiveUser().getEmail();
    return !!a && a === Session.getEffectiveUser().getEmail();
  } catch (e) { return false; }
}
function soloYo_() { if (!soyYo_()) throw new Error('No autorizado'); }

/** Al abrir la pantalla: prepara lo que falte y devuelve ajustes y trabajos. */
function inicio() {
  soloYo_();
  preparar_();
  return { ajustes: resumenAjustes_(), trabajos: listar_() };
}

/** Permiso para que el móvil suba el vídeo directamente a tu Drive (caduca en menos de 1 h). */
function permisoSubida() {
  soloYo_();
  return { token: ScriptApp.getOAuthToken(), carpeta: carpetas_(true).originales };
}

/** El vídeo ya está en Drive: crea el trabajo y despierta al robot. */
function enviar(d) {
  soloYo_();
  d = d || {};
  var cfg = config_();
  if (!cfg.github) throw new Error('Falta la llave de GitHub: ve a ⚙️ Ajustes.');
  if (!cfg.api) throw new Error('Falta la dirección del robot: ve a ⚙️ Ajustes.');
  var fileId = String(d.fileId || '');
  if (!/^[\w-]{10,}$/.test(fileId)) throw new Error('No encuentro el vídeo subido.');
  var f = Drive.Files.get(fileId, { fields: 'id,name,mimeType,size,trashed' });
  if (f.trashed) throw new Error('Ese vídeo está en la papelera de Drive.');
  if (!/^video\//.test(f.mimeType || '')) throw new Error('Eso no parece un vídeo (' + f.mimeType + ').');
  var j = {
    id: nuevoId_(),
    creado: Date.now(),
    nombre: String(d.nombre || f.name || 'vídeo').slice(0, 120),
    tamano: Number(f.size) || 0,
    duracion: Number(d.duracion) || 0,
    fileId: f.id,
    indicaciones: String(d.indicaciones || '').slice(0, 1500),
    plan: (d.plan && typeof d.plan === 'object') ? d.plan : {},
    estado: 'en cola', progreso: 0, paso: 'Despertando al robot…',
    resultados: {}, avisos: [], intentos: 0
  };
  conCandado_(function () {
    guardar_(j);
    var ids = indice_();
    ids.unshift(j.id);
    var p = PropertiesService.getScriptProperties();
    while (ids.length > VB.MAX_TRABAJOS) p.deleteProperty('T_' + ids.pop());
    p.setProperty('TRABAJOS', JSON.stringify(ids));
  });
  lanzar_(j);
  return vista_(leer_(j.id));
}

function estado() { soloYo_(); return listar_(); }

function reintentar(id) {
  soloYo_();
  var j = leer_(id);
  if (!j) throw new Error('Ese trabajo ya no existe.');
  if (j.originalBorrado) throw new Error('El vídeo original ya se borró de Drive: vuelve a subirlo.');
  conCandado_(function () {
    j = leer_(id);
    j.estado = 'en cola'; j.progreso = 0; j.paso = 'Despertando al robot…'; j.error = null;
    guardar_(j);
  });
  lanzar_(j);
  return vista_(leer_(id));
}

/** Quita un trabajo de la lista y manda su vídeo original a la papelera de Drive. */
function quitar(id) {
  soloYo_();
  conCandado_(function () {
    var j = leer_(id);
    if (j && j.fileId && !j.originalBorrado) { try { Drive.Files.update({ trashed: true }, j.fileId); } catch (e) {} }
    var p = PropertiesService.getScriptProperties();
    p.deleteProperty('T_' + id);
    p.setProperty('TRABAJOS', JSON.stringify(indice_().filter(function (x) { return x !== id; })));
  });
  return listar_();
}

function guardarAjustes(d) {
  soloYo_();
  d = d || {};
  var p = PropertiesService.getScriptProperties();
  var limpio = function (x) { return String(x || '').replace(/\s+/g, ''); };
  if (limpio(d.github)) p.setProperty('GITHUB_TOKEN', limpio(d.github));
  if (limpio(d.repo)) p.setProperty('GITHUB_REPO', limpio(d.repo).replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/, '').replace(/\/+$/, ''));
  if (limpio(d.instagram)) { p.setProperty('INSTAGRAM_TOKEN', limpio(d.instagram)); p.setProperty('INSTAGRAM_FECHA', String(Date.now())); p.deleteProperty('INSTAGRAM_AVISO'); }
  if (limpio(d.api)) {
    var u = limpio(d.api).replace(/\/dev$/, '/exec');
    if (!/^https:\/\/script\.google\.com\/(a\/macros\/[^\/]+|macros)\/s\/[\w-]+\/exec$/.test(u)) throw new Error('La dirección del robot tiene que ser la del despliegue, la que acaba en /exec.');
    p.setProperty('API_URL', u);
  }
  return comprobar();
}

/** Mira que todo esté conectado y lo cuenta en palabras sencillas. */
function comprobar() {
  soloYo_();
  preparar_();
  var cfg = config_(), r = { ajustes: resumenAjustes_() };
  try {
    var c = YouTube.Channels.list('snippet', { mine: true });
    r.youtube = (c.items && c.items.length) ? { ok: true, texto: 'Canal: ' + c.items[0].snippet.title }
      : { ok: false, texto: 'Esta cuenta de Google no tiene canal de YouTube. Crea uno en youtube.com con esta misma cuenta.' };
  } catch (e) { r.youtube = { ok: false, texto: 'No puedo ver tu canal: ' + e.message }; }

  if (!cfg.github) r.github = { ok: false, texto: 'Falta la llave de GitHub.' };
  else {
    var g = UrlFetchApp.fetch('https://api.github.com/repos/' + cfg.repo + '/actions/workflows/' + VB.FLUJO, { headers: cabecerasGithub_(cfg), muteHttpExceptions: true });
    r.github = g.getResponseCode() === 200 ? { ok: true, texto: 'Conectado. El robot está en ' + cfg.repo + '.' }
      : { ok: false, texto: explicarGithub_(g.getResponseCode(), g.getContentText()) };
  }

  if (!cfg.instagram) r.instagram = { ok: false, texto: 'Falta la llave de Instagram.' };
  else {
    var i = UrlFetchApp.fetch(VB.IG + '/me?fields=user_id,username&access_token=' + encodeURIComponent(cfg.instagram), { muteHttpExceptions: true });
    var ij = jsonSeguro_(i.getContentText());
    r.instagram = (i.getResponseCode() === 200 && ij.username) ? { ok: true, texto: 'Conectado como @' + ij.username + '.' }
      : { ok: false, texto: 'Instagram dice: ' + ((ij.error && ij.error.message) || ('error ' + i.getResponseCode())) };
  }

  if (!cfg.api) r.api = { ok: false, texto: 'Falta la dirección del robot (el segundo despliegue).' };
  else {
    var ok = false;
    try {
      var a = UrlFetchApp.fetch(cfg.api, { method: 'post', contentType: 'application/json', payload: JSON.stringify({ s: sellar_({ accion: 'hola', t: Date.now() }) }), muteHttpExceptions: true, followRedirects: true });
      var aj = jsonSeguro_(a.getContentText());
      ok = !!(aj.s && abrir_(aj.s).datos.hola);
    } catch (e) { ok = false; }
    r.api = ok ? { ok: true, texto: 'El robot puede hablar con tu Google.' }
      : { ok: false, texto: 'Esa dirección no contesta como debe: en su despliegue, «Quién tiene acceso» tiene que ser «Cualquier usuario».' };
  }
  return r;
}

/** Cada día (lo programa preparar_): renueva la llave de Instagram, avisa de trabajos parados
    y manda a la papelera los vídeos originales de hace más de 7 días. */
function tareaDiaria() {
  var p = PropertiesService.getScriptProperties();
  var tok = p.getProperty('INSTAGRAM_TOKEN'), fecha = Number(p.getProperty('INSTAGRAM_FECHA')) || 0;
  if (tok && Date.now() - fecha > 3 * 864e5) {
    var r = UrlFetchApp.fetch(VB.IG + '/refresh_access_token?grant_type=ig_refresh_token&access_token=' + encodeURIComponent(tok), { muteHttpExceptions: true });
    var j = jsonSeguro_(r.getContentText());
    if (r.getResponseCode() === 200 && j.access_token) {
      p.setProperty('INSTAGRAM_TOKEN', j.access_token);
      p.setProperty('INSTAGRAM_FECHA', String(Date.now()));
      p.deleteProperty('INSTAGRAM_AVISO');
    } else {
      p.setProperty('INSTAGRAM_AVISO', 'No he podido renovar la llave de Instagram: ' + ((j.error && j.error.message) || r.getResponseCode()));
    }
  }
  listar_();   // marca los parados
  conCandado_(function () {
    indice_().forEach(function (id) {
      var t = leer_(id);
      if (!t || !t.fileId || t.originalBorrado) return;
      if ((t.estado === 'listo' || t.estado === 'error') && Date.now() - t.creado > VB.DIAS_ORIGINAL * 864e5) {
        try { Drive.Files.update({ trashed: true }, t.fileId); } catch (e) {}
        t.originalBorrado = true;
        guardar_(t);
      }
    });
  });
}

/* ══════════ El robot (GitHub) ══════════ */

function doPost(e) {
  var r;
  try {
    var cuerpo = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var m = abrir_(cuerpo.s);
    if (!m || Math.abs(Date.now() - Number(m.t)) > VB.VENTANA_MS) throw new Error('Mensaje caducado: ¿la hora del robot está mal?');
    r = { ok: true, datos: atender_(m) };
  } catch (err) {
    r = { ok: false, error: String((err && err.message) || err) };
  }
  var salida;
  try { salida = { s: sellar_(r) }; } catch (e2) { salida = { ok: false }; }
  return ContentService.createTextOutput(JSON.stringify(salida)).setMimeType(ContentService.MimeType.JSON);
}

function atender_(m) {
  if (m.accion === 'hola') return { hola: true };
  var id = String(m.trabajo || '');
  if (!/^[a-z0-9]{6,32}$/.test(id)) throw new Error('Trabajo no válido');
  if (m.accion === 'token') return { google: ScriptApp.getOAuthToken() };
  return conCandado_(function () {
    var j = leer_(id);
    if (!j) throw new Error('Ese trabajo ya no existe');
    if (m.accion === 'trabajo') {
      j.estado = 'procesando'; j.progreso = 1; j.paso = 'El robot ha empezado'; j.error = null;
      j.actualizado = Date.now(); j.intentos = (j.intentos || 0) + 1;
      j.ejecucion = String(m.ejecucion || '').slice(0, 200);
      guardar_(j);
      return {
        trabajo: { id: j.id, nombre: j.nombre, fileId: j.fileId, plan: j.plan, resultados: j.resultados || {} },
        google: ScriptApp.getOAuthToken(),
        instagram: config_().instagram,
        carpetaListos: carpetas_(false).listos
      };
    }
    if (m.accion === 'progreso') {
      if (['procesando', 'listo', 'error'].indexOf(m.estado) >= 0) j.estado = m.estado;
      if (typeof m.progreso === 'number' && isFinite(m.progreso)) j.progreso = Math.max(0, Math.min(100, Math.round(m.progreso)));
      if (m.paso != null) j.paso = String(m.paso).slice(0, 200);
      if (m.error !== undefined) j.error = m.error ? String(m.error).slice(0, 600) : null;
      if (m.avisos) j.avisos = [].concat(m.avisos).slice(0, 6).map(function (x) { return String(x).slice(0, 300); });
      if (m.resultados && typeof m.resultados === 'object') {
        j.resultados = j.resultados || {};
        Object.keys(m.resultados).slice(0, 8).forEach(function (k) { j.resultados[k] = soloTextos_(m.resultados[k]); });
      }
      j.actualizado = Date.now();
      guardar_(j);
      return { ok: true };
    }
    throw new Error('Acción desconocida');
  });
}

function lanzar_(j) {
  var cfg = config_();
  var cuerpo = { ref: VB.RAMA, inputs: { trabajo: j.id, sello: sellar_({ api: cfg.api, trabajo: j.id, t: Date.now() }) } };
  var r = UrlFetchApp.fetch('https://api.github.com/repos/' + cfg.repo + '/actions/workflows/' + VB.FLUJO + '/dispatches', {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(cuerpo),
    headers: cabecerasGithub_(cfg), muteHttpExceptions: true
  });
  var code = r.getResponseCode();
  conCandado_(function () {
    var x = leer_(j.id);
    if (!x) return;
    if (code === 204 || code === 200) { x.paso = 'Esperando al robot (1-2 minutos)…'; x.lanzado = Date.now(); }
    else { x.estado = 'error'; x.error = explicarGithub_(code, r.getContentText()); }
    guardar_(x);
  });
}

function cabecerasGithub_(cfg) {
  return { Authorization: 'Bearer ' + cfg.github, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
}

function explicarGithub_(code, texto) {
  if (code === 401) return 'La llave de GitHub no vale o ha caducado: crea otra y pégala en ⚙️ Ajustes.';
  if (code === 403) return 'La llave de GitHub no tiene permiso: necesita «Actions: Read and write».';
  if (code === 404) return 'GitHub no encuentra el robot: ¿está publicado en main y la llave es de ese repositorio?';
  if (code === 422) return 'GitHub no acepta la orden: ¿está el robot publicado en la rama main?';
  return 'GitHub ha contestado ' + code + ': ' + String(texto || '').slice(0, 200);
}

/* ══════════ Trabajos ══════════ */

function nuevoId_() {
  return (Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 8)).toLowerCase();
}
function indice_() { return jsonSeguro_(PropertiesService.getScriptProperties().getProperty('TRABAJOS'), []); }
function leer_(id) { return jsonSeguro_(PropertiesService.getScriptProperties().getProperty('T_' + id), null); }

/** Guarda un trabajo (cada propiedad admite unos 9 KB: si no cabe, recorta lo largo). */
function guardar_(j) {
  var txt = JSON.stringify(j);
  if (Utilities.newBlob(txt).getBytes().length > 8500) {
    j.indicaciones = String(j.indicaciones || '').slice(0, 300);
    if (j.plan && j.plan.texto) j.plan.texto = String(j.plan.texto).slice(0, 1800);
    txt = JSON.stringify(j);
  }
  PropertiesService.getScriptProperties().setProperty('T_' + j.id, txt);
}

function listar_() {
  var ahora = Date.now(), out = [];
  conCandado_(function () {
    indice_().forEach(function (id) {
      var j = leer_(id);
      if (!j) return;
      var parado = (j.estado === 'en cola' && j.lanzado && ahora - j.lanzado > VB.COLA_MAX_MS) ||
        (j.estado === 'procesando' && ahora - (j.actualizado || j.creado) > VB.PARADO_MS);
      if (parado) {
        j.error = (j.estado === 'en cola' ? 'El robot no ha llegado a empezar.' : 'El robot se ha parado a medias.') + ' Dale a «Reintentar».';
        j.estado = 'error';
        guardar_(j);
      }
      out.push(vista_(j));
    });
  });
  return out;
}

function vista_(j) {
  if (!j) return null;
  return {
    id: j.id, creado: j.creado, nombre: j.nombre, tamano: j.tamano, duracion: j.duracion,
    estado: j.estado, progreso: j.progreso, paso: j.paso, error: j.error || null,
    avisos: j.avisos || [], resultados: j.resultados || {}, plan: j.plan || {},
    indicaciones: j.indicaciones || '', fileId: j.fileId, originalBorrado: !!j.originalBorrado,
    ejecucion: j.ejecucion || ''
  };
}

function soloTextos_(o) {
  var r = {};
  if (!o || typeof o !== 'object') return r;
  Object.keys(o).slice(0, 12).forEach(function (k) {
    var v = o[k];
    if (typeof v === 'string') r[k] = v.slice(0, 2300);
    else if (typeof v === 'number' || typeof v === 'boolean') r[k] = v;
  });
  return r;
}

function conCandado_(fn) {
  var l = LockService.getScriptLock();
  l.waitLock(20000);
  try { return fn(); } finally { l.releaseLock(); }
}

/* ══════════ Preparación y ajustes ══════════ */

function config_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  return {
    github: p.GITHUB_TOKEN || '', repo: p.GITHUB_REPO || VB.REPO, instagram: p.INSTAGRAM_TOKEN || '',
    api: p.API_URL || '', llave: p.VIDEOBOT_KEY || '', avisoInstagram: p.INSTAGRAM_AVISO || ''
  };
}

function resumenAjustes_() {
  var c = config_();
  return {
    llave: c.llave, repo: c.repo, api: c.api,
    hayGithub: !!c.github, hayInstagram: !!c.instagram,
    avisoInstagram: c.avisoInstagram,
    listo: !!(c.github && c.api && c.llave)
  };
}

/** La primera vez: crea tu llave secreta, las carpetas de Drive y la tarea diaria. */
function preparar_() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('VIDEOBOT_KEY')) p.setProperty('VIDEOBOT_KEY', nuevaLlave_());
  carpetas_(true);
  var hay = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'tareaDiaria'; });
  if (!hay) ScriptApp.newTrigger('tareaDiaria').timeBased().everyDays(1).atHour(4).create();
}

/** Carpetas «VideoBot/Originales» y «VideoBot/Listos» en tu Drive. */
function carpetas_(comprobar) {
  var p = PropertiesService.getScriptProperties();
  var raiz = carpeta_(p, 'CARPETA_RAIZ', 'VideoBot', null, comprobar);
  return {
    originales: carpeta_(p, 'CARPETA_ORIGINALES', 'Originales', raiz, comprobar),
    listos: carpeta_(p, 'CARPETA_LISTOS', 'Listos', raiz, comprobar)
  };
}

function carpeta_(p, clave, nombre, padre, comprobar) {
  var id = p.getProperty(clave);
  if (id && !comprobar) return id;
  if (id) {
    try { if (!Drive.Files.get(id, { fields: 'id,trashed' }).trashed) return id; } catch (e) {}
  }
  var meta = { name: nombre, mimeType: 'application/vnd.google-apps.folder' };
  if (padre) meta.parents = [padre];
  var nueva = Drive.Files.create(meta);
  p.setProperty(clave, nueva.id);
  return nueva.id;
}

function jsonSeguro_(t, defecto) {
  try { var v = JSON.parse(t); return v == null ? (defecto === undefined ? {} : defecto) : v; }
  catch (e) { return defecto === undefined ? {} : defecto; }
}

/* ══════════ Sello (igual que worker/lib/sello.js) ══════════
   Cifrado con bloques HMAC-SHA256 y firma HMAC-SHA256: lo que viaja por GitHub solo lo
   entienden quien tiene la llave VIDEOBOT_KEY. */

function nuevaLlave_() {
  var semilla = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Date.now(), Math.random()].join('|');
  return b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, semilla));
}
function bytes_(s) { return Utilities.newBlob(String(s)).getBytes(); }
function hmac_(clave, datos) { return Utilities.computeHmacSha256Signature(datos, clave); }
function b64_(b) { return Utilities.base64EncodeWebSafe(b).replace(/=+$/, ''); }
function deB64_(s) { s = String(s || '').trim(); while (s.length % 4) s += '='; return Utilities.base64DecodeWebSafe(s); }
function u32_(i) {
  return [(i >>> 24) & 255, (i >>> 16) & 255, (i >>> 8) & 255, i & 255].map(function (x) { return x > 127 ? x - 256 : x; });
}
function claves_() {
  var llave = PropertiesService.getScriptProperties().getProperty('VIDEOBOT_KEY');
  if (!llave) throw new Error('Falta la llave VIDEOBOT_KEY');
  var m = deB64_(llave);
  return { kc: hmac_(m, bytes_('videobot-cifrar')), kf: hmac_(m, bytes_('videobot-firmar')) };
}
function flujo_(kc, nonce, n) {
  var out = [];
  for (var i = 0; out.length < n; i++) Array.prototype.push.apply(out, hmac_(kc, nonce.concat(u32_(i))));
  return out.slice(0, n);
}
function sellar_(datos) {
  var k = claves_();
  var nonce = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + '|' + Date.now() + '|' + Math.random()).slice(0, 16);
  var claro = bytes_(JSON.stringify(datos));
  var ks = flujo_(k.kc, nonce, claro.length);
  var c = claro.map(function (b, i) { return b ^ ks[i]; });
  return b64_(nonce.concat(c, hmac_(k.kf, nonce.concat(c))));
}
function abrir_(sello) {
  var k = claves_();
  var t = deB64_(sello);
  if (t.length < 48) throw new Error('Mensaje sellado roto');
  var nonce = t.slice(0, 16), c = t.slice(16, t.length - 32), firma = t.slice(t.length - 32);
  var bien = hmac_(k.kf, nonce.concat(c)), dif = 0;
  for (var i = 0; i < 32; i++) dif |= (firma[i] ^ bien[i]);
  if (dif) throw new Error('Sello no válido');
  var ks = flujo_(k.kc, nonce, c.length);
  return JSON.parse(Utilities.newBlob(c.map(function (b, i) { return b ^ ks[i]; })).getDataAsString('UTF-8'));
}
