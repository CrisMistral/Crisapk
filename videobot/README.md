# VideoBot

Herramienta personal (aparte de Quico, solo en español): un vídeo en bruto + indicaciones
escritas → edición automática (por defecto en «formato museo») → YouTube (privado por
defecto), Instagram (preparado para que lo publique ella o, si lo conecta, publicado) y
TikTok (borrador en su bandeja o preparado). Con Instagram conectado, también trae sus reels
para llevarlos tal cual a YouTube y TikTok.
Se usa desde una app instalable (`app/`, servida por Netlify) o desde la pantalla de su
Google. Montaje paso a paso para la dueña: [GUIA.md](GUIA.md).

## Cómo funciona

```
App del móvil (app/, Netlify) ── doPost sellado con VIDEOBOT_APP ──┐
Móvil/PC ── App.html (Apps Script, «Solo yo») ─────────────────────┤
                    ├──► Drive VideoBot/Originales  (subida por trozos)
                    │ enviar(): trabajo en PropertiesService
                    └──► GitHub API: workflow_dispatch {trabajo, sello}
                                         │
GitHub Actions (.github/workflows/videobot.yml) ── worker/run.js
    │ doPost al 2.º despliegue («Cualquier usuario»), todo sellado con VIDEOBOT_KEY:
    │   trabajo → plan + token de Google + token de Instagram; progreso → estado
    ├─ Drive (o Instagram, si es un reel suyo): baja el original
    ├─ faster-whisper: cada palabra con su momento → cortes (fuera pausas, «eh», tropiezos)
    ├─ formato museo: museo.py (Pillow) dibuja pared, marco, cartelitas, capítulos, música,
    │  portada y miniatura; FFmpeg lo monta (−14 LUFS) · si falla: edición normal
    ├─ FFmpeg (normal): recortes, silencios, velocidad, formato, HDR→SDR, volumen, subtítulos
    ├─ Drive VideoBot/Listos: editado + .srt + portada
    ├─ YouTube: subida reanudable, capítulos en la descripción, miniatura; ≥ 3 min → versión horizontal
    ├─ Instagram: Reel por URL (servidor local + túnel de Cloudflare) o «preparado»
    └─ TikTok: Content Posting API, subida a la bandeja («borrador») o «preparado»
```

- `shared/indicaciones.js` — español → plan (`parseIndicaciones`, `normalizarPlan`,
  `describirPlan`, `textoPost`). Lo usan el móvil y el robot.
- `shared/sello-web.js` (el sello con WebCrypto, para la app) y `shared/qr.js` (código QR
  hecho a mano: la llave no sale a ningún servicio).
- Tras cambiar algo de `shared/` o `App.html`: `node videobot/scripts/montar.js` (copia
  `shared/` dentro de `App.html` y genera `app/index.html`).
- `app/` — la app instalable (PWA): `index.html` (generado: no se edita), `manifest.webmanifest`,
  `sw.js` (red primero; sin conexión, la copia; nunca guarda lo que va a Google) e iconos.
  Netlify la publica desde `main` en `/videobot/app/`.
- `apps-script/` — `Codigo.gs` (pantalla, trabajos, API del robot, tarea diaria),
  `App.html` (pantalla), `appsscript.json` (permisos y servicios). Se copian a mano.
- `worker/` — `run.js` (pasos), `museo.py` (dibujos y música del formato museo) y `lib/`
  (`video.js` FFmpeg, `cortes.js` cortes por palabras, `museo.js` montaje del museo,
  `subtitulos.js` + `transcribir.py`, `google.js`, `instagram.js`, `tiktok.js`, `tunel.js`,
  `red.js`, `api.js`, `sello.js`).
- TikTok: las apps sin revisar solo publican en privado y TikTok no revisa herramientas
  personales, así que se usa la subida a la bandeja (`video.upload`, sandbox con ella como
  usuaria de prueba). OAuth con `state` de un solo uso; la vuelta llega al 2.º despliegue
  (`doGet`). Máximo 5 borradores pendientes en 24 h.

