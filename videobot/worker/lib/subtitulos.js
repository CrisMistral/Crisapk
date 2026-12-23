/* ─── Subtítulos ───
   1. Instala faster-whisper (solo si hace falta) y escucha el sonido ya editado.
   2. Agrupa las palabras en frases cortas (como en los Reels) y escribe un .ass (con estilo,
      para grabarlo en la imagen) y un .srt (por si quieres corregirlos o subirlos aparte). */
'use strict';
const fs = require('fs');
const path = require('path');
const { ejecutar } = require('./video.js');

// versiones fijas (worker/requisitos.txt) y solo paquetes ya compilados: nada se instala ejecutando código
const REQUISITOS = path.join(__dirname, '..', 'requisitos.txt');
const PAQUETES = { whisper: ['faster-whisper'], dibujo: ['pillow', 'numpy'] };
const PRUEBA = { whisper: 'import faster_whisper, numpy', dibujo: 'import PIL, numpy' };
// el museo se dibuja con `python -I` (sin lo instalado «para el usuario»): se prueba igual
const BANDERAS = { whisper: [], dibujo: ['-I'] };

/** Un Python con lo que haga falta (whisper: para escuchar; dibujo: para el formato museo).
    Se instala solo, la primera vez, en una carpeta aparte (venv). */
async function pythonCon(dir, que) {
  const probar = async (py) => (await ejecutar(py, [...BANDERAS[que], '-c', PRUEBA[que]]).catch(() => ({ codigo: 1 }))).codigo === 0;
  if (process.env.VB_PYTHON && await probar(process.env.VB_PYTHON)) return process.env.VB_PYTHON;
  const venv = path.join(dir, 'venv'), py = path.join(venv, 'bin', 'python');
  if (fs.existsSync(py) && await probar(py)) return py;
  if (que === 'dibujo' && await probar('python3')) return 'python3';
  // de una vez, todo lo que usa el robot (así no se instala dos veces)
  const base = ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '--only-binary=:all:'];
  const pip = base.concat(['-r', REQUISITOS]);
  const solo = base.concat(['-c', REQUISITOS], PAQUETES[que]);
  if (fs.existsSync(py) || (await ejecutar('python3', ['-m', 'venv', venv])).codigo === 0) {
    if ((await ejecutar(py, pip)).codigo === 0 && await probar(py)) return py;
    if ((await ejecutar(py, solo)).codigo === 0 && await probar(py)) return py;
  }
  if (que === 'whisper' && (await ejecutar('python3', solo.concat(['--user', '--break-system-packages']))).codigo === 0 && await probar('python3')) return 'python3';
  throw new Error(que === 'whisper' ? 'No he podido instalar el programa que escucha para los subtítulos.' : 'No he podido instalar lo que dibuja el marco del museo.');
}
const pythonConWhisper = (dir) => pythonCon(dir, 'whisper');
const pythonConDibujo = (dir) => pythonCon(dir, 'dibujo');

async function transcribir({ wav, dir, idioma, modelo }) {
  // para las pruebas: una transcripción inventada en vez de escuchar de verdad
  if (process.env.VB_TRANSCRIPCION) return JSON.parse(fs.readFileSync(process.env.VB_TRANSCRIPCION, 'utf8'));
  const py = await pythonConWhisper(dir);
  const salida = path.join(dir, 'palabras.json');
  const r = await ejecutar(py, [path.join(__dirname, 'transcribir.py'), wav, salida, modelo || process.env.VB_MODELO || 'small', idioma || ''],
    {});
  if (r.codigo !== 0 || !fs.existsSync(salida)) throw new Error('No he podido escuchar el vídeo para los subtítulos.');
  return JSON.parse(fs.readFileSync(salida, 'utf8'));
}

/** Palabras → frases cortas con su inicio y fin. */
function agrupar(palabras, { maxCaracteres = 22, maxPalabras = 6 } = {}) {
  const grupos = [];
  let g = null;
  for (const p of palabras || []) {
    const w = String(p.w || '').replace(/\s+/g, ' ').trim();
    if (!w) continue;
    const corta = !g || p.t0 - g.t1 > 0.6 || (g.texto + ' ' + w).length > maxCaracteres || /[.!?…]$/.test(g.texto) || g.n >= maxPalabras;
    if (corta) { g = { t0: p.t0, t1: p.t1, texto: w, n: 1 }; grupos.push(g); } else { g.texto += ' ' + w; g.t1 = p.t1; g.n++; }
  }
  for (let i = 0; i < grupos.length; i++) {
    const a = grupos[i], b = grupos[i + 1];
    a.t1 = Math.max(a.t1, a.t0 + 0.5);                       // que dé tiempo a leerlo
    if (b && b.t0 - a.t1 < 0.25) a.t1 = b.t0;                // sin parpadeos entre frases
    if (b && a.t1 > b.t0) a.t1 = b.t0;
    a.texto = a.texto.replace(/[.,;:]+$/, '');
  }
  return grupos.filter((x) => x.texto && x.t1 > x.t0);
}

const tiempoAss = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, x = Math.floor(cs / 100) % 60, c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};
const tiempoSrt = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, x = Math.floor(ms / 1000) % 60, r = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')},${String(r).padStart(3, '0')}`;
};
const textoAss = (t) => t.replace(/\\/g, '/').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\n/g, ' ');

/** Subtítulos con estilo: letra blanca con borde negro, abajo pero por encima de los botones de Reels. */
function construirAss(grupos, { W, H }) {
  const vertical = H > W;
  const tam = Math.round(H * (vertical ? 0.034 : 0.052));
  const borde = Math.max(3, Math.round(tam * 0.09));
  const margenV = Math.round(H * (vertical ? 0.26 : 0.07));
  const margenH = Math.round(W * 0.08);
  const cab = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: VB,DejaVu Sans,${tam},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${borde},1,2,${margenH},${margenH},${margenV},1`,
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  return cab.concat(grupos.map((g) => `Dialogue: 0,${tiempoAss(g.t0)},${tiempoAss(g.t1)},VB,,0,0,0,,${textoAss(g.texto)}`)).join('\n') + '\n';
}

function construirSrt(grupos) {
  return grupos.map((g, i) => `${i + 1}\n${tiempoSrt(g.t0)} --> ${tiempoSrt(g.t1)}\n${g.texto}\n`).join('\n');
}

module.exports = { transcribir, agrupar, construirAss, construirSrt, pythonConWhisper, pythonConDibujo };
