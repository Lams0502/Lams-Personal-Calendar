/* ──────────────────────────────────────────────────────────────
   Mi calendario · sincronizado con Google Calendar
   Web estática: no hay servidor. Google Calendar es la única
   fuente de datos, así que todo cambio aparece al instante en
   la app de Google y viceversa (con refresco periódico).
   ────────────────────────────────────────────────────────────── */
(() => {
  'use strict';

  // ── Configuración ───────────────────────────────────────────
  const CFG = Object.assign(
    { CLIENT_ID: '', DEFAULT_CALENDAR_ID: 'primary', REFRESH_SECONDS: 60 },
    window.APP_CONFIG || {}
  );
  const SCOPES = [
    'https://www.googleapis.com/auth/calendar.events',   // leer y escribir eventos
    'https://www.googleapis.com/auth/calendar.readonly', // listar tus calendarios
  ];
  const API = 'https://www.googleapis.com/calendar/v3';
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const LS = {
    token: 'mical.token',
    consent: 'mical.consent',
    calendar: 'mical.calendar',
  };

  // Paleta oficial de colores de evento de Google Calendar (colorId 1–11)
  const GOOGLE_COLORS = {
    1: { name: 'Lavanda', bg: '#7986cb' },
    2: { name: 'Salvia', bg: '#33b679' },
    3: { name: 'Uva', bg: '#8e24aa' },
    4: { name: 'Flamenco', bg: '#e67c73' },
    5: { name: 'Plátano', bg: '#f6bf26' },
    6: { name: 'Mandarina', bg: '#f4511e' },
    7: { name: 'Pavo real', bg: '#039be5' },
    8: { name: 'Grafito', bg: '#616161' },
    9: { name: 'Arándano', bg: '#3f51b5' },
    10: { name: 'Albahaca', bg: '#0b8043' },
    11: { name: 'Tomate', bg: '#d50000' },
  };

  // ── Estado ─────────────────────────────────────────────────
  let tokenClient = null;
  let accessToken = null;
  let tokenExpiry = 0;
  let pendingToken = [];
  let pendingSince = 0;
  let expiryTimer = null;

  let calendar = null;          // instancia de FullCalendar
  let lastViewType = null;
  let calendars = [];           // lista de calendarios de Google
  let currentCalendarId = localStorage.getItem(LS.calendar) || CFG.DEFAULT_CALENDAR_ID;
  let calendarWritable = true;
  let calendarColor = '#039be5';

  let editing = null;           // { fcEvent, google } o null si es nuevo
  let deleteArmed = false;

  // ── Utilidades DOM ──────────────────────────────────────────
  const $ = (sel) => document.querySelector(sel);
  const els = {
    loginScreen: $('#login-screen'),
    loginBtn: $('#login-btn'),
    loginMsg: $('#login-msg'),
    app: $('#app'),
    calSelect: $('#calendar-select'),
    calDot: $('#cal-dot'),
    syncStatus: $('#sync-status'),
    refreshBtn: $('#refresh-btn'),
    newBtn: $('#new-btn'),
    logoutBtn: $('#logout-btn'),
    reconnectBar: $('#reconnect-bar'),
    reconnectBtn: $('#reconnect-btn'),
    dialog: $('#event-dialog'),
    form: $('#event-form'),
    dialogTitle: $('#dialog-title'),
    readonlyNote: $('#readonly-note'),
    recurringNote: $('#recurring-note'),
    repeatField: $('#repeat-field'),
    seriesField: $('#series-field'),
    colorOptions: $('#color-options'),
    openInGoogle: $('#open-in-google'),
    deleteBtn: $('#delete-btn'),
    saveBtn: $('#save-btn'),
    toast: $('#toast'),
    shiftNote: $('#shift-note'),
    shiftsBtn: $('#shifts-btn'),
    shiftsDialog: $('#shifts-dialog'),
    shiftsBody: $('#shifts-body'),
    shiftsConfirm: $('#shifts-confirm'),
    pop: $('#event-pop'),
    meetBtn: $('#meet-btn'),
    nextShift: $('#next-shift'),
    meetLink: $('#meet-link'),
    notifyField: $('#notify-field'),
    routineBtn: $('#routine-btn'),
    routineDialog: $('#routine-dialog'),
    routineBody: $('#routine-body'),
    routineConfirm: $('#routine-confirm'),
    bottomNav: $('#bottom-nav'),
    fab: $('#fab'),
    moreBtn: $('#more-btn'),
    moreMenu: $('#more-menu'),
    calSelectMobile: $('#calendar-select-mobile'),
    pdfBtn: $('#pdf-btn'),
    pdfDialog: $('#pdf-dialog'),
    pdfForm: $('#pdf-form'),
    pdfOptions: $('#pdf-options'),
    pdfCreate: $('#pdf-create'),
    pdfResult: $('#pdf-result'),
    pdfSummary: $('#pdf-summary'),
    pdfDownload: $('#pdf-download'),
    pdfShare: $('#pdf-share'),
    pdfBack: $('#pdf-back'),
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f = els.form.elements;

  let toastTimer = null;
  function toast(msg, type = 'ok') {
    els.toast.textContent = msg;
    els.toast.className = `toast show ${type}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (els.toast.className = 'toast'), type === 'error' ? 6000 : 2800);
  }

  function setSync(state) {
    const map = {
      loading: ['Sincronizando…', 'loading'],
      ok: [`Sincronizado ${new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}`, 'ok'],
      error: ['Error de sincronización', 'error'],
      offline: ['Sin conexión con Google', 'error'],
    };
    const [text, cls] = map[state] || ['', ''];
    els.syncStatus.textContent = text;
    els.syncStatus.className = `sync-status ${cls}`;
  }

  // ── Fechas ─────────────────────────────────────────────────
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const addMinutes = (d, n) => new Date(d.getTime() + n * 60000);
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

  // ── Autenticación (Google Identity Services) ───────────────
  class AuthError extends Error {
    constructor(msg = 'Sesión de Google no válida') { super(msg); this.name = 'AuthError'; }
  }

  const tokenValid = () => !!accessToken && Date.now() < tokenExpiry - 30_000;

  function storeToken(token, expiresIn) {
    accessToken = token;
    tokenExpiry = Date.now() + Number(expiresIn || 3600) * 1000;
    try {
      localStorage.setItem(LS.token, JSON.stringify({ token, expiry: tokenExpiry }));
      localStorage.setItem(LS.consent, '1');
    } catch { /* almacenamiento no disponible */ }
    clearTimeout(expiryTimer);
    expiryTimer = setTimeout(showReconnect, Math.max(0, tokenExpiry - Date.now() - 30_000));
  }

  function loadStoredToken() {
    try {
      const t = JSON.parse(localStorage.getItem(LS.token) || 'null');
      if (t && t.expiry > Date.now() + 60_000) {
        accessToken = t.token;
        tokenExpiry = t.expiry;
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(showReconnect, Math.max(0, tokenExpiry - Date.now() - 30_000));
        return true;
      }
    } catch { /* ignorar */ }
    return false;
  }

  function clearToken() {
    accessToken = null;
    tokenExpiry = 0;
    clearTimeout(expiryTimer);
    try { localStorage.removeItem(LS.token); } catch { /* ignorar */ }
  }

  function settleToken(err, token) {
    const waiting = pendingToken;
    pendingToken = [];
    waiting.forEach(({ resolve, reject }) => (err ? reject(err) : resolve(token)));
  }

  function waitForGoogle(timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const t0 = Date.now();
      (function check() {
        if (window.google?.accounts?.oauth2) return resolve();
        if (Date.now() - t0 > timeoutMs) return reject(new Error('No se pudo cargar el inicio de sesión de Google. ¿Algún bloqueador de anuncios?'));
        setTimeout(check, 100);
      })();
    });
  }

  function initTokenClient() {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CFG.CLIENT_ID,
      scope: SCOPES.join(' '),
      callback: (resp) => {
        if (resp.error) return settleToken(new AuthError(resp.error_description || resp.error));
        if (!google.accounts.oauth2.hasGrantedAllScopes(resp, ...SCOPES)) {
          return settleToken(new AuthError('Necesito los dos permisos de Google Calendar. Vuelve a conectar y marca ambas casillas.'));
        }
        storeToken(resp.access_token, resp.expires_in);
        hideReconnect();
        settleToken(null, resp.access_token);
      },
      error_callback: (err) => {
        const msg = err?.type === 'popup_closed' ? 'Has cerrado la ventana de Google.'
          : err?.type === 'popup_failed_to_open' ? 'El navegador bloqueó la ventana emergente de Google. Permite pop-ups para esta web.'
          : 'No se pudo conectar con Google.';
        settleToken(new AuthError(msg));
      },
    });
  }

  /**
   * Devuelve un token válido. Si ha caducado y `interactive` es true,
   * abre la ventana de Google. IMPORTANTE: llamar antes de cualquier
   * `await` dentro de un clic, para que el navegador no bloquee el pop-up.
   */
  function ensureToken(interactive = true) {
    if (tokenValid()) return Promise.resolve(accessToken);
    if (!interactive || !tokenClient) {
      showReconnect();
      return Promise.reject(new AuthError());
    }
    // Si una petición anterior se quedó colgada (p. ej. pop-up bloqueado sin aviso), la descartamos.
    if (pendingToken.length && Date.now() - pendingSince > 60_000) settleToken(new AuthError('Tiempo de espera agotado.'));
    return new Promise((resolve, reject) => {
      pendingToken.push({ resolve, reject });
      if (pendingToken.length === 1) {
        pendingSince = Date.now();
        const consented = localStorage.getItem(LS.consent) === '1';
        tokenClient.requestAccessToken({ prompt: consented ? '' : 'consent' });
      }
    });
  }

  function showReconnect() {
    if (!els.app.hidden) els.reconnectBar.hidden = false;
  }
  function hideReconnect() {
    els.reconnectBar.hidden = true;
  }

  // ── Cliente de la API de Google Calendar ───────────────────
  async function api(path, { method = 'GET', query, body, interactive = true } = {}) {
    const token = await ensureToken(interactive);
    const url = new URL(API + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
      }
    }
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error('Sin conexión. Revisa tu internet.');
    }
    if (res.status === 401) {
      clearToken();
      showReconnect();
      throw new AuthError();
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason;
      let msg = data?.error?.message || `Error ${res.status}`;
      if (res.status === 403 && reason === 'forbiddenForNonOrganizer') msg = 'Solo el organizador puede modificar este evento.';
      if (res.status === 403 && reason === 'accessNotConfigured') msg = 'La API de Google Calendar no está activada en tu proyecto de Google Cloud.';
      if (res.status === 410) msg = 'Este evento ya no existe (se borró en otro dispositivo).';
      const err = new Error(msg);
      err.status = res.status;
      err.reason = reason;
      throw err;
    }
    return data;
  }

  const calPath = () => `/calendars/${encodeURIComponent(currentCalendarId)}/events`;
  const eventPath = (id) => `${calPath()}/${encodeURIComponent(id)}`;

  async function listEvents(start, end) {
    const items = [];
    let pageToken;
    do {
      const data = await api(calPath(), {
        interactive: false,
        query: {
          timeMin: start.toISOString(),
          timeMax: end.toISOString(),
          singleEvents: 'true',   // expande eventos periódicos en repeticiones
          orderBy: 'startTime',
          maxResults: 2500,
          pageToken,
        },
      });
      items.push(...(data.items || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return items.filter((e) => e.status !== 'cancelled');
  }

  async function loadCalendars() {
    const data = await api('/users/me/calendarList', { query: { minAccessRole: 'reader' } });
    calendars = (data.items || []).sort((a, b) => (b.primary ? 1 : 0) - (a.primary ? 1 : 0)
      || (a.summaryOverride || a.summary).localeCompare(b.summaryOverride || b.summary));

    const primary = calendars.find((c) => c.primary);
    if (currentCalendarId === 'primary' && primary) currentCalendarId = primary.id;
    if (!calendars.some((c) => c.id === currentCalendarId)) currentCalendarId = primary?.id || calendars[0]?.id || 'primary';

    els.calSelect.innerHTML = '';
    for (const c of calendars) {
      const opt = document.createElement('option');
      opt.value = c.id;
      const ro = !['owner', 'writer'].includes(c.accessRole) ? ' (solo lectura)' : '';
      opt.textContent = (c.summaryOverride || c.summary) + ro;
      els.calSelect.appendChild(opt);
    }
    els.calSelect.value = currentCalendarId;
    els.calSelectMobile.innerHTML = els.calSelect.innerHTML;
    els.calSelectMobile.value = currentCalendarId;
    applyCalendarSettings();
  }

  function applyCalendarSettings() {
    const c = calendars.find((x) => x.id === currentCalendarId);
    calendarWritable = c ? ['owner', 'writer'].includes(c.accessRole) : true;
    calendarColor = c?.backgroundColor || '#039be5';
    els.calDot.style.background = calendarColor;
    els.newBtn.disabled = !calendarWritable;
    els.shiftsBtn.disabled = !calendarWritable;
    els.meetBtn.disabled = !calendarWritable;
    els.routineBtn.disabled = !calendarWritable;
    els.fab.disabled = !calendarWritable;
    try { localStorage.setItem(LS.calendar, currentCalendarId); } catch { /* ignorar */ }
    if (calendar) {
      calendar.setOption('eventColor', calendarColor);
      calendar.setOption('selectable', calendarWritable);
    }
  }

  // ── Conversión Google ⇄ FullCalendar ───────────────────────
  const isInvite = (g) => !!g.organizer && g.organizer.self !== true;
  const selfAttendee = (g) => (g.attendees || []).find((a) => a.self);
  const shiftOf = (g) => SHIFT_TYPES[g?.extendedProperties?.private?.turnoCode] || null;

  /**
   * Qué puedes hacer con un evento:
   *  'full'    → editar todo, mover y eliminar (eres el organizador)
   *  'limited' → quitarlo de tu calendario y responder (invitaciones, eventos de Gmail…)
   *  'none'    → solo ver (calendario de solo lectura, cumpleaños)
   */
  function permission(g) {
    if (!calendarWritable || g.eventType === 'birthday') return 'none';
    const isDefault = !g.eventType || g.eventType === 'default';
    if (isDefault && (!isInvite(g) || g.guestsCanModify === true)) return 'full';
    return 'limited';
  }
  const isEditable = (g) => permission(g) === 'full';

  function toFcEvent(g) {
    const allDay = !!g.start?.date;
    const shift = shiftOf(g);
    const color = !shift && !routineKind(g) && g.colorId ? GOOGLE_COLORS[g.colorId]?.bg : undefined;
    const me = selfAttendee(g);
    return {
      id: g.id,
      title: g.summary || '(Sin título)',
      start: allDay ? g.start.date : g.start.dateTime,
      end: allDay ? g.end?.date : g.end?.dateTime,
      allDay,
      backgroundColor: color,
      borderColor: color,
      editable: isEditable(g),
      classNames: [
        g.recurringEventId && 'is-recurring',
        shift && `shift shift-${shift.kind}`,
        routineKind(g) && `routine routine-${routineKind(g)}`,
        g.hangoutLink && 'has-meet',
        isInvite(g) && 'is-invite',
        me?.responseStatus === 'declined' && 'is-declined',
        me?.responseStatus === 'needsAction' && 'is-pending',
      ].filter(Boolean),
      extendedProps: { google: g },
    };
  }

  /** Contenido visual de cada evento (icono + hora + título). */
  function renderEventContent(arg) {
    const g = arg.event.extendedProps.google || {};
    const shift = shiftOf(g);
    const icon = shift ? shift.icon : g.hangoutLink ? '🎥' : '';
    const iconHtml = icon ? `<span class="ev-ico">${icon}</span>` : '';
    const title = esc(shift ? `${shift.label} · ${shift.place}` : arg.event.title);
    const time = arg.timeText ? `<span class="ev-time">${esc(arg.timeText)}</span>` : '';
    const type = arg.view.type;
    if (type.startsWith('list')) return { html: `${iconHtml}<span class="ev-title">${title}</span>` };
    const mins = arg.event.end ? (arg.event.end - arg.event.start) / 60000 : 60;
    if (type.startsWith('timeGrid') && mins <= 40) {
      return { html: `<div class="ev ev-compact">${iconHtml}<span class="ev-title">${title}</span>${time}</div>` };
    }
    if (type.startsWith('timeGrid')) {
      const sub = shift ? `${shift.start}–${shift.end}` : esc(g.location || '');
      return { html: `<div class="ev ev-tg"><div class="ev-title">${iconHtml}${title}</div>${time}${sub && !shift ? `<div class="ev-sub">${sub}</div>` : ''}</div>` };
    }
    return { html: `<div class="ev">${iconHtml}${time}<span class="ev-title">${title}</span></div>` };
  }

  /** Construye start/end en formato Google. Incluye `null` explícitos para
   *  que un PATCH pueda pasar de evento con hora a evento de día completo. */
  function googleTimes({ start, end, allDay }) {
    if (allDay) {
      return {
        start: { date: fmtDate(start), dateTime: null, timeZone: null },
        end: { date: fmtDate(end), dateTime: null, timeZone: null },
      };
    }
    return {
      start: { dateTime: start.toISOString(), timeZone: TZ, date: null },
      end: { dateTime: end.toISOString(), timeZone: TZ, date: null },
    };
  }

  const stripNulls = (obj) => JSON.parse(JSON.stringify(obj, (k, v) => (v === null ? undefined : v)));

  // ── Formulario ─────────────────────────────────────────────
  function buildColorOptions() {
    const add = (value, bg, title) => {
      const label = document.createElement('label');
      label.className = 'swatch';
      label.title = title;
      label.innerHTML = `<input type="radio" name="color" value="${value}"><span style="background:${bg}"></span>`;
      els.colorOptions.appendChild(label);
    };
    add('', 'var(--cal-color)', 'Color del calendario');
    for (const [id, c] of Object.entries(GOOGLE_COLORS)) add(id, c.bg, c.name);
  }

  function syncTimeInputs() {
    const allDay = f.allDay.checked;
    els.form.classList.toggle('all-day', allDay);
    f.startTime.required = !allDay;
    f.endTime.required = !allDay;
  }

  function setFormDisabled(disabled) {
    for (const el of els.form.elements) {
      if (el.matches('[data-close]')) continue;
      el.disabled = disabled;
    }
  }

  /**
   * Abre el formulario.
   *  - Nuevo: openDialog({ start, end, allDay })
   *  - Editar: openDialog({ fcEvent })
   */
  function openDialog({ fcEvent = null, start, end, allDay = false, meet = false, title = '' } = {}) {
    closePopover();
    els.form.reset();
    deleteArmed = false;
    els.deleteBtn.textContent = 'Eliminar';
    els.colorOptions.style.setProperty('--cal-color', calendarColor);

    const g = fcEvent?.extendedProps.google || null;
    editing = fcEvent ? { fcEvent, google: g } : null;

    if (fcEvent) {
      allDay = fcEvent.allDay;
      start = fcEvent.start;
      end = fcEvent.end || (allDay ? addDays(start, 1) : addMinutes(start, 60));
    } else {
      start = start || roundToNextHalfHour(new Date());
      end = end || (allDay ? addDays(start, 1) : addMinutes(start, 60));
    }

    // En Google el fin de un evento de día completo es exclusivo: en el
    // formulario mostramos el último día incluido.
    const endShown = allDay ? addDays(end, -1) : end;

    f.title.value = g?.summary || title;
    f.meet.checked = g ? !!(g.hangoutLink || g.conferenceData) : meet;
    f.guests.value = (g?.attendees || []).filter((a) => !a.self && !a.resource).map((a) => a.email).join(', ');
    f.notify.checked = true;
    const meetA = els.meetLink.querySelector('a');
    els.meetLink.hidden = !g?.hangoutLink;
    if (g?.hangoutLink) { meetA.href = g.hangoutLink; meetA.textContent = g.hangoutLink.replace(/^https?:\/\//, ''); }
    syncNotifyField();
    f.allDay.checked = allDay;
    f.startDate.value = fmtDate(start);
    f.endDate.value = fmtDate(endShown < start ? start : endShown);
    f.startTime.value = allDay ? '09:00' : fmtTime(start);
    f.endTime.value = allDay ? '10:00' : fmtTime(end);
    f.location.value = g?.location || '';
    f.description.value = g?.description || '';
    const colorInput = els.form.querySelector(`input[name="color"][value="${g?.colorId || ''}"]`);
    if (colorInput) colorInput.checked = true;

    const isInstance = !!g?.recurringEventId;
    const isSeriesMaster = !!g?.recurrence;
    const editable = fcEvent ? isEditable(g) : calendarWritable;

    els.dialogTitle.textContent = !fcEvent ? (meet ? 'Nueva reunión de Google Meet' : 'Nuevo evento') : editable ? 'Editar evento' : 'Detalles del evento';
    els.readonlyNote.hidden = !fcEvent || editable;
    els.recurringNote.hidden = !isInstance;
    const isRoutine = !!routineKind(g);
    els.shiftNote.hidden = g?.extendedProperties?.private?.turnosSync !== '1' && !isRoutine;
    els.shiftNote.textContent = isRoutine
      ? 'Bloque de tu rutina. Si lo mueves o lo cambias a mano, la app respetará tu cambio la próxima vez que pulses «Rutina».'
      : 'Turno sincronizado desde el cuadrante. Si lo cambias a mano, la próxima sincronización puede sobrescribirlo.';
    els.repeatField.hidden = isInstance || isSeriesMaster;
    els.seriesField.hidden = !isInstance || !editable;
    els.deleteBtn.hidden = !fcEvent || !editable;
    els.saveBtn.hidden = !editable;
    els.openInGoogle.hidden = !g?.htmlLink;
    if (g?.htmlLink) els.openInGoogle.href = g.htmlLink;

    setFormDisabled(!editable);
    syncTimeInputs();
    els.dialog.showModal();
    if (editable) setTimeout(() => f.title.focus(), 30);
  }

  function closeDialog() {
    els.dialog.close();
    editing = null;
    calendar?.unselect();
  }

  function roundToNextHalfHour(d) {
    const x = new Date(d);
    x.setSeconds(0, 0);
    x.setMinutes(x.getMinutes() <= 30 ? 30 : 60);
    return x;
  }

  /** Lee y valida el formulario. Devuelve el cuerpo para la API o lanza un error. */
  function readForm() {
    const allDay = f.allDay.checked;
    if (!f.startDate.value || !f.endDate.value) throw new Error('Indica la fecha de inicio y de fin.');

    let start, end;
    if (allDay) {
      start = parseDate(f.startDate.value);
      const lastDay = parseDate(f.endDate.value);
      if (lastDay < start) throw new Error('La fecha de fin no puede ser anterior a la de inicio.');
      end = addDays(lastDay, 1);
    } else {
      if (!f.startTime.value || !f.endTime.value) throw new Error('Indica la hora de inicio y de fin.');
      start = new Date(`${f.startDate.value}T${f.startTime.value}`);
      end = new Date(`${f.endDate.value}T${f.endTime.value}`);
      if (end <= start) throw new Error('El fin tiene que ser posterior al inicio.');
    }

    const body = {
      summary: f.title.value.trim() || '(Sin título)',
      location: f.location.value.trim(),
      description: f.description.value.trim(),
      colorId: els.form.querySelector('input[name="color"]:checked')?.value || null,
      ...googleTimes({ start, end, allDay }),
    };
    if (!els.repeatField.hidden && f.repeat.value) {
      body.recurrence = [`RRULE:FREQ=${f.repeat.value}`];
    }

    // Invitados: conserva las respuestas de los que ya estaban.
    const orig = editing?.google || null;
    const emails = [...new Set(f.guests.value.split(/[,;\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean))];
    const bad = emails.find((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad) throw new Error(`Este email no es válido: ${bad}`);
    const prev = new Map((orig?.attendees || []).map((a) => [a.email.toLowerCase(), a]));
    const keep = (orig?.attendees || []).filter((a) => a.self || a.resource);
    const attendees = [...keep, ...emails.filter((e) => !keep.some((k) => k.email.toLowerCase() === e)).map((e) => prev.get(e) || { email: e })];
    if (emails.length || orig?.attendees?.length) body.attendees = attendees;

    // Google Meet
    const hadMeet = !!(orig?.hangoutLink || orig?.conferenceData);
    if (f.meet.checked && !hadMeet) {
      body.conferenceData = { createRequest: { requestId: uuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
    } else if (!f.meet.checked && hadMeet) {
      body.conferenceData = null;
    }

    const notify = emails.length > 0 && f.notify.checked;
    return { body, query: { conferenceDataVersion: 1, sendUpdates: notify ? 'all' : 'none' }, withMeet: f.meet.checked && !hadMeet };
  }

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  function syncNotifyField() {
    els.notifyField.hidden = !f.guests.value.trim();
  }

  function setBusy(busy) {
    els.saveBtn.disabled = busy;
    els.deleteBtn.disabled = busy;
    els.saveBtn.textContent = busy ? 'Guardando…' : 'Guardar';
  }

  function handleError(err) {
    console.error(err);
    if (err instanceof AuthError) {
      toast(err.message === 'Sesión de Google no válida' ? 'Sesión caducada: pulsa «Reconectar» y vuelve a intentarlo.' : err.message, 'error');
    } else {
      toast(err.message || 'Algo ha fallado.', 'error');
    }
  }

  // Crear / guardar
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    let form;
    try { form = readForm(); } catch (err) { return toast(err.message, 'error'); }
    const { body, query, withMeet } = form;

    // Pedir el token AQUÍ, sincrónicamente dentro del clic (evita bloqueo del pop-up).
    const tokenReady = ensureToken(true);
    setBusy(true);
    (async () => {
      try {
        await tokenReady;
        let saved;
        if (editing) {
          saved = await api(eventPath(editing.google.id), { method: 'PATCH', body, query });
        } else {
          saved = await api(calPath(), { method: 'POST', body: stripNulls(body), query });
        }
        const invited = query.sendUpdates === 'all' ? ' · invitaciones enviadas' : '';
        toast(withMeet && saved?.hangoutLink
          ? `Reunión de Meet lista${invited}`
          : `${editing ? 'Evento actualizado' : 'Evento creado'}${invited}`);
        closeDialog();
        calendar.refetchEvents();
      } catch (err) {
        handleError(err);
      } finally {
        setBusy(false);
      }
    })();
  });

  // Eliminar (pide confirmación con un segundo clic)
  els.deleteBtn.addEventListener('click', () => {
    if (!editing) return;
    if (!deleteArmed) {
      deleteArmed = true;
      els.deleteBtn.textContent = '¿Seguro? Pulsa otra vez';
      return;
    }
    const g = editing.google;
    const scope = f.deleteSeries.checked && g.recurringEventId ? 'series' : 'one';
    const done = deleteEvent(g, scope); // dentro del clic
    setBusy(true);
    (async () => {
      try {
        const res = await done;
        toast(res === 'declined' ? 'Invitación rechazada' : scope === 'series' ? 'Serie eliminada' : 'Evento eliminado');
        closeDialog();
        calendar.refetchEvents();
      } catch (err) {
        if (err.status === 410) { closeDialog(); calendar.refetchEvents(); }
        handleError(err);
      } finally {
        setBusy(false);
      }
    })();
  });

  els.form.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeDialog));
  els.dialog.addEventListener('cancel', () => { editing = null; calendar?.unselect(); });
  els.dialog.addEventListener('click', (e) => { if (e.target === els.dialog) closeDialog(); });
  f.allDay.addEventListener('change', syncTimeInputs);
  f.guests.addEventListener('input', syncNotifyField);
  els.form.querySelector('[data-copy-meet]').addEventListener('click', () => {
    copyText(els.meetLink.querySelector('a').href);
  });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Enlace copiado'); }
    catch { toast('No se pudo copiar el enlace', 'error'); }
  }
  f.startDate.addEventListener('change', () => {
    if (f.endDate.value < f.startDate.value) f.endDate.value = f.startDate.value;
  });

  // ── Arrastrar y redimensionar ──────────────────────────────
  function onMoveOrResize(info) {
    const ev = info.event;
    const allDay = ev.allDay;
    const start = ev.start;
    const end = ev.end || (allDay ? addDays(start, 1) : addMinutes(start, 60));
    const tokenReady = ensureToken(true);
    (async () => {
      try {
        await tokenReady;
        const g = ev.extendedProps.google || {};
        const hasGuests = (g.attendees || []).some((a) => !a.self && !a.resource);
        await api(eventPath(ev.id), { method: 'PATCH', body: googleTimes({ start, end, allDay }), query: { sendUpdates: hasGuests ? 'all' : 'none' } });
        toast(info.event.extendedProps.google?.recurringEventId ? 'Repetición movida' : 'Evento movido');
        calendar.refetchEvents();
      } catch (err) {
        info.revert();
        handleError(err);
      }
    })();
  }

  // ── Calendario (FullCalendar) ──────────────────────────────
  const mqMobile = window.matchMedia('(max-width: 700px)');
  const isMobile = () => mqMobile.matches;
  const DESKTOP_TOOLBAR = { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,timeGridDay,listWeek' };
  const MOBILE_TOOLBAR = { left: 'today', center: 'title', right: 'prev,next' };
  // Vistas equivalentes al cambiar entre móvil y escritorio
  const TO_MOBILE = { timeGridWeek: 'timeGrid3Day', listWeek: 'listTwoWeeks' };
  const TO_DESKTOP = { timeGrid3Day: 'timeGridWeek', listTwoWeeks: 'listWeek' };

  function createCalendar() {
    const narrow = isMobile();
    document.body.classList.toggle('is-mobile', narrow);
    calendar = new FullCalendar.Calendar(document.getElementById('calendar'), {
      locale: 'es',
      firstDay: 1,
      timeZone: 'local',
      height: '100%',
      initialView: narrow ? 'listTwoWeeks' : 'dayGridMonth',
      headerToolbar: narrow ? MOBILE_TOOLBAR : DESKTOP_TOOLBAR,
      footerToolbar: false,
      views: {
        timeGrid3Day: { type: 'timeGrid', duration: { days: 3 }, buttonText: '3 días', dayHeaderFormat: { weekday: 'short', day: 'numeric' } },
        listTwoWeeks: { type: 'list', duration: { days: 14 }, buttonText: 'Agenda' },
        timeGridDay: { dayHeaderFormat: { weekday: 'long', day: 'numeric', month: 'long' }, titleFormat: { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' } },
        dayGridMonth: { dayHeaderFormat: { weekday: narrow ? 'narrow' : 'short' } },
      },
      longPressDelay: 350,
      selectLongPressDelay: 350,
      eventLongPressDelay: 450,
      dateClick: (info) => {
        // En el móvil, tocar un día del mes abre ese día (mantener pulsado crea un evento).
        if (isMobile() && info.view.type === 'dayGridMonth') calendar.changeView('timeGridDay', info.date);
      },
      nowIndicator: true,
      navLinks: true,
      dayMaxEvents: true, fixedWeekCount: false,
      selectable: calendarWritable,
      selectMirror: true,
      editable: true,
      eventColor: calendarColor,
      eventDisplay: 'block',
      // Un evento que acaba antes de las 09:00 del día siguiente (p. ej. un
      // turno de noche 23:00–07:00) se pinta solo en el día en que empieza.
      nextDayThreshold: '09:00:00',
      scrollTime: '07:00:00',
      slotDuration: '00:30:00',
      expandRows: true,
      eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
      slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
      eventContent: renderEventContent,
      eventMinHeight: 20,
      eventDidMount: (arg) => {
        arg.el.title = arg.event.title;
        arg.el.style.setProperty('--evc', eventColor(arg.event));
        // En la agenda, un turno de noche mostraría "23:00 - 00:00": ponemos el horario real.
        const { start, end, allDay } = arg.event;
        const cell = arg.el.querySelector('.fc-list-event-time');
        if (cell && !allDay) {
          const e = end || addMinutes(start, 60);
          cell.innerHTML = `<span class="t1">${fmtClock(start)}</span><span class="t2">${fmtClock(e)}</span>`;
        }
      },
      datesSet: (info) => {
        closePopover();
        // En la vista de mes se ocultan sueño, meditación y lectura: al cambiar de vista se recargan.
        if (lastViewType && lastViewType !== info.view.type && (lastViewType === 'dayGridMonth' || info.view.type === 'dayGridMonth')) {
          setTimeout(() => calendar.refetchEvents(), 0);
        }
        lastViewType = info.view.type;
        updateBottomNav(info.view.type);
      },

      events: async (info, success, failure) => {
        setSync('loading');
        try {
          const items = await listEvents(info.start, info.end);
          const monthView = calendar?.view?.type === 'dayGridMonth';
          const minor = new Set(['sleep', 'nap', 'meditate', 'read', 'walk']);
          success(items.filter((g) => !(monthView && minor.has(routineKind(g)))).map(toFcEvent));
          setSync('ok');
          updateNextShift();
        } catch (err) {
          failure(err);
          setSync(err instanceof AuthError ? 'offline' : 'error');
          if (!(err instanceof AuthError)) handleError(err);
        }
      },

      select: (info) => {
        // Un clic fuera de la tarjeta solo la cierra (como en Google Calendar).
        if (!els.pop.hidden || Date.now() - lastPopClose < 500) { closePopover(); calendar.unselect(); return; }
        let { start, end } = info;
        // Un clic en la vista semana/día selecciona 30 min: lo ampliamos a 1 h.
        if (!info.allDay && end - start <= 30 * 60000) end = addMinutes(start, 60);
        openDialog({ start, end, allDay: info.allDay });
      },
      eventClick: (info) => {
        info.jsEvent.preventDefault();
        info.jsEvent.stopPropagation();
        openPopover(info.event, info.el);
      },
      eventDrop: onMoveOrResize,
      eventResize: onMoveOrResize,
    });
    calendar.render();
  }

  // ── Tarjeta de evento (popover) ────────────────────────────
  let popEvent = null;
  let lastPopClose = 0;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const fmtClock = (d) => d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  function fmtRange(ev) {
    const s = ev.start;
    const long = { weekday: 'long', day: 'numeric', month: 'long' };
    if (ev.allDay) {
      const last = ev.end ? addDays(ev.end, -1) : s;
      return fmtDate(last) === fmtDate(s)
        ? `${cap(s.toLocaleDateString('es-ES', long))} · Todo el día`
        : `${cap(s.toLocaleDateString('es-ES', long))} – ${last.toLocaleDateString('es-ES', long)}`;
    }
    const e = ev.end || addMinutes(s, 60);
    const nextDay = fmtDate(s) !== fmtDate(e) ? ` <span class="muted">(${e.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })})</span>` : '';
    return `${cap(s.toLocaleDateString('es-ES', long))}<br><strong>${fmtClock(s)} – ${fmtClock(e)}</strong>${nextDay}`;
  }

  const plainText = (html) => {
    const d = document.createElement('div');
    d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n');
    return d.textContent.trim();
  };

  function eventColor(fcEvent) {
    const g = fcEvent.extendedProps.google || {};
    const shift = shiftOf(g);
    if (shift) return { morning: '#f59e0b', evening: '#f97316', night: '#6366f1' }[shift.kind];
    const rk = routineKind(g);
    if (rk) return { sleep: '#a78bfa', nap: '#a78bfa', train: '#ef4444', study: '#10b981', meditate: '#14b8a6', read: '#ec4899', walk: '#f59e0b', rest: '#84cc16' }[rk];
    return (g.colorId && GOOGLE_COLORS[g.colorId]?.bg) || calendarColor;
  }

  function renderPopover(confirming = false) {
    const ev = popEvent;
    const g = ev.extendedProps.google || {};
    const perm = permission(g);
    const shift = shiftOf(g);
    const me = selfAttendee(g);
    const guests = (g.attendees || []).filter((a) => !a.resource);
    const invite = isInvite(g);
    const organizerName = g.organizer?.displayName || g.organizer?.email || '';
    const desc = plainText(g.description);
    const deleteLabel = invite ? 'Quitar de mi calendario' : 'Eliminar';
    const notifyGuests = !invite && guests.some((a) => !a.self);
    const rsvp = (status, label) => `<button type="button" class="rsvp-btn${me?.responseStatus === status ? ' active' : ''}" data-rsvp="${status}">${label}</button>`;

    let actions;
    if (confirming) {
      actions = `
        <div class="pop-confirm">
          <span>${invite ? '¿Quitar este evento de tu calendario?' : notifyGuests ? '¿Eliminar y avisar a los invitados?' : '¿Eliminar este evento?'}</span>
          <div class="pop-confirm-btns">
            <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-delete">Cancelar</button>
            ${g.recurringEventId && !invite ? '<button type="button" class="btn btn-danger btn-sm" data-action="confirm-delete" data-scope="series">Toda la serie</button>' : ''}
            <button type="button" class="btn btn-danger-solid btn-sm" data-action="confirm-delete" data-scope="one">${g.recurringEventId && !invite ? 'Solo este' : deleteLabel}</button>
          </div>
        </div>`;
    } else {
      actions = `
        <div class="pop-actions">
          ${perm === 'full' ? '<button type="button" class="btn btn-ghost btn-sm" data-action="edit">✏️ Editar</button>' : ''}
          ${perm !== 'none' ? `<button type="button" class="btn btn-danger btn-sm" data-action="delete">🗑️ ${deleteLabel}</button>` : ''}
          <span class="spacer"></span>
          ${g.htmlLink ? `<a class="btn btn-ghost btn-sm" href="${esc(g.htmlLink)}" target="_blank" rel="noopener" title="Abrir en Google Calendar">Google ↗</a>` : ''}
        </div>`;
    }

    els.pop.style.setProperty('--ev-color', eventColor(ev));
    els.pop.innerHTML = `
      <div class="pop-handle" aria-hidden="true"></div>
      <div class="pop-head">
        <span class="pop-badge">${shift ? shift.icon : g.hangoutLink ? '🎥' : ''}</span>
        <h3>${esc(ev.title)}</h3>
        <button type="button" class="btn btn-ghost btn-icon" data-action="close" aria-label="Cerrar">✕</button>
      </div>
      <div class="pop-body">
        <div class="pop-row"><span class="pop-ico">🕒</span><div>${fmtRange(ev)}</div></div>
        ${shift ? `<div class="pop-row"><span class="pop-ico">🏭</span><div>Turno <strong>${esc(g.extendedProperties.private.turnoCode)}</strong> · sincronizado del cuadrante</div></div>` : ''}
        ${routineKind(g) ? '<div class="pop-row"><span class="pop-ico">🧩</span><div>Bloque de tu rutina · si lo cambias a mano, se respeta</div></div>' : ''}
        ${g.location && !shift ? `<div class="pop-row"><span class="pop-ico">📍</span><div>${esc(g.location)}</div></div>` : ''}
        ${g.hangoutLink ? `
          <div class="pop-row pop-meet">
            <a class="btn btn-meet btn-sm" href="${esc(g.hangoutLink)}" target="_blank" rel="noopener">🎥 Unirse con Google Meet</a>
            <button type="button" class="btn btn-ghost btn-sm" data-action="copy-meet">Copiar enlace</button>
          </div>` : ''}
        ${guests.length ? `<div class="pop-row"><span class="pop-ico">👥</span><div>${guests.length} invitado${guests.length === 1 ? '' : 's'}${invite && organizerName ? ` · organiza <strong>${esc(organizerName)}</strong>` : ''}</div></div>` : ''}
        ${invite && me && perm !== 'none' ? `
          <div class="pop-rsvp"><span>¿Asistirás?</span>${rsvp('accepted', 'Sí')}${rsvp('declined', 'No')}${rsvp('tentative', 'Quizás')}</div>` : ''}
        ${desc && !shift && !routineKind(g) ? `<div class="pop-desc">${esc(desc.length > 280 ? desc.slice(0, 280) + '…' : desc)}</div>` : ''}
        ${g.eventType === 'fromGmail' ? '<p class="note">Evento creado automáticamente desde Gmail: puedes quitarlo, pero no editarlo.</p>' : ''}
      </div>
      ${actions}`;
  }

  function openPopover(fcEvent, anchor) {
    popEvent = fcEvent;
    renderPopover();
    const pop = els.pop;
    pop.hidden = false;
    pop.classList.remove('show');
    if (window.matchMedia('(max-width: 700px)').matches) {
      pop.classList.add('sheet');
      pop.style.left = pop.style.top = '';
    } else {
      pop.classList.remove('sheet');
      const r = anchor.getBoundingClientRect();
      const pw = pop.offsetWidth;
      const ph = pop.offsetHeight;
      const m = 10;
      let left = r.right + m;
      let top = r.top;
      if (left + pw > innerWidth - m) left = r.left - pw - m;
      if (left < m) { left = Math.min(Math.max(m, r.left), innerWidth - pw - m); top = r.bottom + m; }
      if (top + ph > innerHeight - m) top = Math.max(m, innerHeight - ph - m);
      pop.style.left = `${left}px`;
      pop.style.top = `${Math.max(m, top)}px`;
    }
    requestAnimationFrame(() => pop.classList.add('show'));
  }

  function closePopover() {
    if (els.pop.hidden) return;
    els.pop.hidden = true;
    els.pop.classList.remove('show');
    popEvent = null;
    lastPopClose = Date.now();
  }

  /** Elimina un evento. Si es una invitación, lo quita de tu calendario
   *  (y si Google no lo permite, la rechaza). Llamar dentro del clic. */
  function deleteEvent(g, scope = 'one') {
    const invite = isInvite(g);
    const id = scope === 'series' && g.recurringEventId ? g.recurringEventId : g.id;
    const notify = !invite && (g.attendees || []).some((a) => !a.self && !a.resource);
    return api(eventPath(id), { method: 'DELETE', query: { sendUpdates: notify ? 'all' : 'none' } })
      .then(() => 'deleted')
      .catch((err) => {
        if (err.status === 404 || err.status === 410) return 'deleted';
        if (invite && err.status === 403) return respond(g, 'declined').then(() => 'declined');
        throw err;
      });
  }

  function respond(g, status) {
    const attendees = (g.attendees || []).map((a) => (a.self ? { ...a, responseStatus: status } : a));
    return api(eventPath(g.id), { method: 'PATCH', body: { attendees }, query: { sendUpdates: 'all' } });
  }

  els.pop.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action], [data-rsvp]');
    if (!btn || !popEvent) return;
    const g = popEvent.extendedProps.google || {};
    const action = btn.dataset.action;

    if (action === 'close') return closePopover();
    if (action === 'edit') return openDialog({ fcEvent: popEvent });
    if (action === 'delete') return renderPopover(true);
    if (action === 'cancel-delete') return renderPopover(false);
    if (action === 'copy-meet') return copyText(g.hangoutLink);

    if (action === 'confirm-delete') {
      const scope = btn.dataset.scope;
      const done = deleteEvent(g, scope); // sincrónico dentro del clic
      els.pop.querySelectorAll('button').forEach((b) => (b.disabled = true));
      done.then((res) => {
        closePopover();
        toast(res === 'declined' ? 'Invitación rechazada' : scope === 'series' ? 'Serie eliminada' : isInvite(g) ? 'Quitado de tu calendario' : 'Evento eliminado');
      }).catch(handleError).finally(() => calendar.refetchEvents());
      return;
    }

    if (btn.dataset.rsvp) {
      const status = btn.dataset.rsvp;
      const done = respond(g, status);
      els.pop.querySelectorAll('.rsvp-btn').forEach((b) => b.classList.toggle('active', b === btn));
      done.then(() => {
        toast({ accepted: 'Has confirmado tu asistencia', declined: 'Has rechazado la invitación', tentative: 'Respondido: quizás' }[status]);
        calendar.refetchEvents();
      }).catch(handleError);
    }
  });

  // Cerrar la tarjeta al hacer clic fuera, con Esc o al hacer scroll del calendario
  document.addEventListener('mousedown', (e) => {
    if (els.pop.hidden || els.pop.contains(e.target) || e.target.closest('.fc-event')) return;
    closePopover();
  });
  document.addEventListener('keydown', (e) => {
    if (els.pop.hidden || els.dialog.open) return;
    if (e.key === 'Escape') closePopover();
    if ((e.key === 'Delete' || e.key === 'Backspace') && popEvent && permission(popEvent.extendedProps.google || {}) !== 'none') {
      e.preventDefault();
      renderPopover(true);
    }
  });
  window.addEventListener('resize', () => { if (!isMobile()) closePopover(); });
  document.getElementById('calendar').addEventListener('scroll', closePopover, true);

  // ── Próximo turno (chip de la cabecera) ────────────────────
  let nextShiftDate = null;
  async function updateNextShift() {
    if (!CFG.TURNOS || !tokenValid()) return;
    try {
      const data = await api(calPath(), {
        interactive: false,
        query: {
          privateExtendedProperty: 'turnosSync=1',
          timeMin: new Date().toISOString(),
          singleEvents: 'true',
          orderBy: 'startTime',
          maxResults: 1,
        },
      });
      const g = data.items?.[0];
      const shift = shiftOf(g);
      if (!g || !shift) { els.nextShift.hidden = true; return; }
      const start = new Date(g.start.dateTime);
      const end = new Date(g.end.dateTime);
      const now = new Date();
      const today = fmtDate(now);
      const dayLabel = start <= now ? 'ahora' : fmtDate(start) === today ? 'hoy'
        : fmtDate(start) === fmtDate(addDays(now, 1)) ? 'mañana'
          : start.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
      nextShiftDate = start;
      els.nextShift.className = `next-shift shift-${shift.kind}`;
      els.nextShift.innerHTML = `<span class="ns-ico">${shift.icon}</span><span class="ns-text"><small>${start <= now ? 'En turno' : 'Próximo turno'}</small>${shift.label} ${shift.place} · ${dayLabel} ${start <= now ? `hasta ${fmtClock(end)}` : fmtClock(start)}</span>`;
      els.nextShift.hidden = false;
    } catch { /* no es crítico */ }
  }
  els.nextShift.addEventListener('click', () => {
    if (!nextShiftDate || !calendar) return;
    const target = calendar.view.type.startsWith('list') ? calendar.view.type : isMobile() ? 'timeGridDay' : 'timeGridWeek';
    calendar.changeView(target, nextShiftDate);
  });

  // ── Reunión de Google Meet ─────────────────────────────────
  els.meetBtn.addEventListener('click', () => {
    const start = roundToNextHalfHour(new Date());
    openDialog({ start, end: addMinutes(start, 30), meet: true, title: 'Reunión' });
  });

  // ── Sincronización de turnos de trabajo ────────────────────
  //  Lee el .ics que descargas del cuadrante (o texto pegado) con SOLO los turnos del operador
  //  configurado y la refleja en el calendario: crea los turnos nuevos,
  //  corrige los cambiados y borra los que ya no están en el cuadrante.
  //  Cada turno lleva una marca privada (turnosSync) para no tocar nunca
  //  tus otros eventos ni duplicar turnos al sincronizar varias veces.
  const SHIFT_TYPES = {
    MA: { label: 'Mañana', place: 'Arteixo', start: '07:00', end: '15:00', colorId: '5', kind: 'morning', icon: '☀️' },
    ML: { label: 'Mañana', place: 'Laracha', start: '07:00', end: '15:00', colorId: '5', kind: 'morning', icon: '☀️' },
    TA: { label: 'Tarde', place: 'Arteixo', start: '15:00', end: '23:00', colorId: '6', kind: 'evening', icon: '🌇' },
    TL: { label: 'Tarde', place: 'Laracha', start: '15:00', end: '23:00', colorId: '6', kind: 'evening', icon: '🌇' },
    NA: { label: 'Noche', place: 'Arteixo', start: '23:00', end: '07:00', colorId: '9', kind: 'night', icon: '🌙' },
    NL: { label: 'Noche', place: 'Laracha', start: '23:00', end: '07:00', colorId: '9', kind: 'night', icon: '🌙' },
  };
  const SHIFT_TAG = 'turnosSync';
  const normName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const fmtHuman = (iso) => parseDate(iso).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
  let shiftPlan = null;

  /** Archivo .ics que descarga el cuadrante («Descargar .ics» con tu operador
   *  elegido). Cada evento: DTSTART:AAAAMMDDTHH0000 y SUMMARY:«ML · Mañana». */
  function parseShiftsIcs(text) {
    const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const seen = new Map();
    const unknown = new Set();
    let cur = null;
    for (const line of lines) {
      if (line === 'BEGIN:VEVENT') cur = {};
      else if (line === 'END:VEVENT') {
        if (cur?.date && cur.code) {
          if (SHIFT_TYPES[cur.code]) seen.set(cur.date, cur.code); else unknown.add(cur.code);
        }
        cur = null;
      } else if (cur) {
        const m = /^DTSTART[^:]*:(\d{4})(\d{2})(\d{2})/.exec(line);
        if (m) cur.date = `${m[1]}-${m[2]}-${m[3]}`;
        const sm = /^SUMMARY[^:]*:\s*([A-Za-z]{2})\b/.exec(line);
        if (sm) cur.code = sm[1].toUpperCase();
      }
    }
    const shifts = [...seen.entries()].sort().map(([date, code]) => ({ date, code }));
    return { shifts, unknown: [...unknown], undated: 0, firstDate: shifts[0]?.date || null, lastDate: shifts[shifts.length - 1]?.date || null };
  }

  const parseShiftsInput = (text) => (/BEGIN:VCALENDAR/i.test(text) ? parseShiftsIcs(text) : parseShiftsText(text));

  /** Turnos pegados a mano. Acepta líneas como «2027-01-11 ML», «11/01/2027 ML»
   *  o el formato compacto «270111ML». Devuelve los turnos y el rango cubierto. */
  function parseShiftsText(text) {
    const shifts = [];
    const unknown = new Set();
    const seen = new Map();
    const push = (iso, code) => {
      code = code.toUpperCase();
      if (!SHIFT_TYPES[code]) { unknown.add(code); return; }
      seen.set(iso, code);
    };
    const re = /(\d{4})-(\d{2})-(\d{2})\s*[:;,\s]\s*([A-Za-z]{2})|(\d{1,2})\/(\d{1,2})\/(\d{4})\s*[:;,\s]\s*([A-Za-z]{2})|\b(\d{2})(\d{2})(\d{2})([A-Za-z]{2})\b/g;
    let m;
    while ((m = re.exec(text))) {
      if (m[1]) push(`${m[1]}-${m[2]}-${m[3]}`, m[4]);
      else if (m[5]) push(`${m[7]}-${pad(+m[6])}-${pad(+m[5])}`, m[8]);
      else push(`20${m[9]}-${m[10]}-${m[11]}`, m[12]);
    }
    for (const [date, code] of [...seen.entries()].sort()) shifts.push({ date, code });
    const dates = shifts.map((s) => s.date);
    // «hasta 2027-01-31»: los días sin turno hasta esa fecha son libres
    const until = /hasta\s+(\d{4}-\d{2}-\d{2})/i.exec(text)?.[1] || null;
    let lastDate = dates[dates.length - 1] || null;
    if (until && (!lastDate || until > lastDate)) lastDate = until;
    return { shifts, unknown: [...unknown], undated: 0, firstDate: dates[0] || null, lastDate };
  }

  const horizonDays = () => Math.max(7, Number(CFG.TURNOS?.DIAS_A_FUTURO ?? 56));

  /** Turnos que ya están en tu calendario (sincronizados por la app o con título de turno). */
  async function shiftsFromCalendar(from, to) {
    const events = await listEvents(parseDate(from), addDays(parseDate(to), 1));
    const byDate = new Map();
    for (const g of events) {
      if (!g.start?.dateTime) continue;
      let code = g.extendedProperties?.private?.turnoCode;
      if (!code && isWorkShift(g)) {
        const t = (g.summary || '').toLowerCase();
        const letter = /mañana/.test(t) ? 'M' : /tarde/.test(t) ? 'T' : /noche/.test(t) ? 'N' : null;
        const place = /laracha/.test(t) || /laracha/i.test(g.location || '') ? 'L' : 'A';
        if (letter) code = letter + place;
      }
      if (!code || !SHIFT_TYPES[code]) continue;
      byDate.set(g.extendedProperties?.private?.turnoDate || fmtDate(new Date(g.start.dateTime)), code);
    }
    const shifts = [...byDate.entries()].sort().map(([date, code]) => ({ date, code }));
    return { shifts, lastDate: shifts.length ? shifts[shifts.length - 1].date : null };
  }

  function shiftEventBody(s, tz) {
    const t = SHIFT_TYPES[s.code];
    const endDate = t.end <= t.start ? fmtDate(addDays(parseDate(s.date), 1)) : s.date; // noche: acaba al día siguiente
    return {
      summary: `Turno ${t.label} · ${t.place}`,
      location: t.place,
      description: `Turno ${s.code}: ${t.label} ${t.place}, de ${t.start} a ${t.end}.\nSincronizado desde la planificación de operaciones. Si lo cambias a mano, la próxima sincronización puede sobrescribirlo.`,
      colorId: t.colorId,
      start: { dateTime: `${s.date}T${t.start}:00`, timeZone: tz },
      end: { dateTime: `${endDate}T${t.end}:00`, timeZone: tz },
      extendedProperties: {
        private: { [SHIFT_TAG]: '1', turnoDate: s.date, turnoCode: s.code, turnoOperador: CFG.TURNOS.OPERADOR },
      },
    };
  }

  async function listSyncedShiftEvents(fromDate) {
    const items = [];
    let pageToken;
    do {
      const data = await api(calPath(), {
        query: {
          privateExtendedProperty: `${SHIFT_TAG}=1`,
          timeMin: fromDate ? addDays(parseDate(fromDate), -1).toISOString() : undefined,
          singleEvents: 'true',
          maxResults: 2500,
          pageToken,
        },
      });
      items.push(...(data.items || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return items.filter((e) => {
      const d = e.extendedProperties?.private?.turnoDate || '';
      return e.status !== 'cancelled' && (!fromDate || d >= fromDate);
    });
  }

  async function buildShiftPlan(parsed) {
    const T = CFG.TURNOS;
    if (!parsed.shifts.length) throw new Error('No encuentro turnos en el archivo. Descarga el .ics desde el cuadrante con «Luis Martinez» elegido.');
    const fromDate = fmtDate(new Date());
    const toDate = parsed.lastDate;
    const wanted = parsed.shifts.filter((s) => s.date >= fromDate && s.date <= toDate);
    // Solo se comparan los días que cubre el archivo: lo de más allá no se toca.
    const existing = (await listSyncedShiftEvents(fromDate)).filter((e) => e.extendedProperties.private.turnoDate <= toDate);

    const byDate = new Map();
    for (const e of existing) {
      const d = e.extendedProperties.private.turnoDate;
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push(e);
    }

    const tz = T.ZONA_HORARIA || 'Europe/Madrid';
    const plan = { create: [], update: [], remove: [], same: 0, wanted, fromDate, toDate, ...parsed };
    for (const s of wanted) {
      const [first, ...dups] = byDate.get(s.date) || [];
      byDate.delete(s.date);
      plan.remove.push(...dups);
      const body = shiftEventBody(s, tz);
      if (!first) plan.create.push(body);
      else if (first.extendedProperties.private.turnoCode !== s.code) plan.update.push({ id: first.id, body });
      else plan.same++;
    }
    for (const list of byDate.values()) plan.remove.push(...list); // ya no están en el cuadrante
    return plan;
  }

  function renderShiftPlan(plan) {
    const calName = els.calSelect.selectedOptions[0]?.textContent || 'tu calendario';
    const nothing = !plan.create.length && !plan.update.length && !plan.remove.length;
    const next = plan.wanted.slice(0, 6).map((s) => {
      const t = SHIFT_TYPES[s.code];
      return `<li><strong>${esc(fmtHuman(s.date))}</strong> · ${t.label} ${t.place} <span class="muted">(${t.start}–${t.end})</span></li>`;
    }).join('');
    els.shiftsBody.innerHTML = `
      <p>Operador: <strong>${esc(CFG.TURNOS.OPERADOR)}</strong><br>Calendario: <strong>${esc(calName)}</strong></p>
      <p class="muted">Turnos del ${esc(fmtHuman(plan.fromDate))} al ${esc(fmtHuman(plan.toDate))}: <strong>${plan.wanted.length}</strong></p>
      <ul class="plan-list">
        <li><span>Nuevos</span><strong>${plan.create.length}</strong></li>
        <li><span>Cambiados</span><strong>${plan.update.length}</strong></li>
        <li><span>Ya no están en el cuadrante (se borran)</span><strong>${plan.remove.length}</strong></li>
        <li><span>Sin cambios</span><strong>${plan.same}</strong></li>
      </ul>
      ${next ? `<p class="muted">Próximos turnos:</p><ul class="next-list">${next}</ul>` : ''}
      ${plan.unknown.length ? `<p class="note">Códigos que no reconozco y se ignoran: ${esc(plan.unknown.join(', '))}</p>` : ''}
      ${plan.undated ? `<p class="note">${plan.undated} turno(s) al final del cuadrante no tienen fecha en el archivo y no se importan.</p>` : ''}
      ${nothing ? '<p class="note">Todo está al día: no hay nada que cambiar.</p>' : ''}`;
    els.shiftsConfirm.disabled = nothing;
    els.shiftsConfirm.textContent = 'Sincronizar';
  }

  async function withRetry(fn, tries = 4) {
    for (let i = 0; ; i++) {
      try {
        return await fn();
      } catch (err) {
        const retryable = err.status === 429 || err.status >= 500 || (err.status === 403 && /rateLimit/i.test(err.reason || ''));
        if (!retryable || i >= tries - 1) throw err;
        await new Promise((r) => setTimeout(r, 800 * 2 ** i));
      }
    }
  }

  async function applyShiftPlan(plan, progressBtn = els.shiftsConfirm) {
    const ops = [
      ...plan.remove.map((e) => () => api(eventPath(e.id), { method: 'DELETE' })
        .catch((err) => { if (err.status !== 404 && err.status !== 410) throw err; })),
      ...plan.update.map((u) => () => api(eventPath(u.id), { method: 'PATCH', body: u.body })),
      ...plan.create.map((b) => () => api(calPath(), { method: 'POST', body: b })),
    ];
    const total = ops.length;
    let done = 0;
    let failed = 0;
    const worker = async () => {
      while (ops.length) {
        const op = ops.shift();
        try {
          await withRetry(op);
        } catch (err) {
          if (err instanceof AuthError) throw err;
          failed++;
          console.error(err);
        }
        done++;
        progressBtn.textContent = `Sincronizando ${done}/${total}…`;
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    return { total, failed };
  }

  function renderShiftImport(errorMsg = '') {
    const page = CFG.TURNOS?.PAGINA || '';
    els.shiftsBody.innerHTML = `
      <ol class="import-steps">
        <li>Abre el <a href="${esc(page)}" target="_blank" rel="noopener">cuadrante de turnos</a>, elige <strong>${esc(CFG.TURNOS.OPERADOR)}</strong> y pulsa <strong>«Descargar .ics»</strong>.</li>
        <li>Elige aquí ese archivo:</li>
      </ol>
      <label class="file-drop">
        <input type="file" id="shifts-file" accept=".ics,text/calendar,.txt">
        <span>📂 Elegir archivo <em>turnos_….ics</em></span>
      </label>
      <details class="paste-box">
        <summary>…o pega los turnos como texto</summary>
        <textarea id="shifts-text" rows="5" placeholder="2027-01-11 ML&#10;2027-01-12 ML&#10;…"></textarea>
        <button type="button" class="btn btn-ghost" id="shifts-text-go">Leer turnos</button>
      </details>
      ${errorMsg ? `<p class="note error-note">${esc(errorMsg)}</p>` : ''}
      <p class="muted small">Solo se importan los turnos de hoy en adelante. La app solo lee el archivo que elijas.</p>`;
    const go = (text) => {
      els.shiftsBody.innerHTML = '<p class="muted">Comparando con tu calendario…</p>';
      (async () => {
        try {
          await ensureToken(false);
          shiftPlan = await buildShiftPlan(parseShiftsInput(text));
          renderShiftPlan(shiftPlan);
        } catch (err) {
          console.error(err);
          renderShiftImport(err instanceof AuthError ? 'Sesión caducada: pulsa «Reconectar» y vuelve a intentarlo.' : err.message);
        }
      })();
    };
    $('#shifts-file').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (f) go(await f.text());
    });
    $('#shifts-text-go').addEventListener('click', () => go($('#shifts-text').value));
  }

  els.shiftsBtn.addEventListener('click', () => {
    ensureToken(true).catch(() => {}); // dentro del clic: evita bloqueo del pop-up
    shiftPlan = null;
    els.shiftsConfirm.disabled = true;
    els.shiftsConfirm.textContent = 'Sincronizar';
    renderShiftImport();
    els.shiftsDialog.showModal();
  });

  els.shiftsConfirm.addEventListener('click', () => {
    if (!shiftPlan) return;
    const plan = shiftPlan;
    shiftPlan = null;
    const tokenReady = ensureToken(true);
    els.shiftsConfirm.disabled = true;
    (async () => {
      try {
        await tokenReady;
        const { total, failed } = await applyShiftPlan(plan);
        if (!failed) try { localStorage.setItem('mical.turnosHasta', plan.toDate); } catch { /* opcional */ }
        els.shiftsDialog.close();
        toast(failed
          ? `Turnos sincronizados, pero ${failed} cambio(s) fallaron. Pulsa «Turnos» otra vez para completarlo.`
          : `Turnos sincronizados (${total} cambio${total === 1 ? '' : 's'}).`, failed ? 'error' : 'ok');
      } catch (err) {
        els.shiftsDialog.close();
        handleError(err);
      } finally {
        calendar?.refetchEvents();
      }
    })();
  });

  els.shiftsDialog.querySelectorAll('[data-close-shifts]').forEach((b) => b.addEventListener('click', () => els.shiftsDialog.close()));
  els.shiftsDialog.addEventListener('click', (e) => { if (e.target === els.shiftsDialog) els.shiftsDialog.close(); });

  // ── Rutina personal (sueño, entreno, formación, meditación, lectura) ──
  //  Genera los bloques de cada día a partir de tus turnos y los refleja en
  //  el calendario. Cada bloque lleva una marca privada (rutinaSync) para
  //  recolocarlos sin duplicar cuando cambie el cuadrante.
  const ROUTINE_TAG = 'rutinaSync';
  const ROUTINE_KINDS = {
    sleep: { title: '😴 Sueño', colorId: '1', label: 'Sueño' },
    nap: { title: '😴 Siesta antes de la noche', colorId: '1', label: 'Siesta' },
    train: { title: '🏋️ Entrenamiento', colorId: '11', label: 'Entrenamiento' },
    study: { title: '📚 Formación', colorId: '10', label: 'Formación' },
    meditate: { title: '🧘 Meditación', colorId: '2', label: 'Meditación' },
    read: { title: '📖 Lectura', colorId: '4', label: 'Lectura' },
    walk: { title: '☀️ Paseo con luz natural', colorId: '5', label: 'Paseo' },
    rest: { title: '🌿 Día de descanso (sin formación)', colorId: '2', label: 'Descanso' },
  };
  const routineKind = (g) => g?.extendedProperties?.private?.rutinaKind || null;
  const hm = (h, m = 0) => h * 60 + m;
  const fmtHM = (mins) => `${pad(Math.floor((((mins % 1440) + 1440) % 1440) / 60))}:${pad(((mins % 60) + 60) % 60)}`;
  const fmtHours = (mins) => `${(Math.round(mins / 6) / 10).toString().replace('.', ',')} h`;
  const parseHM = (s, def) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? hm(+m[1], +m[2]) : def; };
  let routinePlan = null;

  /** Tipo de cada día: M (mañana), T (tarde), N1 (primera noche), Nc (noche
   *  seguida), P (libre tras noches) o L (libre). */
  function dayKinds(shifts, from, to) {
    const code = new Map(shifts.map((s) => [s.date, s.code]));
    const kindOf = (iso) => {
      const c = code.get(iso);
      const prev = code.get(fmtDate(addDays(parseDate(iso), -1)));
      const prevNight = !!prev && prev[0] === 'N';
      if (c) return c[0] === 'M' ? 'M' : c[0] === 'T' ? 'T' : prevNight ? 'Nc' : 'N1';
      return prevNight ? 'P' : 'L';
    };
    const days = [];
    for (let d = parseDate(from); fmtDate(d) <= to; d = addDays(d, 1)) {
      const iso = fmtDate(d);
      days.push({
        date: iso,
        kind: kindOf(iso),
        prev: kindOf(fmtDate(addDays(d, -1))),
        next: kindOf(fmtDate(addDays(d, 1))),
        next2: kindOf(fmtDate(addDays(d, 2))),
        code: code.get(iso) || null,
      });
    }
    return days;
  }

  const mondayOf = (iso) => { const dt = parseDate(iso); return fmtDate(addDays(dt, -((dt.getDay() + 6) % 7))); };

  /** Días de entreno por semana: primero libres, luego tardes libres tras turno de
   *  mañana y, solo si no hay otra opción, mañanas de turno de tarde. Nunca en
   *  noches ni en el día de recuperación, y sin días seguidos si se puede. */
  function pickTrainingDays(days, perWeek, clashes = () => false, done = new Set()) {
    // Preferencia: libre > tarde tras turno de mañana > mañana de turno de tarde.
    // Si con eso no llegan a 3 en la semana: mañana antes de la primera noche,
    // día de recuperación tras las noches y, en último caso, entre noches.
    const score = { L: 6, M: 5, T: 4, N1: 3, P: 2, Nc: 1 };
    const weeks = new Map();
    for (const d of days) {
      const mon = mondayOf(d.date);
      if (!weeks.has(mon)) weeks.set(mon, []);
      weeks.get(mon).push(d);
    }
    const chosen = new Set(done);              // entrenos ya hechos esta semana (antes de hoy)
    const has = (iso, delta) => chosen.has(fmtDate(addDays(parseDate(iso), delta)));
    const neighbours = (iso) => (has(iso, -1) ? 1 : 0) + (has(iso, 1) ? 1 : 0);
    const makesTriple = (iso) => (has(iso, -1) && has(iso, 1)) || (has(iso, -1) && has(iso, -2)) || (has(iso, 1) && has(iso, 2));
    for (const list of weeks.values()) {
      // Primero los días en que el entreno no choca con tus clases/eventos
      const mon = mondayOf(list[0].date);
      const usual = (d) => d.kind === 'L' || d.kind === 'M' || d.kind === 'T';
      const cands = list.filter((d) => score[d.kind])
        .sort((a, b) => (usual(b) - usual(a)) || clashes(a) - clashes(b) || score[b.kind] - score[a.kind] || a.date.localeCompare(b.date));
      let n = [...done].filter((iso) => mondayOf(iso) === mon).length;
      // Pasadas cada vez menos exigentes hasta llegar a los entrenos obligatorios
      const nearNights = (d) => d.kind === 'N1' || d.kind === 'P';
      const passes = [
        (d) => usual(d) && neighbours(d.date) === 0,
        (d) => usual(d) && !makesTriple(d.date),
        (d) => nearNights(d) && neighbours(d.date) === 0,
        (d) => nearNights(d) && !makesTriple(d.date),
        (d) => neighbours(d.date) === 0,
        (d) => !makesTriple(d.date),
        () => true,
      ];
      // Primero sin pisar tus clases/eventos; solo si no hay manera, aunque choque
      for (const ok of [...passes.map((p) => (d) => !clashes(d) && p(d)), ...passes]) {
        for (const d of cands) {
          if (n >= perWeek) break;
          if (chosen.has(d.date) || !ok(d)) continue;
          chosen.add(d.date);
          n++;
        }
      }
    }
    for (const iso of done) chosen.delete(iso);
    return chosen;
  }

  /** Un día de descanso por semana (sin formación): un libre sin entreno,
   *  preferiblemente domingo o sábado; si no hay, el día de recuperación. */
  function pickRestDays(days, trainDays) {
    const rest = new Set();
    const weeks = new Map();
    for (const d of days) {
      const mon = mondayOf(d.date);
      if (!weeks.has(mon)) weeks.set(mon, []);
      weeks.get(mon).push(d);
    }
    const pref = (iso) => ({ 0: 0, 6: 1 }[parseDate(iso).getDay()] ?? 2);
    for (const list of weeks.values()) {
      const free = list.filter((d) => d.kind === 'L' && !trainDays.has(d.date))
        .sort((a, b) => pref(a.date) - pref(b.date) || a.date.localeCompare(b.date));
      // Si no hay libre sin entreno: el día de recuperación o, en último caso, un libre con entreno (sin formación).
      const pick = free[0] || list.find((d) => d.kind === 'P') || list.find((d) => d.kind === 'L');
      if (pick) rest.add(pick.date);
    }
    return rest;
  }

  /** Hora de despertar (minutos) según el tipo de día. */
  function wakeTime(day, train, cfg) {
    const c = cfg.commute;
    switch (day.kind) {
      case 'M': return hm(7) - c - 60;                      // 05:15 con 45 min de trayecto
      case 'T': return train ? hm(23) + c + 30 + cfg.sleepTarget - 1440 : hm(8); // 07:45: 7,5 h tras acostarte a las 00:15
      case 'N1': return hm(8, 30);                          // sin despertador antes de la primera noche
      case 'Nc': return hm(7) + c + 30 + cfg.sleepTarget;   // 08:15 → 15:45 (7,5 h)
      case 'P': return hm(7) + c + 30 + 300;                // 08:15 → 13:15 (sueño corto de recuperación)
      default: {                                            // L: adelanto gradual antes de un bloque de mañanas
        let w = hm(8);
        if (day.next === 'M') w = hm(6, 15);
        else if (day.next === 'L' && day.next2 === 'M') w = hm(7);
        // Tras un turno de tarde te acuestas a las 00:15: no madrugar más de lo que permite dormir 7,5 h.
        if (day.prev === 'T') w = Math.max(w, hm(23) + c + 30 + cfg.sleepTarget - 1440);
        return w;
      }
    }
  }

  /** Bloques de un día en minutos desde las 00:00 de ese día (pueden pasar de 1440). */
  function routineBlocks(day, ctx) {
    const { train, rest, cfg } = ctx;
    const c = cfg.commute;
    const b = [];
    const add = (kind, start, end) => b.push({ kind, start, end });
    const wake = ctx.wake;
    let defaultBed = null;
    let lastEnd = 0;

    if (rest) b.push({ kind: 'rest', allDay: true, start: 0, end: 1440 });

    switch (day.kind) {
      case 'M': {
        const home = hm(15) + c;                              // 15:45
        add('meditate', wake, wake + 15);
        if (train) {
          const t0 = Math.max(home + 30, cfg.trainAfterMorning); // 16:30, cerca de casa
          add('train', t0, t0 + 180);
          lastEnd = t0 + 180 + cfg.afterGym;                  // 1 h para volver y aparcar
        } else {
          lastEnd = home;
        }
        defaultBed = hm(21, 45);
        break;
      }
      case 'T': {
        add('meditate', wake, wake + 15);
        if (train) { const t0 = ctx.trainStart ?? hm(9, 45); add('train', t0, t0 + 180); } // sales a trabajar a las 14:15
        lastEnd = hm(23) + c;                                 // en casa a las 23:45
        defaultBed = lastEnd + 30;
        break;
      }
      case 'L': {
        add('meditate', wake, wake + 15);
        if (train) { const t0 = ctx.trainStart ?? hm(10); add('train', t0, t0 + 180); lastEnd = t0 + 180 + cfg.afterGym; }
        else lastEnd = wake + 15;
        defaultBed = hm(23, 30);
        break;
      }
      case 'N1': {
        add('meditate', wake, wake + 15);
        if (train) { const t0 = ctx.trainStart ?? hm(10); add('train', t0, t0 + 180); }
        add('nap', hm(15, 30), hm(17, 30));                   // siesta de 2 h antes de la primera noche
        add('read', hm(20, 30), hm(21));
        break;
      }
      case 'Nc': {
        const sleepStart = hm(7) + c + 30;                    // 08:15
        add('sleep', sleepStart, wake);
        add('meditate', wake, wake + 15);
        if (train) {                                          // solo si no hay otro día esa semana
          const t0 = ctx.trainStart ?? hm(16, 15);
          add('train', t0, t0 + 180);
          add('read', t0 + 180 + cfg.afterGym, t0 + 180 + cfg.afterGym + 30);
        } else add('read', hm(20), hm(20, 30));
        break;
      }
      case 'P': {
        const sleepStart = hm(7) + c + 30;
        add('sleep', sleepStart, wake);                       // 5 h y a la cama pronto por la noche
        add('meditate', wake, wake + 15);
        if (train) {                                          // el entreno sustituye al paseo
          const t0 = ctx.trainStart ?? hm(14);
          add('train', t0, t0 + 180);
          lastEnd = t0 + 180 + cfg.afterGym;
        } else {
          add('walk', hm(14), hm(15));                        // luz natural para reajustar el reloj
          lastEnd = hm(15);
        }
        defaultBed = hm(22, 30);
        break;
      }
    }

    let warning = null;
    if (defaultBed !== null) {
      // Hora de acostarse: la habitual, o antes si al día siguiente madrugas,
      // pero nunca antes de terminar lo del día + la lectura.
      const readLen = day.kind === 'T' || day.kind === 'M' ? 20 : 30;
      const nextWake = ctx.wakeNext;
      let bed = defaultBed;
      if (nextWake != null) bed = Math.min(defaultBed, 1440 + nextWake - cfg.sleepTarget);
      bed = Math.max(bed, lastEnd + readLen + 10);
      const readEnd = bed - 5;
      add('read', readEnd - readLen, readEnd);
      const wakeNext = nextWake != null ? 1440 + nextWake : bed + cfg.sleepTarget;
      if (wakeNext - bed < cfg.sleepTarget) warning = `${fmtHuman(day.date)}: solo ${fmtHours(wakeNext - bed)} de sueño por el cambio de turno`;
      add('sleep', bed, wakeNext);
    }
    return { blocks: b, warning };
  }

  /** Huecos libres de un día (minutos desde las 00:00) entre que acabas de
   *  meditar y la lectura de la noche, quitando turno + trayecto, rutina y tus eventos. */
  function freeGaps(day, blocks, ownMins, shiftCode, cfg) {
    const reads = blocks.filter((b) => b.kind === 'read');
    const med = blocks.find((b) => b.kind === 'meditate');
    if (!med || !reads.length) return [];
    const winStart = med.end + 30;                            // desayunar / arrancar
    const winEnd = reads[reads.length - 1].start - 15;
    const busy = [];
    const pad = 15;
    for (const b of blocks) {
      if (b.allDay || b.kind === 'read' || b.kind === 'meditate') continue;
      busy.push([b.start - pad, b.end + (b.kind === 'train' ? cfg.afterGym : pad)]);
    }
    if (shiftCode) {
      const t = SHIFT_TYPES[shiftCode];
      const st = parseHM(t.start, 0);
      let en = parseHM(t.end, 0); if (en <= st) en += 1440;
      busy.push([st - cfg.commute - pad, en + cfg.commute + pad]);
    }
    for (const [a, b] of ownMins) busy.push([a - pad, b + pad]);
    busy.sort((x, y) => x[0] - y[0]);
    const gaps = [];
    let cur = winStart;
    for (const [a, b] of busy) {
      if (b <= cur) continue;
      if (a > cur) gaps.push([cur, Math.min(a, winEnd)]);
      cur = Math.max(cur, b);
      if (cur >= winEnd) break;
    }
    if (cur < winEnd) gaps.push([cur, winEnd]);
    return gaps.filter(([a, b]) => b - a > 0);
  }

  function routineEventBody(date, blk, idx, tz) {
    const k = ROUTINE_KINDS[blk.kind];
    const toLocal = (mins) => {
      const d = addDays(parseDate(date), Math.floor(mins / 1440));
      return `${fmtDate(d)}T${fmtHM(mins)}:00`;
    };
    const start = blk.allDay ? { date } : { dateTime: toLocal(blk.start), timeZone: tz };
    const end = blk.allDay ? { date: fmtDate(addDays(parseDate(date), 1)) } : { dateTime: toLocal(blk.end), timeZone: tz };
    const sig = `${start.date || start.dateTime}|${end.date || end.dateTime}|${k.title}`;
    return {
      summary: k.title,
      description: blk.kind === 'rest'
        ? 'Día de descanso de tu rutina: sin formación. Recarga energía.'
        : 'Bloque de tu rutina, creado automáticamente según tus turnos. Si lo mueves o lo cambias a mano, la app lo respetará la próxima vez que pulses «Rutina».',
      colorId: k.colorId,
      start,
      end,
      transparency: ['sleep', 'nap', 'rest'].includes(blk.kind) ? 'transparent' : 'opaque',
      reminders: blk.kind === 'train' ? { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] } : { useDefault: false, overrides: [] },
      extendedProperties: { private: { [ROUTINE_TAG]: '1', rutinaKey: `${date}|${blk.kind}|${idx}`, rutinaKind: blk.kind, rutinaDate: date, rutinaSig: sig } },
    };
  }

  async function listRoutineEvents(fromDate) {
    const items = [];
    let pageToken;
    do {
      const data = await api(calPath(), {
        query: { privateExtendedProperty: `${ROUTINE_TAG}=1`, timeMin: addDays(parseDate(fromDate), -1).toISOString(), singleEvents: 'true', maxResults: 2500, pageToken },
      });
      items.push(...(data.items || []));
      pageToken = data.nextPageToken;
    } while (pageToken);
    return items.filter((e) => e.status !== 'cancelled' && (e.extendedProperties?.private?.rutinaDate || '') >= fromDate);
  }

  const evStart = (e) => e.start?.dateTime || e.start?.date || '';
  const evEnd = (e) => e.end?.dateTime || e.end?.date || '';
  const sameMoment = (a, b) => (a.includes('T') || b.includes('T') ? new Date(a).getTime() === new Date(b).getTime() : a === b);

  /** ¿Has cambiado a mano este bloque? (hora, duración o título distintos de lo que creó la app) */
  function isManuallyEdited(e) {
    const sig = e.extendedProperties?.private?.rutinaSig;
    if (sig) {
      const [s, en, title] = sig.split('|');
      return !(sameMoment(evStart(e), s) && sameMoment(evEnd(e), en) && e.summary === title);
    }
    // Bloques antiguos sin firma: se consideran editados si se modificaron después de crearse.
    return new Date(e.updated) - new Date(e.created) > 120_000;
  }

  async function buildRoutinePlan() {
    const R = CFG.RUTINA || {};
    const cfg = {
      commute: Number(R.DESPLAZAMIENTO_MIN ?? 45),
      sleepTarget: Math.round(Number(R.SUENO_HORAS ?? 7.5) * 60),
      sleepMin: Math.round(Number(R.SUENO_MINIMO_HORAS ?? 7) * 60),
      perWeek: Number(R.ENTRENOS_SEMANA ?? 3),
      restDay: R.DIA_DESCANSO !== false,
      trainAfterMorning: parseHM(R.ENTRENO_TRAS_MANANA, hm(16, 30)),
      afterGym: Number(R.MARGEN_TRAS_ENTRENO_MIN ?? 60),
      studyDays: Number(R.FORMACION_DIAS_SEMANA ?? 5),
      studyMax: Math.round(Number(R.FORMACION_MAX_HORAS ?? 2) * 60),
      studyMin: Math.round(Number(R.FORMACION_MIN_HORAS ?? 1) * 60),
    };
    const tz = CFG.TURNOS?.ZONA_HORARIA || 'Europe/Madrid';
    const now = new Date();
    const from = fmtDate(now);
    let to = fmtDate(addDays(now, horizonDays() - 1));
    const parsed = await shiftsFromCalendar(fmtDate(addDays(now, -1)), fmtDate(addDays(now, horizonDays() + 2)));
    if (!parsed.shifts.length) throw new Error('No hay turnos en tu calendario de hoy en adelante. Pulsa antes «Turnos» para importarlos.');
    // La rutina llega hasta donde llegan tus turnos (un libre sin turnos detrás no se puede planificar bien).
    let covered = parsed.lastDate;
    try { const h = localStorage.getItem('mical.turnosHasta'); if (h && h > covered) covered = h; } catch { /* opcional */ }
    const shortBy = covered < to ? covered : null;
    if (shortBy) to = covered;

    const days = dayKinds(parsed.shifts, from, to);
    // Tus eventos (clases, reuniones…) para no poner formación encima
    let own = [];
    try {
      own = (await listEvents(addDays(parseDate(from), -1), addDays(parseDate(to), 2)))
        .filter((g) => g.start?.dateTime && g.status !== 'cancelled' && !g.extendedProperties?.private?.[ROUTINE_TAG] && !g.extendedProperties?.private?.[SHIFT_TAG]
          && !(g.attendees || []).some((a) => a.self && a.responseStatus === 'declined'));
    } catch { /* sin eventos propios */ }
    const ownMinsFor = (iso) => {
      const d0 = parseDate(iso).getTime();
      return own.map((g) => [(new Date(g.start.dateTime) - d0) / 60000, (new Date(g.end.dateTime) - d0) / 60000])
        .filter(([a, b]) => b > 0 && a < 1440 * 2);
    };
    // Hora del entreno: la habitual o, si choca con una clase/evento tuyo, otra que no choque
    const TRAIN_OPTS = { L: [hm(10), hm(14), hm(15, 30)], M: [cfg.trainAfterMorning], T: [hm(9, 45), hm(8)], N1: [hm(10), hm(9, 15)], P: [hm(14)], Nc: [hm(16, 15)] };
    const trainStartFor = (d) => {
      const opts = TRAIN_OPTS[d.kind];
      if (!opts) return null;
      const mins = ownMinsFor(d.date);
      return opts.find((t) => !mins.some(([a, b]) => a < t + 180 + cfg.afterGym && b > t - 15)) ?? null;
    };
    const trainClash = (d) => (TRAIN_OPTS[d.kind] && trainStartFor(d) == null ? 1 : 0);
    // Entrenos ya hechos esta semana antes de hoy (cuentan para los 3 obligatorios)
    const done = new Set();
    try {
      const monday = mondayOf(from);
      if (monday < from) {
        const data = await api(calPath(), { query: { privateExtendedProperty: 'rutinaKind=train', timeMin: parseDate(monday).toISOString(), timeMax: parseDate(from).toISOString(), singleEvents: 'true', maxResults: 50 } });
        for (const e of data.items || []) {
          const iso = e.extendedProperties?.private?.rutinaDate || fmtDate(new Date(e.start.dateTime || e.start.date));
          if (e.status !== 'cancelled' && iso >= monday && iso < from) done.add(iso);
        }
      }
    } catch { /* sin histórico */ }
    const trainDays = pickTrainingDays(days, cfg.perWeek, trainClash, done);
    const restDays = cfg.restDay ? pickRestDays(days, trainDays) : new Set();
    const nextDay = (d) => {
      const iso = fmtDate(addDays(parseDate(d.date), 1));
      return days.find((x) => x.date === iso) || dayKinds(parsed.shifts, iso, iso)[0];
    };
    const shiftCodeOf = new Map(parsed.shifts.map((x) => [x.date, x.code]));

    // 1) Bloques fijos de cada día
    const perDay = days.map((day) => {
      const nd = nextDay(day);
      const ctx = {
        cfg,
        trainStart: trainStartFor(day),
        train: trainDays.has(day.date),
        rest: restDays.has(day.date),
        wake: wakeTime(day, trainDays.has(day.date), cfg),
        wakeNext: ['Nc', 'P'].includes(nd.kind) ? null : wakeTime(nd, trainDays.has(nd.date), cfg),
      };
      return { day, ...routineBlocks(day, ctx) };
    });

    // 2) Formación: N días por semana (los de hueco más largo), máx. 2 h, en el hueco libre más largo de cada día
    const cands = new Map();
    for (const pd of perDay) {
      if (restDays.has(pd.day.date)) continue;
      const gaps = freeGaps(pd.day, pd.blocks, ownMinsFor(pd.day.date), shiftCodeOf.get(pd.day.date), cfg);
      const best = gaps.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]) || a[0] - b[0])[0];
      if (!best || best[1] - best[0] < cfg.studyMin) continue;
      const len = Math.min(cfg.studyMax, Math.floor((best[1] - best[0]) / 15) * 15);
      const endAt = addDays(parseDate(pd.day.date), 0).getTime() + (best[0] + len) * 60000;
      if (endAt <= now.getTime()) continue;
      const mon = mondayOf(pd.day.date);
      if (!cands.has(mon)) cands.set(mon, []);
      cands.get(mon).push({ pd, start: best[0], end: best[0] + len });
    }
    for (const list of cands.values()) {
      list.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.pd.day.date.localeCompare(b.pd.day.date))
        .slice(0, cfg.studyDays)
        .forEach((c) => c.pd.blocks.push({ kind: 'study', start: c.start, end: c.end }));
    }

    const wanted = [];
    const warnings = [];
    const weeks = new Map();
    for (const { day, blocks, warning } of perDay) {
      if (warning) warnings.push(warning);
      const mon = mondayOf(day.date);
      if (!weeks.has(mon)) weeks.set(mon, { monday: mon, train: 0, study: 0, sleep: 0, nights: 0, rest: 0 });
      const w = weeks.get(mon);
      blocks.forEach((blk, i) => {
        const body = routineEventBody(day.date, blk, i, tz);
        const endAt = body.end.dateTime ? new Date(body.end.dateTime) : addDays(parseDate(day.date), 1);
        if (endAt <= now) return; // ya pasado
        wanted.push(body);
        const len = blk.end - blk.start;
        if (blk.kind === 'train') w.train++;
        if (blk.kind === 'study') w.study += len;
        if (blk.kind === 'rest') w.rest++;
        if (blk.kind === 'sleep' && blk.start >= hm(20)) { w.sleep += len; w.nights++; }
      });
    }

    // Diferencias con lo que ya hay en el calendario (respetando lo que cambiaste a mano)
    const existing = await listRoutineEvents(from);
    const byKey = new Map();
    const plan = { create: [], update: [], remove: [], same: 0, kept: 0, wanted, warnings, weeks: [...weeks.values()], from, to, cfg, conflicts: [], shortBy };
    const manualKeys = new Set();
    for (const e of existing) {
      const key = e.extendedProperties.private.rutinaKey;
      if ((e.extendedProperties.private.rutinaDate || '') > to) continue; // más allá del plan: no se toca
      if (isManuallyEdited(e)) { plan.kept++; manualKeys.add(key); continue; }
      if (byKey.has(key)) plan.remove.push(e); else byKey.set(key, e);
    }
    for (const body of wanted) {
      const key = body.extendedProperties.private.rutinaKey;
      if (manualKeys.has(key)) continue;                      // tu versión manda
      const ex = byKey.get(key);
      byKey.delete(key);
      if (!ex) plan.create.push(body);
      else if (!sameMoment(evStart(ex), body.start.dateTime || body.start.date) || !sameMoment(evEnd(ex), body.end.dateTime || body.end.date)
        || ex.summary !== body.summary || ex.extendedProperties?.private?.rutinaSig !== body.extendedProperties.private.rutinaSig) {
        plan.update.push({ id: ex.id, body });
      } else plan.same++;
    }
    for (const e of byKey.values()) plan.remove.push(e);

    // Coincidencias con tus otros eventos (no se tocan, solo se avisan)
    try {
      for (const g of own) {
        const s = new Date(g.start.dateTime), e = new Date(g.end.dateTime);
        const hit = wanted.find((w) => w.start.dateTime && !['sleep', 'rest'].includes(w.extendedProperties.private.rutinaKind) && new Date(w.start.dateTime) < e && new Date(w.end.dateTime) > s);
        if (hit) plan.conflicts.push(`${fmtHuman(fmtDate(s))} ${fmtClock(s)} · ${g.summary || '(Sin título)'} ↔ ${hit.summary}`);
      }
    } catch { /* aviso opcional */ }
    return plan;
  }

  function renderRoutinePlan(plan) {
    const calName = els.calSelect.selectedOptions[0]?.textContent || 'tu calendario';
    const nothing = !plan.create.length && !plan.update.length && !plan.remove.length;
    const count = (k) => plan.wanted.filter((w) => w.extendedProperties.private.rutinaKind === k).length;
    const rows = plan.weeks.map((w) => {
      const mon = parseDate(w.monday);
      const sun = addDays(mon, 6);
      const label = `${mon.getDate()}–${sun.getDate()} ${sun.toLocaleDateString('es-ES', { month: 'short' })}`;
      const avgSleep = w.nights ? fmtHours(w.sleep / w.nights) : '—';
      return `<tr><td>${esc(label)}</td><td>${w.train}</td><td>${fmtHours(w.study)}</td><td>${avgSleep}</td><td>${w.rest ? '🌿' : '—'}</td></tr>`;
    }).join('');
    els.routineBody.innerHTML = `
      <p>Calendario: <strong>${esc(calName)}</strong> · del <strong>${esc(fmtHuman(plan.from))}</strong> al <strong>${esc(fmtHuman(plan.to))}</strong></p>
      <div class="routine-chips">
        <span class="rchip r-train">🏋️ ${count('train')} entrenos</span>
        <span class="rchip r-study">📚 ${count('study')} bloques de formación</span>
        <span class="rchip r-meditate">🧘 ${count('meditate')} meditaciones</span>
        <span class="rchip r-read">📖 ${count('read')} lecturas</span>
        <span class="rchip r-sleep">😴 ${count('sleep') + count('nap')} bloques de sueño</span>
        <span class="rchip r-walk">☀️ ${count('walk')} paseos</span>
        <span class="rchip r-rest">🌿 ${count('rest')} días de descanso</span>
      </div>
      <table class="routine-table"><thead><tr><th>Semana</th><th>Entrenos</th><th>Formación</th><th>Sueño medio</th><th>Descanso</th></tr></thead><tbody>${rows}</tbody></table>
      <ul class="plan-list">
        <li><span>Bloques nuevos</span><strong>${plan.create.length}</strong></li>
        <li><span>Bloques que se recolocan</span><strong>${plan.update.length}</strong></li>
        <li><span>Bloques que sobran (se borran)</span><strong>${plan.remove.length}</strong></li>
        <li><span>Sin cambios</span><strong>${plan.same}</strong></li>
        ${plan.kept ? `<li><span>Bloques que cambiaste a mano (se respetan)</span><strong>${plan.kept}</strong></li>` : ''}
      </ul>
      ${plan.conflicts.length ? `<div class="note"><strong>Coinciden con eventos tuyos</strong> (no se tocan, revísalos):<br>${plan.conflicts.slice(0, 6).map(esc).join('<br>')}${plan.conflicts.length > 6 ? `<br>… y ${plan.conflicts.length - 6} más` : ''}</div>` : ''}
      ${plan.shortBy ? `<p class="note">Tus turnos en el calendario llegan hasta el ${esc(fmtHuman(plan.shortBy))}, así que la rutina se planifica hasta ese día. Importa más turnos con «Turnos» y vuelve a pulsar «Rutina» para ampliarla.</p>` : ''}
      ${plan.warnings.length ? `<div class="note error-note">${plan.warnings.map(esc).join('<br>')}</div>` : ''}
      ${nothing ? '<p class="note">Tu rutina ya está al día: no hay nada que cambiar.</p>' : ''}
      <p class="muted small">Trayecto: ${plan.cfg.commute} min · sueño objetivo ${fmtHours(plan.cfg.sleepTarget)} (mínimo ${fmtHours(plan.cfg.sleepMin)}) · ${plan.cfg.perWeek} entrenos por semana · entreno tras turno de mañana a las ${fmtHM(plan.cfg.trainAfterMorning)}${plan.cfg.restDay ? ' · 1 día de descanso semanal' : ''} · ${horizonDays()} días vista. Puedes cambiarlo en config.js.</p>`;
    els.routineConfirm.disabled = nothing;
    els.routineConfirm.textContent = 'Crear rutina';
  }

  els.routineBtn.addEventListener('click', () => {
    const tokenReady = ensureToken(true);
    routinePlan = null;
    els.routineBody.innerHTML = '<p class="muted">Leyendo tus turnos y tu calendario…</p>';
    els.routineConfirm.disabled = true;
    els.routineConfirm.textContent = 'Crear rutina';
    els.routineDialog.showModal();
    (async () => {
      try {
        await tokenReady;
        routinePlan = await buildRoutinePlan();
        renderRoutinePlan(routinePlan);
      } catch (err) {
        console.error(err);
        els.routineBody.innerHTML = `<p class="note error-note">${esc(err instanceof AuthError ? 'Sesión caducada: pulsa «Reconectar» y vuelve a intentarlo.' : err.message)}</p>`;
      }
    })();
  });

  els.routineConfirm.addEventListener('click', () => {
    if (!routinePlan) return;
    const plan = routinePlan;
    routinePlan = null;
    const tokenReady = ensureToken(true);
    els.routineConfirm.disabled = true;
    (async () => {
      try {
        await tokenReady;
        const { total, failed } = await applyShiftPlan(plan, els.routineConfirm);
        els.routineDialog.close();
        toast(failed
          ? `Rutina creada, pero ${failed} bloque(s) fallaron. Pulsa «Rutina» otra vez para completarla.`
          : `Rutina lista (${total} cambio${total === 1 ? '' : 's'}).`, failed ? 'error' : 'ok');
      } catch (err) {
        els.routineDialog.close();
        handleError(err);
      } finally {
        calendar?.refetchEvents();
      }
    })();
  });

  els.routineDialog.querySelectorAll('[data-close-routine]').forEach((b) => b.addEventListener('click', () => els.routineDialog.close()));
  els.routineDialog.addEventListener('click', (e) => { if (e.target === els.routineDialog) els.routineDialog.close(); });

  // ── Exportar a PDF ─────────────────────────────────────────
  //  Los turnos del cuadrante salen SIEMPRE como «Ocupado» (sin tipo, lugar
  //  ni color propio). El resto de eventos sale solo con hora y asunto: nada
  //  de descripciones, ubicaciones, enlaces de Meet ni invitados.
  const JSPDF_URL = 'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js';
  const PDF_ROUTINE_COLORS = { sleep: '#a78bfa', nap: '#a78bfa', train: '#ef4444', study: '#10b981', meditate: '#14b8a6', read: '#ec4899', walk: '#f59e0b', rest: '#84cc16' };
  const PDF_BUSY_COLOR = '#6b7280';
  // Bloques con fondo claro → texto oscuro
  const PDF_LIGHT_BLOCKS = { sleep: ['#ddd6fe', '#4c1d95'], nap: ['#ddd6fe', '#4c1d95'] };
  const PDF_LEGEND = { work: ['Ocupado', '#6b7280'], train: ['Entreno', '#ef4444'], study: ['Formación', '#10b981'], meditate: ['Meditación', '#14b8a6'], read: ['Lectura', '#ec4899'], walk: ['Paseo', '#f59e0b'], rest: ['Descanso', '#84cc16'], sleep: ['Sueño', '#a78bfa'] };
  let jspdfPromise = null;
  let pdfResult = null;

  function loadJsPDF() {
    if (window.jspdf?.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
    if (!jspdfPromise) {
      jspdfPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = JSPDF_URL;
        s.async = true;
        s.onload = () => (window.jspdf?.jsPDF ? resolve(window.jspdf.jsPDF) : reject(new Error('No se pudo cargar el generador de PDF.')));
        s.onerror = () => { jspdfPromise = null; reject(new Error('No se pudo cargar el generador de PDF. Revisa tu conexión.')); };
        document.head.appendChild(s);
      });
    }
    return jspdfPromise;
  }

  /** ¿Es un turno de trabajo del cuadrante? (marcado por la app o con título de turno) */
  const isWorkShift = (g) => g?.extendedProperties?.private?.turnosSync === '1'
    || /^\s*(turno\s+)?(mañana|tarde|noche)\s*[·-]\s*(arteixo|laracha)/i.test(g?.summary || '')
    || /^\s*turno\s+(mañana|tarde|noche)\b/i.test(g?.summary || '');

  /** Texto apto para las fuentes estándar del PDF (Latin-1, sin emojis). */
  function pdfText(s) {
    return String(s || '')
      .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
      .replace(/[–—]/g, '-').replace(/…/g, '...')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
      .replace(/\s+/g, ' ').trim();
  }

  function hexToRgb(hex) {
    const h = String(hex || '#4f46e5').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const tint = (hex, amount) => hexToRgb(hex).map((c) => Math.round(c + (255 - c) * amount));

  /** Convierte los eventos de Google en elementos para el PDF, ya anonimizados. */
  function pdfItems(events, opts) {
    const items = [];
    for (const g of events) {
      if (selfAttendee(g)?.responseStatus === 'declined') continue;
      const work = isWorkShift(g);
      const rk = routineKind(g);
      if (work && !opts.work) continue;
      if (rk && !opts.routine) continue;
      if ((rk === 'sleep' || rk === 'nap') && !opts.sleep) continue;
      if (!work && !rk && !opts.others) continue;
      const allDay = !!g.start?.date;
      const start = allDay ? parseDate(g.start.date) : new Date(g.start.dateTime);
      const end = allDay ? parseDate(g.end?.date || g.start.date) : new Date(g.end?.dateTime || g.start.dateTime);
      let title;
      if (work) title = 'Ocupado';                       // nunca el tipo de turno ni el lugar
      else if (rk === 'nap') title = 'Siesta';            // «antes de la noche» delataría el turno
      else title = pdfText(g.summary) || '(Sin título)';
      const color = work ? PDF_BUSY_COLOR : rk ? PDF_ROUTINE_COLORS[rk] : (g.colorId && GOOGLE_COLORS[g.colorId]?.bg) || calendarColor;
      items.push({ start, end, allDay, title, color, work, kind: work ? 'work' : rk === 'nap' ? 'sleep' : rk || 'event' });
    }
    return items.sort((a, b) => (b.allDay - a.allDay) || a.start - b.start);
  }

  /** Agrupa por día (los eventos de día completo aparecen en cada día que ocupan). */
  function itemsByDay(items, from, to) {
    const map = new Map();
    const push = (iso, it) => { if (iso < from || iso > to) return; if (!map.has(iso)) map.set(iso, []); map.get(iso).push(it); };
    for (const it of items) {
      if (it.allDay) {
        for (let d = new Date(it.start); d < it.end || fmtDate(d) === fmtDate(it.start); d = addDays(d, 1)) push(fmtDate(d), it);
      } else push(fmtDate(it.start), it);
    }
    return map;
  }

  const pdfTime = (it) => (it.allDay ? 'Todo el día' : `${fmtClock(it.start)}-${fmtClock(it.end)}`);
  const pdfStart = (it) => (it.allDay ? '' : fmtClock(it.start));
  const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const longDate = (d) => capFirst(d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  const shortRange = (a, b) => {
    const A = parseDate(a), B = parseDate(b);
    const sameMonth = A.getMonth() === B.getMonth() && A.getFullYear() === B.getFullYear();
    return sameMonth
      ? `${A.getDate()}-${B.getDate()} ${B.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}`
      : `${A.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} - ${B.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}`;
  };

  function pdfHeader(doc, title, subtitle) {
    const W = doc.internal.pageSize.getWidth();
    doc.setFillColor(79, 70, 229);
    doc.roundedRect(10, 8, 9, 9, 2, 2, 'F');
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(12.2, 10.6, 4.6, 4.4, 0.6, 0.6, 'F');
    doc.setFillColor(224, 231, 255);
    doc.rect(12.2, 10.6, 4.6, 1.3, 'F');
    doc.setTextColor(23, 25, 35);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.text(pdfText(title), 22, 13.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text(pdfText(subtitle), 22, 17.6);
    doc.setFontSize(7.5);
    doc.text(pdfText(`Generado el ${new Date().toLocaleDateString('es-ES')}`), W - 10, 12, { align: 'right' });
  }

  function pdfFooters(doc, kinds) {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      const W = doc.internal.pageSize.getWidth();
      const H = doc.internal.pageSize.getHeight();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(156, 163, 175);
      doc.text(`${i} / ${n}`, W - 10, H - 5, { align: 'right' });
      let x = 10;
      for (const k of Object.keys(PDF_LEGEND)) {
        if (!kinds.has(k)) continue;
        const [label, color] = PDF_LEGEND[k];
        doc.setFillColor(...hexToRgb(color));
        doc.roundedRect(x, H - 7.4, 3, 3, 0.6, 0.6, 'F');
        doc.setTextColor(107, 114, 128);
        doc.text(pdfText(label), x + 4.2, H - 5);
        x += 6.5 + doc.getTextWidth(pdfText(label));
      }
    }
  }

  /** Recorta un texto para que quepa en una anchura (añade «...»). */
  function fit(doc, text, width) {
    if (doc.getTextWidth(text) <= width) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(t + '...') > width) t = t.slice(0, -1);
    return t.trimEnd() + '...';
  }

  function renderMonthPages(doc, byDay, from, to) {
    const W = 297, H = 210, M = 10, top = 24, bottom = H - 10;
    const colW = (W - 2 * M) / 7;
    const wd = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'];
    let first = true;
    for (let m = new Date(parseDate(from).getFullYear(), parseDate(from).getMonth(), 1); fmtDate(m) <= to; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      if (!first) doc.addPage('a4', 'landscape');
      first = false;
      pdfHeader(doc, capFirst(m.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })), `Calendario · ${shortRange(from, to)}`);
      const gridStart = addDays(m, -((m.getDay() + 6) % 7));
      const last = new Date(m.getFullYear(), m.getMonth() + 1, 0);
      const weeks = Math.ceil((((m.getDay() + 6) % 7) + last.getDate()) / 7);
      doc.setFillColor(243, 244, 248);
      doc.rect(M, top, W - 2 * M, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7);
      doc.setTextColor(107, 114, 128);
      wd.forEach((w, i) => doc.text(pdfText(w), M + colW * i + colW / 2, top + 4, { align: 'center' }));
      const rowH = (bottom - top - 6) / weeks;
      for (let r = 0; r < weeks; r++) {
        for (let c = 0; c < 7; c++) {
          const d = addDays(gridStart, r * 7 + c);
          const iso = fmtDate(d);
          const x = M + c * colW, y = top + 6 + r * rowH;
          const inMonth = d.getMonth() === m.getMonth();
          const inRange = iso >= from && iso <= to;
          if (!inMonth || !inRange) { doc.setFillColor(249, 250, 251); doc.rect(x, y, colW, rowH, 'F'); }
          else if (c >= 5) { doc.setFillColor(252, 252, 254); doc.rect(x, y, colW, rowH, 'F'); }
          doc.setDrawColor(229, 231, 239);
          doc.setLineWidth(0.2);
          doc.rect(x, y, colW, rowH);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(inMonth && inRange ? 23 : 190, inMonth && inRange ? 25 : 190, inMonth && inRange ? 35 : 200);
          doc.text(String(d.getDate()), x + colW - 1.8, y + 3.8, { align: 'right' });
          if (!inMonth || !inRange) continue;
          const list = byDay.get(iso) || [];
          const lineH = 3.4;
          const maxLines = Math.max(1, Math.floor((rowH - 6) / lineH));
          const shown = list.length > maxLines ? list.slice(0, maxLines - 1) : list;
          doc.setFontSize(6.4);
          shown.forEach((it, i) => {
            const ly = y + 7.6 + i * lineH;
            doc.setFillColor(...tint(it.color, 0.82));
            doc.roundedRect(x + 1, ly - 2.5, colW - 2, 3.1, 0.6, 0.6, 'F');
            doc.setFillColor(...hexToRgb(it.color));
            doc.rect(x + 1, ly - 2.5, 0.8, 3.1, 'F');
            const t = pdfStart(it);
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(55, 65, 81);
            let tx = x + 2.6;
            if (t) { doc.text(t, tx, ly); tx += doc.getTextWidth(t) + 1; }
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(31, 41, 55);
            doc.text(fit(doc, it.title, x + colW - 1.6 - tx), tx, ly);
          });
          if (list.length > shown.length) {
            doc.setFont('helvetica', 'bold');
            doc.setTextColor(79, 70, 229);
            doc.text(`+${list.length - shown.length} más`, x + 2.6, y + 7.6 + shown.length * lineH);
          }
        }
      }
    }
  }

  /** Parte cada evento con hora en trozos por día (un turno de noche 23:00-07:00
   *  ocupa 23:00-24:00 del primer día y 00:00-07:00 del siguiente, como en el calendario). */
  function timedSegments(items, from, to) {
    const map = new Map();
    for (const it of items) {
      if (it.allDay) continue;
      let d = new Date(it.start.getFullYear(), it.start.getMonth(), it.start.getDate());
      while (d < it.end) {
        const dayEnd = addDays(d, 1);
        const s = Math.max(it.start, d), e = Math.min(it.end, dayEnd);
        const iso = fmtDate(d);
        if (e > s && iso >= from && iso <= to) {
          if (!map.has(iso)) map.set(iso, []);
          map.get(iso).push({ it, s: (s - d) / 60000, e: (e - d) / 60000, cont: s > it.start });
        }
        d = dayEnd;
      }
    }
    return map;
  }

  /** Coloca en carriles los eventos que se solapan (como hace el calendario). */
  function layoutDay(segs, minDur) {
    segs.sort((a, b) => a.s - b.s || b.e - a.e);
    let cluster = [], end = -1;
    const flush = () => {
      const lanes = [];
      for (const sg of cluster) {
        let i = lanes.findIndex((le) => le <= sg.s);
        if (i < 0) { i = lanes.length; lanes.push(0); }
        lanes[i] = Math.max(sg.e, sg.s + minDur);
        sg.lane = i;
      }
      cluster.forEach((sg) => { sg.lanes = lanes.length; });
      cluster = []; end = -1;
    };
    for (const sg of segs) {
      if (cluster.length && sg.s >= end) flush();
      cluster.push(sg);
      end = Math.max(end, sg.e, sg.s + minDur);
    }
    if (cluster.length) flush();
    return segs;
  }

  const hourLabel = (h) => `${String(h % 24).padStart(2, '0')}:00`;

  function renderTimeGridPages(doc, items, from, to, mode) {
    const day = mode === 'day';
    const W = day ? 210 : 297, H = day ? 297 : 210, M = 10;
    const axisW = 11;
    const segsByDay = timedSegments(items, from, to);
    const allDayByDay = itemsByDay(items.filter((i) => i.allDay), from, to);
    const startMonday = addDays(parseDate(from), -((parseDate(from).getDay() + 6) % 7));
    const pages = [];
    if (day) for (let d = parseDate(from); fmtDate(d) <= to; d = addDays(d, 1)) pages.push([d]);
    else for (let wk = startMonday; fmtDate(wk) <= to; wk = addDays(wk, 7)) pages.push([...Array(7)].map((_, i) => addDays(wk, i)));

    pages.forEach((days, pi) => {
      if (pi) doc.addPage('a4', day ? 'portrait' : 'landscape');
      const isoDays = days.map(fmtDate);
      const inRange = (iso) => iso >= from && iso <= to;
      const title = day
        ? longDate(days[0])
        : `Semana del ${shortRange(isoDays[0], isoDays[6])}`;
      pdfHeader(doc, title, `Calendario · ${shortRange(from, to)}`);

      // Horas visibles: de 07 a 22 como mínimo, ampliado a lo que haga falta.
      let minH = 7, maxH = 22;
      isoDays.forEach((iso) => (inRange(iso) ? segsByDay.get(iso) || [] : []).forEach((sg) => {
        minH = Math.min(minH, Math.floor(sg.s / 60));
        maxH = Math.max(maxH, Math.ceil(sg.e / 60));
      }));
      const hours = maxH - minH;

      const cols = days.length;
      const gridL = M + axisW, gridR = W - M;
      const colW = (gridR - gridL) / cols;
      const headTop = 24;
      const headH = day ? 0 : 10;
      const hasAllDay = isoDays.some((iso) => inRange(iso) && (allDayByDay.get(iso) || []).length);
      const adH = hasAllDay ? 6.5 : 0;
      const gridTop = headTop + headH + adH + (hasAllDay || !day ? 1.5 : 0);
      const gridBottom = H - 11;
      const hourH = (gridBottom - gridTop) / hours;
      const minDur = Math.max(15, (3.4 / hourH) * 60); // altura mínima visible de un bloque

      // Cabecera de días
      if (!day) {
        days.forEach((d, c) => {
          const x = gridL + c * colW, iso = isoDays[c];
          const ok = inRange(iso);
          doc.setFillColor(...(ok ? [243, 244, 248] : [249, 250, 251]));
          doc.roundedRect(x + 0.6, headTop, colW - 1.2, headH - 1, 1.6, 1.6, 'F');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.5);
          doc.setTextColor(107, 114, 128);
          doc.text(pdfText(capFirst(d.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', ''))), x + colW / 2 - 1.5, headTop + 5.6, { align: 'right' });
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(ok ? 23 : 190, ok ? 25 : 190, ok ? 35 : 200);
          doc.text(String(d.getDate()), x + colW / 2 + 0.5, headTop + 6, { align: 'left' });
        });
      }

      // Fila «todo el día»
      if (hasAllDay) {
        const y0 = headTop + headH;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.8);
        doc.setTextColor(156, 163, 175);
        doc.text('Todo el', M + axisW - 1.2, y0 + 2.8, { align: 'right' });
        doc.text('día', M + axisW - 1.2, y0 + 5.2, { align: 'right' });
        days.forEach((d, c) => {
          const iso = isoDays[c];
          if (!inRange(iso)) return;
          const list = allDayByDay.get(iso) || [];
          const x = gridL + c * colW;
          list.slice(0, 1).forEach((it) => {
            doc.setFillColor(...hexToRgb(it.color));
            doc.roundedRect(x + 0.6, y0 + 0.4, colW - 1.2, adH - 1, 1.2, 1.2, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(255, 255, 255);
            const label = list.length > 1 ? `${it.title} (+${list.length - 1})` : it.title;
            doc.text(fit(doc, label, colW - 4), x + 2, y0 + 4.1);
          });
        });
      }

      // Fondo: columnas fuera de rango y fines de semana
      days.forEach((d, c) => {
        const x = gridL + c * colW;
        if (!inRange(isoDays[c])) { doc.setFillColor(249, 250, 251); doc.rect(x, gridTop, colW, gridBottom - gridTop, 'F'); }
        else if (!day && (d.getDay() === 0 || d.getDay() === 6)) { doc.setFillColor(250, 250, 253); doc.rect(x, gridTop, colW, gridBottom - gridTop, 'F'); }
      });

      // Líneas de horas y medias horas
      for (let h = 0; h <= hours; h++) {
        const y = gridTop + h * hourH;
        doc.setDrawColor(229, 231, 239);
        doc.setLineWidth(0.2);
        doc.setLineDashPattern([], 0);
        doc.line(gridL, y, gridR, y);
        if (h < hours) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(6.2);
          doc.setTextColor(156, 163, 175);
          doc.text(hourLabel(minH + h), gridL - 1.4, y + 2.2, { align: 'right' });
          if (hourH > 6) {
            doc.setDrawColor(240, 241, 246);
            doc.setLineDashPattern([0.6, 0.8], 0);
            doc.line(gridL, y + hourH / 2, gridR, y + hourH / 2);
            doc.setLineDashPattern([], 0);
          }
        }
      }
      // Separadores verticales
      doc.setDrawColor(229, 231, 239);
      for (let c = 0; c <= cols; c++) doc.line(gridL + c * colW, gridTop, gridL + c * colW, gridBottom);

      // Bloques
      days.forEach((d, c) => {
        const iso = isoDays[c];
        if (!inRange(iso)) return;
        const segs = layoutDay((segsByDay.get(iso) || []).slice(), minDur);
        const x0 = gridL + c * colW;
        for (const sg of segs) {
          const it = sg.it;
          const laneW = (colW - 1.4) / sg.lanes;
          const x = x0 + 0.7 + sg.lane * laneW;
          const w = laneW - (sg.lanes > 1 ? 0.5 : 0);
          const y = gridTop + (sg.s / 60 - minH) * hourH + 0.25;
          const h = Math.max(3.2, ((sg.e - sg.s) / 60) * hourH - 0.5);
          const light = PDF_LIGHT_BLOCKS[it.kind];
          const [fill, ink] = light ? [hexToRgb(light[0]), hexToRgb(light[1])] : [hexToRgb(it.color), [255, 255, 255]];
          doc.setFillColor(...fill);
          doc.roundedRect(x, y, w, h, 1, 1, 'F');
          // Banda lateral un poco más oscura
          doc.setFillColor(...fill.map((v) => Math.round(v * 0.8)));
          doc.rect(x, y + 0.4, 0.7, h - 0.8, 'F');

          const tx = x + 1.8, tw = w - 2.6;
          const time = `${fmtClock(it.start)}-${fmtClock(it.end)}`;
          doc.setTextColor(...ink);
          if (h < 5.6) {
            // Bloque corto: una sola línea «hora · título»
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(h < 4 ? 5.4 : 6);
            const line = w > 22 ? `${fmtClock(it.start)}  ${it.title}` : it.title;
            doc.text(fit(doc, line, tw), tx, y + Math.min(h - 0.9, 2.6 + (h - 3.2) / 2));
          } else {
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(day ? 8.5 : 6.8);
            const lh = day ? 3.6 : 2.6;
            const base = day ? 3.8 : 2.8;                        // primera línea base
            const avail = Math.max(1, Math.floor((h - 0.6 - base) / lh) + 1);
            let lines = doc.splitTextToSize(it.title, tw);
            // La hora solo si cabe: primero se prioriza que el título se lea entero.
            const showTime = lines.length + 1 <= avail;
            const maxLines = showTime ? avail - 1 : avail;
            if (lines.length > maxLines) { lines = lines.slice(0, maxLines); lines[maxLines - 1] = fit(doc, lines[maxLines - 1] + ' ...', tw); }
            doc.text(lines, tx, y + base);
            if (showTime) {
              doc.setFont('helvetica', 'normal');
              doc.setFontSize(day ? 7.5 : 5.9);
              doc.text(fit(doc, time, tw), tx, y + base + lines.length * lh);
            }
          }
        }
      });
    });
  }

  function renderAgendaPages(doc, byDay, from, to) {
    const W = 210, H = 297, M = 12, bottom = H - 14;
    pdfHeader(doc, 'Agenda', `Calendario · ${shortRange(from, to)}`);
    let y = 26;
    const days = [...byDay.keys()].sort();
    if (!days.length) {
      doc.setFontSize(11);
      doc.setTextColor(107, 114, 128);
      doc.text('No hay eventos en estas fechas.', M, y + 8);
      return;
    }
    for (const iso of days) {
      const list = byDay.get(iso);
      if (y + 16 > bottom) { doc.addPage('a4', 'portrait'); y = 14; }
      doc.setFillColor(238, 242, 255);
      doc.roundedRect(M, y, W - 2 * M, 7.5, 1.5, 1.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(67, 56, 202);
      doc.text(pdfText(longDate(parseDate(iso))), M + 3, y + 5.1);
      y += 10;
      for (const it of list) {
        doc.setFont('helvetica', it.work ? 'bold' : 'normal');
        doc.setFontSize(9.5);
        const lines = doc.splitTextToSize(it.title, W - 2 * M - 40);
        const h = Math.max(6.5, lines.length * 4.4 + 2.2);
        if (y + h > bottom) { doc.addPage('a4', 'portrait'); y = 14; }
        doc.setFillColor(...hexToRgb(it.color));
        doc.roundedRect(M + 1, y + 0.6, 1.4, h - 1.2, 0.6, 0.6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(75, 85, 99);
        doc.text(pdfTime(it), M + 5, y + 4.4);
        doc.setFont('helvetica', it.work ? 'bold' : 'normal');
        doc.setFontSize(9.5);
        doc.setTextColor(17, 24, 39);
        doc.text(lines, M + 36, y + 4.4);
        doc.setDrawColor(238, 240, 245);
        doc.setLineWidth(0.2);
        doc.line(M + 5, y + h, W - M, y + h);
        y += h + 0.6;
      }
      y += 3;
    }
  }

  async function buildPdf({ format, from, to, opts }) {
    const jsPDF = await loadJsPDF();
    const events = await listEvents(parseDate(from), addDays(parseDate(to), 1));
    const items = pdfItems(events, opts);
    const byDay = itemsByDay(items, from, to);
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: format === 'agenda' || format === 'day' ? 'portrait' : 'landscape' });
    doc.setProperties({ title: `Calendario ${from} - ${to}`, creator: 'Lams Calendar' });
    if (format === 'month') renderMonthPages(doc, byDay, from, to);
    else if (format === 'week' || format === 'day') renderTimeGridPages(doc, items, from, to, format);
    else renderAgendaPages(doc, byDay, from, to);
    const inRangeItems = [...byDay.values()].flat();
    pdfFooters(doc, new Set(inRangeItems.map((i) => i.kind)));
    const blob = doc.output('blob');
    const inRange = [...byDay.values()].flat();
    return {
      blob,
      name: `calendario_${from}_${to}.pdf`,
      pages: doc.getNumberOfPages(),
      events: new Set(inRange).size,
      busy: new Set(inRange.filter((i) => i.work)).size,
    };
  }

  function defaultPdfRange() {
    const v = calendar?.view;
    if (!v) { const t = new Date(); return { format: 'month', from: fmtDate(new Date(t.getFullYear(), t.getMonth(), 1)), to: fmtDate(new Date(t.getFullYear(), t.getMonth() + 1, 0)) }; }
    const from = fmtDate(v.currentStart);
    const to = fmtDate(addDays(v.currentEnd, -1));
    const format = v.type === 'dayGridMonth' ? 'month' : v.type === 'timeGridDay' ? 'day' : 'week';
    return { format, from, to };
  }

  function openPdfDialog() {
    const d = defaultPdfRange();
    els.pdfForm.format.value = d.format;
    els.pdfForm.from.value = d.from;
    els.pdfForm.to.value = d.to;
    els.pdfResult.hidden = true;
    els.pdfOptions.hidden = false;
    els.pdfCreate.hidden = false;
    els.pdfCreate.disabled = false;
    els.pdfCreate.textContent = 'Crear PDF';
    pdfResult = null;
    els.pdfDialog.showModal();
    loadJsPDF().catch(() => {}); // precarga
  }

  els.pdfBtn.addEventListener('click', openPdfDialog);
  els.pdfForm.querySelectorAll('input[name="format"]').forEach((r) => r.addEventListener('change', () => {
    // Al elegir «mes», ajusta las fechas al mes completo de la fecha de inicio.
    if (els.pdfForm.format.value !== 'month' || !els.pdfForm.from.value) return;
    const a = parseDate(els.pdfForm.from.value);
    els.pdfForm.from.value = fmtDate(new Date(a.getFullYear(), a.getMonth(), 1));
    if (!els.pdfForm.to.value || els.pdfForm.to.value < els.pdfForm.from.value) els.pdfForm.to.value = fmtDate(new Date(a.getFullYear(), a.getMonth() + 1, 0));
  }));

  els.pdfCreate.addEventListener('click', () => {
    const f = els.pdfForm;
    const from = f.from.value, to = f.to.value;
    if (!from || !to) return toast('Elige la fecha de inicio y de fin.', 'error');
    if (to < from) return toast('La fecha de fin no puede ser anterior a la de inicio.', 'error');
    if ((parseDate(to) - parseDate(from)) / 86400000 > 370) return toast('Elige un periodo de un año como máximo.', 'error');
    const opts = { work: f.work.checked, others: f.others.checked, routine: f.routine.checked, sleep: f.sleep.checked };
    const tokenReady = ensureToken(true);
    els.pdfCreate.disabled = true;
    els.pdfCreate.textContent = 'Creando…';
    (async () => {
      try {
        await tokenReady;
        pdfResult = await buildPdf({ format: f.format.value, from, to, opts });
        const canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([pdfResult.blob], pdfResult.name, { type: 'application/pdf' })] }));
        els.pdfSummary.innerHTML = `<strong>PDF listo</strong> · ${pdfResult.pages} página${pdfResult.pages === 1 ? '' : 's'} · ${pdfResult.events} evento${pdfResult.events === 1 ? '' : 's'}${pdfResult.busy ? `<br><span class="muted">${pdfResult.busy} turno${pdfResult.busy === 1 ? '' : 's'} de trabajo aparecen solo como «Ocupado».</span>` : ''}`;
        els.pdfShare.hidden = !canShare;
        els.pdfOptions.hidden = true;
        els.pdfCreate.hidden = true;
        els.pdfResult.hidden = false;
      } catch (err) {
        handleError(err);
        els.pdfCreate.disabled = false;
        els.pdfCreate.textContent = 'Crear PDF';
      }
    })();
  });

  els.pdfDownload.addEventListener('click', () => {
    if (!pdfResult) return;
    const url = URL.createObjectURL(pdfResult.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pdfResult.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });

  els.pdfShare.addEventListener('click', async () => {
    if (!pdfResult) return;
    try {
      await navigator.share({ files: [new File([pdfResult.blob], pdfResult.name, { type: 'application/pdf' })], title: 'Calendario' });
    } catch (err) {
      if (err?.name !== 'AbortError') toast('No se pudo compartir. Descárgalo y compártelo desde tus archivos.', 'error');
    }
  });

  els.pdfBack.addEventListener('click', () => {
    els.pdfResult.hidden = true;
    els.pdfOptions.hidden = false;
    els.pdfCreate.hidden = false;
    els.pdfCreate.disabled = false;
    els.pdfCreate.textContent = 'Crear PDF';
  });
  els.pdfDialog.querySelectorAll('[data-close-pdf]').forEach((b) => b.addEventListener('click', () => els.pdfDialog.close()));
  els.pdfDialog.addEventListener('click', (e) => { if (e.target === els.pdfDialog) els.pdfDialog.close(); });

  // ── Móvil: barra inferior, menú ⋯, gestos y cambio de tamaño ──
  function updateBottomNav(viewType) {
    els.bottomNav.querySelectorAll('[data-view]').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === viewType);
      b.setAttribute('aria-current', b.dataset.view === viewType ? 'page' : 'false');
    });
  }

  els.bottomNav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b || !calendar) return;
    calendar.changeView(b.dataset.view);
  });
  els.fab.addEventListener('click', () => openDialog());

  function openMenu() {
    els.moreMenu.hidden = false;
    requestAnimationFrame(() => els.moreMenu.classList.add('show'));
    els.moreBtn.setAttribute('aria-expanded', 'true');
  }
  function closeMenu() {
    if (els.moreMenu.hidden) return;
    els.moreMenu.classList.remove('show');
    els.moreBtn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { els.moreMenu.hidden = true; }, 180);
  }
  els.moreBtn.addEventListener('click', () => (els.moreMenu.hidden ? openMenu() : closeMenu()));
  els.moreMenu.addEventListener('click', (e) => {
    if (e.target === els.moreMenu) return closeMenu();
    const item = e.target.closest('[data-proxy]');
    if (!item) return;
    closeMenu();
    // Reutiliza los botones de la cabecera (mismo clic → el pop-up de Google no se bloquea).
    const target = document.getElementById(item.dataset.proxy);
    if (target && !target.disabled) target.click();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

  // Tocar un día en la vista de mes (móvil) abre ese día
  document.getElementById('calendar').addEventListener('click', (e) => {
    if (!isMobile() || !calendar || calendar.view.type !== 'dayGridMonth' || els.dialog.open) return;
    if (e.target.closest('.fc-event, .fc-daygrid-more-link, .fc-popover, .fc-toolbar')) return;
    const td = e.target.closest('td.fc-daygrid-day');
    if (td?.dataset.date) calendar.changeView('timeGridDay', td.dataset.date);
  });

  // Deslizar a izquierda/derecha para cambiar de periodo
  (() => {
    const el = document.getElementById('calendar');
    let sx = 0, sy = 0, st = 0, tracking = false;
    el.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || e.target.closest('.fc-event, .fc-highlight, .fc-event-mirror')) { tracking = false; return; }
      tracking = true; sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!tracking || !calendar) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Date.now() - st < 700 && Math.abs(dx) > 70 && Math.abs(dy) < 50) {
        el.classList.remove('swipe-left', 'swipe-right');
        void el.offsetWidth;
        el.classList.add(dx < 0 ? 'swipe-left' : 'swipe-right');
        dx < 0 ? calendar.next() : calendar.prev();
      }
    }, { passive: true });
  })();

  // Bajar la tarjeta del evento con el dedo para cerrarla (móvil)
  (() => {
    let sy = 0, dragging = false;
    els.pop.addEventListener('touchstart', (e) => {
      if (!els.pop.classList.contains('sheet') || els.pop.scrollTop > 0) return;
      dragging = true; sy = e.touches[0].clientY;
    }, { passive: true });
    els.pop.addEventListener('touchmove', (e) => {
      if (!dragging) return;
      const dy = Math.max(0, e.touches[0].clientY - sy);
      els.pop.style.transform = `translateY(${dy}px)`;
    }, { passive: true });
    els.pop.addEventListener('touchend', (e) => {
      if (!dragging) return;
      dragging = false;
      const dy = e.changedTouches[0].clientY - sy;
      els.pop.style.transform = '';
      if (dy > 90) closePopover();
    }, { passive: true });
  })();

  function applyResponsive() {
    const m = isMobile();
    document.body.classList.toggle('is-mobile', m);
    closeMenu();
    if (!calendar) return;
    calendar.setOption('headerToolbar', m ? MOBILE_TOOLBAR : DESKTOP_TOOLBAR);
    const v = calendar.view.type;
    const map = m ? TO_MOBILE : TO_DESKTOP;
    if (map[v]) calendar.changeView(map[v]);
    updateBottomNav(calendar.view.type);
    calendar.updateSize();
  }
  mqMobile.addEventListener('change', applyResponsive);

  // ── Arranque y sesión ──────────────────────────────────────
  async function enterApp() {
    els.loginScreen.hidden = true;
    els.app.hidden = false;
    hideReconnect();
    try {
      await loadCalendars();
    } catch (err) {
      handleError(err);
    }
    if (!calendar) createCalendar();
    else { applyCalendarSettings(); calendar.refetchEvents(); }
  }

  function showLogin(msg = '') {
    els.app.hidden = true;
    els.loginScreen.hidden = false;
    els.loginMsg.textContent = msg;
  }

  els.loginBtn.addEventListener('click', () => {
    els.loginMsg.textContent = '';
    ensureToken(true).then(enterApp).catch((err) => {
      els.loginMsg.textContent = err.message;
    });
  });

  els.reconnectBtn.addEventListener('click', () => {
    ensureToken(true).then(() => {
      hideReconnect();
      calendar?.refetchEvents();
      toast('Reconectado');
    }).catch(handleError);
  });

  els.logoutBtn.addEventListener('click', () => {
    const token = accessToken;
    clearToken();
    try { localStorage.removeItem(LS.consent); } catch { /* ignorar */ }
    if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token, () => {});
    calendar?.removeAllEvents();
    showLogin('Has cerrado la sesión.');
  });

  function changeCalendar(id) {
    currentCalendarId = id;
    els.calSelect.value = id;
    els.calSelectMobile.value = id;
    applyCalendarSettings();
    calendar?.refetchEvents();
  }
  els.calSelect.addEventListener('change', () => changeCalendar(els.calSelect.value));
  els.calSelectMobile.addEventListener('change', () => { changeCalendar(els.calSelectMobile.value); closeMenu(); });

  els.refreshBtn.addEventListener('click', () => {
    if (!tokenValid()) {
      ensureToken(true).then(() => calendar?.refetchEvents()).catch(handleError);
    } else {
      calendar?.refetchEvents();
    }
  });

  els.newBtn.addEventListener('click', () => openDialog());

  // Tecla N = nuevo evento
  document.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (els.dialog.open || els.app.hidden || !calendarWritable) return;
    if (/^(input|textarea|select)$/i.test(document.activeElement?.tagName)) return;
    e.preventDefault();
    openDialog();
  });

  // Refresco automático: trae cambios hechos desde otros dispositivos
  function autoRefresh() {
    if (!calendar || els.app.hidden || els.dialog.open || els.shiftsDialog.open || els.routineDialog.open || els.pdfDialog.open) return;
    if (document.visibilityState !== 'visible') return;
    if (!tokenValid()) return showReconnect();
    calendar.refetchEvents();
  }
  setInterval(autoRefresh, Math.max(15, Number(CFG.REFRESH_SECONDS) || 60) * 1000);
  document.addEventListener('visibilitychange', autoRefresh);

  async function boot() {
    buildColorOptions();
    els.shiftsBtn.hidden = !(CFG.TURNOS && CFG.TURNOS.PAGINA && CFG.TURNOS.OPERADOR);
    els.routineBtn.hidden = els.shiftsBtn.hidden || !CFG.RUTINA;

    if (!CFG.CLIENT_ID || CFG.CLIENT_ID.startsWith('TU_CLIENT_ID')) {
      showLogin('Falta configurar el CLIENT_ID en config.js (mira el README).');
      return;
    }
    if (location.protocol === 'file:') {
      showLogin('Abre la página desde un servidor (GitHub Pages o «python3 -m http.server»), no como archivo.');
      return;
    }

    try {
      await waitForGoogle();
      initTokenClient();
      els.loginBtn.disabled = false;
    } catch (err) {
      showLogin(err.message);
      return;
    }

    if (loadStoredToken()) enterApp();
    else showLogin();
  }

  boot();
})();
