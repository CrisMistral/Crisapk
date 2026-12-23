/* La pantalla del móvil (App.html) en Chromium, tamaño móvil, con un Google de mentira:
   indicaciones → «lo que voy a hacer», botones de destino (y que se recuerdan), subida por
   trozos a Drive, enviar, la tarjeta con los enlaces al terminar, TikTok (conectar y
   borrador), traer un reel de tu Instagram y los ajustes. Si no hay Playwright, se salta.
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
const HTML = () => fs.readFileSync(path.join(__dirname, '../apps-script/App.html'), 'utf8');
// como se ve en el móvil: desde arriba y sin los avisos que flotan
const captura = async (page, nombre) => {
  if (!process.env.VB_CAPTURAS) return;
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(process.env.VB_CAPTURAS, nombre), fullPage: true, style: '#toast { display: none !important; }' });
};

/** Abre la pantalla con un Google de mentira. `datos` es lo que contesta inicio() y compañía. */
async function abrir(t, datos) {
  const srv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(HTML()); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  // pase lo que pase, se cierra (si no, la prueba se queda colgada)
  t.after(async () => { await browser.close(); srv.close(); });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: process.env.VB_CAPTURAS ? 2 : 1, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.addInitScript((d) => {
    window.__llamadas = [];
    window.__trabajos = d.trabajos || [];
    const servidor = {
      inicio: () => ({ ajustes: d.ajustes, trabajos: window.__trabajos, preferencias: d.preferencias || {} }),
      permisoSubida: () => ({ token: 'token-de-prueba', carpeta: 'carpetaOriginales' }),
      enviar: (x) => {
        const j = { id: 'trabajo1', creado: Date.now(), nombre: x.nombre, estado: 'en cola', progreso: 0, paso: 'Esperando al robot (1-2 minutos)…', plan: x.plan, resultados: {}, avisos: [], indicaciones: x.indicaciones, fileId: x.fileId || '', origen: x.instagram ? { instagram: x.instagram } : null };
        window.__trabajos = [j];
        return j;
      },
      estado: () => window.__trabajos,
      reelsInstagram: () => d.reels || [],
      enlaceTiktok: () => 'https://www.tiktok.com/v2/auth/authorize/?client_key=clave-prueba&state=abc',
      comprobar: () => Object.assign({ ajustes: d.ajustes }, d.comprobar || {}),
      guardarAjustes: () => Object.assign({ ajustes: d.ajustes }, d.comprobar || {}),
      nuevaLlaveApp: () => Object.assign({}, d.ajustes, { app: d.appNueva }),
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
  }, datos);
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  const plan = async () => (await page.$$eval('#plan li', (ls) => ls.map((l) => l.textContent))).join(' | ');
  const llamada = async (nombre) => { const l = (await page.evaluate(() => window.__llamadas)).filter((x) => x[0] === nombre); return l.length ? l[l.length - 1][1] : null; };
  return { page, errores, plan, llamada };
}

const AJUSTES = { listo: true, llave: 'LLAVE-PRUEBA', repo: 'alguien/repo', api: 'https://script.google.com/macros/s/x/exec', hayGithub: true, hayInstagram: true };

test('App.html y la app del móvil (app/index.html) llevan lo último de shared/', () => {
  const m = montado();
  assert.ok(m.html === m.nuevo, 'App.html: ejecuta node videobot/scripts/montar.js');
  assert.ok(m.movil === m.movilAntes, 'app/index.html: ejecuta node videobot/scripts/montar.js');
});

test('la pantalla: de las indicaciones al vídeo enviado y terminado', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const { page, errores, plan, llamada } = await abrir(t, {
    ajustes: AJUSTES,
    comprobar: { tiktok: { ok: null, texto: 'Sin conectar (no hace falta): te dejaré los vídeos listos para subirlos tú.' } },
  });

  // Drive de mentira: inicio de la subida y trozos
  const trozos = [];
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, PUT, OPTIONS', 'Access-Control-Expose-Headers': 'Location, Range' };
  let inicioSubida = null;
  await page.route('https://www.googleapis.com/upload/drive/v3/files**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    inicioSubida = { auth: r.headers().authorization, cuerpo: JSON.parse(r.postData()) };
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

  await page.waitForSelector('#v-nuevo:not([hidden])');
  // de fábrica: formato museo, y TikTok sin conectar te lo deja preparado
  let p = await plan();
  assert.match(p, /Formato museo/);
  assert.match(p, /Quitar pausas, «eh» y palabras repetidas/);
  assert.match(p, /TikTok: te lo dejo preparado/);
  assert.equal(await page.isVisible('#tt-nota'), true, 'avisa de que TikTok no está conectado');
  assert.equal(await page.isVisible('[data-grupo="ttModo"]'), false);
  assert.equal(await page.isVisible('#traer-ig'), true, 'con Instagram conectado se pueden traer sus vídeos');

  // un atajo después de «… Título: …» va en su línea: no se mete en el título
  await page.fill('#indicaciones', 'quita los silencios. Título: Mi mañana');
  await page.click('[data-frase="un poco más rápido"]');
  assert.equal(await page.inputValue('#indicaciones'), 'quita los silencios. Título: Mi mañana\nun poco más rápido');
  assert.equal(await page.inputValue('#titulo'), 'Mi mañana');
  assert.match(await plan(), /Velocidad x1,1/);

  // Indicaciones → plan y botones
  await page.fill('#indicaciones', 'quita los 3 primeros segundos, quita los silencios, ponle subtítulos. Súbelo solo a YouTube en público. Título: Mi prueba #arte');
  p = await plan();
  assert.match(p, /Quitar 3 s del principio/);
  assert.match(p, /Subtítulos en caja granate/);
  assert.match(p, /YouTube: público/);
  assert.doesNotMatch(p, /Instagram|TikTok/);
  assert.equal(await page.isChecked('#ig'), false);
  assert.equal(await page.isChecked('#tt'), false);
  assert.equal(await page.inputValue('#titulo'), 'Mi prueba');
  // lo último que tocas manda: vuelvo a encender Instagram y elijo «Lo publico yo»
  await page.click('#d-ig .interruptor');
  await page.click('[data-grupo="igModo"] [data-valor="preparar"]');
  p = await plan();
  assert.match(p, /Instagram: te lo dejo preparado/);
  // atajos: uno normal y una cartelita (en su línea, para seguir escribiendo)
  await page.click('[data-frase="un poco más rápido"]');
  assert.match(await page.inputValue('#indicaciones'), /un poco más rápido$/);
  assert.match(await plan(), /Velocidad x1,1/);
  await page.click('[data-frase="cartela: "]');
  assert.match(await page.inputValue('#indicaciones'), /\ncartela: $/);
  await page.keyboard.type('Persona inventada / Obra de prueba, 1917');
  assert.match(await plan(), /Persona inventada/);
  await captura(page, 'videobot-nuevo.png');

  // Elegir vídeo (9 MB → 2 trozos) y enviar
  assert.equal(await page.isDisabled('#enviar'), true);
  await page.setInputFiles('#archivo', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(9 * 1024 * 1024, 1) });
  await page.waitForSelector('#elegido:not([hidden])');
  assert.match(await page.textContent('#e-datos'), /9 MB/);
  assert.equal(await page.isVisible('#traer-ig'), false);
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])', { timeout: 20000 });
  assert.equal(inicioSubida.auth, 'Bearer token-de-prueba');
  assert.deepEqual(inicioSubida.cuerpo.parents, ['carpetaOriginales']);
  assert.deepEqual(trozos.map((x) => x.cr), ['bytes 0-8388607/9437184', 'bytes 8388608-9437183/9437184']);
  const envio = (await llamada('enviar'))[0];
  assert.equal(envio.fileId, 'archivoSubido1');
  assert.equal(envio.nombre, 'clip.mp4');
  assert.equal(envio.plan.titulo, 'Mi prueba');
  assert.deepEqual(envio.plan.hashtags, ['#arte']);
  assert.equal(envio.plan.estilo, 'museo');
  assert.equal(envio.plan.silencios, true);
  assert.equal(envio.plan.subtitulos, true);
  assert.deepEqual(envio.plan.recorte.inicio, 3);
  assert.deepEqual(envio.plan.youtube, { activo: true, privacidad: 'public' });
  assert.deepEqual(envio.plan.instagram, { activo: true, modo: 'preparar' });
  assert.deepEqual(envio.plan.tiktok, { activo: false, modo: 'preparar' });
  assert.deepEqual(envio.plan.museo.cartela, { l1: 'Persona inventada', l2: 'Obra de prueba, 1917' });
  // solo se recuerda lo que tocaste a mano (no lo que salió del texto)
  assert.deepEqual(envio.preferencias, { instagram: { activo: true, modo: 'preparar' } });
  assert.match(await page.textContent('#lista'), /Esperando al robot/);
  assert.equal(await page.textContent('#insignia'), '1');

  // El robot termina: la tarjeta enseña los enlaces
  await page.evaluate(() => {
    const j = window.__trabajos[0];
    Object.assign(j, { estado: 'listo', progreso: 100, paso: 'Listo', resultados: {
      youtube: { id: 'abc', url: 'https://youtu.be/abc', studio: 'https://studio.youtube.com/video/abc/edit' },
      instagram: { preparado: true },
      post: { texto: 'Texto\n\n#arte' },
      listo: { id: 'd1', url: 'https://drive.google.com/file/d/d1/view' },
      portada: { id: 'd2', url: 'https://drive.google.com/file/d/d2/view' },
      info: { duracion: 42, cortes: 7, museo: true },
    } });
  });
  await page.click('#t-lista');
  await page.waitForSelector('text=Terminar en YouTube Studio');
  assert.equal(await page.getAttribute('a:has-text("Terminar en YouTube Studio")', 'href'), 'https://studio.youtube.com/video/abc/edit');
  assert.ok(await page.$('text=Copiar el texto para Instagram'));
  assert.equal(await page.getAttribute('a:has-text("Abrir en Drive")', 'href'), 'https://drive.google.com/file/d/d1/view');
  assert.equal(await page.getAttribute('a:has-text("Portada")', 'href'), 'https://drive.google.com/file/d/d2/view');
  assert.match(await page.textContent('#lista'), /Dura 0:42 · 7 trozos · 🖼️ formato museo/);
  await captura(page, 'videobot-lista.png');

  // Otra versión: vuelve con los mismos sitios y textos (sin subir el vídeo otra vez)
  await page.click('text=Otra versión');
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.match(await page.textContent('#e-nombre'), /clip\.mp4/);
  assert.equal(await page.isChecked('#ig'), true);
  assert.equal(await page.inputValue('#titulo'), 'Mi prueba');

  // Ajustes
  await page.click('#t-ajustes');
  assert.equal(await page.textContent('#llave'), 'LLAVE-PRUEBA');
  assert.match(await page.getAttribute('#a-github', 'placeholder'), /guardada/);
  assert.equal(await page.isVisible('#p-tiktok'), false, 'sin app de TikTok no se ofrece conectar');
  // «ℹ️» cuando algo no hace falta
  await page.click('#comprobar');
  await page.waitForSelector('.comprobacion:has-text("TikTok")');
  assert.match(await page.textContent('.comprobacion:has-text("TikTok")'), /^ℹ️🎵 TikTok/);

  assert.deepEqual(errores, []);
});

