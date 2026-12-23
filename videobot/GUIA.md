# 🎬 VideoBot — guía para montarlo

**Qué hace:** desde el móvil eliges un vídeo en bruto, escribes lo que quieras
(«título: …», «cartela: …») y le das a **Enviar**. Un robot lo edita en tu **formato museo**
(marco dorado, pared pastel, cartelita, subtítulos en caja granate, música, y sin pausas
ni «eh») y:

- **YouTube** → lo sube en privado, para que lo termines tú en YouTube Studio (con su miniatura).
- **Instagram** → te lo deja listo: en la app, **📲 Llevar a Instagram**, pegas el texto y
  publicas. (Si algún día quieres que lo publique solo: «Paso extra · Instagram».)
- **TikTok** (si quieres) → te llega a tu TikTok como borrador: lo abres y le das a «Publicar».

Es gratis. El ordenador solo hace falta **una vez**, para montarlo (unos 30 minutos).
Después, todo desde el móvil, con **la app de VideoBot** (se instala sin tienda, con su
icono, y se actualiza sola).

> **Antes de empezar**
> - Usa siempre **la misma cuenta de Google**: la de tu canal de YouTube.
> - Nadie te va a pedir contraseñas. Las «llaves» que crees aquí no se las des a nadie.
> - Ten a mano una nota (en el ordenador) para pegar las llaves un momento. Al final la borras.

---

## Paso 1 · Tu canal de YouTube (móvil)

1. Abre YouTube → tu foto (arriba o abajo a la derecha).
2. Comprueba que es **tu cuenta de Google de siempre** (la de esta guía).
3. Si pone **Crear un canal**, créalo. Si pone **Ver tu canal**, ya está.
4. (Recomendado) En el navegador, entra en `youtube.com/verify` y verifica con tu teléfono:
   así puedes subir vídeos de más de 15 minutos y VideoBot les puede poner la miniatura.

## Paso 2 · La llave de GitHub (ordenador)

1. Entra en **github.com** con tu cuenta (la del proyecto).
2. Tu foto (arriba a la derecha) → **Settings**.
3. Abajo del todo, a la izquierda: **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**.
4. **Token name:** VideoBot. **Expiration:** la fecha más lejana que te deje.
5. **Repository access:** **Only select repositories** → elige **Crisapk**.
6. **Permissions** → **Actions** → **Read and write**.
7. **Generate token** → copia la llave (empieza por `github_pat_`) → pégala en tu nota
   (al lado: «GitHub»).

## Paso 3 · Instalar VideoBot en tu Google (ordenador)

1. Entra en **script.google.com** con tu cuenta de Google.
   (Si en ese navegador tienes varias cuentas, mejor en una ventana de incógnito con solo esa.)
2. **Nuevo proyecto**. Arriba, donde pone «Proyecto sin título», escribe **VideoBot**.
3. A la izquierda, **⚙️ Configuración del proyecto** → marca
   **Mostrar el archivo de manifiesto «appsscript.json» en el editor**.
4. Vuelve al **Editor** (el icono `< >`). Vas a copiar 3 archivos de este proyecto.
   En cada uno, en GitHub, el botón **Copy raw file** (dos cuadraditos, arriba a la derecha)
   lo copia entero:
   - **Código.gs** → borra lo que tiene → pega [apps-script/Codigo.gs](apps-script/Codigo.gs).
   - **+** (junto a «Archivos») → **HTML** → nombre: **App** → borra lo que tiene →
     pega [apps-script/App.html](apps-script/App.html).
   - **appsscript.json** → borra lo que tiene → pega [apps-script/appsscript.json](apps-script/appsscript.json).
   - Guarda (💾 o Ctrl+S).
5. Arriba a la derecha: **Implementar** → **Nueva implementación** → ⚙️ (junto a
   «Seleccionar tipo») → **Aplicación web**.
   - Descripción: **pantalla**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Solo yo**
   - **Implementar**
6. Te pedirá permiso: **Autorizar acceso** → tu cuenta → sale «Google no ha verificado esta
   aplicación». Es normal: es tu propia herramienta → **Configuración avanzada** →
   **Ir a VideoBot (no seguro)** → si hay casillas, **Seleccionar todo** → **Continuar**.
