# Facturación ordinaria de las cuotas de Menos Líos

Las nuevas cuotas pueden tener numeración y datos propios de Menos Líos, sin
llamar al emisor fiscal de Backoffice. La serie **ML-ORD** se reserva para este
circuito. Las facturas en **ML-SUS** y todas las reservas históricas conservan
su circuito y sus enlaces. No se vuelve a facturar el histórico.

- El primer cobro, reintento o renovación toma la ficha fiscal de la empresa y
  guarda emisor y destinatario al reservar la operación. Ese documento no
  cambia si después se edita alguna de las fichas.
- Solo se numera un cobro asentado con éxito, no una vuelta del navegador ni un
  intento rechazado. La numeración correlativa es anual en hora de Madrid. El
  número, la fecha y la publicación se asignan juntos en una transacción.
- Los administradores de la empresa tienen el PDF autenticado en **Ajustes →
  Plan y facturación → Pagos**. Superadmin puede descargar el PDF en el detalle
  y el libro CSV o los PDF agrupados por fecha **de emisión** en **Facturas de suscripción**.
- El CSV contiene solo las facturas ordinarias emitidas aquí; no sustituye los
  PDF ni envía nada a gestoría. Las descargas no requieren firma del PDF ni
  mandan registros ni datos a AEAT, Backoffice, Cal.com o un servicio de correo.
- Alcance de esta versión: los cobros y tipos impositivos ya habilitados por el
  circuito de suscripción (EUR, IVA al 21 %, dirección admitida). Las ubicaciones
  fuera de ese alcance siguen bloqueadas antes de cobrar. No se habilitan
  rectificativas ni envío por email; acordar su procedimiento antes de abrir
  al público. Esta función no crea facturas por pagos de prueba.

## Antes del primer cobro real

1. Confirmar con la asesoría la procedencia del circuito independiente para el
   emisor, su fecha de inicio, el modo de entrega de la factura al cliente y
   el procedimiento de rectificación. La exportación trimestral es para
   entregar a gestoría copias de facturas ya expedidas, no para retrasar la
   expedición. Esta emisión ordinaria no implementa la modalidad **NO VERI\*FACTU**
   del reglamento SIF.
2. Aplicar la migración y publicar juntos el frontend y los tres Edge Functions
   `billing`, `billing-renew`, `subscription-invoices`. Verificar que el
   cron actual de facturación pueda invocar el último, sin alterar el circuito
   de las facturas históricas.
3. Guardar el emisor fiscal verificado en Superadmin; usar **ML-ORD** como serie
   ordinaria, después de confirmar que no se usa en otro sistema. Bajo revisión
   operacional, habilitar `ordinary_enabled` en la fila singleton de
   `app_private.platform_invoice_issuer`, que se instala en `false`.
4. Mantener `MENOSLIOS_ONBOARDING_PAYMENTS_LIVE` deshabilitado hasta verificar
   TPV de producción, autorización MIT, agenda e integración. Probar primero con
   un comercio aislado sin tocar los secretos ni el webhook de cobros reales.
   Acordar fecha con Pol; no se activa automáticamente por calendario.

Si se deshabilitan futuras reservas ordinarias, las ya etiquetadas no pasan a
Backoffice. Detener los cobros antes de cambiar de modo y mantener disponible el
acceso al histórico. No reiniciar contadores ni eliminar instantáneas emitidas.
