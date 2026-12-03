# Datos fiscales al aceptar presupuestos

- El enlace público pide solo campos faltantes; no devuelve los valores fiscales de la ficha. Si hay que corregir un valor guardado, se hace desde Clientes.
- Aprobación de oficina: consulta qué falta antes de aprobar; si ya está completo, mantiene el flujo directo.
- Se conserva la publicación inmutable. La aceptación guarda los datos nuevos en la ficha y crea, si es necesario, un único centro de servicio. Usa la dirección del presupuesto si consta; si no, la habitual del cliente y, en último lugar, la de facturación. No copia CP/localidad fiscales a una dirección de servicio distinta.
- Al convertir en trabajo, se usa el único centro de servicio activo. Si hay varios, el usuario los elige.

## Orden de despliegue

1. Aplicar `20261202153000_estimate_acceptance_fiscal.sql` (esquema, RPC y propuesta de centro; no bloquea la versión anterior de la API).
2. Desplegar la interfaz y la Edge Function `public-estimate`, manteniendo su configuración de autenticación actual. Verificar los dos flujos con datos ficticios.
3. Aplicar `20261202153001_enable_estimate_acceptance_fiscal_guard.sql`: fuerza la validación también para entradas antiguas. No se toca el estado de presupuestos ya aceptados.
