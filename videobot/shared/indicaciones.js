/* ─── VideoBot · Indicaciones ───
   Convierte lo que escribes en español («quita los 3 primeros segundos, ponle subtítulos
   y súbelo solo a YouTube») en un PLAN de edición que el robot sabe hacer.
   El mismo archivo funciona en el móvil (va copiado dentro de apps-script/App.html) y en el
   robot de GitHub (Node). Sin dependencias.

   parseIndicaciones(texto) → { cambios, entendido, avisos }   (solo lo que dice el texto)
   aplicar(plan, cambios)    → plan nuevo con esos cambios encima
   normalizarPlan(plan)      → plan limpio y con límites sensatos (lo usa también el robot)
   describirPlan(plan)       → lista de frases cortas para enseñar «lo que voy a hacer»  */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VBIndicaciones = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const PLAN_DEFECTO = Object.freeze({
    recorte: { inicio: 0, fin: 0, desde: null, hasta: null, maxDuracion: null },
    quitarTramos: [],            // [[desde, hasta], …] en segundos del vídeo original
    silencios: false,            // quitar pausas y silencios
    subtitulos: false,           // subtítulos automáticos grabados en el vídeo
    idioma: 'es',                // idioma de los subtítulos (auto = que lo adivine)
    formato: 'vertical',         // vertical | horizontal | cuadrado | original
    encuadre: 'difuminado',      // difuminado | recortar | negro (cuando cambia la forma)
    velocidad: 1,
    volumen: true,               // igualar el volumen (-14 LUFS)
    ruido: false,                // quitar ruido de fondo
    sinAudio: false,
    titulo: '',
    texto: '',
    hashtags: [],
    youtube: { activo: true, privacidad: 'private' },   // private | unlisted | public
    instagram: { activo: true, modo: 'publicar' },      // publicar | preparar
  });

  /* ── Utilidades de texto ── */
  const quitarAcentos = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const normal = (s) => quitarAcentos(String(s || '').toLowerCase())
    .replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'")
    .replace(/(\d),(\d)/g, '$1.$2')                  // 1,5 → 1.5
    .replace(/[ \t]+/g, ' ');
  const copia = (o) => JSON.parse(JSON.stringify(o));
  const r1 = (n) => Math.round(n * 100) / 100;

  /* ── Números escritos con letras ── */
  const UNIDADES = { un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };
  const NUMS = Object.assign({}, UNIDADES, {
    diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
    dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23,
    veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
    treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100,
  });
  const PAL = Object.keys(NUMS).sort((a, b) => b.length - a.length).join('|');
  const UNIDAD_SIG = '(?=\\s*(?:segundos?\\b|segs?\\b|s\\b|minutos?\\b|mins?\\b|primer[oa]s?\\b|ultim[oa]s?\\b))';
  const aNum = (x) => (NUMS[x] != null ? NUMS[x] : parseFloat(String(x).replace(',', '.')));

  function numerosEnPalabras(t) {
    t = t.replace(/\b(treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\s+y\s+(un|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)\b/g,
      (m, d, u) => String(NUMS[d] + UNIDADES[u]));
    t = t.replace(/\bmedio\s+segundo\b/g, '0.5 segundos').replace(/\bmedio\s+minuto\b/g, '30 segundos');
    t = t.replace(/\b(?:el|un)\s+primer\s+(segundo|minuto)\b/g, 'los primeros 1 $1s')
      .replace(/\bel\s+ultimo\s+(segundo|minuto)\b/g, 'los ultimos 1 $1s');
    t = t.replace(new RegExp('\\b(\\d+(?:\\.\\d+)?|' + PAL + ')\\s+(segundo|minuto)s?\\s+y\\s+medio\\b', 'g'),
      (m, n, u) => String(aNum(n) + 0.5) + ' ' + u + 's');
    t = t.replace(new RegExp('\\b(' + PAL + ')\\b' + UNIDAD_SIG, 'g'), (m, n) => String(NUMS[n]));
    return t;
  }

  /* ── Tiempos: «0:05», «1:20», «3 segundos», «1 minuto 20», «el segundo 5», «2s» ── */
  const PATRONES_TIEMPO = [
    [/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\b/g, (m) => (m[3] != null ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : (+m[1]) * 60 + (+m[2])), 'mmss'],
    [/\b(\d+(?:\.\d+)?)\s*(?:minutos?|mins?|m)\b(?:\s*(?:y\s*)?(\d+(?:\.\d+)?)\s*(?:segundos?|segs?|s)\b)?/g, (m) => parseFloat(m[1]) * 60 + (m[2] ? parseFloat(m[2]) : 0), 60],
    [/\b(\d+(?:\.\d+)?)\s*(?:segundos?\b|segs?\b|s\b|")/g, (m) => parseFloat(m[1]), 1],
    [/\bsegundo\s+(\d+(?:\.\d+)?)\b/g, (m) => parseFloat(m[1]), 1],
    [/\bminuto\s+(\d+(?:\.\d+)?)\b/g, (m) => parseFloat(m[1]) * 60, 60],
  ];
  function tiempos(c) {
    const hallados = [];
    for (const [re, f, unidad] of PATRONES_TIEMPO) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(c))) {
        const a = m.index, b = m.index + m[0].length;
        if (!hallados.some((h) => a < h.b && b > h.a)) hallados.push({ a, b, v: r1(f(m)), unidad });
      }
    }
    return hallados.sort((x, y) => x.a - y.a);
  }
  const fmtT = (s) => {
    s = Math.max(0, Math.round(s * 10) / 10);
    const m = Math.floor(s / 60), x = s - m * 60;
    const xs = Number.isInteger(x) ? String(x).padStart(2, '0') : x.toFixed(1).padStart(4, '0');
    return m + ':' + xs;
  };
  const fmtS = (s) => (Number.isInteger(s) ? s : String(s).replace('.', ',')) + ' s';

  const IDIOMAS = { ingles: 'en', frances: 'fr', italiano: 'it', portugues: 'pt', catalan: 'ca', aleman: 'de', espanol: 'es', castellano: 'es' };
  const NOMBRE_IDIOMA = { es: 'español', en: 'inglés', fr: 'francés', it: 'italiano', pt: 'portugués', ca: 'catalán', de: 'alemán', auto: 'idioma automático' };

  /* ── Expresiones ── */
  const R_VERBO_CORTE = /\b(quita|quitale|quitalo|quitar|quites|quitame|corta|cortale|cortalo|cortar|cortes|elimina|eliminale|eliminar|borra|borrale|borrar|recorta|recortale|recortar|sobra|sobran|fuera|salta|saltate|saltar|omite|omitir|suprime|limpia|sin)\b/;
  const R_ALGUN_VERBO = /\b(pon|ponle|ponlo|haz|hazlo|sube|subelo|publica|publicalo|deja|dejalo|usa|empieza|termina|acaba|quiero|mete|anade|cambia)\b/;
  const R_INICIO = /\b(primer[oa]?s?|principio|inicio|comienzo|empezar)\b/;
  const R_FINAL = /\b(ultim[oa]s?|final|acabar|terminar)\b/;
  const R_DESDE = /\b(empieza|empiece|empiezalo|comienza|comience|arranca|arranque|desde|a partir del?)\b/;
  const R_HASTA = /\b(termina|termine|terminalo|acaba|acabe|acabalo|hasta|finaliza|para en)\b/;
  const R_DURACION = /\b(que dure|dure|duracion|maximo|max|como mucho|acortal[oa] a|acorta a|recortal[oa] a|dejal[oa] en|que no pase de)\b/;
  const R_RANGO = /\b(?:del?|desde(?:\s+el)?)\s+\S.*?\s+(?:al?|hasta(?:\s+el)?)\s+\S/;

  function clausulas(t) {
    t = t.replace(/\bentre\s+(?:el\s+)?((?:segundo|minuto)\s+)?(\S+(?:\s+(?:segundos?|minutos?|s|seg|min))?)\s+y\s+(?:el\s+)?/g, 'del $1$2 al ');
    return t.split(/[\n;!?]+|\.(?=\s|$)|,(?=\s|$)|\s+(?:y luego|y despues|y|e|pero|tambien|ademas|luego|despues)\s+/)
      .map((s) => s.trim()).filter(Boolean);
  }

  /* ── Título, texto y hashtags (se sacan del texto ORIGINAL para respetar mayúsculas y tildes) ── */
  const R_CORTA_TITULO = /(\.\s|;|\n|\s+(?:y\s+|e\s+)?(?:quita|quítale|quitale|corta|córtale|cortale|pon|ponle|ponlo|sube|súbelo|subelo|publica|publícalo|publicalo|hazlo|añade|anade|elimina|borra|que\s+dure|en\s+vertical|vertical\b|horizontal\b|cuadrado\b|subt[ií]tul|sin\s+silencios|privado\b|oculto\b|p[uú]blico\b|solo\s+(?:en|a)\b)|\s+#)/i;
  const R_TITULO = /(?:^|[\s,;(])(?:pon(?:le|lo)?\s+(?:de|como)\s+t[ií]tulo|de\s+t[ií]tulo|el\s+t[ií]tulo(?:\s+(?:es|ser[aá]))?|t[ií]tulo|tit[uú]lal[oa]|ll[aá]mal[oa]|que\s+se\s+llame)\s*(?:[:=–—-]\s*)?(?:«([^»\n]+)»|"([^"\n]+)"|“([^”\n]+)”|'([^'\n]+)'|([^\n]+))/i;
  const R_TEXTO = /(?:^|[\s,;(])(?:texto|descripci[oó]n|pie(?:\s+de\s+foto)?|caption|copy)(?:\s+del?\s+(?:post|v[ií]deo|publicaci[oó]n))?\s*[:=]\s*(?:«([^»]+)»|"([^"]+)"|“([^”]+)”|([^\n]+))/i;
  const R_HASHTAG = /(^|[^\p{L}\p{N}_&#])#([\p{L}\p{N}_]{1,60})/gu;
  const R_LISTA_TAGS = /(?:^|[\s,;(])(?:hashtags?|etiquetas)\s*[:=]\s*([^\n]+)/i;

  function sacarTextos(original) {
    let t = String(original || '');
    const out = { titulo: null, texto: null, hashtags: [] };
    let m = t.match(R_TITULO);
    if (m) {
      let v = m[1] || m[2] || m[3] || m[4], fin = m.index + m[0].length;
      if (v == null) {
        v = m[5];
        const c = v.match(R_CORTA_TITULO);
        if (c) { fin -= v.length - c.index; v = v.slice(0, c.index); }
      }
      v = v.replace(/^[\s"'«“]+|[\s"'»”.,;:]+$/g, '');
      if (v) { out.titulo = v; t = t.slice(0, m.index) + ' ' + t.slice(fin); }
    }
    m = t.match(R_TEXTO);
    if (m) {
      const v = (m[1] || m[2] || m[3] || m[4] || '').trim();
      if (v) { out.texto = v; t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length); }
    }
    m = t.match(R_LISTA_TAGS);
    if (m) {
      for (const w of m[1].split(/[,;]+/)) {
        const x = w.replace(/#/g, '').replace(/\s+/g, '').replace(/[.]+$/, '');
        if (x) out.hashtags.push('#' + x);
      }
      t = t.slice(0, m.index) + ' ' + t.slice(m.index + m[0].length);
    }
    t = t.replace(R_HASHTAG, (all, pre, tag) => { out.hashtags.push('#' + tag); return pre + ' '; });
    if (out.texto) out.texto = out.texto.replace(R_HASHTAG, (all, pre) => pre).replace(/[ \t]+/g, ' ').trim();
    return { out, resto: t };
  }

  /* ── Lo principal ── */
  function parseIndicaciones(original) {
    const cambios = {}, avisos = [];
    const { out: textos, resto } = sacarTextos(original);
    if (textos.titulo) cambios.titulo = textos.titulo;
    if (textos.texto) cambios.texto = textos.texto;
    if (textos.hashtags.length) cambios.hashtags = textos.hashtags;

    // formatos de pantalla, y fuera antes de buscar tiempos: «9:16» es la forma de la pantalla,
    // no 9 minutos (salvo detrás de «del», «al», «desde», «hasta»… : «del 8:00 al 9:16»)
    let t = normal(resto);
    const formatos = [];
    const RATIO = { '9:16': 'vertical', '16:9': 'horizontal', '1:1': 'cuadrado' };
    t = t.replace(/(^|[^\d:.])(9\s*[:x/]\s*16|16\s*[:x/]\s*9|1\s*[:x/]\s*1)(?![\d:])/g, (m, pre, r, off, s) => {
      if (r.includes(':') && /\b(?:del?|al|desde|hasta|el|entre|minuto)\s*$/.test(s.slice(0, off + pre.length))) return m;
      formatos.push([off, RATIO[r.replace(/\s/g, '').replace(/[x/]/, ':')]]);
      return pre + ' ';
    });
    const marca = (re, valor) => { re.lastIndex = 0; let m; while ((m = re.exec(t))) formatos.push([m.index, valor]); };
    marca(/\b(vertical|formato\s+(?:de\s+)?(?:reels?|shorts?|tiktok|historias?|stories)|para\s+(?:reels?|shorts?|tiktok|historias?))\b/g, 'vertical');
    marca(/\b(horizontal|apaisad[oa]|panoramic[oa])\b/g, 'horizontal');
    marca(/\b(cuadrad[oa])\b/g, 'cuadrado');
    marca(/\b(formato original|tal cual|como esta|no cambies (?:el )?formato|sin cambiar (?:el )?formato|deja el formato|mismo formato)\b/g, 'original');
    if (formatos.length) cambios.formato = formatos.sort((a, b) => a[0] - b[0])[formatos.length - 1][1];
    t = numerosEnPalabras(t);

    // encuadre (si cambia la forma del vídeo)
    if (/\b(difuminad[oa]|borros[oa]|desenfocad[oa]|blur)\b/.test(t)) cambios.encuadre = 'difuminado';
    if (/\b(recortando\s+(?:los\s+)?(?:lados|bordes)|recorta\s+(?:los\s+)?(?:lados|bordes)|(?:re)?llen(?:e|a|ando)\s+(?:toda\s+)?la\s+pantalla|pantalla completa|sin (?:bordes|bandas|barras)|zoom|ocupe\s+(?:toda\s+)?la\s+pantalla)\b/.test(t)) cambios.encuadre = 'recortar';
    if (/\b((?:barras|bandas|bordes) negr[oa]s|fondo negro)\b/.test(t)) cambios.encuadre = 'negro';

    // recortes, por frases
    const recorte = {};
    const tramos = [];
    let ctxCorte = false, ctxUnidad = 1;
    for (const c of clausulas(t)) {
      let ts = tiempos(c);
      const corte = R_VERBO_CORTE.test(c);
      const verbo = corte || R_ALGUN_VERBO.test(c) || R_DESDE.test(c) || R_HASTA.test(c);
      const enCorte = corte || (!verbo && ctxCorte);
      const ini = R_INICIO.test(c), fin = R_FINAL.test(c);
      if (!ts.length && (ini || fin) && enCorte) {          // «… y los últimos 2»
        const m = c.match(/\b(\d+(?:\.\d+)?)\b/);
        if (m) ts = [{ a: m.index, b: m.index + m[0].length, v: parseFloat(m[1]) * ctxUnidad, unidad: ctxUnidad }];
      }
      ctxCorte = enCorte;
      if (!ts.length) continue;
      const unidad = ts[0].unidad === 'mmss' ? null : ts[0].unidad;
      if (ts.length === 1 && unidad) {                         // «del segundo 10 al 15»: el 15 hereda la unidad
        const m = c.slice(ts[0].b).match(/\b(?:al?|hasta(?:\s+el)?)\s+(?:el\s+)?(\d+(?:\.\d+)?)\b/);
        if (m) ts.push({ a: ts[0].b + m.index, b: ts[0].b + m.index + m[0].length, v: r1(parseFloat(m[1]) * unidad), unidad });
      }
      ctxUnidad = unidad || 1;
      const rango = ts.length >= 2 && (R_RANGO.test(c) || (R_DESDE.test(c) && R_HASTA.test(c)));
      if (rango) {
        const a = Math.min(ts[0].v, ts[1].v), b = Math.max(ts[0].v, ts[1].v);
        if (b > a) { if (enCorte) tramos.push([a, b]); else { recorte.desde = a; recorte.hasta = b; } }
        continue;
      }
      const v = ts[0].v;
      if (R_DURACION.test(c)) { recorte.maxDuracion = v; continue; }
      if (enCorte && !ini && R_DESDE.test(c) && !R_HASTA.test(c)) recorte.hasta = v;   // «corta el final desde el 0:58»
      else if (enCorte && ini && fin) { recorte.inicio = v; recorte.fin = v; }
      else if (enCorte && ini) recorte.inicio = v;
      else if (enCorte && fin) recorte.fin = v;
      else if (enCorte && R_HASTA.test(c)) recorte.desde = v;           // «quita hasta el segundo 5»
      else if (enCorte && R_DESDE.test(c)) recorte.hasta = v;           // «corta a partir del 1:05»
      else if (!enCorte && R_DESDE.test(c)) recorte.desde = v;          // «empieza en el 0:05»
      else if (!enCorte && R_HASTA.test(c)) recorte.hasta = v;          // «que acabe en el 1:10»
      else if (enCorte) avisos.push(`No sé si quitar ${fmtS(v)} del principio o del final: dime «los primeros» o «los últimos».`);
    }
    if (Object.keys(recorte).length) cambios.recorte = recorte;
    if (tramos.length) cambios.quitarTramos = tramos;

    // silencios
    if (/\b(?:no\s+(?:le\s+)?(?:quites|elimines|cortes|borres|toques)|deja(?:\s+los)?|dejar|manten(?:\s+los)?|mantener|con)\s+(?:los\s+|las\s+)?(?:silencios|pausas)\b/.test(t)) cambios.silencios = false;
    else if (/\b(?:quita|quitale|quitar|quitame|elimina|eliminar|corta|cortale|cortar|borra|borrar|fuera|sin|recorta|limpia)\s+(?:todos\s+|todas\s+)?(?:los\s+|las\s+)?(?:silencios|pausas|huecos|tiempos muertos|momentos muertos|espacios (?:muertos|en blanco))\b/.test(t)
      || /\bjump ?cuts?\b|\bmas dinamico\b|\bal grano\b|\bmas ritmo\b/.test(t)) cambios.silencios = true;

    // subtítulos
    if (/\b(?:sin|no\s+(?:le\s+)?(?:pongas|metas|anadas|agregues|quiero))\s+(?:los\s+)?(?:subtitulos?|subs)\b|\bnada de subtitulos\b|\bsubtitulos\s+no\b/.test(t)) cambios.subtitulos = false;
    else if (/\bsubtitul|\bsubs\b|\b(?:letras|texto) en (?:la )?pantalla\b|\btranscrib/.test(t)) cambios.subtitulos = true;
    const mIdioma = t.match(/\b(?:subtitul\w*|subs|habla|hablo|esta|en el video se habla)\s+(?:en\s+)?(ingles|frances|italiano|portugues|catalan|aleman|espanol|castellano)\b/);
    if (mIdioma) cambios.idioma = IDIOMAS[mIdioma[1]];
    else if (/\b(?:adivina|detecta)\s+el\s+idioma\b/.test(t)) cambios.idioma = 'auto';

    // velocidad (en la frase donde se hable de ella)
    for (const c of clausulas(t)) {
      let v = null, m;
      const habla = /\b(velocidad|rapid|lent|acelera|ralentiza)/.test(c);
      if ((m = c.match(/\bx\s*(\d+(?:\.\d+)?)\b/)) || (m = c.match(/\b(\d+(?:\.\d+)?)\s*x\b/))) v = parseFloat(m[1]);
      else if ((m = c.match(/\bvelocidad\s+(?:de\s+|a\s+|al\s+)?(\d+(?:\.\d+)?)\s*(%)?/))) v = m[2] ? parseFloat(m[1]) / 100 : parseFloat(m[1]);
      else if (habla && (m = c.match(/\bal\s+(\d+(?:\.\d+)?)\s*%/))) v = parseFloat(m[1]) / 100;
      else if (/\b(?:el doble de rapido|doble de velocidad|doble velocidad)\b/.test(c)) v = 2;
      else if (/\b(?:un poco|algo|ligeramente|un pelin|un pelo)\s+mas\s+rapid/.test(c)) v = 1.1;
      else if (/\bmas\s+rapid|\bacelera|\brapidit/.test(c)) v = 1.2;
      else if (/\bcamara lenta\b|\bslow ?motion\b/.test(c)) v = 0.5;
      else if (/\b(?:un poco|algo)\s+mas\s+lent/.test(c)) v = 0.9;
      else if (/\bmas\s+lent|\bralentiza/.test(c)) v = 0.8;
      else if (/\bvelocidad normal\b/.test(c)) v = 1;
      if (v != null && v > 0) cambios.velocidad = v;
    }

    // sonido
    if (/\bno\s+toques\s+(?:el\s+)?(?:audio|volumen|sonido)\b/.test(t)) cambios.volumen = false;
    else if (/\b(?:normaliza|iguala|nivela|mejora|arregla|sube|ajusta|equilibra)\s+(?:un poco\s+)?(?:el\s+)?(?:audio|volumen|sonido|voz)\b|\bque se (?:oiga|escuche)\b/.test(t)) cambios.volumen = true;
    if (/\b(?:quita|quitale|elimina|limpia|reduce|baja)\s+(?:el\s+)?ruido\b|\bsin ruido\b/.test(t)) cambios.ruido = true;
    if (/\b(?:quita|quitale|elimina|sin|borra)\s+(?:el\s+)?(?:audio|sonido)\b|\bsilencial[oa]\b|\bmuteal[oa]\b|\ben silencio\b|\bmudo\b/.test(t)) cambios.sinAudio = true;

    // dónde se sube
    const yt = {}, ig = {};
    if (/\b(?:sube(?:lo)?|subir|publica(?:lo)?|ponlo|mandalo|en|a)\s+(?:youtube|you tube|yt)\b/.test(t)) yt.activo = true;
    if (/\b(?:sube(?:lo)?|subir|publica(?:lo)?|ponlo|mandalo|en|a)\s+(?:instagram|insta|ig)\b/.test(t)) ig.activo = true;
    if (/\b(?:en|a)\s+(?:los dos|las dos|ambos|ambas)\b/.test(t)) { yt.activo = true; ig.activo = true; }
    if (/\b(?:solo|solamente|unicamente|nada mas)\s+(?:en\s+|a\s+|para\s+|por\s+)?(?:youtube|you tube|yt|shorts?)\b/.test(t)) { yt.activo = true; ig.activo = false; }
    if (/\b(?:solo|solamente|unicamente|nada mas)\s+(?:en\s+|a\s+|para\s+|por\s+)?(?:instagram|insta|ig|reels?)\b/.test(t)) { ig.activo = true; yt.activo = false; }
    if (/\bno\s+(?:lo\s+)?(?:subas|publiques|pongas|mandes|envies)\s+(?:a|en)\s+(?:instagram|insta|ig)\b|\bsin\s+(?:instagram|insta)\b|\b(?:instagram|insta)\s+no\b|\bni\s+(?:en\s+)?instagram\b/.test(t)) ig.activo = false;
    if (/\bno\s+(?:lo\s+)?(?:subas|publiques|pongas|mandes|envies)\s+(?:a|en)\s+(?:youtube|yt)\b|\bsin\s+youtube\b|\byoutube\s+no\b|\bni\s+(?:en\s+)?youtube\b/.test(t)) yt.activo = false;
    // «no subas nada», «solo editarlo», «solo guárdalo en Drive»: se edita y se queda en tu Drive
    if (/\bno\s+(?:lo\s+)?(?:subas|publiques)\s+(?:a\s+)?(?:nada|ningun\w*)\b|\bsolo\s+(?:editar(?:lo)?|editalo|guardal[oa]|guardar(?:lo)?)\b|\bsolo\s+(?:en\s+)?(?:el\s+|mi\s+)?drive\b/.test(t)) { yt.activo = false; ig.activo = false; }

    // YouTube: privado / oculto / público
    if (/\b(?:privad[oa]|en privado)\b/.test(t) && !/\bno\s+(?:lo\s+)?(?:pongas\s+)?(?:en\s+)?privad/.test(t)) yt.privacidad = 'private';
    if (/\b(?:ocult[oa]|no listad[oa]|sin listar|unlisted)\b/.test(t)) yt.privacidad = 'unlisted';
    if (/\b(?:que sea|ponlo|ponla|dejalo|dejala|hazlo|en|como|modo|visibilidad|video)\s+public[oa]\b|\b(?:youtube|yt)\s+public[oa]\b|\bpublic[oa]\s+(?:en|para)\s+(?:youtube|yt)\b|\bque lo vea todo el mundo\b|\bpara todo el mundo\b/.test(t)) yt.privacidad = 'public';
    if (!yt.privacidad && /\b(?:ya\s+)?(?:lo|la)\s+(?:termino|acabo|reviso|retoco|remato)\s+yo\b/.test(t)) yt.privacidad = 'private';

    // Instagram: publicar ya o dejarlo preparado
    if (/\bborrador\b|\bno\s+lo\s+publiques\b|\bdejal[oa]\s+(?:preparad[oa]|list[oa])\b|\bpreparal[oa]\b|\blo\s+publico\s+yo\b|\blo\s+subo\s+yo\b/.test(t)) ig.modo = 'preparar';
    else if (/\bpublical[oa]\b|\bpublica\s+(?:ya|directamente)\b|\bcompartel[oa]\b|\bdirectamente\s+(?:en|a)\s+(?:instagram|insta)\b/.test(t)) ig.modo = 'publicar';

    if (Object.keys(yt).length) cambios.youtube = yt;
    if (Object.keys(ig).length) cambios.instagram = ig;

    const entendido = describirCambios(cambios);
    if (String(original || '').trim() && !entendido.length) avisos.push('No he reconocido ninguna instrucción: usaré las opciones de abajo.');
    return { cambios, entendido, avisos };
  }

  /* ── Mezclar cambios sobre un plan ── */
  function aplicar(plan, cambios) {
    const p = copia(plan || PLAN_DEFECTO);
    const c = cambios || {};
    for (const k of Object.keys(c)) {
      if (k === 'recorte' || k === 'youtube' || k === 'instagram') p[k] = Object.assign({}, p[k] || {}, c[k]);
      else if (k === 'hashtags') p.hashtags = Array.from(new Set([...(p.hashtags || []), ...c.hashtags]));
      else p[k] = copia(c[k]);
    }
    return p;
  }

  /* ── Plan limpio (lo hace el móvil antes de enviar y el robot al recibir) ── */
  function normalizarPlan(entrada) {
    const d = copia(PLAN_DEFECTO);
    const e = entrada && typeof entrada === 'object' ? entrada : {};
    const num = (x, lo, hi) => { const n = Number(x); return x === null || x === '' || !Number.isFinite(n) ? null : Math.min(hi, Math.max(lo, n)); };
    const bool = (x, def) => (typeof x === 'boolean' ? x : def);
    const una = (x, opciones, def) => (opciones.includes(x) ? x : def);
    const r = e.recorte || {};
    const p = {
      recorte: {
        inicio: num(r.inicio, 0, 36000) || 0,
        fin: num(r.fin, 0, 36000) || 0,
        desde: num(r.desde, 0, 36000),
        hasta: num(r.hasta, 0, 36000),
        maxDuracion: num(r.maxDuracion, 1, 36000),
      },
      quitarTramos: (Array.isArray(e.quitarTramos) ? e.quitarTramos : [])
        .map((x) => [num(x && x[0], 0, 36000), num(x && x[1], 0, 36000)])
        .filter((x) => x[0] != null && x[1] != null && x[1] > x[0]).slice(0, 20),
      silencios: bool(e.silencios, d.silencios),
      subtitulos: bool(e.subtitulos, d.subtitulos),
      idioma: una(e.idioma, Object.keys(NOMBRE_IDIOMA), d.idioma),
      formato: una(e.formato, ['vertical', 'horizontal', 'cuadrado', 'original'], d.formato),
      encuadre: una(e.encuadre, ['difuminado', 'recortar', 'negro'], d.encuadre),
      velocidad: Math.round((num(e.velocidad, 0.25, 10) || 1) * 100) / 100,
      volumen: bool(e.volumen, d.volumen),
      ruido: bool(e.ruido, d.ruido),
      sinAudio: bool(e.sinAudio, d.sinAudio),
      titulo: String(e.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 300),
      texto: String(e.texto || '').trim().slice(0, 4000),
      hashtags: Array.from(new Set((Array.isArray(e.hashtags) ? e.hashtags : [])
        .map((h) => '#' + String(h).replace(/^#+/, '').replace(/[^\p{L}\p{N}_]/gu, ''))
        .filter((h) => h.length > 1))).slice(0, 30),
      youtube: {
        activo: bool(e.youtube && e.youtube.activo, d.youtube.activo),
        privacidad: una(e.youtube && e.youtube.privacidad, ['private', 'unlisted', 'public'], d.youtube.privacidad),
      },
      instagram: {
        activo: bool(e.instagram && e.instagram.activo, d.instagram.activo),
        modo: una(e.instagram && e.instagram.modo, ['publicar', 'preparar'], d.instagram.modo),
      },
    };
    if (p.recorte.desde != null && p.recorte.hasta != null && p.recorte.hasta <= p.recorte.desde) p.recorte.hasta = null;
    return p;
  }

  /* ── Frases para enseñar ── */
  const PRIV = { private: 'privado (lo terminas tú)', unlisted: 'oculto (solo con enlace)', public: 'público' };
  const FORM = { vertical: 'Vertical 9:16 (Reels y Shorts)', horizontal: 'Horizontal 16:9', cuadrado: 'Cuadrado 1:1', original: 'Formato original' };
  const ENC = { difuminado: 'fondo difuminado', recortar: 'recortando los lados', negro: 'bandas negras' };

  function frasesRecorte(r, tramos) {
    const f = [];
    if (r) {
      if (r.inicio) f.push('✂️ Quitar ' + fmtS(r.inicio) + ' del principio');
      if (r.fin) f.push('✂️ Quitar ' + fmtS(r.fin) + ' del final');
      if (r.desde != null && r.hasta != null) f.push('✂️ Usar solo de ' + fmtT(r.desde) + ' a ' + fmtT(r.hasta));
      else if (r.desde != null) f.push('✂️ Empezar en ' + fmtT(r.desde));
      else if (r.hasta != null) f.push('✂️ Acabar en ' + fmtT(r.hasta));
      if (r.maxDuracion) f.push('⏱️ Que dure como mucho ' + fmtS(r.maxDuracion));
    }
    for (const [a, b] of tramos || []) f.push('✂️ Quitar el trozo de ' + fmtT(a) + ' a ' + fmtT(b));
    return f;
  }

  function describirCambios(c) {
    const f = frasesRecorte(c.recorte, c.quitarTramos);
    if (c.silencios === true) f.push('🔇 Quitar silencios y pausas');
    if (c.silencios === false) f.push('🔇 Dejar los silencios');
    if (c.subtitulos === true) f.push('💬 Subtítulos automáticos');
    if (c.subtitulos === false) f.push('💬 Sin subtítulos');
    if (c.idioma) f.push('🗣️ Subtítulos en ' + NOMBRE_IDIOMA[c.idioma]);
    if (c.formato) f.push('📐 ' + FORM[c.formato]);
    if (c.encuadre) f.push('🖼️ Encuadre: ' + ENC[c.encuadre]);
    if (c.velocidad != null) f.push('⏩ Velocidad x' + String(c.velocidad).replace('.', ','));
    if (c.volumen === true) f.push('🔊 Igualar el volumen');
    if (c.volumen === false) f.push('🔊 No tocar el volumen');
    if (c.ruido) f.push('🎧 Quitar ruido de fondo');
    if (c.sinAudio) f.push('🔈 Sin sonido');
    if (c.titulo) f.push('🏷️ Título: «' + c.titulo + '»');
    if (c.texto) f.push('📝 Texto: «' + (c.texto.length > 60 ? c.texto.slice(0, 57) + '…' : c.texto) + '»');
    if (c.hashtags && c.hashtags.length) f.push('#️⃣ ' + c.hashtags.join(' '));
    if (c.youtube) {
      if (c.youtube.activo === false) f.push('▶️ No subir a YouTube');
      else if (c.youtube.privacidad) f.push('▶️ YouTube: ' + PRIV[c.youtube.privacidad]);
      else if (c.youtube.activo) f.push('▶️ Subir a YouTube');
    }
    if (c.instagram) {
      if (c.instagram.activo === false) f.push('📸 No subir a Instagram');
      else if (c.instagram.modo === 'preparar') f.push('📸 Instagram: te lo dejo preparado para que lo publiques tú');
      else if (c.instagram.modo === 'publicar') f.push('📸 Instagram: publicarlo directamente');
      else if (c.instagram.activo) f.push('📸 Subir a Instagram');
    }
    return f;
  }

  function describirPlan(plan) {
    const p = normalizarPlan(plan);
    const f = frasesRecorte(p.recorte, p.quitarTramos);
    if (p.silencios) f.push('🔇 Quitar silencios y pausas');
    if (p.subtitulos) f.push('💬 Subtítulos automáticos' + (p.idioma !== 'es' ? ' (' + NOMBRE_IDIOMA[p.idioma] + ')' : ''));
    f.push('📐 ' + FORM[p.formato] + (p.formato !== 'original' ? ' · ' + ENC[p.encuadre] : ''));
    if (p.velocidad !== 1) f.push('⏩ Velocidad x' + String(p.velocidad).replace('.', ','));
    if (p.sinAudio) f.push('🔈 Sin sonido');
    else {
      if (p.volumen) f.push('🔊 Igualar el volumen');
      if (p.ruido) f.push('🎧 Quitar ruido de fondo');
    }
    if (p.youtube.activo) f.push('▶️ YouTube: ' + PRIV[p.youtube.privacidad]);
    if (p.instagram.activo) f.push(p.instagram.modo === 'preparar' ? '📸 Instagram: te lo dejo preparado' : '📸 Instagram: publicar directamente');
    if (p.hashtags.length && (p.youtube.activo || p.instagram.activo)) f.push('#️⃣ ' + p.hashtags.join(' '));
    return f;
  }

  /* Texto final del post: texto + hashtags (Instagram: máx. 2200 caracteres y 30 hashtags) */
  function textoPost(plan, max) {
    const p = normalizarPlan(plan);
    const tags = p.hashtags.join(' ');
    let base = p.texto || '';
    const lim = (max || 2200) - (tags ? tags.length + 2 : 0);
    if (base.length > lim) base = base.slice(0, Math.max(0, lim - 1)).trimEnd() + '…';
    return [base, tags].filter(Boolean).join('\n\n');
  }

  return { PLAN_DEFECTO, parseIndicaciones, aplicar, normalizarPlan, describirPlan, describirCambios, textoPost, _interno: { normal, tiempos, clausulas, numerosEnPalabras, fmtT } };
});
