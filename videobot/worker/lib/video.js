/* ─── Edición con FFmpeg ───
   analizar → buscarSilencios → calcularTramos → (subtítulos) → codificar.
   Lo que sale cumple lo que piden Instagram (Reels) y YouTube: MP4 H.264 + AAC, 30 fps,
   moov al principio, sin listas de edición, GOP cerrado, sin metadatos (ni ubicación GPS),
   y como mucho ~280 MB.
   Nada de lo que imprime FFmpeg va a los registros (son públicos): se guarda en memoria. */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const LIENZOS = { vertical: [1080, 1920], horizontal: [1920, 1080], cuadrado: [1080, 1080] };
const MAX_BYTES = 280e6;
// Los móviles comparten archivos de hasta 50 MiB (Chrome no deja más): para «📲 Llevar a
// Instagram» se hace una copia ligera si el editado pasa de esto. (VB_COMPARTIR_BYTES: pruebas)
const MAX_COMPARTIR = () => Number(process.env.VB_COMPARTIR_BYTES) || 45e6;
const r3 = (x) => Math.round(x * 1000) / 1000;
const par = (x) => Math.max(2, 2 * Math.round(x / 2));

function ejecutar(cmd, args, { alLinea, alLineaError } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let salida = '', errores = '', resto = '', restoE = '';
    p.stdout.setEncoding('utf8');
    p.stderr.setEncoding('utf8');
    p.stdout.on('data', (c) => {
      if (alLinea) { resto += c; const ls = resto.split('\n'); resto = ls.pop(); ls.forEach(alLinea); } else if (salida.length < 8e6) salida += c;
    });
    p.stderr.on('data', (c) => {
      if (alLineaError) { restoE += c; const ls = restoE.split(/\r?\n|\r/); restoE = ls.pop(); ls.forEach(alLineaError); }
      errores += c;
      if (errores.length > 300000) errores = errores.slice(-150000);
    });
    p.on('error', (e) => reject(e.code === 'ENOENT' ? new Error('Falta el programa ' + cmd + '.') : e));
    p.on('close', (codigo) => {
      if (alLineaError && restoE) alLineaError(restoE);
      resolve({ codigo, salida, errores });
    });
  });
}

const fraccion = (s) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(s || ''));
  return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : Number(s) || 0;
};

/** Qué es el vídeo: duración, tamaño ya girado, si es HDR, si tiene sonido. */
async function analizar(archivo) {
  const r = await ejecutar('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', archivo]);
  let j;
  try { j = JSON.parse(r.salida); } catch (e) { throw new Error('No puedo leer el vídeo: ¿está completo?'); }
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const a = streams.find((s) => s.codec_type === 'audio');
  if (!v) throw new Error('El archivo no tiene imagen de vídeo.');
  let rot = 0;
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rot = Number(sd.rotation) || 0;
  if (!rot && v.tags && v.tags.rotate) rot = Number(v.tags.rotate) || 0;
  const girado = Math.abs(rot) % 180 === 90;
  // ¿cámara de delante? (los iPhone lo apuntan; otros móviles no dicen nada)
  const etiquetas = Object.assign({}, (j.format && j.format.tags) || {}, v.tags || {});
  const frontal = Object.keys(etiquetas).some((k) => /lens|camera/i.test(k) && /front|frontal|delantera|truedepth/i.test(String(etiquetas[k])));
  const duracion = Number(j.format && j.format.duration) || Number(v.duration) || 0;
  if (!duracion) throw new Error('No sé cuánto dura el vídeo: ¿está completo?');
  return {
    duracion,
    ancho: girado ? v.height : v.width,
    alto: girado ? v.width : v.height,
    rot,
    hdr: ['arib-std-b67', 'smpte2084'].includes(v.color_transfer) ? v.color_transfer : null,
    fps: fraccion(v.avg_frame_rate) || fraccion(v.r_frame_rate) || 30,
    audio: !!a,
    frontal,
  };
}

/** Volumen medio (dB) para decidir qué es «silencio» en ese vídeo en concreto. */
async function volumenMedio(archivo) {
  const r = await ejecutar('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', archivo, '-map', '0:a:0', '-af', 'volumedetect', '-f', 'null', '-']);
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.errores);
  return m ? Number(m[1]) : null;
}

