/* Codigo.gs (Apps Script) con un Google de mentira: sello compatible con el robot, quién puede
   entrar, crear trabajos, despertar al robot y atenderle. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { crear } = require('./apps-script-simulado.js');
const sello = require('../worker/lib/sello.js');

const LLAVE = sello.b64url(Buffer.alloc(32, 7));
const plano = (x) => JSON.parse(JSON.stringify(x));   // objetos de otro «mundo» (vm) → normales
const API = 'https://script.google.com/macros/s/AKfyc-prueba_123/exec';

function montar(extra = {}) {
  const s = crear({ propiedades: Object.assign({ VIDEOBOT_KEY: LLAVE }, extra.propiedades || {}), red: extra.red });
  return s;
}
const postSellado = (s, datos) => {
  const r = s.gs.doPost({ postData: { contents: JSON.stringify({ s: sello.sellar(LLAVE, datos) }) } });
  const cuerpo = JSON.parse(r.getContent());
  return cuerpo.s ? sello.abrir(LLAVE, cuerpo.s) : cuerpo;
};

test('el sello de Apps Script y el del robot se entienden en los dos sentidos', () => {
  const s = montar();
  const datos = { hola: 'año ñandú 🎬', n: [1, 2, 3], largo: 'x'.repeat(5000) };
  assert.deepEqual(plano(s.gs.abrir_(sello.sellar(LLAVE, datos))), datos);
  assert.deepEqual(sello.abrir(LLAVE, s.gs.sellar_(datos)), datos);
  // un carácter cambiado en medio (el último a veces solo lleva relleno y no cambia nada)
  const bueno = sello.sellar(LLAVE, datos), mitad = bueno.length >> 1;
  const roto = bueno.slice(0, mitad) + (bueno[mitad] === 'A' ? 'Q' : 'A') + bueno.slice(mitad + 1);
  assert.throws(() => s.gs.abrir_(roto), /no válido/);
  assert.throws(() => sello.abrir(sello.b64url(Buffer.alloc(32, 9)), s.gs.sellar_(datos)), /no coincide/);
});

test('la llave nueva es aleatoria y de 32 bytes', () => {
  const s = montar();
  const a = s.gs.nuevaLlave_(), b = s.gs.nuevaLlave_();
  assert.notEqual(a, b);
  assert.equal(sello.deB64url(a).length, 32);
});

test('solo tú: la pantalla y las funciones no se abren a otras personas', () => {
  const s = montar();
  assert.equal(s.gs.doGet().archivo, 'App');
  s.sesion.activo = '';
  assert.equal(s.gs.doGet().getContent(), 'VideoBot');
  assert.throws(() => s.gs.inicio(), /No autorizado/);
  assert.throws(() => s.gs.permisoSubida(), /No autorizado/);
  assert.throws(() => s.gs.enviar({}), /No autorizado/);
  s.sesion.activo = 'otra@ejemplo.com';
  assert.throws(() => s.gs.estado(), /No autorizado/);
});

test('primera vez: crea llave, carpetas de Drive y tarea diaria', () => {
  const s = crear({});
  const r = s.gs.inicio();
  assert.ok(r.ajustes.llave && r.ajustes.llave.length >= 43);
  assert.ok(s.props.get('CARPETA_ORIGINALES') && s.props.get('CARPETA_LISTOS'));
  assert.deepEqual(s.disparadores, ['tareaDiaria']);
  s.gs.inicio();
  assert.equal(s.disparadores.length, 1, 'no repite la tarea diaria');
  assert.equal(r.ajustes.listo, false);
});

test('enviar: crea el trabajo y despierta al robot con los datos sellados', () => {
  let orden = null;
  const s = montar({
    propiedades: { GITHUB_TOKEN: 'github_pat_prueba', API_URL: API },
    red: (url, o) => { if (/dispatches$/.test(url)) { orden = { url, o }; return { code: 204, body: '' }; } },
  });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'clip.mov', mimeType: 'video/quicktime', size: '1000', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789', nombre: 'clip.mov', indicaciones: 'quita los silencios', plan: { silencios: true } });
  assert.equal(j.estado, 'en cola');
  assert.match(j.paso, /Esperando al robot/);
  assert.match(orden.url, /repos\/CrisMistral\/Crisapk\/actions\/workflows\/videobot\.yml\/dispatches$/);
  assert.equal(orden.o.headers.Authorization, 'Bearer github_pat_prueba');
  const cuerpo = JSON.parse(orden.o.payload);
  assert.equal(cuerpo.ref, 'main');
  assert.equal(cuerpo.inputs.trabajo, j.id);
  assert.doesNotMatch(JSON.stringify(cuerpo), /script\.google\.com|github_pat/, 'nada legible viaja por GitHub');
  assert.deepEqual(Object.keys(sello.abrir(LLAVE, cuerpo.inputs.sello)).sort(), ['api', 't', 'trabajo']);
  assert.equal(sello.abrir(LLAVE, cuerpo.inputs.sello).api, API);
  assert.equal(s.gs.estado().length, 1);
});

test('enviar: si GitHub no acepta, el trabajo queda con un error que se entiende', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 'malo', API_URL: API }, red: () => ({ code: 401, body: '{}' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789' });
  assert.equal(j.estado, 'error');
  assert.match(j.error, /llave de GitHub no vale/);
  assert.throws(() => montar().gs.enviar({ fileId: 'x' }), /Falta la llave de GitHub/);
});

test('enviar: rechaza lo que no es un vídeo', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API } });
  s.gs.inicio();
  s.archivos.set('docu123456789', { id: 'docu123456789', name: 'a.pdf', mimeType: 'application/pdf', size: '10', trashed: false });
  assert.throws(() => s.gs.enviar({ fileId: 'docu123456789' }), /no parece un vídeo/);
});

test('el robot: pide el trabajo, cuenta cómo va y termina', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API, INSTAGRAM_TOKEN: 'ig-prueba' }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789', plan: { subtitulos: true } });

  assert.deepEqual(postSellado(s, { accion: 'hola', t: Date.now() }), { ok: true, datos: { hola: true } });
  // las llaves, solo para un robot que está trabajando ya en ese vídeo
  assert.match(postSellado(s, { accion: 'token', trabajo: j.id, t: Date.now() }).error, /no está en marcha/);
  const r = postSellado(s, { accion: 'trabajo', trabajo: j.id, t: Date.now(), ejecucion: '123' });
  assert.equal(r.ok, true);
  assert.equal(r.datos.trabajo.fileId, 'video123456789');
  assert.deepEqual(plano(r.datos.trabajo.plan), { subtitulos: true });
  assert.match(r.datos.google, /^token-google-/);
  assert.equal(r.datos.instagram, 'ig-prueba');
  assert.ok(r.datos.carpetaListos);
  assert.equal(s.gs.estado()[0].estado, 'procesando');

  assert.equal(postSellado(s, { accion: 'token', trabajo: j.id, t: Date.now() }).datos.google.startsWith('token-google-'), true);
  postSellado(s, { accion: 'progreso', trabajo: j.id, t: Date.now(), progreso: 55.4, paso: 'Editando' });
  assert.equal(s.gs.estado()[0].progreso, 55);
  postSellado(s, { accion: 'progreso', trabajo: j.id, t: Date.now(), estado: 'listo', progreso: 100, paso: 'Listo',
    resultados: { youtube: { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit', raro: { x: 1 } } } });
  const fin = s.gs.estado()[0];
  assert.equal(fin.estado, 'listo');
  assert.deepEqual(plano(fin.resultados.youtube), { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit' });
  // un «procesando» que llega tarde (salió antes que el «listo») no lo pisa
  postSellado(s, { accion: 'progreso', trabajo: j.id, t: Date.now() - 5000, estado: 'procesando', progreso: 60, paso: 'Editando' });
  assert.equal(s.gs.estado()[0].estado, 'listo');
  // ni uno más nuevo: terminado es terminado (solo un robot nuevo lo vuelve a poner en marcha)
  postSellado(s, { accion: 'progreso', trabajo: j.id, t: Date.now() + 1000, estado: 'procesando', progreso: 60, paso: 'Editando' });
  assert.equal(s.gs.estado()[0].estado, 'listo');
  // terminado: ni llaves ni otra vuelta para un robot que llegue después
  assert.match(postSellado(s, { accion: 'token', trabajo: j.id, t: Date.now() }).error, /no está en marcha/);
  assert.match(postSellado(s, { accion: 'trabajo', trabajo: j.id, t: Date.now() }).error, /ya está terminado/);
});

test('el robot: sin la llave, caducado o con un trabajo inventado no consigue nada', () => {
  const s = montar();
  const otro = sello.b64url(Buffer.alloc(32, 1));
  const r1 = JSON.parse(s.gs.doPost({ postData: { contents: JSON.stringify({ s: sello.sellar(otro, { accion: 'hola', t: Date.now() }) }) } }).getContent());
  const r1abierto = sello.abrir(LLAVE, r1.s);
  assert.equal(r1abierto.ok, false);
  assert.equal(r1abierto.datos, undefined);
  assert.match(postSellado(s, { accion: 'hola', t: Date.now() - 3600e3 }).error, /caducado/);
  assert.match(postSellado(s, { accion: 'hola' }).error, /caducado/, 'sin hora tampoco vale');
  assert.match(postSellado(s, { accion: 'hola', t: 'ayer' }).error, /caducado/);
  assert.match(postSellado(s, { accion: 'trabajo', trabajo: 'noexiste1', t: Date.now() }).error, /ya no existe/);
  assert.match(postSellado(s, { accion: 'token', trabajo: '../x', t: Date.now() }).error, /no válido/);
  assert.equal(JSON.parse(s.gs.doPost({}).getContent()).s !== undefined, true);
});

test('trabajos parados: se marcan con error y se pueden reintentar', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789' });
  const t = JSON.parse(s.props.get('T_' + j.id));
  t.lanzado = Date.now() - 50 * 60e3;
  s.props.set('T_' + j.id, JSON.stringify(t));
  const v = s.gs.estado()[0];
  assert.equal(v.estado, 'error');
  assert.match(v.error, /no ha llegado a empezar/);
  assert.equal(s.gs.reintentar(j.id).estado, 'en cola');
});

test('ajustes: guarda lo pegado (sin espacios) y valida la dirección del robot', () => {
  const s = montar({ red: () => ({ code: 200, body: { username: 'cuenta_prueba' } }) });
  assert.throws(() => s.gs.guardarAjustes({ api: 'https://ejemplo.com/x' }), /acaba en \/exec/);
  s.gs.guardarAjustes({ github: ' github_pat_x \n', repo: 'https://github.com/alguien/repo.git', instagram: 'IGQ x', api: API.replace('/exec', '/dev') });
  assert.equal(s.props.get('GITHUB_TOKEN'), 'github_pat_x');
  assert.equal(s.props.get('GITHUB_REPO'), 'alguien/repo');
  assert.equal(s.props.get('INSTAGRAM_TOKEN'), 'IGQx');
  assert.equal(s.props.get('API_URL'), API);
});

test('tarea diaria: renueva Instagram y manda a la papelera los originales viejos', () => {
  const s = montar({
    propiedades: { GITHUB_TOKEN: 't', API_URL: API, INSTAGRAM_TOKEN: 'viejo', INSTAGRAM_FECHA: String(Date.now() - 5 * 864e5) },
    red: (url) => (/refresh_access_token/.test(url) ? { code: 200, body: { access_token: 'nuevo', expires_in: 5184000 } } : { code: 204, body: '' }),
  });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789' });
  const t = JSON.parse(s.props.get('T_' + j.id));
  Object.assign(t, { estado: 'listo', creado: Date.now() - 8 * 864e5 });
  s.props.set('T_' + j.id, JSON.stringify(t));
  s.gs.tareaDiaria();
  assert.equal(s.props.get('INSTAGRAM_TOKEN'), 'nuevo');
  assert.equal(s.archivos.get('video123456789').trashed, true);
  assert.equal(s.gs.estado()[0].originalBorrado, true);
});

test('versiones del mismo vídeo: quitar una no tira el original que usa otra', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const a = s.gs.enviar({ fileId: 'video123456789' });
  const b = s.gs.enviar({ fileId: 'video123456789' });     // «Otra versión»: el mismo original
  s.gs.quitar(a.id);
  assert.equal(s.archivos.get('video123456789').trashed, false, 'la otra versión aún lo usa');
  s.gs.quitar(b.id);
  assert.equal(s.archivos.get('video123456789').trashed, true, 'ya no lo usa nadie');
});

test('tarea diaria: el original va a la papelera a los 7 días de subirlo, y lo saben todas sus versiones', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const a = s.gs.enviar({ fileId: 'video123456789' });
  const b = s.gs.enviar({ fileId: 'video123456789' });
  const cambiar = (id, o) => s.props.set('T_' + id, JSON.stringify(Object.assign(JSON.parse(s.props.get('T_' + id)), o)));
  cambiar(a.id, { estado: 'listo', creado: Date.now() - 8 * 864e5 });
  cambiar(b.id, { estado: 'procesando', creado: Date.now() - 864e5, actualizado: Date.now() });
  s.gs.tareaDiaria();
  assert.equal(s.archivos.get('video123456789').trashed, false, 'una versión está en marcha: espera');
  cambiar(b.id, { estado: 'listo' });
  s.gs.tareaDiaria();
  assert.equal(s.archivos.get('video123456789').trashed, true);
  assert.deepEqual(plano(s.gs.estado().map((j) => j.originalBorrado)), [true, true], '«Otra versión» desaparece en las dos');
});

test('la copia para compartir va a la papelera a los 7 días, o al quitar el vídeo (el editado se queda)', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  const archivo = (id) => { s.archivos.set(id, { id, name: id + '.mp4', mimeType: 'video/mp4', size: '10', trashed: false }); return id; };
  const tirado = (id) => s.archivos.get(id).trashed;
  const terminado = (n, dias, estado) => {
    const j = s.gs.enviar({ fileId: archivo('original' + n + '0000') });
    const t = JSON.parse(s.props.get('T_' + j.id));
    Object.assign(t, { estado, creado: Date.now() - dias * 864e5, actualizado: Date.now() - dias * 864e5, resultados: {
      listo: { id: archivo('editado' + n + '00000') }, compartir: { id: archivo('ligera' + n + '000000'), mb: 40 }, instagram: { preparado: true },
    } });
    s.props.set('T_' + j.id, JSON.stringify(t));
    return j.id;
  };
  terminado(1, 8, 'listo');
  const reciente = terminado(2, 2, 'listo');
  terminado(3, 8, 'error');
  terminado(4, 8, 'en cola');       // otra vez en marcha: no se toca
  s.gs.tareaDiaria();
  assert.deepEqual([1, 2, 3, 4].map((n) => tirado('ligera' + n + '000000')), [true, false, true, false]);
  // la app ya no la ofrece (enseña «Abrir en Drive»); lo demás sigue igual
  const vistos = plano(s.gs.estado());
  assert.deepEqual(vistos.map((j) => !!j.resultados.compartir).reverse(), [false, true, false, true]);
  assert.ok(vistos.every((j) => j.resultados.listo.id && j.resultados.instagram.preparado));
  s.gs.quitar(reciente);
  assert.equal(tirado('ligera2000000'), true, 'al quitarlo de la lista, fuera');
  assert.deepEqual([1, 2, 3, 4].map((n) => tirado('editado' + n + '00000')), [false, false, false, false], 'los editados no se tocan nunca');
});

test('guardar: si no cabe, se recorta lo que no se publica (nunca el texto del post)', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const texto = ('Un texto inventado con emojis 🎨🖼️✨ que se repite para ocupar mucho. ').repeat(28).slice(0, 2000);
  // muchas cartelitas y capítulos (inventados): el trabajo pasa de lo que cabe en una propiedad
  const cartelas = Array.from({ length: 30 }, (_, i) => ({ t: i * 10, l1: ('Persona inventada número ' + i + ' con un nombre muy largo').slice(0, 60), l2: ('Obra de prueba con un título bastante largo y más, ' + (1900 + i)).slice(0, 80) }));
  const capitulos = Array.from({ length: 10 }, (_, i) => ({ t: i * 30, titulo: 'Capítulo inventado con un título largo para ocupar sitio ' + i }));
  const j = s.gs.enviar({ fileId: 'video123456789', indicaciones: ('Texto: ' + texto).slice(0, 1500), plan: { texto, museo: { cartelas, capitulos } } });
  assert.ok(Buffer.byteLength(JSON.stringify({ texto, cartelas, capitulos, i: ('Texto: ' + texto).slice(0, 1500) })) > 8500, 'la prueba necesita un trabajo que no quepa');
  postSellado(s, { accion: 'trabajo', trabajo: j.id, t: Date.now() });
  postSellado(s, { accion: 'progreso', trabajo: j.id, t: Date.now(), estado: 'listo', progreso: 100,
    avisos: ['Un aviso largo inventado. '.repeat(11), 'Otro aviso inventado. '.repeat(13)],
    resultados: { youtube: { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit' }, listo: { id: 'd1', url: 'https://drive.google.com/file/d/d1/view' } } });
  const v = s.gs.estado()[0];
  assert.equal(v.plan.texto, texto, 'el texto del post llega entero');
  assert.ok(v.indicaciones.length <= 300, 'lo que se recorta son tus indicaciones (ya están en el plan)');
  assert.equal(v.plan.museo.cartelas.length, 30);
  assert.ok(Buffer.byteLength(s.props.get('T_' + j.id)) <= 8600);
  assert.equal(v.estado, 'listo');
});

/* ── TikTok: permiso oficial, llave y renovación ── */
const TT_APP = { GITHUB_TOKEN: 't', API_URL: API, TIKTOK_CLAVE: 'clave-prueba', TIKTOK_SECRETO: 'secreto-prueba' };

