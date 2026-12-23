# Quico

Compañera diaria para personas adultas con TDAH (sobre todo mujeres): «Mi día», rutinas guiadas con voz, clases, calendario y regla, botiquín emocional, comida, ejercicio. La dueña del proyecto no es técnica: háblale en español, claro y sin jerga, y enséñale resultados (enlaces, capturas), no código.

## Cómo está montado
- **Sin compilación**: HTML + JavaScript a mano. `index.html` es la pantalla de inicio; cada apartado es una página de `modules/*.html` que se abre dentro de ella. Lo compartido está en `shared/*.js` (`QCAL`, `QCLASES`, `QDIA`, `QPUSH`, cuenta…).
- **Datos**: en el móvil (`localStorage`, claves `cris_*`). La cuenta (email y contraseña) sincroniza cifrado: el servidor solo guarda paquetes ilegibles.
- **Publicación**: GitHub Pages desde `main` → https://crismistral.github.io/Crisapk/ (unos segundos tras el merge).
- **Sus audios de meditación** (grabaciones suyas o de otras personas): nunca en el repositorio. Van cifrados (AES-GCM) en el almacén de `api/sync`, troceados; la llave solo está en el enlace `#audios=<índice>.<llave>` que se le da en el chat (se guarda en `cris_medaudio_v1` y viaja cifrada con la cuenta). Meditación → «Tus audios» los descifra y los guarda en el aparato para escucharlos sin conexión.
- **Servidor** (Netlify, `netlify/functions/`): `fantastic-arithmetic-ef000d.netlify.app/api/*` → sync, avisos push y lector de calendarios (`ical`). Desde GitHub Pages la app llama ahí; se despliega solo desde el repositorio.
- **Service worker** (`service-worker.js`): red primero para HTML y JS; guarda copia para usar sin conexión.

## Reglas
- **Privacidad: el repositorio es PÚBLICO.** Nunca subas datos de la persona: enlaces de su calendario, su horario, su email, días de regla, enlaces `#clases=` / `#calendario=` con datos. Tampoco en mensajes de commit, PR ni comentarios. Esos datos van solo en enlaces que se le dan a ella en el chat. Las pruebas usan datos inventados.
  - Vigilancia automática: hooks de git en `tools/githooks` (se activan solos al empezar la sesión con `core.hooksPath`) que revisan lo que entra en cada commit y su mensaje, y un hook de Claude Code que revisa lo que va a GitHub e impide saltarse los de git (`--no-verify`). Detectan patrones (enlaces de calendario, enlaces de configuración y de sus audios, emails, claves, `.ics`, copias de Quico), no un horario escrito a mano ni una lista de fechas: eso sigue siendo cosa tuya.
  - Falso positivo: pregunta a la persona antes de usar `PRIVACIDAD_REVISADA=1`.
- **Versiones**: si cambias un `shared/X.js`, su `?v=` tiene que subir en TODAS las páginas que lo cargan, y `CACHE_NAME` en `service-worker.js` en cada cambio de la app. Lo hace solo `node tools/subir-versiones.cjs` (repetirlo no vuelve a subir; `--mirar` para ver qué cambiaría); `npm test -- versiones` lo comprueba.
- **Tres idiomas**: todo texto visible va en `es`, `en` y `fr` (diccionario `UI` o `I18N` de cada página; las meditaciones en `MED_L`). Francés con «tu»; femenino para la usuaria donde haga falta.
- **Pensado para TDAH**: poco texto, una cosa cada vez, botones grandes, nada entra solo en «Mi día» sin que ella lo elija, avisos amables. Pantalla encendida (wake lock) en lo que habla o cuenta tiempo, y temporizadores por reloj (`Date.now()`), no por «tics».
- **Textos con derechos** (libros, PDFs, fotos de páginas que ella comparta): se usan las ideas, con palabras propias; nunca copiados.
- **Git**: trabaja en la rama de la sesión; commits y PR en español, con las líneas de atribución que indiquen las instrucciones de la sesión (y ninguna otra mención al modelo).

## Probar
- `npm test` — todas (levanta su propio servidor; usa Playwright, que en el contenedor de Claude Code ya está; fuera: `npm i --no-save playwright && npx playwright install chromium`). `npm test -- regla clases` para solo algunas; `VERBOSE=1` para ver detalles.
- Pruebas en `tests/`: `humo` (pulsa todos los botones de cada pantalla), `versiones`, `subir-versiones`, `idiomas`, `regla`, `calendario`, `clases`, `meditaciones`, `noche`, `alarma`, `ejercicio`, `sync`, `audios`, `fecha`, `version`, `tiempo`, `historial`, `menu`, `atajos`, `privacidad`, `videobot`. Datos de prueba inventados, nunca los suyos.
- Para mirarla a mano: el servidor local arranca solo al empezar la sesión en `http://localhost:8765/` (si no: `node tools/servidor.cjs --fondo`).
- Revisión antes de publicar algo que no sea trivial: el agente `revisor-quico` (lista de comprobación del proyecto; solo lee y prueba).

## VideoBot (`videobot/`)
Herramienta personal aparte de Quico, **solo en español** (la regla de tres idiomas no se aplica): vídeo en bruto + indicaciones desde el móvil → edición con FFmpeg en GitHub Actions (`.github/workflows/videobot.yml`, tiene que estar en `main`), por defecto en su «formato museo» (`worker/museo.py`) → YouTube, TikTok (borrador) e Instagram. Instagram es opcional (publicar pide una cuenta profesional): sin conectar, se lo deja listo y lo comparte desde la app con «📲 Llevar a Instagram»; conectado, publica solo y lleva sus reels a YouTube y TikTok. La pantalla y los datos viven en su Google Apps Script (`videobot/apps-script/`, se copia a mano: `videobot/GUIA.md`). Ella lo usa desde la app instalable `videobot/app/` (Netlify la publica desde `main` en `/videobot/app/`), que habla con su Google con una llave propia (`VIDEOBOT_APP`). Detalles en `videobot/README.md`.
- Los registros de Actions son públicos: el robot nunca escribe títulos, textos, enlaces ni llaves.
- Si cambias `videobot/shared/*.js` o `videobot/apps-script/App.html`: `node videobot/scripts/montar.js` (copia `shared/` en `App.html` y genera `videobot/app/index.html`, que no se edita a mano). Pruebas: `npm test -- videobot`.
- El código y el enlace para conectar la app llevan su llave: solo se enseñan en su pantalla de Google, nunca en el chat, el repositorio ni un servicio de fuera (por eso el QR se hace a mano).
- Si cambias `videobot/apps-script/*`, dile qué archivos volver a pegar y que haga «Nueva versión» en sus dos implementaciones.

## Publicar
Usa la habilidad `/publicar`: versiones → pruebas → (revisor) → commit → PR → merge → rama al día → espera a GitHub Pages → comprueba la web publicada (`node tools/comprobar-en-vivo.cjs`).