/** Silencios ([inicio, fin] en segundos) de al menos `minimo` segundos. */
async function buscarSilencios(archivo, duracion, { minimo = 0.5 } = {}) {
  const medio = await volumenMedio(archivo);
  const umbral = Math.max(-50, Math.min(-26, (medio == null ? -38 : medio - 12)));
  const lineas = [];
  await ejecutar('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', archivo, '-map', '0:a:0',
    '-af', `silencedetect=noise=${umbral.toFixed(1)}dB:d=${minimo}`, '-f', 'null', '-'],
  { alLineaError: (l) => { if (l.includes('silence_')) lineas.push(l); } });
  const out = [];
  let ini = null;
  for (const l of lineas) {
    let m;
    if ((m = /silence_start:\s*(-?[\d.]+)/.exec(l))) ini = Math.max(0, Number(m[1]));
    else if ((m = /silence_end:\s*(-?[\d.]+)/.exec(l)) && ini != null) { out.push([ini, Number(m[1])]); ini = null; }
  }
  if (ini != null) out.push([ini, duracion]);
  return { silencios: out, umbral };
}

function restar(tramos, x, y) {
  const out = [];
  for (const [a, b] of tramos) {
    if (y <= a || x >= b) { out.push([a, b]); continue; }
    if (x > a) out.push([a, x]);
    if (y < b) out.push([y, b]);
  }
  return out;
}

/** Lo que pediste quedarte (recortes y trozos quitados), antes de mirar pausas. */
function tramosBase(plan, duracion) {
  const r = plan.recorte;
  let a = r.desde != null ? r.desde : 0;
  let b = r.hasta != null ? Math.min(r.hasta, duracion) : duracion;
  a = Math.max(0, a + (r.inicio || 0));
  b = Math.min(duracion, b - (r.fin || 0));
  if (b - a < 0.3) throw new Error(`Con esos recortes no queda vídeo (el original dura ${Math.round(duracion)} s).`);
  let t = [[a, b]];
  for (const [x, y] of plan.quitarTramos || []) t = restar(t, x, y);
  t = t.filter(([x, y]) => y - x >= 0.2);
  if (!t.length) throw new Error('Después de los recortes no queda vídeo.');
  return t;
}

/** Junta trozos si salen demasiados y aplica «que dure como mucho». */
function limitarTramos(tramos, plan) {
  let t = tramos.filter(([x, y]) => y - x >= 0.2);
  let umbral = 0.05;
  while (t.length > 300) {                         // demasiados cortes: junta los más cercanos
    const j = [];
    for (const s of t) { const u = j[j.length - 1]; if (u && s[0] - u[1] < umbral) u[1] = s[1]; else j.push(s.slice()); }
    t = j; umbral *= 2;
  }
  if (plan.recorte.maxDuracion) {
    let queda = plan.recorte.maxDuracion * plan.velocidad;
    const out = [];
    for (const [x, y] of t) {
      if (queda <= 0.05) break;
      const d = Math.min(y - x, queda);
      out.push([x, x + d]);
      queda -= d;
    }
    t = out;
  }
  if (!t.length) throw new Error('Después de los recortes no queda vídeo.');
  return t.map(([x, y]) => [r3(x), r3(y)]);
}

/** Trozos del vídeo original que se quedan, en orden (pausas por volumen). */
function calcularTramos(plan, duracion, silencios) {
  const base = tramosBase(plan, duracion);
  const a = base[0][0], b = base[base.length - 1][1];
  let t = base;
  for (const [s0, s1] of silencios || []) {
    // deja un poco de aire al acabar de hablar y antes de volver a hablar,
    // salvo al principio y al final del vídeo, donde el silencio sobra entero
    const x = s0 <= a + 0.05 ? s0 : s0 + 0.2;
    const y = s1 >= b - 0.05 ? s1 : s1 - 0.12;
    if (y - x >= 0.15) t = restar(t, x, y);
  }
  return limitarTramos(t, plan);
}

const duracionTramos = (t) => t.reduce((s, [a, b]) => s + (b - a), 0);

/** Tamaño final y cómo encajar la imagen. */
function geometria(plan, info) {
  const sw = info.ancho, sh = info.alto;
  if (plan.formato === 'original') {
    const s = Math.min(1, 1920 / Math.max(sw, sh));
    return { W: par(sw * s), H: par(sh * s), modo: 'escalar', pre: null };
  }
  const [W, H] = LIENZOS[plan.formato] || LIENZOS.vertical;
  const parecido = Math.abs(sw / sh - W / H) / (W / H) < 0.04;
  const modo = parecido ? 'recortar' : plan.encuadre;
  const s = modo === 'recortar' ? Math.max(W / sw, H / sh) : Math.min(W / sw, H / sh);
  return { W, H, modo, pre: s < 0.98 ? [par(sw * s), par(sh * s)] : null };
}

