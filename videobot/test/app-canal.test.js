/* La app del móvil hablando con Codigo.gs (Google de mentira): su sello (WebCrypto) se entiende
   con el del robot y el de Apps Script, solo puede pedir lo de la pantalla, cada mensaje vale una
   vez, y «Desconectar los móviles» la deja fuera. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { crear } = require('./apps-script-simulado.js');
const zlib = require('zlib');
const sello = require('../worker/lib/sello.js');
const web = require('../shared/sello-web.js');

const LLAVE = sello.b64url(Buffer.alloc(32, 7));
const API = 'https://script.google.com/macros/s/AKfyc-prueba_123/exec';
const plano = (x) => JSON.parse(JSON.stringify(x));
const nonce = () => web.b64url(crypto.getRandomValues(new Uint8Array(18)));

function montar(propiedades = {}) {
  const s = crear({
    propiedades: Object.assign({ VIDEOBOT_KEY: LLAVE, GITHUB_TOKEN: 'token-github-prueba', API_URL: API }, propiedades),
    red: (url) => (/dispatches$/.test(url) ? { code: 204, body: '' } : null),
  });
  s.gs.inicio();                      // la primera vez (desde tu pantalla de Google) se crean las llaves
  s.sesion.activo = '';               // la app llega a doPost sin sesión de Google, como cualquiera
  return s;
}
const llaveApp = (s) => s.props.get('VIDEOBOT_APP');

/** Lo que hace la app: sella { fn, args, t, n } con su llave y abre la respuesta. */
async function pedir(s, llave, fn, args = [], extra = {}) {
  const mensaje = Object.assign({ fn, args, t: Date.now(), n: nonce() }, extra);
  const cuerpo = await mandar(s, await web.sellar(llave, mensaje));
  return cuerpo.motivo ? cuerpo : web.abrir(llave, cuerpo.a);
}
const mandar = async (s, selladoApp) => JSON.parse(s.gs.doPost({ postData: { contents: JSON.stringify({ a: selladoApp }) } }).getContent());

test('el sello de la app (WebCrypto) se entiende con el del robot y el de Apps Script', async () => {
  const s = montar();
  const datos = { hola: 'año ñandú 🎬', n: [1, 2, 3], largo: 'x'.repeat(5000) };
  assert.deepEqual(sello.abrir(LLAVE, await web.sellar(LLAVE, datos)), datos);
  assert.deepEqual(await web.abrir(LLAVE, sello.sellar(LLAVE, datos)), datos);
  assert.deepEqual(plano(s.gs.abrir_(await web.sellar(llaveApp(s), datos), 'VIDEOBOT_APP')), datos);
  assert.deepEqual(await web.abrir(llaveApp(s), s.gs.sellar_(datos, 'VIDEOBOT_APP')), datos);
  // un carácter cambiado: no se abre
  const bueno = await web.sellar(LLAVE, datos), mitad = bueno.length >> 1;
  const roto = bueno.slice(0, mitad) + (bueno[mitad] === 'A' ? 'Q' : 'A') + bueno.slice(mitad + 1);
  await assert.rejects(web.abrir(LLAVE, roto), /no coincide/);
  await assert.rejects(web.sellar('corta', datos), /no es válida/);
});

test('la llave de la app es otra, y el enlace para conectarla lleva el código tras «#»', () => {
  const s = montar();
  assert.match(llaveApp(s), /^[\w-]{43}$/);
  assert.notEqual(llaveApp(s), LLAVE, 'nunca la misma que la del robot');
  s.sesion.activo = 'yo@ejemplo.com';
  const a = plano(s.gs.inicio().ajustes.app);
  assert.equal(a.codigo, 'v1.AKfyc-prueba_123.' + llaveApp(s));
  assert.equal(a.enlace, 'https://fantastic-arithmetic-ef000d.netlify.app/videobot/app/#c=' + a.codigo);
  // cuenta de empresa: la dirección va entera (en base64url)
  s.props.set('API_URL', 'https://script.google.com/a/macros/ejemplo.com/s/AKfyc-otra/exec');
  const b = plano(s.gs.inicio().ajustes.app);
  assert.match(b.codigo, /^v2\.[\w-]+\.[\w-]{43}$/);
  assert.equal(Buffer.from(b.codigo.split('.')[1], 'base64url').toString(), 'https://script.google.com/a/macros/ejemplo.com/s/AKfyc-otra/exec');
  // sin dirección del robot todavía, no hay nada que conectar
  s.props.delete('API_URL');
  assert.equal(s.gs.inicio().ajustes.app, null);
});

