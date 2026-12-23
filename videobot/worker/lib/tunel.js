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
const { ejecutar } = require('./video.js');

// El túnel, del repositorio de paquetes de Cloudflare, en una versión fija y con su huella:
// si lo descargado no coincide, no se usa. Para ponerlo al día, «Version» y «SHA256» de
// https://pkg.cloudflare.com/cloudflared/dists/noble/main/binary-amd64/Packages
const CLOUDFLARED = {
  url: 'https://pkg.cloudflare.com/cloudflared/pool/main/c/cloudflared/cloudflared_2026.12.2_amd64.deb',
  sha256: 'a260a36f2ca67f64f71c8cdfda0e1c7a5c8bc32c6da0bb186f4a3e4481a11ac9',
};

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
  const r = await fetch(CLOUDFLARED.url, { redirect: 'follow', signal: AbortSignal.timeout(120000) });
  if (!r.ok) throw new Error('No he podido descargar el túnel (HTTP ' + r.status + ').');
  const deb = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha256').update(deb).digest('hex') !== CLOUDFLARED.sha256) throw new Error('El túnel descargado no es el que esperaba: no lo uso.');
  const paquete = path.join(dir, 'cloudflared.deb'), abierto = path.join(dir, 'cloudflared-deb');
  fs.writeFileSync(paquete, deb);
  if ((await ejecutar('dpkg-deb', ['-x', paquete, abierto])).codigo !== 0) throw new Error('No he podido abrir el paquete del túnel.');
  fs.copyFileSync(path.join(abierto, 'usr', 'bin', 'cloudflared'), destino);
  fs.chmodSync(destino, 0o755);
  fs.rmSync(abierto, { recursive: true, force: true });
  fs.rmSync(paquete, { force: true });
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

module.exports = { exponer, servirArchivo, asegurarCloudflared, CLOUDFLARED };
