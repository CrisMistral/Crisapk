/* El robot hablando con tu Apps Script (worker/lib/api.js) contra el Apps Script simulado:
   los latidos de los pasos largos, y que ninguno llegue a deshacer el «listo». Datos inventados. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { crear } = require('./apps-script-simulado.js');
const sello = require('../worker/lib/sello.js');
const { crearApi } = require('../worker/lib/api.js');

const LLAVE = sello.b64url(Buffer.alloc(32, 7));

function montar() {
  const s = crear({ propiedades: { VIDEOBOT_KEY: LLAVE, GITHUB_TOKEN: 't', API_URL: 'https://script.google.com/macros/s/AKfyc-prueba_123/exec' },
    red: (url) => (/dispatches$/.test(url) ? { code: 204, body: '' } : null) });
  s.gs.inicio();
  s.archivos.set('video123456789', { id: 'video123456789', name: 'clip.mp4', mimeType: 'video/mp4', size: '1000', trashed: false });
  const id = s.gs.enviar({ fileId: 'video123456789', nombre: 'clip.mp4', plan: {} }).id;
  return { s, id, estado: () => JSON.parse(s.props.get('T_' + id)).estado };
}

test('latidos: en un paso largo repite el último paso; al terminar, se acaban', async (t) => {
  const { s, id, estado } = montar();
  const recibidos = [];
  let soltar = null;
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const m = sello.abrir(LLAVE, JSON.parse(b).s);
      recibidos.push(m);
      const salida = s.gs.doPost({ postData: { contents: b } }).getContent();   // tu Google lo atiende ya…
      if (m.estado === 'listo') soltar = () => res.end(salida);                    // …pero la respuesta tarda
      else res.end(salida);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const real = Date.now;
  t.after(() => { Date.now = real; srv.close(); });
  const api = crearApi({ url: `http://127.0.0.1:${srv.address().port}/exec`, llave: LLAVE, trabajo: id });

  await api.trabajo('');
  await api.progreso({ estado: 'procesando', progreso: 10, paso: 'Escuchando lo que dices' }, true);
  await api.latido();
  assert.equal(recibidos.length, 2, 'recién dicho: el latido no manda nada');
  Date.now = () => real() + 55000;                    // un minuto escuchando, sin decir nada
  await api.latido();
  assert.equal(recibidos.length, 3);
  assert.equal(recibidos[2].paso, 'Escuchando lo que dices', 'repite el último paso');

  // el «listo» llega a tu Google, pero su respuesta tarda; mientras, salta otro latido
  const fin = api.progreso({ estado: 'listo', progreso: 100, paso: 'Listo', resultados: { youtube: { id: 'yt1' } } }, true);
  while (!soltar) await new Promise((r) => setTimeout(r, 5));
  assert.equal(estado(), 'listo');
  Date.now = () => real() + 120000;
  await api.latido();
  soltar();
  await fin;
  assert.equal(recibidos.filter((m) => m.estado === 'procesando').length, 2, 'tras el «listo», ningún latido');
  assert.equal(estado(), 'listo');
});
