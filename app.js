const content = document.getElementById('content');
const currentPage = document.getElementById('currentPage');
const toast = document.getElementById('toast');
const authScreen = document.getElementById('authScreen');
const appShell = document.querySelector('.app-shell');
const authMessage = document.getElementById('authMessage');
const loginForm = document.getElementById('loginForm');
const passwordSetupForm = document.getElementById('passwordSetupForm');
const passwordSetupMessage = document.getElementById('passwordSetupMessage');
const dialog = document.getElementById('appDialog');
const dialogContent = document.getElementById('dialogContent');
const authHashParams = new URLSearchParams(window.location.hash.slice(1));
const authQueryParams = new URLSearchParams(window.location.search);

const names = {
  dashboard: 'Inicio',
  members: 'Miembros y visitas',
  teams: 'Equipos y servidores',
  users: 'Usuarios y accesos',
  services: 'Cultos y reuniones',
  calendar: 'Calendario',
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
let toastTimer;
let sessionRequest = 0;
let currentView;
let authNotice = '';
let passwordSetupRequired = authHashParams.get('type') === 'invite' || authQueryParams.get('type') === 'invite';
let passwordJustSet = false;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[character]);
const isAdmin = () => ADMIN_ROLES.has(currentProfile?.rol);
const canManageMembership = () => isAdmin() || currentProfile?.rol === 'lider';

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
}

function heading(kicker, title, description, button = '') {
  return `<div class="page-heading"><div><div class="eyebrow">${escapeHtml(kicker)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div>${button}</div>`;
}

function showAuth(message = '') {
  appShell.hidden = true;
  authScreen.hidden = false;
  loginForm.hidden = passwordSetupRequired;
  passwordSetupForm.hidden = !passwordSetupRequired;
  authMessage.textContent = message || authNotice;
  passwordSetupMessage.textContent = message || authNotice;
  document.getElementById('loginSubmit').disabled = !supabase;
  document.getElementById('loginSubmit').textContent = supabase ? 'Ingresar' : 'Conectando…';
  document.getElementById('passwordSetupSubmit').disabled = !supabase;
}

