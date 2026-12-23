/* ─── VideoBot · Tu parte en Google (Apps Script) ───
   Se pega en script.google.com con la cuenta de Google de tu canal (ver videobot/GUIA.md).
   1. doGet: la pantalla del móvil (App.html), solo para ti.
   2. Las funciones sin «_» al final las llama esa pantalla: guardan tus trabajos y
      despiertan al robot de GitHub. Todas comprueban antes que eres tú.
   3. doPost: el robot pregunta y cuenta cómo va, con mensajes sellados con tu llave
      (VIDEOBOT_KEY): sin la llave no se puede leer ni falsificar nada.
   Ajustes guardados en «Propiedades del script»: VIDEOBOT_KEY, GITHUB_TOKEN, GITHUB_REPO,
   INSTAGRAM_TOKEN, API_URL, TIKTOK_* y las carpetas de Drive. Nunca en el código.
   4. TikTok: «Conectar TikTok» abre el permiso oficial de TikTok, que vuelve a la dirección
      del robot (doGet con ?code=…&state=…) y aquí se guarda la llave.
   5. La app del móvil (videobot/app/) también llama a doPost, con SU llave (VIDEOBOT_APP, que
      solo está aquí y en tu móvil, nunca en GitHub). Solo puede pedir lo mismo que la pantalla
      (inicio, enviar, estado…), nunca lo del robot. Cada mensaje vale una vez y 10 minutos. */

var VB = {
  REPO: 'CrisMistral/Crisapk',
  FLUJO: 'videobot.yml',
  RAMA: 'main',
  IG: 'https://graph.instagram.com',
  TT: 'https://open.tiktokapis.com',
  TT_PERMISO: 'https://www.tiktok.com/v2/auth/authorize/',
  TT_ALCANCE: 'user.info.basic,video.upload',
  APP_URL: 'https://fantastic-arithmetic-ef000d.netlify.app/videobot/app/',
  MAX_TRABAJOS: 30,
  DIAS_ORIGINAL: 7,
  VENTANA_MS: 10 * 60 * 1000,      // un mensaje del robot vale 10 minutos
  COLA_MAX_MS: 45 * 60 * 1000,     // si el robot no arranca en 45 min, algo va mal
  PARADO_MS: 25 * 60 * 1000        // si el robot no da señales en 25 min, se ha parado
};

/* ══════════ Pantalla ══════════ */

