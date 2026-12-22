# 🎬 VideoBot — guía para montarlo

**Qué hace:** desde el móvil eliges un vídeo en bruto, escribes qué quieres
(«quita los silencios y ponle subtítulos») y le das a **Enviar**. Un robot lo edita
y lo sube:

- **YouTube** → en privado, para que lo termines tú en YouTube Studio.
- **Instagram** → lo publica, o te lo deja preparado para que lo publiques tú.

Es gratis. El ordenador solo hace falta **una vez**, para montarlo (unos 40 minutos).
Después, todo desde el móvil.

> **Antes de empezar**
> - Usa siempre **la misma cuenta de Google**: la de tu canal de YouTube.
> - Nadie te va a pedir contraseñas. Las «llaves» que crees aquí no se las des a nadie.
> - Ten a mano una nota (en el ordenador) para pegar las llaves un momento. Al final la borras.

---

## Paso 1 · Instagram profesional (móvil)

1. Abre Instagram → tu perfil (abajo a la derecha).
2. Arriba a la derecha: **☰**.
3. **Tipo de cuenta y herramientas** → **Cambiar a cuenta profesional** → **Creador**.
4. ¿No lo encuentras? Busca «profesional» en el buscador de ese menú.
   Si ya ves **Panel profesional** en tu perfil, este paso ya está hecho.

## Paso 2 · Tu canal de YouTube (móvil)

1. Abre YouTube → tu foto (arriba o abajo a la derecha).
2. Comprueba que es **tu cuenta de Google de siempre** (la de esta guía).
3. Si pone **Crear un canal**, créalo. Si pone **Ver tu canal**, ya está.
4. (Recomendado) En el navegador, entra en `youtube.com/verify` y verifica con tu teléfono:
   así puedes subir vídeos de más de 15 minutos.

## Paso 3 · Permiso para publicar en Instagram (ordenador)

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
8. Junto a tu cuenta: **Generar identificador** → copia la llave larga → pégala en tu nota
   (ponle al lado «Instagram»).

La app se queda «en desarrollo»: no hace falta publicarla ni que Meta la revise,
porque solo la usas tú.

## Paso 4 · La llave de GitHub (ordenador)

1. Entra en **github.com** con tu cuenta (la del proyecto).
2. Tu foto (arriba a la derecha) → **Settings**.
3. Abajo del todo, a la izquierda: **Developer settings** → **Personal access tokens** →
   **Fine-grained tokens** → **Generate new token**.
4. **Token name:** VideoBot. **Expiration:** la fecha más lejana que te deje.
5. **Repository access:** **Only select repositories** → elige **Crisapk**.
6. **Permissions** → **Actions** → **Read and write**.
7. **Generate token** → copia la llave (empieza por `github_pat_`) → pégala en tu nota
   (al lado: «GitHub»).

## Paso 5 · Instalar VideoBot en tu Google (ordenador)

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
   - Quién tiene acceso: **Cualquier usuario** (así el robot puede avisar a tu Google
     de cómo va; sin tu llave secreta nadie entiende nada)
   - **Implementar** → copia esta segunda dirección.
9. En la pestaña de VideoBot (⚙️), pega:
   - **Dirección del robot** → la segunda dirección (la del paso 8).
   - **Llave de GitHub** → la del paso 4.
   - **Repositorio** → déjalo como viene.
   - **Llave de Instagram** → la del paso 3.
   - **💾 Guardar y comprobar**.
10. En VideoBot, **📋 Copiar la llave** (tu llave secreta). Luego, en GitHub, abre el
    proyecto **Crisapk** → **Settings** → **Secrets and variables** → **Actions** →
    **New repository secret**:
    - Name: `VIDEOBOT_KEY`
    - Secret: pega la llave → **Add secret**.
11. Vuelve a VideoBot → **🔄 Comprobar**. Tienen que salir los 4 en ✅.
12. Borra la nota con las llaves (menos la dirección de la PANTALLA).

## Paso 6 · El botón en el móvil

1. Mándate la dirección de la **PANTALLA** (por WhatsApp o por email) y ábrela en el móvil.
2. Añádela a la pantalla de inicio:
   - **Android (Chrome):** ⋮ → **Añadir a pantalla de inicio**.
   - **iPhone (Safari):** compartir ⬆️ → **Añadir a pantalla de inicio**.

## Paso 7 · La primera prueba