test('la app hace lo mismo que la pantalla: inicio, enviar, estado, permiso para subir', async () => {
  const s = montar();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'clip.mp4', mimeType: 'video/mp4', size: '1000', trashed: false });
  const inicio = await pedir(s, llaveApp(s), 'inicio');
  assert.equal(inicio.ok, true, inicio.error);
  assert.equal(inicio.datos.ajustes.listo, true);
  const permiso = await pedir(s, llaveApp(s), 'permisoSubida');
  assert.match(permiso.datos.token, /^token-google-/);
  const enviado = await pedir(s, llaveApp(s), 'enviar', [{ fileId: 'video123456789', nombre: 'clip.mp4', indicaciones: 'Título: Prueba', plan: { titulo: 'Prueba' } }]);
  assert.equal(enviado.ok, true, enviado.error);
  assert.equal(enviado.datos.estado, 'en cola');
  assert.ok(s.llamadas.some((l) => /dispatches$/.test(l.url)), 'despierta al robot');
  const lista = await pedir(s, llaveApp(s), 'estado');
  assert.deepEqual(lista.datos.map((j) => j.nombre), ['clip.mp4']);
  // un error de dentro llega a la app tal cual (y la puerta se vuelve a cerrar)
  const mal = await pedir(s, llaveApp(s), 'reintentar', ['noexiste123']);
  assert.deepEqual(mal, { ok: false, error: 'Ese trabajo ya no existe.' });
  assert.throws(() => s.gs.estado(), /No autorizado/, 'fuera de una petición de la app, sin sesión no se entra');
  assert.equal(s.gs.DESDE_APP_, false);
});

test('la app no recibe nunca la llave del robot (ni su propio código)', async () => {
  const s = montar();
  for (const [fn, args] of [['inicio', []], ['comprobar', []], ['guardarAjustes', [{ repo: 'alguien/repo' }]]]) {
    const r = await pedir(s, llaveApp(s), fn, args);
    assert.equal(r.ok, true, fn + ': ' + r.error);
    const ajustes = r.datos.ajustes || r.datos;
    assert.equal(ajustes.llave, null, fn);
    assert.equal(ajustes.app, null, fn);
    assert.ok(!JSON.stringify(r).includes(LLAVE), fn + ': la llave del robot no va en la respuesta');
    assert.ok(!JSON.stringify(r).includes(llaveApp(s)), fn + ': ni la suya');
  }
  // en tu pantalla de Google, sí
  s.sesion.activo = 'yo@ejemplo.com';
  assert.equal(s.gs.inicio().ajustes.llave, LLAVE);
});

test('la app no puede pedir lo del robot, ni nada fuera de la lista', async () => {
  const s = montar();
  const antes = JSON.stringify([...s.props]);
  for (const fn of ['nuevaLlaveApp', 'tareaDiaria', 'atender_', 'lanzar_', 'config_', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'algoQueNoExiste']) {
    const r = await pedir(s, llaveApp(s), fn);
    assert.equal(r.ok, false, fn);
    assert.match(r.error, /solo se puede hacer desde tu pantalla de Google|VideoBot antiguo/, fn);
  }
  assert.equal(JSON.stringify([...s.props]), antes, 'no ha cambiado nada');
  assert.match((await pedir(s, llaveApp(s), 'nuevaLlaveApp')).error, /desde tu pantalla de Google/);
  // una app más nueva que este Codigo.gs: que se sepa qué hacer
  assert.match((await pedir(s, llaveApp(s), 'algoQueNoExiste')).error, /vuelve a pegar Codigo\.gs/);
  // un mensaje del robot (su llave, su formato) por la puerta de la app: no
  const conLlaveRobot = await mandar(s, sello.sellar(LLAVE, { fn: 'inicio', args: [], t: Date.now(), n: nonce() }));
  assert.deepEqual(conLlaveRobot, { ok: false, motivo: 'llave' });
  // y la llave de la app por la puerta del robot, tampoco
  const r = JSON.parse(s.gs.doPost({ postData: { contents: JSON.stringify({ s: await web.sellar(llaveApp(s), { accion: 'hola', t: Date.now() }) }) } }).getContent());
  assert.equal(sello.abrir(LLAVE, r.s).ok, false);
});

test('cada mensaje vale una vez y 10 minutos', async () => {
  const s = montar();
  const sellado = await web.sellar(llaveApp(s), { fn: 'estado', args: [], t: Date.now(), n: nonce() });
  assert.equal((await web.abrir(llaveApp(s), (await mandar(s, sellado)).a)).ok, true);
  assert.deepEqual(await web.abrir(llaveApp(s), (await mandar(s, sellado)).a), { ok: false, error: 'Ese mensaje ya había llegado' });
  const viejo = await pedir(s, llaveApp(s), 'estado', [], { t: Date.now() - 11 * 60e3 });
  assert.match(viejo.error, /La hora de tu móvil/);
  const futuro = await pedir(s, llaveApp(s), 'estado', [], { t: Date.now() + 11 * 60e3 });
  assert.match(futuro.error, /La hora de tu móvil/);
  for (const n of [undefined, '', 'corto', 'x'.repeat(65), 'con espacios y más cosas']) {
    const r = await pedir(s, llaveApp(s), 'estado', [], { n });
    assert.equal(r.error, 'Mensaje no válido', String(n));
  }
});