7. Copia la dirección de **Aplicación web** (acaba en `/exec`) → pégala en tu nota
   (al lado: «PANTALLA»). Ábrela en otra pestaña: verás VideoBot.
8. Vuelve al editor: **Implementar** → **Nueva implementación** → **Aplicación web**.
   - Descripción: **robot**
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario** (así el robot y la app del móvil pueden
     hablar con tu Google; sin sus llaves secretas nadie entiende nada)
   - **Implementar** → copia esta segunda dirección.
9. En la pestaña de VideoBot (⚙️), pega:
   - **Dirección del robot** → la segunda dirección (la del paso 8).
   - **Llave de GitHub** → la del paso 2.
   - **Repositorio** → déjalo como viene.
   - **💾 Guardar y comprobar**.
10. En VideoBot, **📋 Copiar la llave** (tu llave secreta). Luego, en GitHub, abre el
    proyecto **Crisapk** → **Settings** → **Secrets and variables** → **Actions** →
    **New repository secret**:
    - Name: `VIDEOBOT_KEY`
    - Secret: pega la llave → **Add secret**.
11. Vuelve a VideoBot → **🔄 Comprobar**. Tienen que salir en ✅ **Google y YouTube**,
    **GitHub** y **Robot ⇄ tu Google**. Instagram y TikTok, si no los has conectado,
    salen en ℹ️: está bien.
12. Borra la nota con las llaves (menos la dirección de la PANTALLA).

## Paso 4 · La app en tu móvil

1. En el ordenador, en VideoBot → ⚙️ → **📲 VideoBot en tu móvil** → **Mostrar el código**.
2. En el móvil, abre la **cámara**, apunta al código y toca el enlace que sale.
   Se abre VideoBot, ya conectado a tu Google.
3. Instálala:
   - **Android:** toca **📲 Instalar VideoBot** (si no sale: ⋮ → **Instalar aplicación**).
   - **iPhone:** sigue los 3 pasos que salen arriba: **📋 Copiar el código** →
     **Compartir** ⬆️ (o **⋯** → **Compartir**) → **Añadir a pantalla de inicio** → abre
     VideoBot desde la pantalla de inicio → **📋 Pegar el código**.
     (En iPhone, la app y Safari no comparten nada: por eso se copia y se pega.)
4. Ya la tienes con su icono, como las demás apps.

> El código es como una llave: no lo enseñes ni lo mandes a nadie. Si alguien lo ha visto:
> ⚙️ → **🔄 Desconectar los móviles conectados**, y escanea el nuevo.

## Paso 5 · La primera prueba

1. Graba un vídeo de unos 10 segundos hablando, con alguna pausa.
2. Abre la app **VideoBot** → **➕ Nuevo** → **🎬 Elegir vídeo**.
3. Escribe: `quita los silencios y ponle subtítulos`.
4. En **Dónde**: YouTube **🔒 Privado** (así la prueba no la ve nadie).
5. **🚀 Enviar** → espera a que suba → **📋 Mis vídeos**.
6. En unos minutos sale **✅ Listo** → **Terminar en YouTube Studio**.
7. (Si quieres) **📲 Llevar a Instagram** → espera a que se prepare, sin salir de la app →
   **📤 Compartir en Instagram** → elige Instagram. Con ver que llega, basta: la prueba no
   hace falta publicarla.

¡Ya está! 🎉

## Paso extra · TikTok (si quieres, ordenador)

Sin este paso, VideoBot te deja los vídeos **listos para subirlos tú** a TikTok (el vídeo
y el texto para copiar). Con él, te llegan **a tu TikTok como borrador**: la app te avisa,
lo abres, pegas el texto y **Publicar**.

> TikTok no deja publicar solas a las herramientas personales; el borrador es lo más
> automático que permite sin poner en riesgo tu cuenta.

1. En VideoBot → ⚙️ → **🎵 TikTok (si quieres)** → **📋 Copiar la dirección** → pégala en
   tu nota (al lado: «TIKTOK»).
2. Entra en **developers.tiktok.com** con tu cuenta de TikTok → **Manage apps** →
   **Connect an app** (si pregunta, cuenta **individual**). Nombre: **VideoBot**.
3. Arriba, cambia a **Sandbox** → **Create Sandbox** → nombre: **VideoBot**.
   (La sandbox es para usarla solo tú: no hace falta que TikTok la revise.)
