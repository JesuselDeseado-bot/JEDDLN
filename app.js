const content = document.getElementById('content');
const currentPage = document.getElementById('currentPage');
const toast = document.getElementById('toast');
const authScreen = document.getElementById('authScreen');
const appShell = document.querySelector('.app-shell');
const authMessage = document.getElementById('authMessage');
const loginForm = document.getElementById('loginForm');
const passwordSetupForm = document.getElementById('passwordSetupForm');
const passwordSetupMessage = document.getElementById('passwordSetupMessage');
const forgotPasswordLink = document.getElementById('forgotPasswordLink');
const dialog = document.getElementById('appDialog');
const dialogContent = document.getElementById('dialogContent');
const authHashParams = new URLSearchParams(window.location.hash.slice(1));
const authQueryParams = new URLSearchParams(window.location.search);
const authLinkType = authHashParams.get('type') || authQueryParams.get('type');

const names = {
  dashboard: 'Inicio',
  members: 'Miembros y visitas',
  teams: 'Equipos y servidores',
  users: 'Usuarios y accesos',
  services: 'Planificación de cultos',
  calendar: 'Calendario y actividades',
  notifications: 'Centro de notificaciones',
  news: 'Comunicaciones',
  approvals: 'Solicitudes'
};
const roleNames = {
  super_admin: 'Super administrador',
  admin: 'Administrador',
  lider: 'Líder',
  servidor: 'Servidor'
};
const ADMIN_ROLES = new Set(['super_admin', 'admin']);
const ALLOWED_ROLES = new Set([...ADMIN_ROLES, 'lider', 'servidor']);
let supabase;
let currentUser;
let currentProfile;
let currentSession;
let toastTimer;
let sessionRequest = 0;
let activeProfileLoad;
let initialSessionPromise;
let authEventVersion = 0;
let latestAuthEvent;
let currentView;
let authNotice = '';
let passwordSetupType = ['invite', 'recovery'].includes(authLinkType) ? authLinkType : '';
let passwordSetupRequired = Boolean(passwordSetupType);
let passwordJustSet = false;
const EVENT_TYPES = ['culto', 'reunion', 'evento', 'ensayo', 'capacitacion', 'otro'];
const CORDOBA_TIME_ZONE = 'America/Argentina/Cordoba';
let calendarMonth = getCordobaMonth(new Date());
let calendarRequest = 0;
let dashboardRequest = 0;
let servicesRequest = 0;
let communicationsRequest = 0;
let approvalsRequest = 0;
let servicesCache;
let serviceDetail;
let communicationFilter = 'actuales';
let profileNamesById = new Map();
let notificationUserId;
let notificationChannel;
let notificationPanelOpen = false;
let notificationUnreadCount = 0;
let notificationPreviewItems = [];
let notificationCenterItems = [];
let notificationLiveItems = new Map();
let notificationCenterLoaded = false;
let notificationRealtimeConnected = false;
let notificationCenterFilter = 'todas';
let notificationCenterHasMore = false;
let notificationCenterOffset = 0;
let notificationListRequest = 0;
let notificationCountRequest = 0;
let notificationPreviewRequest = 0;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[character]);
const isAdmin = () => ADMIN_ROLES.has(currentProfile?.rol);
const canManageMembership = () => isAdmin() || currentProfile?.rol === 'lider';

function getCordobaDateParts(date) {
  const normalizedDate = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(normalizedDate.getTime())) {
    throw new Error('La fecha de la actividad no es válida.');
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CORDOBA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(normalizedDate);
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
}

function getCordobaMonth(date) {
  const { year, month } = getCordobaDateParts(date);
  return new Date(Date.UTC(year, month - 1, 1));
}

function cordobaDateTimeParts(value) {
  if (!value) return {};
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CORDOBA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date(value));
  return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
}

function cordobaDateKey(value) {
  const parts = getCordobaDateParts(value);
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function cordobaLocalToIso(date, time) {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!dateMatch || !timeMatch) throw new Error('Ingresá una fecha y un horario válidos.');
  const [, yearText, monthText, dayText] = dateMatch;
  const [, hourText, minuteText] = timeMatch;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute);
  const calendarCheck = new Date(Date.UTC(year, month - 1, day));
  if (calendarCheck.getUTCFullYear() !== year || calendarCheck.getUTCMonth() !== month - 1 ||
      calendarCheck.getUTCDate() !== day || hour > 23 || minute > 59) {
    throw new Error('Ingresá una fecha y un horario válidos.');
  }

  let timestamp = targetUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = cordobaDateTimeParts(new Date(timestamp).toISOString());
    const representedUtc = Date.UTC(
      Number(parts.year), Number(parts.month) - 1, Number(parts.day),
      Number(parts.hour), Number(parts.minute)
    );
    timestamp += targetUtc - representedUtc;
  }
  const result = cordobaDateTimeParts(new Date(timestamp).toISOString());
  if (`${result.year}-${result.month}-${result.day}T${result.hour}:${result.minute}` !== `${date}T${time}`) {
    throw new Error('Ese horario no existe en la zona horaria de Córdoba.');
  }
  return new Date(timestamp).toISOString();
}

function formatCordobaDate(value, options) {
  return new Intl.DateTimeFormat('es-AR', { timeZone: CORDOBA_TIME_ZONE, ...options }).format(new Date(value));
}

function formatCordobaInput(value) {
  const parts = cordobaDateTimeParts(value);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`
  };
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function heading(kicker, title, description, button = '') {
  return `<div class="page-heading"><div><div class="eyebrow">${escapeHtml(kicker)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${button}</div>`;
}

function updatePasswordSetupCopy() {
  const isRecovery = passwordSetupType === 'recovery';
  document.getElementById('passwordSetupTitle').textContent = isRecovery ? 'Restablecer contraseña' : 'Establecer contraseña';
  document.getElementById('passwordSetupDescription').textContent = isRecovery
    ? 'Ingresá una nueva contraseña para recuperar el acceso a tu cuenta.'
    : 'Creá una contraseña para completar la activación de tu acceso.';
}

function showAuth(message = '') {
  appShell.hidden = true;
  authScreen.hidden = false;
  loginForm.hidden = passwordSetupRequired;
  passwordSetupForm.hidden = !passwordSetupRequired;
  updatePasswordSetupCopy();
  authMessage.textContent = message || authNotice;
  authMessage.classList.remove('success-message');
  passwordSetupMessage.textContent = message || authNotice;
  document.getElementById('loginSubmit').disabled = !supabase;
  document.getElementById('loginSubmit').textContent = supabase ? 'Ingresar' : 'Conectando…';
  forgotPasswordLink.setAttribute('aria-disabled', String(!supabase));
  document.getElementById('passwordSetupSubmit').disabled = !supabase;
}

function showPasswordSetup(message = '') {
  if (dialog.open) dialog.close();
  dialogContent.replaceChildren();
  authScreen.hidden = false;
  appShell.hidden = true;
  loginForm.hidden = true;
  passwordSetupForm.hidden = false;
  updatePasswordSetupCopy();
  passwordSetupMessage.textContent = message;
  document.getElementById('passwordSetupSubmit').disabled = !supabase;
}

function showApp() {
  authScreen.hidden = true;
  appShell.hidden = false;
}

function setUserIdentity() {
  const fullName = [currentProfile.nombre, currentProfile.apellido].filter(Boolean).join(' ').trim();
  const initials = [currentProfile.nombre, currentProfile.apellido]
    .filter(Boolean)
    .map(part => part.trim()[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'U';
  document.getElementById('userName').textContent = fullName || currentUser.email;
  document.getElementById('userRole').textContent = roleNames[currentProfile.rol];
  document.getElementById('userInitials').textContent = initials;
  document.getElementById('topInitials').textContent = initials;
  document.querySelector('[data-view="teams"]').hidden = !isAdmin();
  document.querySelector('[data-view="users"]').hidden = currentProfile.rol !== 'super_admin';
}

function invalidateUserSessionData() {
  sessionRequest += 1;
  activeProfileLoad = undefined;
  dashboardRequest += 1;
  calendarRequest += 1;
  servicesRequest += 1;
  communicationsRequest += 1;
  approvalsRequest += 1;
  currentProfile = undefined;
  servicesCache = undefined;
  serviceDetail = undefined;
  currentView = undefined;
  if (dialog.open) dialog.close();
  dialogContent.replaceChildren();
  content.replaceChildren();
  document.querySelectorAll('.nav-item').forEach(button => button.classList.remove('active'));
  currentPage.textContent = names.dashboard;
  clearProfileNameCache();
  clearNotifications();
}

function clearAuthenticatedSession({ clearNotice = false } = {}) {
  invalidateUserSessionData();
  currentSession = undefined;
  currentUser = undefined;
  passwordSetupRequired = false;
  passwordSetupType = '';
  passwordJustSet = false;
  if (clearNotice) authNotice = '';
  showAuth(authNotice);
}

function updateSessionReference(session, { allowUserChange = false } = {}) {
  if (!session?.user?.id) return false;
  const nextId = String(session.user.id);
  const previousId = currentUser?.id == null ? '' : String(currentUser.id);
  if (previousId && previousId !== nextId) {
    if (!allowUserChange) return false;
    invalidateUserSessionData();
  }
  currentSession = session;
  currentUser = session.user;
  return true;
}

function isCurrentProfileRequest(requestId, userId) {
  return requestId === sessionRequest &&
    String(currentSession?.user?.id || '') === userId &&
    String(currentUser?.id || '') === userId;
}

async function setAuthenticatedSession(session, {
  navigateToDashboard = false,
  forceProfileRefresh = false
} = {}) {
  const userId = String(session?.user?.id || '');
  if (!userId) {
    invalidateUserSessionData();
    currentSession = undefined;
    currentUser = undefined;
    const invalidLinkMessage = passwordSetupType === 'recovery'
      ? 'El enlace de recuperación no contiene una sesión válida o ya venció. Solicitá uno nuevo.'
      : 'El enlace de invitación no contiene una sesión válida o ya venció.';
    showAuth(passwordSetupRequired ? invalidLinkMessage : authNotice);
    return;
  }

  const previousId = currentUser?.id == null ? '' : String(currentUser.id);
  if (previousId && previousId !== userId) invalidateUserSessionData();
  currentSession = session;
  currentUser = session.user;

  if (passwordSetupRequired) {
    showPasswordSetup();
    return;
  }
  if (!forceProfileRefresh && previousId === userId && currentProfile) return;
  if (!forceProfileRefresh && activeProfileLoad?.userId === userId) {
    await activeProfileLoad.promise;
    return;
  }

  const requestId = ++sessionRequest;
  showAuth('Verificando tu perfil…');
  document.getElementById('loginSubmit').disabled = true;
  document.getElementById('loginSubmit').textContent = 'Verificando…';

  const profilePromise = (async () => {
    try {
      const { data: profile, error } = await supabase
        .from('perfiles')
        .select('id,nombre,apellido,rol,activo,equipo_id')
        .eq('id', userId)
        .maybeSingle();

      if (!isCurrentProfileRequest(requestId, userId)) return;
      if (error) {
        console.error('Profile lookup failed', error);
        showAuth(`No se pudo verificar tu perfil: ${error.message}`);
        return;
      }
      if (!profile || profile.activo !== true || !ALLOWED_ROLES.has(profile.rol)) {
        authNotice = passwordJustSet
          ? 'Tu contraseña fue actualizada, pero la cuenta aún no está activa. Contactá a un administrador.'
          : 'Tu cuenta no tiene un perfil activo con un rol habilitado. Contactá a un administrador.';
        passwordJustSet = false;
        currentProfile = undefined;
        clearProfileNameCache();
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) {
          console.error('Sign-out after profile rejection failed', signOutError);
          if (isCurrentProfileRequest(requestId, userId)) clearAuthenticatedSession();
        } else if (isCurrentProfileRequest(requestId, userId)) {
          clearAuthenticatedSession();
        }
        return;
      }

      authNotice = '';
      const showPasswordUpdated = passwordJustSet;
      passwordJustSet = false;
      currentProfile = profile;
      setUserIdentity();
      showApp();
      void initializeNotificationCenter(profile.id);
      if (navigateToDashboard) navigate('dashboard');
      if (showPasswordUpdated) showToast('Contraseña actualizada correctamente.');
    } catch (error) {
      if (!isCurrentProfileRequest(requestId, userId)) return;
      console.error('Profile lookup failed', error);
      showAuth(`No se pudo verificar tu perfil: ${error.message}`);
    }
  })();
  activeProfileLoad = { userId, promise: profilePromise };
  try {
    await profilePromise;
  } finally {
    if (activeProfileLoad?.promise === profilePromise) activeProfileLoad = undefined;
  }
}

function processInitialSession(session, eventVersion = authEventVersion) {
  if (!initialSessionPromise &&
      (latestAuthEvent?.event === 'SIGNED_OUT' ||
       (eventVersion !== authEventVersion && latestAuthEvent?.event === 'SIGNED_IN'))) {
    return Promise.resolve();
  }
  if (!initialSessionPromise) {
    const latestSession = ['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(latestAuthEvent?.event)
      ? latestAuthEvent.session
      : session;
    initialSessionPromise = setAuthenticatedSession(latestSession, { navigateToDashboard: true });
  }
  return initialSessionPromise;
}

function processSignedInSession(session) {
  const userId = String(session?.user?.id || '');
  if (!userId) return;
  if (passwordSetupRequired) {
    updateSessionReference(session, { allowUserChange: true });
    showPasswordSetup();
    return;
  }
  if (String(currentUser?.id || '') === userId) {
    currentSession = session;
    currentUser = session.user;
    if (currentProfile) {
      setUserIdentity();
      return;
    }
    if (!activeProfileLoad || activeProfileLoad.userId !== userId) {
      void setAuthenticatedSession(session, { navigateToDashboard: true });
    }
    return;
  }
  void setAuthenticatedSession(session, { navigateToDashboard: true });
}

function showPageError(error, expectedView) {
  if (expectedView && currentView !== expectedView) return;
  console.error('Page data request failed', error);
  content.innerHTML = `<div class="empty-state error-state">No se pudieron cargar los datos. ${escapeHtml(error.message || 'Intentá nuevamente.')}</div>`;
}

async function loadMembers() {
  if (isAdmin()) {
    const { data, error } = await supabase.rpc('listar_miembros_admin');
    if (error) throw error;
    return data || [];
  }
  const { data, error } = await supabase.from('miembros_equipo_basico').select('*');
  if (error) throw error;
  return data || [];
}

async function loadTeams() {
  const { data, error } = await supabase
    .from('equipos')
    .select('id,nombre,descripcion,lider_id,activo')
    .order('nombre');
  if (error) throw error;
  return data || [];
}

async function loadAssignments() {
  const { data, error } = await supabase
    .from('miembros_equipos')
    .select('miembro_id,equipo_id,fecha_ingreso,activo');
  if (error) throw error;
  return data || [];
}

async function loadUpcomingEventCount() {
  const { count, error } = await supabase
    .from('eventos')
    .select('id', { count: 'exact', head: true })
    .gte('fecha_inicio', new Date().toISOString())
    .eq('estado', 'programado');
  if (error) throw error;
  return count;
}

async function loadOpenInternalRequestCount() {
  const { count, error } = await supabase
    .from('solicitudes_internas')
    .select('id', { count: 'exact', head: true })
    .in('estado', ['pendiente', 'en_revision']);
  if (error) throw error;
  return count ?? 0;
}

function getOwnTeams(teams) {
  return teams.filter(team =>
    team.activo === true && (team.id === currentProfile.equipo_id || team.lider_id === currentProfile.id)
  );
}

function renderDashboard() {
  const requestId = ++dashboardRequest;
  const userId = String(currentUser?.id || '');
  content.innerHTML = heading('RESUMEN GENERAL', 'Bienvenido a tu comunidad', 'Resumen de los datos disponibles para tu rol.') +
    '<div class="loading-state">Cargando información…</div>';
  Promise.all([
    loadMembers(),
    loadTeams(),
    loadUpcomingEventCount().then(count => ({ count }), error => ({ error })),
    loadOpenInternalRequestCount().then(count => ({ count }), error => ({ error }))
  ])
    .then(([members, allTeams, upcomingEvents, openRequests]) => {
      if (requestId !== dashboardRequest || !content.isConnected ||
          !currentUser || String(currentUser.id) !== userId ||
          String(currentProfile?.id || '') !== userId || currentView !== 'dashboard') return;
      const teams = (isAdmin() ? allTeams : getOwnTeams(allTeams)).filter(team => team.activo);
      if (upcomingEvents.error) console.error('Upcoming event count request failed', upcomingEvents.error);
      if (openRequests.error) console.error('Open internal request count failed', openRequests.error);
      content.innerHTML = heading('RESUMEN GENERAL', 'Bienvenido a tu comunidad', 'Resumen de los datos disponibles para tu rol.') + `
        <div class="stats">
          <div class="stat-card"><div class="stat-top">Miembros visibles</div><div class="stat-value">${members.length}</div><div class="stat-foot">Según los permisos de tu cuenta</div></div>
          <div class="stat-card"><div class="stat-top">Equipos visibles</div><div class="stat-value">${teams.length}</div><div class="stat-foot">Equipos activos disponibles</div></div>
          <div class="stat-card"><div class="stat-top">Actividades</div><div class="stat-value">${upcomingEvents.error ? '—' : upcomingEvents.count ?? 0}</div><div class="stat-foot">${upcomingEvents.error ? 'No se pudo consultar la agenda' : 'Próximos eventos programados'}</div></div>
          <div class="stat-card"><div class="stat-top">Solicitudes internas abiertas</div><div class="stat-value">${openRequests.error ? '—' : openRequests.count}</div><div class="stat-foot">${openRequests.error ? 'No se pudo consultar las solicitudes' : 'Pendientes o en revisión, según tus permisos'}</div></div>
        </div>
        <div class="notice"><strong>Acceso conectado:</strong> los datos de miembros y equipos se consultan con tu sesión y las políticas RLS de Supabase.</div>`;
    })
    .catch(error => {
      if (requestId === dashboardRequest && String(currentUser?.id || '') === userId && currentView === 'dashboard') {
        showPageError(error, 'dashboard');
      }
    });
}

function memberValue(member, key) {
  return member[key] == null || member[key] === '' ? '—' : String(member[key]);
}

function assignmentLabels(member, assignments, teamMap) {
  const id = member.id;
  if (id == null) return '—';
  const active = assignments.filter(item => String(item.miembro_id) === String(id) && item.activo);
  if (!active.length) return 'Sin equipo activo';
  return active.map(item => teamMap.get(item.equipo_id)?.nombre || 'Equipo asignado').join(', ');
}

function memberActionCell(member, teams, assignments) {
  const id = member.id;
  if (id == null) return '—';
  const idText = escapeHtml(id);
  let actions = '';
  if (isAdmin()) {
    actions += `<button class="action-link" type="button" data-edit-member="${idText}">Editar</button>`;
  }
  if (canManageMembership()) {
    const assigned = assignments.filter(item => String(item.miembro_id) === String(id) && item.activo);
    const availableTeams = teams.filter(team => team.activo && !assigned.some(item => item.equipo_id === team.id));
    const options = availableTeams.map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.nombre)}</option>`).join('');
    if (options) {
      actions += `<form class="inline-assignment" data-assignment-form="${idText}"><select name="teamId" aria-label="Equipo para asignar" required><option value="" selected disabled>Seleccionar equipo</option>${options}</select><button class="action-link" type="submit">Asignar</button></form>`;
    }
    actions += assigned.map(item => {
      const team = teams.find(candidate => candidate.id === item.equipo_id);
      if (!team) return '';
      return `<button class="action-link danger-link" type="button" data-remove-member="${idText}" data-team-id="${escapeHtml(team.id)}" aria-label="Quitar de ${escapeHtml(team.nombre)}">Quitar ${escapeHtml(team.nombre)}</button>`;
    }).join('');
  }
  return actions || '—';
}