## La app del móvil

- Es la misma pantalla (`App.html`) con `window.VB_APP = true`: en vez de `google.script.run`,
  cada llamada es un `POST` de texto plano (sin pregunta CORS previa, sin cookies) al 2.º
  despliegue con `{a: sello}`; Google contesta con una redirección a `googleusercontent` con
  `Access-Control-Allow-Origin: *`, y la respuesta también va sellada.
- Llave propia, `VIDEOBOT_APP` (no la del robot, y nunca en GitHub): mensaje
  `{fn, args, t, n}` con hora (±10 min) y un número de un solo uso (`CacheService`, 30 min).
  Solo las funciones de `funcionesApp_()`; dentro, `soyYo_()` vale «sí» mientras dura esa
  petición. La app nunca recibe la llave del robot ni su propio código (`resumenAjustes_()`
  los quita), así que `nuevaLlaveApp()` (solo desde la pantalla de Google) la deja fuera del
  todo.
- Respuestas: `{a}` sellada; con `z: 1` en el mensaje (si el navegador tiene
  `DecompressionStream`), comprimida con gzip antes de sellar (`{a, z: 1}`): la lista entera
  cada pocos segundos pesa mucho menos. `{motivo: 'llave'}` (sin sellar) solo si no hay
  llave o el sello no cuadra; si Google falla un momento, `{motivo: 'ocupado'}` (con
  `hecho: true` si lo pedido ya se hizo y solo falló la respuesta: la app dice que mire «Mis
  vídeos» antes de repetirlo).
- La app no borra su conexión por un «llave»: enseña «Conecta la app» y la conserva hasta
  que llega un código nuevo que tu Google acepta (lo prueba con `inicio` antes de
  guardarlo; si falla por falta de red, lo deja en el recuadro para «Conectar» luego). Si el
  código es de otra dirección, pregunta antes de cambiar. También atiende un código que llega
  con la app ya abierta (`hashchange`).
- Conexión: `v1.<despliegue>.<llave>` (o `v2.<dirección en base64url>.<llave>` para
  direcciones de Workspace), en el enlace `…/videobot/app/#c=<código>` del QR de ⚙️. El
  fragmento no llega a ningún servidor y la app lo borra de la dirección nada más leerlo;
  queda en `localStorage` (`vb_conexion_v1`). En iPhone, la app de la pantalla de inicio no
  comparte almacenamiento con Safari: «Copiar el código» → «Pegar el código».

## Instagram, opcional

Instagram solo deja publicar (y leer los reels) con una cuenta profesional, así que es
opcional: sin `INSTAGRAM_TOKEN`, todo funciona igual y Instagram va «preparado».
- `enviar()` cambia `instagram.modo` a `'preparar'` si no hay llave (aunque el texto diga
  «publícalo»), y el robot, sin llave, lo deja «preparado» sin error (vídeos de antes y
  «Reintentar»). `comprobar()` lo da por bueno (`ok: null`, «no hace falta»). En la
  pantalla, «Dónde» enseña «Te lo dejo listo» sin los botones de publicar, y no sale «Traer
  un vídeo de tu Instagram».
- **📲 Llevar a Instagram** (en «Mis vídeos», solo en la app y si `navigator.canShare`
  acepta vídeos): el primer toque copia el texto y baja el vídeo de Drive (`permisoSubida`
  da el permiso de su Google; `files/<id>?alt=media`, por partes y con avance, con la
  pantalla encendida); el segundo abre el menú de compartir del móvil
  (`navigator.share({files})`, que solo se abre justo al tocar). Un solo vídeo en memoria.
  Si algo falla, queda «💾 Abrir en Drive».
