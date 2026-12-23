#!/usr/bin/env node
/* ─── VideoBot · El robot (lo ejecuta GitHub Actions: .github/workflows/videobot.yml) ───
   1. Abre la orden sellada (VB_SELLO) con VIDEOBOT_KEY y pide el trabajo a tu Apps Script.
   2. Descarga el vídeo de tu Drive, lo edita según el plan y guarda el resultado en
      Drive › VideoBot › Listos.
   3. Lo sube a YouTube (privado por defecto: lo terminas tú en YouTube Studio), lo publica
      en Instagram (o te lo deja preparado) y lo manda a tu TikTok como borrador.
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
const TT = require('./lib/tiktok.js');
const M = require('./lib/museo.js');
const C = require('./lib/cortes.js');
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
  const ahora = new Date();
  const ahoraEs = ahora.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric' });
  const anio = Number(ahora.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', year: 'numeric' })) || ahora.getFullYear();
  const paso = (progreso, texto, forzar) => api.progreso({ estado: 'procesando', progreso, paso: texto }, forzar);
  const museo = plan.estilo === 'museo';

  // Permiso de Google: se pide fresco cada pocos minutos (o en cuanto Google dice que caducó)
  let tok = t.google, tokFecha = Date.now();
  ocultar(tok);
  const token = async (nuevo) => {
    if (nuevo || Date.now() - tokFecha > 5 * 60e3) { tok = await api.token(); tokFecha = Date.now(); ocultar(tok); }
    return tok;
  };

  // 1. Descargar (de tu Drive o, si es un reel, de tu Instagram)
  await paso(3, 'Descargando tu vídeo', true);
  const bruto = path.join(dir, 'original');
  const reel = t.trabajo.origen && t.trabajo.origen.instagram;
  const alBajar = (a, b) => { if (b) paso(3 + 5 * a / b, 'Descargando tu vídeo'); };
  if (reel) {
    if (!t.instagram) throw new Error('Falta la llave de Instagram en ⚙️ Ajustes.');
    await IG.bajarReel({ id: reel, token: t.instagram, destino: bruto, alProgreso: alBajar });
  } else {
    await G.bajarDeDrive({ fileId: t.trabajo.fileId, destino: bruto, token, alProgreso: alBajar });
  }
  log('Descargado: ' + mb(fs.statSync(bruto).size));

  // 2. Mirar el vídeo
  await paso(8, 'Mirando el vídeo');
  const info = await V.analizar(bruto);
  log(`Vídeo: ${Math.round(info.duracion)} s, ${info.ancho}x${info.alto}${info.hdr ? ', HDR' : ''}${info.audio ? '' : ', sin sonido'}`);
  if (!info.audio && plan.silencios && !reel) avisos.push('El vídeo no tiene sonido: no he podido quitar pausas.');
  if (!info.audio && plan.subtitulos) avisos.push('El vídeo no tiene sonido: no hay subtítulos.');
  const base = V.tramosBase(plan, info.duracion);

  // 3. Escuchar: cada palabra con su momento (para cortar los «eh» y para los subtítulos)
  let palabras = null, todas = null;
  if (info.audio && !plan.sinAudio && plan.velocidad <= 4 && (plan.silencios || plan.subtitulos)) {
    try {
      await paso(10, 'Escuchando lo que dices (puede tardar unos minutos)', true);
      const wav = await V.extraerVoz({ entrada: bruto, tramos: base, plan: { velocidad: 1 }, salida: path.join(dir, 'voz.wav') });
      const r = await S.transcribir({ wav, dir, idioma: plan.idioma === 'auto' ? '' : plan.idioma });
      todas = C.marcarPalabras((r.palabras || []).map((p) => ({ t0: C.aOriginal(p.t0, base), t1: C.aOriginal(p.t1, base), w: p.w })));
      palabras = todas.filter((p) => !p.fuera).map(({ t0, t1, w }) => ({ t0, t1, w }));
      log(`Escuchado: ${palabras.length} palabras`);
    } catch (e) {
      avisos.push('No he podido escuchar el vídeo (' + limpio(e.message) + '): ' + (plan.subtitulos ? 'va sin subtítulos.' : 'he cortado solo los silencios.'));
    }
  } else if (plan.subtitulos && plan.velocidad > 4) avisos.push('A tanta velocidad no se entiende la voz: sin subtítulos.');

  // 4. Cortes: por palabras si se oye bien; si no, por silencios
  let tramos;
  if (plan.silencios && info.audio) {
    if (palabras && C.hayVoz(palabras, V.duracionTramos(base))) tramos = V.limitarTramos(C.tramosPorPalabras(base, todas), plan);
    else {
      await paso(14, 'Buscando silencios');
      tramos = V.calcularTramos(plan, info.duracion, (await V.buscarSilencios(bruto, info.duracion)).silencios);
    }
  } else tramos = V.calcularTramos(plan, info.duracion, []);
  log(`Plan: ${tramos.length} trozo(s) → ${(V.duracionTramos(tramos) / plan.velocidad).toFixed(1)} s${museo ? ', formato museo' : ''}`);

  // 5. Editar
  await paso(18, 'Editando', true);
  const final = path.join(dir, 'final.mp4');
  let duracion, frases = [], portada = null, miniatura = null, capitulos = [], horizontal = null;
  const alEditar = (desde, hasta) => (x) => paso(desde + (hasta - desde) * x, 'Editando');
  let museoHecho = false;
  if (museo) {
    try {
      const python = await S.pythonConDibujo(dir);
      const lienzo = plan.formato === 'horizontal' ? 'horizontal' : 'vertical';
      const m = await M.montar({ bruto, info, plan, tramos, palabras, dir, lienzo, conPortada: true, anio, salida: final, python, alProgreso: alEditar(18, 52) });
      duracion = m.duracion; frases = m.srt; portada = m.portada; miniatura = m.miniatura; capitulos = m.capitulos;
      museoHecho = true;
      // YouTube: los verticales de menos de 3 minutos van como Shorts; los largos, en horizontal
      if (plan.youtube.activo && lienzo === 'vertical' && duracion >= 180 && !(previo.youtube && previo.youtube.id)) {
        try {
          await paso(53, 'Haciendo la versión horizontal para YouTube', true);
          horizontal = path.join(dir, 'final-horizontal.mp4');
          const mh = await M.montar({ bruto, info, plan, tramos, palabras, dir, lienzo: 'horizontal', conPortada: false, anio, salida: horizontal, python, alProgreso: alEditar(53, 66) });
          capitulos = mh.capitulos;
        } catch (e) {
          horizontal = null;
          log('Versión horizontal: ' + limpio(e.message) + (e.detalle ? ' · ' + limpio(e.detalle) : ''));
          avisos.push('No he podido hacer la versión horizontal: a YouTube va la vertical.');
        }
      }
    } catch (e) {
      // si el formato museo falla, mejor un vídeo editado normal que ninguno
      log('Formato museo: ' + limpio(e.message) + (e.detalle ? ' · ' + limpio(e.detalle) : ''));
      avisos.push('No he podido montar el formato museo (' + limpio(e.message) + '): te lo dejo editado normal.');
      frases = []; portada = null; miniatura = null; capitulos = [];
    }
  }
  if (!museoHecho) {
    const geo = V.geometria(plan, info);
    duracion = V.duracionTramos(tramos) / plan.velocidad;
    let ass = null;
    if (plan.subtitulos && palabras && palabras.length) {
      const grupos = S.agrupar(C.palabrasEnSalida(palabras, tramos, plan.velocidad), { maxCaracteres: geo.H > geo.W ? 22 : 38 });
      if (grupos.length) {
        ass = path.join(dir, 'subtitulos.ass');
        fs.writeFileSync(ass, S.construirAss(grupos, geo));
        frases = grupos.map((g) => ({ t0: g.t0, t1: g.t1, texto: g.texto }));
      }
    }
    await V.codificar({
      entrada: bruto, salida: final, duracionSalida: duracion, dir,
      grafo: V.construirGrafo({ tramos, plan, info, geo, ass, duracionSalida: duracion }),
      alProgreso: alEditar(18, 66),
    });
  }
  if (plan.subtitulos && info.audio && !frases.length && palabras) avisos.push('No he entendido ninguna palabra para los subtítulos.');
  fs.rmSync(bruto, { force: true });
  const tam = fs.statSync(final).size;
  resultados.info = { duracion: Math.round(duracion * 10) / 10, cortes: tramos.length, mb: Math.round(tam / 1e5) / 10 };
  if (museoHecho) resultados.info.museo = true;
  log('Editado: ' + mb(tam));
  const srt = frases.length ? path.join(dir, 'subtitulos.srt') : null;
  if (srt) fs.writeFileSync(srt, S.construirSrt(frases));

  // 6. Guardar en Drive › VideoBot › Listos (lo que vas a terminar tú)
  const base_ = nombreArchivo(plan.titulo || t.trabajo.nombre);
  if (!(previo.listo && previo.listo.id)) {
    try {
      await paso(68, 'Guardando en tu Drive', true);
      resultados.listo = await G.subirADrive({ archivo: final, nombre: base_ + ' (editado).mp4', carpeta: t.carpetaListos, tipo: 'video/mp4', token });
      if (srt) resultados.srt = await G.subirADrive({ archivo: srt, nombre: base_ + '.srt', carpeta: t.carpetaListos, tipo: 'application/x-subrip', token });
      if (portada) resultados.portada = await G.subirADrive({ archivo: portada, nombre: base_ + ' (portada).jpg', carpeta: t.carpetaListos, tipo: 'image/jpeg', token });
      await api.progreso({ resultados }, true);
    } catch (e) {
      // sin la copia en Drive, lo editado se perdería: queda en error y «Reintentar» lo vuelve a hacer
      // (lo que ya esté publicado no se publica otra vez)
      delete resultados.listo; delete resultados.srt; delete resultados.portada;
      const msj = limpio(e.message);
      errores.push('Drive: no he podido guardar el vídeo editado. ' + msj + (/Reintentar/.test(msj) ? '' : ' Dale a «Reintentar».'));
    }
  }

  // 7. YouTube
  if (plan.youtube.activo && !(previo.youtube && previo.youtube.id)) {
    try {
      await paso(74, 'Subiendo a YouTube', true);
      resultados.youtube = await G.subirAYoutube({ archivo: horizontal || final, plan, fecha: ahoraEs, token, capitulos, alProgreso: (a, b) => paso(74 + 10 * a / b, 'Subiendo a YouTube') });
      if (resultados.youtube.aviso) avisos.push(resultados.youtube.aviso);
      delete resultados.youtube.aviso;
      if (horizontal) resultados.youtube.horizontal = true;
      if (miniatura) {
        try { await G.ponerMiniatura({ videoId: resultados.youtube.id, archivo: miniatura, token }); resultados.youtube.miniatura = true; } catch (e) { avisos.push(limpio(e.message)); }
      }
      await api.progreso({ resultados }, true);
      log('YouTube: subido (' + resultados.youtube.privacidad + ')');
    } catch (e) {
      errores.push('YouTube: ' + limpio(e.message));
    }
  }

  // 8. Instagram
  if (plan.instagram.activo && !(previo.instagram && previo.instagram.id)) {
    const preparado = (fallo) => ({ preparado: true, fallo: !!fallo });
    // sin Instagram conectado (es opcional), te lo deja listo, sin más: lo publicas tú
    // (también un vídeo de antes, o «Reintentar» uno que se mandó cuando había llave)
    if (plan.instagram.modo === 'preparar' || !t.instagram) resultados.instagram = preparado(false);
    else if (duracion < 3 || duracion > 900) {
      errores.push(`Instagram: los Reels tienen que durar entre 3 segundos y 15 minutos (este dura ${Math.round(duracion)} s). Te lo dejo preparado.`);
      resultados.instagram = preparado(true);
    } else {
      try {
        await paso(86, 'Publicando en Instagram', true);
        resultados.instagram = await IG.publicar({ archivo: final, plan, token: t.instagram, exponer: (a) => exponer(a, { dir }), alPaso: (x) => paso(88, x) });
        log('Instagram: publicado');
      } catch (e) {
        errores.push('Instagram: ' + limpio(e.message) + ' Te lo dejo preparado en Drive para publicarlo tú.');
        resultados.instagram = preparado(true);
      }
    }
    await api.progreso({ resultados }, true);
  }

  // 9. TikTok: te llega como borrador (o te lo dejo preparado)
  if (plan.tiktok.activo && !(previo.tiktok && previo.tiktok.borrador)) {
    resultados.tiktok = { preparado: true };
    if (plan.tiktok.modo === 'borrador') {
      let tt = '';
      try { tt = await api.tokenTiktok(); } catch (e) { tt = ''; }
      ocultar(tt);
      if (!tt) avisos.push('TikTok: no he podido entrar en tu TikTok (mira ⚙️ Ajustes → «Conectar TikTok»). Te lo dejo listo para subirlo tú.');
      else {
        try {
          await paso(93, 'Mandándolo a tu TikTok', true);
          const r = await TT.subirBorrador({ archivo: final, token: tt, alProgreso: (a, b) => paso(93 + 4 * a / b, 'Mandándolo a tu TikTok') });
          resultados.tiktok = { borrador: true, estado: r.estado };
          log('TikTok: enviado a la bandeja');
        } catch (e) {
          resultados.tiktok = { preparado: true, fallo: true };
          avisos.push('TikTok: ' + limpio(e.message) + ' Te lo dejo listo para subirlo tú.');
        }
      }
    }
  }

  // 10. Para «📲 Llevar a Instagram» desde el móvil: los móviles solo comparten hasta 50 MiB.
  //     Si algo va «preparado» y el editado pasa de eso, una copia ligera (si no sale, no pasa
  //     nada: queda «Abrir en Drive»).
  const prep = (resultados.instagram && resultados.instagram.preparado) || (resultados.tiktok && resultados.tiktok.preparado);
  const guardado = resultados.listo || previo.listo;     // (al reintentar, puede venir de la vez anterior)
  if (prep && guardado && guardado.id && tam > V.MAX_COMPARTIR() && !(previo.compartir && previo.compartir.id)) {
    const ligero = path.join(dir, 'compartir.mp4');
    try {
      await paso(97, 'Preparando una copia para compartir desde el móvil', true);
      await V.aligerar({ entrada: final, salida: ligero, duracion });
      const tl = fs.statSync(ligero).size;
      if (tl <= 50 * 1048576 && tl < tam) {
        resultados.compartir = await G.subirADrive({ archivo: ligero, nombre: base_ + ' (para compartir).mp4', carpeta: t.carpetaListos, tipo: 'video/mp4', token });
        resultados.compartir.mb = Math.round(tl / 1e5) / 10;
        log('Copia para compartir: ' + mb(tl));
      } else log('Copia para compartir: no cabe');
    } catch (e) {
      log('Copia para compartir: no ha salido');
    }
    fs.rmSync(ligero, { force: true });
  }

  return { resultados, avisos, errores };
}

async function main() {
  // La llave llega en un archivo que se borra nada más leerlo (y, si viene en el entorno, se
  // quita de ahí): los programas que lanza el robot (FFmpeg, Python, el túnel) no la ven.
  let llave = String(process.env.VIDEOBOT_KEY || '').trim();
  const archivoLlave = process.env.VB_LLAVE_ARCHIVO;
  if (archivoLlave && fs.existsSync(archivoLlave)) { llave = fs.readFileSync(archivoLlave, 'utf8').trim(); fs.rmSync(archivoLlave, { force: true }); }
  const sello = String(process.env.VB_SELLO || '');
  delete process.env.VIDEOBOT_KEY;
  delete process.env.VB_LLAVE_ARCHIVO;
  delete process.env.VB_SELLO;
  const id = String(process.env.VB_TRABAJO || '');
  if (!llave) throw new Error('Falta el secreto VIDEOBOT_KEY en GitHub (Settings › Secrets and variables › Actions).');
  if (!/^[a-z0-9]{6,32}$/.test(id)) throw new Error('Número de trabajo no válido.');
  ocultar(llave);
  const orden = abrir(llave, sello);
  if (orden.trabajo !== id) throw new Error('La orden no es de este trabajo.');
  ocultar(orden.api);
  const api = crearApi({ url: orden.api, llave, trabajo: id });
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'vb-'));
  const latido = setInterval(() => { api.latido(); }, 60000);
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
    clearInterval(latido);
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
