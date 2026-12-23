/* La app del móvil (videobot/app/) en Chromium, tamaño móvil, contra un Google de mentira que
   contesta como el de verdad (redirección a googleusercontent y CORS): conectar con el enlace del
   código QR (y que el secreto salga de la dirección), instalar, enviar un vídeo, abrirla otra vez,
   sin conexión, «Desconectar los móviles», pegar el código, y el iPhone (que no comparte datos
   entre Safari y la app). Si no hay Playwright, se salta. VB_CAPTURAS=carpeta guarda capturas.
   Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { crear } = require('./apps-script-simulado.js');
const sello = require('../worker/lib/sello.js');

let chromium = null;
for (const donde of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
  try { ({ chromium } = require(donde)); break; } catch (e) { chromium = null; }
}
const DIR = path.join(__dirname, '../app');
const API = 'https://script.google.com/macros/s/AKfyc-prueba_123/exec';
const API_OTRO = 'https://script.google.com/macros/s/AKfyc-otro_456/exec';   // el Google de otra persona
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };

const captura = async (page, nombre) => {
  if (!process.env.VB_CAPTURAS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(process.env.VB_CAPTURAS, nombre), fullPage: true, style: '#toast { display: none !important; }' });
};

/** La app servida como en Netlify (/videobot/app/…) y un Google de mentira con Codigo.gs dentro.
    Google contesta a la app con una redirección a otra dirección (googleusercontent), que da la
    respuesta con CORS «*»: aquí, ese segundo paso lo da `eco` (otro puerto = otro origen). */
async function montar(t) {
  const respuestas = new Map();
  const eco = http.createServer((req, res) => {
    const cuerpo = respuestas.get(new URL(req.url, 'http://x').searchParams.get('user_content_key'));
    res.writeHead(cuerpo == null ? 404 : 200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(cuerpo || '');
  });
  await new Promise((r) => eco.listen(0, '127.0.0.1', r));
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const rel = u.pathname.replace(/^\/videobot\/app\//, '') || 'index.html';
    const f = path.join(DIR, rel);
    if (!u.pathname.startsWith('/videobot/app/') || !f.startsWith(DIR) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const google = (api) => {
    const g = crear({
      propiedades: { VIDEOBOT_KEY: sello.b64url(crypto.randomBytes(32)), GITHUB_TOKEN: 'token-github-prueba', API_URL: api },
      red: (url) => (/dispatches$/.test(url) ? { code: 204, body: '' } : null),
    });
    g.gs.inicio();
    g.sesion.activo = '';                 // a doPost se llega sin sesión de Google
    g.archivos.set('archivoSubido1', { id: 'archivoSubido1', name: 'clip.mp4', mimeType: 'video/mp4', size: '9437184', trashed: false });
    return g;
  };
  const s = google(API), otro = google(API_OTRO);
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); srv.close(); eco.close(); });
  const base = `http://127.0.0.1:${srv.address().port}/videobot/app/`;
  const guardar = (salida) => { const k = 'k' + (respuestas.size + 1); respuestas.set(k, salida); return `http://127.0.0.1:${eco.address().port}/macros/echo?user_content_key=${k}`; };
  const comoYo = (fn, g = s) => { g.sesion.activo = 'yo@ejemplo.com'; try { return fn(); } finally { g.sesion.activo = ''; } };
  const codigoDe = (g) => comoYo(() => JSON.parse(JSON.stringify(g.gs.inicio().ajustes.app)).codigo, g);
  return { s, otro, browser, base, guardar, comoYo, codigo: () => codigoDe(s), codigoOtro: () => codigoDe(otro) };
}

