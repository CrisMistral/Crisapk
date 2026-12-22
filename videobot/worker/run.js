#!/usr/bin/env node
/* ─── VideoBot · El robot (lo ejecuta GitHub Actions: .github/workflows/videobot.yml) ───
   1. Abre la orden sellada (VB_SELLO) con VIDEOBOT_KEY y pide el trabajo a tu Apps Script.
   2. Descarga el vídeo de tu Drive, lo edita según el plan y guarda el resultado en
      Drive › VideoBot › Listos.
   3. Lo sube a YouTube (privado por defecto: lo terminas tú en YouTube Studio) y lo publica
      en Instagram (o te lo deja preparado).
   4. Va contando cómo va; al acabar, deja los enlaces en tu pantalla.
   Los registros de GitHub son PÚBLICOS: aquí solo se escriben pasos y números, nunca
   títulos, textos, enlaces ni llaves (las llaves además se tapan con ::add-mask::). */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const I = require('../shared/indicaciones.js');
const { abrir } = require('./lib/sello.js');
const { crearApi } = require('./lib/api.js');
const V = require('./lib/video.js');
const S = require('./lib/subtitulos.js');
const G = require('./lib/google.js');
const IG = require('./lib/instagram.js');
const { exponer } = require('./lib/tunel.js');

const secretos = [];
function ocultar(v) {
  if (typeof v !== 'string' || v.length < 6 || secretos.includes(v)) return;
  secretos.push(v);
  if (process.env.GITHUB_ACTIONS) console.log('::add-mask::' + v);
}
function limpio(msg) {
  let m = String(msg || '');
  for (const s of secretos) m = m.split(s).join('***');
  return m.replace(/[A-Za-z0-9_\-.]{60,}/g, '***').slice(0, 500);
}
const log = (m) => console.log('· ' + m);
const mb = (b) => (b / 1e6).toFixed(1) + ' MB';
const nombreArchivo = (s) => String(s || 'video').replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'video';