function showPasswordSetup(message = '') {
  authScreen.hidden = false;
  appShell.hidden = true;
  loginForm.hidden = true;
  passwordSetupForm.hidden = false;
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

async function setAuthenticatedSession(session) {
  const requestId = ++sessionRequest;
  if (!session?.user) {
    currentUser = undefined;
    currentProfile = undefined;
    showAuth(passwordSetupRequired ? 'El enlace de invitación no contiene una sesión válida o ya venció.' : authNotice);
    return;
  }

  currentUser = session.user;
  if (passwordSetupRequired) {
    showPasswordSetup();
    return;
  }
  showAuth('Verificando tu perfil…');
  document.getElementById('loginSubmit').disabled = true;
  document.getElementById('loginSubmit').textContent = 'Verificando…';
  const { data: profile, error } = await supabase
    .from('perfiles')
    .select('id,nombre,apellido,rol,activo,equipo_id')
    .eq('id', session.user.id)
    .maybeSingle();

  if (requestId !== sessionRequest) return;
  if (error) {
    console.error('Profile lookup failed', error);
    showAuth(`No se pudo verificar tu perfil: ${error.message}`);
    return;
  }
  if (!profile || profile.activo !== true || !ALLOWED_ROLES.has(profile.rol)) {
    authNotice = passwordJustSet
      ? 'Tu contraseña fue configurada, pero la cuenta aún no está activa. Contactá a un administrador.'
      : 'Tu cuenta no tiene un perfil activo con un rol habilitado. Contactá a un administrador.';
    passwordJustSet = false;
    currentUser = undefined;
    currentProfile = undefined;
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) console.error('Sign-out after profile rejection failed', signOutError);
    if (requestId !== sessionRequest) return;
    showAuth(authNotice);
    return;
  }

  authNotice = '';
  passwordJustSet = false;
  currentProfile = profile;
  setUserIdentity();
  showApp();
  navigate('dashboard');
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

function getOwnTeams(teams) {
  return teams.filter(team =>
    team.activo === true && (team.id === currentProfile.equipo_id || team.lider_id === currentProfile.id)
  );
}

function renderDashboard() {
  content.innerHTML = heading('RESUMEN GENERAL', 'Bienvenido a tu comunidad', 'Resumen de los datos disponibles para tu rol.') +
    '<div class="loading-state">Cargando información…</div>';
  Promise.all([loadMembers(), loadTeams()])
    .then(([members, allTeams]) => {
      if (!content.isConnected || currentProfile === undefined || currentView !== 'dashboard') return;
      const teams = (isAdmin() ? allTeams : getOwnTeams(allTeams)).filter(team => team.activo);
      content.innerHTML = heading('RESUMEN GENERAL', 'Bienvenido a tu comunidad', 'Resumen de los datos disponibles para tu rol.') + `
        <div class="stats">
          <div class="stat-card"><div class="stat-top">Miembros visibles</div><div class="stat-value">${members.length}</div><div class="stat-foot">Según los permisos de tu cuenta</div></div>
          <div class="stat-card"><div class="stat-top">Equipos visibles</div><div class="stat-value">${teams.length}</div><div class="stat-foot">Equipos activos disponibles</div></div>
          <div class="stat-card"><div class="stat-top">Actividades</div><div class="stat-value">—</div><div class="stat-foot">Módulo pendiente de integración</div></div>
          <div class="stat-card"><div class="stat-top">Solicitudes</div><div class="stat-value">—</div><div class="stat-foot">Módulo pendiente de integración</div></div>
        </div>
        <div class="notice"><strong>Acceso conectado:</strong> los datos de miembros y equipos se consultan con tu sesión y las políticas RLS de Supabase.</div>`;
    })
    .catch(error => showPageError(error, 'dashboard'));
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
    <td>${escapeHtml(userTeamName(user.equipo))}</td>
    <td><span class="status ${status.key === 'pending' ? 'pending' : status.key === 'inactive' ? 'inactive' : ''}">${escapeHtml(status.label)}</span></td>
    <td>${escapeHtml(user.fecha_invitacion || '—')}</td>
    <td>${escapeHtml(user.ultimo_acceso || '—')}</td>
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

function renderPendingModule(view) {
  const moduleNames = {
    services: ['ORGANIZACIÓN', 'Cultos y reuniones'],
    calendar: ['AGENDA', 'Calendario de actividades'],
    news: ['COMUNICACIÓN', 'Novedades y anuncios'],
    approvals: ['ACCESOS', 'Solicitudes']
  };
  const [kicker, title] = moduleNames[view];
  content.innerHTML = heading(kicker, title, 'Este módulo todavía no está conectado a Supabase.') +
    '<div class="empty-state">Pendiente de implementación. No se muestran datos de ejemplo.</div>';
}

const renderers = {
  dashboard: renderDashboard,
  members: renderMembers,
  teams: renderTeams,
  users: renderUsers,
  services: () => renderPendingModule('services'),
  calendar: () => renderPendingModule('calendar'),
  news: () => renderPendingModule('news'),
  approvals: () => renderPendingModule('approvals')
};

function navigate(view) {
  if (!renderers[view]) return;
  if (view === 'teams' && !isAdmin()) return;
  if (view === 'users' && currentProfile?.rol !== 'super_admin') return;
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

passwordSetupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = document.getElementById('passwordSetupSubmit');
  const formData = new FormData(passwordSetupForm);
  const password = String(formData.get('password') || '');
  const confirmation = String(formData.get('confirmPassword') || '');
  passwordSetupMessage.textContent = '';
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
    passwordJustSet = true;
    const returnUrl = new URL(window.location.href);
    returnUrl.hash = '';
    returnUrl.searchParams.delete('type');
    window.history.replaceState(null, document.title, returnUrl);
    const { data, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!data.session) throw new Error('No se pudo recuperar la sesión después de configurar la contraseña.');
    await setAuthenticatedSession(data.session);
  } catch (error) {
    console.error('Password setup failed', error);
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
    authNotice = '';
    currentUser = undefined;
    currentProfile = undefined;
    showAuth();
  } catch (error) {
    console.error('Sign-out failed', error);
    showToast(`No se pudo cerrar sesión: ${error.message}`);
  }
});
document.getElementById('today').textContent = new Intl.DateTimeFormat('es-AR', {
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
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      queueMicrotask(() => { void setAuthenticatedSession(session); });
    });
    window.addEventListener('pagehide', () => authListener.subscription.unsubscribe(), { once: true });
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await setAuthenticatedSession(data.session);
  } catch (error) {
    console.error('Application initialization failed', error);
    showAuth(`No se pudo iniciar la aplicación: ${error.message}`);
  }
}

showAuth();
void bootstrap();
