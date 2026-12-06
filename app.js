const content = document.getElementById('content');
const currentPage = document.getElementById('currentPage');
const toast = document.getElementById('toast');
const names = {dashboard:'Inicio',members:'Miembros y visitas',teams:'Equipos y servidores',services:'Cultos y reuniones',calendar:'Calendario',news:'Comunicaciones',approvals:'Solicitudes'};
const people = [
  {name:'María González',role:'Miembro',date:'12 nov 2026',status:'Activo',initials:'MG'},
  {name:'Lucas Fernández',role:'Servidor · Multimedia',date:'08 nov 2026',status:'Activo',initials:'LF'},
  {name:'Camila Rodríguez',role:'Visita nueva',date:'30 nov 2026',status:'Seguimiento',initials:'CR'},
  {name:'Joaquín Pérez',role:'Miembro',date:'02 dic 2026',status:'Activo',initials:'JP'}
];
let pending = [
  {name:'Valentina Ruiz',email:'valentina@email.com',date:'Hoy · 10:42',initials:'VR'},
  {name:'Mateo López',email:'mateo@email.com',date:'Ayer · 18:20',initials:'ML'},
  {name:'Abril Castro',email:'abril@email.com',date:'04 dic · 12:05',initials:'AC'}
];
const teams = [
  ['♫','Alabanza y músicos','Coordinación de voces e instrumentos','8 integrantes'],
  ['◖','Sonido','Operación y soporte de audio','4 integrantes'],
  ['▣','Cámaras y multimedia','Proyección, fotografía y transmisión','7 integrantes'],
  ['✧','Ujieres y servidores','Recepción y acompañamiento','9 integrantes'],
  ['⌂','Organización de reuniones','Preparación y coordinación de cultos','6 integrantes'],
  ['＋','Otros equipos','Próximamente podrás crear más equipos','—']
];
function showToast(message){toast.textContent=message;toast.classList.add('show');setTimeout(()=>toast.classList.remove('show'),2600)}
function heading(kicker,title,desc,button=''){return `<div class="page-heading"><div><div class="eyebrow">${kicker}</div><h1>${title}</h1><p>${desc}</p></div>${button?`<button class="primary-btn" onclick="showToast('Esta función estará disponible al conectar la base de datos')">＋ ${button}</button>`:''}</div>`}
function renderDashboard(){content.innerHTML=heading('RESUMEN GENERAL','Bienvenido a tu comunidad','Este es el estado general de la iglesia. Desde aquí podés acceder a las áreas principales.','Nueva actividad')+`
<div class="stats">
 <div class="stat-card"><div class="stat-top">Miembros registrados <span class="stat-icon">♙</span></div><div class="stat-value">148</div><div class="stat-foot"><span class="positive">+6</span> en los últimos 30 días</div></div>
 <div class="stat-card"><div class="stat-top">Equipos activos <span class="stat-icon">♧</span></div><div class="stat-value">5</div><div class="stat-foot">Áreas de servicio organizadas</div></div>
 <div class="stat-card"><div class="stat-top">Próximas actividades <span class="stat-icon">▦</span></div><div class="stat-value">4</div><div class="stat-foot">En los próximos 7 días</div></div>
 <div class="stat-card"><div class="stat-top">Solicitudes pendientes <span class="stat-icon">✓</span></div><div class="stat-value">${pending.length}</div><div class="stat-foot">Requieren revisión del administrador</div></div>
</div>
<div class="dashboard-grid"><div class="panel"><div class="panel-head"><h2>Próximas actividades</h2><button class="subtle-link" onclick="navigate('calendar')">Ver calendario →</button></div><div class="event-list">
 <div class="event"><div class="date-tile"><b>07</b><small>Dic</small></div><div class="event-info"><strong>Reunión general</strong><small>Domingo · 10:00 hs</small></div><span class="tag">Culto</span></div>
 <div class="event"><div class="date-tile"><b>09</b><small>Dic</small></div><div class="event-info"><strong>Reunión de oración</strong><small>Martes · 20:00 hs</small></div><span class="tag gold">Oración</span></div>
 <div class="event"><div class="date-tile"><b>12</b><small>Dic</small></div><div class="event-info"><strong>Encuentro de servidores</strong><small>Viernes · 20:30 hs</small></div><span class="tag">Equipos</span></div>
 <div class="event"><div class="date-tile"><b>14</b><small>Dic</small></div><div class="event-info"><strong>Reunión general</strong><small>Domingo · 10:00 hs</small></div><span class="tag">Culto</span></div>
</div></div><div class="panel"><div class="panel-head"><h2>Actividad reciente</h2><span class="tag">Esta semana</span></div><div class="activity-list">
 <div class="activity"><i class="activity-dot"></i><div><strong>Nueva solicitud de acceso</strong><small>Valentina Ruiz · Hace 2 horas</small></div></div>
 <div class="activity"><i class="activity-dot"></i><div><strong>Calendario actualizado</strong><small>Se agregó Reunión de oración · Ayer</small></div></div>
 <div class="activity"><i class="activity-dot"></i><div><strong>Nuevo miembro registrado</strong><small>Lucas Fernández · Hace 3 días</small></div></div>
 <div class="activity"><i class="activity-dot"></i><div><strong>Equipo de multimedia actualizado</strong><small>Se modificó la lista de servidores · Hace 4 días</small></div></div>
</div></div></div>
<div class="notice" style="margin-top:16px"><strong>Importante:</strong> esta es una maqueta funcional con información ficticia para probar el diseño. Los datos todavía no se guardan en una base de datos compartida ni hay cuentas reales conectadas.</div>`}
function renderMembers(){content.innerHTML=heading('COMUNIDAD','Miembros y visitas','Consultá el directorio de personas y acompañá las nuevas visitas.','Agregar persona')+`<div class="table-wrap"><table class="data-table"><thead><tr><th>Persona</th><th>Tipo / equipo</th><th>Fecha de registro</th><th>Estado</th><th></th></tr></thead><tbody>${people.map(p=>`<tr><td><div class="person"><div class="avatar">${p.initials}</div>${p.name}</div></td><td>${p.role}</td><td>${p.date}</td><td><span class="status">${p.status}</span></td><td><button class="action-link" onclick="showToast('El perfil estará disponible próximamente')">Ver perfil</button></td></tr>`).join('')}</tbody></table></div><p class="stat-foot" style="margin:13px 3px">Mostrando datos ilustrativos · El directorio real se conectará en la siguiente etapa.</p>`}
function renderTeams(){content.innerHTML=heading('SERVICIO','Equipos y servidores','Organizá responsables, integrantes y tareas de cada área.','Crear equipo')+`<div class="team-grid">${teams.map(t=>`<div class="team-card"><div class="team-symbol">${t[0]}</div><h3>${t[1]}</h3><p>${t[2]}</p><div class="team-meta"><span>${t[3]}</span><button class="action-link" onclick="showToast('La administración de equipos estará disponible próximamente')">Administrar →</button></div></div>`).join('')}</div>`}
function renderServices(){content.innerHTML=heading('ORGANIZACIÓN','Cultos y reuniones','Prepará cada encuentro y coordiná a los equipos que participan.','Organizar reunión')+`<div class="panel"><div class="panel-head"><h2>Modelo de planificación de un culto</h2><span class="tag">Plantilla inicial</span></div><div class="event-list"><div class="event"><div class="date-tile"><b>01</b><small>01</small></div><div class="event-info"><strong>Recepción y bienvenida</strong><small>Ujieres y servidores</small></div></div><div class="event"><div class="date-tile"><b>02</b><small>02</small></div><div class="event-info"><strong>Alabanza y adoración</strong><small>Alabanza · Sonido · Multimedia</small></div></div><div class="event"><div class="date-tile"><b>03</b><small>03</small></div><div class="event-info"><strong>Mensaje y ministración</strong><small>Pastores y equipo de apoyo</small></div></div><div class="event"><div class="date-tile"><b>04</b><small>04</small></div><div class="event-info"><strong>Cierre y acompañamiento</strong><small>Servidores y seguimiento de visitas</small></div></div></div></div>`}
function renderCalendar(){let days=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];let nums=Array.from({length:31},(_,i)=>i+1);content.innerHTML=heading('AGENDA','Calendario de actividades','Una vista general para organizar reuniones, cultos y eventos.','Agregar evento')+`<div class="panel"><div class="panel-head"><h2>Diciembre 2026</h2><span class="tag">Mes actual</span></div><div class="calendar-grid">${days.map(d=>`<div class="calendar-day" style="min-height:auto;background:#f8fafc;font-weight:700;border:0">${d}</div>`).join('')}${Array.from({length:1},()=>'<div></div>').join('')}${nums.map(n=>`<div class="calendar-day ${[7,9,12,14,21,24,25,31].includes(n)?'marked':''}"><b>${n}</b>${({7:'Culto',9:'Oración',12:'Servidores',14:'Culto',21:'Culto',24:'Especial',25:'Navidad',31:'Cierre'})[n]||''}</div>`).join('')}</div></div>`}
function renderNews(){content.innerHTML=heading('COMUNICACIÓN','Novedades y anuncios','Compartí información importante con toda la congregación.','Crear anuncio')+`<div class="panel"><div class="panel-head"><h2>Vista previa de un anuncio</h2><span class="tag gold">Ejemplo</span></div><div class="eyebrow">COMUNIDAD · AVISO GENERAL</div><h2 style="font:700 19px Manrope;margin:8px 0">¡Nos encontramos este domingo!</h2><p style="font-size:12px;color:var(--muted);line-height:1.7">Te esperamos para compartir un tiempo de alabanza, Palabra y comunión. Hay un lugar para vos y tu familia.</p><p style="font-size:11px;color:#526078">Domingo · 10:00 hs</p></div>`}
function renderApprovals(){content.innerHTML=heading('ACCESOS','Solicitudes de registro','Revisá quién quiere ingresar al portal de miembros y aprobá o rechazá su solicitud.','')+`<div class="notice"><strong>Flujo de acceso elegido:</strong> cada persona solicita una cuenta y un administrador debe aprobarla antes de habilitar el ingreso. En esta maqueta, las acciones son demostrativas y no crean cuentas reales.</div><div class="table-wrap"><table class="data-table"><thead><tr><th>Solicitante</th><th>Correo electrónico</th><th>Fecha</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${pending.length?pending.map((p,i)=>`<tr><td><div class="person"><div class="avatar">${p.initials}</div>${p.name}</div></td><td>${p.email}</td><td>${p.date}</td><td><span class="status pending">Pendiente</span></td><td><button class="action-link" onclick="approve(${i})">Aprobar</button> <button class="action-link" style="color:#b45e52" onclick="reject(${i})">Rechazar</button></td></tr>`).join(''):'<tr><td colspan="5"><div class="empty-state">No hay solicitudes pendientes.</div></td></tr>'}</tbody></table></div>`}
const renderers={dashboard:renderDashboard,members:renderMembers,teams:renderTeams,services:renderServices,calendar:renderCalendar,news:renderNews,approvals:renderApprovals};
function navigate(view){document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));currentPage.textContent=names[view];renderers[view]();document.getElementById('sidebar').classList.remove('open');window.scrollTo(0,0)}
function approve(i){let person=pending.splice(i,1)[0];showToast(`${person.name}: solicitud aprobada (demo)`);navigate('approvals');document.querySelector('.count').textContent=pending.length}
function reject(i){let person=pending.splice(i,1)[0];showToast(`${person.name}: solicitud rechazada (demo)`);navigate('approvals');document.querySelector('.count').textContent=pending.length}
document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.view)));
document.getElementById('menuToggle').addEventListener('click',()=>document.getElementById('sidebar').classList.toggle('open'));
const now=new Date();document.getElementById('today').textContent=new Intl.DateTimeFormat('es-AR',{weekday:'short',day:'numeric',month:'short'}).format(now);
renderDashboard();