async function procesar({ api, t, dir }) {
  const plan = I.normalizarPlan(t.trabajo.plan);
  const previo = t.trabajo.resultados || {};
  const resultados = {}, avisos = [], errores = [];
  const ahoraEs = new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' });
  const paso = (progreso, texto, forzar) => api.progreso({ estado: 'procesando', progreso, paso: texto }, forzar);

  // Permiso de Google: se pide fresco cada pocos minutos (o en cuanto Google dice que caducó)
  let tok = t.google, tokFecha = Date.now();
  ocultar(tok);
  const token = async (nuevo) => {
    if (nuevo || Date.now() - tokFecha > 5 * 60e3) { tok = await api.token(); tokFecha = Date.now(); ocultar(tok); }
    return tok;
  };

  // 1. Descargar
  await paso(3, 'Descargando tu vídeo', true);
  const bruto = path.join(dir, 'original');
  await G.bajarDeDrive({ fileId: t.trabajo.fileId, destino: bruto, token, alProgreso: (a, b) => { if (b) paso(3 + 7 * a / b, 'Descargando tu vídeo'); } });
  log('Descargado: ' + mb(fs.statSync(bruto).size));

  // 2. Mirar el vídeo y decidir los cortes
  await paso(10, 'Mirando el vídeo');
  const info = await V.analizar(bruto);
  log(`Vídeo: ${Math.round(info.duracion)} s, ${info.ancho}x${info.alto}${info.hdr ? ', HDR' : ''}${info.audio ? '' : ', sin sonido'}`);
  if (!info.audio && plan.silencios) avisos.push('El vídeo no tiene sonido: no he podido quitar silencios.');
  if (!info.audio && plan.subtitulos) avisos.push('El vídeo no tiene sonido: no hay subtítulos.');
  let silencios = [];
  if (plan.silencios && info.audio) {
    await paso(12, 'Buscando silencios');
    silencios = (await V.buscarSilencios(bruto, info.duracion)).silencios;
  }
  const tramos = V.calcularTramos(plan, info.duracion, silencios);
  const duracion = V.duracionTramos(tramos) / plan.velocidad;
  const geo = V.geometria(plan, info);
  log(`Plan: ${tramos.length} trozo(s), ${silencios.length} silencio(s) → ${duracion.toFixed(1)} s, ${geo.W}x${geo.H}`);

  // 3. Subtítulos (si falla, sigue sin ellos)
  let ass = null, srt = null;
  if (plan.subtitulos && info.audio && plan.velocidad <= 4 && !plan.sinAudio) {
    try {
      await paso(15, 'Escuchando para los subtítulos', true);
      const wav = await V.extraerVoz({ entrada: bruto, tramos, plan, salida: path.join(dir, 'voz.wav') });
      const { palabras } = await S.transcribir({ wav, dir, idioma: plan.idioma === 'auto' ? '' : plan.idioma });
      const grupos = S.agrupar(palabras, { maxCaracteres: geo.H > geo.W ? 22 : 38 });
      if (grupos.length) {
        ass = path.join(dir, 'subtitulos.ass');
        srt = path.join(dir, 'subtitulos.srt');
        fs.writeFileSync(ass, S.construirAss(grupos, geo));
        fs.writeFileSync(srt, S.construirSrt(grupos));
        log(`Subtítulos: ${grupos.length} frases`);
      } else avisos.push('No he entendido ninguna palabra para los subtítulos.');
    } catch (e) {
      avisos.push('Subtítulos: ' + limpio(e.message));
    }
  } else if (plan.subtitulos && plan.velocidad > 4) avisos.push('A tanta velocidad no se entiende la voz: sin subtítulos.');

  // 4. Editar
  await paso(30, 'Editando', true);
  const final = path.join(dir, 'final.mp4');
  await V.codificar({
    entrada: bruto, salida: final, duracionSalida: duracion,
    grafo: V.construirGrafo({ tramos, plan, info, geo, ass, duracionSalida: duracion }),
    alProgreso: (x) => paso(30 + 38 * x, 'Editando'),
  });
  fs.rmSync(bruto, { force: true });
  const tam = fs.statSync(final).size;
  resultados.info = { duracion: Math.round(duracion * 10) / 10, cortes: tramos.length, mb: Math.round(tam / 1e5) / 10 };
  log('Editado: ' + mb(tam));

  // 5. Guardar en Drive › VideoBot › Listos (lo que vas a terminar tú)
  const base = nombreArchivo(plan.titulo || t.trabajo.nombre);
  if (!(previo.listo && previo.listo.id)) {
    try {
      await paso(70, 'Guardando en tu Drive', true);
      resultados.listo = await G.subirADrive({ archivo: final, nombre: base + ' (editado).mp4', carpeta: t.carpetaListos, tipo: 'video/mp4', token });
      if (srt) resultados.srt = await G.subirADrive({ archivo: srt, nombre: base + '.srt', carpeta: t.carpetaListos, tipo: 'application/x-subrip', token });
      await api.progreso({ resultados }, true);
    } catch (e) {
      avisos.push('No he podido guardarlo en tu Drive: ' + limpio(e.message));
    }
  }

  // 6. YouTube
  if (plan.youtube.activo && !(previo.youtube && previo.youtube.id)) {
    try {
      await paso(75, 'Subiendo a YouTube', true);
      resultados.youtube = await G.subirAYoutube({ archivo: final, plan, fecha: ahoraEs, token, alProgreso: (a, b) => paso(75 + 10 * a / b, 'Subiendo a YouTube') });
      if (resultados.youtube.aviso) avisos.push(resultados.youtube.aviso);
      delete resultados.youtube.aviso;
      await api.progreso({ resultados }, true);
      log('YouTube: subido (' + resultados.youtube.privacidad + ')');
    } catch (e) {
      errores.push('YouTube: ' + limpio(e.message));
    }
  }

  // 7. Instagram
  if (plan.instagram.activo && !(previo.instagram && previo.instagram.id)) {
    const preparado = (fallo) => ({ preparado: true, texto: I.textoPost(plan, 2200), fallo: !!fallo });
    if (plan.instagram.modo === 'preparar') resultados.instagram = preparado(false);
    else if (!t.instagram) { errores.push('Instagram: falta la llave de Instagram en ⚙️ Ajustes.'); resultados.instagram = preparado(true); }
    else if (duracion < 3 || duracion > 900) {
      errores.push(`Instagram: los Reels tienen que durar entre 3 segundos y 15 minutos (este dura ${Math.round(duracion)} s). Te lo dejo preparado.`);
      resultados.instagram = preparado(true);
    } else {
      try {
        await paso(87, 'Publicando en Instagram', true);
        resultados.instagram = await IG.publicar({ archivo: final, plan, token: t.instagram, exponer: (a) => exponer(a, { dir }), alPaso: (x) => paso(90, x) });
        log('Instagram: publicado');
      } catch (e) {
        errores.push('Instagram: ' + limpio(e.message) + ' Te lo dejo preparado en Drive para publicarlo tú.');
        resultados.instagram = preparado(true);
      }
    }
  }

  return { resultados, avisos, errores };
}

async function main() {
  const llave = String(process.env.VIDEOBOT_KEY || '').trim();
  const id = String(process.env.VB_TRABAJO || '');
  if (!llave) throw new Error('Falta el secreto VIDEOBOT_KEY en GitHub (Settings › Secrets and variables › Actions).');
  if (!/^[a-z0-9]{6,32}$/.test(id)) throw new Error('Número de trabajo no válido.');
  ocultar(llave);
  const orden = abrir(llave, process.env.VB_SELLO || '');
  if (orden.trabajo !== id) throw new Error('La orden no es de este trabajo.');
  ocultar(orden.api);
  const api = crearApi({ url: orden.api, llave, trabajo: id });
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'vb-'));
  try {
    const ejecucion = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : '';
    log('Pidiendo el trabajo a tu Google');
    const t = await api.trabajo(ejecucion);
    ocultar(t.google);
    ocultar(t.instagram);
    let r;
    try {
      r = await procesar({ api, t, dir });
    } catch (e) {
      log('Error: ' + limpio(e.message) + (e.detalle ? ' · ' + limpio(e.detalle) : ''));
      await api.progreso({ estado: 'error', progreso: 100, paso: 'No ha podido terminar', error: limpio(e.message) }, true);
      return;
    }
    const ok = !r.errores.length;
    await api.progreso({
      estado: ok ? 'listo' : 'error', progreso: 100, paso: ok ? 'Listo' : 'Terminado, con problemas',
      error: ok ? null : r.errores.join(' · '), avisos: r.avisos, resultados: r.resultados,
    }, true);
    log(ok ? 'Listo' : 'Terminado con problemas: ' + r.errores.length);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.log('✗ ' + limpio(e.message));
    process.exit(1);
  });
}

module.exports = { main, procesar, limpio, nombreArchivo };
