/* ─── Formato «museo» ───
   Tu vídeo dentro de un marco dorado de museo, con su lamparita, sobre una pared pastel;
   debajo, la cartelita de dos líneas y los subtítulos en caja granate (las preguntas cortas,
   en grande). Cartelas de capítulo cuando lo pidas, color cálido con grano y música original
   que baja cuando hablas. Volumen final −14 LUFS, picos por debajo de −1 dB.
   museo.py dibuja (pared, marco, cartelitas, música…) y aquí se monta todo con FFmpeg. */
'use strict';
const fs = require('fs');
const path = require('path');
const I = require('../../shared/indicaciones.js');
const C = require('./cortes.js');
const S = require('./subtitulos.js');
const V = require('./video.js');
const { descargar } = require('./red.js');

const FUENTES = {
  'Jost.ttf': 'ofl/jost/Jost%5Bwght%5D.ttf',
  'Cormorant-Italic.ttf': 'ofl/cormorant/Cormorant-Italic%5Bwght%5D.ttf',
  'Lexend.ttf': 'ofl/lexend/Lexend%5Bwght%5D.ttf',
};
const EMPIEZA_FRASE = /^(?:¿|¡)?\p{Lu}/u;

/** Las tipografías del formato (libres, de Google Fonts). Si no se pueden bajar, se usan otras. */
async function fuentes(dir) {
  if (process.env.VB_FUENTES) return process.env.VB_FUENTES;
  const d = path.join(dir, 'fuentes');
  fs.mkdirSync(d, { recursive: true });
  if (process.env.VB_SIN_DESCARGAS) return d;
  for (const [n, ruta] of Object.entries(FUENTES)) {
    const destino = path.join(d, n);
    if (fs.existsSync(destino)) continue;
    try { await descargar('https://raw.githubusercontent.com/google/fonts/main/' + ruta, destino, { intentos: 2 }); } catch (e) { fs.rmSync(destino, { force: true }); }
  }
  return d;
}

/** Pared: la que digas o, si no, una distinta según el vídeo. */
function elegirPared(plan, semilla) {
  const p = plan.museo.pared;
  if (p && p !== 'auto') return p;
  const opciones = ['rosa', 'menta', 'cielo', 'lila'];
  return opciones[Math.abs(semilla) % opciones.length];
}
const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.codePointAt(0)) | 0; return Math.abs(h); };

/** Parte los trozos del vídeo por capítulos (en segundos del original). */
function porCapitulos(tramos, capitulos) {
  const lim = capitulos.map((c) => c.t);
  const grupos = [{ cap: null, tramos: [] }].concat(capitulos.map((c, i) => ({ cap: { n: I.romano(i), titulo: c.titulo }, tramos: [] })));
  const cual = (t) => { let g = 0; for (let i = 0; i < lim.length; i++) if (t >= lim[i] - 1e-6) g = i + 1; return g; };
  for (const [a, b] of tramos) {
    const dentroDe = lim.filter((x) => x > a + 0.05 && x < b - 0.05);
    let ini = a;
    for (const x of dentroDe) { grupos[cual(ini)].tramos.push([ini, x]); ini = x; }
    grupos[cual(ini)].tramos.push([ini, b]);
  }
  return grupos.filter((g) => g.tramos.length);
}

const duracionCartela = (titulo) => Math.min(4.5, Math.max(2.6, 1.8 + 0.06 * String(titulo || '').length));

/** Subtítulos de un trozo: frases cortas; las preguntas cortas, en grande. */
function subtitulosDe(palabras, horizontal) {
  const grupos = S.agrupar(palabras, { maxCaracteres: horizontal ? 44 : 34, maxPalabras: 8 });
  let ultimaClave = -99;
  return grupos.map((g) => {
    const n = g.texto.split(/\s+/).length;
    const clave = /[?!]$/.test(g.texto) && n >= 2 && n <= 6 && g.t0 - ultimaClave > 12 && EMPIEZA_FRASE.test(g.texto);
    if (clave) ultimaClave = g.t0;
    return { t0: g.t0, t1: g.t1, txt: g.texto, clave };
  });
}

