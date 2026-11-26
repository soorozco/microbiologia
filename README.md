# Microbiología UCIN · Notificación de cultivos

Página para capturar cultivos positivos y enviar la notificación por correo a los médicos seleccionados.

- **Página:** https://soorozco.github.io/microbiologia/
- **Datos y correos:** una hoja de Google privada + Apps Script (`apps-script/Code.gs`). Este repositorio **no** contiene datos de pacientes.

## Instalación (una sola vez)

1. Crea una hoja de Google llamada *Microbiología UCIN – Cultivos*.
2. **Archivo → Importar → Subir** el CSV con los registros previos → *Reemplazar hoja actual*. Renombra la pestaña a `Registros`.
3. **Extensiones → Apps Script**: pega `apps-script/Code.gs` y cambia `CLAVE` por una propia.
4. Ejecuta la función `autorizar` y acepta los permisos.
5. **Implementar → Nueva implementación → Aplicación web** · Ejecutar como: *Yo* · Acceso: *Cualquier usuario*.
6. Copia la URL `/exec` y pégala en `config.js` (o en la pestaña *Ajustes* de la página) junto con la clave.

Los correos salen de la cuenta de Gmail que implementa el script (límite aprox. 100 destinatarios por día en cuentas gratuitas).
