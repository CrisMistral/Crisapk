#!/usr/bin/env node
/* Copia videobot/shared/indicaciones.js dentro de videobot/apps-script/App.html, entre las
   marcas ⟪indicaciones⟫ (Apps Script no puede cargar archivos de fuera).
   node videobot/scripts/montar.js              → actualiza App.html
   node videobot/scripts/montar.js --comprobar  → solo mira que esté al día (lo usan las pruebas) */
'use strict';
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const app = path.join(raiz, 'apps-script', 'App.html');

function montado() {
  const fuente = fs.readFileSync(path.join(raiz, 'shared', 'indicaciones.js'), 'utf8').trim();
  const html = fs.readFileSync(app, 'utf8');
  const re = /(\/\* ⟪indicaciones⟫[^\n]*\*\/\n)[\s\S]*?(\/\* ⟪\/indicaciones⟫ \*\/)/;
  if (!re.test(html)) throw new Error('No encuentro las marcas ⟪indicaciones⟫ en App.html');
  return { html, nuevo: html.replace(re, (m, a, b) => a + fuente + '\n' + b) };
}

if (require.main === module) {
  const { html, nuevo } = montado();
  if (process.argv.includes('--comprobar')) {
    if (nuevo !== html) { console.error('App.html no lleva la última versión de indicaciones.js: ejecuta node videobot/scripts/montar.js'); process.exit(1); }
    console.log('App.html al día');
  } else {
    fs.writeFileSync(app, nuevo);
    console.log(nuevo === html ? 'App.html ya estaba al día' : 'App.html actualizado');
  }
}

module.exports = { montado };
