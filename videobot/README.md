# VideoBot

Herramienta personal (aparte de Quico, solo en español): un vídeo en bruto + indicaciones
escritas → edición automática (por defecto en «formato museo») → YouTube (privado por
defecto), Instagram (publicar o dejar preparado) y TikTok (borrador en su bandeja o
preparado). También trae reels de su Instagram para llevarlos tal cual a YouTube y TikTok.
Montaje paso a paso para la dueña: [GUIA.md](GUIA.md).

## Cómo funciona

```
Móvil ── App.html (Apps Script, «Solo yo») ──► Drive VideoBot/Originales  (subida por trozos)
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
  `describirPlan`, `textoPost`). Lo usan el móvil y el robot. Tras cambiarlo:
  `node videobot/scripts/montar.js` (lo copia dentro de `App.html`).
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

Variables para pruebas: `VB_BASE_GOOGLE`, `VB_BASE_IG`, `VB_BASE_TIKTOK`, `VB_EXPONER=local`,
`VB_IG_ESPERA`, `VB_TT_ESPERA`, `VB_TRANSCRIPCION=archivo.json` (palabras inventadas en vez
de Whisper), `VB_SIN_DESCARGAS=1` (sin bajar tipografías), `VB_DEPURAR=1` (ver lo que dice
el robot), `VB_CAPTURAS=carpeta` (capturas de la pantalla).
En el robot: `VB_MODELO` (Whisper, por defecto `small`), `VB_PYTHON`, `VB_FUENTES`, `CLOUDFLARED`.