test('TikTok conectado: borrador en tu TikTok, opciones recordadas y conectar desde ⚙️', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const ajustes = Object.assign({}, AJUSTES, { hayTiktokApp: true, tiktokConectado: true });
  const { page, errores, plan, llamada } = await abrir(t, {
    ajustes,
    preferencias: { youtube: { privacidad: 'unlisted' }, instagram: { activo: false }, tiktok: { modo: 'borrador' } },
    comprobar: {
      youtube: { ok: true, texto: 'Canal: Canal de prueba' }, github: { ok: true, texto: 'Todo bien' },
      instagram: { ok: true, texto: 'Conectado' }, tiktok: { ok: true, texto: 'Conectado como Cuenta de prueba.' }, api: { ok: true, texto: 'Se entienden' },
    },
  });
  await page.waitForSelector('#v-nuevo:not([hidden])');
  // tus opciones de la última vez
  assert.equal(await page.isChecked('#ig'), false);
  assert.equal(await page.getAttribute('[data-grupo="ytPriv"] [data-valor="unlisted"]', 'aria-pressed'), 'true');
  assert.equal(await page.isVisible('#tt-nota'), false);
  assert.equal(await page.getAttribute('[data-grupo="ttModo"] [data-valor="borrador"]', 'aria-pressed'), 'true');
  assert.match(await plan(), /TikTok: te llega como borrador/);
  // «en TikTok lo subo yo» desde el texto
  await page.fill('#indicaciones', 'a tiktok lo subo yo');
  assert.match(await plan(), /TikTok: te lo dejo preparado/);
  await page.fill('#indicaciones', '');
  await page.click('[data-grupo="ttModo"] [data-valor="preparar"]');
  await page.setInputFiles('#archivo', { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.alloc(2000, 1) });
  await page.route('https://www.googleapis.com/upload/drive/v3/files**', (route) => route.fulfill({ status: 200, headers: { Location: 'https://subida.prueba/s', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Location' }, body: '' }));
  await page.route('https://subida.prueba/**', (route) => route.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }, body: '{"id":"archivoSubido2","name":"clip.mp4"}' }));
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])', { timeout: 20000 });
  const envio = (await llamada('enviar'))[0];
  assert.deepEqual(envio.plan.tiktok, { activo: true, modo: 'preparar' });
  assert.deepEqual(envio.preferencias, { tiktok: { modo: 'preparar' } });
  // vuelve al formulario: ahora empieza con «Lo subo yo» (lo recuerda)
  await page.click('#t-nuevo');
  assert.equal(await page.getAttribute('[data-grupo="ttModo"] [data-valor="preparar"]', 'aria-pressed'), 'true');

  // resultado: el vídeo está en tu TikTok
  await page.evaluate(() => {
    Object.assign(window.__trabajos[0], { estado: 'listo', progreso: 100, resultados: {
      tiktok: { borrador: true, estado: 'en tu TikTok' }, post: { texto: 'Texto inventado' }, listo: { url: 'https://drive.google.com/file/d/d1/view' },
    } });
  });
  await page.click('#t-lista');
  await page.waitForSelector('text=Abre TikTok');
  assert.ok(await page.$('text=Copiar el texto para TikTok'));

  // Ajustes: conectar TikTok en dos toques, y comprobarlo
  await page.click('#t-ajustes');
  assert.equal(await page.isVisible('#p-tiktok'), true);
  assert.equal(await page.textContent('#tt-redir'), AJUSTES.api);
  await page.click('#conectar-tt');
  await page.waitForSelector('#tt-abrir:not([hidden])');
  assert.match(await page.getAttribute('#tt-enlace', 'href'), /^https:\/\/www\.tiktok\.com\/v2\/auth\/authorize\//);
  await page.click('#comprobar');
  await page.waitForSelector('.comprobacion:has-text("TikTok")');
  const filas = await page.$$eval('.comprobacion', (fs_) => fs_.map((f) => f.textContent));
  assert.ok(filas.some((f) => /^✅🎵 TikTok/.test(f)), filas.join(' | '));
  await captura(page, 'videobot-ajustes.png');
  assert.deepEqual(errores, []);
});

