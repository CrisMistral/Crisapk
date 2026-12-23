/* El robot entero (worker/run.js) contra un Google, un Instagram y un TikTok de mentira en
   este ordenador, con el Apps Script de verdad (Codigo.gs en el simulador) contestando.
   Comprueba: que todo llega a su sitio, que una subida cortada se reanuda, que Instagram
   puede recoger el vídeo, el formato museo entero (marco, capítulos, música, volumen,
   miniatura), el borrador de TikTok, traer un reel de Instagram y que en los registros
   (públicos) no sale nada privado.
   Necesita FFmpeg (y Pillow + NumPy para el museo); si no están, se salta. Datos inventados. */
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
const hayDibujo = spawnSync('python3', ['-c', 'import PIL, numpy']).status === 0;
const LLAVE = sello.b64url(crypto.randomBytes(32));
const TITULO = 'Título secreto de prueba';
const TEXTO = 'Texto del post que no debe salir en los registros';
const IG_TOKEN = 'ig-token-prueba-123456';
const TT_TOKEN = 'tt-token-prueba-123456';

function leerCuerpo(req) {
  return new Promise((r) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => r(Buffer.concat(c))); });
}
// lo que devuelve el simulador vive en otro «mundo» de JavaScript: se compara como JSON
const plano = (o) => JSON.parse(JSON.stringify(o));
const escuchar = (srv) => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));

/** Ejecuta el robot sin bloquear (los servicios de mentira viven en este mismo proceso). */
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

/** Un vídeo de prueba (barras de colores y un pitido con un silencio en medio). */
function videoPrueba(dir, { ancho = 640, alto = 360, duracion = 6, silencio = [2, 3.5] } = {}) {
  const f = path.join(dir, 'original.mp4');
  spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${ancho}x${alto}:rate=30:duration=${duracion}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${duracion}`, '-filter_complex', `[1:a]volume='if(between(t,${silencio[0]},${silencio[1]}),0,0.5)':eval=frame[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f]);
  assert.ok(fs.existsSync(f));
  return f;
}

