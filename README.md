# Microbiología UCIN · Notificación de cultivos

Página para capturar cultivos positivos y enviar la notificación por correo a los médicos seleccionados.

- **Página:** https://soorozco.github.io/microbiologia/
- **Base de datos:** Supabase (tablas `micro_registros`, `micro_destinatarios`, `micro_bitacora`, `micro_usuarios`).
- **Correo:** Edge Function `micro-notificar` (`supabase/functions/micro-notificar`), envía por Gmail SMTP.
- Este repositorio **no** contiene datos de pacientes.

## Acceso
Solo entran cuentas de Supabase Auth cuyo correo esté en la tabla `micro_usuarios`.
Para dar acceso: Authentication → Users → *Add user* (correo + contraseña) y agregar ese correo, en minúsculas, a `micro_usuarios`.

## Correo de envío
En Supabase → Edge Functions → Secrets:
- `GMAIL_USER`: la cuenta de Gmail que envía.
- `GMAIL_APP_PASSWORD`: contraseña de aplicación de esa cuenta (myaccount.google.com/apppasswords, requiere verificación en dos pasos).
- `REMITENTE` (opcional): nombre que aparece como remitente. Por defecto "Microbiología UCIN".
