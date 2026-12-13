// ─────────────────────────────────────────────────────────────
//  Configuración del calendario
//  Este es el ÚNICO archivo que tienes que editar.
// ─────────────────────────────────────────────────────────────
window.APP_CONFIG = {
  // ID de cliente OAuth de Google Cloud (tipo "Aplicación web").
  // No es un secreto: es normal que esté a la vista en el repositorio.
  // Ejemplo: "1234567890-abcdefg.apps.googleusercontent.com"
  CLIENT_ID: "842310098650-84f8b1paskot9shvlagfeietfvm7i4it.apps.googleusercontent.com",

  // Calendario que se abre por defecto. "primary" = tu calendario principal.
  // Luego puedes cambiarlo desde el selector de la cabecera.
  DEFAULT_CALENDAR_ID: "primary",

  // Cada cuántos segundos se vuelve a leer Google Calendar para traer
  // cambios hechos desde el móvil u otros dispositivos.
  REFRESH_SECONDS: 60,

  // Sincronización de turnos de trabajo (botón «Turnos»).
  // Lee el cuadrante de operaciones y copia SOLO los turnos del operador
  // indicado a tu calendario. Bórralo entero si no lo quieres usar.
  TURNOS: {
    PAGINA: "https://joaomgonzalezt.github.io/turnos/",  // página del cuadrante
    OPERADOR: "Luis Martinez",
    DIAS_A_FUTURO: 56,          // cuántos días por delante se sincronizan (turnos y rutina)
    ZONA_HORARIA: "Europe/Madrid",
  },

  // Rutina personal (botón «Rutina»): se organiza alrededor de tus turnos.
  RUTINA: {
    DESPLAZAMIENTO_MIN: 45,     // minutos de casa al trabajo
    SUENO_HORAS: 7.5,           // sueño objetivo por noche
    SUENO_MINIMO_HORAS: 7.5,    // nunca menos de esto
    ENTRENOS_SEMANA: 3,         // entrenos de 3 h por semana (días elegidos solos)
    ENTRENO_TRAS_MANANA: "16:30", // hora del entreno los días de turno de mañana
    MARGEN_TRAS_ENTRENO_MIN: 60, // tiempo libre tras el entreno (volver y aparcar) antes de lo siguiente
    FORMACION_DIAS_SEMANA: 5,   // días de formación por semana (en los huecos libres)
    FORMACION_MAX_HORAS: 2,     // duración máxima de cada bloque
    FORMACION_MIN_HORAS: 1,     // si el hueco libre es menor, ese día no se pone
    DIA_DESCANSO: true,         // un día a la semana sin formación
  },
};