/** Monta los servicios de mentira, manda el trabajo desde «tu pantalla» y ejecuta el robot. */
async function escenario({ dir, original, plan, reel, tiktok, transcripcion, driveLleno = 0, reintentar = false, llaveEnArchivo = false, sinInstagram = false, env: envExtra = {} }) {
  // ── Google de mentira ──
  const g = { tokens: new Set(), sesiones: new Map(), subidos: [], cortes: 0, n: 0, miniatura: null, driveLleno };
  const gsrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const auth = (req.headers.authorization || '').replace('Bearer ', '');
    if (!g.tokens.has(auth)) { res.writeHead(401); return res.end('{"error":{"message":"bad token"}}'); }
    if (req.method === 'GET' && u.pathname === '/drive/v3/files/videoOriginal123' && u.searchParams.get('alt') === 'media') {
      res.writeHead(200, { 'Content-Length': fs.statSync(original).size });
      return fs.createReadStream(original).pipe(res);
    }
    if (req.method === 'POST' && u.pathname === '/upload/youtube/v3/thumbnails/set') {
      g.miniatura = { videoId: u.searchParams.get('videoId'), tipo: req.headers['content-type'], datos: await leerCuerpo(req) };
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"kind":"youtube#thumbnailSetResponse"}');
    }
    if (req.method === 'POST' && u.pathname.startsWith('/upload/drive') && g.driveLleno > 0) {   // Drive lleno
      g.driveLleno--;
      await leerCuerpo(req);
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 403, message: 'The user has exceeded their Drive storage quota', errors: [{ reason: 'storageQuotaExceeded' }] } }));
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
  const ig = { recogido: null, publicado: 0, caption: null, bajado: 0 };
  const isrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/cdn/reel.mp4') {             // el vídeo del reel (enlace firmado, sin llave)
      ig.bajado++;
      res.writeHead(200, { 'Content-Length': fs.statSync(original).size });
      return fs.createReadStream(original).pipe(res);
    }
    const cuerpo = req.method === 'POST' ? new URLSearchParams((await leerCuerpo(req)).toString()) : u.searchParams;
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (cuerpo.get('access_token') !== IG_TOKEN) { res.writeHead(400); return res.end(JSON.stringify({ error: { code: 190, message: 'Invalid OAuth access token' } })); }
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
    if (u.pathname === '/17900000000000001' && cuerpo.get('fields') === 'media_type,media_url') {
      return json({ id: '17900000000000001', media_type: 'VIDEO', media_url: `http://127.0.0.1:${ig.puerto}/cdn/reel.mp4` });
    }
    res.writeHead(404); res.end('{}');
  });
  ig.puerto = await escuchar(isrv);

  // ── TikTok de mentira (bandeja de subidas) ──
  const tt = { init: null, trozos: [], consultas: 0 };
  const tsrv = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.method === 'PUT' && u.pathname === '/subida/v1') {
      tt.trozos.push({ rango: req.headers['content-range'], tipo: req.headers['content-type'], llave: req.headers.authorization || '', datos: await leerCuerpo(req) });
      res.writeHead(201); return res.end();
    }
    if (req.headers.authorization !== 'Bearer ' + TT_TOKEN) return json({ error: { code: 'access_token_invalid', message: 'no' } }, 401);
    const cuerpo = JSON.parse((await leerCuerpo(req)).toString() || '{}');
    if (u.pathname === '/v2/post/publish/inbox/video/init/') {
      tt.init = cuerpo;
      return json({ data: { publish_id: 'v_inbox_file~v2.prueba', upload_url: `http://127.0.0.1:${tt.puerto}/subida/v1` }, error: { code: 'ok', message: '' } });
    }
    if (u.pathname === '/v2/post/publish/status/fetch/') {
      tt.consultas++;
      return json({ data: { status: tt.consultas < 2 ? 'PROCESSING_UPLOAD' : 'SEND_TO_USER_INBOX' }, error: { code: 'ok', message: '' } });
    }
    json({ error: { code: 'not_found', message: '' } }, 404);
  });
  tt.puerto = await escuchar(tsrv);

  // ── Tu Apps Script (de verdad, en el simulador) detrás de una dirección local ──
  let orden = null;
  const propiedades = { VIDEOBOT_KEY: LLAVE, GITHUB_TOKEN: 'github_pat_prueba', INSTAGRAM_TOKEN: IG_TOKEN };
  if (tiktok) Object.assign(propiedades, { TIKTOK_TOKEN: TT_TOKEN, TIKTOK_HASTA: String(Date.now() + 3600e3) });
  const s = crear({
    propiedades,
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
  const j = reel ? s.gs.enviar({ instagram: reel, nombre: 'Reel', plan }) : s.gs.enviar({ fileId: 'videoOriginal123', nombre: 'clip.mp4', plan });
  assert.ok(orden && orden.trabajo === j.id);
  // un vídeo mandado cuando había llave de Instagram (o de antes): ahora ya no la hay
  if (sinInstagram) s.props.delete('INSTAGRAM_TOKEN');

  // ── El robot ──
  const correr = async () => {
    const env = {
      VIDEOBOT_KEY: LLAVE, VB_TRABAJO: orden.trabajo, VB_SELLO: orden.sello, RUNNER_TEMP: dir,
      VB_BASE_GOOGLE: `http://127.0.0.1:${g.puerto}`, VB_BASE_IG: `http://127.0.0.1:${ig.puerto}`, VB_BASE_TIKTOK: `http://127.0.0.1:${tt.puerto}`,
      VB_EXPONER: 'local', VB_IG_ESPERA: '20', VB_TT_ESPERA: '20', VB_SIN_DESCARGAS: '1', GITHUB_ACTIONS: 'true',
    };
    Object.assign(env, envExtra);
    if (llaveEnArchivo) {          // como en GitHub: la llave en un archivo, no en el entorno
      delete env.VIDEOBOT_KEY;
      env.VB_LLAVE_ARCHIVO = path.join(dir, 'vb-llave');
      fs.writeFileSync(env.VB_LLAVE_ARCHIVO, LLAVE);
    }
    if (transcripcion) {
      env.VB_TRANSCRIPCION = path.join(dir, 'transcripcion.json');
      fs.writeFileSync(env.VB_TRANSCRIPCION, JSON.stringify(transcripcion));
    }
    const r = await robot(env);
    if (llaveEnArchivo) r.llaveBorrada = !fs.existsSync(env.VB_LLAVE_ARCHIVO);
    return r;
  };
  let salida = await correr(), primera = null;
  if (reintentar) {               // «🔁 Reintentar» desde tu pantalla: otra orden, otro robot
    primera = { salida, fin: plano(s.gs.estado()[0]) };
    s.gs.reintentar(j.id);
    salida = await correr();
  }
  gsrv.close(); isrv.close(); tsrv.close(); asrv.close();
  const visible = [primera && primera.salida.out, salida.out].filter(Boolean).join('\n').split('\n').filter((l) => !l.startsWith('::add-mask::')).join('\n');
  return { g, ig, tt, s, salida, primera, visible, fin: s.gs.estado()[0], aPuerto };
}

const sinPrivado = (visible, privados) => {
  for (const p of privados) assert.ok(!visible.includes(p), 'en los registros aparece: ' + p + '\n' + visible);
};

test('el robot edita, guarda en Drive, sube a YouTube (reanudando) y publica en Instagram', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = videoPrueba(dir);
  const plan = {
    estilo: 'normal', silencios: true, subtitulos: false, formato: 'vertical', titulo: TITULO, texto: TEXTO, hashtags: ['#prueba'],
    youtube: { activo: true, privacidad: 'private' }, instagram: { activo: true, modo: 'publicar' }, tiktok: { activo: true, modo: 'borrador' },
  };
  // sin palabras reconocibles (solo un pitido): corta por silencios
  const { g, ig, salida, visible, fin, aPuerto } = await escenario({ dir, original, plan, transcripcion: { palabras: [] } });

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
  assert.equal(g.miniatura, null, 'sin formato museo no hay miniatura');
  // Instagram: recogió el mismo vídeo y se publicó una vez
  assert.ok(ig.recogido && ig.recogido.equals(dr.datos));
  assert.equal(ig.publicado, 1);
  assert.equal(ig.caption, TEXTO + '\n\n#prueba');
  assert.equal(fin.resultados.instagram.permalink, 'https://www.instagram.com/reel/PRUEBA/');
  // TikTok como borrador, pero sin conexión: te lo deja preparado y te dice por qué
  assert.deepEqual(plano(fin.resultados.tiktok), { preparado: true });
  assert.ok((fin.avisos || []).some((a) => /^TikTok: no he podido entrar en tu TikTok/.test(a)), (fin.avisos || []).join(' | '));
  // el texto del post no se guarda aparte (la pantalla lo saca del plan)
  assert.equal(fin.resultados.post, undefined);
  // El vídeo editado: vertical y sin el silencio del medio
  const vid = path.join(dir, 'editado.mp4');
  fs.writeFileSync(vid, dr.datos);
  const info = await require('../worker/lib/video.js').analizar(vid);
  assert.equal(`${info.ancho}x${info.alto}`, '1080x1920');
  assert.ok(info.duracion > 4.5 && info.duracion < 5.6, 'dura ~5 s (6 menos el silencio): ' + info.duracion);
  // Registros públicos: nada privado
  sinPrivado(visible, [TITULO, TEXTO, LLAVE, IG_TOKEN, `127.0.0.1:${aPuerto}`, 'token-google-', 'instagram.com/reel']);
  assert.match(salida.out, /::add-mask::/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('formato museo: marco, capítulos, cartelitas, música, volumen, miniatura y borrador en TikTok', { skip: (!hayFfmpeg && 'sin FFmpeg') || (!hayDibujo && 'sin Pillow/NumPy'), timeout: 240000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = videoPrueba(dir, { ancho: 360, alto: 640, duracion: 10, silencio: [4, 5.5] });
  // lo que «dice» el vídeo (inventado): con un «eh» y una palabra repetida, que se quitan
  const frase = 'Hola esto es una prueba eh de de palabrasecreta. ¿Funciona bien? Seguimos con otra frase inventada para ver los cortes. Y acabamos aquí.';
  const palabras = [];
  let t = 0.3;
  for (const w of frase.split(' ')) {
    if (t > 3.8 && t < 5.6) t = 5.6;                    // en el silencio del vídeo no se habla
    palabras.push({ t0: +t.toFixed(3), t1: +(t + 0.26).toFixed(3), w: ' ' + w });
    t += 0.3 + (/[.?]$/.test(w) ? 0.4 : 0);
  }
  assert.ok(t < 10, 'todo dentro del vídeo');
  const plan = {
    titulo: TITULO, texto: TEXTO, hashtags: ['#prueba'], formato: 'vertical',
    museo: {
      pared: 'menta', musica: 'vals',
      capitulos: [{ t: 0, titulo: 'Capítulo inventado' }, { t: 5.6, titulo: 'Segunda parte inventada' }],
      cartelas: [{ t: 2, l1: 'Persona inventada', l2: 'Obra de prueba, 1917' }],
    },
    youtube: { activo: true, privacidad: 'unlisted' }, instagram: { activo: false }, tiktok: { activo: true, modo: 'borrador' },
  };
  const { g, tt, salida, visible, fin, aPuerto } = await escenario({ dir, original, plan, tiktok: true, transcripcion: { palabras } });

  assert.equal(salida.codigo, 0, salida.out);
  assert.equal(fin.estado, 'listo', (fin.error || '') + '\n' + salida.out);
  assert.ok(!(fin.avisos || []).length, 'sin avisos: ' + (fin.avisos || []).join(' | '));
  assert.equal(fin.resultados.info.museo, true);
  // Drive: el vídeo, los subtítulos y la portada
  const nombres = g.subidos.filter((x) => x.tipo === 'drive').map((x) => x.meta.name).sort();
  assert.deepEqual(nombres, [TITULO + ' (editado).mp4', TITULO + ' (portada).jpg', TITULO + '.srt'].sort());
  const dr = g.subidos.find((x) => x.meta.name === TITULO + ' (editado).mp4');
  const srt = g.subidos.find((x) => x.meta.name === TITULO + '.srt').datos.toString();
  assert.match(srt, /palabrasecreta/);
  assert.ok(!/\beh\b/.test(srt), 'el «eh» se ha quitado de los subtítulos: ' + srt);
  assert.ok(!/de de/.test(srt), 'la palabra repetida se ha quitado: ' + srt);
  // El vídeo: vertical 1080x1920 a 30 fps, con las dos cartelas de capítulo y el volumen de tu formato
  const vid = path.join(dir, 'museo.mp4');
  fs.writeFileSync(vid, dr.datos);
  const V = require('../worker/lib/video.js');
  const info = await V.analizar(vid);
  assert.equal(`${info.ancho}x${info.alto}`, '1080x1920');
  assert.ok(Math.abs(info.fps - 30) < 0.01, 'fps ' + info.fps);
  assert.ok(info.duracion > 10 && info.duracion < 16, 'charla (~8 s) + 2 cartelas de capítulo: ' + info.duracion);
  const ebu = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', vid, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const I = Number((/I:\s+(-?[\d.]+) LUFS/.exec(ebu.slice(ebu.lastIndexOf('Summary:'))) || [])[1]);
  const pico = Number((/Peak:\s+(-?[\d.]+) dBFS/.exec(ebu.slice(ebu.lastIndexOf('Summary:'))) || [])[1]);
  assert.ok(I > -16 && I < -12, 'volumen ~−14 LUFS: ' + I);
  assert.ok(pico < -0.5, 'picos por debajo de −1 dB (con margen): ' + pico);
  // dentro del marco se ve tu vídeo entero: ni la parte de abajo se queda negra
  const luz = (crop) => Number((/YAVG=([\d.]+)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-ss', '3.6', '-i', vid, '-frames:v', '1',
    '-vf', `crop=${crop},signalstats,metadata=print:key=lavfi.signalstats.YAVG`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr) || [])[1]);
  const arriba = luz('780:120:150:250'), abajo = luz('780:120:150:1120');
  assert.ok(abajo > 40 && abajo > arriba * 0.5, `la parte de abajo del cuadro se ve (arriba ${arriba}, abajo ${abajo})`);
  // YouTube: oculto, con los capítulos en la descripción y la miniatura puesta
  const yt = g.subidos.find((x) => x.tipo === 'youtube');
  assert.ok(yt.datos.equals(dr.datos), 'los Shorts (menos de 3 min) van en vertical');
  assert.equal(yt.meta.status.privacyStatus, 'unlisted');
  assert.match(yt.meta.snippet.description, /^00:00 Capítulo inventado\n00:0\d Segunda parte inventada\n\n/);
  assert.ok(g.miniatura && g.miniatura.videoId === fin.resultados.youtube.id && g.miniatura.tipo === 'image/jpeg');
  assert.equal(g.miniatura.datos.subarray(0, 2).toString('hex'), 'ffd8', 'la miniatura es un JPEG');
  assert.equal(fin.resultados.youtube.miniatura, true);
  // TikTok: el mismo vídeo, de una vez, a la bandeja (sin la llave en la subida)
  assert.deepEqual(tt.init, { source_info: { source: 'FILE_UPLOAD', video_size: dr.datos.length, chunk_size: dr.datos.length, total_chunk_count: 1 } });
  assert.equal(tt.trozos.length, 1);
  assert.equal(tt.trozos[0].rango, `bytes 0-${dr.datos.length - 1}/${dr.datos.length}`);
  assert.equal(tt.trozos[0].tipo, 'video/mp4');
  assert.equal(tt.trozos[0].llave, '');
  assert.ok(tt.trozos[0].datos.equals(dr.datos));
  assert.deepEqual(plano(fin.resultados.tiktok), { borrador: true, estado: 'en tu TikTok' });
  // Registros públicos: nada privado (ni lo que dices, ni capítulos, ni cartelitas)
  sinPrivado(visible, [TITULO, TEXTO, LLAVE, IG_TOKEN, TT_TOKEN, `127.0.0.1:${aPuerto}`, 'token-google-', 'palabrasecreta', 'Capítulo inventado', 'Segunda parte', 'Persona inventada', 'Obra de prueba']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('sin Instagram conectado: te lo deja listo (sin error), con una copia ligera para compartir desde el móvil', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = videoPrueba(dir);
  // el plan aún dice «publicar» (se mandó cuando había llave): sin llave, no es un error
  const plan = {
    estilo: 'normal', silencios: false, subtitulos: false, formato: 'vertical', titulo: TITULO, texto: TEXTO,
    youtube: { activo: false }, instagram: { activo: true, modo: 'publicar' }, tiktok: { activo: false },
  };
  // (aquí, «grande» es más de 300 KB: así la prueba no tiene que hacer un vídeo de 50 MB)
  const { g, ig, salida, visible, fin } = await escenario({ dir, original, plan, sinInstagram: true, env: { VB_COMPARTIR_BYTES: '300000' } });
  assert.equal(salida.codigo, 0, salida.out);
  assert.equal(fin.estado, 'listo', fin.error || salida.out);
  assert.equal(fin.error, null);
  assert.deepEqual(plano(fin.resultados.instagram), { preparado: true, fallo: false });
  assert.equal(ig.publicado, 0);
  // en Drive: el editado y su copia ligera (más pequeña, y por debajo del tope)
  const editado = g.subidos.find((x) => x.meta.name === TITULO + ' (editado).mp4');
  const ligera = g.subidos.find((x) => x.meta.name === TITULO + ' (para compartir).mp4');
  assert.ok(editado && ligera, g.subidos.map((x) => x.meta.name).join(' | '));
  assert.ok(editado.datos.length > 300000, 'el editado es «grande»: ' + editado.datos.length);
  assert.ok(ligera.datos.length < editado.datos.length && ligera.datos.length <= 300000 * 1.2, 'copia ligera: ' + ligera.datos.length);
  assert.match(fin.resultados.compartir.id, /^drses\d+$/);
  assert.equal(fin.resultados.compartir.mb, Math.round(ligera.datos.length / 1e5) / 10);
  // es el mismo vídeo: misma forma (a 720p, porque toca a pocos bits), duración y sonido
  const V = require('../worker/lib/video.js');
  const [a, b] = ['editado', 'ligera'].map((n, i) => { const f = path.join(dir, n + '.mp4'); fs.writeFileSync(f, [editado, ligera][i].datos); return f; });
  const [ia, ib] = [await V.analizar(a), await V.analizar(b)];
  assert.equal(`${ia.ancho}x${ia.alto}`, '1080x1920');
  assert.equal(`${ib.ancho}x${ib.alto}`, '720x1280');
  assert.ok(Math.abs(ia.duracion - ib.duracion) < 0.2, ia.duracion + ' / ' + ib.duracion);
  assert.ok(ib.audio, 'con sonido');
  sinPrivado(visible, [TITULO, TEXTO, LLAVE, IG_TOKEN, 'token-google-']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('la copia para compartir: cabe en el tope, y solo baja a 720p si toca a pocos bits', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 120000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-ligera-'));
  const antes = process.env.VB_COMPARTIR_BYTES;
  t.after(() => {
    if (antes === undefined) delete process.env.VB_COMPARTIR_BYTES; else process.env.VB_COMPARTIR_BYTES = antes;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const V = require('../worker/lib/video.js');
  assert.equal(V.MAX_COMPARTIR(), Number(antes) || 45e6);
  const medir = async (entrada, tope, duracion) => {
    process.env.VB_COMPARTIR_BYTES = String(tope);
    const salida = path.join(dir, 'ligera.mp4');
    await V.aligerar({ entrada, salida, duracion });
    const i = await V.analizar(salida), tam = fs.statSync(salida).size;
    assert.ok(tam <= tope * 1.1, `cabe: ${tam} de ${tope}`);
    return `${i.ancho}x${i.alto}`;
  };
  const vertical = videoPrueba(dir, { ancho: 1080, alto: 1920, duracion: 5, silencio: [1, 2] });
  assert.equal(await medir(vertical, 3e6, 5), '1080x1920', 'con bits de sobra, se queda como está');
  assert.equal(await medir(vertical, 6e5, 5), '720x1280');
  const horizontal = videoPrueba(dir, { ancho: 1920, alto: 1080, duracion: 5, silencio: [1, 2] });
  assert.equal(await medir(horizontal, 6e5, 5), '1280x720');
  const pequeno = videoPrueba(dir, { ancho: 640, alto: 360, duracion: 5, silencio: [1, 2] });
  assert.equal(await medir(pequeno, 6e5, 5), '640x360', 'uno pequeño no se agranda');
});

test('un reel de tu Instagram se baja de ahí y va a YouTube (y a TikTok, preparado)', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 180000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = videoPrueba(dir, { ancho: 360, alto: 640 });
  const plan = {
    estilo: 'normal', silencios: false, subtitulos: false, formato: 'original', titulo: TITULO, texto: TEXTO,
    youtube: { activo: true, privacidad: 'private' }, instagram: { activo: false }, tiktok: { activo: true, modo: 'preparar' },
  };
  const { g, ig, tt, salida, visible, fin } = await escenario({ dir, original, plan, reel: '17900000000000001', tiktok: true });

  assert.equal(salida.codigo, 0, salida.out);
  assert.equal(fin.estado, 'listo', (fin.error || '') + '\n' + salida.out);
  assert.equal(ig.bajado, 1, 'el vídeo se bajó de Instagram');
  assert.equal(ig.publicado, 0, 'no se vuelve a publicar en Instagram');
  const yt = g.subidos.find((x) => x.tipo === 'youtube');
  assert.ok(yt, 'llega a YouTube');
  assert.equal(yt.meta.snippet.title, TITULO);
  const vid = path.join(dir, 'reel.mp4');
  fs.writeFileSync(vid, yt.datos);
  const info = await require('../worker/lib/video.js').analizar(vid);
  assert.ok(Math.abs(info.duracion - 6) < 0.3, 'entero, sin cortes: ' + info.duracion);
  assert.equal(tt.init, null, 'en modo «preparado» no se manda nada a TikTok');
  assert.deepEqual(plano(fin.resultados.tiktok), { preparado: true });
  assert.ok(!(fin.avisos || []).some((a) => /TikTok/.test(a)), 'si eliges «Lo subo yo», sin avisos: ' + (fin.avisos || []).join(' | '));
  sinPrivado(visible, [TITULO, TEXTO, IG_TOKEN, '17900000000000001', '/cdn/reel']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Drive lleno: queda en error, y «Reintentar» lo guarda sin volver a subirlo a YouTube', { skip: !hayFfmpeg && 'sin FFmpeg', timeout: 240000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-robot-'));
  const original = videoPrueba(dir);
  const plan = {
    estilo: 'normal', silencios: false, subtitulos: false, formato: 'original', titulo: TITULO, texto: TEXTO,
    youtube: { activo: true, privacidad: 'private' }, instagram: { activo: false }, tiktok: { activo: false },
  };
  const { g, primera, salida, visible, fin } = await escenario({ dir, original, plan, driveLleno: 1, reintentar: true, llaveEnArchivo: true });
  // la primera vez: YouTube sí, Drive no → error con «Reintentar» (el editado no se da por bueno)
  assert.equal(primera.salida.codigo, 0, primera.salida.out);
  assert.equal(primera.fin.estado, 'error');
  assert.match(primera.fin.error, /^Drive: no he podido guardar el vídeo editado\. Tu Google Drive está lleno: libera espacio y dale a «Reintentar»\.$/);
  assert.ok(primera.fin.resultados.youtube && primera.fin.resultados.youtube.id, 'lo de YouTube queda apuntado');
  assert.equal(primera.fin.resultados.listo, undefined);
  // al reintentar: se guarda en Drive y YouTube no se repite
  assert.equal(salida.codigo, 0, salida.out);
  assert.equal(fin.estado, 'listo', (fin.error || '') + '\n' + salida.out);
  assert.match(fin.resultados.listo.url, /^https:\/\/drive\.google\.com\/file\/d\//);
  assert.equal(g.subidos.filter((x) => x.tipo === 'youtube').length, 1, 'a YouTube, una sola vez');
  assert.equal(g.subidos.filter((x) => x.tipo === 'drive').length, 1);
  // la llave llegó en un archivo que el robot borró nada más leerlo
  assert.equal(primera.salida.llaveBorrada, true);
  assert.equal(salida.llaveBorrada, true);
  sinPrivado(visible, [TITULO, TEXTO, LLAVE, IG_TOKEN, 'token-google-']);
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
