# VideoBot

Herramienta personal (aparte de Quico, solo en español): un vídeo en bruto + indicaciones
escritas → edición automática → YouTube (privado por defecto) e Instagram (publicar o dejar
preparado). Montaje paso a paso para la dueña: [GUIA.md](GUIA.md).

## Cómo funciona

```
Móvil ── App.html (Apps Script, «Solo yo») ──► Drive VideoBot/Originales  (subida por trozos)
                    │ enviar(): trabajo en PropertiesService
                    └──► GitHub API: workflow_dispatch {trabajo, sello}
                                         │
GitHub Actions (.github/workflows/videobot.yml) ── worker/run.js
    │ doPost al 2.º despliegue («Cualquier usuario»), todo sellado con VIDEOBOT_KEY:
    │   trabajo → plan + token de Google + token de Instagram; progreso → estado
    ├─ Drive: baja el original
    ├─ FFmpeg: recortes, silencios, velocidad, formato, HDR→SDR, volumen, subtítulos (faster-whisper)
    ├─ Drive VideoBot/Listos: editado + .srt
    ├─ YouTube: subida reanudable (privacidad del plan)
    └─ Instagram: Reel por URL (servidor local + túnel de Cloudflare) o «preparado»
```

- `shared/indicaciones.js` — español → plan (`parseIndicaciones`, `normalizarPlan`,
  `describirPlan`, `textoPost`). Lo usan el móvil y el robot. Tras cambiarlo:
  `node videobot/scripts/montar.js` (lo copia dentro de `App.html`).
- `apps-script/` — `Codigo.gs` (pantalla, trabajos, API del robot, tarea diaria),
  `App.html` (pantalla), `appsscript.json` (permisos y servicios). Se copian a mano.
- `worker/` — `run.js` (pasos) y `lib/` (`video.js` FFmpeg, `subtitulos.js` +
  `transcribir.py`, `google.js`, `instagram.js`, `tunel.js`, `red.js`, `api.js`, `sello.js`).

## Seguridad

- **Sello**: HMAC-SHA256 en modo contador + encrypt-then-MAC con claves derivadas de
  `VIDEOBOT_KEY` (la crea el Apps Script; se copia al secreto de GitHub). Las órdenes y las
  respuestas viajan selladas y con hora (±10 min); el robot comprueba el número de trabajo.
- **Registros públicos** (el repositorio lo es): el robot solo escribe pasos y números; oculta
  llaves y tokens con `::add-mask::` y `limpio()`, y nunca imprime la salida de FFmpeg.
- **Tokens** de GitHub e Instagram: en las propiedades del script, nunca en el repositorio.
  Instagram se renueva solo cada pocos días (`tareaDiaria`).
- Drive con `drive.file`: el script solo ve lo que crea él.

## Pruebas

`npm test -- videobot` (o `node --test videobot/test/*.test.js`). Datos inventados.

- `indicaciones` — el lector de frases.
- `apps-script` — `Codigo.gs` en un Apps Script simulado (`apps-script-simulado.js`).
- `robot` — el robot entero contra un Google y un Instagram de mentira (necesita FFmpeg).
- `pantalla` — `App.html` en Chromium tamaño móvil (necesita Playwright).

Variables para pruebas: `VB_BASE_GOOGLE`, `VB_BASE_IG`, `VB_EXPONER=local`, `VB_IG_ESPERA`,
`VB_DEPURAR=1` (ver lo que dice el robot), `VB_CAPTURAS=carpeta` (capturas de la pantalla).
En el robot: `VB_MODELO` (Whisper, por defecto `small`), `VB_PYTHON`, `CLOUDFLARED`.
