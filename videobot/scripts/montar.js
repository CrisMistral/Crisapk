#!/usr/bin/env node
/* Monta las dos caras de la pantalla de VideoBot:
   1. Copia videobot/shared/{indicaciones,sello-web,qr}.js dentro de apps-script/App.html, entre
      sus marcas ⟪…⟫ (Apps Script no puede cargar archivos de fuera).
   2. Hace videobot/app/index.html (la app del móvil) a partir de App.html: la misma pantalla, con
      lo que necesita una app (manifiesto, iconos) y window.VB_APP = true.
   node videobot/scripts/montar.js              → actualiza los dos
   node videobot/scripts/montar.js --comprobar  → solo mira que estén al día (lo usan las pruebas) */
'use strict';
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const app = path.join(raiz, 'apps-script', 'App.html');
const movil = path.join(raiz, 'app', 'index.html');
const PIEZAS = [['indicaciones', 'indicaciones.js'], ['sello-web', 'sello-web.js'], ['qr', 'qr.js']];

const CABEZA_APP = [
  '<link rel="manifest" href="manifest.webmanifest">',
  '<meta name="theme-color" content="#6d4ee0">',
  '<link rel="icon" type="image/png" sizes="192x192" href="icono-192.png">',
  '<link rel="apple-touch-icon" href="icono-180.png">',
  '<meta name="apple-mobile-web-app-capable" content="yes">',
  '<meta name="mobile-web-app-capable" content="yes">',
  '<meta name="apple-mobile-web-app-title" content="VideoBot">',
  '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
  '<meta name="referrer" content="no-referrer">',
  '<script>window.VB_APP = true;</script>',
].join('\n');

/** Cambia `buscar` (que tiene que estar una vez) por `poner`, sin las sorpresas de «$» de replace. */
function cambiar(texto, buscar, poner) {
  const i = texto.indexOf(buscar);
  if (i < 0 || texto.indexOf(buscar, i + 1) >= 0) throw new Error('No encuentro una sola vez: ' + buscar);
  return texto.slice(0, i) + poner + texto.slice(i + buscar.length);
}

function deMovil(html) {
  let h = cambiar(html, '<!DOCTYPE html>\n', '<!DOCTYPE html>\n<!-- Hecho por videobot/scripts/montar.js a partir de apps-script/App.html: no lo edites aquí. -->\n');
  // los enlaces de fuera (YouTube Studio, Drive, TikTok…) se abren en el navegador y la app se queda donde estaba
  h = cambiar(h, '<base target="_top">', '<base target="_blank">');
  return cambiar(h, '<title>VideoBot</title>', '<title>VideoBot</title>\n' + CABEZA_APP);
}

function montado() {
  const html = fs.readFileSync(app, 'utf8');
  let nuevo = html;
  for (const [marca, archivo] of PIEZAS) {
    const fuente = fs.readFileSync(path.join(raiz, 'shared', archivo), 'utf8').trim();
    const re = new RegExp('(\\/\\* ⟪' + marca + '⟫[^\\n]*\\*\\/\\n)[\\s\\S]*?(\\/\\* ⟪\\/' + marca + '⟫ \\*\\/)');
    if (!re.test(nuevo)) throw new Error('No encuentro las marcas ⟪' + marca + '⟫ en App.html');
    nuevo = nuevo.replace(re, (m, a, b) => a + fuente + '\n' + b);
  }
  const movilAntes = fs.existsSync(movil) ? fs.readFileSync(movil, 'utf8') : '';
  return { html, nuevo, movil: deMovil(nuevo), movilAntes };
}

if (require.main === module) {
  const m = montado();
  const al = m.nuevo === m.html && m.movil === m.movilAntes;
  if (process.argv.includes('--comprobar')) {
    if (!al) { console.error('App.html o app/index.html no están al día: ejecuta node videobot/scripts/montar.js'); process.exit(1); }
    console.log('App.html y app/index.html al día');
  } else {
    fs.writeFileSync(app, m.nuevo);
    fs.mkdirSync(path.dirname(movil), { recursive: true });
    fs.writeFileSync(movil, m.movil);
    console.log(al ? 'Ya estaban al día' : 'App.html y app/index.html actualizados');
  }
}

module.exports = { montado };