function renderAdminMembersTable(members, teams, assignments) {
  const teamMap = new Map(teams.map(team => [team.id, team]));
  return `<div class="table-wrap"><table class="data-table"><thead><tr>
    <th>Persona</th><th>DNI</th><th>Teléfono</th><th>Correo</th><th>Fecha de nacimiento</th><th>Dirección</th><th>Equipos</th><th>Acciones</th>
  </tr></thead><tbody>${members.map(member => `<tr>
    <td><div class="person"><div class="avatar">${escapeHtml(([member.nombre, member.apellido].filter(Boolean).map(part => part[0]).join('')).slice(0, 2).toUpperCase())}</div>${escapeHtml([member.nombre, member.apellido].filter(Boolean).join(' '))}</div></td>
    <td>${escapeHtml(memberValue(member, 'dni'))}</td><td>${escapeHtml(memberValue(member, 'teléfono'))}</td>
    <td>${escapeHtml(memberValue(member, 'email'))}</td><td>${escapeHtml(memberValue(member, 'fecha_nacimiento'))}</td>
    <td>${escapeHtml(memberValue(member, 'dirección'))}</td><td>${escapeHtml(assignmentLabels(member, assignments, teamMap))}</td>
    <td class="action-cell">${memberActionCell(member, teams, assignments)}</td>
  </tr>`).join('')}</tbody></table></div>`;
}

function renderBasicMembersTable(members, teams, assignments) {
  if (!members.length) return '<div class="empty-state">Todavía no hay miembros disponibles para tu equipo.</div>';
  const columns = Object.keys(members[0]);
  return `<div class="table-wrap"><table class="data-table"><thead><tr>${columns.map(key => `<th>${escapeHtml(key)}</th>`).join('')}<th>Equipos</th><th>Acciones</th></tr></thead><tbody>
    ${members.map(member => `<tr>${columns.map(key => `<td>${escapeHtml(memberValue(member, key))}</td>`).join('')}
      <td>${escapeHtml(assignmentLabels(member, assignments, new Map(teams.map(team => [team.id, team]))))}</td>
      <td class="action-cell">${memberActionCell(member, teams, assignments)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function memberFormFields(member = {}, teams = [], isLeader = false, includeTeam = true, assignments = []) {
  const ownTeams = isLeader ? getOwnTeams(teams) : teams.filter(team => team.activo);
  const teamControl = !includeTeam
    ? ''
    : `<label for="memberTeam">Equipo</label><select id="memberTeam" name="equipoId" required><option value="" selected disabled>Seleccionar equipo</option>${ownTeams.map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.nombre)}</option>`).join('')}</select>`;
  const assignmentSummary = includeTeam ? '' : (() => {
    const memberAssignments = assignments.filter(item => String(item.miembro_id) === String(member.id));
    const assignedTeams = memberAssignments.map(item =>
      `${teams.find(team => team.id === item.equipo_id)?.nombre || 'Equipo asignado'}${item.activo ? '' : ' (inactivo)'}`
    );
    const labels = assignedTeams.length
      ? assignedTeams.map(name => `<span class="assignment-chip">${escapeHtml(name)}</span>`).join('')
      : '<span class="form-hint">Sin asignaciones registradas</span>';
    return `<div class="assignment-summary"><span class="field-label">Equipos asignados</span><div class="assignment-chips">${labels}</div></div>`;
  })();
  const optionalFields = isLeader ? '' : `
    <label for="memberDni">DNI</label><input id="memberDni" name="dni" value="${escapeHtml(member.dni || '')}">
    <label for="memberEmail">Correo electrónico</label><input id="memberEmail" name="email" type="email" value="${escapeHtml(member.email || '')}">
    <label for="memberBirthdate">Fecha de nacimiento</label><input id="memberBirthdate" name="fechaNacimiento" type="date" value="${escapeHtml(member.fecha_nacimiento || '')}">
    <label for="memberAddress">Dirección</label><input id="memberAddress" name="direccion" value="${escapeHtml(member['dirección'] || '')}">`;
  return `
    <label for="memberName">Nombre</label><input id="memberName" name="nombre" required value="${escapeHtml(member.nombre || '')}">
    <label for="memberSurname">Apellido</label><input id="memberSurname" name="apellido" required value="${escapeHtml(member.apellido || '')}">
    <label for="memberPhone">Teléfono</label><input id="memberPhone" name="telefono" type="tel" value="${escapeHtml(member['teléfono'] || '')}">
    ${teamControl}${assignmentSummary}${optionalFields}`;
}

function openDialog(title, fields, onSubmit, { submitLabel = 'Guardar', busyLabel = 'Guardando…', onReady = () => {} } = {}) {
  dialogContent.innerHTML = `<form class="dialog-form" id="dialogForm">
    <div class="dialog-heading"><h2>${escapeHtml(title)}</h2><button class="dialog-close" type="button" aria-label="Cerrar">×</button></div>
    <div class="dialog-fields">${fields}</div><p class="form-message" id="dialogMessage" role="alert"></p>
    <div class="dialog-actions"><button class="secondary-btn" type="button" data-dialog-cancel>Cancelar</button><button class="primary-btn" type="submit">${escapeHtml(submitLabel)}</button></div>
  </form>`;
  dialog.showModal();
  const form = document.getElementById('dialogForm');
  form.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  form.querySelector('[data-dialog-cancel]').addEventListener('click', () => dialog.close());
  onReady(form);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const message = document.getElementById('dialogMessage');
    submit.disabled = true;
    submit.textContent = busyLabel;
    message.textContent = '';
    try {
      const result = await onSubmit(new FormData(form));
      if (result === false) {
        submit.disabled = false;
        submit.textContent = submitLabel;
      } else {
        dialog.close();
      }
    } catch (error) {
      console.error('Save operation failed', error);
      message.textContent = error.message || 'No se pudo guardar el cambio.';
      submit.disabled = false;
      submit.textContent = submitLabel;
    }
  });
}

function optionalValue(formData, name) {
  const value = String(formData.get(name) || '').trim();
  return value || null;
}

async function createMember(formData) {
  const teamId = optionalValue(formData, 'equipoId');
  if (!teamId) throw new Error('Seleccioná un equipo antes de guardar.');
  const args = {
    p_nombre: String(formData.get('nombre')).trim(),
    p_apellido: String(formData.get('apellido')).trim(),
    p_telefono: optionalValue(formData, 'telefono'),
    p_equipo_id: teamId,
    p_dni: optionalValue(formData, 'dni'),
    p_email: optionalValue(formData, 'email'),
    p_fecha_nacimiento: optionalValue(formData, 'fechaNacimiento'),
    p_direccion: optionalValue(formData, 'direccion')
  };
  const { error } = await supabase.rpc('crear_miembro_y_asignar', args);
  if (error) throw error;
}

async function editMember(member, formData) {
  const { error } = await supabase.rpc('editar_miembro_admin', {
    p_miembro_id: String(member.id),
    p_nombre: String(formData.get('nombre')).trim(),
    p_apellido: String(formData.get('apellido')).trim(),
    p_dni: optionalValue(formData, 'dni'),
    p_telefono: optionalValue(formData, 'telefono'),
    p_email: optionalValue(formData, 'email'),
    p_fecha_nacimiento: optionalValue(formData, 'fechaNacimiento'),
    p_direccion: optionalValue(formData, 'direccion')
  });
  if (error) throw error;
}

async function renderMembers() {
  content.innerHTML = heading('COMUNIDAD', 'Miembros y visitas', 'Consultá el directorio disponible según tu rol.') +
    '<div class="loading-state">Cargando miembros…</div>';
  try {
    const [members, allTeams, assignments] = await Promise.all([loadMembers(), loadTeams(), loadAssignments()]);
    if (currentProfile === undefined || currentView !== 'members') return;
    const teams = isAdmin() ? allTeams : getOwnTeams(allTeams);
    const canCreate = isAdmin() || currentProfile.rol === 'lider';
    const addButton = canCreate ? '<button class="primary-btn" id="addMemberButton" type="button">＋ Agregar persona</button>' : '';
    const table = isAdmin()
      ? members.length ? renderAdminMembersTable(members, teams, assignments) : '<div class="empty-state">Todavía no hay miembros registrados.</div>'
      : renderBasicMembersTable(members, teams, assignments);
    content.innerHTML = heading('COMUNIDAD', 'Miembros y visitas', 'Consultá el directorio disponible según tu rol.', addButton) + table;

    document.getElementById('addMemberButton')?.addEventListener('click', () => {
      const leader = currentProfile.rol === 'lider';
      const availableTeams = leader ? teams : allTeams;
      const teamIsAvailable = leader ? getOwnTeams(availableTeams).length > 0 : availableTeams.some(team => team.activo);
      if (!teamIsAvailable) {
        showToast('No hay un equipo activo disponible para asignar.');
        return;
      }
      openDialog('Agregar persona', memberFormFields({}, availableTeams, leader), async formData => {
        await createMember(formData);
        showToast('Miembro creado y asignado al equipo.');
        await renderMembers();
      });
    });

    content.querySelectorAll('[data-edit-member]').forEach(button => button.addEventListener('click', () => {
      const member = members.find(item => String(item.id) === button.dataset.editMember);
      if (!member) return;
      openDialog('Editar miembro', memberFormFields(member, allTeams, false, false, assignments), async formData => {
        await editMember(member, formData);
        showToast('Datos del miembro actualizados.');
        await renderMembers();
      });
    }));

    content.querySelectorAll('[data-assignment-form]').forEach(form => form.addEventListener('submit', async event => {
      event.preventDefault();
      const teamId = new FormData(form).get('teamId');
      if (!teamId) return;
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await supabase.rpc('asignar_miembro_equipo', {
          p_miembro_id: form.dataset.assignmentForm,
          p_equipo_id: String(teamId)
        });
        if (error) throw error;
        showToast('Miembro asignado al equipo.');
        await renderMembers();
      } catch (error) {
        console.error('Team assignment failed', error);
        showToast(`No se pudo asignar el miembro: ${error.message}`);
        button.disabled = false;
      }
    }));

    content.querySelectorAll('[data-remove-member]').forEach(button => button.addEventListener('click', async () => {
      if (!window.confirm('¿Quitar lógicamente a esta persona del equipo?')) return;
      button.disabled = true;
      try {
        const { error } = await supabase.rpc('quitar_miembro_equipo', {
          p_miembro_id: button.dataset.removeMember,
          p_equipo_id: button.dataset.teamId
        });
        if (error) throw error;
        showToast('La asignación fue dada de baja.');
        await renderMembers();
      } catch (error) {
        console.error('Team removal failed', error);
        showToast(`No se pudo quitar la asignación: ${error.message}`);
        button.disabled = false;
      }
    }));
  } catch (error) {
    showPageError(error, 'members');
  }
}

function teamCard(team, leaders) {
  const selectedLeader = leaders.some(leader => leader.id === team.lider_id) ? team.lider_id : '';
  return `<article class="team-card">
    <div class="team-symbol">♧</div><h3>${escapeHtml(team.nombre)}</h3>
    <p>${escapeHtml(team.descripcion || 'Sin descripción')}</p>
    <div class="team-meta"><span class="status ${team.activo ? '' : 'pending'}">${team.activo ? 'Activo' : 'Inactivo'}</span>
      <button class="action-link" type="button" data-edit-team="${escapeHtml(team.id)}">Editar</button></div>
    <label class="team-leader-label" for="leader-${escapeHtml(team.id)}">Líder</label>
    <form class="leader-form" data-leader-form="${escapeHtml(team.id)}">
      <select id="leader-${escapeHtml(team.id)}" name="leaderId" required>
        <option value="">Seleccionar líder</option>
        ${leaders.map(leader => `<option value="${escapeHtml(leader.id)}" ${leader.id === selectedLeader ? 'selected' : ''}>${escapeHtml([leader.nombre, leader.apellido].filter(Boolean).join(' '))}</option>`).join('')}
      </select><button class="action-link" type="submit" ${leaders.length ? '' : 'disabled'}>Asignar</button>
    </form>
  </article>`;
}

async function renderTeams() {
  content.innerHTML = heading('SERVICIO', 'Equipos y servidores', 'Administrá equipos, descripciones y sus líderes.', '<button class="primary-btn" id="addTeamButton" type="button">＋ Crear equipo</button>') +
    '<div class="loading-state">Cargando equipos…</div>';
  try {
    const [teams, { data: leaders, error: leadersError }] = await Promise.all([
      loadTeams(),
      supabase.rpc('listar_lideres_disponibles')
    ]);
    if (leadersError) throw leadersError;
    if (!isAdmin() || currentView !== 'teams') return;
    content.innerHTML = heading('SERVICIO', 'Equipos y servidores', 'Administrá equipos, descripciones y sus líderes.', '<button class="primary-btn" id="addTeamButton" type="button">＋ Crear equipo</button>') +
      (teams.length ? `<div class="team-grid">${teams.map(team => teamCard(team, leaders || [])).join('')}</div>` : '<div class="empty-state">Todavía no hay equipos.</div>');

    document.getElementById('addTeamButton').addEventListener('click', () => openDialog('Crear equipo', `
      <label for="teamName">Nombre</label><input id="teamName" name="nombre" required>
      <label for="teamDescription">Descripción</label><textarea id="teamDescription" name="descripcion" rows="3"></textarea>`,
    async formData => {
      const { error } = await supabase.rpc('crear_equipo', {
        p_nombre: String(formData.get('nombre')).trim(),
        p_descripcion: optionalValue(formData, 'descripcion')
      });
      if (error) throw error;
      showToast('Equipo creado.');
      await renderTeams();
    }));

    content.querySelectorAll('[data-edit-team]').forEach(button => button.addEventListener('click', () => {
      const team = teams.find(item => item.id === button.dataset.editTeam);
      if (!team) return;
      openDialog('Editar equipo', `
        <label for="teamName">Nombre</label><input id="teamName" name="nombre" required value="${escapeHtml(team.nombre)}">
        <label for="teamDescription">Descripción</label><textarea id="teamDescription" name="descripcion" rows="3">${escapeHtml(team.descripcion || '')}</textarea>
        <label class="checkbox-field"><input name="activo" type="checkbox" ${team.activo ? 'checked' : ''}> Equipo activo</label>`,
      async formData => {
        const { error } = await supabase.rpc('editar_equipo', {
          p_equipo_id: team.id,
          p_nombre: String(formData.get('nombre')).trim(),
          p_descripcion: optionalValue(formData, 'descripcion'),
          p_activo: formData.get('activo') === 'on'
        });
        if (error) throw error;
        showToast('Equipo actualizado.');
        await renderTeams();
      });
    }));

    content.querySelectorAll('[data-leader-form]').forEach(form => form.addEventListener('submit', async event => {
      event.preventDefault();
      const leaderId = new FormData(form).get('leaderId');
      if (!leaderId) return;
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        const { error } = await supabase.rpc('asignar_lider_equipo', {
          p_equipo_id: form.dataset.leaderForm,
          p_lider_id: String(leaderId)
        });
        if (error) throw error;
        showToast('Líder asignado.');
        await renderTeams();
      } catch (error) {
        console.error('Team leader assignment failed', error);
        showToast(`No se pudo asignar el líder: ${error.message}`);
        button.disabled = false;
      }
    }));
  } catch (error) {
    showPageError(error, 'teams');
  }
}

function userIdentifier(user) {
  const identifier = user.user_id ?? user.id;
  return identifier == null ? '' : String(identifier);
}

function userStatus(user) {
  const rawStatus = user.estado;
  const normalized = String(rawStatus || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (['active', 'activo', 'activa'].includes(normalized)) return { key: 'active', label: 'Activo' };
  if (['inactive', 'inactivo', 'inactiva'].includes(normalized)) return { key: 'inactive', label: 'Inactivo' };
  if ([
    'pending',
    'pendiente',
    'invited',
    'invitation pending',
    'pending invitation',
    'invitation_pending',
    'pending_invitation',
    'pending_invite',
    'invitacion pendiente',
    'invitacion_pendiente'
  ].includes(normalized)) {
    return { key: 'pending', label: 'Invitación pendiente' };
  }
  if (rawStatus === true || user.activo === true) return { key: 'active', label: 'Activo' };
  if (rawStatus === false || user.activo === false) return { key: 'inactive', label: 'Inactivo' };
  return { key: 'unknown', label: String(rawStatus || 'Estado desconocido') };
}

function userTeamName(team) {
  if (!team) return '—';
  if (typeof team === 'string') return team || '—';
  return team.nombre || team.name || team.equipo || '—';
}

async function loadAccessUsers() {
  const { data, error } = await supabase.functions.invoke('admin-user-management', {
    body: { action: 'list' }
  });
  if (error) throw error;
  const users = Array.isArray(data) ? data : data?.users ?? data?.usuarios;
  if (!Array.isArray(users)) {
    throw new Error('La función no devolvió una lista de usuarios reconocible.');
  }
  return users;
}

function inviteUserFields() {
  return `
    <label for="inviteName">Nombre</label><input id="inviteName" name="nombre" required>
    <label for="inviteSurname">Apellido</label><input id="inviteSurname" name="apellido" required>
    <label for="inviteEmail">Correo electrónico</label><input id="inviteEmail" name="email" type="email" required>
    <label for="inviteRole">Rol</label><select id="inviteRole" name="rol" required>
      <option value="" selected disabled>Seleccionar rol</option>
      <option value="admin">Administrador</option>
      <option value="lider">Líder</option>
      <option value="servidor">Servidor</option>
    </select>
    <div id="inviteTeamField" hidden>
      <label for="inviteTeam">Equipo</label>
      <select id="inviteTeam" name="equipo_id"><option value="" selected disabled>Seleccionar equipo</option></select>
      <p class="form-hint" id="inviteTeamHint"></p>
    </div>`;
}

function activeSuperAdminCount(users) {
  return users.filter(user => user.rol === 'super_admin' && userStatus(user).key === 'active').length;
}

function renderAccessUserRow(user, users) {
  const status = userStatus(user);
  const id = userIdentifier(user);
  const isSelf = id && id === String(currentProfile.id);
  const unknownSuperAdminStatus = users.some(candidate =>
    candidate.rol === 'super_admin' && userStatus(candidate).key === 'unknown'
  );
  const lastSuperAdmin = user.rol === 'super_admin' &&
    status.key === 'active' &&
    (activeSuperAdminCount(users) <= 1 || unknownSuperAdminStatus);
  const toggleButton = status.key === 'active' || status.key === 'inactive'
    ? `<button class="action-link ${status.key === 'active' ? 'danger-link' : ''}" type="button" data-user-id="${escapeHtml(id)}" data-next-active="${status.key !== 'active'}" ${isSelf || lastSuperAdmin || !id ? 'disabled' : ''} title="${isSelf ? 'No podés desactivar tu propia cuenta' : lastSuperAdmin ? 'Debe permanecer al menos un superadministrador activo' : !id ? 'La función no devolvió el identificador de esta cuenta' : ''}">${status.key === 'active' ? 'Desactivar' : 'Activar'}</button>`
    : '—';
  return `<tr>
    <td>${escapeHtml([user.nombre, user.apellido].filter(Boolean).join(' ') || '—')}</td>
    <td>${escapeHtml(user.email || '—')}</td>
    <td>${escapeHtml(roleNames[user.rol] || user.rol || '—')}</td>
    <td>${escapeHtml(userTeamName(user.equipo_nombre ?? user.equipo))}</td>
    <td><span class="status ${status.key === 'pending' ? 'pending' : status.key === 'inactive' ? 'inactive' : ''}">${escapeHtml(status.label)}</span></td>
    <td>${escapeHtml(user.invited_at ? moduleDate(user.invited_at) : user.fecha_invitacion || '—')}</td>
    <td>${escapeHtml(user.last_sign_in_at ? moduleDate(user.last_sign_in_at) : user.ultimo_acceso || '—')}</td>
    <td>${isSelf ? '<span class="form-hint">Tu cuenta</span>' : toggleButton}</td>
  </tr>`;
}

async function changeUserActiveState(user, nextActive, button) {
  const actionText = nextActive ? 'activar' : 'desactivar';
  const email = user.email || userIdentifier(user);
  if (!window.confirm(`¿Confirmás ${actionText} la cuenta de ${email}?`)) return;

  button.disabled = true;
  try {
    const { error } = await supabase.functions.invoke('admin-user-management', {
      body: {
        action: 'set_active',
        user_id: userIdentifier(user),
        activo: nextActive
      }
    });
    if (error) throw error;
    showToast(`Cuenta ${nextActive ? 'activada' : 'desactivada'}.`);
    await renderUsers();
  } catch (error) {
    console.error('User status update failed', error);
    showToast(`No se pudo ${actionText} la cuenta: ${error.message}`);
    button.disabled = false;
  }
}

async function renderUsers() {
  if (currentProfile?.rol !== 'super_admin') return;
  content.innerHTML = heading('ACCESOS', 'Usuarios y accesos', 'Administrá invitaciones y el estado de las cuentas.') +
    '<div class="loading-state">Cargando usuarios…</div>';
  try {
    const [users, teams] = await Promise.all([loadAccessUsers(), loadTeams()]);
    if (currentProfile?.rol !== 'super_admin' || currentView !== 'users') return;
    content.innerHTML = heading(
      'ACCESOS',
      'Usuarios y accesos',
      'Administrá invitaciones y el estado de las cuentas.',
      '<button class="primary-btn" id="inviteUserButton" type="button">＋ Invitar usuario</button>'
    ) + (users.length
      ? `<div class="table-wrap"><table class="data-table access-users-table"><thead><tr>
          <th>Nombre</th><th>Correo</th><th>Rol</th><th>Equipo</th><th>Estado</th><th>Fecha de invitación</th><th>Último acceso</th><th>Acciones</th>
        </tr></thead><tbody>${users.map(user => renderAccessUserRow(user, users)).join('')}</tbody></table></div>`
      : '<div class="empty-state">Todavía no hay usuarios para mostrar.</div>');

    document.getElementById('inviteUserButton').addEventListener('click', () => {
      openDialog('Invitar usuario', inviteUserFields(), async formData => {
        const role = String(formData.get('rol') || '');
        const email = String(formData.get('email') || '').trim();
        const teamId = role === 'admin' ? null : optionalValue(formData, 'equipo_id');
        if (!['admin', 'lider', 'servidor'].includes(role)) {
          throw new Error('Seleccioná un rol permitido.');
        }
        if (role !== 'admin') {
          const eligibleTeams = teams.filter(team =>
            team.activo && (role === 'servidor' || !team.lider_id)
          );
          if (!teamId || !eligibleTeams.some(team => team.id === teamId)) {
            throw new Error(role === 'lider'
              ? 'Seleccioná un equipo activo sin líder asignado.'
              : 'Seleccioná un equipo activo.');
          }
        }
        if (!window.confirm(`¿Enviar una invitación real a ${email}?`)) return false;

        const { error } = await supabase.functions.invoke('admin-user-management', {
          body: {
            action: 'invite',
            email,
            nombre: String(formData.get('nombre')).trim(),
            apellido: String(formData.get('apellido')).trim(),
            rol: role,
            equipo_id: teamId
          }
        });
        if (error) throw error;
        showToast(`Invitación enviada a ${email}.`);
        await renderUsers();
      }, {
        submitLabel: 'Enviar invitación',
        busyLabel: 'Enviando invitación…',
        onReady: form => {
          const roleSelect = form.elements.rol;
          const teamField = form.querySelector('#inviteTeamField');
          const teamSelect = form.elements.equipo_id;
          const teamHint = form.querySelector('#inviteTeamHint');
          const updateTeamOptions = () => {
            const role = roleSelect.value;
            const needsTeam = role === 'lider' || role === 'servidor';
            const eligibleTeams = teams.filter(team =>
              team.activo && (role !== 'lider' || !team.lider_id)
            );
            teamField.hidden = !needsTeam;
            teamSelect.required = needsTeam;
            teamSelect.innerHTML = `<option value="" selected disabled>Seleccionar equipo</option>${eligibleTeams.map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.nombre)}</option>`).join('')}`;
            teamHint.textContent = needsTeam && !eligibleTeams.length
              ? role === 'lider' ? 'No hay equipos activos sin líder asignado.' : 'No hay equipos activos disponibles.'
              : '';
          };
          roleSelect.addEventListener('change', updateTeamOptions);
          updateTeamOptions();
        }
      });
    });

    content.querySelectorAll('[data-user-id]').forEach(button => button.addEventListener('click', () => {
      const user = users.find(candidate => userIdentifier(candidate) === button.dataset.userId);
      if (!user || button.disabled) return;
      void changeUserActiveState(user, button.dataset.nextActive === 'true', button);
    }));
  } catch (error) {
    showPageError(error, 'users');
  }
}