/** Un móvil: el Google de mentira (como el de verdad: 302 a googleusercontent, con CORS) y Drive. */
async function movil(m, opciones = {}) {
  const ctx = await m.browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.VB_CAPTURAS ? 2 : 1, isMobile: true, hasTouch: true }, opciones));
  const red = { peticiones: [], fuera: [] };
  const cors = { 'Access-Control-Allow-Origin': '*' };
  // nada sale a internet: lo que no es de la prueba se corta (y se apunta)
  await ctx.route((url) => url.hostname !== '127.0.0.1', (route) => { red.fuera.push(route.request().url()); return route.abort(); });
  await ctx.route('https://script.google.com/macros/s/**', async (route) => {
    const r = route.request();
    if (red.cortarGoogle) return route.abort('internetdisconnected');   // como sin cobertura
    red.peticiones.push({ metodo: r.method(), tipo: r.headers()['content-type'] || '', cookie: r.headers().cookie, cuerpo: r.postData() || '' });
    if (r.method() !== 'POST') return route.fulfill({ status: 405, headers: cors, body: '' });
    const g = r.url().startsWith(API_OTRO) ? m.otro : m.s;
    const salida = g.gs.doPost({ postData: { contents: r.postData() } }).getContent();
    return route.fulfill({ status: 302, headers: Object.assign({ Location: m.guardar(salida) }, cors), body: '' });
  });
  const corsDrive = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS', 'Access-Control-Expose-Headers': 'Location, Range' };
  await ctx.route('https://www.googleapis.com/upload/drive/v3/files**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsDrive });
    red.drive = route.request().headers().authorization;
    return route.fulfill({ status: 200, headers: Object.assign({ Location: 'https://subida.prueba/sesion1' }, corsDrive), body: '' });
  });
  await ctx.route('https://subida.prueba/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: corsDrive });
    return route.fulfill({ status: 200, headers: Object.assign({ 'Content-Type': 'application/json' }, corsDrive), body: JSON.stringify({ id: 'archivoSubido1', name: 'clip.mp4' }) });
  });
  const errores = [];
  const vigilar = (page) => { page.on('pageerror', (e) => errores.push(e.message)); page.setDefaultTimeout(15000); return page; };
  // abrir(url): como escanear el código, una página nueva (antes: para preparar, p. ej., qué contestar a una pregunta)
  return { ctx, red, errores, abrir: async (url, antes) => { const p = vigilar(await ctx.newPage()); if (antes) antes(p); await p.goto(url); return p; } };
}
const conexion = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('vb_conexion_v1') || 'null'));

test('la app: conectar con el código, instalar, enviar, volver a abrirla y sin conexión', { skip: !chromium && 'sin Playwright', timeout: 180000 }, async (t) => {
  const m = await montar(t);
  const { ctx, red, errores, abrir } = await movil(m);

  // sin conectar: explica cómo, y no se ve nada más
  let page = await abrir(m.base);
  await page.waitForSelector('#v-conectar:not([hidden])');
  assert.equal(await page.isVisible('nav'), false);
  assert.equal(red.peticiones.length, 0, 'sin llave no pregunta nada a Google');
  await captura(page, 'app-conectar.png');
  await page.close();

  // el código QR abre el enlace con la conexión tras «#»: se guarda y se borra de la dirección
  page = await abrir(m.base + '#c=' + m.codigo());
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal(new URL(page.url()).hash, '', 'el secreto no se queda en la dirección');
  assert.deepEqual(Object.keys(await conexion(page)).sort(), ['api', 'desde', 'llave']);
  assert.equal((await conexion(page)).api, API);
  // a Google: un POST de texto plano (sin pregunta previa), sin cookies y sin nada legible
  assert.ok(red.peticiones.length >= 1);
  for (const p of red.peticiones) {
    assert.equal(p.metodo, 'POST');
    assert.match(p.tipo, /^text\/plain/);
    assert.equal(p.cookie, undefined);
    assert.match(p.cuerpo, /^\{"a":"[\w-]+"\}$/);
  }

  // instalar: el aviso genérico y, cuando el navegador lo ofrece, el botón
  assert.equal(await page.isVisible('#instalar'), true);
  assert.equal(await page.isVisible('#instalar-otro'), true);
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = () => { window.__pedido = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.waitForSelector('#instalar-android:not([hidden])');
  await captura(page, 'app-nuevo.png');
  await page.click('#instalar-ya');
  assert.equal(await page.evaluate(() => window.__pedido), true);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await page.waitForSelector('#instalar', { state: 'hidden' });

  // enviar un vídeo desde la app: sube a Drive con el permiso de tu Google y crea el trabajo
  await page.fill('#indicaciones', 'quita los silencios. Título: Desde la app');
  await page.setInputFiles('#archivo', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(1024 * 1024, 1) });
  await page.waitForSelector('#elegido:not([hidden])');
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])', { timeout: 30000 });
  assert.match(red.drive, /^Bearer token-google-\d+$/);
  const trabajos = m.comoYo(() => JSON.parse(JSON.stringify(m.s.gs.estado())));
  assert.equal(trabajos.length, 1);
  assert.equal(trabajos[0].fileId, 'archivoSubido1');
  assert.equal(trabajos[0].plan.titulo, 'Desde la app');
  assert.match(await page.textContent('#lista'), /Desde la app/);

  // la app se puede cerrar y volver a abrir: sigue conectada
  await page.reload();
  await page.click('#t-lista');
  await page.waitForSelector('#lista:has-text("Desde la app")');

  // ⚙️ en la app: «Esta app» (y no el código QR, que es para tu Google)
  await page.click('#t-ajustes');
  assert.equal(await page.isVisible('#p-esta-app'), true);
  assert.equal(await page.isVisible('#p-app'), false);
  assert.equal(await page.isVisible('#p-llave'), false, 'la llave del robot no se enseña en la app');
  assert.equal(await page.textContent('#llave'), '…', '(ni llega)');
  await captura(page, 'app-ajustes.png');

  // sin conexión: abre igual (copia guardada) y dice qué pasa
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.reload();     // ya controlada por su service worker
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#cargando:has-text("Sin conexión con tu Google")');
  assert.equal(await page.isVisible('header'), true);
  assert.equal(await page.isVisible('#reintentar-inicio'), true);
  await page.click('#reintentar-inicio');                       // sin red todavía: lo vuelve a decir
  await page.waitForSelector('#reintentar-inicio:not([hidden])');
  // vuelve internet: arranca sola, sin tener que cerrarla
  await ctx.setOffline(false);
  await page.waitForSelector('#v-lista:not([hidden])');
  assert.equal(await page.isVisible('#cargando'), false);
  assert.equal((await conexion(page)).api, API);
  assert.deepEqual(errores, []);
  assert.deepEqual(red.fuera, [], 'nada sale a internet');
});