4. Dentro de la sandbox: **Add products** → **Login Kit** y **Content Posting API**.
5. En **Login Kit** → **Redirect URI** → **Web** → pega la dirección de tu nota.
6. En **Target users** → **Add account** → entra con tu TikTok.
7. Copia **Client key** y **Client secret** (los de la sandbox) → en VideoBot ⚙️ →
   **🎵 TikTok (si quieres)** → pégalos → **💾 Guardar y comprobar**.
8. Aparece **🎵 Conectar TikTok** → **🔗 Conectar TikTok** → **Abrir TikTok ➜** → acepta.
9. Vuelve a VideoBot → **🔄 Comprobar**: tiene que salir 🎵 TikTok en ✅.

TikTok cambia sus menús a menudo: si algo no está donde dice, no pasa nada, VideoBot
sigue dejándotelo preparado. La conexión dura un año; VideoBot te avisa antes de que caduque.

## Paso extra · Instagram automático (si algún día quieres)

Sin este paso, VideoBot te deja los vídeos de Instagram **listos** y los publicas tú desde la
app (**📲 Llevar a Instagram**). Con él, los publica solo, y puedes traer tus reels de
Instagram a YouTube y a TikTok (**📲 Traer un vídeo de tu Instagram**).

> Instagram solo deja publicar a las apps en cuentas **profesionales**. Es gratis y puedes
> volver a cuenta personal cuando quieras. Ojo: una cuenta profesional no puede ser privada.

**A · Instagram profesional (móvil)**

1. Abre Instagram → tu perfil (abajo a la derecha).
2. Arriba a la derecha: **☰**.
3. **Tipo de cuenta y herramientas** → **Cambiar a cuenta profesional** → **Creador**.
4. ¿No lo encuentras? Busca «profesional» en el buscador de ese menú.
   Si ya ves **Panel profesional** en tu perfil, este paso ya está hecho.

**B · Permiso para publicar (ordenador)**

1. Entra en **developers.facebook.com** con tu Facebook (Meta lo pide para esto;
   si te pide registrarte como desarrolladora o desarrollador, acepta: es gratis).
2. Arriba: **Mis apps** → **Crear app**.
3. Nombre: **VideoBot** → Siguiente.
4. Caso de uso: **Administrar mensajes y contenido en Instagram** → Siguiente.
5. Si pregunta por un portfolio empresarial: **todavía no** → Siguiente → **Crear app**.
6. Dentro de la app: **Casos de uso** → **Personalizar** (en el de Instagram) →
   **Configuración de la API con inicio de sesión de Instagram**.
7. En **Generar identificadores de acceso**: **Añadir cuenta** → entra con tu Instagram → acepta.
   - Si te dice que tu cuenta no es «evaluadora»: en la app, **Roles de la app** → **Roles** →
     **Añadir personas** → **Evaluador de Instagram** → tu usuario. Luego, en el móvil:
     Instagram → ☰ → **Apps y sitios web** → **Invitaciones de evaluador** → **Aceptar**.
     Y vuelve al punto 7.
8. Junto a tu cuenta: **Generar identificador** → copia la llave larga (la pegas en C).

La app se queda «en desarrollo»: no hace falta publicarla ni que Meta la revise,
porque solo la usas tú.

**C · En VideoBot**

1. ⚙️ → **📸 Instagram automático (si quieres)** → pega la llave → **💾 Guardar y comprobar**.
2. Tiene que salir **📸 Instagram** en ✅.

---

## Cada día

**Abre la app → vídeo → qué quieres → Dónde → 🚀 Enviar.** Puedes cerrar la app en cuanto
termine de subir: el robot sigue solo. En **📋 Mis vídeos** ves cómo va y los enlaces al terminar.
Suele tardar entre 3 y 10 minutos (con subtítulos, algo más).

- **✏️ Otra versión:** el mismo vídeo con otras indicaciones, sin volver a subirlo
  (durante 7 días). Si la anterior ya estaba publicada, la nueva no se publica sola: te la
  deja preparada (y en YouTube, privada) salvo que lo cambies tú.
- **🔁 Reintentar:** si algo ha fallado.
- **📸 Instagram:** en **📋 Mis vídeos**, **📲 Llevar a Instagram** → espera a que se
  prepare, sin salir de la app → **📤 Compartir en Instagram** → elige **Instagram** → pega
  el texto (ya está copiado) → publica. (Si TikTok no está conectado, el botón dice
  «Llevar a Instagram (o TikTok)»: en el menú puedes elegir cualquiera de los dos.)