/** Prepara el encargo para museo.py: trozos de charla y cartelas de capítulo, en orden. */
function encargo({ plan, tramos, palabras, lienzo, anio, conPortada, salida, fuentesDir, semilla }) {
  const v = plan.velocidad;
  const horizontal = lienzo === 'horizontal';
  const grupos = porCapitulos(tramos, plan.museo.capitulos);
  const inicial = I.cartelaInicial(plan, anio);
  const pendientes = plan.museo.cartelas.slice().sort((a, b) => a.t - b.t);
  const segmentos = [], habla = [], srt = [], capitulos = [];
  let reloj = 0, cartelaActual = inicial;
  for (const g of grupos) {
    if (g.cap) {
      const d = duracionCartela(g.cap.titulo);
      capitulos.push({ t: reloj, titulo: g.cap.titulo });
      segmentos.push({ tipo: 'capitulo', dur: d, n: g.cap.n, titulo: g.cap.titulo });
      reloj += d;
    }
    const dur = V.duracionTramos(g.tramos) / v;
    const ini = g.tramos[0][0], fin = g.tramos[g.tramos.length - 1][1];
    const cart = [{ t: 0, l1: cartelaActual.l1, l2: cartelaActual.l2 }];
    // los cambios de cartelita hasta el final de este trozo (si caen en algo quitado, al empezar lo
    // siguiente; si caen en sus últimas décimas, también: ahí no daría tiempo a verla)
    let siguiente = null;
    while (pendientes.length && pendientes[0].t < fin) {
      const c = pendientes.shift();
      const t = c.t <= ini ? 0 : C.mapearSiguiente(c.t, g.tramos, v);
      if (t < 0.15) cart.splice(0, cart.length, { t: 0, l1: c.l1, l2: c.l2 });
      else if (t < dur - 0.3) cart.push({ t, l1: c.l1, l2: c.l2 });
      else siguiente = { t: 0, l1: c.l1, l2: c.l2 };
    }
    cartelaActual = siguiente || cart[cart.length - 1];
    const ws = C.palabrasEnSalida(palabras || [], g.tramos, v);
    const subs = plan.subtitulos ? subtitulosDe(ws, horizontal) : [];
    segmentos.push({ tipo: 'charla', dur, cartelas: cart, subtitulos: subs });
    for (const w of ws) {
      const u = habla[habla.length - 1];
      if (u && reloj + w.t0 - u[1] < 0.5) u[1] = reloj + w.t1; else habla.push([reloj + w.t0, reloj + w.t1]);
    }
    for (const s of subs) srt.push({ t0: reloj + s.t0, t1: reloj + s.t1, texto: s.txt });
    reloj += dur;
  }
  return {
    datos: {
      lienzo, pared: elegirPared(plan, semilla), fuentes: fuentesDir, salida, segmentos,
      musica: plan.museo.musica !== 'ninguna' ? { tipo: plan.museo.musica, duracion: reloj, habla, semilla } : null,
      portada: conPortada ? { frase: plan.museo.portada || plan.titulo || (srt[0] && srt[0].texto) || '', cartela: inicial } : null,
    },
    grupos, segmentos, duracion: reloj, srt, capitulos,
  };
}