test('TikTok: el enlace de permiso vuelve a la dirección del robot y solo vale una vez', () => {
  const pedidas = [];
  const s = montar({
    propiedades: TT_APP,
    red: (url, o) => {
      if (/\/v2\/oauth\/token\/$/.test(url)) {
        pedidas.push(o.payload);
        return { code: 200, body: { access_token: 'tt-acceso-1', expires_in: 86400, refresh_token: 'tt-renovar-1', refresh_expires_in: 31536000, scope: 'user.info.basic,video.upload' } };
      }
    },
  });
  s.gs.inicio();
  const enlace = new URL(s.gs.enlaceTiktok());
  assert.equal(enlace.origin + enlace.pathname, 'https://www.tiktok.com/v2/auth/authorize/');
  assert.equal(enlace.searchParams.get('client_key'), 'clave-prueba');
  assert.equal(enlace.searchParams.get('redirect_uri'), API);
  assert.equal(enlace.searchParams.get('response_type'), 'code');
  assert.match(enlace.searchParams.get('scope'), /video\.upload/);
  const estado = enlace.searchParams.get('state');
  assert.ok(estado.length >= 20);
  assert.doesNotMatch(enlace.toString(), /secreto-prueba/, 'el secreto nunca va en el enlace');

  // alguien con un estado inventado no consigue nada
  s.sesion.activo = '';
  assert.match(s.gs.doGet({ parameter: { code: 'c-falso', state: 'inventado' } }).getContent(), /ya no vale/);
  assert.equal(pedidas.length, 0);
  // TikTok vuelve con el código: se cambia por la llave (aunque quien vuelva no sea «yo» en Google)
  const html = s.gs.doGet({ parameter: { code: 'c-bueno', state: estado, scopes: 'user.info.basic,video.upload' } }).getContent();
  assert.match(html, /TikTok conectado/);
  assert.equal(pedidas.length, 1);
  assert.deepEqual(plano(pedidas[0]), { client_key: 'clave-prueba', client_secret: 'secreto-prueba', code: 'c-bueno', grant_type: 'authorization_code', redirect_uri: API });
  assert.equal(s.props.get('TIKTOK_TOKEN'), 'tt-acceso-1');
  assert.equal(s.props.get('TIKTOK_RENOVAR'), 'tt-renovar-1');
  // el mismo enlace no vale dos veces
  assert.match(s.gs.doGet({ parameter: { code: 'c-bueno', state: estado } }).getContent(), /ya no vale/);
  assert.equal(pedidas.length, 1);
  s.sesion.activo = 'yo@ejemplo.com';
  assert.equal(s.gs.inicio().ajustes.tiktokConectado, true);
});