test('si Google falla un momento, no se dice «llave» (la app no tiene que volver a conectarse)', async () => {
  const s = montar();
  s.averias.propiedades = 1;
  assert.deepEqual(await pedir(s, llaveApp(s), 'estado'), { ok: false, motivo: 'ocupado' });
  assert.equal((await pedir(s, llaveApp(s), 'estado')).ok, true, 'a la siguiente, bien');
  // «llave» solo si de verdad no vale: sello roto, llave que no es, o sin llave
  assert.deepEqual(await mandar(s, 'esto-no-es-un-sello'), { ok: false, motivo: 'llave' });
  assert.deepEqual(await pedir(s, sello.b64url(Buffer.alloc(32, 9)), 'estado'), { ok: false, motivo: 'llave' });
  s.props.delete('VIDEOBOT_APP');
  assert.deepEqual(await pedir(s, sello.b64url(Buffer.alloc(32, 9)), 'estado'), { ok: false, motivo: 'llave' });
});

test('si falla justo al contestar, la app sabe si lo pedido ya estaba hecho (para no repetirlo)', async () => {
  const s = montar();
  s.averias.digest = 1;   // falla el sellado de la respuesta, no lo pedido
  assert.deepEqual(await pedir(s, llaveApp(s), 'estado'), { ok: false, motivo: 'ocupado', hecho: true });
  s.averias.digest = 1;
  assert.deepEqual(await pedir(s, llaveApp(s), 'reintentar', ['noexiste123']), { ok: false, motivo: 'ocupado', hecho: false });
  assert.equal((await pedir(s, llaveApp(s), 'estado')).ok, true);
});

test('si la app sabe descomprimir, la respuesta va comprimida (y sellada igual)', async () => {
  const s = montar();
  for (let i = 0; i < 12; i++) {
    s.archivos.set('video' + i + 'abcdefgh', { id: 'video' + i + 'abcdefgh', name: 'clip' + i + '.mp4', mimeType: 'video/mp4', size: '1000', trashed: false });
    const r = await pedir(s, llaveApp(s), 'enviar', [{ fileId: 'video' + i + 'abcdefgh', nombre: 'clip' + i + '.mp4', indicaciones: 'Título: Prueba ' + i + '. ' + 'quita los silencios. '.repeat(20), plan: { titulo: 'Prueba ' + i } }]);
    assert.equal(r.ok, true, r.error);
  }
  const sinComprimir = await mandar(s, await web.sellar(llaveApp(s), { fn: 'estado', args: [], t: Date.now(), n: nonce() }));
  const comprimida = await mandar(s, await web.sellar(llaveApp(s), { fn: 'estado', args: [], t: Date.now(), n: nonce(), z: 1 }));
  assert.equal(comprimida.z, 1);
  assert.equal(sinComprimir.z, undefined);
  const lista = JSON.parse(zlib.gunzipSync(Buffer.from(await web.abrirBytes(llaveApp(s), comprimida.a))).toString('utf8'));
  assert.equal(lista.ok, true);
  assert.deepEqual(lista, await web.abrir(llaveApp(s), sinComprimir.a));
  assert.ok(comprimida.a.length * 3 < sinComprimir.a.length, `mucho más pequeña: ${comprimida.a.length} frente a ${sinComprimir.a.length}`);
});

test('«Desconectar los móviles»: llave nueva y la app antigua se queda fuera', async () => {
  const s = montar();
  const vieja = llaveApp(s);
  assert.equal((await pedir(s, vieja, 'estado')).ok, true);
  assert.throws(() => s.gs.nuevaLlaveApp(), /No autorizado/, 'sin tu sesión de Google, no');
  s.sesion.activo = 'yo@ejemplo.com';
  const a = plano(s.gs.nuevaLlaveApp());
  assert.notEqual(llaveApp(s), vieja);
  assert.ok(a.app.codigo.endsWith('.' + llaveApp(s)), 'el código nuevo lleva la llave nueva');
  s.sesion.activo = '';
  assert.deepEqual(await pedir(s, vieja, 'estado'), { ok: false, motivo: 'llave' });
  assert.equal((await pedir(s, llaveApp(s), 'estado')).ok, true);
});