function eventTypeLabel(type) {
 const labels = {
   culto: 'Culto',
   reunion: 'Reunión',
   evento: 'Evento',
   ensayo: 'Ensayo',
   capacitacion: 'Capacitación',
   otro: 'Otro'
 };
 return labels[type] || type;
}

function renderCalendarGrid(month, events) {
 const year = month.getUTCFullYear();
 const monthIndex = month.getUTCMonth();
 const firstDay = new Date(Date.UTC(year, monthIndex, 1));
 const leadingDays = (firstDay.getUTCDay() + 6) % 7;
 const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
 const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;
 const eventCounts = new Map();
 events.forEach(event => {
   const key = cordobaDateKey(event.fecha_inicio);
   eventCounts.set(key, (eventCounts.get(key) || 0) + 1);
 });
 const weekdayNames = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
 const weekdays = weekdayNames.map(day => `<div class="calendar-weekday">${day}</div>`).join('');
 const days = Array.from({ length: cellCount }, (_, index) => {
   const day = index - leadingDays + 1;
   const inMonth = day >= 1 && day <= daysInMonth;
   if (!inMonth) {
     const outsideDay = day < 1
       ? new Date(Date.UTC(year, monthIndex, day)).getUTCDate()
       : day - daysInMonth;
     return `<div class="calendar-day outside-month" aria-hidden="true"><b>${outsideDay}</b></div>`;
   }
   const key = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
   const eventCount = eventCounts.get(key) || 0;
   const isToday = key === cordobaDateKey(new Date());
   return `<div class="calendar-day${eventCount ? ' marked' : ''}${isToday ? ' today-cell' : ''}" aria-label="${day}, ${eventCount} actividades">
     <b>${day}</b>${eventCount ? `<span class="calendar-event-count">${eventCount}</span>` : ''}
   </div>`;
 }).join('');
 return `<div class="calendar-grid-wrap"><div class="calendar-weekdays">${weekdays}</div><div class="calendar-grid">${days}</div></div>`;
}

function renderEventCard(event, teams) {
 const startDate = formatCordobaInput(event.fecha_inicio).date;
 const endDate = event.fecha_fin ? formatCordobaInput(event.fecha_fin).date : '';
 const startTime = formatCordobaDate(event.fecha_inicio, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
 const endText = event.fecha_fin
   ? ` – ${startDate === endDate ? '' : `${formatCordobaDate(event.fecha_fin, { dateStyle: 'short' })} `}${formatCordobaDate(event.fecha_fin, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`
   : '';
 const team = event.equipo_id ? teams.get(String(event.equipo_id)) : null;
 const canceled = event.estado === 'cancelado';
 return `<article class="calendar-event${canceled ? ' canceled-event' : ''}">
   <div class="calendar-event-date">${escapeHtml(formatCordobaDate(event.fecha_inicio, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>
   <div class="calendar-event-main">
     <div class="calendar-event-title-row"><h3>${escapeHtml(event.titulo)}</h3><span class="tag ${canceled ? 'canceled-tag' : 'gold'}">${escapeHtml(eventTypeLabel(event.tipo))}</span></div>
     <p class="calendar-event-details">${escapeHtml(formatCordobaDate(event.fecha_inicio, { dateStyle: 'long' }))} · ${escapeHtml(startTime)}${escapeHtml(endText)}</p>
     <p class="calendar-event-details">${escapeHtml(event.ubicacion || 'Sin lugar especificado')}${team ? ` · Equipo: ${escapeHtml(team.nombre)}` : event.equipo_id ? ' · Equipo asignado' : ' · Actividad general'}</p>
     ${event.descripcion ? `<p class="calendar-event-description">${escapeHtml(event.descripcion)}</p>` : ''}
   </div>
   <span class="status ${canceled ? 'canceled-status' : ''}">${canceled ? 'Cancelado' : 'Programado'}</span>
   ${isAdmin() ? `<div class="calendar-event-actions">
     <button class="action-link" type="button" data-edit-event="${escapeHtml(event.id)}">Editar</button>
     ${!canceled ? `<button class="action-link danger-link" type="button" data-cancel-event="${escapeHtml(event.id)}">Cancelar</button>` : ''}
   </div>` : ''}
 </article>`;
}

function eventFormFields(event, teams) {
 const start = event.fecha_inicio ? formatCordobaInput(event.fecha_inicio) : {};
 const end = event.fecha_fin ? formatCordobaInput(event.fecha_fin) : {};
 const selectedTeam = event.equipo_id == null
   ? (event.id == null ? '' : 'general')
   : String(event.equipo_id);
 const availableTeams = teams.filter(team => team.activo || String(team.id) === selectedTeam);
 return `
   <label for="eventTitle">Título</label><input id="eventTitle" name="titulo" required minlength="3" maxlength="140" value="${escapeHtml(event.titulo || '')}">
   <label for="eventType">Tipo</label><select id="eventType" name="tipo" required>
     <option value="" disabled ${event.tipo ? '' : 'selected'}>Seleccionar tipo</option>
     ${EVENT_TYPES.map(type => `<option value="${type}" ${event.tipo === type ? 'selected' : ''}>${escapeHtml(eventTypeLabel(type))}</option>`).join('')}
   </select>
   <div class="event-date-fields">
     <div><label for="eventStartDate">Fecha de inicio</label><input id="eventStartDate" name="fecha_inicio" type="date" required value="${escapeHtml(start.date || '')}"></div>
     <div><label for="eventStartTime">Hora de inicio</label><input id="eventStartTime" name="hora_inicio" type="time" required value="${escapeHtml(start.time || '')}"></div>
     <div><label for="eventEndDate">Fecha de finalización</label><input id="eventEndDate" name="fecha_fin" type="date" value="${escapeHtml(end.date || '')}"></div>
     <div><label for="eventEndTime">Hora de finalización</label><input id="eventEndTime" name="hora_fin" type="time" value="${escapeHtml(end.time || '')}"></div>
   </div>
   <label for="eventLocation">Ubicación</label><input id="eventLocation" name="ubicacion" value="${escapeHtml(event.ubicacion || '')}">
   <label for="eventTeam">Equipo</label><select id="eventTeam" name="equipo_id" required>
     <option value="" disabled ${selectedTeam ? '' : 'selected'}>Seleccionar alcance</option>
     <option value="general" ${selectedTeam === 'general' ? 'selected' : ''}>Actividad general de la iglesia</option>
     ${availableTeams.map(team => `<option value="${escapeHtml(team.id)}" ${String(team.id) === selectedTeam ? 'selected' : ''}>${escapeHtml(team.nombre)}</option>`).join('')}
   </select>
   <p class="notice">Las actividades generales son visibles para toda la comunidad. Las actividades de equipo solo son visibles para los integrantes autorizados</p>
   <label for="eventDescription">Descripción</label><textarea id="eventDescription" name="descripcion" rows="3">${escapeHtml(event.descripcion || '')}</textarea>`;
}

function eventFormValues(formData) {
 const title = String(formData.get('titulo') || '').trim();
 const type = String(formData.get('tipo') || '');
 const scope = String(formData.get('equipo_id') || '');
 if (!title) throw new Error('Ingresá el título de la actividad.');
 if (!EVENT_TYPES.includes(type)) throw new Error('Seleccioná un tipo de actividad válido.');
 if (!scope) throw new Error('Seleccioná un alcance para la actividad.');
 const start = cordobaLocalToIso(String(formData.get('fecha_inicio') || ''), String(formData.get('hora_inicio') || ''));
 const endDate = String(formData.get('fecha_fin') || '');
 const endTime = String(formData.get('hora_fin') || '');
 if (Boolean(endDate) !== Boolean(endTime)) {
   throw new Error('Completá la fecha y la hora de finalización, o dejá ambas vacías.');
 }
 const end = endDate ? cordobaLocalToIso(endDate, endTime) : null;
 if (end && new Date(end) < new Date(start)) {
   throw new Error('La finalización no puede ser anterior al inicio.');
 }
 return {
   titulo: title,
   tipo: type,
   fecha_inicio: start,
   descripcion: optionalValue(formData, 'descripcion'),
   fecha_fin: end,
   ubicacion: optionalValue(formData, 'ubicacion'),
   equipo_id: scope === 'general' ? null : scope
 };
}

function openEventDialog(event = {}, teams = []) {
 if (!isAdmin()) return;
 const editing = event.id != null;
 openDialog(editing ? 'Editar actividad' : 'Crear actividad', eventFormFields(event, teams), async formData => {
   const values = eventFormValues(formData);
   const eventArgs = {
     p_titulo: values.titulo,
     p_tipo: values.tipo,
     p_fecha_inicio: values.fecha_inicio,
     p_descripcion: values.descripcion,
     p_fecha_fin: values.fecha_fin,
     p_ubicacion: values.ubicacion,
     p_equipo_id: values.equipo_id
   };
   const { error } = editing
     ? await supabase.rpc('editar_evento', { p_evento_id: event.id, ...eventArgs })
     : await supabase.rpc('crear_evento', eventArgs);
   if (error) throw error;
   showToast(editing ? 'Actividad actualizada.' : 'Actividad creada.');
   if (currentView === 'services') await renderServices();
   else await renderCalendar();
 });
}

async function cancelEvent(event, button) {
 if (!isAdmin() || event.estado === 'cancelado') return;
 if (!window.confirm(`¿Confirmás cancelar la actividad "${event.titulo}"?`)) return;
 button.disabled = true;
 try {
   const { error } = await supabase.rpc('cancelar_evento', { p_evento_id: event.id });
   if (error) throw error;
   showToast('Actividad cancelada.');
   await renderCalendar();
 } catch (error) {
   console.error('Event cancellation failed', error);
   showToast(`No se pudo cancelar la actividad: ${error.message}`);
   button.disabled = false;
 }
}

async function renderCalendar() {
 const requestId = ++calendarRequest;
 const year = calendarMonth.getUTCFullYear();
 const monthIndex = calendarMonth.getUTCMonth();
 const monthLabel = new Intl.DateTimeFormat('es-AR', {
   timeZone: CORDOBA_TIME_ZONE,
   month: 'long',
   year: 'numeric'
 }).format(new Date(Date.UTC(year, monthIndex, 15, 12)));
 const addButton = isAdmin() ? '<button class="primary-btn" id="addEventButton" type="button">＋ Crear actividad</button>' : '';
 const pageHeading = heading('AGENDA', 'Calendario y actividades', 'Organizá y consultá las actividades de nuestra comunidad.', addButton);
 const calendarToolbar = `<section class="panel calendar-panel">
   <div class="calendar-toolbar">
     <h2>${escapeHtml(monthLabel)}</h2>
     <div class="calendar-toolbar-actions">
       <button class="secondary-btn" id="calendarToday" type="button">Hoy</button>
       <button class="secondary-btn calendar-nav-button" id="calendarPrevious" type="button" aria-label="Mes anterior">‹</button>
       <button class="secondary-btn calendar-nav-button" id="calendarNext" type="button" aria-label="Mes siguiente">›</button>
     </div>
   </div>
   <div class="loading-state">Cargando actividades…</div>
 </section>`;
 content.innerHTML = pageHeading + calendarToolbar;

 try {
   const start = cordobaLocalToIso(`${year}-${String(monthIndex + 1).padStart(2, '0')}-01`, '00:00');
   const nextMonth = new Date(Date.UTC(year, monthIndex + 1, 1));
   const end = cordobaLocalToIso(`${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`, '00:00');
   const [eventResult, teams] = await Promise.all([
     supabase.from('eventos')
       .select('id,titulo,descripcion,tipo,fecha_inicio,fecha_fin,ubicacion,equipo_id,estado,creado_por,created_at,updated_at')
       .gte('fecha_inicio', start)
       .lt('fecha_inicio', end)
       .order('fecha_inicio', { ascending: true }),
     loadTeams()
   ]);
   if (eventResult.error) throw eventResult.error;
   if (requestId !== calendarRequest || currentProfile === undefined || currentView !== 'calendar') return;
   const events = [...new Map((eventResult.data || []).map(event => [String(event.id), event])).values()];
   const teamMap = new Map(teams.map(team => [String(team.id), team]));
   content.innerHTML = pageHeading + `<section class="panel calendar-panel">
     <div class="calendar-toolbar">
       <h2>${escapeHtml(monthLabel)}</h2>
       <div class="calendar-toolbar-actions">
         <button class="secondary-btn" id="calendarToday" type="button">Hoy</button>
         <button class="secondary-btn calendar-nav-button" id="calendarPrevious" type="button" aria-label="Mes anterior">‹</button>
         <button class="secondary-btn calendar-nav-button" id="calendarNext" type="button" aria-label="Mes siguiente">›</button>
       </div>
     </div>
     ${renderCalendarGrid(calendarMonth, events)}
   </section>
   <section class="calendar-agenda">
     <div class="calendar-agenda-heading"><h2>Agenda del mes</h2><span>${events.length} ${events.length === 1 ? 'actividad' : 'actividades'}</span></div>
     ${events.length
       ? `<div class="calendar-event-list">${events.map(event => renderEventCard(event, teamMap)).join('')}</div>`
       : '<div class="empty-state panel">No hay actividades para este mes.</div>'}
   </section>`;

   document.getElementById('calendarPrevious').addEventListener('click', () => {
     calendarMonth = new Date(Date.UTC(year, monthIndex - 1, 1));
     void renderCalendar();
   });
   document.getElementById('calendarNext').addEventListener('click', () => {
     calendarMonth = new Date(Date.UTC(year, monthIndex + 1, 1));
     void renderCalendar();
   });
   document.getElementById('calendarToday').addEventListener('click', () => {
     calendarMonth = getCordobaMonth(new Date());
     void renderCalendar();
   });
   document.getElementById('addEventButton')?.addEventListener('click', () => openEventDialog({}, teams));
   content.querySelectorAll('[data-edit-event]').forEach(button => button.addEventListener('click', () => {
     const event = events.find(item => String(item.id) === button.dataset.editEvent);
     if (event) openEventDialog(event, teams);
   }));
   content.querySelectorAll('[data-cancel-event]').forEach(button => button.addEventListener('click', () => {
     const event = events.find(item => String(item.id) === button.dataset.cancelEvent);
     if (event) void cancelEvent(event, button);
   }));
 } catch (error) {
   if (requestId !== calendarRequest) return;
   showPageError(error, 'calendar');
 }
}

const COMMUNICATION_STATES = [
  ['borrador', 'Borrador'],
  ['publicada', 'Publicada']
];
const COMMUNICATION_FILTERS = [
  ['actuales', 'Actuales'],
  ['general', 'Generales'],
  ['equipo', 'De equipo'],
  ['importantes', 'Importantes'],
  ['anteriores', 'Anteriores']
];
const INTERNAL_REQUEST_CATEGORIES = [
  ['materiales', 'Materiales'],
  ['mantenimiento', 'Mantenimiento'],
  ['sonido', 'Sonido'],
  ['camaras_multimedia', 'Cámaras y multimedia'],
  ['organizacion', 'Organización'],
  ['evento', 'Eventos'],
  ['otro', 'Otros']
];
const INTERNAL_REQUEST_STATES = [
  ['pendiente', 'Pendiente'],
  ['en_revision', 'En revisión'],
  ['aprobada', 'Aprobada'],
  ['rechazada', 'Rechazada'],
  ['finalizada', 'Finalizada']
];
const REQUEST_PRIORITIES = [
  ['baja', 'Baja'],
  ['normal', 'Normal'],
  ['alta', 'Alta'],
  ['urgente', 'Urgente']
];
const PASTORAL_CATEGORIES = [
  ['oracion', 'Oración'],
  ['acompanamiento', 'Acompañamiento'],
  ['asistencia', 'Asistencia'],
  ['otro', 'Otros']
];
const PASTORAL_STATES = [
  ['recibida', 'Recibida'],
  ['en_atencion', 'En atención'],
  ['respondida', 'Respondida'],
  ['finalizada', 'Finalizada']
];

function optionMarkup(options, selectedValue = '') {
  return options.map(([value, label]) =>
    `<option value="${escapeHtml(value)}" ${String(value) === String(selectedValue) ? 'selected' : ''}>${escapeHtml(label)}</option>`
  ).join('');
}

function moduleDate(value) {
  if (!value || Number.isNaN(new Date(value).getTime())) return 'Fecha no disponible';
  return formatCordobaDate(value, { dateStyle: 'medium', timeStyle: 'short' });
}

function profileLabel(profileId, names = profileNamesById) {
  if (profileId == null) return 'Usuario';
  return names.get(String(profileId)) || 'Usuario';
}

function clearProfileNameCache() {
  profileNamesById = new Map();
}

async function loadVisibleProfileNames(profileIds) {
  const ids = [...new Set(profileIds
    .filter(id => id != null && String(id).trim())
    .map(id => String(id)))];
  if (!ids.length) return new Map();

  const { data, error } = await supabase.rpc('listar_nombres_perfiles_visibles', {
    p_usuario_ids: ids
  });
  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error('La función de nombres visibles no devolvió una lista válida.');
  }

  const names = new Map();
  data.forEach(profile => {
    if (profile.id == null) return;
    const fullName = [profile.nombre, profile.apellido]
      .map(value => String(value || '').trim())
      .filter(Boolean)
      .join(' ');
    names.set(String(profile.id), fullName || 'Usuario');
  });
  return names;
}