function doGet(e) {
  var q = (e && e.parameter) || {};
  if (q.state && (q.code || q.error)) return volverDeTiktok_(q);
  if (!soyYo_()) return ContentService.createTextOutput('VideoBot');
  return HtmlService.createHtmlOutputFromFile('App')
    .setTitle('VideoBot')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** Solo es verdad dentro de una petición de la app con su llave buena (ver atenderApp_). */
var DESDE_APP_ = false;

function soyYo_() {
  if (DESDE_APP_) return true;
  try {
    var a = Session.getActiveUser().getEmail();
    return !!a && a === Session.getEffectiveUser().getEmail();
  } catch (e) { return false; }
}
function soloYo_() { if (!soyYo_()) throw new Error('No autorizado'); }

/** Al abrir la pantalla: prepara lo que falte y devuelve ajustes, trabajos y tus últimas opciones. */
function inicio() {
  soloYo_();
  preparar_();
  return { ajustes: resumenAjustes_(), trabajos: listar_(), preferencias: preferencias_() };
}

/** Permiso para que el móvil suba el vídeo directamente a tu Drive (caduca en menos de 1 h). */
function permisoSubida() {
  soloYo_();
  return { token: ScriptApp.getOAuthToken(), carpeta: carpetas_(true).originales };
}

/** El vídeo ya está en Drive (o es un reel de tu Instagram): crea el trabajo y despierta al robot. */
function enviar(d) {
  soloYo_();
  d = d || {};
  var cfg = config_();
  if (!cfg.github) throw new Error('Falta la llave de GitHub: ve a ⚙️ Ajustes.');
  if (!cfg.api) throw new Error('Falta la dirección del robot: ve a ⚙️ Ajustes.');
  var j = {
    id: nuevoId_(),
    creado: Date.now(),
    duracion: Number(d.duracion) || 0,
    indicaciones: String(d.indicaciones || '').slice(0, 1500),
    plan: (d.plan && typeof d.plan === 'object') ? d.plan : {},
    estado: 'en cola', progreso: 0, paso: 'Despertando al robot…',
    resultados: {}, avisos: [], intentos: 0
  };
  if (d.instagram) {
    // un reel que ya está en tu Instagram: el robot lo baja de ahí
    var mid = String(d.instagram);
    if (!/^\d{5,30}$/.test(mid)) throw new Error('No encuentro ese reel.');
    if (!cfg.instagram) throw new Error('Falta la llave de Instagram: ve a ⚙️ Ajustes.');
    j.origen = { instagram: mid };
    j.nombre = String(d.nombre || 'Reel de Instagram').slice(0, 120);
    j.tamano = 0;
    marcarReel_(mid);
  } else {
    var fileId = String(d.fileId || '');
    if (!/^[\w-]{10,}$/.test(fileId)) throw new Error('No encuentro el vídeo subido.');
    var f = Drive.Files.get(fileId, { fields: 'id,name,mimeType,size,trashed' });
    if (f.trashed) throw new Error('Ese vídeo está en la papelera de Drive.');
    if (!/^video\//.test(f.mimeType || '')) throw new Error('Eso no parece un vídeo (' + f.mimeType + ').');
    j.fileId = f.id;
    j.nombre = String(d.nombre || f.name || 'vídeo').slice(0, 120);
    j.tamano = Number(f.size) || 0;
  }
  // Instagram es opcional: sin conectar no se puede publicar ahí, así que te lo deja listo
  // (sin el «falta la llave» de un fallo). Lo publicas tú.
  var ig = j.plan.instagram;
  if (!cfg.instagram && ig && typeof ig === 'object' && ig.activo && ig.modo !== 'preparar') ig.modo = 'preparar';
  if (d.preferencias && typeof d.preferencias === 'object') guardarPreferencias_(d.preferencias);
  conCandado_(function () {
    guardar_(j);
    var ids = indice_();
    ids.unshift(j.id);
    var p = PropertiesService.getScriptProperties();
    while (ids.length > VB.MAX_TRABAJOS) { var viejo = ids.pop(); tirarCopia_(leer_(viejo)); p.deleteProperty('T_' + viejo); }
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

/** Quita un trabajo de la lista y manda a la papelera de Drive su original y su copia para
    compartir (el editado se queda). */
function quitar(id) {
  soloYo_();
  conCandado_(function () {
    var j = leer_(id);
    // si otra versión usa el mismo original, se queda (si no, su «Otra versión» fallaría)
    var compartido = j && j.fileId && todos_().some(function (o) { return o.id !== id && o.fileId === j.fileId; });
    if (j && j.fileId && !j.originalBorrado && !compartido) { try { Drive.Files.update({ trashed: true }, j.fileId); } catch (e) {} }
    tirarCopia_(j);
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
  if (limpio(d.ttClave) && limpio(d.ttClave) !== p.getProperty('TIKTOK_CLAVE')) {
    // otra app de TikTok: la conexión anterior ya no sirve
    p.setProperty('TIKTOK_CLAVE', limpio(d.ttClave));
    ['TIKTOK_TOKEN', 'TIKTOK_HASTA', 'TIKTOK_RENOVAR', 'TIKTOK_RENOVAR_HASTA', 'TIKTOK_AVISO'].forEach(function (k) { p.deleteProperty(k); });
  }
  if (limpio(d.ttSecreto)) p.setProperty('TIKTOK_SECRETO', limpio(d.ttSecreto));
  return comprobar();
}

/* ══════════ TikTok (permiso oficial) ══════════ */

/** El enlace para darle permiso a VideoBot en tu TikTok (vale 30 minutos y una sola vez). */
function enlaceTiktok() {
  soloYo_();
  var cfg = config_();
  if (!cfg.ttClave || !cfg.ttSecreto) throw new Error('Primero pega la clave y el secreto de TikTok y dale a «Guardar y comprobar».');
  if (!cfg.api) throw new Error('Falta la dirección del robot: TikTok te devuelve a ella.');
  var estado = b64_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + '|' + Math.random() + '|' + Date.now())).slice(0, 32);
  PropertiesService.getScriptProperties().setProperty('TIKTOK_ESTADO', JSON.stringify({ v: estado, hasta: Date.now() + 30 * 60e3 }));
  return VB.TT_PERMISO + '?' + [
    ['client_key', cfg.ttClave], ['scope', VB.TT_ALCANCE], ['response_type', 'code'],
    ['redirect_uri', cfg.api], ['state', estado]
  ].map(function (x) { return x[0] + '=' + encodeURIComponent(x[1]); }).join('&');
}

/** TikTok vuelve aquí (a la dirección del robot) con ?code=…&state=… */
function volverDeTiktok_(q) {
  var p = PropertiesService.getScriptProperties();
  var g = jsonSeguro_(p.getProperty('TIKTOK_ESTADO'), null);
  var bien = !!(g && g.v && g.hasta > Date.now() && iguales_(g.v, String(q.state)));
  if (bien) p.deleteProperty('TIKTOK_ESTADO');
  var m;
  if (!bien) m = ['⏰', 'Este enlace ya no vale.', 'Vuelve a VideoBot › ⚙️ y dale otra vez a «Conectar TikTok».'];
  else if (q.error) m = ['✋', 'TikTok no ha dado permiso.', 'Si quieres, vuelve a intentarlo desde VideoBot › ⚙️.'];
  else {
    var r = pedirTokenTiktok_({ code: String(q.code), grant_type: 'authorization_code', redirect_uri: config_().api });
    m = r.ok ? ['✅', 'TikTok conectado.', 'Ya puedes cerrar esta pestaña y volver a VideoBot.'] : ['❌', 'No he podido conectar TikTok.', r.error];
  }
  return HtmlService.createHtmlOutput(paginaSimple_(m)).setTitle('VideoBot')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function paginaSimple_(m) {
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  return '<div style="font:18px/1.5 system-ui,sans-serif;max-width:420px;margin:15vh auto;padding:24px;text-align:center">' +
    '<div style="font-size:56px">' + esc(m[0]) + '</div><h2>' + esc(m[1]) + '</h2><p>' + esc(m[2]) + '</p></div>';
}

/** Pide (o renueva) la llave de TikTok y la guarda. */
function pedirTokenTiktok_(datos) {
  var cfg = config_(), p = PropertiesService.getScriptProperties();
  var cuerpo = { client_key: cfg.ttClave, client_secret: cfg.ttSecreto };
  Object.keys(datos).forEach(function (k) { cuerpo[k] = datos[k]; });
  var r = UrlFetchApp.fetch(VB.TT + '/v2/oauth/token/', { method: 'post', payload: cuerpo, muteHttpExceptions: true });
  var j = jsonSeguro_(r.getContentText());
  if (r.getResponseCode() !== 200 || !j.access_token) {
    return { ok: false, error: 'TikTok dice: ' + (j.error_description || j.error || ('error ' + r.getResponseCode())) };
  }
  var ahora = Date.now(), nuevo = {
    TIKTOK_TOKEN: j.access_token,
    TIKTOK_HASTA: String(ahora + (Number(j.expires_in) || 86400) * 1000)
  };
  if (j.refresh_token) nuevo.TIKTOK_RENOVAR = j.refresh_token;
  if (j.refresh_expires_in) nuevo.TIKTOK_RENOVAR_HASTA = String(ahora + Number(j.refresh_expires_in) * 1000);
  p.setProperties(nuevo);
  p.deleteProperty('TIKTOK_AVISO');
  if (j.scope && String(j.scope).indexOf('video.upload') < 0) {
    return { ok: false, error: 'Falta el permiso de subir vídeos: vuelve a conectar y deja marcadas todas las casillas.' };
  }
  return { ok: true };
}

/** La llave de TikTok lista para usar (la renueva si le queda poco). '' si no hay. */
function tokenTiktok_() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TIKTOK_TOKEN')) return '';
  if (Number(p.getProperty('TIKTOK_HASTA')) - Date.now() > 15 * 60e3) return p.getProperty('TIKTOK_TOKEN');
  return renovarTiktok_().ok ? p.getProperty('TIKTOK_TOKEN') : '';
}

function renovarTiktok_() {
  var p = PropertiesService.getScriptProperties();
  return conCandado_(function () {
    var ref = p.getProperty('TIKTOK_RENOVAR');
    if (!ref) return { ok: false };
    var r = pedirTokenTiktok_({ grant_type: 'refresh_token', refresh_token: ref });
    if (!r.ok) p.setProperty('TIKTOK_AVISO', 'TikTok se ha desconectado: dale a «Conectar TikTok» en ⚙️ Ajustes.');
    return r;
  });
}

function iguales_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/* ══════════ Tu Instagram → el resto de plataformas ══════════ */

/** Tus últimos vídeos de Instagram, para llevarlos a YouTube y TikTok. */
function reelsInstagram() {
  soloYo_();
  var cfg = config_();
  if (!cfg.instagram) throw new Error('Falta la llave de Instagram: ve a ⚙️ Ajustes.');
  var r = UrlFetchApp.fetch(VB.IG + '/me/media?fields=id,caption,media_type,thumbnail_url,permalink,timestamp&limit=30&access_token=' + encodeURIComponent(cfg.instagram), { muteHttpExceptions: true });
  var j = jsonSeguro_(r.getContentText());
  if (r.getResponseCode() !== 200) throw new Error('Instagram dice: ' + ((j.error && j.error.message) || ('error ' + r.getResponseCode())));
  var enviados = jsonSeguro_(PropertiesService.getScriptProperties().getProperty('IG_ENVIADOS'), {});
  return (j.data || []).filter(function (m) { return m.media_type === 'VIDEO'; }).slice(0, 24).map(function (m) {
    return {
      id: String(m.id), texto: String(m.caption || '').slice(0, 2200), miniatura: m.thumbnail_url || '',
      enlace: m.permalink || '', fecha: m.timestamp || '', enviado: enviados[m.id] || 0
    };
  });
}

function marcarReel_(id) {
  var p = PropertiesService.getScriptProperties();
  var e = jsonSeguro_(p.getProperty('IG_ENVIADOS'), {});
  e[id] = Date.now();
  var ids = Object.keys(e).sort(function (a, b) { return e[b] - e[a]; }).slice(0, 200), x = {};
  ids.forEach(function (k) { x[k] = e[k]; });
  p.setProperty('IG_ENVIADOS', JSON.stringify(x));
}

/* ══════════ Tus opciones de «Dónde» (se recuerdan para la próxima vez) ══════════ */

function preferencias_() { return jsonSeguro_(PropertiesService.getScriptProperties().getProperty('PREFERENCIAS'), {}); }

function guardarPreferencias_(d) {
  var p = preferencias_(), sitio = { youtube: ['activo', 'privacidad'], instagram: ['activo', 'modo'], tiktok: ['activo', 'modo'] };
  Object.keys(sitio).forEach(function (k) {
    if (!d[k] || typeof d[k] !== 'object') return;
    p[k] = p[k] || {};
    sitio[k].forEach(function (c) {
      var v = d[k][c];
      if (typeof v === 'boolean' || (typeof v === 'string' && /^[a-z]{3,12}$/.test(v))) p[k][c] = v;
    });
  });
  PropertiesService.getScriptProperties().setProperty('PREFERENCIAS', JSON.stringify(p));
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

  // Instagram también es opcional: sin conectar, te deja los vídeos listos para publicarlos tú
  if (!cfg.instagram) r.instagram = { ok: null, texto: 'Sin conectar (no hace falta): te dejaré los vídeos listos para publicarlos tú.' };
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

  // TikTok es opcional: sin conectar, te deja los vídeos preparados para subirlos tú
  if (!cfg.ttClave) r.tiktok = { ok: null, texto: 'Sin conectar (no hace falta): te dejaré los vídeos listos para subirlos tú.' };
  else if (!cfg.ttToken) r.tiktok = { ok: false, texto: 'Falta darle a «Conectar TikTok».' };
  else {
    var tk = tokenTiktok_(), u = null, uj = {};
    if (tk) {
      u = UrlFetchApp.fetch(VB.TT + '/v2/user/info/?fields=display_name', { headers: { Authorization: 'Bearer ' + tk }, muteHttpExceptions: true });
      uj = jsonSeguro_(u.getContentText());
    }
    r.tiktok = (u && u.getResponseCode() === 200 && uj.data && uj.data.user) ? { ok: true, texto: 'Conectado como ' + (uj.data.user.display_name || 'tu cuenta') + '.' }
      : { ok: false, texto: 'TikTok no me deja entrar' + (uj.error && uj.error.message ? ' (' + uj.error.message + ')' : '') + ': dale otra vez a «Conectar TikTok».' };
  }
  r.ajustes = resumenAjustes_();
  return r;
}

/** Cada día (lo programa preparar_): renueva la llave de Instagram, avisa de trabajos parados
    y manda a la papelera los vídeos originales (y las copias para compartir) de hace más de 7 días. */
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
  if (p.getProperty('TIKTOK_RENOVAR')) {
    renovarTiktok_();   // la llave de TikTok dura un día: se renueva cada noche
    var hasta = Number(p.getProperty('TIKTOK_RENOVAR_HASTA')) || 0;
    if (hasta && hasta - Date.now() < 7 * 864e5) p.setProperty('TIKTOK_AVISO', 'La conexión con TikTok caduca pronto: dale otra vez a «Conectar TikTok» en ⚙️ Ajustes.');
  }
  listar_();   // marca los parados
  conCandado_(function () {
    // cada original, a los 7 días de subirlo, cuando ninguna de sus versiones está en marcha
    var porArchivo = {};
    todos_().forEach(function (t) { if (t.fileId && !t.originalBorrado) (porArchivo[t.fileId] = porArchivo[t.fileId] || []).push(t); });
    Object.keys(porArchivo).forEach(function (f) {
      var ts = porArchivo[f];
      var acabados = ts.every(function (t) { return t.estado === 'listo' || t.estado === 'error'; });
      var subido = Math.min.apply(null, ts.map(function (t) { return t.creado || 0; }));
      if (!acabados || Date.now() - subido <= VB.DIAS_ORIGINAL * 864e5) return;
      try { Drive.Files.update({ trashed: true }, f); } catch (e) {}
      ts.forEach(function (t) { t.originalBorrado = true; guardar_(t); });
    });
    // y las copias para compartir, a los 7 días de hacerlas (el editado se queda)
    todos_().forEach(function (t) {
      if (t.estado !== 'listo' && t.estado !== 'error') return;
      if (Date.now() - (t.actualizado || t.creado || 0) > VB.DIAS_ORIGINAL * 864e5 && tirarCopia_(t)) guardar_(t);
    });
  });
}

/** La copia ligera «(para compartir)» solo sirve para «📲 Llevar a Instagram»: a la papelera.
    (Sin ella, la app dice que es demasiado grande y enseña «Abrir en Drive».) */
function tirarCopia_(j) {
  var c = j && j.resultados && j.resultados.compartir;
  if (!c || !c.id) return false;
  try { Drive.Files.update({ trashed: true }, c.id); } catch (e) {}
  delete j.resultados.compartir;
  return true;
}

/* ══════════ La app del móvil (videobot/app/) ══════════ */

/** Lo que la app puede pedir: lo mismo que la pantalla. Nada del robot, ni cambiar su llave. */
function funcionesApp_() {
  return {
    inicio: inicio, permisoSubida: permisoSubida, enviar: enviar, estado: estado, reintentar: reintentar,
    quitar: quitar, guardarAjustes: guardarAjustes, enlaceTiktok: enlaceTiktok, reelsInstagram: reelsInstagram,
    comprobar: comprobar
  };
}

/** Un mensaje de la app: { fn, args, t, n, z } sellado con VIDEOBOT_APP. La respuesta va sellada
    igual (y comprimida si la app sabe descomprimir: z). */
function atenderApp_(sello) {
  var k, m;
  try { k = claves_('VIDEOBOT_APP'); m = abrirCon_(sello, k); } catch (e) {
    // «llave» (la app pedirá el código otra vez) solo si de verdad no vale: no hay llave o el sello
    // no cuadra. Si Google falla un momento, la app solo tiene que probar otra vez.
    var porLlave = /^(Falta la llave|Sello no válido|Mensaje sellado roto)/.test(String((e && e.message) || e));
    return { ok: false, motivo: porLlave ? 'llave' : 'ocupado' };
  }
  var r;
  try {
    if (!m || !(Math.abs(Date.now() - Number(m.t)) <= VB.VENTANA_MS)) throw new Error('La hora de tu móvil no coincide con la de Google: ponla en automática y vuelve a probar.');
    var n = String(m.n || '');
    if (!/^[\w-]{16,64}$/.test(n)) throw new Error('Mensaje no válido');
    var cache = CacheService.getScriptCache();
    if (cache.get('app_' + n)) throw new Error('Ese mensaje ya había llegado');
    cache.put('app_' + n, '1', 1800);
    var funciones = funcionesApp_();
    if (!Object.prototype.hasOwnProperty.call(funciones, m.fn)) {
      // una app más nueva que este Codigo.gs (la app se actualiza sola; Codigo.gs se pega a mano)
      var existe = /^[a-z][A-Za-z]*$/.test(String(m.fn)) && typeof globalThis[m.fn] === 'function';
      throw new Error(existe ? 'Eso solo se puede hacer desde tu pantalla de Google.'
        : 'Tu Google tiene un VideoBot antiguo: vuelve a pegar Codigo.gs y haz «Nueva versión» (mira la guía).');
    }
    DESDE_APP_ = true;
    r = { ok: true, datos: funciones[m.fn].apply(null, Array.isArray(m.args) ? m.args.slice(0, 3) : []) };
  } catch (err) {
    r = { ok: false, error: String((err && err.message) || err).replace(/^Exception:\s*/, '') };
  } finally {
    DESDE_APP_ = false;
  }
  try {
    if (m && m.z) return { a: sellarCon_(Utilities.gzip(Utilities.newBlob(JSON.stringify(r))).getBytes(), k), z: 1 };
    return { a: sellarCon_(bytes_(JSON.stringify(r)), k) };
  } catch (e2) {
    // lo pedido ya está hecho (p. ej. el vídeo enviado): que la app no lo repita a ciegas
    return { ok: false, motivo: 'ocupado', hecho: !!(r && r.ok) };
  }
}

/** El código para conectar la app: «v1.<despliegue>.<llave>» (o «v2.<dirección>.<llave>» si tu
    cuenta es de empresa) y el enlace que lo lleva tras «#» (lo de después de «#» no sale del móvil). */
function conexionApp_() {
  var p = PropertiesService.getScriptProperties();
  var api = p.getProperty('API_URL'), llave = p.getProperty('VIDEOBOT_APP');
  if (!api || !llave) return null;
  var m = api.match(/^https:\/\/script\.google\.com\/macros\/s\/([\w-]+)\/exec$/);
  var codigo = (m ? 'v1.' + m[1] : 'v2.' + b64_(bytes_(api))) + '.' + llave;
  return { codigo: codigo, enlace: VB.APP_URL + '#c=' + codigo };
}

/** Desconecta la app de todos los móviles (llave nueva). Solo desde tu pantalla de Google. */
function nuevaLlaveApp() {
  soloYo_();
  if (DESDE_APP_) throw new Error('Esto se hace desde tu pantalla de Google.');
  PropertiesService.getScriptProperties().setProperty('VIDEOBOT_APP', nuevaLlave_());
  return resumenAjustes_();
}

/* ══════════ El robot (GitHub) ══════════ */

function doPost(e) {
  var cuerpo = jsonSeguro_((e && e.postData && e.postData.contents) || '{}', {});
  if (cuerpo && typeof cuerpo.a === 'string') {
    return ContentService.createTextOutput(JSON.stringify(atenderApp_(cuerpo.a))).setMimeType(ContentService.MimeType.JSON);
  }
  var r;
  try {
    var m = abrir_(cuerpo.s);
    if (!m || !(Math.abs(Date.now() - Number(m.t)) <= VB.VENTANA_MS)) throw new Error('Mensaje caducado: ¿la hora del robot está mal?');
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
  if (m.accion === 'token') {
    // solo para un robot que está trabajando ahora mismo en ese vídeo
    var jt = leer_(id);
    if (!jt || jt.estado !== 'procesando') throw new Error('Ese trabajo no está en marcha');
    return m.que === 'tiktok' ? { tiktok: tokenTiktok_() } : { google: ScriptApp.getOAuthToken() };
  }
  return conCandado_(function () {
    var j = leer_(id);
    if (!j) throw new Error('Ese trabajo ya no existe');
    if (m.accion === 'trabajo') {
      // un robot que llega tarde (p. ej. el segundo de un «Reintentar») no rehace lo terminado
      if (j.estado === 'listo') throw new Error('Ese trabajo ya está terminado');
      j.ultimoT = Number(m.t) || Date.now();
      j.estado = 'procesando'; j.progreso = 1; j.paso = 'El robot ha empezado'; j.error = null;
      j.actualizado = Date.now(); j.intentos = (j.intentos || 0) + 1;
      j.ejecucion = String(m.ejecucion || '').slice(0, 200);
      guardar_(j);
      return {
        trabajo: { id: j.id, nombre: j.nombre, fileId: j.fileId || '', origen: j.origen || null, plan: j.plan, resultados: j.resultados || {} },
        google: ScriptApp.getOAuthToken(),
        instagram: config_().instagram,
        carpetaListos: carpetas_(false).listos
      };
    }
    if (m.accion === 'progreso') {
      // pueden llegar desordenados: uno viejo no pisa a uno nuevo (un «procesando» tardío a un «listo»)
      if (Number(m.t) < (j.ultimoT || 0)) return { ok: true, viejo: true };
      // terminado es terminado: solo un robot nuevo (la acción «trabajo») lo vuelve a poner en marcha
      if (j.estado === 'listo' && m.estado === 'procesando') return { ok: true, viejo: true };
      j.ultimoT = Number(m.t);
      if (['procesando', 'listo', 'error'].indexOf(m.estado) >= 0) j.estado = m.estado;
      if (typeof m.progreso === 'number' && isFinite(m.progreso)) j.progreso = Math.max(0, Math.min(100, Math.round(m.progreso)));
      if (m.paso != null) j.paso = String(m.paso).slice(0, 200);
      if (m.error !== undefined) j.error = m.error ? String(m.error).slice(0, 600) : null;
      if (m.avisos) j.avisos = [].concat(m.avisos).slice(0, 6).map(function (x) { return String(x).slice(0, 300); });
      if (m.resultados && typeof m.resultados === 'object') {
        j.resultados = j.resultados || {};
        // (info, listo, srt, portada, youtube, instagram, tiktok, compartir… y algo de margen)
        Object.keys(m.resultados).slice(0, 10).forEach(function (k) { j.resultados[k] = soloTextos_(m.resultados[k]); });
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

/** Guarda un trabajo. Cada propiedad admite unos 9 KB: si no cabe, recorta primero lo que no
    se publica (tus indicaciones, los avisos); el texto del post, solo si no queda otra. */
function guardar_(j) {
  var cabe = function () { return Utilities.newBlob(JSON.stringify(j)).getBytes().length <= 8500; };
  if (!cabe()) j.indicaciones = String(j.indicaciones || '').slice(0, 300);
  if (!cabe()) j.avisos = (j.avisos || []).slice(0, 3).map(function (x) { return String(x).slice(0, 160); });
  if (!cabe()) j.indicaciones = '';
  if (!cabe() && j.plan && j.plan.texto) {
    // un texto larguísimo y lleno de emojis: se corta por una palabra, y se dice
    var t = String(j.plan.texto);
    do { t = t.slice(0, Math.floor(t.length * 0.9)).replace(/\s+\S*$/, ''); j.plan.texto = t + '…'; } while (t.length > 200 && !cabe());
    j.avisos = [].concat(j.avisos || [], ['El texto del post era demasiado largo para guardarlo: lo he acortado.']);
  }
  PropertiesService.getScriptProperties().setProperty('T_' + j.id, JSON.stringify(j));
}

/** Todos los trabajos de una vez: una sola lectura (tu pantalla pregunta a menudo, y Google
    pone un máximo de lecturas al día). */
function todos_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  return jsonSeguro_(p.TRABAJOS, []).map(function (id) { return jsonSeguro_(p['T_' + id], null); }).filter(Boolean);
}

function listar_() {
  var ahora = Date.now(), out = [];
  conCandado_(function () {
    todos_().forEach(function (j) {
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
    indicaciones: j.indicaciones || '', fileId: j.fileId || '', origen: j.origen || null, originalBorrado: !!j.originalBorrado,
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
    api: p.API_URL || '', llave: p.VIDEOBOT_KEY || '', avisoInstagram: p.INSTAGRAM_AVISO || '',
    ttClave: p.TIKTOK_CLAVE || '', ttSecreto: p.TIKTOK_SECRETO || '', ttToken: p.TIKTOK_TOKEN || '', avisoTiktok: p.TIKTOK_AVISO || ''
  };
}

function resumenAjustes_() {
  var c = config_();
  return {
    // a la app no le hace falta (y con ella podría hablar con tu Google como si fuera el robot,
    // aunque la desconectes): la llave y el código para conectar solo se ven en la pantalla de Google
    llave: DESDE_APP_ ? null : c.llave, repo: c.repo, api: c.api,
    hayGithub: !!c.github, hayInstagram: !!c.instagram,
    avisoInstagram: c.avisoInstagram,
    hayTiktokApp: !!(c.ttClave && c.ttSecreto), tiktokConectado: !!c.ttToken, avisoTiktok: c.avisoTiktok,
    listo: !!(c.github && c.api && c.llave),
    app: DESDE_APP_ ? null : conexionApp_()
  };
}

/** La primera vez: crea tu llave secreta, las carpetas de Drive y la tarea diaria. */
function preparar_() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('VIDEOBOT_KEY')) p.setProperty('VIDEOBOT_KEY', nuevaLlave_());
  if (!p.getProperty('VIDEOBOT_APP')) p.setProperty('VIDEOBOT_APP', nuevaLlave_());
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
function claves_(nombre) {
  nombre = nombre || 'VIDEOBOT_KEY';
  var llave = PropertiesService.getScriptProperties().getProperty(nombre);
  if (!llave) throw new Error('Falta la llave ' + nombre);
  var m = deB64_(llave);
  return { kc: hmac_(m, bytes_('videobot-cifrar')), kf: hmac_(m, bytes_('videobot-firmar')) };
}
function flujo_(kc, nonce, n) {
  var out = [];
  for (var i = 0; out.length < n; i++) Array.prototype.push.apply(out, hmac_(kc, nonce.concat(u32_(i))));
  return out.slice(0, n);
}
function sellar_(datos, nombre) { return sellarCon_(bytes_(JSON.stringify(datos)), claves_(nombre)); }
function sellarCon_(claro, k) {
  var nonce = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + '|' + Date.now() + '|' + Math.random()).slice(0, 16);
  var ks = flujo_(k.kc, nonce, claro.length);
  var c = claro.map(function (b, i) { return b ^ ks[i]; });
  return b64_(nonce.concat(c, hmac_(k.kf, nonce.concat(c))));
}
function abrir_(sello, nombre) { return abrirCon_(sello, claves_(nombre)); }
function abrirCon_(sello, k) {
  var t;
  try { t = deB64_(sello); } catch (e) { throw new Error('Mensaje sellado roto'); }
  if (t.length < 48) throw new Error('Mensaje sellado roto');
  var nonce = t.slice(0, 16), c = t.slice(16, t.length - 32), firma = t.slice(t.length - 32);
  var bien = hmac_(k.kf, nonce.concat(c)), dif = 0;
  for (var i = 0; i < 32; i++) dif |= (firma[i] ^ bien[i]);
  if (dif) throw new Error('Sello no válido');
  var ks = flujo_(k.kc, nonce, c.length);
  return JSON.parse(Utilities.newBlob(c.map(function (b, i) { return b ^ ks[i]; })).getDataAsString('UTF-8'));
}