- Chrome no comparte archivos de más de 50 MiB: si el editado pasa de 45 MB y algo va
  «preparado», el robot sube además una copia ligera (`V.aligerar`, «(para compartir)»,
  `resultados.compartir`; los largos, a 720p). La app comparte esa copia, o el editado si es
  pequeño (`info.mb`); si no hay ninguna, dice que es demasiado grande y queda Drive. La
  copia va a la papelera a los 7 días (`tareaDiaria`) o al quitar el vídeo de la lista.
- Para conectarlo algún día: «Paso extra · Instagram» en la guía.

## Seguridad

- **Sello**: HMAC-SHA256 en modo contador + encrypt-then-MAC con claves derivadas de
  `VIDEOBOT_KEY` (la crea el Apps Script; se copia al secreto de GitHub). Las órdenes y las
  respuestas viajan selladas y con hora (±10 min); el robot comprueba el número de trabajo.
- **Registros públicos** (el repositorio lo es): el robot solo escribe pasos y números; oculta
  llaves y tokens con `::add-mask::` y `limpio()`, y nunca imprime la salida de FFmpeg.
- **La llave en el robot**: el workflow la deja en un archivo (`VB_LLAVE_ARCHIVO`) que el
  robot borra nada más leerlo, y la quita del entorno: FFmpeg, Python y el túnel no la ven.
  Las llaves de Google y TikTok solo se dan a un robot cuyo trabajo está «procesando».
- **Lo que se descarga**, con versión fija: Python con `worker/requisitos.txt` (solo paquetes
  compilados, `--only-binary=:all:`) y el túnel `cloudflared` del repositorio de paquetes de
  Cloudflare, comprobando su SHA-256 (`lib/tunel.js`).
- **Un robot por vídeo** (`concurrency` en el workflow); los avisos de progreso llevan hora y
  uno viejo no pisa a uno nuevo; en los pasos largos el robot manda un latido cada minuto.
- **Tokens** de GitHub, Instagram y TikTok: en las propiedades del script, nunca en el
  repositorio. Instagram y TikTok se renuevan solos (`tareaDiaria`).
- De los errores de Python (museo) solo se registra el tipo de error: el mensaje podría
  llevar sus textos.
- Drive con `drive.file`: el script solo ve lo que crea él.

## Pruebas

`npm test -- videobot` (o `node --test videobot/test/*.test.js`). Datos inventados.

- `indicaciones` — el lector de frases.
- `apps-script` — `Codigo.gs` en un Apps Script simulado (`apps-script-simulado.js`).
- `cortes` — cortes por palabras y reparto de capítulos y cartelitas del museo.
- `robot` — el robot entero contra un Google, un Instagram y un TikTok de mentira (necesita
  FFmpeg; el museo, también Pillow y NumPy).
- `pantalla` — `App.html` en Chromium tamaño móvil (necesita Playwright).
- `app-canal` — la puerta de la app en `Codigo.gs`: sello, funciones permitidas, repeticiones,
  hora y cambio de llave.
- `app` — la app (`app/`) en Chromium contra un Google simulado que contesta con
  redirección y CORS como el de verdad: conectar, instalar, enviar, sin conexión, iPhone.
- `qr` — el código QR, leído con un lector independiente escrito en la prueba y comparado con
  dos códigos de referencia de otro generador.

Variables para pruebas: `VB_BASE_GOOGLE`, `VB_BASE_IG`, `VB_BASE_TIKTOK`, `VB_EXPONER=local`,
`VB_IG_ESPERA`, `VB_TT_ESPERA`, `VB_TRANSCRIPCION=archivo.json` (palabras inventadas en vez
de Whisper), `VB_SIN_DESCARGAS=1` (sin bajar tipografías), `VB_DEPURAR=1` (ver lo que dice
el robot), `VB_CAPTURAS=carpeta` (capturas de la pantalla).
En el robot: `VB_MODELO` (Whisper, por defecto `small`), `VB_PYTHON`, `VB_FUENTES`, `CLOUDFLARED`.
