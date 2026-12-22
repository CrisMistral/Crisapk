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
  const roto = sello.sellar(LLAVE, datos).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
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
});

test('el robot: sin la llave, caducado o con un trabajo inventado no consigue nada', () => {
  const s = montar();
  const otro = sello.b64url(Buffer.alloc(32, 1));
  const r1 = JSON.parse(s.gs.doPost({ postData: { contents: JSON.stringify({ s: sello.sellar(otro, { accion: 'hola', t: Date.now() }) }) } }).getContent());
  const r1abierto = sello.abrir(LLAVE, r1.s);
  assert.equal(r1abierto.ok, false);
  assert.equal(r1abierto.datos, undefined);
  assert.match(postSellado(s, { accion: 'hola', t: Date.now() - 3600e3 }).error, /caducado/);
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
