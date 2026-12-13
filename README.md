# 📅 Lams Personal Calendar

**Web:** https://lams0502.github.io/Lams-Personal-Calendar/

Calendario web personal alojado en **GitHub Pages** y sincronizado con **Google Calendar**.

- Crear, modificar y eliminar eventos (con hora, de día completo y periódicos).
- **Tarjeta de evento** al hacer clic: detalles, ✏️ Editar, 🗑️ Eliminar (también con la tecla Supr) y enlace a Google.
- **Invitaciones** de otras personas: responder Sí / No / Quizás o quitarlas de tu calendario. Los eventos creados por Gmail también se pueden quitar.
- **Reuniones de Google Meet** (botón 🎥 Reunión Meet): enlace de Meet automático, invitados y envío de invitaciones por email. Para unirte, botón «Unirse con Google Meet».
- Arrastrar para mover un evento y estirar para cambiar su duración (si hay invitados, se les avisa del cambio).
- Vistas de mes, semana, día y agenda. En el móvil se adapta solo.
- **Turnos de trabajo** (botón 🗓️ Turnos): copia solo los turnos de Luis Martinez del cuadrante de operaciones. Cada tipo de turno tiene su color (☀️ mañana, 🌇 tarde, 🌙 noche) y la cabecera muestra tu próximo turno.
- **Rutina personal** (botón 🧩 Rutina): organiza sueño, entreno, formación, meditación y lectura alrededor de tus turnos.
- **Descargar o compartir en PDF** (botón 📄 PDF): semana o día por bloques de horas (como el calendario), mes o agenda. Los turnos de trabajo salen solo como «Ocupado».
- **Diseñado también para el móvil**: barra inferior con Agenda, Día, 3 días y Mes, botón ＋, menú ⋯, deslizar para cambiar de semana e icono para la pantalla de inicio.
- Selector de calendarios, modo oscuro automático y tecla **N** para crear un evento nuevo.

**Cómo funciona:** no hay servidor ni base de datos. La página habla directamente con la API de Google Calendar desde tu navegador. Tu Google Calendar es el único sitio donde se guardan los datos, así que lo que cambies aquí aparece al instante en Google (móvil, Gmail…). Los cambios que hagas en Google se ven aquí al refrescar, cuando vuelves a la pestaña o cada 60 segundos.

---

## Estructura

```
├── index.html            Página principal
├── styles.css            Estilos (escritorio, tablet y móvil)
├── config.js             ← Lo único que tienes que editar
├── app.js                Lógica: login con Google, API, calendario, turnos y rutina
├── manifest.webmanifest  Icono y nombre para la pantalla de inicio
└── icons/                Iconos de la app
```

---

## Puesta en marcha (unos 15 minutos)

### 1. Sube el código a GitHub

1. Crea un repositorio nuevo en GitHub, `Lams-Personal-Calendar` (público: GitHub Pages gratis lo requiere).
2. Sube todos estos archivos a la rama `main`, ya sea arrastrándolos en la web de GitHub o con:
   ```bash
   git init
   git add .
   git commit -m "Calendario inicial"
   git branch -M main
   git remote add origin https://github.com/Lams0502/Lams-Personal-Calendar.git
   git push -u origin main
   ```

### 2. Activa GitHub Pages

1. En el repositorio, ve a **Settings → Pages**.
2. En *Build and deployment*, en **Source** elige **Deploy from a branch**.
3. En **Branch** elige `main` y la carpeta `/ (root)`, y pulsa **Save**.
4. Al cabo de uno o dos minutos tendrás la web en:
   `https://lams0502.github.io/Lams-Personal-Calendar/`

> Apunta el **origen**, que es la parte `https://lams0502.github.io`, sin la ruta del repositorio. Lo necesitas en el paso 3.

### 3. Crea las credenciales en Google Cloud

