# Jesús el Deseado de las Naciones — plataforma PWA

## Qué es esta versión
Prototipo web adaptable y preparado como PWA (Progressive Web App). Se puede instalar desde un enlace en iOS y Android, sin publicarlo en App Store o Google Play. También se puede abrir desde computadoras.

## Instalación en dispositivos
**Primero hay que publicarlo en un hosting con HTTPS.** Abrir `index.html` directamente desde un archivo no habilita la instalación PWA.

- **iPhone:** abrir el enlace en Safari → botón Compartir → “Agregar a pantalla de inicio”.
- **Android:** abrir el enlace en Chrome → menú ⋮ → “Instalar aplicación” o “Agregar a pantalla principal”.
- **Computadora:** abrir el enlace en Chrome o Edge → icono Instalar de la barra de direcciones o menú del navegador.

## Probar localmente
Desde esta carpeta, iniciar un servidor local (por ejemplo, con VS Code y la extensión Live Server) y abrir la URL local. Para probar instalación en teléfonos, el sitio debe estar publicado con HTTPS.

## Configuración de Supabase
- `supabase-config.js` contiene la URL del proyecto y la clave publicable usada por el frontend.
- La clave publishable/anon es pública por diseño. Nunca colocar `service_role`, contraseñas ni secretos en este archivo.
- La autenticación usa correo y contraseña de Supabase Auth. El acceso a perfiles, miembros y equipos sigue sujeto a RLS y a las validaciones de las funciones RPC existentes.
- La aplicación importa `@supabase/supabase-js` v2 desde esm.sh; se requiere conexión a internet para cargar ese módulo.
- Abrir el proyecto desde un servidor HTTPS (o localhost) para que el service worker y la PWA funcionen.
- Para GitHub Pages en este repositorio, publicar desde la rama `integrar-supabase`; el manifest, los iconos y el service worker usan rutas relativas al subdirectorio del proyecto.
- Antes de enviar invitaciones desde la URL publicada, configurar esa URL de GitHub Pages como URL de sitio y permitirla en los Redirect URLs de Supabase Auth. El flujo de invitación usa la URL de sitio configurada en Supabase Auth.

## Alcance de esta etapa
- Inicio de sesión, verificación del perfil activo y roles `super_admin`, `admin`, `lider` y `servidor`.
- Miembros y equipos integrados con las tablas, vistas y funciones RPC existentes en Supabase.
- Gestión de usuarios y accesos exclusiva para `super_admin`, a través de la Edge Function `admin-user-management`; las invitaciones se envían solo tras confirmación explícita.
- Los enlaces de invitación usan la URL de sitio configurada en Supabase Auth y permiten establecer una contraseña al aceptarlos.
- La recuperación de contraseña envía un enlace que regresa a la URL publicada de GitHub Pages y reutiliza el formulario de establecimiento de contraseña.
- Calendario y actividades se consulta desde `public.eventos`; la lectura respeta RLS y las escrituras administrativas usan exclusivamente `crear_evento`, `editar_evento` y `cancelar_evento`.
- Planificación de cultos integra eventos, planes por equipo y tareas mediante las tablas y funciones RPC existentes; la lectura y las operaciones respetan RLS y los permisos validados por Supabase.
- Comunicaciones permite consultar publicaciones y borradores autorizados, filtrar generales, de equipo, importantes y archivadas, y crear, publicar, editar y archivar mediante las RPC existentes.
- Solicitudes internas permite crear, consultar y seguir necesidades organizativas con comentarios y gestión por equipo. Las solicitudes personales y pastorales se muestran en un circuito separado, limitado a quien las creó y al destinatario seleccionado; únicamente `super_admin` configura los destinatarios habilitados.
- El Centro de notificaciones consulta las notificaciones propias con RLS, cuenta las no leídas, permite marcarlas mediante RPC, navega solo a módulos permitidos y escucha cambios mediante Supabase Realtime. Los avisos pastorales se presentan de forma genérica.
- Las escrituras de comunicaciones y solicitudes usan las RPC existentes; las lecturas respetan RLS. El frontend no crea tablas, políticas ni datos de ejemplo.
- El service worker almacena solo recursos del shell; no guarda respuestas de Supabase ni datos autenticados.

## Próximas etapas
1. Probar en el proyecto desplegado un inicio de sesión por cada rol.
2. Confirmar con datos reales que las políticas RLS y los RPC permiten las operaciones esperadas en comunicaciones y solicitudes.
3. Revisar los flujos privados pastorales con perfiles solicitantes y destinatarios habilitados.
