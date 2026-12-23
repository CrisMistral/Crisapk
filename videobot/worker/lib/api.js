/* ─── Hablar con tu Apps Script (doPost) ───
   Todo va sellado con VIDEOBOT_KEY. Apps Script responde con una redirección a
   script.googleusercontent.com: fetch la sigue sola. */
'use strict';
const { sellar, abrir } = require('./sello.js');
const { pedir } = require('./red.js');

function crearApi({ url, llave, trabajo }) {
  async function llamar(accion, datos) {
    const s = sellar(llave, Object.assign({ accion, trabajo, t: Date.now() }, datos || {}));
    const r = await pedir(url, { method: 'POST', json: { s }, intentos: 5, timeout: 60000 });
    let j = null;
    try { j = r.json(); } catch (e) { j = null; }
    if (!j) throw new Error(`Tu Google no contesta bien (HTTP ${r.status}): revisa el segundo despliegue (⚙️ Ajustes).`);
    if (!j.s) throw new Error('Tu Google no puede sellar la respuesta: ¿la llave VIDEOBOT_KEY de GitHub es la de ⚙️ Ajustes?');
    const res = abrir(llave, j.s);
    if (!res.ok) throw new Error('Tu Google dice: ' + res.error);
    return res.datos;
  }
  let ultimo = 0, ultimoPaso = null;
  async function progreso(datos, forzar) {
    const ahora = Date.now();
    if (datos && datos.estado === 'procesando') ultimoPaso = { estado: 'procesando', progreso: datos.progreso, paso: datos.paso };
    // al terminar se acaban los latidos: uno tardío no puede deshacer el «listo»
    if (datos && (datos.estado === 'listo' || datos.estado === 'error')) ultimoPaso = null;
    if (!forzar && ahora - ultimo < 8000) return;
    ultimo = ahora;
    try { await llamar('progreso', datos); } catch (e) { if (forzar) throw e; }
  }
  return {
    trabajo: (ejecucion) => llamar('trabajo', { ejecucion }),
    token: async () => (await llamar('token')).google,
    /** La llave de TikTok recién mirada ('' si no está conectado). */
    tokenTiktok: async () => (await llamar('token', { que: 'tiktok' })).tiktok || '',
    /** Cuenta cómo va. Sin `forzar`, como mucho cada 8 s y sin parar si falla. */
    progreso,
    /** En los pasos largos (instalar, escuchar, dibujar) repite el último paso cada minuto:
        así tu Google sabe que el robot sigue vivo y no lo da por parado. */
    latido: () => (ultimoPaso && Date.now() - ultimo > 50000 ? progreso(ultimoPaso) : Promise.resolve()),
  };
}

module.exports = { crearApi };
