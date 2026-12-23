/* ─── Instagram (API de Instagram con inicio de sesión de Instagram) ───
   Instagram no acepta que le mandes el archivo: hay que dejarlo un rato en una dirección
   pública (video_url) para que lo recoja. `exponer` lo hace (ver tunel.js).
   Pasos: quién soy → contenedor REELS → esperar a que lo procese → publicar → enlace. */
'use strict';
const I = require('../../shared/indicaciones.js');
const { pedir, espera, descargar } = require('./red.js');

const BASE = () => process.env.VB_BASE_IG || 'https://graph.instagram.com';

function errorIg(e, status) {
  e = e || {};
  const c = Number(e.code);
  const m = e.error_user_msg || e.message || ('HTTP ' + status);
  let t;
  if (c === 190) t = 'La llave de Instagram ha caducado o no vale: genera otra y pégala en ⚙️ Ajustes.';
  else if (c === 10 || c === 200) t = 'Instagram no da permiso para publicar: ¿es cuenta profesional y la app tiene «instagram_business_content_publish»?';
  else if ([4, 9, 17, 32, 613].includes(c)) t = 'Instagram dice que has publicado demasiado hoy: prueba más tarde con «Reintentar».';
  else t = 'Instagram dice: ' + m;
  const err = new Error(t);
  err.codigo = c;
  return err;
}

async function ig(metodo, ruta, params, { reintentar = true } = {}) {
  const url = BASE() + ruta;
  const r = metodo === 'GET'
    ? await pedir(url + '?' + new URLSearchParams(params).toString(), { intentos: 4 })
    : await pedir(url, { method: 'POST', form: params, reintentar, intentos: 3 });
  let j = {};
  try { j = r.json(); } catch (e) { j = {}; }
  if (r.status !== 200 || j.error) throw errorIg(j.error, r.status);
  return j;
}

async function publicar({ archivo, plan, token, exponer, alPaso }) {
  const p = I.normalizarPlan(plan);
  const yo = await ig('GET', '/me', { fields: 'user_id,username', access_token: token });
  const cuenta = yo.user_id || yo.id;
  const pub = await exponer(archivo);
  let contenedor;
  try {
    if (alPaso) alPaso('Instagram está recogiendo el vídeo');
    contenedor = await ig('POST', `/${cuenta}/media`, {
      media_type: 'REELS', video_url: pub.url, caption: I.textoPost(p, 2200), share_to_feed: 'true', access_token: token,
    }, { reintentar: false });
    const limite = Date.now() + 20 * 60e3;
    for (;;) {
      await espera(Number(process.env.VB_IG_ESPERA || 5000));
      const st = await ig('GET', '/' + contenedor.id, { fields: 'status_code,status', access_token: token });
      if (st.status_code === 'FINISHED') break;
      if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('Instagram no ha podido procesar el vídeo (' + (st.status || st.status_code) + ').');
      if (Date.now() > limite) throw new Error('Instagram tarda demasiado en procesar el vídeo.');
      if (alPaso) alPaso('Instagram está preparando el vídeo');
    }
  } finally {
    pub.cerrar();
  }
  let media;
  try {
    media = await ig('POST', `/${cuenta}/media_publish`, { creation_id: contenedor.id, access_token: token }, { reintentar: false });
  } catch (e) {
    // ¿se publicó aunque la respuesta se perdiera? No publicar dos veces.
    const st = await ig('GET', '/' + contenedor.id, { fields: 'status_code', access_token: token }).catch(() => ({}));
    if (st.status_code !== 'PUBLISHED') throw e;
    const ult = await ig('GET', `/${cuenta}/media`, { fields: 'id', limit: '1', access_token: token });
    media = { id: ult.data && ult.data[0] && ult.data[0].id };
  }
  let permalink = '';
  try { permalink = (await ig('GET', '/' + media.id, { fields: 'permalink', access_token: token })).permalink || ''; } catch (e) { permalink = ''; }
  return { id: media.id, permalink, usuario: yo.username || '' };
}

/** Baja un vídeo que ya está en tu Instagram (para llevarlo a YouTube y TikTok). */
async function bajarReel({ id, token, destino, alProgreso }) {
  const m = await ig('GET', '/' + id, { fields: 'media_type,media_url', access_token: token });
  if (m.media_type && m.media_type !== 'VIDEO') throw new Error('Eso no es un vídeo de Instagram.');
  if (!m.media_url) throw new Error('Instagram no deja bajar este vídeo (suele pasar con los que llevan música con derechos de autor).');
  try {
    return await descargar(m.media_url, destino, { alProgreso });
  } catch (e) {
    throw new Error('No he podido bajar el vídeo de Instagram: prueba otra vez con «Reintentar».');
  }
}

module.exports = { publicar, bajarReel, errorIg };