function tonemap(tipo) {
  const tin = tipo === 'smpte2084' ? 'smpte2084' : 'arib-std-b67';
  return `zscale=tin=${tin}:min=bt2020nc:pin=bt2020:rin=tv:t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,` +
    'tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p';
}

function atempos(v) {
  const f = [];
  let x = v;
  while (x > 2.0001) { f.push('atempo=2'); x /= 2; }
  while (x < 0.4999) { f.push('atempo=0.5'); x /= 0.5; }
  if (Math.abs(x - 1) > 1e-4) f.push('atempo=' + x.toFixed(4));
  return f;
}

function trims(tramos, { video, audio }) {
  const n = tramos.length, p = [];
  const ab = (a, b) => `start=${a.toFixed(3)}:end=${b.toFixed(3)}`;
  if (n === 1) {
    const [a, b] = tramos[0];
    if (video) p.push(`[0:v]trim=${ab(a, b)},setpts=PTS-STARTPTS[vc]`);
    if (audio) p.push(`[0:a]atrim=${ab(a, b)},asetpts=PTS-STARTPTS[ac]`);
    return p;
  }
  if (video) p.push(`[0:v]split=${n}` + tramos.map((_, i) => `[v${i}]`).join(''));
  if (audio) p.push(`[0:a]asplit=${n}` + tramos.map((_, i) => `[a${i}]`).join(''));
  tramos.forEach(([a, b], i) => {
    if (video) p.push(`[v${i}]trim=${ab(a, b)},setpts=PTS-STARTPTS[vt${i}]`);
    if (audio) p.push(`[a${i}]atrim=${ab(a, b)},asetpts=PTS-STARTPTS[at${i}]`);
  });
  p.push(tramos.map((_, i) => (video ? `[vt${i}]` : '') + (audio ? `[at${i}]` : '')).join('') +
    `concat=n=${n}:v=${video ? 1 : 0}:a=${audio ? 1 : 0}` + (video ? '[vc]' : '') + (audio ? '[ac]' : ''));
  return p;
}

/** Grafo de filtros completo: [vout] y [aout]. */
function construirGrafo({ tramos, plan, info, geo, ass, duracionSalida }) {
  const conSonido = info.audio && !plan.sinAudio && plan.velocidad <= 4;
  const p = trims(tramos, { video: true, audio: conSonido });
  const pre = [];
  if (plan.velocidad !== 1) pre.push(`setpts=PTS/${plan.velocidad}`);
  pre.push('fps=30');
  if (geo.pre) pre.push(`scale=${geo.pre[0]}:${geo.pre[1]}`);
  pre.push(info.hdr ? tonemap(info.hdr) : 'format=yuv420p');
  const post = ['setsar=1', 'format=yuv420p'];
  if (ass) post.push(`ass=${ass}`);
  const { W, H } = geo;
  if (geo.modo === 'escalar') p.push(`[vc]${pre.join(',')},scale=${W}:${H},${post.join(',')}[vout]`);
  else if (geo.modo === 'recortar') p.push(`[vc]${pre.join(',')},scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},${post.join(',')}[vout]`);
  else if (geo.modo === 'negro') p.push(`[vc]${pre.join(',')},scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,${post.join(',')}[vout]`);
  else {
    const w = par(W / 6), h = par(H / 6);
    p.push(`[vc]${pre.join(',')},split=2[fg][bg]`);
    p.push(`[bg]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=5,scale=${W}:${H},eq=brightness=-0.08:saturation=0.9[bgb]`);
    p.push(`[fg]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2[fgs]`);
    p.push(`[bgb][fgs]overlay=(W-w)/2:(H-h)/2,${post.join(',')}[vout]`);
  }
  if (conSonido) {
    const a = atempos(plan.velocidad);
    if (plan.ruido) a.push('afftdn=nf=-25');
    if (plan.volumen) a.push('loudnorm=I=-14:TP=-1.5:LRA=11');
    a.push('aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
    p.push(`[ac]${a.join(',')}[aout]`);
  } else {
    p.push(`anullsrc=r=48000:cl=stereo:d=${duracionSalida.toFixed(3)}[aout]`);
  }
  return p.join(';');
}

/** Solo el sonido ya cortado, en WAV 16 kHz mono (para escuchar y hacer subtítulos). */
async function extraerVoz({ entrada, tramos, plan, salida }) {
  const p = trims(tramos, { video: false, audio: true });
  const a = atempos(plan.velocidad).concat(['aresample=16000', 'aformat=sample_fmts=s16:channel_layouts=mono']);
  p.push(`[ac]${a.join(',')}[aw]`);
  const r = await ejecutar('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-i', entrada,
    '-filter_complex', p.join(';'), '-map', '[aw]', '-c:a', 'pcm_s16le', salida]);
  if (r.codigo !== 0) throw new Error('No he podido sacar el sonido para los subtítulos.');
  return salida;
}