function canManageCommunication(communication, teams) {
  if (isAdmin()) return true;
  if (currentProfile?.rol !== 'lider' || communication.alcance !== 'equipo') return false;
  const team = teams.find(item => String(item.id) === String(communication.equipo_id));
  return Boolean(team) && String(team.lider_id) === String(currentProfile.id);
}

async function deleteAdminManagedRecord({ rpcName, args, label, successMessage, isCurrent, refresh, button }) {
  if (!isAdmin()) return;
  if (!window.confirm(`¿Eliminar definitivamente ${label}? Esta acción no se puede deshacer.`)) return;

  if (button) button.disabled = true;
  try {
    const { error } = await supabase.rpc(rpcName, args);
    if (error) throw error;
    showToast(successMessage);
    if (isCurrent()) void refresh();
  } catch (error) {
    console.error('Admin deletion failed', error);
    showToast(`No se pudo eliminar: ${error.message}`);
    if (button) button.disabled = false;
  }
}

function communicationCard(communication, teams, names) {
  const team = teams.find(item => String(item.id) === String(communication.equipo_id));
  const isArchived = communication.estado === 'archivada';
  const isDraft = communication.estado === 'borrador';
  const canManage = canManageCommunication(communication, teams);
  const scopeLabel = communication.alcance === 'general'
    ? 'General'
    : `Equipo: ${team?.nombre || 'Equipo'}`;
  const date = communication.publicada_at || communication.created_at || communication.updated_at;
  const actions = canManage
    ? `<div class="module-card-actions">
        ${!isArchived ? `<button class="action-link" type="button" data-edit-communication="${escapeHtml(communication.id)}">Editar</button>
        <button class="action-link danger-link" type="button" data-archive-communication="${escapeHtml(communication.id)}">Archivar</button>` : ''}
        ${isAdmin() ? `<button class="action-link danger-link" type="button" data-delete-communication="${escapeHtml(communication.id)}">Eliminar</button>` : ''}
      </div>`
    : '';
  return `<article class="module-card communication-card">
    <div class="module-card-heading"><h3>${escapeHtml(communication.titulo)}</h3>
      <div class="module-badges">
        ${isDraft ? '<span class="status pending">Borrador</span>' : ''}
        ${communication.estado === 'publicada' ? '<span class="status">Publicada</span>' : ''}
        ${isArchived ? '<span class="status inactive">Archivada</span>' : ''}
        ${communication.importante ? '<span class="status communication-important">Importante</span>' : ''}
      </div>
    </div>
    <p class="module-card-content">${escapeHtml(communication.contenido)}</p>
    <div class="module-card-meta"><span>${escapeHtml(scopeLabel)}</span>
      <span>Autor: ${escapeHtml(profileLabel(communication.creado_por, names))}</span>
      <time datetime="${escapeHtml(date || '')}">${escapeHtml(moduleDate(date))}</time>
    </div>
    ${actions}
  </article>`;
}

function renderCommunicationList(items, teams, names) {
  const list = document.getElementById('communicationList');
  if (!list) return;
  const filtered = items.filter(item => {
    if (communicationFilter === 'anteriores') return item.estado === 'archivada';
    if (item.estado === 'archivada') return false;
    if (communicationFilter === 'general') return item.alcance === 'general';
    if (communicationFilter === 'equipo') return item.alcance === 'equipo';
    if (communicationFilter === 'importantes') return item.importante === true;
    return true;
  });
  list.innerHTML = filtered.length
    ? filtered.map(item => communicationCard(item, teams, names)).join('')
    : `<div class="empty-state">${communicationFilter === 'anteriores'
      ? 'No hay comunicaciones anteriores o archivadas disponibles.'
      : 'No hay comunicaciones para este filtro.'}</div>`;
  list.querySelectorAll('[data-edit-communication]').forEach(button => {
    button.addEventListener('click', () => {
      const item = items.find(communication => String(communication.id) === button.dataset.editCommunication);
      if (item && canManageCommunication(item, teams)) {
        openCommunicationDialog(item, teams, communicationsRequest);
      }
    });
  });
  list.querySelectorAll('[data-archive-communication]').forEach(button => {
    button.addEventListener('click', () => {
      const item = items.find(communication => String(communication.id) === button.dataset.archiveCommunication);
      if (item && canManageCommunication(item, teams)) {
        void archiveCommunication(item, teams, communicationsRequest);
      }
    });
  });
  list.querySelectorAll('[data-delete-communication]').forEach(button => {
    button.addEventListener('click', () => {
      const item = items.find(communication => String(communication.id) === button.dataset.deleteCommunication);
      if (!item || !isAdmin()) return;
      void deleteAdminManagedRecord({
        rpcName: 'eliminar_comunicacion_admin',
        args: { p_comunicacion_id: item.id },
        label: `la comunicación "${item.titulo}"`,
        successMessage: 'Comunicación eliminada.',
        isCurrent: () => currentView === 'news',
        refresh: renderCommunications,
        button
      });
    });
  });
}

function openCommunicationDialog(communication, teams, requestId) {
  const editing = Boolean(communication);
  const canCreate = isAdmin() || currentProfile?.rol === 'lider';
  if (editing ? !canManageCommunication(communication, teams) : !canCreate) return;

  const ownTeams = teams.filter(team => team.activo === true &&
    String(team.lider_id) === String(currentProfile.id));
  const selectableTeams = isAdmin() ? teams.filter(team => team.activo === true) : ownTeams;
  if (!editing && currentProfile.rol === 'lider' && !selectableTeams.length) {
    showToast('No tenés un equipo activo asignado para publicar comunicaciones.');
    return;
  }
  const fields = editing
    ? `<label for="communicationTitle">Título</label><input id="communicationTitle" name="titulo" required minlength="3" maxlength="140" value="${escapeHtml(communication.titulo)}">
      <label for="communicationContent">Contenido</label><textarea id="communicationContent" name="contenido" rows="6" required minlength="1" maxlength="12000">${escapeHtml(communication.contenido)}</textarea>
      <p class="form-hint">Alcance: ${escapeHtml(communication.alcance === 'general' ? 'General' : selectableTeams.find(team => String(team.id) === String(communication.equipo_id))?.nombre || 'Equipo')}</p>
      <label class="checkbox-field"><input name="importante" type="checkbox" ${communication.importante ? 'checked' : ''}> Marcar como importante</label>
      <label for="communicationState">Estado</label><select id="communicationState" name="estado">${optionMarkup(COMMUNICATION_STATES, communication.estado)}</select>`
    : `${isAdmin()
      ? `<label for="communicationScope">Alcance</label><select id="communicationScope" name="alcance" required>
          <option value="general" selected>General</option><option value="equipo">Equipo específico</option>
        </select>`
      : '<input type="hidden" name="alcance" value="equipo"><p class="form-hint">La comunicación se dirigirá a tu equipo.</p>'}
      <div id="communicationTeamField" ${isAdmin() ? 'hidden' : ''}>
        <label for="communicationTeam">Equipo</label>
        <select id="communicationTeam" name="equipo_id" ${isAdmin() ? '' : 'required'}>
          <option value="">Seleccionar equipo</option>
          ${selectableTeams.map(team => `<option value="${escapeHtml(team.id)}" ${!isAdmin() && selectableTeams.length === 1 ? 'selected' : ''}>${escapeHtml(team.nombre)}</option>`).join('')}
        </select>
      </div>
      <label for="communicationTitle">Título</label><input id="communicationTitle" name="titulo" required minlength="3" maxlength="140">
      <label for="communicationContent">Contenido</label><textarea id="communicationContent" name="contenido" rows="6" required minlength="1" maxlength="12000"></textarea>
      <label class="checkbox-field"><input name="importante" type="checkbox"> Marcar como importante</label>
      <label for="communicationState">Acción</label><select id="communicationState" name="estado">${optionMarkup(COMMUNICATION_STATES, 'publicada')}</select>`;

  openDialog(editing ? 'Editar comunicación' : 'Nueva comunicación', fields, async formData => {
    const title = String(formData.get('titulo') || '').trim();
    const body = String(formData.get('contenido') || '').trim();
    const state = String(formData.get('estado') || '');
    const important = formData.get('importante') === 'on';
    if (!title || !body) throw new Error('Ingresá un título y un contenido.');
    if (!COMMUNICATION_STATES.some(([value]) => value === state)) {
      throw new Error('Seleccioná un estado válido.');
    }

    if (editing) {
      const { error } = await supabase.rpc('editar_comunicacion', {
        p_comunicacion_id: communication.id,
        p_titulo: title,
        p_contenido: body,
        p_importante: important,
        p_estado: state
      });
      if (error) throw error;
      showToast(state === 'publicada' ? 'Comunicación publicada.' : 'Borrador guardado.');
    } else {
      const scope = String(formData.get('alcance') || '');
      const teamId = scope === 'equipo' ? optionalValue(formData, 'equipo_id') : null;
      if (!['general', 'equipo'].includes(scope)) throw new Error('Seleccioná un alcance válido.');
      if (scope === 'equipo' && !teamId) throw new Error('Seleccioná el equipo destinatario.');
      if (currentProfile.rol === 'lider' &&
          (scope !== 'equipo' || !ownTeams.some(team => String(team.id) === String(teamId)))) {
        throw new Error('Solo podés publicar comunicaciones para tu propio equipo.');
      }
      const { error } = await supabase.rpc('crear_comunicacion', {
        p_titulo: title,
        p_contenido: body,
        p_alcance: scope,
        p_equipo_id: teamId,
        p_importante: important,
        p_estado: state
      });
      if (error) throw error;
      showToast(state === 'publicada' ? 'Comunicación publicada.' : 'Borrador guardado.');
    }
    if (currentView === 'news' && requestId === communicationsRequest) void renderCommunications();
  });

  if (!editing && isAdmin()) {
    document.getElementById('communicationScope')?.addEventListener('change', event => {
      const teamField = document.getElementById('communicationTeamField');
      const teamSelect = document.getElementById('communicationTeam');
      const needsTeam = event.currentTarget.value === 'equipo';
      teamField.hidden = !needsTeam;
      teamSelect.required = needsTeam;
      if (!needsTeam) teamSelect.value = '';
    });
  }
}

async function archiveCommunication(communication, teams, requestId) {
  if (!canManageCommunication(communication, teams) || communication.estado === 'archivada') return;
  if (!window.confirm(`¿Archivar la comunicación "${communication.titulo}"?`)) return;
  try {
    const { error } = await supabase.rpc('editar_comunicacion', {
      p_comunicacion_id: communication.id,
      p_titulo: communication.titulo,
      p_contenido: communication.contenido,
      p_importante: communication.importante === true,
      p_estado: 'archivada'
    });
    if (error) throw error;
    showToast('Comunicación archivada.');
    if (currentView === 'news' && requestId === communicationsRequest) void renderCommunications();
  } catch (error) {
    console.error('Communication archive failed', error);
    showToast(`No se pudo archivar la comunicación: ${error.message}`);
  }
}

async function renderCommunications() {
  const requestId = ++communicationsRequest;
  communicationFilter = COMMUNICATION_FILTERS.some(([value]) => value === communicationFilter)
    ? communicationFilter
    : 'actuales';
  content.innerHTML = heading(
    'COMUNIDAD',
    'Comunicaciones',
    'Anuncios generales y novedades de los equipos.',
    isAdmin() || currentProfile?.rol === 'lider'
      ? '<button class="primary-btn" id="createCommunication" type="button">＋ Nueva comunicación</button>'
      : ''
  ) + '<div class="loading-state">Cargando comunicaciones…</div>';
  try {
    const [communicationResult, teams] = await Promise.all([
      supabase.from('comunicaciones')
        .select('id,titulo,contenido,alcance,equipo_id,importante,estado,publicada_at,creado_por,actualizado_por,created_at,updated_at')
        .order('created_at', { ascending: false }),
      loadTeams()
    ]);
    if (communicationResult.error) throw communicationResult.error;
    if (requestId !== communicationsRequest || currentView !== 'news') return;
    const items = communicationResult.data || [];
    const names = await loadVisibleProfileNames(items.map(item => item.creado_por));
    if (requestId !== communicationsRequest || currentView !== 'news') return;
    profileNamesById = names;
    content.innerHTML = heading(
      'COMUNIDAD',
      'Comunicaciones',
      'Anuncios generales y novedades de los equipos.',
      isAdmin() || currentProfile?.rol === 'lider'
        ? '<button class="primary-btn" id="createCommunication" type="button">＋ Nueva comunicación</button>'
        : ''
    ) + `<div class="module-filters" role="group" aria-label="Filtrar comunicaciones">
        ${COMMUNICATION_FILTERS.map(([value, label]) => `<button class="secondary-btn ${communicationFilter === value ? 'active-filter' : ''}" type="button" data-communication-filter="${value}" aria-pressed="${communicationFilter === value}">${label}</button>`).join('')}
      </div><div class="module-list" id="communicationList"></div>`;
    renderCommunicationList(items, teams, names);
    content.querySelectorAll('[data-communication-filter]').forEach(button => {
      button.addEventListener('click', () => {
        communicationFilter = button.dataset.communicationFilter;
        content.querySelectorAll('[data-communication-filter]').forEach(filterButton => {
          const active = filterButton === button;
          filterButton.classList.toggle('active-filter', active);
          filterButton.setAttribute('aria-pressed', String(active));
        });
        renderCommunicationList(items, teams, names);
      });
    });
    document.getElementById('createCommunication')?.addEventListener('click', () => {
      openCommunicationDialog(undefined, teams, requestId);
    });
  } catch (error) {
    if (requestId === communicationsRequest) showPageError(error, 'news');
  }
}

const INTERNAL_REQUEST_COLUMNS = 'id,titulo,descripcion,categoria,equipo_id,prioridad,estado,solicitante_id,asignado_a,created_at,updated_at';
const INTERNAL_MESSAGE_COLUMNS = 'id,solicitud_id,autor_id,mensaje,estado_anterior,estado_nuevo,created_at';
const PASTORAL_REQUEST_COLUMNS = 'id,categoria,asunto,mensaje,estado,solicitante_id,destinatario_id,created_at,updated_at';
const PASTORAL_MESSAGE_COLUMNS = 'id,solicitud_id,autor_id,mensaje,created_at';

function canManageInternalRequest(request, teams) {
  if (isAdmin()) return true;
  if (currentProfile?.rol !== 'lider' || !request.equipo_id) return false;
  const team = teams.find(item => String(item.id) === String(request.equipo_id));
  return Boolean(team) && String(team.lider_id) === String(currentProfile.id);
}

function internalRequestCategory(value) {
  return INTERNAL_REQUEST_CATEGORIES.find(([key]) => key === value)?.[1] || value || 'Otros';
}

function internalRequestState(value) {
  return INTERNAL_REQUEST_STATES.find(([key]) => key === value)?.[1] || value || 'Pendiente';
}

function requestPriority(value) {
  return REQUEST_PRIORITIES.find(([key]) => key === value)?.[1] || value || 'Normal';
}

function pastoralState(value) {
  return PASTORAL_STATES.find(([key]) => key === value)?.[1] || value || 'Recibida';
}

function userIdFromProfile(profile) {
  const id = profile?.user_id ?? profile?.id ?? profile?.usuario_id ?? profile?.perfil_id ??
    profile?.destinatario_id ?? profile?.receptor_id;
  return id == null ? '' : String(id);
}

function pastoralRecipientName(recipient) {
  return [recipient.nombre, recipient.apellido]
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .join(' ') || recipient.nombre_completo || 'Usuario';
}

