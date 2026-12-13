# Activar el envío de altas de Menos Líos a Backoffice

El cron existente `menoslios-crm` solo intenta el envío cuando hay un evento listo. El activador usa sus propias credenciales y no modifica otros cron, facturación, recordatorios, ni notificaciones de vacaciones.

## Configuración por entorno

| Dónde                      | Nombre                      | Contenido                                                                                                                     |
| -------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Edge Function              | `MENOSLIOS_CRM_ENDPOINT`    | URL HTTPS exacta del webhook de Backoffice de ese entorno. En producción: `https://app.doscientos.es/api/webhooks/menoslios`. |
| Edge Function y Backoffice | `MENOSLIOS_CRM_SECRET`      | Secreto ya compartido por _ese_ emisor y receptor. No lo cambies para activar el cron.                                        |
| Edge Function              | `MENOSLIOS_CRM_CRON_SECRET` | Token nuevo, exclusivo de este cron: 32 bytes aleatorios en hexadecimal minúsculo (64 caracteres).                            |
| Vault                      | `menoslios_crm_cron_secret` | El mismo token nuevo.                                                                                                         |
| Vault                      | `menoslios_crm_project_url` | URL canónica `https://<project-ref>.supabase.co` del mismo proyecto que ejecuta el cron y aloja la función.                   |

La credencial del cron no se envía a Backoffice. El gateway de `menoslios-crm` conserva `verify_jwt=false`; el worker autentica la cabecera `x-cron-secret` en tiempo constante con el token dedicado. El despachador no usa `cron_secret` ni `abaco_project_url` de Vault y no hay fallback al `CRON_SECRET` de otras funciones.

## Orden de activación

1. Confirma la referencia del proyecto, el webhook receptor y los efectos sobre la cola. Comprueba la presencia de `MENOSLIOS_CRM_SECRET` tanto en Edge como en el entorno de ejecución de Backoffice y que ambos usen el mismo secreto. Si falta en el receptor, provisiona el secreto compartido mediante el gestor autorizado de ambos servicios y verifica el despliegue de Backoffice antes de activar el cron. Para procesar reservas futuras, comprueba además la agenda de Backoffice y `MENOSLIOS_CALENDAR_SUBJECT`. Comprueba que no hay entradas ya configuradas con los dos nombres dedicados en Vault. Las entradas existentes requieren revisión explícita, no se sobreescriben.
2. Aplica la nueva migración por el procedimiento normal del proyecto. No se toca la programación existente; sin la pareja de claves dedicadas, el cron no despacha.
3. Genera el token sin mostrarlo en pantalla. Con la CLI oficial usa un archivo local temporal de permisos privados que contenga solo `MENOSLIOS_CRM_CRON_SECRET`; usa `supabase secrets set --remote=<project-ref> --env-file <archivo-privado>` (Supabase CLI v3). Despliega **solo** `menoslios-crm` desde el commit aprobado: `supabase functions deploy menoslios-crm --remote=<project-ref> --no-verify-jwt`, según `supabase/config.toml`.
4. Para habilitar el cron, añade las dos entradas de Vault en **una sola transacción** mediante la operación `vault.create_secret(secret, name)`. Si automatizas con `supabase db query`, pasa el SQL mediante un **archivo temporal privado** (`--file`), incluye una guarda para abortar si ya existe alguno de los nombres y evita enviar el token en argumentos de shell, historial, logs o chat. No guardes ese archivo en el repo. Elimina los archivos temporales al terminar y no imprimas los secretos ni los copies desde otro entorno.
5. Comprueba el descenso de pendientes y el incremento de entregados con recuentos en `app_private.menoslios_crm_outbox`. No hagas un POST de prueba con un evento real. La visita a un endpoint no demuestra entrega. Si hay fallos, mira los estados HTTP y reintentos sin extraer contactos ni payloads.

Para pausar solo esta integración, desactiva el job llamado exactamente `menoslios-crm`, sin tocar las otras programaciones ni las credenciales globales. La cola se conserva.
