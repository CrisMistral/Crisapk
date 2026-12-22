/* ─── Dejar el vídeo en una dirección pública un rato (para que Instagram lo recoja) ───
   Un servidor mínimo en el robot sirve SOLO ese archivo en una ruta imposible de adivinar,
   y un túnel gratuito de Cloudflare (sin cuenta) le da una dirección https pública.
   En cuanto Instagram lo tiene, se cierra todo. */
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { espera } = require('./red.js');

function servirArchivo(archivo) {
  const ruta = '/' + crypto.randomBytes(18).toString('hex') + '.mp4';
  const tam = fs.statSync(archivo).size;
  const srv = http.createServer((req, res) => {
    if (req.url.split('?')[0] !== ruta || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404); res.end(); return; }
    const cab = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let ini = 0, fin = tam - 1, codigo = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) { ini = Number(m[1]); if (m[2]) fin = Math.min(Number(m[2]), tam - 1); } else ini = Math.max(0, tam - Number(m[2]));
      if (ini > fin || ini >= tam) { res.writeHead(416, { 'Content-Range': `bytes */${tam}` }); res.end(); return; }
      codigo = 206;
      cab['Content-Range'] = `bytes ${ini}-${fin}/${tam}`;
    }
    cab['Content-Length'] = String(fin - ini + 1);
    res.writeHead(codigo, cab);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(archivo, { start: ini, end: fin }).pipe(res);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, ruta, puerto: srv.address().port })));
}

async function asegurarCloudflared(dir) {
  if (process.env.CLOUDFLARED) return process.env.CLOUDFLARED;
  const destino = path.join(dir, 'cloudflared');
  if (fs.existsSync(destino)) return destino;
  const r = await fetch('https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64', { redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error('No he podido descargar el túnel (HTTP ' + r.status + ').');
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()), { mode: 0o755 });
  return destino;
}

/** Devuelve { url, cerrar() }. Con VB_EXPONER=local (pruebas) no abre túnel. */
async function exponer(archivo, { dir }) {
  const { srv, ruta, puerto } = await servirArchivo(archivo);
  if (process.env.VB_EXPONER === 'local') return { url: `http://127.0.0.1:${puerto}${ruta}`, cerrar: () => srv.close() };
  let proc = null;
  const cerrar = () => { if (proc) proc.kill(); srv.close(); };
  try {
    const bin = await asegurarCloudflared(dir);
    proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${puerto}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    const base = await new Promise((resolve, reject) => {
      let texto = '';
      const t = setTimeout(() => reject(new Error('El túnel no arranca.')), 60000);
      const mirar = (c) => {
        texto = (texto + c).slice(-20000);
        const m = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/.exec(texto);
        if (m) { clearTimeout(t); resolve(m[0]); }
      };
      proc.stdout.on('data', mirar);
      proc.stderr.on('data', mirar);
      proc.on('exit', () => { clearTimeout(t); reject(new Error('El túnel se ha cerrado.')); });
    });
    const url = base + ruta;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
        if (r.status === 200) return { url, cerrar };
      } catch (e) { /* aún no se ve desde fuera */ }
      await espera(3000);
    }
    throw new Error('El túnel no responde.');
  } catch (e) {
    cerrar();
    throw e;
  }
}

module.exports = { exponer, servirArchivo };