test('TikTok: si dices que no, o falta el permiso de subir, se explica', () => {
  const s = montar({
    propiedades: TT_APP,
    red: (url) => (/oauth\/token/.test(url) ? { code: 200, body: { access_token: 'a', expires_in: 86400, refresh_token: 'r', scope: 'user.info.basic' } } : null),
  });
  s.gs.inicio();
  let estado = new URL(s.gs.enlaceTiktok()).searchParams.get('state');
  assert.match(s.gs.doGet({ parameter: { error: 'access_denied', state: estado } }).getContent(), /no ha dado permiso/);
  estado = new URL(s.gs.enlaceTiktok()).searchParams.get('state');
  assert.match(s.gs.doGet({ parameter: { code: 'c', state: estado } }).getContent(), /Falta el permiso de subir/);
  assert.throws(() => montar({ propiedades: { API_URL: API } }).gs.enlaceTiktok(), /clave y el secreto de TikTok/);
});

test('TikTok: el robot recibe la llave fresca (renovada si le queda poco) y comprobar dice con quién', () => {
  let renovadas = 0;
  const s = montar({
    propiedades: Object.assign({}, TT_APP, { TIKTOK_TOKEN: 'viejo', TIKTOK_HASTA: String(Date.now() + 60e3), TIKTOK_RENOVAR: 'r1' }),
    red: (url, o) => {
      if (/oauth\/token/.test(url)) { renovadas++; assert.equal(o.payload.grant_type, 'refresh_token'); assert.equal(o.payload.refresh_token, 'r1'); return { code: 200, body: { access_token: 'nuevo', expires_in: 86400, refresh_token: 'r2', refresh_expires_in: 31536000 } }; }
      if (/user\/info/.test(url)) { assert.equal(o.headers.Authorization, 'Bearer nuevo'); return { code: 200, body: { data: { user: { display_name: 'Cuenta de prueba' } }, error: { code: 'ok' } } }; }
      if (/dispatches$/.test(url)) return { code: 204, body: '' };
    },
  });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  const j = s.gs.enviar({ fileId: 'video123456789' });
  postSellado(s, { accion: 'trabajo', trabajo: j.id, t: Date.now() });
  const r = postSellado(s, { accion: 'token', que: 'tiktok', trabajo: j.id, t: Date.now() });
  assert.equal(r.datos.tiktok, 'nuevo');
  assert.equal(renovadas, 1);
  assert.equal(s.props.get('TIKTOK_RENOVAR'), 'r2', 'la llave de renovar cambia y se guarda la nueva');
  assert.equal(postSellado(s, { accion: 'token', que: 'tiktok', trabajo: j.id, t: Date.now() }).datos.tiktok, 'nuevo');
  assert.equal(renovadas, 1, 'no renueva si aún le queda');
  const c = s.gs.comprobar();
  assert.equal(c.tiktok.ok, true);
  assert.match(c.tiktok.texto, /Cuenta de prueba/);
  const sin = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API } });
  assert.equal(sin.gs.comprobar().tiktok.ok, null, 'sin TikTok no es un error');
});