test('«Otra versión» de algo ya publicado no lo publica otra vez sin que lo elijas', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const trabajos = [{
    id: 'publicado1', creado: Date.now() - 3600e3, nombre: 'clip.mp4', estado: 'listo', progreso: 100, paso: 'Listo', avisos: [],
    indicaciones: 'Título: Mi prueba', fileId: 'archivo1', origen: null,
    plan: { titulo: 'Mi prueba', texto: 'Texto inventado', hashtags: ['#prueba'], youtube: { activo: true, privacidad: 'public' }, instagram: { activo: true, modo: 'publicar' }, tiktok: { activo: false } },
    resultados: { youtube: { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit' }, instagram: { id: 'media1', permalink: 'https://www.instagram.com/reel/PRUEBA/' } },
  }];
  const { page, errores, plan } = await abrir(t, { ajustes: AJUSTES, trabajos });
  await page.waitForSelector('#v-nuevo:not([hidden])');
  await page.click('#t-lista');
  await page.click('text=Otra versión');
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.match(await page.textContent('#toast'), /La otra ya está publicada en Instagram y YouTube: esta no la publico/);
  assert.equal(await page.getAttribute('[data-grupo="igModo"] [data-valor="preparar"]', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('[data-grupo="ytPriv"] [data-valor="private"]', 'aria-pressed'), 'true');
  let p = await plan();
  assert.match(p, /Instagram: te lo dejo preparado/);
  assert.match(p, /YouTube: privado/);
  // si de verdad quieres publicarla otra vez, es un toque
  await page.click('[data-grupo="igModo"] [data-valor="publicar"]');
  p = await plan();
  assert.match(p, /Instagram: publicar directamente/);
  assert.deepEqual(errores, []);
});

test('sin Instagram conectado: te lo deja listo para publicarlo tú (aunque el texto diga «publícalo»)', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const trabajos = [{
    id: 'hecho1', creado: Date.now() - 3600e3, nombre: 'clip.mp4', estado: 'listo', progreso: 100, paso: 'Listo', avisos: [],
    indicaciones: 'Título: Mi prueba', fileId: 'archivo1', origen: null,
    plan: { titulo: 'Mi prueba', texto: 'Texto inventado', youtube: { activo: true, privacidad: 'private' }, instagram: { activo: true, modo: 'preparar' }, tiktok: { activo: false } },
    resultados: { youtube: { id: 'abc', studio: 'https://studio.youtube.com/video/abc/edit' }, instagram: { preparado: true }, listo: { id: 'archivoListo1', url: 'https://drive.google.com/file/d/archivoListo1/view' } },
  }];
  const { page, errores, plan, llamada } = await abrir(t, {
    ajustes: Object.assign({}, AJUSTES, { hayInstagram: false }), trabajos,
    comprobar: { instagram: { ok: null, texto: 'Sin conectar (no hace falta): te dejaré los vídeos listos para publicarlos tú.' } },
  });
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.match(await plan(), /Instagram: te lo dejo preparado/);
  assert.equal(await page.isVisible('#ig-nota'), true);
  assert.equal(await page.isVisible('[data-grupo="igModo"]'), false, 'sin conectar no hay «Publicar ya»');
  assert.equal(await page.isVisible('#traer-ig'), false, 'ni «Traer de Instagram»');
  await page.fill('#indicaciones', 'publícalo directamente en Instagram');
  assert.match(await plan(), /Instagram: te lo dejo preparado/);

  // en la pantalla de Google (no es la app) no hay «Llevar a Instagram»: el vídeo, en Drive
  await page.click('#t-lista');
  await page.waitForSelector('#lista:has-text("Mi prueba")');
  assert.equal(await page.isVisible('text=Llevar a Instagram'), false);
  assert.equal(await page.isVisible('text=Abrir en Drive'), true);

  // «Otra versión» → «publícalo» → a Google le llega «preparar»
  await page.click('text=Otra versión');
  await page.waitForSelector('#v-nuevo:not([hidden])');
  await page.fill('#indicaciones', 'publícalo en Instagram. Título: Otra');
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])');
  assert.deepEqual((await llamada('enviar'))[0].plan.instagram, { activo: true, modo: 'preparar' });

  // ⚙️: Instagram en ℹ️ (no hace falta) y su llave, dentro de «si quieres»
  await page.click('#t-ajustes');
  assert.equal(await page.isVisible('#a-ig'), false);
  await page.click('#comprobar');
  await page.waitForSelector('.comprobacion:has-text("Instagram")');
  assert.match(await page.textContent('.comprobacion:has-text("Instagram")'), /^ℹ️📸 Instagram/);
  await page.click('#ig-datos summary');
  assert.equal(await page.isVisible('#a-ig'), true);
  assert.deepEqual(errores, []);
});