/** Grafo de FFmpeg: [vout] y [aout]. `ent` dice qué número de entrada tiene cada cosa. */
function grafo({ plan, info, grupos, segmentos, geo, ent, espejo }) {
  const p = [];
  const conVoz = info.audio && !plan.sinAudio && plan.velocidad <= 4;
  const todos = [];
  grupos.forEach((g, gi) => g.tramos.forEach((t) => todos.push({ t, gi })));
  const n = todos.length;
  const ab = (a, b) => `start=${a.toFixed(3)}:end=${b.toFixed(3)}`;
  if (n > 1) p.push(`[0:v]split=${n}` + todos.map((_, i) => `[v${i}]`).join(''));
  if (conVoz && n > 1) p.push(`[0:a]asplit=${n}` + todos.map((_, i) => `[a${i}]`).join(''));
  todos.forEach(({ t: [a, b] }, i) => {
    p.push(`[${n > 1 ? 'v' + i : '0:v'}]trim=${ab(a, b)},setpts=PTS-STARTPTS[vt${i}]`);
    if (conVoz) p.push(`[${n > 1 ? 'a' + i : '0:a'}]atrim=${ab(a, b)},asetpts=PTS-STARTPTS[at${i}]`);
  });
  const charlas = segmentos.filter((s) => s.tipo === 'charla').length;
  p.push(`[${ent.decor}:v]format=yuv420p,split=${charlas}` + Array.from({ length: charlas }, (_, i) => `[d${i}]`).join(''));
  const pre = [];
  if (plan.velocidad !== 1) pre.push(`setpts=PTS/${plan.velocidad}`);
  pre.push('fps=30');
  pre.push(info.hdr ? V.tonemapFiltro(info.hdr) : 'format=yuv420p');
  if (espejo) pre.push('hflip');
  pre.push(`scale=${geo.IW}:${geo.IH}:force_original_aspect_ratio=increase`, `crop=${geo.IW}:${geo.IH}:(iw-ow)/2:(ih-oh)*0.3`, 'setsar=1');
  // color cálido de foto antigua: negros levantados, blancos crema, menos saturación, luz de la lámpara y grano
  pre.push("curves=all='0/0.065 1/0.965'", 'colorchannelmixer=rr=1.02:gg=1.0:bb=0.965', 'eq=saturation=0.8',
    // viñeta suave y centrada (descentrada, la de FFmpeg deja negras las esquinas lejanas)
    'vignette=angle=PI/10', 'noise=alls=6:allf=t', 'format=yuv420p');
  const piezas = [];
  let k = 0, gi = 0, idx = 0;
  segmentos.forEach((s, si) => {
    if (s.tipo === 'capitulo') {
      p.push(`[${ent.capitulos[si]}:v]setpts=PTS-STARTPTS,fps=30,scale=${geo.W}:${geo.H},format=yuv420p,setsar=1,trim=duration=${s.dur.toFixed(3)}[cv${si}]`);
      p.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${s.dur.toFixed(3)}[ca${si}]`);
      piezas.push(`[cv${si}][ca${si}]`);
      return;
    }
    const g = grupos[gi];
    const mios = g.tramos.map(() => idx++);
    const vin = mios.map((i) => `[vt${i}]`).join('');
    p.push(mios.length > 1 ? `${vin}concat=n=${mios.length}:v=1:a=0[vc${gi}]` : `${vin}null[vc${gi}]`);
    p.push(`[vc${gi}]${pre.join(',')}[vw${gi}]`);
    p.push(`[d${k}]loop=loop=-1:size=1:start=0,setpts=N/(30*TB),fps=30,trim=duration=${s.dur.toFixed(3)}[base${gi}]`);
    p.push(`[base${gi}][vw${gi}]overlay=${geo.X0}:${geo.Y0}:eof_action=repeat[ov${gi}]`);
    p.push(`[${ent.bandas[si]}:v]setpts=PTS-STARTPTS,fps=30,format=rgba[bd${gi}]`);
    p.push(`[ov${gi}][bd${gi}]overlay=0:${geo.BANDY}:eof_action=pass,format=yuv420p,setsar=1,trim=duration=${s.dur.toFixed(3)}[tv${gi}]`);
    if (conVoz) {
      const ain = mios.map((i) => `[at${i}]`).join('');
      const a = V.atempos(plan.velocidad).concat(['aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo', `apad=whole_dur=${s.dur.toFixed(3)}`, `atrim=duration=${s.dur.toFixed(3)}`]);
      p.push(mios.length > 1 ? `${ain}concat=n=${mios.length}:v=0:a=1[ac${gi}]` : `${ain}anull[ac${gi}]`);
      p.push(`[ac${gi}]${a.join(',')}[ta${gi}]`);
    } else {
      p.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${s.dur.toFixed(3)}[ta${gi}]`);
    }
    piezas.push(`[tv${gi}][ta${gi}]`);
    k++; gi++;
  });
  p.push(`${piezas.join('')}concat=n=${piezas.length}:v=1:a=1[vcat][voz]`);
  p.push('[vcat]fps=30,format=yuv420p[vout]');
  const voz = [];
  if (plan.ruido && conVoz) voz.push('afftdn=nf=-25');
  if (plan.volumen && conVoz) voz.push('loudnorm=I=-16:TP=-2:LRA=11');
  voz.push('aresample=48000');
  p.push(`[voz]${voz.join(',')}[vozn]`);
  const fin = [];
  if (plan.volumen) fin.push('loudnorm=I=-14:TP=-1.5:LRA=11');
  fin.push('alimiter=limit=0.89:level=0', 'aresample=48000', 'aformat=sample_fmts=fltp:channel_layouts=stereo');
  if (ent.musica != null) {
    p.push(`[${ent.musica}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[mus]`);
    p.push(`[vozn][mus]amix=inputs=2:duration=first:normalize=0,${fin.join(',')}[aout]`);
  } else p.push(`[vozn]${fin.join(',')}[aout]`);
  return p.join(';\n');
}