1. Graba un vídeo de unos 10 segundos hablando, con alguna pausa.
2. Abre VideoBot → **➕ Nuevo** → **🎬 Elegir vídeo**.
3. Escribe: `quita los silencios y ponle subtítulos`.
4. En **Dónde**: YouTube **🔒 Privado**; Instagram **📝 Lo publico yo**
   (así la prueba no sale en tu perfil).
5. **🚀 Enviar** → espera a que suba → **📋 Mis vídeos**.
6. En unos minutos sale **✅ Listo** → **Terminar en YouTube Studio**.

¡Ya está! 🎉

---

## Cada día

**Vídeo → qué quieres → Dónde → 🚀 Enviar.** Puedes cerrar la pantalla en cuanto termine
de subir: el robot sigue solo. En **📋 Mis vídeos** ves cómo va y los enlaces al terminar.
Suele tardar entre 3 y 10 minutos (con subtítulos, algo más).

- **✏️ Otra versión:** el mismo vídeo con otras indicaciones, sin volver a subirlo
  (durante 7 días).
- **🔁 Reintentar:** si algo ha fallado.

### Qué puedes escribir

| Escribes | Hace |
|---|---|
| quita los silencios | Quita silencios y pausas |
| ponle subtítulos · subtítulos en inglés | Subtítulos automáticos |
| quita los 3 primeros segundos · quita los últimos 5 segundos | Corta el principio o el final |
| usa solo del 0:12 al 1:05 | Se queda solo con ese trozo |
| corta entre el segundo 10 y el 15 | Quita ese trozo |
| que dure como mucho 60 segundos | Lo corta a esa duración |
| más rápido · a velocidad x2 | Cambia la velocidad |
| en horizontal · cuadrado · déjalo como está | Cambia la forma (por defecto: vertical) |
| fondo negro · recórtalo para que llene la pantalla | Cómo encaja si cambia la forma (por defecto: fondo difuminado) |
| quita el ruido · sin sonido | Sonido |
| solo a YouTube · no lo subas a Instagram · no subas nada | Dónde se sube |
| YouTube en público · YouTube oculto | Cómo queda en YouTube |
| Instagram lo publico yo | Te lo deja preparado (vídeo + texto para copiar) |
| Título: Mi mañana · Texto: Hoy os enseño… · #rutina | Título, texto y hashtags |

Mientras escribes, VideoBot te enseña **«Lo que voy a hacer»**. Si algo no lo entiende,
te lo dice. Los botones de **Dónde** mandan sobre lo escrito si los tocas después.

---

## Si algo falla

| Ves | Qué hacer |
|---|---|
| «No se puede abrir el archivo en este momento» | El navegador tiene varias cuentas de Google. Ábrelo donde solo esté la tuya (o en incógnito, entrando con ella). |
| «La llave de GitHub no vale o ha caducado» | Haz otra (paso 4) y pégala en ⚙️. |
| Se queda en «Esperando al robot» más de 10 minutos, o «El robot no ha llegado a empezar» | Casi siempre es la llave secreta: en GitHub, `VIDEOBOT_KEY` tiene que ser la misma que la de ⚙️. Cópiala otra vez (paso 5.10) y **🔁 Reintentar**. |
| «La llave de Instagram ha caducado» | Genera otra (paso 3.8) y pégala en ⚙️. |
| YouTube: «límite de subidas» | Al día siguiente: **🔁 Reintentar**. |
| YouTube no deja vídeos de más de 15 minutos | Verifica tu cuenta: `youtube.com/verify`. |
| Instagram no lo publica | Te lo deja preparado: **💾 Bajar el vídeo** + **📋 Copiar el texto**. Instagram acepta de 3 segundos a 15 minutos. |

## Dónde queda cada cosa

- **Tus vídeos:** el original va a tu Drive (carpeta **VideoBot/Originales**) y a los 7 días
  pasa a la papelera; el editado se queda en **VideoBot/Listos**.
- **El robot** trabaja en un ordenador de GitHub que se borra al terminar. Su registro se
  puede ver (el proyecto es público), pero solo pone pasos y números: nunca títulos,
  textos, enlaces ni llaves.
- **Las llaves** de GitHub e Instagram se guardan en tu Google, dentro de VideoBot. No están
  en el proyecto.
- **La pantalla** solo la puedes abrir tú («Solo yo»).

## Cuando haya cambios en VideoBot

1. En script.google.com, vuelve a pegar los archivos que hayan cambiado y guarda.
2. **Implementar** → **Gestionar implementaciones** → en **pantalla**: ✏️ → Versión:
   **Nueva versión** → **Implementar**. Lo mismo en **robot**.
   Las direcciones no cambian.