test('Instagram es opcional: sin conectar no es un error y te lo deja listo para publicarlo tú', () => {
  const plan = { titulo: 'Prueba', youtube: { activo: true, privacidad: 'private' }, instagram: { activo: true, modo: 'publicar' } };
  const google = (propiedades) => {
    const g = montar({ propiedades, red: () => ({ code: 204, body: '' }) });
    g.gs.inicio();
    g.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
    return g;
  };
  const sin = google({ GITHUB_TOKEN: 't', API_URL: API });
  const c = sin.gs.comprobar();
  assert.equal(c.instagram.ok, null, 'sin Instagram no es un error');
  assert.match(c.instagram.texto, /no hace falta/);
  assert.equal(plano(sin.gs.inicio().ajustes).hayInstagram, false);
  // aunque pidas «publicar»: sin conectar no se puede, así que se queda en «preparar»
  sin.gs.enviar({ fileId: 'video123456789', plan: plano(plan) });   // (Google siempre recibe una copia)
  assert.deepEqual(plano(sin.gs.estado()[0].plan.instagram), { activo: true, modo: 'preparar' });
  // si no lo quieres en Instagram, sigue sin ir
  sin.gs.enviar({ fileId: 'video123456789', plan: { instagram: { activo: false, modo: 'publicar' } } });
  assert.deepEqual(plano(sin.gs.estado()[0].plan.instagram), { activo: false, modo: 'publicar' });
  // con Instagram conectado, se publica como pides
  const con = google({ GITHUB_TOKEN: 't', API_URL: API, INSTAGRAM_TOKEN: 'ig-prueba' });
  con.gs.enviar({ fileId: 'video123456789', plan: plano(plan) });
  assert.equal(con.gs.estado()[0].plan.instagram.modo, 'publicar');
});