function internalRequestCard(request, messages, teams, names) {
  const team = teams.find(item => String(item.id) === String(request.equipo_id));
  const thread = messages.filter(message => String(message.solicitud_id) === String(request.id));
  const manager = canManageInternalRequest(request, teams);
  return `<article class="module-card request-card">
    <div class="module-card-heading"><h3>${escapeHtml(request.titulo)}</h3>
      <span class="status ${request.estado === 'rechazada' ? 'rejected' : request.estado === 'finalizada' || request.estado === 'aprobada' ? '' : 'pending'}">${escapeHtml(internalRequestState(request.estado))}</span>
    </div>
    <p class="module-card-content">${escapeHtml(request.descripcion)}</p>
    <div class="request-details">
      <span>${escapeHtml(internalRequestCategory(request.categoria))}</span>
      <span>Equipo: ${escapeHtml(team?.nombre || 'Sin asignar')}</span>
      <span>Prioridad: ${escapeHtml(requestPriority(request.prioridad))}</span>
      <span>Solicitante: ${escapeHtml(profileLabel(request.solicitante_id, names))}</span>
      <span>Asignado a: ${escapeHtml(request.asignado_a ? profileLabel(request.asignado_a, names) : 'Sin asignar')}</span>
      <time datetime="${escapeHtml(request.created_at || '')}">${escapeHtml(moduleDate(request.created_at))}</time>
    </div>
    ${manager ? `<div class="module-card-actions">
      <button class="action-link" type="button" data-manage-internal="${escapeHtml(request.id)}">Gestionar</button>
      ${isAdmin() ? `<button class="action-link danger-link" type="button" data-delete-internal="${escapeHtml(request.id)}">Eliminar</button>` : ''}
    </div>` : ''}
    <div class="conversation-block">
      <h4>Seguimiento</h4>
      <div class="conversation-list">${thread.length ? thread.map(message => `<div class="conversation-message">
        <strong>${escapeHtml(profileLabel(message.autor_id, names))}</strong>
        ${message.mensaje ? `<p>${escapeHtml(message.mensaje)}</p>` : ''}
        ${message.estado_nuevo ? `<small>Estado: ${escapeHtml(internalRequestState(message.estado_anterior))} → ${escapeHtml(internalRequestState(message.estado_nuevo))}</small>` : ''}
        <time datetime="${escapeHtml(message.created_at || '')}">${escapeHtml(moduleDate(message.created_at))}</time>
      </div>`).join('') : '<p class="form-hint">Todavía no hay comentarios.</p>'}</div>
      <form class="conversation-form" data-internal-comment="${escapeHtml(request.id)}">
        <label class="visually-hidden" for="internal-comment-${escapeHtml(request.id)}">Agregar comentario</label>
        <textarea id="internal-comment-${escapeHtml(request.id)}" name="mensaje" rows="2" required minlength="1" maxlength="5000" placeholder="Agregar un comentario de seguimiento"></textarea>
        <button class="secondary-btn" type="submit">Comentar</button>
      </form>
    </div>
  </article>`;
}

function pastoralRequestCard(request, messages, names) {
  const ownRequest = String(request.solicitante_id) === String(currentProfile.id);
  const otherParticipant = ownRequest
    ? `Destinatario: ${profileLabel(request.destinatario_id, names)}`
    : `Solicitante: ${profileLabel(request.solicitante_id, names)}`;
  const thread = messages.filter(message => String(message.solicitud_id) === String(request.id));
  const canUpdateState = String(request.destinatario_id) === String(currentProfile.id);
  return `<article class="module-card request-card pastoral-request-card">
    <div class="module-card-heading"><h3>${escapeHtml(request.asunto)}</h3>
      <span class="status ${request.estado === 'finalizada' ? '' : 'pending'}">${escapeHtml(pastoralState(request.estado))}</span>
    </div>
    <p class="request-category">${escapeHtml(PASTORAL_CATEGORIES.find(([key]) => key === request.categoria)?.[1] || request.categoria)}</p>
    <p class="module-card-content">${escapeHtml(request.mensaje)}</p>
    <div class="request-details"><span>${escapeHtml(otherParticipant)}</span><time datetime="${escapeHtml(request.created_at || '')}">${escapeHtml(moduleDate(request.created_at))}</time></div>
    ${isAdmin() ? `<div class="module-card-actions"><button class="action-link danger-link" type="button" data-delete-pastoral="${escapeHtml(request.id)}">Eliminar</button></div>` : ''}
    <div class="conversation-block">
      <h4>Conversación privada</h4>
      <div class="conversation-list">${thread.length ? thread.map(message => `<div class="conversation-message">
        <strong>${escapeHtml(profileLabel(message.autor_id, names))}</strong>
        <p>${escapeHtml(message.mensaje)}</p>
        <time datetime="${escapeHtml(message.created_at || '')}">${escapeHtml(moduleDate(message.created_at))}</time>
      </div>`).join('') : '<p class="form-hint">Todavía no hay respuestas.</p>'}</div>
      <form class="conversation-form" data-pastoral-reply="${escapeHtml(request.id)}">
        <label class="visually-hidden" for="pastoral-reply-${escapeHtml(request.id)}">Responder en forma privada</label>
        <textarea id="pastoral-reply-${escapeHtml(request.id)}" name="mensaje" rows="2" required minlength="1" maxlength="5000" placeholder="Escribir un mensaje privado"></textarea>
        <button class="secondary-btn" type="submit">Enviar mensaje</button>
      </form>
      ${canUpdateState ? `<form class="pastoral-state-form" data-pastoral-state="${escapeHtml(request.id)}">
        <label for="pastoral-state-${escapeHtml(request.id)}">Estado</label>
        <select id="pastoral-state-${escapeHtml(request.id)}" name="estado">${optionMarkup(PASTORAL_STATES, request.estado)}</select>
        <button class="action-link" type="submit">Actualizar estado</button>
      </form>` : ''}
    </div>
  </article>`;
}

function renderPastoralRecipientConfig(profiles) {
  if (currentProfile?.rol !== 'super_admin') return '';
  return `<section class="panel request-section pastoral-config">
    <div class="panel-head"><h2>Destinatarios pastorales</h2></div>
    <p class="form-hint">Solo superadministradores pueden habilitar o deshabilitar destinatarios. Esta configuración no concede acceso a solicitudes ajenas.</p>
    ${profiles.length ? `<div class="recipient-list">${profiles.map(profile => {
      const id = userIdFromProfile(profile);
      const enabled = profile.habilitado === true;
      return `<div class="recipient-row"><span><strong>${escapeHtml(pastoralRecipientName(profile))}</strong><small>${escapeHtml(profile.rol || '')}</small></span>
        <button class="action-link ${enabled ? 'danger-link' : ''}" type="button" data-recipient-toggle="${escapeHtml(id)}" data-next-enabled="${!enabled}" ${id ? '' : 'disabled'}>${enabled ? 'Deshabilitar' : 'Habilitar'}</button>
      </div>`;
    }).join('')}</div>` : '<div class="empty-state">No hay perfiles activos disponibles para configurar.</div>'}
  </section>`;
}

function internalRequestCreateFields(teams) {
  const availableTeams = teams.filter(team => team.activo === true);
  return `<label for="internalTitle">Asunto</label><input id="internalTitle" name="titulo" required minlength="3" maxlength="140">
    <label for="internalDescription">Descripción</label><textarea id="internalDescription" name="descripcion" rows="5" required minlength="5" maxlength="8000"></textarea>
    <label for="internalCategory">Categoría</label><select id="internalCategory" name="categoria">${optionMarkup(INTERNAL_REQUEST_CATEGORIES, 'otro')}</select>
    <label for="internalTeam">Equipo relacionado (opcional)</label><select id="internalTeam" name="equipo_id">
      <option value="">Sin equipo específico</option>${availableTeams.map(team => `<option value="${escapeHtml(team.id)}">${escapeHtml(team.nombre)}</option>`).join('')}
    </select>
    <label for="internalPriority">Prioridad</label><select id="internalPriority" name="prioridad">${optionMarkup(REQUEST_PRIORITIES, 'normal')}</select>`;
}

function openInternalRequestDialog(teams, requestId) {
  openDialog('Nueva solicitud interna', internalRequestCreateFields(teams), async formData => {
    const title = String(formData.get('titulo') || '').trim();
    const description = String(formData.get('descripcion') || '').trim();
    const category = String(formData.get('categoria') || '');
    const priority = String(formData.get('prioridad') || '');
    if (!title || !description) throw new Error('Ingresá un asunto y una descripción.');
    if (!INTERNAL_REQUEST_CATEGORIES.some(([value]) => value === category)) throw new Error('Seleccioná una categoría válida.');
    if (!REQUEST_PRIORITIES.some(([value]) => value === priority)) throw new Error('Seleccioná una prioridad válida.');
    const { error } = await supabase.rpc('crear_solicitud_interna', {
      p_titulo: title,
      p_descripcion: description,
      p_categoria: category,
      p_equipo_id: optionalValue(formData, 'equipo_id'),
      p_prioridad: priority
    });
    if (error) throw error;
    showToast('Solicitud interna enviada.');
    if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
  });
}

function internalManagementFields(request, teams) {
  const manageableTeams = isAdmin()
    ? teams
    : teams.filter(team => String(team.lider_id) === String(currentProfile.id));
  const options = manageableTeams.map(team =>
    `<option value="${escapeHtml(team.id)}" ${String(team.id) === String(request.equipo_id) ? 'selected' : ''}>${escapeHtml(team.nombre)}</option>`
  ).join('');
  const teamOptions = isAdmin()
    ? `<option value="" ${request.equipo_id == null ? 'selected' : ''}>Sin equipo asignado</option>${options}`
    : options;
  return `<label for="internalManageTeam">Equipo responsable</label>
      <select id="internalManageTeam" name="equipo_id" ${isAdmin() ? '' : 'required'}>${teamOptions}</select>
      <label for="internalAssignee">Asignar a servidor</label>
      <select id="internalAssignee" name="asignado_a"><option value="">Sin asignar</option></select>
      <p class="form-hint" id="internalAssigneeHint" aria-live="polite">Cargando servidores del equipo…</p>
      <label for="internalManagePriority">Prioridad</label><select id="internalManagePriority" name="prioridad">${optionMarkup(REQUEST_PRIORITIES, request.prioridad)}</select>
      <label for="internalManageState">Estado</label><select id="internalManageState" name="estado">${optionMarkup(INTERNAL_REQUEST_STATES, request.estado)}</select>
      <label for="internalManageComment">Comentario (opcional)</label><textarea id="internalManageComment" name="comentario" rows="3" maxlength="5000"></textarea>`;
}

function openInternalManagementDialog(request, teams, requestId) {
  if (!canManageInternalRequest(request, teams)) return;
  openDialog('Gestionar solicitud interna', internalManagementFields(request, teams), async formData => {
    const teamId = optionalValue(formData, 'equipo_id');
    const priority = String(formData.get('prioridad') || '');
    const state = String(formData.get('estado') || '');
    if (!REQUEST_PRIORITIES.some(([value]) => value === priority)) throw new Error('Seleccioná una prioridad válida.');
    if (!INTERNAL_REQUEST_STATES.some(([value]) => value === state)) throw new Error('Seleccioná un estado válido.');
    const assignee = document.getElementById('internalAssignee');
    if (assignee.disabled) throw new Error('No se pudieron cargar los servidores de este equipo.');
    const { error } = await supabase.rpc('gestionar_solicitud_interna', {
      p_solicitud_id: request.id,
      p_equipo_id: teamId,
      p_asignado_a: optionalValue(formData, 'asignado_a'),
      p_prioridad: priority,
      p_estado: state,
      p_comentario: optionalValue(formData, 'comentario')
    });
    if (error) throw error;
    showToast('Solicitud interna actualizada.');
    if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
  }, {
    submitLabel: 'Guardar cambios',
    onReady: form => {
      const teamSelect = form.querySelector('#internalManageTeam');
      const assigneeSelect = form.querySelector('#internalAssignee');
      const hint = form.querySelector('#internalAssigneeHint');
      let loadId = 0;
      const loadAssignees = async teamId => {
        const activeLoad = ++loadId;
        assigneeSelect.disabled = true;
        assigneeSelect.innerHTML = '<option value="">Sin asignar</option>';
        if (!teamId) {
          assigneeSelect.disabled = false;
          hint.textContent = 'La solicitud no tiene equipo asignado.';
          return;
        }
        hint.textContent = 'Cargando servidores del equipo…';
        try {
          const { data, error } = await supabase.rpc('listar_servidores_equipo_culto', { p_equipo_id: teamId });
          if (error) throw error;
          if (activeLoad !== loadId || !form.isConnected || teamSelect.value !== teamId) return;
          const servers = data || [];
          assigneeSelect.innerHTML = `<option value="">Sin asignar</option>${servers.map(server => {
            const id = taskAssigneeId(server);
            return id == null ? '' : `<option value="${escapeHtml(id)}" ${String(id) === String(request.asignado_a) ? 'selected' : ''}>${escapeHtml(taskAssigneeName(server))}</option>`;
          }).join('')}`;
          assigneeSelect.disabled = false;
          hint.textContent = servers.length ? 'Seleccioná una persona responsable.' : 'No hay servidores disponibles en este equipo.';
        } catch (error) {
          if (activeLoad !== loadId || !form.isConnected) return;
          console.error('Internal request assignees failed', error);
          hint.textContent = `No se pudieron cargar los servidores: ${error.message}`;
        }
      };
      teamSelect.addEventListener('change', () => void loadAssignees(teamSelect.value));
      void loadAssignees(teamSelect.value);
    }
  });
}

function internalMessagesForRequests(requests) {
  const ids = requests.map(request => request.id);
  if (!ids.length) return Promise.resolve([]);
  return supabase.from('solicitudes_internas_mensajes')
    .select(INTERNAL_MESSAGE_COLUMNS)
    .in('solicitud_id', ids)
    .order('created_at', { ascending: true })
    .then(({ data, error }) => {
      if (error) throw error;
      return data || [];
    });
}

function pastoralMessagesForRequests(requests) {
  const ids = requests.map(request => request.id);
  if (!ids.length) return Promise.resolve([]);
  return supabase.from('solicitudes_pastorales_mensajes')
    .select(PASTORAL_MESSAGE_COLUMNS)
    .in('solicitud_id', ids)
    .order('created_at', { ascending: true })
    .then(({ data, error }) => {
      if (error) throw error;
      return data || [];
    });
}

async function loadInternalRequests(teams) {
  let query = supabase.from('solicitudes_internas')
    .select(INTERNAL_REQUEST_COLUMNS)
    .order('created_at', { ascending: false });
  if (!isAdmin()) {
    const filters = [`solicitante_id.eq.${currentProfile.id}`];
    if (currentProfile.rol === 'lider') {
      const ownTeamIds = teams.filter(team => String(team.lider_id) === String(currentProfile.id))
        .map(team => String(team.id));
      if (ownTeamIds.length) filters.push(`equipo_id.in.(${ownTeamIds.join(',')})`);
    } else {
      filters.push(`asignado_a.eq.${currentProfile.id}`);
    }
    query = query.or(filters.join(','));
  }
  const { data, error } = await query;
  if (error) throw error;
  return data || [];
}

async function loadPastoralRequests() {
  const id = String(currentProfile.id);
  const { data, error } = await supabase.from('solicitudes_pastorales')
    .select(PASTORAL_REQUEST_COLUMNS)
    .or(`solicitante_id.eq.${id},destinatario_id.eq.${id}`)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data || []).filter(request =>
    String(request.solicitante_id) === id || String(request.destinatario_id) === id
  );
}

function openPastoralRequestDialog(recipients, requestId) {
  if (!recipients.length) {
    showToast('No hay destinatarios pastorales habilitados. No se puede enviar la solicitud.');
    return;
  }
  const fields = `<label for="pastoralCategory">Categoría</label><select id="pastoralCategory" name="categoria">${optionMarkup(PASTORAL_CATEGORIES, 'oracion')}</select>
    <label for="pastoralSubject">Asunto</label><input id="pastoralSubject" name="asunto" required maxlength="140">
    <label for="pastoralMessage">Mensaje privado</label><textarea id="pastoralMessage" name="mensaje" rows="6" required minlength="5" maxlength="8000"></textarea>
    <label for="pastoralRecipient">Destinatario pastoral</label><select id="pastoralRecipient" name="destinatario_id" required>
      <option value="" selected disabled>Seleccionar destinatario</option>${recipients.map(recipient => `<option value="${escapeHtml(userIdFromProfile(recipient))}">${escapeHtml(pastoralRecipientName(recipient))}</option>`).join('')}
    </select>`;
  openDialog('Nueva solicitud pastoral', fields, async formData => {
    const category = String(formData.get('categoria') || '');
    const subject = String(formData.get('asunto') || '').trim();
    const message = String(formData.get('mensaje') || '').trim();
    const recipientId = optionalValue(formData, 'destinatario_id');
    if (!PASTORAL_CATEGORIES.some(([value]) => value === category)) throw new Error('Seleccioná una categoría válida.');
    if (!subject || !message || !recipientId) throw new Error('Completá el asunto, el mensaje y el destinatario.');
    if (!recipients.some(recipient => userIdFromProfile(recipient) === recipientId)) {
      throw new Error('Seleccioná un destinatario pastoral habilitado.');
    }
    const { error } = await supabase.rpc('crear_solicitud_pastoral', {
      p_categoria: category,
      p_asunto: subject,
      p_mensaje: message,
      p_destinatario_id: recipientId
    });
    if (error) throw error;
    showToast('Solicitud pastoral enviada de forma privada.');
    if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
  });
}

