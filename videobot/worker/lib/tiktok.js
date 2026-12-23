/* ─── TikTok: el vídeo llega a TU TikTok como borrador ───
   API oficial (Content Posting API, «subida a la bandeja»): TikTok te manda un aviso en la app,
   lo abres, pegas el texto y le das a «Publicar».
   Por qué no se publica solo: TikTok solo deja publicar directamente a apps revisadas «para
   todo el mundo», y no aprueba herramientas personales. Hacerlo por la puerta de atrás
   (fingiendo ser tú en la web) pone en riesgo tu cuenta. Esto es lo más automático que se
   puede de forma segura; si TikTok no deja, el robot te lo deja preparado para subirlo tú.
   Referencias: developers.tiktok.com › Content Posting API › Upload video / Media transfer guide. */
'use strict';
const fs = require('fs');
const http = require('http');
const https = require('https');
const { pedir, espera } = require('./red.js');

const BASE = () => (process.env.VB_BASE_TIKTOK || 'https://open.tiktokapis.com').replace(/\/+$/, '');
const TROZO = 10000000;          // 10 MB por trozo (TikTok pide entre 5 y 64 MB)
const ENTERO_MAX = 64000000;     // hasta 64 MB se manda de una vez

/** Cómo partir el archivo, según las reglas de TikTok (el último trozo se lleva lo que sobra). */
function trozos(tam) {
  if (tam <= ENTERO_MAX) return { tamTrozo: tam, cuantos: 1 };
  return { tamTrozo: TROZO, cuantos: Math.floor(tam / TROZO) };
}
function rangos(tam) {
  const { tamTrozo, cuantos } = trozos(tam);
  const out = [];
  for (let i = 0; i < cuantos; i++) out.push([i * tamTrozo, i === cuantos - 1 ? tam - 1 : (i + 1) * tamTrozo - 1]);
  return out;
}

const EXPLICA = {
  access_token_invalid: 'La conexión con TikTok ha caducado: dale a «Conectar TikTok» en ⚙️ Ajustes.',
  scope_not_authorized: 'TikTok no ha dado permiso para subir vídeos: vuelve a darle a «Conectar TikTok» en ⚙️ y acepta todo.',
  scope_permission_missed: 'TikTok no ha dado permiso para subir vídeos: vuelve a darle a «Conectar TikTok» en ⚙️ y acepta todo.',
  rate_limit_exceeded: 'TikTok dice que vamos muy deprisa: prueba dentro de un rato con «Reintentar».',
  spam_risk_too_many_pending_share: 'Ya tienes 5 vídeos esperando en tu TikTok (es su máximo al día): publica o borra alguno.',
  spam_risk_too_many_posts: 'TikTok dice que hoy ya has subido muchos vídeos: prueba mañana.',
  spam_risk_user_banned_from_posting: 'TikTok no deja subir vídeos a esta cuenta ahora mismo.',
  reached_active_user_cap: 'TikTok dice que la app ya ha llegado a su máximo de usos por hoy: prueba mañana.',
  unaudited_client_can_only_post_to_private_accounts: 'TikTok solo deja publicar a apps revisadas.',
  file_format_check_failed: 'A TikTok no le gusta el formato del vídeo.',
  duration_check_failed: 'El vídeo es demasiado largo o demasiado corto para TikTok.',
  frame_rate_check_failed: 'A TikTok no le gustan los fotogramas por segundo del vídeo.',
  picture_size_check_failed: 'A TikTok no le gusta el tamaño de la imagen.',
  internal_error: 'TikTok ha fallado por dentro: prueba más tarde con «Reintentar».',
};

function errorTiktok(r, j, que) {
  const e = (j && j.error) || {};
  const code = e.code || (r && r.status === 401 ? 'access_token_invalid' : '');
  const err = new Error(EXPLICA[code] || ('TikTok dice: ' + (e.message || code || ('error ' + (r ? r.status : '?'))) + (que ? ' (' + que + ')' : '')));
  err.codigo = code;
  return err;
}
function leer(r) { try { return JSON.parse(r.texto); } catch (e) { return {}; } }

async function llamar(ruta, token, cuerpo, que) {
  const r = await pedir(BASE() + ruta, { method: 'POST', json: cuerpo, headers: { Authorization: 'Bearer ' + token }, intentos: 3 });
  const j = leer(r);
  if (r.status !== 200 || !j.error || j.error.code !== 'ok') throw errorTiktok(r, j, que);
  return j.data || {};
}

/** Manda un trozo con PUT (sin permiso en la cabecera: la dirección ya lo lleva). */
function enviarTrozo(url, archivo, a, b, tam) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.request(url, {
      method: 'PUT', timeout: 180000,
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(b - a + 1), 'Content-Range': `bytes ${a}-${b}/${tam}` },
    }, (res) => {
      let texto = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (texto.length < 20000) texto += c; });
      res.on('end', () => resolve({ status: res.statusCode, texto }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('La subida a TikTok se ha quedado parada.')));
    req.on('error', reject);
    fs.createReadStream(archivo, { start: a, end: b }).on('error', (e) => req.destroy(e)).pipe(req);
  });
}

/** Sube el vídeo a la bandeja de tu TikTok. Devuelve { estado: 'en tu TikTok' | 'procesando' }. */
async function subirBorrador({ archivo, token, alProgreso, esperaMs }) {
  const tam = fs.statSync(archivo).size;
  const { tamTrozo, cuantos } = trozos(tam);
  const d = await llamar('/v2/post/publish/inbox/video/init/', token, {
    source_info: { source: 'FILE_UPLOAD', video_size: tam, chunk_size: tamTrozo, total_chunk_count: cuantos },
  }, 'empezar la subida');
  if (!d.publish_id || !d.upload_url) throw new Error('TikTok no ha dado dónde subir el vídeo.');
  const lista = rangos(tam);
  for (let i = 0; i < lista.length; i++) {
    const [a, b] = lista[i];
    let r = null;
    for (let intento = 0; intento < 4; intento++) {
      try { r = await enviarTrozo(d.upload_url, archivo, a, b, tam); } catch (e) { r = null; }
      if (r && (r.status === 201 || r.status === 206 || r.status === 200)) break;
      if (r && r.status === 403) throw new Error('La subida a TikTok caducó: dale a «Reintentar».');
      if (r && r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) throw new Error('TikTok no ha aceptado el vídeo (HTTP ' + r.status + ').');
      await espera(1500 * 2 ** intento);
    }
    if (!r || r.status >= 300) throw new Error('No he podido terminar de subir el vídeo a TikTok.');
    if (alProgreso) alProgreso(b + 1, tam);
  }
  // TikTok lo procesa y te manda el aviso
  const fin = Date.now() + (esperaMs != null ? esperaMs : 4 * 60e3);
  const pausa = Number(process.env.VB_TT_ESPERA) || 5000;
  while (Date.now() < fin) {
    const s = await llamar('/v2/post/publish/status/fetch/', token, { publish_id: d.publish_id }, 'ver cómo va');
    if (s.status === 'SEND_TO_USER_INBOX' || s.status === 'PUBLISH_COMPLETE') return { estado: 'en tu TikTok' };
    if (s.status === 'FAILED') throw errorTiktok(null, { error: { code: s.fail_reason, message: s.fail_reason } }, 'procesar el vídeo');
    await espera(pausa);
  }
  return { estado: 'procesando' };
}

module.exports = { subirBorrador, trozos, rangos, EXPLICA };