- **📲 Traer un vídeo de tu Instagram** (con Instagram conectado: «Paso extra · Instagram»):
  eliges uno de tus reels y va a YouTube y a TikTok tal cual (sin volver a editarlo). Los
  que ya mandaste salen con «✓ ya enviado».
- **Dónde** recuerda lo último que elegiste con los botones (lo que escribes vale solo para
  ese vídeo).
- **TikTok:** si lo has conectado, cuando sale «Abre TikTok», mira los avisos de la app: ahí
  está el vídeo. Pega el texto (botón **📋 Copiar el texto**) y **Publicar**. Si no, con
  **📲 Llevar a Instagram (o TikTok)** elige TikTok.

### Qué puedes escribir

| Escribes | Hace |
|---|---|
| *(nada)* | Formato museo: quita pausas, «eh» y palabras repetidas; subtítulos granates; marco, pared, cartelita y música |
| cartela: Nombre / Obra, 1917 | La cartelita de debajo del cuadro (si no pones nada: el título y «Técnica mixta, año») |
| en el 0:35 cartela: Nombre / Obra | Cambia la cartelita en ese momento (puedes poner varias) |
| capítulo: El origen · capítulo en 1:20: Lo que vino | Cartela de capítulo (y capítulos en YouTube) |
| portada: Nadie firma las ideas | La frase de la portada y de la miniatura de YouTube |
| pared rosa · menta · cielo · mostaza · lila | Color de la pared (si no, una distinta cada vez) |
| tic tac · sin música | La música (si no, vals de clavecín; baja sola cuando hablas) |
| en espejo · sin espejo | Dar la vuelta a la imagen |
| sin marco | Edición normal, sin formato museo |
| subtítulos en inglés · sin subtítulos | Subtítulos |
| quita los 3 primeros segundos · quita los últimos 5 segundos | Corta el principio o el final |
| usa solo del 0:12 al 1:05 | Se queda solo con ese trozo |
| corta entre el segundo 10 y el 15 | Quita ese trozo |
| que dure como mucho 60 segundos | Lo corta a esa duración |
| más rápido · a velocidad x2 | Cambia la velocidad |
| en horizontal · cuadrado · déjalo como está | Cambia la forma (por defecto: vertical) |
| fondo negro · recórtalo para que llene la pantalla | Cómo encaja si cambia la forma (por defecto: fondo difuminado) |
| quita el ruido · sin sonido | Sonido |
| solo a YouTube · sin TikTok · en todas partes · no subas nada | Dónde se sube |
| YouTube en público · YouTube oculto | Cómo queda en YouTube |
| Instagram lo publico yo · a TikTok lo subo yo | Te lo deja preparado (vídeo + texto para copiar) |
| Título: Mi mañana · Texto: Hoy os enseño… · #rutina | Título, texto y hashtags |

Mientras escribes, VideoBot te enseña **«Lo que voy a hacer»**. Si algo no lo entiende,
te lo dice. Los botones de **Dónde** mandan sobre lo escrito si los tocas después.

---

## Si algo falla