async function renderApprovals() {
  const requestId = ++approvalsRequest;
  content.innerHTML = heading('COMUNIDAD', 'Solicitudes', 'Seguimiento organizativo y acompañamiento privado.') +
    '<div class="loading-state">Cargando solicitudes…</div>';
  try {
    const teams = await loadTeams();
    const [internalRequests, pastoralRequests, recipientsResult, pastoralProfilesResult] = await Promise.all([
      loadInternalRequests(teams),
      loadPastoralRequests(),
      supabase.rpc('listar_receptores_pastorales'),
      currentProfile?.rol === 'super_admin'
        ? supabase.rpc('listar_perfiles_para_receptor_pastoral')
        : Promise.resolve({ data: [], error: null })
    ]);
    if (recipientsResult.error) throw recipientsResult.error;
    if (pastoralProfilesResult.error) throw pastoralProfilesResult.error;
    if (requestId !== approvalsRequest || currentView !== 'approvals') return;
    const recipients = (recipientsResult.data || []).filter(recipient => userIdFromProfile(recipient));
    const pastoralProfiles = currentProfile?.rol === 'super_admin' ? pastoralProfilesResult.data || [] : [];
    const [internalMessages, pastoralMessages] = await Promise.all([
      internalMessagesForRequests(internalRequests),
      pastoralMessagesForRequests(pastoralRequests)
    ]);
    if (requestId !== approvalsRequest || currentView !== 'approvals') return;
    const safePastoralIds = new Set(pastoralRequests.map(request => String(request.id)));
    const safePastoralMessages = pastoralMessages.filter(message => safePastoralIds.has(String(message.solicitud_id)));
    const visibleProfileIds = [
      ...internalRequests.flatMap(request => [request.solicitante_id, request.asignado_a]),
      ...internalMessages.map(message => message.autor_id),
      ...pastoralRequests.flatMap(request => [request.solicitante_id, request.destinatario_id]),
      ...safePastoralMessages.map(message => message.autor_id)
    ];
    const names = await loadVisibleProfileNames(visibleProfileIds);
    if (requestId !== approvalsRequest || currentView !== 'approvals') return;
    profileNamesById = names;

    const canSubmitInternal = Boolean(currentProfile?.id);
    const hasRecipients = recipients.length > 0;
    content.innerHTML = heading('COMUNIDAD', 'Solicitudes', 'Seguimiento organizativo y acompañamiento privado.') +
      `<section class="panel request-section internal-request-section">
        <div class="panel-head"><div><h2>Solicitudes internas</h2><p class="form-hint">Necesidades de organización, materiales y funcionamiento.</p></div>
          ${canSubmitInternal ? '<button class="primary-btn" id="createInternalRequest" type="button">＋ Nueva solicitud</button>' : ''}
        </div>
        <div class="module-list">${internalRequests.length
          ? internalRequests.map(request => internalRequestCard(request, internalMessages, teams, names)).join('')
          : '<div class="empty-state">Todavía no hay solicitudes internas para mostrar.</div>'}
        </div>
      </section>
      <section class="panel request-section pastoral-request-section">
        <div class="panel-head"><div><h2>Solicitudes personales y pastorales</h2><p class="form-hint">Este circuito es privado entre quien solicita y el destinatario pastoral.</p></div>
          <button class="primary-btn" id="createPastoralRequest" type="button" ${hasRecipients ? '' : 'disabled'}>＋ Nueva solicitud privada</button>
        </div>
        ${hasRecipients ? '' : '<div class="notice">No hay destinatarios pastorales habilitados. Por el momento no se puede enviar una solicitud.</div>'}
        <div class="module-list">${pastoralRequests.length
          ? pastoralRequests.map(request => pastoralRequestCard(request, safePastoralMessages, names)).join('')
          : '<div class="empty-state">No tenés solicitudes personales o pastorales en este circuito.</div>'}
        </div>
      </section>
      ${renderPastoralRecipientConfig(pastoralProfiles)}`;

    document.getElementById('createInternalRequest')?.addEventListener('click', () => {
      openInternalRequestDialog(teams, requestId);
    });
    document.getElementById('createPastoralRequest')?.addEventListener('click', () => {
      openPastoralRequestDialog(recipients, requestId);
    });
    content.querySelectorAll('[data-manage-internal]').forEach(button => {
      button.addEventListener('click', () => {
        const request = internalRequests.find(item => String(item.id) === button.dataset.manageInternal);
        if (request && canManageInternalRequest(request, teams)) {
          openInternalManagementDialog(request, teams, requestId);
        }
      });
    });
    content.querySelectorAll('[data-delete-internal]').forEach(button => {
      button.addEventListener('click', () => {
        const request = internalRequests.find(item => String(item.id) === button.dataset.deleteInternal);
        if (!request || !isAdmin()) return;
        void deleteAdminManagedRecord({
          rpcName: 'eliminar_solicitud_interna_admin',
          args: { p_solicitud_id: request.id },
          label: `la solicitud interna "${request.titulo}" y sus comentarios`,
          successMessage: 'Solicitud interna eliminada.',
          isCurrent: () => currentView === 'approvals' && approvalsRequest === requestId,
          refresh: renderApprovals,
          button
        });
      });
    });
    content.querySelectorAll('[data-delete-pastoral]').forEach(button => {
      button.addEventListener('click', () => {
        const request = pastoralRequests.find(item => String(item.id) === button.dataset.deletePastoral);
        if (!request || !isAdmin()) return;
        void deleteAdminManagedRecord({
          rpcName: 'eliminar_solicitud_pastoral_admin',
          args: { p_solicitud_id: request.id },
          label: `la solicitud pastoral "${request.asunto || 'sin asunto'}" y toda su conversación`,
          successMessage: 'Solicitud pastoral eliminada.',
          isCurrent: () => currentView === 'approvals' && approvalsRequest === requestId,
          refresh: renderApprovals,
          button
        });
      });
    });
    content.querySelectorAll('[data-internal-comment]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const message = String(new FormData(form).get('mensaje') || '').trim();
        if (!message) return;
        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
          const { error } = await supabase.rpc('comentar_solicitud_interna', {
            p_solicitud_id: form.dataset.internalComment,
            p_mensaje: message
          });
          if (error) throw error;
          showToast('Comentario agregado.');
          if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
        } catch (error) {
          console.error('Internal request comment failed', error);
          showToast(`No se pudo agregar el comentario: ${error.message}`);
          button.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-pastoral-reply]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const message = String(new FormData(form).get('mensaje') || '').trim();
        if (!message) return;
        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
          const request = pastoralRequests.find(item => String(item.id) === form.dataset.pastoralReply);
          if (!request || ![request.solicitante_id, request.destinatario_id].some(id => String(id) === String(currentProfile.id))) {
            throw new Error('No tenés acceso a esta conversación privada.');
          }
          const { error } = await supabase.rpc('responder_solicitud_pastoral', {
            p_solicitud_id: request.id,
            p_mensaje: message
          });
          if (error) throw error;
          showToast('Mensaje privado enviado.');
          if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
        } catch (error) {
          console.error('Pastoral request reply failed', error);
          showToast(`No se pudo enviar el mensaje privado: ${error.message}`);
          button.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-pastoral-state]').forEach(form => {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const request = pastoralRequests.find(item => String(item.id) === form.dataset.pastoralState);
        if (!request || String(request.destinatario_id) !== String(currentProfile.id)) return;
        const state = String(new FormData(form).get('estado') || '');
        if (!PASTORAL_STATES.some(([value]) => value === state)) return;
        const button = form.querySelector('[type="submit"]');
        button.disabled = true;
        try {
          const { error } = await supabase.rpc('actualizar_estado_solicitud_pastoral', {
            p_solicitud_id: request.id,
            p_estado: state
          });
          if (error) throw error;
          showToast('Estado pastoral actualizado.');
          if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
        } catch (error) {
          console.error('Pastoral request state update failed', error);
          showToast(`No se pudo actualizar el estado: ${error.message}`);
          button.disabled = false;
        }
      });
    });
    content.querySelectorAll('[data-recipient-toggle]').forEach(button => {
      button.addEventListener('click', async () => {
        if (currentProfile?.rol !== 'super_admin') return;
        const profileId = button.dataset.recipientToggle;
        const enabled = button.dataset.nextEnabled === 'true';
        button.disabled = true;
        try {
          const { error } = await supabase.rpc('configurar_receptor_pastoral', {
            p_usuario_id: profileId,
            p_habilitado: enabled
          });
          if (error) throw error;
          showToast(enabled ? 'Destinatario pastoral habilitado.' : 'Destinatario pastoral deshabilitado.');
          if (currentView === 'approvals' && requestId === approvalsRequest) void renderApprovals();
        } catch (error) {
          console.error('Pastoral recipient configuration failed', error);
          showToast(`No se pudo actualizar el destinatario: ${error.message}`);
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    if (requestId === approvalsRequest) showPageError(error, 'approvals');
  }
}

const PLAN_STATES = [
  ['pendiente', 'Pendiente'],
  ['en_preparacion', 'En preparación'],
  ['listo', 'Listo']
];
const TASK_STATES = {
  pendiente: 'Pendiente',
  aceptada: 'Aceptada',
  rechazada: 'Rechazada',
  en_progreso: 'En progreso',
  completada: 'Completada'
};

function serviceStateLabel(state) {
  return TASK_STATES[state] || PLAN_STATES.find(([value]) => value === state)?.[1] ||
    String(state || 'pendiente').replaceAll('_', ' ');
}

function serviceStateClass(state) {
  if (state === 'pendiente') return 'pending';
  if (state === 'rechazada') return 'rejected';
  if (state === 'en_preparacion' || state === 'en_progreso') return 'in-progress';
  if (state === 'listo' || state === 'completada' || state === 'aceptada') return 'complete';
  return '';
}

function visibleServiceTeams(event, teams) {
  const eventTeamId = event.equipo_id == null ? null : String(event.equipo_id);
  const candidates = eventTeamId
    ? teams.filter(team => String(team.id) === eventTeamId)
    : teams.filter(team => team.activo === true);
  if (isAdmin()) return candidates;
  if (currentProfile.rol === 'lider') {
    const ownTeamIds = new Set(getOwnTeams(teams)
      .filter(team => team.activo === true && String(team.lider_id) === String(currentProfile.id))
      .map(team => String(team.id)));
    return candidates.filter(team => ownTeamIds.has(String(team.id)));
  }
  if (currentProfile.rol === 'servidor') {
    return candidates.filter(team => team.activo === true &&
      String(team.id) === String(currentProfile.equipo_id));
  }
  return [];
}

function canManageServiceTeam(team) {
  return Boolean(team) && (isAdmin() ||
    (currentProfile?.rol === 'lider' && String(team.lider_id) === String(currentProfile.id)));
}

function canManageServiceTasks(team) {
  return Boolean(team) && (isAdmin() || canManageServiceTeam(team));
}

function canCreateServicePlan(team) {
  return Boolean(team) && (isAdmin() || canManageServiceTeam(team));
}

function canCreateServiceTask(team) {
  return Boolean(team) && (isAdmin() || canManageServiceTeam(team));
}

function serviceEventDetails(event) {
  const time = formatCordobaDate(event.fecha_inicio, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
  return `${formatCordobaDate(event.fecha_inicio, { dateStyle: 'long' })} · ${time} · ${event.ubicacion || 'Sin ubicación'}`;
}

function renderServiceEvent(event, teams) {
  const eventTeams = visibleServiceTeams(event, teams);
  const description = event.descripcion
    ? `<p class="service-event-description">${escapeHtml(event.descripcion)}</p>`
    : '';
  return `<article class="service-event panel">
    <div class="service-event-heading">
      <div>
        <div class="calendar-event-title-row"><h2>${escapeHtml(event.titulo)}</h2><span class="tag gold">${escapeHtml(eventTypeLabel(event.tipo))}</span></div>
        <p class="calendar-event-details">${escapeHtml(serviceEventDetails(event))}</p>
        ${description}
      </div>
    </div>
    <div class="service-team-list">
      ${eventTeams.map(team => `<div class="service-team-row">
        <div><strong>${escapeHtml(team.nombre)}</strong><small>${event.equipo_id == null ? 'Equipo activo' : 'Culto específico del equipo'}</small></div>
        <button class="secondary-btn" type="button" data-service-event="${escapeHtml(event.id)}" data-service-team="${escapeHtml(team.id)}">${currentProfile.rol === 'servidor' ? 'Mis tareas' : 'Ver detalle'}</button>
      </div>`).join('')}
      ${eventTeams.length ? '' : '<p class="form-hint">No hay equipos disponibles para esta actividad.</p>'}
    </div>
  </article>`;
}

function bindServiceDetailButtons() {
  content.querySelectorAll('[data-service-event]').forEach(button => {
    button.addEventListener('click', () => {
      void renderServiceDetail(button.dataset.serviceEvent, button.dataset.serviceTeam);
    });
  });
}

async function renderServices() {
  const requestId = ++servicesRequest;
  serviceDetail = undefined;
  servicesCache = undefined;
  const addButton = isAdmin()
    ? '<button class="primary-btn" id="addServiceEvent" type="button">＋ Crear culto o reunión</button>'
    : '';
  content.innerHTML = heading('ORGANIZACIÓN', 'Planificación de cultos', 'Consultá los cultos y reuniones programados y su planificación por equipo.', addButton) +
    '<div class="loading-state">Cargando cultos y reuniones…</div>';

  try {
    const [eventResult, teams] = await Promise.all([
      supabase.from('eventos')
        .select('id,titulo,descripcion,tipo,fecha_inicio,fecha_fin,ubicacion,equipo_id,estado')
        .in('tipo', ['culto', 'reunion'])
        .eq('estado', 'programado')
        .order('fecha_inicio', { ascending: true }),
      loadTeams()
    ]);
    if (eventResult.error) throw eventResult.error;
    if (requestId !== servicesRequest || currentProfile === undefined || currentView !== 'services') return;
    const teamsById = new Map(teams.map(team => [String(team.id), team]));
    const events = (eventResult.data || []).filter(event =>
      event.equipo_id == null || teamsById.has(String(event.equipo_id))
    );
    servicesCache = { events, teams };
    const visibleEvents = events.filter(event =>
      event.equipo_id == null || visibleServiceTeams(event, teams).length > 0
    );
    content.innerHTML = heading('ORGANIZACIÓN', 'Planificación de cultos', 'Consultá los cultos y reuniones programados y su planificación por equipo.', addButton) +
      (visibleEvents.length
        ? `<div class="service-event-list">${visibleEvents.map(event => renderServiceEvent(event, teams)).join('')}</div>`
        : '<div class="empty-state panel">No hay cultos o reuniones programados disponibles para tu usuario.</div>');
    document.getElementById('addServiceEvent')?.addEventListener('click', () => openEventDialog({}, teams));
    bindServiceDetailButtons();
  } catch (error) {
    if (requestId === servicesRequest) showPageError(error, 'services');
  }
}

function serviceDetailHeading(event, team) {
  return heading('PLANIFICACIÓN DE CULTOS', `${event.titulo} · ${team.nombre}`,
    serviceEventDetails(event),
    '<button class="secondary-btn" id="backToServices" type="button">← Volver a cultos</button>');
}

function bindServiceBackButton() {
  document.getElementById('backToServices')?.addEventListener('click', () => {
    serviceDetail = undefined;
    void renderServices();
  });
}

function servicePlanFields(plan = {}) {
  return `
    <label for="serviceObjective">Objetivo</label><textarea id="serviceObjective" name="objetivo" rows="3">${escapeHtml(plan.objetivo || '')}</textarea>
    <label for="serviceObservations">Observaciones</label><textarea id="serviceObservations" name="observaciones" rows="4">${escapeHtml(plan.observaciones || '')}</textarea>
    <label for="servicePlanState">Estado</label><select id="servicePlanState" name="estado">${PLAN_STATES.map(([value, label]) => `<option value="${value}" ${(plan.estado || 'pendiente') === value ? 'selected' : ''}>${label}</option>`).join('')}</select>`;
}

function openServicePlanDialog(event, team, plan) {
  const editing = plan?.id != null;
  if (editing ? !canManageServiceTeam(team) : !canCreateServicePlan(team)) return;
  openDialog(editing ? 'Editar planificación' : 'Crear planificación del equipo', servicePlanFields(plan), async formData => {
    const objective = optionalValue(formData, 'objetivo');
    const observations = optionalValue(formData, 'observaciones');
    const state = String(formData.get('estado') || 'pendiente');
    if (!PLAN_STATES.some(([value]) => value === state)) {
      throw new Error('Seleccioná un estado válido para la planificación.');
    }
    const result = editing
      ? await supabase.rpc('actualizar_plan_equipo_culto', {
        p_plan_id: plan.id,
        p_objetivo: objective,
        p_observaciones: observations,
        p_estado: state
      })
      : await supabase.rpc('crear_plan_equipo_culto', {
        p_evento_id: event.id,
        p_equipo_id: team.id,
        p_objetivo: objective,
        p_observaciones: observations
      });
    if (result.error) throw result.error;
    if (!editing) {
      let createdPlanId = typeof result.data === 'string' ? result.data : result.data?.id;
      if (!createdPlanId) {
        const { data, error } = await supabase.from('culto_planes_equipo')
          .select('id,evento_id,equipo_id,estado')
          .eq('evento_id', event.id)
          .eq('equipo_id', team.id)
          .maybeSingle();
        if (error || !data?.id) {
          showToast(`La planificación se creó, pero no se pudo confirmar su estado${error ? `: ${error.message}` : '.'}`);
          await renderServiceDetail(event.id, team.id);
          return;
        }
        createdPlanId = data.id;
      }
      const { error } = await supabase.rpc('actualizar_plan_equipo_culto', {
        p_plan_id: createdPlanId,
        p_objetivo: objective,
        p_observaciones: observations,
        p_estado: state
      });
      if (error) {
        showToast(`La planificación se creó, pero no se pudo guardar el estado: ${error.message}`);
        await renderServiceDetail(event.id, team.id);
        return;
      }
    }
    showToast(editing ? 'Planificación actualizada.' : 'Planificación creada.');
    await renderServiceDetail(event.id, team.id);
  });
}

function taskAssigneeId(server) {
  return server.id ?? server.servidor_id ?? server.perfil_id ?? server.usuario_id;
}

function taskAssigneeName(server) {
  return [server.nombre, server.apellido].filter(Boolean).join(' ').trim() ||
    server.nombre_completo || server.email || 'Servidor';
}

function taskServerOptions(servers, selectedId = '') {
  return servers.map(server => {
    const id = taskAssigneeId(server);
    return id == null ? '' : `<option value="${escapeHtml(id)}" ${String(id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(taskAssigneeName(server))}</option>`;
  }).join('');
}

function serviceTaskFields(task, servers) {
  const deadline = task?.fecha_limite ? formatCordobaInput(task.fecha_limite).date : '';
  return `
    <label for="serviceTaskTitle">Tarea</label><input id="serviceTaskTitle" name="titulo" required minlength="3" maxlength="120" value="${escapeHtml(task?.titulo || '')}">
    <label for="serviceTaskDescription">Descripción</label><textarea id="serviceTaskDescription" name="descripcion" rows="3">${escapeHtml(task?.descripcion || '')}</textarea>
    <label for="serviceTaskAssignee">Servidor activo del equipo</label><select id="serviceTaskAssignee" name="asignado_a" required>
      <option value="" disabled ${task?.asignado_a == null ? 'selected' : ''}>Seleccionar servidor</option>${taskServerOptions(servers, task?.asignado_a)}
    </select>
    <label for="serviceTaskDeadline">Fecha límite</label><input id="serviceTaskDeadline" name="fecha_limite" type="date" value="${escapeHtml(deadline)}">`;
}

async function openServiceTaskDialog(plan, team, task, servers) {
  const editing = task?.id != null;
  if (editing ? !canManageServiceTasks(team) : !canCreateServiceTask(team)) return;
  const detail = serviceDetail;
  const availableServers = servers.filter(server => {
    const id = taskAssigneeId(server);
    return id != null && (server.activo == null || server.activo === true) &&
      (server.rol == null || server.rol === 'servidor') &&
      (server.equipo_id == null || String(server.equipo_id) === String(team.id));
  });
  if (!availableServers.length) {
    showToast('No hay servidores activos disponibles para este equipo.');
    return;
  }
  openDialog(editing ? 'Editar tarea' : 'Crear tarea', serviceTaskFields(task, availableServers), async formData => {
    const deadline = optionalValue(formData, 'fecha_limite');
    const args = {
      p_titulo: String(formData.get('titulo') || '').trim(),
      p_descripcion: optionalValue(formData, 'descripcion'),
      p_asignado_a: String(formData.get('asignado_a') || ''),
      p_fecha_limite: deadline ? cordobaLocalToIso(deadline, '23:59') : null
    };
    const result = editing
      ? await supabase.rpc('editar_tarea_culto', { p_tarea_id: task.id, ...args })
      : await supabase.rpc('crear_tarea_culto', { p_plan_id: plan.id, ...args });
    if (result.error) throw result.error;
    showToast(editing ? 'Tarea actualizada.' : 'Tarea creada.');
    if (detail && currentView === 'services') await renderServiceDetail(detail.eventId, detail.teamId);
  });
}

function renderServiceTask(task, team, servers) {
  const ownTask = String(task.asignado_a) === String(currentProfile.id);
  const canEdit = canManageServiceTasks(team);
  const state = String(task.estado || 'pendiente');
  const response = String(task.respuesta || '');
  const serverName = servers.find(server => String(taskAssigneeId(server)) === String(task.asignado_a));
  const assignee = serverName ? taskAssigneeName(serverName) : ownTask
    ? [currentProfile.nombre, currentProfile.apellido].filter(Boolean).join(' ')
    : 'Servidor asignado';
  const responseLabel = {
    pendiente: 'Pendiente de respuesta',
    aceptada: 'Aceptada',
    rechazada: 'Asignación rechazada'
  }[response] || 'Sin respuesta';
  const actions = canEdit
    ? `<button class="action-link" type="button" data-edit-service-task="${escapeHtml(task.id)}">Editar</button>
       <button class="action-link danger-link" type="button" data-delete-service-task="${escapeHtml(task.id)}">Eliminar</button>`
    : currentProfile.rol === 'servidor' && ownTask
      ? `<div class="service-task-actions">
          ${response === 'pendiente' ? `<button class="action-link" type="button" data-task-answer="aceptada" data-task-id="${escapeHtml(task.id)}">Aceptar</button><button class="action-link danger-link" type="button" data-task-answer="rechazada" data-task-id="${escapeHtml(task.id)}">Rechazar</button>` : ''}
          ${response === 'aceptada' && state === 'pendiente' ? `<button class="action-link" type="button" data-task-state="en_progreso" data-task-id="${escapeHtml(task.id)}">Marcar en progreso</button>` : ''}
          ${state === 'en_progreso' ? `<button class="action-link" type="button" data-task-state="completada" data-task-id="${escapeHtml(task.id)}">Completar</button>` : ''}
        </div>`
      : '';
  return `<article class="service-task">
    <div class="service-task-heading"><strong>${escapeHtml(task.titulo)}</strong><span class="status ${serviceStateClass(state)}" aria-label="Estado de la tarea: ${escapeHtml(serviceStateLabel(state))}">${escapeHtml(serviceStateLabel(state))}</span></div>
    ${task.descripcion ? `<p>${escapeHtml(task.descripcion)}</p>` : ''}
    <small>Asignada a: ${escapeHtml(assignee)} · Fecha límite: ${escapeHtml(task.fecha_limite ? formatCordobaDate(task.fecha_limite, { dateStyle: 'short' }) : 'Sin fecha')}</small>
    <div class="service-task-assignment-response"><strong>Respuesta de asignación</strong><span class="status ${serviceStateClass(response)}">${escapeHtml(responseLabel)}</span></div>
    ${actions ? `<div class="service-task-footer">${actions}</div>` : ''}
  </article>`;
}

async function deleteServiceTask(task) {
  if (!serviceDetail || !canManageServiceTasks(serviceDetail.team)) return;
  const detail = serviceDetail;
  if (!window.confirm(`¿Eliminar la tarea "${task.titulo}"?`)) return;
  try {
    const { error } = await supabase.rpc('eliminar_tarea_culto', { p_tarea_id: task.id });
    if (error) throw error;
    showToast('Tarea eliminada.');
    if (detail && currentView === 'services') await renderServiceDetail(detail.eventId, detail.teamId);
  } catch (error) {
    console.error('Culto task deletion failed', error);
    showToast(`No se pudo eliminar la tarea: ${error.message}`);
  }
}

async function updateServiceTaskState(taskId, state) {
  const detail = serviceDetail;
  try {
    if (!['en_progreso', 'completada'].includes(state)) {
      throw new Error('El estado de tarea solicitado no está permitido.');
    }
    const { error } = await supabase.rpc('actualizar_estado_tarea_culto', {
      p_tarea_id: taskId,
      p_estado: state
    });
    if (error) throw error;
    showToast(`Tarea actualizada: ${serviceStateLabel(state).toLowerCase()}.`);
    if (detail && currentView === 'services') await renderServiceDetail(detail.eventId, detail.teamId);
  } catch (error) {
    console.error('Culto task status update failed', error);
    showToast(`No se pudo actualizar la tarea: ${error.message}`);
  }
}

async function answerServiceTask(taskId, response) {
  const detail = serviceDetail;
  try {
    if (!['aceptada', 'rechazada'].includes(response)) {
      throw new Error('La respuesta de asignación solicitada no está permitida.');
    }
    const { error } = await supabase.rpc('responder_tarea_culto', {
      p_tarea_id: taskId,
      p_respuesta: response
    });
    if (error) throw error;
    showToast(response === 'aceptada' ? 'Asignación aceptada.' : 'Asignación rechazada.');
    if (detail && currentView === 'services') await renderServiceDetail(detail.eventId, detail.teamId);
  } catch (error) {
    console.error('Culto task assignment response failed', error);
    showToast(`No se pudo responder la asignación: ${error.message}`);
  }
}

async function renderServiceDetail(eventId, teamId) {
  const requestId = ++servicesRequest;
  const cached = servicesCache;
  if (!cached || currentView !== 'services') return;
  const event = cached.events.find(item => String(item.id) === String(eventId));
  const team = cached.teams.find(item => String(item.id) === String(teamId));
  if (!event || !team || !visibleServiceTeams(event, cached.teams).some(item => String(item.id) === String(team.id))) {
    return renderServices();
  }
  serviceDetail = { eventId: event.id, teamId: team.id, event, team };
  const pageHeading = serviceDetailHeading(event, team);
  content.innerHTML = `${pageHeading}<div class="loading-state">Cargando planificación y tareas…</div>`;
  bindServiceBackButton();

  try {
    let plan;
    if (currentProfile.rol === 'servidor') {
      const { data, error } = await supabase.from('culto_planes_equipo')
        .select('id,evento_id,equipo_id,estado')
        .eq('evento_id', event.id)
        .eq('equipo_id', team.id)
        .maybeSingle();
      if (error) throw error;
      plan = data;
    } else if (isAdmin() || currentProfile.rol === 'lider') {
      const { data, error } = await supabase.rpc('listar_planes_equipo_culto');
      if (error) throw error;
      const plans = Array.isArray(data) ? data : data ? [data] : [];
      plan = plans.find(item =>
        String(item.evento_id) === String(event.id) &&
        String(item.equipo_id) === String(team.id)
      );
    } else {
      throw new Error('Tu rol no tiene acceso a la planificación de cultos.');
    }
    if (requestId !== servicesRequest || currentView !== 'services') return;
    if (!plan) {
      const createButton = canCreateServicePlan(team)
        ? '<button class="primary-btn" id="createServicePlan" type="button">Crear planificación del equipo</button>'
        : '';
      const emptyTitle = currentProfile.rol === 'servidor'
        ? 'No tenés tareas asignadas para este culto y equipo.'
        : 'Todavía no hay una planificación para este culto y equipo.';
      content.innerHTML = `${pageHeading}<section class="panel service-plan">
        <div class="panel-head"><h2>${currentProfile.rol === 'servidor' ? 'Mis tareas asignadas' : 'Planificación del equipo'}</h2>${createButton}</div>
        <div class="empty-state">${emptyTitle}</div>
      </section>`;
      bindServiceBackButton();
      document.getElementById('createServicePlan')?.addEventListener('click', () => openServicePlanDialog(event, team));
      return;
    }

    const taskQuery = supabase.from('culto_tareas')
      .select('id,plan_id,titulo,descripcion,asignado_a,fecha_limite,estado,respuesta')
      .eq('plan_id', plan.id)
      .order('fecha_limite', { ascending: true });
    if (currentProfile.rol === 'servidor') taskQuery.eq('asignado_a', currentProfile.id);
    const results = await Promise.all([
      taskQuery,
      currentProfile.rol === 'servidor'
        ? Promise.resolve({ data: [], error: null })
        : supabase.rpc('listar_servidores_equipo_culto', { p_equipo_id: team.id })
    ]);
    const [taskResult, serverResult] = results;
    if (taskResult.error) throw taskResult.error;
    if (serverResult.error) throw serverResult.error;
    if (requestId !== servicesRequest || currentView !== 'services') return;
    const tasks = (taskResult.data || []).filter(task =>
      currentProfile.rol !== 'servidor' || String(task.asignado_a) === String(currentProfile.id)
    );
    const servers = serverResult.data || [];
    const canManage = canManageServiceTeam(team);
    const planControls = canManage
      ? `<div class="service-plan-actions"><button class="secondary-btn" id="editServicePlan" type="button">Editar planificación</button></div>`
      : '';
    const taskControls = canCreateServiceTask(team)
      ? '<button class="primary-btn" id="addServiceTask" type="button">＋ Nueva tarea</button>'
      : '';
    const planSection = currentProfile.rol === 'servidor' ? '' : `<section class="panel service-plan">
        <div class="panel-head"><h2>Planificación del equipo</h2><span class="status ${serviceStateClass(plan.estado)}">${escapeHtml(serviceStateLabel(plan.estado))}</span></div>
        <div class="service-plan-content">
          <div><strong>Objetivo</strong><p>${escapeHtml(plan.objetivo || 'Sin objetivo definido.')}</p></div>
          <div><strong>Observaciones</strong><p>${escapeHtml(plan.observaciones || 'Sin observaciones.')}</p></div>
        </div>${planControls}
      </section>`;
    content.innerHTML = `${pageHeading}
      ${planSection}
      <section class="panel service-task-panel">
        <div class="panel-head"><h2>${currentProfile.rol === 'servidor' ? 'Mis tareas asignadas' : 'Tareas del equipo'}</h2>${taskControls}</div>
        ${tasks.length
          ? `<div class="service-task-list">${tasks.map(task => renderServiceTask(task, team, servers)).join('')}</div>`
          : `<div class="empty-state">${currentProfile.rol === 'servidor' ? 'No tenés tareas asignadas para esta planificación.' : 'Todavía no hay tareas en esta planificación.'}</div>`}
      </section>`;
    bindServiceBackButton();
    document.getElementById('editServicePlan')?.addEventListener('click', () => openServicePlanDialog(event, team, plan));
    document.getElementById('addServiceTask')?.addEventListener('click', () => void openServiceTaskDialog(plan, team, undefined, servers));
    content.querySelectorAll('[data-edit-service-task]').forEach(button => button.addEventListener('click', () => {
      const task = tasks.find(item => String(item.id) === button.dataset.editServiceTask);
      if (task) void openServiceTaskDialog(plan, team, task, servers);
    }));
    content.querySelectorAll('[data-delete-service-task]').forEach(button => button.addEventListener('click', () => {
      const task = tasks.find(item => String(item.id) === button.dataset.deleteServiceTask);
      if (task) void deleteServiceTask(task);
    }));
    content.querySelectorAll('[data-task-state]').forEach(button => button.addEventListener('click', () => {
      void updateServiceTaskState(button.dataset.taskId, button.dataset.taskState);
    }));
    content.querySelectorAll('[data-task-answer]').forEach(button => button.addEventListener('click', () => {
      void answerServiceTask(button.dataset.taskId, button.dataset.taskAnswer);
    }));
  } catch (error) {
    if (requestId === servicesRequest) showPageError(error, 'services');
  }
}

const NOTIFICATION_COLUMNS = 'id,tipo,titulo,detalle,destino,recurso_tipo,recurso_id,leida_at,created_at';
const NOTIFICATION_DESTINATIONS = {
  news: { view: 'news', label: 'Comunicaciones' },
  approvals: { view: 'approvals', label: 'Solicitudes' },
  services: { view: 'services', label: 'Planificación de cultos' },
  calendar: { view: 'calendar', label: 'Calendario' }
};

function notificationDestination(notification) {
  const destination = String(notification.destino || '');
  return Object.hasOwn(NOTIFICATION_DESTINATIONS, destination)
    ? NOTIFICATION_DESTINATIONS[destination]
    : undefined;
}

function isPrivatePastoralNotification(notification) {
  const metadata = `${notification.tipo || ''} ${notification.recurso_tipo || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (/(pastoral|privad|oracion|acompanamiento)/.test(metadata)) return true;
  const isInternal = /(intern|internal)/.test(metadata);
  if (/(solicitud|request)/.test(metadata) && !isInternal) return true;
  return notification.destino === 'approvals' && !isInternal;
}

function notificationContent(notification) {
  if (isPrivatePastoralNotification(notification)) {
    const metadata = `${notification.tipo || ''} ${notification.recurso_tipo || ''}`.toLowerCase();
    const isMessage = metadata.includes('mensaje');
    return {
      title: isMessage ? 'Nuevo mensaje privado' : 'Solicitud privada',
      detail: isMessage ? 'Tenés un nuevo mensaje privado.' : 'Tenés una nueva solicitud privada.'
    };
  }
  return {
    title: notification.titulo || 'Notificación',
    detail: notification.detalle || ''
  };
}

function notificationTime(notification) {
  const time = new Date(notification.created_at).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function mergeNotificationRows(existing, incoming, limit = Infinity) {
  const merged = new Map((existing || []).map(notification => [String(notification.id), notification]));
  (incoming || []).forEach(notification => {
    const id = String(notification.id);
    const previous = merged.get(id);
    const row = { ...previous, ...notification };
    if (previous?.leida_at && !notification.leida_at) row.leida_at = previous.leida_at;
    merged.set(id, row);
  });
  return [...merged.values()]
    .sort((left, right) => notificationTime(right) - notificationTime(left))
    .slice(0, limit);
}

function notificationMatchesFilter(notification) {
  return notificationCenterFilter === 'todas' || notification.leida_at == null;
}

function setNotificationUnreadCount(count) {
  notificationUnreadCount = Math.max(0, Number(count) || 0);
  const badge = document.getElementById('notificationCount');
  const bell = document.getElementById('notificationBell');
  const dropdownCount = document.getElementById('notificationDropdownCount');
  if (badge) {
    badge.hidden = notificationUnreadCount === 0;
    badge.textContent = notificationUnreadCount > 99 ? '99+' : String(notificationUnreadCount);
  }
  if (bell) {
    bell.setAttribute('aria-label', notificationUnreadCount
      ? `Notificaciones, ${notificationUnreadCount} sin leer`
      : 'Notificaciones');
  }
  if (dropdownCount) dropdownCount.textContent = `${notificationUnreadCount} sin leer`;
  if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
}

function renderNotificationCard(notification, preview = false) {
  const content = notificationContent(notification);
  const destination = notificationDestination(notification);
  const read = notification.leida_at != null;
  return `<article class="notification-card ${read ? 'notification-read' : 'notification-unread'}">
    <div class="notification-card-heading">
      <strong>${escapeHtml(content.title)}</strong>
      <span class="notification-state ${read ? 'read' : 'unread'}">${read ? 'Leída' : 'No leída'}</span>
    </div>
    ${content.detail ? `<p>${escapeHtml(content.detail)}</p>` : ''}
    <time datetime="${escapeHtml(notification.created_at || '')}">${escapeHtml(moduleDate(notification.created_at))}</time>
    <div class="notification-card-actions">
      ${destination
        ? `<button class="action-link" type="button" data-open-notification="${escapeHtml(notification.id)}">${preview ? 'Abrir' : `Abrir ${escapeHtml(destination.label)}`}</button>`
        : '<span class="form-hint">Sin módulo disponible</span>'}
      ${!read ? `<button class="action-link" type="button" data-mark-notification-read="${escapeHtml(notification.id)}">Marcar como leída</button>` : ''}
    </div>
  </article>`;
}

function bindNotificationCardActions(root) {
  root.querySelectorAll('[data-mark-notification-read]').forEach(button => {
    button.addEventListener('click', () => void markNotificationRead(button.dataset.markNotificationRead));
  });
  root.querySelectorAll('[data-open-notification]').forEach(button => {
    button.addEventListener('click', () => void openNotificationById(button.dataset.openNotification));
  });
}

function renderNotificationPreview(message = '') {
  const list = document.getElementById('notificationPreviewList');
  if (!list) return;
  if (message) {
    list.innerHTML = `<p class="notification-preview-message">${escapeHtml(message)}</p>`;
    return;
  }
  list.innerHTML = notificationPreviewItems.length
    ? notificationPreviewItems.slice(0, 5).map(notification => renderNotificationCard(notification, true)).join('')
    : '<div class="empty-state">No hay notificaciones.</div>';
}

function setNotificationPanelOpen(open) {
  notificationPanelOpen = Boolean(open);
  const dropdown = document.getElementById('notificationDropdown');
  const bell = document.getElementById('notificationBell');
  if (dropdown) dropdown.hidden = !notificationPanelOpen;
  if (bell) bell.setAttribute('aria-expanded', String(notificationPanelOpen));
  if (notificationPanelOpen) {
    const userId = notificationUserId;
    renderNotificationPreview(notificationPreviewItems.length ? '' : 'Cargando notificaciones…');
    void Promise.all([loadNotificationPreview(), refreshNotificationUnreadCount()])
      .catch(error => {
        if (userId !== notificationUserId || !notificationPanelOpen) return;
        console.error('Notification preview refresh failed', error);
        renderNotificationPreview('No se pudieron cargar las notificaciones.');
      });
  }
}

async function fetchUnreadNotificationCount() {
  const { count, error } = await supabase.from('notificaciones')
    .select('id', { count: 'exact', head: true })
    .is('leida_at', null);
  if (error) throw error;
  return count || 0;
}

async function refreshNotificationUnreadCount(userId = notificationUserId) {
  if (!userId) return;
  const requestId = ++notificationCountRequest;
  let count;
  try {
    count = await fetchUnreadNotificationCount();
  } catch (error) {
    if (requestId !== notificationCountRequest || userId !== notificationUserId) return;
    throw error;
  }
  if (requestId !== notificationCountRequest || userId !== notificationUserId) return;
  setNotificationUnreadCount(count);
}

async function loadNotificationPreview() {
  const userId = notificationUserId;
  if (!userId) return;
  const requestId = ++notificationPreviewRequest;
  let data;
  try {
    const result = await supabase.from('notificaciones')
      .select(NOTIFICATION_COLUMNS)
      .order('created_at', { ascending: false })
      .limit(5);
    if (result.error) throw result.error;
    data = result.data;
  } catch (error) {
    if (requestId !== notificationPreviewRequest || userId !== notificationUserId) return;
    throw error;
  }
  if (requestId !== notificationPreviewRequest || userId !== notificationUserId) return;
  const rows = data || [];
  rows.forEach(notification => notificationLiveItems.set(String(notification.id), notification));
  notificationPreviewItems = mergeNotificationRows(notificationPreviewItems, rows, 5);
  renderNotificationPreview();
}

function renderNotificationCenterContent() {
  const filterOptions = [
    ['todas', 'Todas'],
    ['no_leidas', 'No leídas']
  ];
  content.innerHTML = heading('COMUNIDAD', 'Centro de notificaciones', 'Tus avisos y actualizaciones recientes.') +
    `<section class="panel notification-center-panel">
      <div class="notification-center-toolbar">
        <p><strong id="notificationCenterCount">${notificationUnreadCount}</strong> sin leer</p>
        <button class="secondary-btn" id="markAllNotificationsRead" type="button" ${notificationUnreadCount ? '' : 'disabled'}>Marcar todas como leídas</button>
      </div>
      <div class="module-filters notification-filters" role="group" aria-label="Filtrar notificaciones">
        ${filterOptions.map(([value, label]) => `<button class="secondary-btn ${notificationCenterFilter === value ? 'active-filter' : ''}" type="button" data-notification-filter="${value}" aria-pressed="${notificationCenterFilter === value}">${label}</button>`).join('')}
      </div>
      <div class="notification-center-list">${notificationCenterItems.length
        ? notificationCenterItems.map(notification => renderNotificationCard(notification)).join('')
        : `<div class="empty-state">${notificationCenterFilter === 'no_leidas'
          ? 'No hay notificaciones sin leer.'
          : 'No hay notificaciones.'}</div>`}
      </div>
      ${notificationCenterHasMore ? '<div class="notification-load-more"><button class="secondary-btn" id="loadMoreNotifications" type="button">Cargar más</button></div>' : ''}
    </section>`;
  const list = content.querySelector('.notification-center-list');
  bindNotificationCardActions(list);
  content.querySelectorAll('[data-notification-filter]').forEach(button => {
    button.addEventListener('click', () => {
      notificationCenterFilter = button.dataset.notificationFilter;
      notificationCenterItems = [];
      notificationCenterHasMore = false;
      notificationCenterOffset = 0;
      void renderNotificationCenter();
    });
  });
  document.getElementById('markAllNotificationsRead')?.addEventListener('click', () => {
    void markAllNotificationsRead();
  });
  document.getElementById('loadMoreNotifications')?.addEventListener('click', () => {
    void renderNotificationCenter({ append: true });
  });
}

async function renderNotificationCenter({ append = false } = {}) {
  const requestId = ++notificationListRequest;
  const userId = notificationUserId;
  if (!userId) {
    content.innerHTML = heading('COMUNIDAD', 'Centro de notificaciones', 'Tus avisos y actualizaciones recientes.') +
      '<div class="empty-state">Iniciá sesión para ver tus notificaciones.</div>';
    return;
  }
  if (!append) {
    notificationCenterLoaded = false;
    notificationCenterOffset = 0;
    content.innerHTML = heading('COMUNIDAD', 'Centro de notificaciones', 'Tus avisos y actualizaciones recientes.') +
      '<div class="loading-state">Cargando notificaciones…</div>';
  }
  const offset = append ? notificationCenterOffset : 0;
  const countRequestId = ++notificationCountRequest;
  try {
    let query = supabase.from('notificaciones')
      .select(NOTIFICATION_COLUMNS);
    if (notificationCenterFilter === 'no_leidas') query = query.is('leida_at', null);
    query = query.order('created_at', { ascending: false });
    query = append ? query.range(offset, offset + 29) : query.limit(30);
    const [listResult, unreadCount] = await Promise.all([query, fetchUnreadNotificationCount()]);
    if (listResult.error) throw listResult.error;
    if (requestId !== notificationListRequest || userId !== notificationUserId || currentView !== 'notifications') return;
    const rows = listResult.data || [];
    notificationCenterOffset = append ? offset + rows.length : rows.length;
    rows.forEach(notification => notificationLiveItems.set(String(notification.id), notification));
    const liveRows = [...notificationLiveItems.values()].filter(notificationMatchesFilter);
    notificationCenterItems = append
      ? mergeNotificationRows(notificationCenterItems, rows.concat(liveRows))
      : mergeNotificationRows(rows, liveRows, 30).filter(notificationMatchesFilter);
    notificationCenterHasMore = rows.length === 30;
    notificationCenterLoaded = true;
    if (countRequestId === notificationCountRequest && userId === notificationUserId) {
      setNotificationUnreadCount(unreadCount);
    }
    renderNotificationPreview();
    renderNotificationCenterContent();
  } catch (error) {
    if (requestId === notificationListRequest) showPageError(error, 'notifications');
  }
}

function setNotificationReadLocally(id, readAt) {
  const updateRows = rows => rows.map(notification =>
    String(notification.id) === String(id) ? { ...notification, leida_at: readAt } : notification
  );
  notificationPreviewItems = updateRows(notificationPreviewItems);
  notificationCenterItems = updateRows(notificationCenterItems).filter(notificationMatchesFilter);
  const cached = notificationLiveItems.get(String(id));
  if (cached) notificationLiveItems.set(String(id), { ...cached, leida_at: readAt });
  renderNotificationPreview();
  if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
}

async function markNotificationRead(id) {
  const userId = notificationUserId;
  const notification = [...notificationPreviewItems, ...notificationCenterItems]
    .find(item => String(item.id) === String(id));
  if (!userId || !notification || notification.leida_at != null) return true;
  const previousPreview = notificationPreviewItems;
  const previousCenter = notificationCenterItems;
  const previousLiveItem = notificationLiveItems.get(String(id));
  const previousCount = notificationUnreadCount;
  const readAt = new Date().toISOString();
  setNotificationReadLocally(id, readAt);
  setNotificationUnreadCount(previousCount - 1);
  try {
    const { error } = await supabase.rpc('marcar_notificacion_leida', {
      p_notificacion_id: id
    });
    if (error) throw error;
    if (userId !== notificationUserId) return false;
  } catch (error) {
    if (userId !== notificationUserId) return false;
    console.error('Mark notification read failed', error);
    notificationPreviewItems = previousPreview;
    notificationCenterItems = previousCenter;
    if (previousLiveItem) notificationLiveItems.set(String(id), previousLiveItem);
    setNotificationUnreadCount(previousCount);
    renderNotificationPreview();
    if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
    showToast('No se pudo marcar la notificación como leída.');
    return false;
  }
  void refreshNotificationUnreadCount().catch(error => {
    console.error('Unread notification count refresh failed', error);
    showToast('No se pudo actualizar el contador de notificaciones.');
  });
  return true;
}

async function markAllNotificationsRead() {
  const userId = notificationUserId;
  if (!userId || !notificationUnreadCount) return;
  const previousPreview = notificationPreviewItems;
  const previousCenter = notificationCenterItems;
  const previousLiveItems = new Map(notificationLiveItems);
  const previousCount = notificationUnreadCount;
  const readAt = new Date().toISOString();
  notificationPreviewItems = notificationPreviewItems.map(item => ({ ...item, leida_at: item.leida_at || readAt }));
  notificationCenterItems = notificationCenterItems.map(item => ({ ...item, leida_at: item.leida_at || readAt }))
    .filter(notificationMatchesFilter);
  notificationLiveItems.forEach((item, id) => {
    if (item.leida_at == null) notificationLiveItems.set(id, { ...item, leida_at: readAt });
  });
  setNotificationUnreadCount(0);
  renderNotificationPreview();
  if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
  try {
    const { error } = await supabase.rpc('marcar_todas_notificaciones_leidas');
    if (error) throw error;
    if (userId !== notificationUserId) return;
  } catch (error) {
    if (userId !== notificationUserId) return;
    console.error('Mark all notifications read failed', error);
    notificationPreviewItems = previousPreview;
    notificationCenterItems = previousCenter;
    notificationLiveItems = previousLiveItems;
    setNotificationUnreadCount(previousCount);
    renderNotificationPreview();
    if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
    showToast('No se pudieron marcar todas las notificaciones como leídas.');
    return;
  }
  void refreshNotificationUnreadCount().catch(error => {
    console.error('Unread notification count refresh failed', error);
    showToast('No se pudo actualizar el contador de notificaciones.');
  });
}

async function openNotificationById(id) {
  const userId = notificationUserId;
  const notification = [...notificationPreviewItems, ...notificationCenterItems]
    .find(item => String(item.id) === String(id));
  if (!notification) return;
  const destination = notificationDestination(notification);
  if (!destination) {
    showToast('Esta notificación no tiene un destino disponible.');
    return;
  }
  setNotificationPanelOpen(false);
  await markNotificationRead(notification.id);
  if (userId !== notificationUserId) return;
  navigate(destination.view);
}

function normalizeRealtimeNotification(row) {
  if (!row?.id) return undefined;
  return Object.fromEntries(NOTIFICATION_COLUMNS.split(',').map(column => [column, row[column] ?? null]));
}

function handleNotificationRealtime(payload, userId) {
  if (userId !== notificationUserId || String(currentUser?.id) !== userId) return;
  const eventType = payload.eventType;
  const row = normalizeRealtimeNotification(eventType === 'DELETE' ? payload.old : payload.new);
  if (!row) return;
  const id = String(row.id);
  const known = notificationLiveItems.has(id) ||
    notificationPreviewItems.some(item => String(item.id) === id) ||
    notificationCenterItems.some(item => String(item.id) === id);
  if (eventType === 'DELETE') {
    notificationLiveItems.delete(id);
    notificationPreviewItems = notificationPreviewItems.filter(item => String(item.id) !== id);
    notificationCenterItems = notificationCenterItems.filter(item => String(item.id) !== id);
  } else {
    notificationLiveItems.set(id, row);
    notificationPreviewItems = mergeNotificationRows(notificationPreviewItems, [row], 5);
    if (notificationCenterLoaded && notificationMatchesFilter(row)) {
      notificationCenterItems = mergeNotificationRows(notificationCenterItems, [row], Math.max(30, notificationCenterItems.length));
    } else if (notificationCenterFilter === 'no_leidas' && row.leida_at != null) {
      notificationCenterItems = notificationCenterItems.filter(item => String(item.id) !== id);
    }
  }
  if (eventType === 'INSERT' && !known) showToast('Tenés una nueva notificación.');
  renderNotificationPreview();
  if (currentView === 'notifications' && notificationCenterLoaded) renderNotificationCenterContent();
  void refreshNotificationUnreadCount().catch(error => {
    console.error('Realtime notification count refresh failed', error);
  });
  if (notificationPanelOpen) void loadNotificationPreview().catch(error => {
    console.error('Realtime notification preview refresh failed', error);
    renderNotificationPreview('No se pudieron cargar las notificaciones.');
  });
}

function clearNotifications() {
  notificationCountRequest += 1;
  notificationListRequest += 1;
  notificationPreviewRequest += 1;
  const channel = notificationChannel;
  notificationChannel = undefined;
  notificationUserId = undefined;
  notificationPanelOpen = false;
  notificationUnreadCount = 0;
  notificationPreviewItems = [];
  notificationCenterItems = [];
  notificationCenterLoaded = false;
  notificationCenterHasMore = false;
  notificationCenterOffset = 0;
  notificationCenterFilter = 'todas';
  notificationRealtimeConnected = false;
  notificationLiveItems.clear();
  setNotificationUnreadCount(0);
  setNotificationPanelOpen(false);
  renderNotificationPreview();
  if (channel && supabase) {
    void supabase.removeChannel(channel).catch(error => {
      console.error('Notification channel cleanup failed', error);
    });
  }
}

async function initializeNotificationCenter(userId) {
  const id = String(userId || '');
  if (!id || !supabase) return;
  if (notificationUserId && notificationUserId !== id) clearNotifications();
  notificationUserId = id;
  if (!notificationChannel) {
    notificationChannel = supabase.channel(`notificaciones-${id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notificaciones',
        filter: `usuario_id=eq.${id}`
      }, payload => handleNotificationRealtime(payload, id))
      .subscribe(status => {
        if (notificationUserId !== id) return;
        if (status === 'SUBSCRIBED') {
          notificationRealtimeConnected = true;
        } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
          notificationRealtimeConnected = false;
          console.error(`Notification Realtime channel status: ${status}`);
        }
      });
  }
  try {
    const [count, previewResult] = await Promise.all([
      fetchUnreadNotificationCount(),
      supabase.from('notificaciones')
        .select(NOTIFICATION_COLUMNS)
        .order('created_at', { ascending: false })
        .limit(5)
    ]);
    if (previewResult.error) throw previewResult.error;
    if (notificationUserId !== id || String(currentUser?.id) !== id) return;
    setNotificationUnreadCount(count);
    const rows = previewResult.data || [];
    rows.forEach(notification => notificationLiveItems.set(String(notification.id), notification));
    notificationPreviewItems = mergeNotificationRows(notificationPreviewItems, rows, 5);
    renderNotificationPreview();
  } catch (error) {
    if (notificationUserId !== id) return;
    console.error('Notification center initialization failed', error);
    showToast('No se pudieron cargar las notificaciones.');
  }
}

async function refreshNotificationStateOnReturn() {
  if (!notificationUserId) return;
  if (currentView === 'notifications') {
    void renderNotificationCenter();
  } else {
    void refreshNotificationUnreadCount().catch(error => {
      console.error('Unread notification count refresh failed', error);
    });
  }
  if (notificationPanelOpen) {
    void loadNotificationPreview().catch(error => {
      console.error('Notification preview refresh failed', error);
      renderNotificationPreview('No se pudieron cargar las notificaciones.');
    });
  }
}

const renderers = {
  dashboard: renderDashboard,
  members: renderMembers,
  teams: renderTeams,
  users: renderUsers,
  services: renderServices,
  calendar: renderCalendar,
  notifications: renderNotificationCenter,
  news: renderCommunications,
  approvals: renderApprovals
};

function navigate(view) {
  if (!renderers[view]) return;
  if (view === 'teams' && !isAdmin()) return;
  if (view === 'users' && currentProfile?.rol !== 'super_admin') return;
  if (currentView === 'services' && view !== 'services') servicesRequest += 1;
  if (currentView === 'news' && view !== 'news') communicationsRequest += 1;
  if (currentView === 'approvals' && view !== 'approvals') approvalsRequest += 1;
  currentView = view;
  document.querySelectorAll('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  currentPage.textContent = names[view];
  renderers[view]();
  document.getElementById('sidebar').classList.remove('open');
  window.scrollTo(0, 0);
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = document.getElementById('loginSubmit');
  authNotice = '';
  authMessage.textContent = '';
  authMessage.classList.remove('success-message');
  submit.disabled = true;
  submit.textContent = 'Ingresando…';
  const formData = new FormData(loginForm);
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: String(formData.get('email')).trim(),
      password: String(formData.get('password'))
    });
    if (error) throw error;
    submit.textContent = 'Verificando…';
  } catch (error) {
    console.error('Sign-in failed', error);
    showAuth(`No se pudo iniciar sesión: ${error.message}`);
  }
});