1. Entra en [console.cloud.google.com](https://console.cloud.google.com/) con la cuenta de Google del calendario.
2. **Crea un proyecto** nuevo (arriba, selector de proyectos → *Proyecto nuevo*), por ejemplo «Mi calendario».
3. **Activa la API:** menú → *APIs y servicios* → *Biblioteca* → busca **Google Calendar API** → **Habilitar**.
4. **Configura la pantalla de consentimiento** (menú → *Google Auth Platform*, o *APIs y servicios → Pantalla de consentimiento de OAuth*):
   - **Información de la app (Branding):** pon un nombre (por ejemplo «Mi calendario») y tu email.
   - **Público (Audience):** tipo **Externo**. Deja el estado en **Prueba (Testing)**.
   - En **Usuarios de prueba**, **añade tu propio email de Gmail**. Esto es imprescindible.
   - **Acceso a datos (Data access):** añade estos dos permisos (*scopes*). Es opcional pero recomendable:
     - `.../auth/calendar.events`
     - `.../auth/calendar.readonly`
5. **Crea el ID de cliente:** *Clientes* (o *Credenciales → Crear credenciales → ID de cliente de OAuth*):
   - Tipo de aplicación: **Aplicación web**.
   - **Orígenes de JavaScript autorizados:** añade estas dos entradas:
     - `https://lams0502.github.io`
     - `http://localhost:8000` (para probar en tu ordenador)
   - **URIs de redirección:** déjalo vacío, no hace falta.
   - Pulsa **Crear** y copia el **ID de cliente**, que termina en `.apps.googleusercontent.com`.

### 4. Pega tu CLIENT_ID

Edita `config.js`:

```js
CLIENT_ID: "1234567890-abc123.apps.googleusercontent.com",
```

Haz commit y push. GitHub Pages se actualiza en uno o dos minutos.

### 5. Úsalo

Abre `https://lams0502.github.io/Lams-Personal-Calendar/` → **Conectar con Google** → elige tu cuenta.

La primera vez Google mostrará **«Google no ha verificado esta aplicación»**. Es normal, porque es tu propia app en modo prueba. Pulsa **Continuar**, marca los permisos de Calendar y acepta.

---

## Turnos de trabajo (botón 🗓️ Turnos)

El cuadrante ya no publica un CSV, así que los turnos se importan con el archivo que el propio cuadrante deja descargar:

1. Abre el [cuadrante de turnos](https://joaomgonzalezt.github.io/turnos/), elige **Luis Martinez** y pulsa **«Descargar .ics»**.
2. En el calendario pulsa **🗓️ Turnos** y elige ese archivo (`turnos_LUIS-MARTINEZ.ics`).
3. Revisa el resumen y pulsa **Sincronizar**.

También puedes pegar los turnos como texto (`2027-01-11 ML`, `11/01/2027 ML` o `270111ML`).

| Código | Turno | Horario | Color |
|---|---|---|---|
| MA / ML | ☀️ Mañana Arteixo / Laracha | 07:00 – 15:00 | Amarillo |
| TA / TL | 🌇 Tarde Arteixo / Laracha | 15:00 – 23:00 | Naranja |
| NA / NL | 🌙 Noche Arteixo / Laracha | 23:00 – 07:00 (día siguiente) | Violeta |

Cómo funciona:
- Antes de cambiar nada te enseña un resumen: turnos nuevos, cambiados, eliminados y sin cambios. Solo aplica los cambios si pulsas **Sincronizar**.
- **No duplica.** Si el cuadrante cambia, vuelve a descargar el .ics e impórtalo: corrige los turnos cambiados y borra los que ya no están.
- Solo compara **de hoy hasta el último día del archivo**. Los turnos pasados y los que estén más allá no se tocan.
- Solo toca los eventos que creó él mismo (llevan una marca interna). Tus otros eventos no se tocan nunca.
- Los turnos se crean en el calendario que tengas seleccionado arriba.

---

## Rutina personal (botón 🧩 Rutina)

Organiza las próximas **8 semanas** (renovables: pulsa **Rutina** cuando quieras ampliarlas) según los turnos que ya tienes en el calendario. Si los turnos llegan menos lejos, la rutina llega hasta donde lleguen.

| Día | Despertar | Entreno (3 h) | Lectura | Sueño |
|---|---|---|---|---|
| ☀️ Mañana (07–15) | 05:15 | 16:30–19:30 | antes de dormir | desde 21:45 |
| 🌇 Tarde (15–23) | 08:00 (07:45 si entrenas) | 09:45–12:45 (08:00 si hay clase a las 12) | 23:50 | 00:15 |
| 🌙 Primera noche | 08:30, sin despertador | — | 20:30 | siesta 15:30–17:30 |
| 🌙 Noches seguidas | 15:45 | — | 20:00 | 08:15–15:45 |
| Libre tras noches | 13:15 | — | antes de dormir | 08:15–13:15 y desde 22:30 · ☀️ paseo 14:00–15:00 |
| Libre | 08:00 (07:00 y 06:15 antes de mañanas) | 10:00–13:00 (14:00 si hay clase a las 12) | antes de dormir | desde 23:30 (antes si madrugas) |

- **📚 Formación**: 5 días por semana, de 2 h como máximo (1 h como mínimo), en el hueco libre más largo de cada día. Nunca encima de tus clases, reuniones o eventos, ni el día de descanso.
- **Clases**: son eventos normales de tu calendario. La rutina las tiene en cuenta: la formación las esquiva y el entreno cambia de hora o de día para no pisarlas cuando se puede.
- La **meditación** (15 min) va siempre justo al despertar.
- **Sueño**: nunca menos de 7,5 h (salvo el sueño corto de recuperación tras las noches, que se completa con 9,5 h esa misma noche).
- **Tras el entreno**: 1 h libre antes de lo siguiente, para volver a casa y aparcar. Antes de un bloque de mañanas te levantas un poco antes cada día, para que el cambio no sea brusco.
- **Entrenos**: 3 por semana, siempre (cuentan los ya hechos esa semana). Primero días libres, luego tardes de turno de mañana y luego mañanas de turno de tarde, sin pisar tus clases. Si en una semana de noches no hay sitio, entrenas la mañana antes de la primera noche (10:00–13:00, antes de la siesta) o el día de recuperación (14:00–17:00, en lugar del paseo); en último caso, entre dos noches (16:15–19:15). La formación se adapta a los huecos que queden.
- **🌿 Día de descanso**: uno por semana sin formación, a ser posible domingo o sábado.
- **Respeta tus cambios**: si mueves o cambias a mano un bloque de la rutina, al volver a pulsar **Rutina** se queda como lo dejaste.
- Antes de crear nada te enseña un resumen por semana y te avisa si algún bloque coincide con eventos tuyos (esos no se tocan).
- En la vista de **mes** solo se ven turnos, entrenos, formación y descanso. El sueño, la meditación, el paseo y la lectura aparecen en las vistas de semana, día y agenda.
- Los avisos del móvil solo están activados para los entrenos (30 min antes).

Ajustes en `config.js`: `TURNOS.DIAS_A_FUTURO` (días por delante) y en `RUTINA` el trayecto, las horas de sueño, los entrenos por semana, la hora del entreno tras el turno de mañana y el día de descanso.

---

## Calendario en PDF (botón 📄 PDF)

Crea un PDF para compartir. En el móvil está en el menú ⋯.

- **Formatos**:
  - 🕒 **Semana**: una página por semana, con las horas en vertical y cada evento como un bloque de color en su hora, igual que en el calendario. Los eventos que se solapan se ponen uno al lado del otro y los turnos de noche se parten en dos días (23:00-24:00 y 00:00-07:00).
  - 📆 **Día**: igual que la semana, pero con una página por día y los bloques más grandes.
  - 📅 **Mes**: una página por mes, en cuadrícula.
  - 📋 **Agenda**: lista día a día.
- **Fechas**: por defecto, las que estás viendo en el calendario. El formato por defecto es Semana, o Día si estás en la vista de día, o Mes si estás en la vista de mes.
- **Horas visibles**: como mínimo de 07:00 a 22:00, ampliadas automáticamente si hay eventos antes o después.
- **Leyenda de colores** al pie de cada página.
- **Qué incluir**: turnos de trabajo, tus eventos y reuniones, la rutina y, si quieres, las horas de sueño.
- **Privacidad**:
  - Los turnos del cuadrante salen **solo como «Ocupado»**, con su horario pero sin el tipo de turno (mañana, tarde o noche), sin el lugar y en gris neutro, para que el color tampoco lo delate.
  - La «Siesta antes de la noche» sale solo como «Siesta».
  - Del resto de eventos solo aparecen **la hora y el asunto**: nunca descripciones, ubicaciones, enlaces de Meet, invitados ni tu email.
  - Las invitaciones que rechazaste no aparecen.
- Al terminar puedes **descargarlo** o, en el móvil, **compartirlo** directamente (WhatsApp, correo…).

El PDF se crea en tu propio navegador: tus datos no se envían a ningún servidor.

---

## En el móvil

- **Barra inferior**: 📋 Agenda (2 semanas en tarjetas), Día, 3 días y Mes, y en el centro el botón **＋** para crear un evento.
- **Menú ⋯** (arriba a la derecha): cambiar de calendario, reunión de Google Meet, sincronizar turnos, organizar la rutina, actualizar y cerrar sesión.
- **Gestos**: desliza a izquierda o derecha para ir al periodo siguiente o anterior. En la vista de mes, toca un día para abrirlo. Mantén pulsado un hueco para crear un evento a esa hora.
- **Tarjeta de evento**: sale desde abajo; para cerrarla, deslízala hacia abajo.
- **Añadir a la pantalla de inicio** (se abre con su propio icono):
  - iPhone (Safari): botón Compartir → «Añadir a pantalla de inicio».
  - Android (Chrome): menú ⋮ → «Añadir a pantalla de inicio».

  Se abre en el navegador a propósito, porque así el inicio de sesión con Google funciona siempre.

---

## Probar en local

```bash
cd Lams-Personal-Calendar
python3 -m http.server 8000
```

Abre `http://localhost:8000`. No funciona abriendo `index.html` con doble clic: Google exige un origen `http(s)`.

---

## Preguntas frecuentes

**¿Es seguro que el CLIENT_ID esté en un repositorio público?**
Sí. El ID de cliente no es un secreto: solo identifica tu app. Lo que protege tus datos es que cada persona tiene que iniciar sesión con su propia cuenta de Google, y en modo prueba **solo los usuarios de prueba que tú añadas** pueden autorizar la app. Si alguien abre tu web, no ve nada tuyo.

**¿Por qué me pide reconectar cada hora?**
Al no haber servidor, Google da un permiso de acceso que dura 1 hora. Cuando caduca aparece una barra amarilla con **Reconectar**: es un clic y no pierdes nada. Si guardas un evento con la sesión caducada, se reconecta sola en el mismo clic.

**A veces Google me vuelve a pedir permiso entero.**
Mientras la app esté en modo prueba, Google puede pedirte el consentimiento otra vez cada 7 días. Es normal y no afecta a tus eventos.

**¿Qué pasa con los eventos periódicos?**
- Puedes crear eventos que se repitan cada día, semana, mes o año.
- Al editar o arrastrar una repetición, el cambio se aplica **solo a esa repetición**.
- Al eliminar, puedes marcar **«borrar toda la serie»**.
- Para reglas más complejas (por ejemplo «cada segundo martes»), créalas en Google Calendar y aquí se verán y podrás editarlas.

**¿Por qué algunos eventos no se pueden editar?**
Los eventos en los que no eres el organizador, los cumpleaños y los eventos creados desde Gmail son de solo lectura, igual que en Google. Puedes abrirlos en Google Calendar con el enlace del formulario.

**¿Puedo usar un dominio propio?**
Sí: en *Settings → Pages → Custom domain*. Después añade ese dominio (por ejemplo `https://calendario.midominio.com`) a los **Orígenes de JavaScript autorizados** en Google Cloud.

**Error «La API de Google Calendar no está activada»**
Vuelve al paso 3.3 y habilítala en el mismo proyecto donde creaste el ID de cliente.

**Error `origin_mismatch` o `redirect_uri_mismatch` al conectar**
El origen de la web no coincide con el configurado. Revisa que en Google Cloud esté exactamente `https://lams0502.github.io`: sin barra final y sin la ruta del repositorio. Los cambios pueden tardar unos minutos en aplicarse.

**Error `access_denied`**
No te has añadido como usuario de prueba (paso 3.4).

---

## Tecnología

- [FullCalendar 6](https://fullcalendar.io/): interfaz del calendario.
- [Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model): inicio de sesión (modelo de token).
- [Google Calendar API v3](https://developers.google.com/calendar/api/v3/reference): lectura y escritura de eventos.
- HTML, CSS y JavaScript sin frameworks ni compilación.