| Ves | Qué hacer |
|---|---|
| «No se puede abrir el archivo en este momento» | El navegador tiene varias cuentas de Google. Ábrelo donde solo esté la tuya (o en incógnito, entrando con ella). |
| La app: «Esta app se ha desconectado de tu Google» | Se cambió el código (⚙️ → Desconectar los móviles). Vuelve a escanearlo (paso 4). En iPhone, la app te dice cómo: escanear, «Copiar el código» en Safari y «Pegar el código» en la app. |
| La app: «Ese código ya no vale» | Es un código antiguo. En tu Google: ⚙️ → **Mostrar el código**, y escanea el nuevo. |
| La app: «Este código es de otro Google» | Si no sabes de dónde ha salido ese código, toca **Cancelar**. |
| La app: «La hora de tu móvil no coincide con la de Google» | Ajustes del móvil → Fecha y hora → **automática**. |
| La app: «Tu Google tiene un VideoBot antiguo» | Vuelve a pegar `Codigo.gs` y haz **Nueva versión** (abajo, «Cuando haya cambios»). |
| La app: «Sin conexión con tu Google» | Mira que tengas internet (wifi o datos). |
| Android: no sale «📲 Instalar VideoBot» | Ábrela en **Chrome** → ⋮ → **Instalar aplicación** (o **Añadir a pantalla de inicio**). |
| «La llave de GitHub no vale o ha caducado» | Haz otra (paso 2) y pégala en ⚙️. |
| Se queda en «Esperando al robot» más de 10 minutos, o «El robot no ha llegado a empezar» | Casi siempre es la llave secreta: en GitHub, `VIDEOBOT_KEY` tiene que ser la misma que la de ⚙️. Cópiala otra vez (paso 3.10) y **🔁 Reintentar**. |
| «La llave de Instagram ha caducado» | Genera otra («Paso extra · Instagram», B.8) y pégala en ⚙️. |
| YouTube: «límite de subidas» | Al día siguiente: **🔁 Reintentar**. |
| YouTube no deja vídeos de más de 15 minutos | Verifica tu cuenta: `youtube.com/verify`. |
| Instagram no lo publica | Te lo deja listo: **📲 Llevar a Instagram** (o **💾 Abrir en Drive**) y **📋 Copiar el texto**. Instagram acepta de 3 segundos a 15 minutos. |
| No sale «📲 Llevar a Instagram» | Sale en la app del móvil, no en la pantalla de Google del ordenador. Si en la app tampoco (o dice «demasiado grande»): **💾 Abrir en Drive** y, desde ahí, compártelo con Instagram. |
| «No he podido bajar el vídeo» | Mira que tengas internet, quédate en la app mientras se prepara y prueba otra vez. Si no: **💾 Abrir en Drive**. |
| «Drive: no he podido guardar el vídeo editado» | Casi siempre es que Drive está lleno: vacía su papelera (los originales van ahí a los 7 días), borra de **VideoBot/Listos** los que ya no quieras y **🔁 Reintentar**. Lo que ya estaba publicado no se publica otra vez. |
| «¿Cuándo empieza el capítulo…?» | Solo un capítulo puede ir sin momento (el primero). A los demás, ponles cuándo: `capítulo en 1:20: …`. |
| «Ya tienes 5 vídeos esperando en tu TikTok» | Es el máximo de TikTok: publica o borra alguno de esos borradores. |
| «La conexión con TikTok ha caducado» | ⚙️ → **🔗 Conectar TikTok** otra vez. |
| «Para poner la miniatura, YouTube pide verificar tu canal» | Entra una vez en `youtube.com/verify` (el vídeo se sube igual, sin miniatura). |
| «Instagram no deja bajar este vídeo» | Pasa con los que llevan música con derechos: súbelo con **🎬 Elegir vídeo**. |
| «No he podido montar el formato museo» | Te lo deja editado normal. Prueba **🔁 Reintentar**; si se repite, avísame. |

## Dónde queda cada cosa

- **Tus vídeos:** el original va a tu Drive (carpeta **VideoBot/Originales**) y a los 7 días
  pasa a la papelera; el editado, sus subtítulos y su portada se quedan en **VideoBot/Listos**.
  Si es grande y lo publicas tú, ahí hay además una copia más ligera, «(para compartir)»: es
  la que usa **📲 Llevar a Instagram**, y también pasa a la papelera a los 7 días.
- **El robot** trabaja en un ordenador de GitHub que se borra al terminar. Su registro se
  puede ver (el proyecto es público), pero solo pone pasos y números: nunca títulos,
  textos, enlaces ni llaves.
- **Las llaves** de GitHub (y las de Instagram y TikTok, si los conectas) se guardan en tu
  Google, dentro de VideoBot. No están en el proyecto.
- **La pantalla** solo la puedes abrir tú («Solo yo»). **La app** solo funciona en los
  móviles con tu código: guarda ese código y nada más (tus vídeos y tus datos siguen en
  tu Google).

## Cuando haya cambios en VideoBot

1. En script.google.com, vuelve a pegar los archivos que hayan cambiado y guarda.
2. **Implementar** → **Gestionar implementaciones** → en **pantalla**: ✏️ → Versión:
   **Nueva versión** → **Implementar**. Lo mismo en **robot**.
   Las direcciones no cambian.
3. La app del móvil se actualiza sola: no hay que hacer nada.