test('traer un vídeo de tu Instagram y llevarlo a YouTube y TikTok tal cual', { skip: !chromium && 'sin Playwright', timeout: 120000 }, async (t) => {
  const reels = [
    { id: '17900000000000001', texto: 'Una idea inventada #arte #prueba\nSegunda línea del texto', miniatura: '', enlace: 'https://www.instagram.com/reel/PRUEBA1/', fecha: '2026-11-02T10:00:00+0000', enviado: 0 },
    { id: '17900000000000002', texto: 'Otro vídeo', miniatura: '', enlace: 'https://www.instagram.com/reel/PRUEBA2/', fecha: '2026-10-20T10:00:00+0000', enviado: 1760000000000 },
  ];
  const { page, errores, plan, llamada } = await abrir(t, { ajustes: AJUSTES, reels });
  await page.waitForSelector('#v-nuevo:not([hidden])');
  await page.click('#traer-ig');
  await page.waitForSelector('.reel');
  assert.equal(await page.$$eval('.reel', (r) => r.length), 2);
  assert.match(await page.textContent('#reels-lista'), /ya enviado/);
  await captura(page, 'videobot-reels.png');
  await page.click('.reel >> nth=0');
  await page.waitForSelector('#elegido:not([hidden])');
  assert.match(await page.textContent('#e-nombre'), /Reel del 2\/11\/26/);
  assert.equal(await page.inputValue('#titulo'), 'Una idea inventada');
  assert.match(await page.inputValue('#texto'), /Segunda línea del texto/);
  assert.equal(await page.isVisible('#d-ig'), false, 'ya está en Instagram');
  const p = await plan();
  assert.doesNotMatch(p, /museo|pausas|Subtítulos/i, 'va tal cual: ' + p);
  await page.click('#enviar');
  await page.waitForSelector('#v-lista:not([hidden])');
  const envio = (await llamada('enviar'))[0];
  assert.equal(envio.instagram, '17900000000000001');
  assert.equal(envio.fileId, undefined);
  assert.equal(envio.plan.estilo, 'normal');
  assert.equal(envio.plan.silencios, false);
  assert.equal(envio.plan.subtitulos, false);
  assert.equal(envio.plan.formato, 'original');
  assert.equal(envio.plan.instagram.activo, false);
  assert.equal(envio.plan.youtube.activo, true);
  assert.equal(envio.plan.tiktok.activo, true);
  assert.equal(envio.plan.titulo, 'Una idea inventada');
  // «otra versión» de un reel: sigue siendo el reel
  await page.evaluate(() => Object.assign(window.__trabajos[0], { estado: 'listo', resultados: { tiktok: { preparado: true }, post: { texto: 'x' } } }));
  await page.click('#t-lista');
  await page.click('text=Otra versión');
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.match(await page.textContent('#e-nombre'), /📲/);
  assert.deepEqual(errores, []);
});

