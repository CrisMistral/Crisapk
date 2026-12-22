/* El robot entero (worker/run.js) contra un Google y un Instagram de mentira en este
   ordenador, con el Apps Script de verdad (Codigo.gs en el simulador) contestando.
   Comprueba: que todo llega a su sitio, que una subida cortada se reanuda, que Instagram
   puede recoger el vídeo y que en los registros (públicos) no sale nada privado.
   Necesita FFmpeg; si no está, se salta. Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawnSync, spawn } = require('child_process');
const { crear } = require('./apps-script-simulado.js');
const sello = require('../worker/lib/sello.js');

const hayFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const LLAVE = sello.b64url(crypto.randomBytes(32));
const TITULO = 'Título secreto de prueba';
const TEXTO = 'Texto del post que no debe salir en los registros';

function leerCuerpo(req) {
  return new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
}
const escuchar = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

/** Ejecuta el robot sin bloquear (los «Google» de mentira viven en este mismo proceso). */
function robot(env) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, '../worker/run.js')], { env: Object.assign({}, process.env, env) });
    let out = '';
    const leer = (c) => { out += c; if (process.env.VB_DEPURAR) process.stderr.write('[robot] ' + c); };
    p.stdout.on('data', leer);
    p.stderr.on('data', leer);
    p.on('close', (codigo) => resolve({ codigo, out }));
  });
}