test('la app: «Desconectar los móviles» la deja fuera, y se vuelve a conectar pegando el código', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const m = await montar(t);
  const { ctx, red, errores, abrir } = await movil(m);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(m.base).origin });
  // un vídeo a medias: así la lista pregunta a Google cada pocos segundos
  m.comoYo(() => m.s.gs.enviar({ fileId: 'archivoSubido1', nombre: 'clip.mp4', indicaciones: 'Título: A medias', plan: { titulo: 'A medias' } }));
  const page = await abrir(m.base + '#c=' + m.codigo());
  await page.waitForSelector('#v-lista:not([hidden])');   // con un vídeo a medias, abre en la lista

  // desde tu Google: llave nueva → la app antigua se entera en cuanto pregunta
  const viejo = m.codigo();
  m.comoYo(() => m.s.gs.nuevaLlaveApp());
  await page.click('#t-lista');
  await page.waitForSelector('#v-conectar:not([hidden])');
  assert.match(await page.textContent('#conectar-msg'), /Esta app se ha desconectado de tu Google/);
  assert.equal((await conexion(page)).llave, viejo.split('.').pop(), 'no se borra: se queda hasta que llegue una que funcione');

  // ya fuera, no sigue preguntando a Google por detrás (ni borra el aviso)
  const pedidas = red.peticiones.length;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(4500);
  assert.equal(red.peticiones.length, pedidas);
  assert.match(await page.textContent('#conectar-msg'), /Esta app se ha desconectado/);

  // un código a medias: avisa y no hace nada
  await page.fill('#codigo', 'v1.AKfyc-prueba_123.corta');
  await page.click('#usar-codigo');
  await page.waitForSelector('#toast:has-text("Ese código no está completo")');
  // el bueno, pegado en el recuadro: se conecta solo
  await page.fill('#codigo', m.codigo());
  await page.waitForSelector('#v-lista:not([hidden])');   // con un vídeo a medias, abre en la lista
  assert.equal(await page.isVisible('nav'), true);

  // «Copiar el código» (para el iPhone) y, tras desconectar este móvil, «Pegar el código»
  await page.click('#t-ajustes');
  await page.click('#copiar-codigo-2');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), m.codigo());
  page.once('dialog', (d) => d.accept());
  await page.click('#desconectar');
  await page.waitForSelector('#v-conectar:not([hidden])');
  assert.equal(await conexion(page), null);
  await page.click('#pegar-codigo');
  await page.waitForSelector('#v-lista:not([hidden])');   // con un vídeo a medias, abre en la lista
  assert.equal((await conexion(page)).llave, m.codigo().split('.').pop());

  // ya conectada, abre un código viejo (de antes de «Desconectar»): no pierde la conexión buena
  let p2 = await abrir(m.base + '#c=' + viejo);
  await p2.waitForSelector('#toast:has-text("Ese código es antiguo: la app sigue conectada como antes")');
  await p2.waitForSelector('#v-lista:not([hidden])');
  assert.equal((await conexion(p2)).llave, m.codigo().split('.').pop());
  await p2.close();

  // con la app abierta, llega un código nuevo a la misma ventana (solo cambia lo de tras «#»)
  m.comoYo(() => m.s.gs.nuevaLlaveApp());
  await page.evaluate((c) => { location.hash = '#c=' + c; }, m.codigo());
  await page.waitForFunction((ll) => (JSON.parse(localStorage.getItem('vb_conexion_v1')) || {}).llave === ll, m.codigo().split('.').pop());
  assert.equal(new URL(page.url()).hash, '', 'y se borra de la dirección');
  await page.waitForSelector('#v-lista:not([hidden])');

  // un código de otro Google: pregunta antes; si dices que no, todo sigue igual
  let pregunta = '';
  p2 = await abrir(m.base + '#c=' + m.codigoOtro(), (p) => p.once('dialog', (d) => { pregunta = d.message(); d.dismiss(); }));
  await p2.waitForSelector('#v-lista:not([hidden])');
  assert.match(pregunta, /otro Google/);
  assert.equal((await conexion(p2)).api, API);
  await p2.close();
  // si dices que sí (y ese Google la acepta), se cambia
  p2 = await abrir(m.base + '#c=' + m.codigoOtro(), (p) => p.once('dialog', (d) => d.accept()));
  await p2.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal((await conexion(p2)).api, API_OTRO);
  await p2.close();
  assert.deepEqual(errores, []);
  assert.deepEqual(red.fuera, [], 'nada sale a internet');
});