/** Monta el vídeo en formato museo. Devuelve { salida, srt (frases), duracion, portada, miniatura }. */
async function montar({ bruto, info, plan, tramos, palabras, dir, lienzo = 'vertical', conPortada, anio, semilla, salida, python, alProgreso }) {
  const carpeta = path.join(dir, 'museo-' + lienzo);
  fs.mkdirSync(carpeta, { recursive: true });
  const fuentesDir = await fuentes(dir);
  const e = encargo({ plan, tramos, palabras, lienzo, anio, conPortada, salida: carpeta, fuentesDir, semilla: semilla || hash(plan.titulo) });
  const enc = path.join(carpeta, 'encargo.json');
  fs.writeFileSync(enc, JSON.stringify(e.datos));
  const py = python || 'python3';
  const r = await V.ejecutar(py, ['-I', path.join(__dirname, '..', 'museo.py'), enc]);
  if (r.codigo !== 0) {
    const err = new Error('No he podido dibujar el marco del museo.');
    // solo el tipo de error de Python: el mensaje entero podría llevar tus textos (y los registros son públicos)
    const ultima = String(r.errores || '').trim().split('\n').pop() || '';
    const m = /^([A-Za-z_.]*(?:Error|Exception|Interrupt|Exit))\b/.exec(ultima);
    err.detalle = m ? m[1] : 'python ' + r.codigo;
    throw err;
  }
  const geo = JSON.parse(fs.readFileSync(path.join(carpeta, 'museo.json'), 'utf8'));
  const entradas = [['-i', bruto], ['-i', path.join(carpeta, 'decor.png')]];
  const ent = { decor: 1, bandas: {}, capitulos: {}, musica: null };
  e.segmentos.forEach((s, si) => {
    const lista = path.join(carpeta, s.tipo === 'capitulo' ? `capitulo_${si}.ffconcat` : `banda_${si}.ffconcat`);
    (s.tipo === 'capitulo' ? ent.capitulos : ent.bandas)[si] = entradas.length;
    entradas.push(['-f', 'concat', '-safe', '0', '-i', lista]);
  });
  const mus = path.join(carpeta, 'musica.wav');
  if (e.datos.musica && fs.existsSync(mus)) { ent.musica = entradas.length; entradas.push(['-i', mus]); }
  const espejo = plan.museo.espejo === true || (plan.museo.espejo === 'auto' && !!info.frontal);
  const g = grafo({ plan, info, grupos: e.grupos, segmentos: e.segmentos, geo, ent, espejo });
  await V.codificar({ entradas, salida, grafo: g, duracionSalida: e.duracion, alProgreso, dir: carpeta });
  const portadaJpg = path.join(carpeta, 'portada.jpg'), mini = path.join(carpeta, 'miniatura.jpg');
  return {
    salida, duracion: e.duracion, srt: e.srt, capitulos: e.capitulos, espejo, pared: e.datos.pared,
    portada: fs.existsSync(portadaJpg) ? portadaJpg : null, miniatura: fs.existsSync(mini) ? mini : null,
  };
}

module.exports = { montar, encargo, grafo, porCapitulos, subtitulosDe, fuentes, elegirPared, duracionCartela };
