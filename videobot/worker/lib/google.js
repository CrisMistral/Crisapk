/* ─── Google: bajar el vídeo de tu Drive, guardar el editado y subirlo a YouTube ───
   El permiso (token) lo da tu Apps Script y dura poco: se pide fresco con token(). */
'use strict';
const I = require('../../shared/indicaciones.js');
const { descargar, subidaReanudable } = require('./red.js');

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

function metadatosYoutube(plan, fecha) {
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
      description: sinFlechas(I.textoPost(p, 4900)),
      tags,
      categoryId: '22',
    },
    status: { privacyStatus: p.youtube.privacidad, selfDeclaredMadeForKids: false },
  };
}

async function subirAYoutube({ archivo, plan, fecha, token, alProgreso }) {
  const r = await subidaReanudable({
    inicio: `${BASE()}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`,
    metadatos: metadatosYoutube(plan, fecha), archivo, tipo: 'video/mp4', token, alProgreso, que: 'subir a YouTube',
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

module.exports = { bajarDeDrive, subirADrive, subirAYoutube, metadatosYoutube };