test('TikTok: pegar la clave de otra app borra la conexión anterior', () => {
  const s = montar({ propiedades: Object.assign({}, TT_APP, { TIKTOK_TOKEN: 'a', TIKTOK_RENOVAR: 'r' }) });
  s.gs.guardarAjustes({ ttClave: ' clave-prueba ' });
  assert.equal(s.props.get('TIKTOK_TOKEN'), 'a', 'la misma clave no borra nada');
  s.gs.guardarAjustes({ ttClave: 'otra-clave', ttSecreto: 'otro secreto' });
  assert.equal(s.props.get('TIKTOK_CLAVE'), 'otra-clave');
  assert.equal(s.props.get('TIKTOK_SECRETO'), 'otrosecreto');
  assert.equal(s.props.has('TIKTOK_TOKEN'), false);
  assert.equal(s.props.has('TIKTOK_RENOVAR'), false);
});

test('tus opciones de «Dónde» se recuerdan para la próxima vez', () => {
  const s = montar({ propiedades: { GITHUB_TOKEN: 't', API_URL: API }, red: () => ({ code: 204, body: '' }) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'a.mp4', mimeType: 'video/mp4', size: '10', trashed: false });
  s.gs.enviar({ fileId: 'video123456789', preferencias: { youtube: { privacidad: 'public' }, tiktok: { activo: false }, raro: { x: 1 } } });
  s.gs.enviar({ fileId: 'video123456789', preferencias: { instagram: { modo: 'preparar', activo: '<script>' } } });
  assert.deepEqual(plano(s.gs.inicio().preferencias), { youtube: { privacidad: 'public' }, tiktok: { activo: false }, instagram: { modo: 'preparar' } });
});

