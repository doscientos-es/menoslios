# Menos Líos y Backoffice: altas independientes

Las altas de Menos Líos se consultan en su propio superadmin. No se envían automáticamente a Backoffice. El registro, el pago y la puesta en marcha de la empresa siguen en Menos Líos.

## Retirada de la conexión anterior

- La migración `20261213223422_retire_menoslios_crm_sender.sql` desactiva únicamente el cron `menoslios-crm`, retira los disparadores de la cola de CRM y deja sin efectos los RPC de envío. No cambia otros cron, facturación, notificaciones ni el flujo de alta.
- Las filas pendientes o entregadas de `app_private.menoslios_crm_outbox` se conservan como histórico privado. No se vuelven a poner en cola ni se reenvían.
- La Edge Function `menoslios-crm` ya no pertenece al código ni a la configuración de despliegue. Si queda una versión publicada, verifica que esté retirada del proyecto de Menos Líos. Quitar el código del repositorio no elimina un despliegue anterior.
- Después de aplicar la migración, comprueba solo el estado del cron, los permisos de los RPC y los totales históricos. No llames al webhook ni uses altas reales como prueba.