forgotPasswordLink.addEventListener('click', async event => {
  event.preventDefault();
  if (forgotPasswordLink.getAttribute('aria-disabled') === 'true') return;
  const emailInput = document.getElementById('loginEmail');
  emailInput.value = emailInput.value.trim();
  if (!emailInput.reportValidity()) return;

  const email = emailInput.value;
  authMessage.classList.remove('success-message');
  authMessage.textContent = 'Enviando el enlace de recuperación…';
  forgotPasswordLink.setAttribute('aria-disabled', 'true');
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: 'https://jesuseldeseado-bot.github.io/JEDDLN/'
    });
    if (error) throw error;
    authMessage.textContent = 'Si el correo está registrado, recibirás un enlace para restablecer la contraseña.';
    authMessage.classList.add('success-message');
  } catch (error) {
    console.error('Password recovery request failed', error);
    authMessage.textContent = `No se pudo enviar el enlace de recuperación: ${error.message}`;
  } finally {
    forgotPasswordLink.setAttribute('aria-disabled', 'false');
  }
});

passwordSetupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = document.getElementById('passwordSetupSubmit');
  const setupType = passwordSetupType;
  const formData = new FormData(passwordSetupForm);
  const password = String(formData.get('password') || '');
  const confirmation = String(formData.get('confirmPassword') || '');
  passwordSetupMessage.textContent = '';
  if (password.length < 8) {
    passwordSetupMessage.textContent = 'La contraseña debe tener al menos 8 caracteres.';
    return;
  }
  if (password !== confirmation) {
    passwordSetupMessage.textContent = 'Las contraseñas no coinciden.';
    return;
  }

  submit.disabled = true;
  submit.textContent = 'Guardando…';
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    passwordSetupRequired = false;
    passwordSetupType = '';
    passwordJustSet = true;
    const returnUrl = new URL(window.location.href);
    returnUrl.hash = '';
    returnUrl.searchParams.delete('type');
    window.history.replaceState(null, document.title, returnUrl);
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!data.session) throw new Error('No se pudo recuperar la sesión después de configurar la contraseña.');
    await setAuthenticatedSession(data.session, {
      navigateToDashboard: true,
      forceProfileRefresh: true
    });
  } catch (error) {
    console.error('Password setup failed', error);
    if (setupType) {
      passwordSetupRequired = true;
      passwordSetupType = setupType;
    }
    showPasswordSetup(`No se pudo guardar la contraseña: ${error.message}`);
    submit.disabled = false;
    submit.textContent = 'Guardar contraseña';
  }
});