test('la app en iPhone: en Safari explica los 3 pasos; ya instalada, se conecta pegando el código', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const m = await montar(t);
  m.comoYo(() => m.s.gs.enviar({ fileId: 'archivoSubido1', nombre: 'clip.mp4', indicaciones: 'Título: A medias', plan: { titulo: 'A medias' } }));
  const safari = await movil(m, { userAgent: IPHONE });
  const page = await safari.abrir(m.base + '#c=' + m.codigo());
  // aunque haya un vídeo a medias, abre en «Nuevo»: ahí está «Copiar el código» para la app
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal(await page.isVisible('#instalar-iphone'), true);
  assert.equal(await page.isVisible('#instalar-otro'), false);
  await captura(page, 'app-iphone.png');
  // «Ahora no»… pero si vuelve a escanear el código (para la app ya instalada), «Copiar el código» vuelve a estar
  await page.click('#instalar-no');
  await page.waitForSelector('#instalar', { state: 'hidden' });
  const otraVez = await safari.abrir(m.base + '#c=' + m.codigo());
  await otraVez.waitForSelector('#instalar-iphone:not([hidden])');

  // la app de la pantalla de inicio no ve lo de Safari: empieza sin conectar y se conecta pegando
  const app = await movil(m, { userAgent: IPHONE });
  await app.ctx.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  const p2 = await app.abrir(m.base);
  await p2.waitForSelector('#v-conectar:not([hidden])');
  // ahí no sirve «escanea»: le dice los 3 pasos del iPhone
  assert.equal(await p2.isVisible('#conectar-iphone'), true);
  assert.equal(await p2.isVisible('#conectar-normal'), false);
  await captura(p2, 'app-iphone-conectar.png');
  await p2.fill('#codigo', m.codigo());
  await p2.waitForSelector('#v-lista:not([hidden])');   // (en la app, con el vídeo a medias, la lista)
  assert.equal(await p2.isVisible('#instalar'), false, 'ya instalada: no se ofrece instalar');
  assert.deepEqual(safari.errores.concat(app.errores), []);
  assert.deepEqual(safari.red.fuera.concat(app.red.fuera), [], 'nada sale a internet');
});

test('la app: si la primera conexión falla por falta de red, el código no se pierde', { skip: !chromium && 'sin Playwright', timeout: 90000 }, async (t) => {
  const m = await montar(t);
  const { red, errores, abrir } = await movil(m);
  red.cortarGoogle = true;
  const page = await abrir(m.base + '#c=' + m.codigo());
  await page.waitForSelector('#v-conectar:not([hidden])');
  assert.match(await page.textContent('#conectar-msg'), /Sin conexión con tu Google: mira que tengas internet y toca «Conectar»/);
  assert.equal(await page.inputValue('#codigo'), m.codigo(), 'el código espera en el recuadro');
  assert.equal(await conexion(page), null, 'no se guarda hasta que tu Google lo acepta');
  red.cortarGoogle = false;
  await page.click('#usar-codigo');
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal((await conexion(page)).api, API);
  assert.deepEqual(errores, []);
});

