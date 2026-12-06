# Jesús el Deseado de las Naciones — prototipo PWA

## Qué es esta versión
Prototipo web adaptable y preparado como PWA (Progressive Web App). Se puede instalar desde un enlace en iOS y Android, sin publicarlo en App Store o Google Play. También se puede abrir desde computadoras.

## Instalación en dispositivos
**Primero hay que publicarlo en un hosting con HTTPS.** Abrir `index.html` directamente desde un archivo no habilita la instalación PWA.

- **iPhone:** abrir el enlace en Safari → botón Compartir → “Agregar a pantalla de inicio”.
- **Android:** abrir el enlace en Chrome → menú ⋮ → “Instalar aplicación” o “Agregar a pantalla principal”.
- **Computadora:** abrir el enlace en Chrome o Edge → icono Instalar de la barra de direcciones o menú del navegador.

## Probar localmente
Desde esta carpeta, iniciar un servidor local (por ejemplo, con VS Code y la extensión Live Server) y abrir la URL local. Para probar instalación en teléfonos, el sitio debe estar publicado con HTTPS.

## Alcance y límites
- Incluye navegación de demostración por panel, miembros, equipos, cultos, calendario, comunicaciones y solicitudes.
- Incluye manifest, iconos y service worker para instalación y caché básica de la interfaz.
- Los datos siguen siendo ficticios y locales al prototipo. No hay cuentas reales, base de datos compartida, aprobación efectiva, permisos, sincronización ni notificaciones push.
- No cargar datos personales reales hasta implementar autenticación, base de datos y reglas de seguridad.

## Próximas etapas
1. Publicar el prototipo bajo HTTPS.
2. Crear proyecto Supabase y modelo de datos.
3. Implementar autenticación y aprobación de solicitudes.
4. Configurar roles y permisos por área.
5. Implementar notificaciones y pruebas en iOS/Android.