document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => navigate(button.dataset.view)));
document.getElementById('menuToggle').addEventListener('click', () => document.getElementById('sidebar').classList.toggle('open'));
document.getElementById('logoutButton').addEventListener('click', async () => {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    clearAuthenticatedSession({ clearNotice: true });
  } catch (error) {
    console.error('Sign-out failed', error);
    showToast(`No se pudo cerrar sesión: ${error.message}`);
  }
});
document.getElementById('notificationBell').addEventListener('click', () => {
  setNotificationPanelOpen(!notificationPanelOpen);
});
document.getElementById('notificationViewAll').addEventListener('click', () => {
  setNotificationPanelOpen(false);
  navigate('notifications');
});
document.getElementById('notificationDropdown').addEventListener('click', event => {
  const markButton = event.target.closest('[data-mark-notification-read]');
  if (markButton) {
    void markNotificationRead(markButton.dataset.markNotificationRead);
    return;
  }
  const openButton = event.target.closest('[data-open-notification]');
  if (openButton) void openNotificationById(openButton.dataset.openNotification);
});
document.addEventListener('click', event => {
  const wrapper = document.getElementById('notificationMenu');
  if (notificationPanelOpen && wrapper && !wrapper.contains(event.target)) setNotificationPanelOpen(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && notificationPanelOpen) setNotificationPanelOpen(false);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void refreshNotificationStateOnReturn();
});
window.addEventListener('focus', () => void refreshNotificationStateOnReturn());
window.addEventListener('pageshow', () => void refreshNotificationStateOnReturn());
document.getElementById('today').textContent = new Intl.DateTimeFormat('es-AR', {
  timeZone: CORDOBA_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short'
}).format(new Date());

async function bootstrap() {
  try {
    const config = window.JEDDLN_SUPABASE_CONFIG;
    if (!config?.url || !config?.publishableKey) {
      throw new Error('Falta la URL o la clave publicable de Supabase en supabase-config.js.');
    }
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    supabase = createClient(config.url, config.publishableKey);
    supabase.auth.onAuthStateChange((event, session) => {
      const eventVersion = ++authEventVersion;
      latestAuthEvent = { event, session, version: eventVersion };

      if (event === 'PASSWORD_RECOVERY') {
        passwordSetupType = 'recovery';
        passwordSetupRequired = true;
        if (session?.user) updateSessionReference(session, { allowUserChange: true });
        showPasswordSetup();
        return;
      }
      if (event === 'SIGNED_OUT') {
        clearAuthenticatedSession();
        return;
      }
      if (event === 'TOKEN_REFRESHED') {
        if (currentUser && String(currentUser.id) === String(session?.user?.id || '')) {
          updateSessionReference(session);
        }
        return;
      }
      if (event === 'USER_UPDATED') {
        if (currentUser && String(currentUser.id) === String(session?.user?.id || '')) {
          updateSessionReference(session);
          if (currentProfile && !passwordSetupRequired) setUserIdentity();
        }
        return;
      }

      queueMicrotask(() => {
        if (event === 'INITIAL_SESSION') {
          void processInitialSession(session, eventVersion);
        } else if (event === 'SIGNED_IN') {
          if (latestAuthEvent?.event === 'SIGNED_OUT') return;
          const latestSession = latestAuthEvent?.session?.user ? latestAuthEvent.session : session;
          processSignedInSession(latestSession);
        }
      });
    });
    const initialRequestVersion = authEventVersion;
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await processInitialSession(data.session, initialRequestVersion);
  } catch (error) {
    console.error('Application initialization failed', error);
    showAuth(`No se pudo iniciar la aplicación: ${error.message}`);
  }
}

showAuth();
void bootstrap();