function argsCodificar({ entrada, entradas, salida, grafo, grafoArchivo, duracionSalida }) {
  const kbps = Math.max(800, Math.min(12000, Math.floor((MAX_BYTES * 8 / 1000) / Math.max(1, duracionSalida)) - 200));
  const ins = entradas ? [].concat(...entradas) : ['-i', entrada];
  return ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1',
    ...ins, ...(grafoArchivo ? ['-filter_complex_script', grafoArchivo] : ['-filter_complex', grafo]), '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', kbps + 'k', '-bufsize', (2 * kbps) + 'k',
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '30', '-sc_threshold', '0', '-flags', '+cgop',
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', '-use_editlist', '0',
    salida];
}

/** Codifica el vídeo final. `alProgreso(0..1)`. */
async function codificar({ entrada, entradas, salida, grafo, duracionSalida, alProgreso, dir }) {
  // los grafos largos van en un archivo (un argumento no puede pasar de 128 KB)
  let grafoArchivo = null;
  if (grafo.length > 30000 || entradas) {
    grafoArchivo = path.join(dir || path.dirname(salida), 'grafo-' + path.basename(salida) + '.txt');
    fs.writeFileSync(grafoArchivo, grafo);
  }
  const r = await ejecutar('ffmpeg', argsCodificar({ entrada, entradas, salida, grafo, grafoArchivo, duracionSalida }), {
    alLinea: (l) => {
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(l);
      if (m && alProgreso) alProgreso(Math.min(1, Number(m[1]) / 1e6 / Math.max(0.1, duracionSalida)));
    },
  });
  if (r.codigo !== 0) {
    const e = new Error('FFmpeg no ha podido editar el vídeo.');
    e.detalle = r.errores.split('\n').filter(Boolean).slice(-5).join(' | ');
    throw e;
  }
  return salida;
}

/** La copia ligera para compartir desde el móvil: el mismo vídeo con menos bits, para que
    quepa en MAX_COMPARTIR (Instagram y TikTok lo vuelven a comprimir de todas formas). */
async function aligerar({ entrada, salida, duracion }) {
  const total = Math.floor((MAX_COMPARTIR() * 8 / 1000) / Math.max(1, duracion));   // kbit/s, todo junto
  const kbps = Math.max(300, total - 96 - 64);     // 96 para el sonido y un poco para el contenedor
  // los largos (más de ~3 min y medio) tocan a pocos bits: se ven mejor a 720p que a 1080p con cuadraditos
  const lado = (x) => `'if(gt(min(iw,ih),720),trunc(${x}*720/min(iw,ih)/2)*2,${x})'`;
  const escala = kbps < 1500 ? ['-vf', `scale=${lado('iw')}:${lado('ih')},setsar=1`] : [];
  const r = await ejecutar('ffmpeg', ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-nostats', '-i', entrada,
    '-map', '0:v:0', '-map', '0:a:0?', ...escala,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', kbps + 'k', '-bufsize', kbps + 'k',
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', '60',
    '-c:a', 'aac', '-b:a', '96k', '-ar', '48000', '-ac', '2',
    '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', salida]);
  if (r.codigo !== 0) throw new Error('No he podido hacer la copia para compartir.');
  return salida;
}

module.exports = {
  ejecutar, analizar, buscarSilencios, calcularTramos, tramosBase, limitarTramos, duracionTramos, geometria,
  construirGrafo, extraerVoz, codificar, argsCodificar, restar, atempos, LIENZOS, tonemapFiltro: tonemap, trims,
  aligerar, MAX_COMPARTIR,
};