test('el robot edita, guarda en Drive, sube a YouTube (reanudando) y publica en Instagram', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = path.join(dir, 'original.mp4');
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-filter_complex', "[1:a]volume='if(between(t,2,3.5),0,0.5)':eval=frame[a]",
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', original]);
  assert.ok(fs.existsSync(original));

  // ── Google de mentira ──
  const g = { tokens: new Set(), sesiones: new Map(), subidos: [], cortes: 0, n: 0 };
  const gsrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const auth = (req.headers.authorization || '').replace('Bearer ', '');
    if (!g.tokens.has(auth)) { res.writeHead(401); return res.end('{"error":{"message":"bad token"}}'); }
    if (req.method === 'GET' && u.pathname === '/drive/v3/files/videoOriginal123' && u.searchParams.get('alt') === 'media') {
      res.writeHead(200, { 'Content-Length': fs.statSync(original).size });
      return fs.createReadStream(original).pipe(res);
    }
    if (req.method === 'POST' && u.pathname.startsWith('/upload/')) {
      const meta = JSON.parse((await leerCuerpo(req)).toString());
      const id = 'ses' + (++g.n);
      g.sesiones.set(id, { meta, tipo: u.pathname.includes('youtube') ? 'youtube' : 'drive', total: Number(req.headers['x-upload-content-length']), datos: Buffer.alloc(0), cortar: u.pathname.includes('youtube') });
      res.writeHead(200, { Location: `http://127.0.0.1:${g.puerto}/sesion/${id}` });
      return res.end();
    }
    const m = /^\/sesion\/(\w+)$/.exec(u.pathname);
    if (req.method === 'PUT' && m && g.sesiones.has(m[1])) {
      const s = g.sesiones.get(m[1]);
      const cr = req.headers['content-range'] || '';
      if (/^bytes \*\//.test(cr)) {
        await leerCuerpo(req);
        res.writeHead(308, s.datos.length ? { Range: `bytes=0-${s.datos.length - 1}` } : {});
        return res.end();
      }
      const desde = Number(/^bytes (\d+)-/.exec(cr)[1]);
      assert.equal(desde, s.datos.length, 'reanuda justo donde se cortó');
      if (s.cortar) {                       // la primera vez, se corta a medias
        s.cortar = false;
        let llevo = 0;
        req.on('data', (c) => {
          const cabe = Math.min(c.length, Math.floor(s.total / 2) - llevo);
          if (cabe > 0) { s.datos = Buffer.concat([s.datos, c.subarray(0, cabe)]); llevo += cabe; }
          if (llevo >= Math.floor(s.total / 2)) { g.cortes++; req.socket.destroy(); }
        });
        return;
      }
      s.datos = Buffer.concat([s.datos, await leerCuerpo(req)]);
      if (s.datos.length < s.total) { res.writeHead(308, { Range: `bytes=0-${s.datos.length - 1}` }); return res.end(); }
      g.subidos.push(s);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(s.tipo === 'youtube' ? { id: 'yt' + m[1] } : { id: 'dr' + m[1], webViewLink: 'https://drive.google.com/file/d/dr' + m[1] + '/view' }));
    }
    res.writeHead(404); res.end('{}');
  });
  g.puerto = await escuchar(gsrv);

  // ── Instagram de mentira ──
  const ig = { recogido: null, publicado: 0, caption: null };
  const isrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const cuerpo = req.method === 'POST' ? new URLSearchParams((await leerCuerpo(req)).toString()) : u.searchParams;
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (cuerpo.get('access_token') !== 'ig-token-prueba-123456') { res.writeHead(400); return res.end(JSON.stringify({ error: { code: 190, message: 'Invalid OAuth access token' } })); }
    if (u.pathname === '/me') return json({ user_id: '17841400000000', username: 'cuenta_prueba' });
    if (u.pathname === '/17841400000000/media' && req.method === 'POST') {
      assert.equal(cuerpo.get('media_type'), 'REELS');
      ig.caption = cuerpo.get('caption');
      const r = await fetch(cuerpo.get('video_url'));    // Instagram recoge el vídeo
      ig.recogido = Buffer.from(await r.arrayBuffer());
      return json({ id: 'contenedor1' });
    }
    if (u.pathname === '/contenedor1') return json({ status_code: 'FINISHED', id: 'contenedor1' });
    if (u.pathname === '/17841400000000/media_publish') { ig.publicado++; return json({ id: 'media1' }); }
    if (u.pathname === '/media1') return json({ permalink: 'https://www.instagram.com/reel/PRUEBA/' });
    res.writeHead(404); res.end('{}');
  });
  const igPuerto = await escuchar(isrv);

  // ── Tu Apps Script (de verdad, en el simulador) detrás de una dirección local ──
  let orden = null;
  const s = crear({
    propiedades: { VIDEOBOT_KEY: LLAVE, GITHUB_TOKEN: 'github_pat_prueba', INSTAGRAM_TOKEN: 'ig-token-prueba-123456' },
    red: (url, o) => { if (/dispatches$/.test(url)) { orden = JSON.parse(o.payload).inputs; return { code: 204, body: '' }; } },
  });
  const tokenOriginal = s.gs.ScriptApp.getOAuthToken;
  s.gs.ScriptApp.getOAuthToken = () => { const t = tokenOriginal(); g.tokens.add(t); return t; };
  const asrv = http.createServer(async (req, res) => {
    const out = s.gs.doPost({ postData: { contents: (await leerCuerpo(req)).toString() } });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(out.getContent());
  });
  const aPuerto = await escuchar(asrv);
  s.props.set('API_URL', `http://127.0.0.1:${aPuerto}/exec`);
  s.gs.inicio();
  s.archivos.set('videoOriginal123', { id: 'videoOriginal123', name: 'clip.mp4', mimeType: 'video/mp4', size: String(fs.statSync(original).size), trashed: false });
  const plan = { silencios: true, formato: 'vertical', titulo: TITULO, texto: TEXTO, hashtags: ['#prueba'], youtube: { activo: true, privacidad: 'private' }, instagram: { activo: true, modo: 'publicar' } };
  const j = s.gs.enviar({ fileId: 'videoOriginal123', nombre: 'clip.mp4', plan });
  assert.ok(orden && orden.trabajo === j.id);

  // ── El robot ──
  const salida = await robot({
    VIDEOBOT_KEY: LLAVE, VB_TRABAJO: orden.trabajo, VB_SELLO: orden.sello, RUNNER_TEMP: dir,
    VB_BASE_GOOGLE: `http://127.0.0.1:${g.puerto}`, VB_BASE_IG: `http://127.0.0.1:${igPuerto}`,
    VB_EXPONER: 'local', VB_IG_ESPERA: '20', GITHUB_ACTIONS: 'true',
  });
  gsrv.close(); isrv.close(); asrv.close();

  const fin = s.gs.estado()[0];
  assert.equal(salida.codigo, 0, salida.out);
  assert.equal(fin.estado, 'listo', fin.error || salida.out);
  assert.equal(fin.progreso, 100);
  // Drive: el editado; YouTube: privado y reanudado tras el corte
  const yt = g.subidos.find((x) => x.tipo === 'youtube');
  const dr = g.subidos.find((x) => x.tipo === 'drive');
  assert.equal(g.cortes, 1, 'la subida a YouTube se cortó una vez');
  assert.ok(yt && dr);
  assert.ok(yt.datos.equals(dr.datos), 'YouTube recibe el vídeo entero, igual que Drive');
  assert.equal(yt.meta.status.privacyStatus, 'private');
  assert.equal(yt.meta.snippet.title, TITULO);
  assert.equal(dr.meta.name, TITULO + ' (editado).mp4');
  assert.match(fin.resultados.youtube.studio, /^https:\/\/studio\.youtube\.com\/video\/ytses\d+\/edit$/);
  // Instagram: recogió el mismo vídeo y se publicó una vez
  assert.ok(ig.recogido && ig.recogido.equals(dr.datos));
  assert.equal(ig.publicado, 1);
  assert.equal(ig.caption, TEXTO + '\n\n#prueba');
  assert.equal(fin.resultados.instagram.permalink, 'https://www.instagram.com/reel/PRUEBA/');
  // El vídeo editado: vertical y sin el silencio del medio
  const vid = path.join(dir, 'editado.mp4');
  fs.writeFileSync(vid, dr.datos);
  const info = await require('../worker/lib/video.js').analizar(vid);
  assert.equal(`${info.ancho}x${info.alto}`, '1080x1920');
  assert.ok(info.duracion > 4.5 && info.duracion < 5.6, 'dura ~5 s (6 menos el silencio): ' + info.duracion);
  // Registros públicos: nada privado
  for (const privado of [TITULO, TEXTO, LLAVE, 'ig-token-prueba-123456', `127.0.0.1:${aPuerto}`, 'token-google-', 'instagram.com/reel']) {
    const visible = salida.out.split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n');
    assert.ok(!visible.includes(privado), 'en los registros aparece: ' + privado + '\n' + visible);
  }
  assert.match(salida.out, /::add-mask::/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('si algo falla, el trabajo queda en error con un mensaje claro (y no se publica nada)', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 60000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  let orden = null;
  const s = crear({ propiedades: { VIDEOBOT_KEY: LLAVE, GITHUB_TOKEN: 't' }, red: (url, o) => { orden = JSON.parse(o.payload).inputs; return { code: 204 }; } });
  const gsrv = http.createServer((req, res) => { res.writeHead(404); res.end('{"error":{"errors":[{"reason":"notFound"}],"message":"File not found"}}'); });
  const gp = await escuchar(gsrv);
  const asrv = http.createServer(async (req, res) => { res.end(s.gs.doPost({ postData: { contents: (await leerCuerpo(req)).toString() } }).getContent()); });
  const ap = await escuchar(asrv);
  s.props.set('API_URL', `http://127.0.0.1:${ap}/exec`);
  s.gs.inicio();
  s.archivos.set('videoBorrado1234', { id: 'videoBorrado1234', name: 'a.mp4', mimeType: 'video/mp4', size: '1', trashed: false });
  s.gs.enviar({ fileId: 'videoBorrado1234', plan: {} });
  const r = await robot({ VIDEOBOT_KEY: LLAVE, VB_TRABAJO: orden.trabajo, VB_SELLO: orden.sello, RUNNER_TEMP: dir, VB_BASE_GOOGLE: `http://127.0.0.1:${gp}` });
  gsrv.close(); asrv.close();
  const fin = s.gs.estado()[0];
  assert.equal(r.codigo, 0, r.out);
  assert.equal(fin.estado, 'error');
  assert.match(fin.error, /No encuentro el archivo en tu Drive/);
  // y con otra llave, el robot ni siquiera entiende la orden
  const r2 = await robot({ VIDEOBOT_KEY: sello.b64url(crypto.randomBytes(32)), VB_TRABAJO: orden.trabajo, VB_SELLO: orden.sello, RUNNER_TEMP: dir });
  assert.equal(r2.codigo, 1);
  assert.match(r2.out, /no coincide/);
  fs.rmSync(dir, { recursive: true, force: true });
});