test('la app sin Instagram conectado: «📲 Llevar a Instagram» baja el vídeo listo y abre el menú de compartir', { skip: !chromium && 'sin Playwright', timeout: 150000 }, async (t) => {
  const m = await montar(t);
  // cuatro vídeos terminados (Instagram sin conectar: listos para publicarlos tú)
  const terminar = (titulo, resultados, mas) => {
    const plan = { titulo, texto: 'Texto inventado #arte', youtube: { activo: true, privacidad: 'private' }, instagram: { activo: true, modo: 'publicar' }, tiktok: { activo: false } };
    const j = m.comoYo(() => JSON.parse(JSON.stringify(m.s.gs.enviar({ fileId: 'archivoSubido1', nombre: 'clip.mp4', indicaciones: 'Título: ' + titulo, plan }))));
    const guardado = JSON.parse(m.s.props.get('T_' + j.id));
    assert.equal(guardado.plan.instagram.modo, 'preparar', 'sin Instagram conectado, tu Google lo deja en «preparar»');
    Object.assign(guardado, { estado: 'listo', progreso: 100, paso: 'Listo', resultados: Object.assign({
      youtube: { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit' }, instagram: { preparado: true, fallo: false },
    }, resultados) }, mas);
    m.s.props.set('T_' + j.id, JSON.stringify(guardado));
  };
  const drive = (id) => ({ id, url: 'https://drive.google.com/file/d/' + id + '/view' });
  // (del más viejo al más nuevo: en la lista, arriba el último)
  // enorme y sin copia ligera: solo Drive
  terminar('Uno enorme', { listo: drive('videoEnorme000'), info: { duracion: 600, cortes: 1, mb: 270 } });
  // YouTube falló, pero el vídeo está: se puede llevar a Instagram sin esperar a «Reintentar»
  terminar('Uno a medias', { listo: drive('videoMedias111'), info: { duracion: 30, cortes: 1, mb: 9 }, youtube: undefined },
    { estado: 'error', error: 'YouTube: has llegado a su límite de subidas de hoy.' });
  // grande: los móviles no comparten más de 50 MB, así que va la copia ligera del robot
  terminar('Uno largo', { listo: drive('videoGrande456'), info: { duracion: 200, cortes: 1, mb: 120 }, compartir: Object.assign(drive('videoLigero789'), { mb: 40.5 }) });
  // el de casi siempre: pequeño, se comparte el editado
  terminar('Mi mañana', { listo: drive('videoListo123'), info: { duracion: 40, cortes: 1, mb: 3.2 } });

  const { ctx, errores, abrir } = await movil(m);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(m.base).origin });
  // el menú de compartir y la pantalla encendida del móvil, de mentira (Chromium de las pruebas no los tiene)
  await ctx.addInitScript(() => {
    window.__compartido = [];
    window.__bloqueos = { pedidos: 0, activos: 0 };
    navigator.canShare = (d) => !!(d && d.files && d.files.length);
    navigator.share = (d) => { const f = d.files[0]; window.__compartido.push({ n: d.files.length, nombre: f.name, tipo: f.type, tam: f.size }); return Promise.resolve(); };
    Object.defineProperty(navigator, 'wakeLock', { value: { request: () => {
      window.__bloqueos.pedidos++; window.__bloqueos.activos++;
      const w = { released: false, release: () => { if (!w.released) { w.released = true; window.__bloqueos.activos--; } return Promise.resolve(); } };
      return Promise.resolve(w);
    } } });
  });
  // Drive: los vídeos, con permiso y CORS (como el de verdad)
  const VIDEO = Buffer.alloc(3 * 1024 * 1024 + 123, 7);
  const pedidos = [];
  await ctx.route('https://www.googleapis.com/drive/v3/files/**', (route) => {
    const r = route.request();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    pedidos.push({ id: new URL(r.url()).pathname.split('/').pop(), alt: new URL(r.url()).searchParams.get('alt'), auth: r.headers().authorization });
    return route.fulfill({ status: 200, headers: Object.assign({ 'Content-Type': 'video/mp4' }, cors), body: VIDEO });
  });

  const page = await abrir(m.base + '#c=' + m.codigo());
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal(await page.isVisible('#ig-nota'), true, 'en «Dónde»: te lo dejo listo');
  assert.equal(await page.isVisible('[data-grupo="igModo"]'), false);
  await page.click('#t-lista');
  const tarjeta = (titulo) => page.locator('.tarjeta', { hasText: titulo });
  const llevar = (titulo) => tarjeta(titulo).locator('button', { hasText: 'Llevar a Instagram' });
  const compartir = (titulo) => tarjeta(titulo).locator('button', { hasText: 'Compartir en Instagram' });
  await llevar('Mi mañana').waitFor();
  assert.equal(await tarjeta('Mi mañana').locator('a', { hasText: 'Abrir en Drive' }).count(), 1, 'y Drive, por si acaso');
  // el que falló en YouTube: «Llevar» y «Reintentar», las dos cosas
  assert.equal(await llevar('Uno a medias').count(), 1);
  assert.equal(await tarjeta('Uno a medias').locator('button', { hasText: 'Reintentar' }).count(), 1);
  assert.doesNotMatch(await tarjeta('Uno a medias').textContent(), /demasiado grande/);
  // el enorme (sin copia ligera): no se ofrece, y se dice por qué
  assert.equal(await llevar('Uno enorme').count(), 0);
  assert.match(await tarjeta('Uno enorme').textContent(), /demasiado grande para compartirlo desde aquí/);
  await captura(page, 'app-llevar.png');

  // primer toque: copia el texto y baja el vídeo (con la pantalla encendida); segundo: menú de compartir
  await llevar('Mi mañana').click();
  await compartir('Mi mañana').waitFor();
  await page.waitForSelector('#toast:has-text("Ya está (y el texto, copiado)")');
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Texto inventado #arte/, 'copiado con el primer toque');
  assert.deepEqual(pedidos, [{ id: 'videoListo123', alt: 'media', auth: pedidos[0].auth }]);
  assert.match(pedidos[0].auth, /^Bearer token-google-\d+$/);
  assert.deepEqual(await page.evaluate(() => window.__bloqueos), { pedidos: 1, activos: 0 }, 'pantalla encendida mientras bajaba, y luego suelta');
  await page.evaluate(() => navigator.clipboard.writeText('otra cosa'));
  await compartir('Mi mañana').click();
  await page.waitForFunction(() => window.__compartido.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__compartido[0]), { n: 1, nombre: 'Mi mañana.mp4', tipo: 'video/mp4', tam: VIDEO.length });
  await page.waitForSelector('#toast:has-text("El texto ya está copiado")');
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /Texto inventado #arte/, 'y otra vez al compartir');
  await compartir('Mi mañana').click();     // otra vez: ya está bajado, no lo vuelve a pedir
  assert.equal(pedidos.length, 1);

  // el largo: baja la copia ligera (no el editado), y suelta el anterior (un solo vídeo en memoria)
  await llevar('Uno largo').click();
  await compartir('Uno largo').waitFor();
  assert.equal(pedidos.length, 2);
  assert.equal(pedidos[1].id, 'videoLigero789');
  await llevar('Mi mañana').waitFor();
  await compartir('Uno largo').click();
  await page.waitForFunction(() => window.__compartido.length === 3);
  assert.equal(await page.evaluate(() => window.__compartido[2].nombre), 'Uno largo.mp4');
  assert.deepEqual(await page.evaluate(() => window.__bloqueos), { pedidos: 2, activos: 0 });
  assert.deepEqual(errores, []);
});

test('la app se puede instalar: manifiesto, iconos y service worker', { skip: !chromium && 'sin Playwright', timeout: 60000 }, async (t) => {
  const m = await montar(t);
  const { abrir } = await movil(m);
  const page = await abrir(m.base);
  const man = await (await page.request.get(m.base + 'manifest.webmanifest')).json();
  assert.equal(man.name, 'VideoBot');
  assert.equal(man.display, 'standalone');
  assert.equal(man.start_url, './');
  assert.equal(man.scope, './');
  for (const i of man.icons) {
    const r = await page.request.get(m.base + i.src);
    assert.equal(r.status(), 200, i.src);
    const png = await r.body();
    const [ancho, alto] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.equal(ancho + 'x' + alto, i.sizes, i.src);
  }
  assert.ok(man.icons.some((i) => i.sizes === '192x192') && man.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(man.icons.some((i) => i.purpose === 'maskable'));
  assert.equal((await page.request.get(m.base + 'icono-180.png')).status(), 200, 'icono para el iPhone');
  const sw = await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active && r.active.scriptURL));
  assert.equal(sw, m.base + 'sw.js');
});
