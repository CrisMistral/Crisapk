/* La pantalla del móvil (App.html) en Chromium, tamaño móvil, con un Google de mentira:
   indicaciones → «lo que voy a hacer», botones de destino, subida por trozos a Drive,
   enviar, y la tarjeta con los enlaces al terminar. Si no hay Playwright, se salta.
   VB_CAPTURAS=carpeta guarda capturas. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { montado } = require('../scripts/montar.js');

let chromium = null;
for (const donde of ['playwright', '/opt/node22/lib/node_modules/playwright']) {
  try { ({ chromium } = require(donde)); break; } catch (e) { chromium = null; }
}

test('App.html lleva la última versión del lector de indicaciones', () => {
  const { html, nuevo } = montado();
  assert.ok(html === nuevo, 'ejecuta: node videobot/scripts/montar.js');
});

test('la pantalla: de las indicaciones al vídeo enviado y terminado', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async () => {
  const html = fs.readFileSync(path.join(__dirname, '../apps-script/App.html'), 'utf8');
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.VB_CAPTURAS ? 2 : 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));

  // Google de mentira (google.script.run)
  await page.addInitScript(() => {
    window.__llamadas = [];
    window.__trabajos = [];
    const servidor = {
      inicio: () => ({ ajustes: { listo: true, llave: 'LLAVE-PRUEBA', repo: 'alguien/repo', api: 'https://script.google.com/macros/s/x/exec', hayGithub: true, hayInstagram: true }, trabajos: window.__trabajos }),
      permisoSubida: () => ({ token: 'token-de-prueba', carpeta: 'carpetaOriginales' }),
      enviar: (d) => {
        const j = { id: 'trabajo1', creado: Date.now(), nombre: d.nombre, estado: 'en cola', progreso: 0, paso: 'Esperando al robot (1-2 minutos)…', plan: d.plan, resultados: {}, avisos: [], indicaciones: d.indicaciones, fileId: d.fileId };
        window.__trabajos = [j];
        return j;
      },
      estado: () => window.__trabajos,
    };
    const crear = (ok, mal) => new Proxy({}, {
      get: (_, k) => {
        if (k === 'withSuccessHandler') return (f) => crear(f, mal);
        if (k === 'withFailureHandler') return (f) => crear(ok, f);
        return (...args) => {
          window.__llamadas.push([k, JSON.parse(JSON.stringify(args))]);
          setTimeout(() => { try { ok && ok(servidor[k](...args)); } catch (e) { mal && mal(e); } }, 30);
        };
      },
    });
    window.google = { script: { get run() { return crear(null, null); } } };
  });

  // Drive de mentira: inicio de la subida y trozos
  const trozos = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS', 'Access-Control-Expose-Headers': 'Location, Range' };
  await page.route('https://www.googleapis.com/upload/drive/v3/files**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    assert.equal(r.headers().authorization, 'Bearer token-de-prueba');
    assert.deepEqual(JSON.parse(r.postData()).parents, ['carpetaOriginales']);
    return route.fulfill({ status: 200, headers: Object.assign({ Location: 'https://subida.prueba/sesion1' }, cors), body: '' });
  });
  let recibido = 0;
  await page.route('https://subida.prueba/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const cr = r.headers()['content-range'];
    const cuerpo = r.postDataBuffer() || Buffer.alloc(0);
    trozos.push({ cr, n: cuerpo.length });
    recibido += cuerpo.length;
    const total = Number(cr.split('/')[1]);
    if (recibido < total) return route.fulfill({ status: 308, headers: Object.assign({ Range: `bytes=0-${recibido - 1}` }, cors), body: '' });
    return route.fulfill({ status: 200, headers: Object.assign({ 'Content-Type': 'application/json' }, cors), body: JSON.stringify({ id: 'archivoSubido1', name: 'clip.mp4' }) });
  });

  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForSelector('#v-nuevo:not([hidden])');
  const plan = () => page.$$eval('#plan li', (ls) => ls.map((l) => l.textContent));

  // Indicaciones → plan y botones
  await page.fill('#indicaciones', 'quita los 3 primeros segundos, quita los silencios, ponle subtítulos. Súbelo solo a YouTube en público. Título: Mi prueba #arte');
  let p = (await plan()).join(' | ');
  assert.match(p, /Quitar 3 s del principio/);
  assert.match(p, /Subtítulos automáticos/);
  assert.match(p, /YouTube: público/);
  assert.doesNotMatch(p, /Instagram/);
  assert.equal(await page.isChecked('#ig'), false);
  assert.equal(await page.inputValue('#titulo'), 'Mi prueba');
  // lo último que tocas manda: vuelvo a encender Instagram y elijo «Lo publico yo»
  await page.click('#d-ig .interruptor');
  await page.click('[data-grupo="igModo"] [data-valor="preparar"]');
  p = (await plan()).join(' | ');
  assert.match(p, /Instagram: te lo dejo preparado/);
  // atajo
  await page.click('[data-frase="un poco más rápido"]');
  assert.match(await page.inputValue('#indicaciones'), /un poco más rápido$/);
  assert.match((await plan()).join(' | '), /Velocidad x1,1/);
  if (process.env.VB_CAPTURAS) await page.screenshot({ path: path.join(process.env.VB_CAPTURAS, 'videobot-nuevo.png'), fullPage: true });

  // Elegir vídeo (9 MB → 2 trozos) y enviar
  assert.equal(await page.isDisabled('#enviar'), true);
  await page.setInputFiles('#archivo', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(9 * 1024 * 1024, 1) });
  await page.waitForSelector('#elegido:not([hidden])');
  assert.match(await page.textContent('#e-datos'), /9 MB/);
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])', { timeout: 20000 });
  assert.deepEqual(trozos.map((t) => t.cr), ['bytes 0-8388607/9437184', 'bytes 8388608-9437183/9437184']);
  const llamadas = await page.evaluate(() => window.__llamadas);
  const envio = llamadas.find((l) => l[0] === 'enviar')[1][0];
  assert.equal(envio.fileId, 'archivoSubido1');
  assert.equal(envio.nombre, 'clip.mp4');
  assert.equal(envio.plan.titulo, 'Mi prueba');
  assert.deepEqual(envio.plan.hashtags, ['#arte']);
  assert.equal(envio.plan.silencios, true);
  assert.equal(envio.plan.subtitulos, true);
  assert.deepEqual(envio.plan.recorte.inicio, 3);
  assert.deepEqual(envio.plan.youtube, { activo: true, privacidad: 'public' });
  assert.deepEqual(envio.plan.instagram, { activo: true, modo: 'preparar' });
  assert.match(await page.textContent('#lista'), /Esperando al robot/);
  assert.equal(await page.textContent('#insignia'), '1');

  // El robot termina: la tarjeta enseña los enlaces
  await page.evaluate(() => {
    const j = window.__trabajos[0];
    Object.assign(j, { estado: 'listo', progreso: 100, paso: 'Listo', resultados: {
      youtube: { id: 'abc', url: 'https://youtu.be/abc', studio: 'https://studio.youtube.com/video/abc/edit' },
      instagram: { preparado: true, texto: 'Texto\n\n#arte' },
      listo: { id: 'd1', url: 'https://drive.google.com/file/d/d1/view' },
      info: { duracion: 42, cortes: 7 },
    } });
  });
  await page.click('#t-lista');
  await page.waitForSelector('text=Terminar en YouTube Studio');
  assert.equal(await page.getAttribute('a:has-text("Terminar en YouTube Studio")', 'href'), 'https://studio.youtube.com/video/abc/edit');
  assert.ok(await page.$('text=Copiar el texto para Instagram'));
  assert.equal(await page.getAttribute('a:has-text("Bajar el vídeo para publicarlo")', 'href'), 'https://drive.google.com/file/d/d1/view');
  assert.match(await page.textContent('#lista'), /Dura 0:42/);
  if (process.env.VB_CAPTURAS) await page.screenshot({ path: path.join(process.env.VB_CAPTURAS, 'videobot-lista.png'), fullPage: true });

  // Ajustes
  await page.click('#t-ajustes');
  assert.equal(await page.textContent('#llave'), 'LLAVE-PRUEBA');
  assert.match(await page.getAttribute('#a-github', 'placeholder'), /guardada/);

  assert.deepEqual(errores, []);
  await browser.close();
  srv.close();
});

test('fuera de Google (p. ej. en GitHub Pages) no se rompe: explica dónde se abre', { skip: !chromium && 'sin Playwright', timeout: 60000 }, async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.setContent(fs.readFileSync(path.join(__dirname, '../apps-script/App.html'), 'utf8'));
  await page.waitForSelector('#fuera:not([hidden])');
  assert.deepEqual(errores, []);
  await browser.close();
});