test('Instagram → resto de plataformas: lista tus vídeos y crea el trabajo sin pasar por Drive', () => {
  const s = montar({
    propiedades: { GITHUB_TOKEN: 't', API_URL: API, INSTAGRAM_TOKEN: 'ig-prueba' },
    red: (url) => {
      if (/\/me\/media\?/.test(url)) {
        assert.match(url, /access_token=ig-prueba/);
        return { code: 200, body: { data: [
          { id: '17900000000000001', media_type: 'VIDEO', caption: 'Mi reel de prueba #arte', thumbnail_url: 'https://ejemplo.com/m.jpg', permalink: 'https://ejemplo.com/p/1', timestamp: '2026-12-01T10:00:00+0000' },
          { id: '17900000000000002', media_type: 'IMAGE', caption: 'una foto' },
        ] } };
      }
      if (/dispatches$/.test(url)) return { code: 204, body: '' };
    },
  });
  s.gs.inicio();
  let reels = plano(s.gs.reelsInstagram());
  assert.equal(reels.length, 1, 'solo los vídeos');
  assert.equal(reels[0].texto, 'Mi reel de prueba #arte');
  assert.equal(reels[0].enviado, 0);
  const j = s.gs.enviar({ instagram: reels[0].id, nombre: 'Mi reel', plan: { estilo: 'normal', instagram: { activo: false } } });
  assert.equal(j.estado, 'en cola');
  assert.deepEqual(plano(j.origen), { instagram: '17900000000000001' });
  assert.ok(s.gs.reelsInstagram()[0].enviado > 0, 'queda marcado como enviado');
  const r = postSellado(s, { accion: 'trabajo', trabajo: j.id, t: Date.now() });
  assert.deepEqual(plano(r.datos.trabajo.origen), { instagram: '17900000000000001' });
  assert.equal(r.datos.trabajo.fileId, '');
  assert.throws(() => s.gs.enviar({ instagram: '../../malo' }), /No encuentro ese reel/);
});