test('en tu Google, ⚙️ enseña el código para la app del móvil (solo si lo pides)', { skip: !chromium && 'sin Playwright', timeout: 60000 }, async (t) => {
  const codigo = (llave) => 'v1.AKfyc-prueba_123.' + llave;
  const enlace = (llave) => 'https://fantastic-arithmetic-ef000d.netlify.app/videobot/app/#c=' + codigo(llave);
  const LL1 = 'L'.repeat(43), LL2 = 'M'.repeat(43);
  const { page, errores } = await abrir(t, {
    ajustes: Object.assign({}, AJUSTES, { app: { codigo: codigo(LL1), enlace: enlace(LL1) } }),
    appNueva: { codigo: codigo(LL2), enlace: enlace(LL2) },
  });
  await page.waitForSelector('#v-nuevo:not([hidden])');
  assert.equal(await page.isVisible('#instalar'), false, 'en tu Google no se ofrece instalar');
  await page.click('#t-ajustes');
  assert.equal(await page.isVisible('#p-app'), true);
  assert.equal(await page.isVisible('#p-esta-app'), false);
  assert.equal(await page.isVisible('#qr-caja'), false, 'el código no se ve hasta que lo pides');
  assert.equal(await page.isVisible('#app-nueva'), true, '«Desconectar los móviles» sin tener que enseñar el código');
  assert.equal(await page.isVisible('#p-llave'), true, 'en tu Google sí se ve la llave del robot');
  await page.click('#ver-qr');
  await page.waitForSelector('#qr svg');
  assert.equal(await page.getAttribute('#app-enlace', 'href'), enlace(LL1));
  await captura(page, 'videobot-qr.png');
  // desconectar los móviles: código nuevo en el momento
  page.once('dialog', (dl) => dl.accept());
  const antes = await page.innerHTML('#qr');
  await page.click('#app-nueva');
  await page.waitForFunction((e) => document.getElementById('app-enlace').getAttribute('href') === e, enlace(LL2));
  assert.notEqual(await page.innerHTML('#qr'), antes);
  await page.click('#ver-qr');
  assert.equal(await page.isVisible('#qr-caja'), false);
  assert.equal(await page.textContent('#qr'), '', 'al ocultarlo, se borra');
  assert.deepEqual(errores, []);
});

test('fuera de Google (p. ej. en GitHub Pages) no se rompe: explica dónde se abre', { skip: !chromium && 'sin Playwright', timeout: 60000 }, async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errores = [];
  page.on('pageerror', (e) => errores.push(e.message));
  await page.setContent(HTML());
  await page.waitForSelector('#fuera:not([hidden])');
  assert.deepEqual(errores, []);
});
