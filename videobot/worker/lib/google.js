/* ─── Google: bajar el vídeo de tu Drive, guardar el editado y subirlo a YouTube ───
   El permiso (token) lo da tu Apps Script y dura poco: se pide fresco con token(). */
'use strict';
const I = require('../../shared/indicaciones.js');
const fs = require('fs');
const { descargar, subidaReanudable, pedir } = require('./red.js');

const BASE = () => process.env.VB_BASE_GOOGLE || 'https://www.googleapis.com';
const sinFlechas = (s) => String(s || '').replace(/[<>]/g, '');

function bajarDeDrive({ fileId, destino, token, alProgreso }) {
  return descargar(`${BASE()}/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, destino, {
    cabeceras: async (nuevo) => ({ Authorization: 'Bearer ' + (await token(nuevo)) }), alProgreso,
  });
}

async function subirADrive({ archivo, nombre, carpeta, tipo, token, alProgreso }) {
  const meta = { name: nombre };
  if (carpeta) meta.parents = [carpeta];
  const r = await subidaReanudable({
    inicio: `${BASE()}/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink`,
    metadatos: meta, archivo, tipo, token, alProgreso, que: 'guardar en tu Drive',
  });
  return { id: r.id, url: r.webViewLink || `https://drive.google.com/file/d/${r.id}/view` };
}

const mmss = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0'); };

/** «00:00 Título» por capítulo (YouTube los convierte en capítulos si empiezan en 00:00). */
function lineasCapitulos(capitulos) {
  const c = (capitulos || []).filter((x) => x && x.titulo);
  if (!c.length) return '';
  const l = c.map((x) => mmss(x.t) + ' ' + sinFlechas(x.titulo));
  if (c[0].t >= 1) l.unshift('00:00 Inicio');
  return l.join('\n');
}

function metadatosYoutube(plan, fecha, capitulos) {
  const p = I.normalizarPlan(plan);
  const tags = [];
  let largo = 0;
  for (const h of p.hashtags) {
    const t = h.slice(1);
    if (largo + t.length + 1 > 450) break;
    tags.push(t);
    largo += t.length + 1;
  }
  return {
    snippet: {
      title: (sinFlechas(p.titulo).trim() || ('Vídeo del ' + fecha)).slice(0, 100),
      description: sinFlechas([lineasCapitulos(capitulos), I.textoPost(p, 4400)].filter(Boolean).join('\n\n')).slice(0, 4900),
      tags,
      categoryId: '22',
    },
    status: { privacyStatus: p.youtube.privacidad, selfDeclaredMadeForKids: false },
  };
}

async function subirAYoutube({ archivo, plan, fecha, token, alProgreso, capitulos }) {
  const r = await subidaReanudable({
    inicio: `${BASE()}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
    metadatos: metadatosYoutube(plan, fecha, capitulos), archivo, tipo: 'video/mp4', token, alProgreso, que: 'subir a YouTube',
  });
  if (!r.id) throw new Error('YouTube no ha devuelto el vídeo subido.');
  const pedida = I.normalizarPlan(plan).youtube.privacidad;
  const quedo = (r.status && r.status.privacyStatus) || pedida;
  return {
    id: r.id,
    url: 'https://youtu.be/' + r.id,
    studio: 'https://studio.youtube.com/video/' + r.id + '/edit',
    privacidad: quedo,
    // YouTube puede dejarlo en privado aunque se pidiera otra cosa: se avisa para cambiarlo en Studio
    aviso: quedo !== pedida ? 'YouTube lo ha dejado en «' + ({ private: 'privado', unlisted: 'oculto', public: 'público' }[quedo] || quedo) + '»: cámbialo en YouTube Studio si quieres.' : '',
  };
}

/** Pone la miniatura (YouTube solo deja si el canal está verificado con el teléfono). */
async function ponerMiniatura({ videoId, archivo, token }) {
  const r = await pedir(`${BASE()}/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`, {
    method: 'POST', body: fs.readFileSync(archivo), intentos: 3,
    headers: { Authorization: 'Bearer ' + (await token()), 'Content-Type': 'image/jpeg' },
  });
  if (r.status === 200) return true;
  if (r.status === 403) throw new Error('Para poner la miniatura, YouTube pide verificar tu canal una vez: entra en youtube.com/verify.');
  throw new Error('YouTube no ha aceptado la miniatura (HTTP ' + r.status + ').');
}

module.exports = { bajarDeDrive, subirADrive, subirAYoutube, metadatosYoutube, ponerMiniatura, lineasCapitulos };
