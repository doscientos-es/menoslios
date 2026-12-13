# Facturas de proveedores

La primera entrega añade **Contabilidad → Facturas recibidas**. Usa el directorio de proveedores existente y permite abrir el alta desde un proyecto. El borrador puede conservar los datos, el desglose de IVA y el original. La lectura con IA reutiliza el servicio de justificantes y solo se solicita mediante una acción explícita. Los campos sugeridos se revisan antes de registrar.

## Contrato económico

- El registro y sus vencimientos se crean en la misma transacción. Un registro tiene un solo apunte. Los pagos, las reversiones y las exportaciones usan sus propios datos sin crear apuntes.
- Si existe un apunte conciliado, se selecciona explícitamente. Se conservan su identificador, sus justificantes y sus imputaciones. Se comprueban fecha contable, importe, IVA, proyecto e identidad fiscal cuando consta en el apunte.
- La identidad fiscal normaliza el NIF español, conserva la serie del proveedor y compara el número completo sin distinguir mayúsculas. La unicidad del número se acota al ejercicio de emisión. La huella del original es una segunda comprobación dentro de la empresa.
- Registrar con proyecto asigna el coste al proyecto. Para repartir entre trabajos o contratos se utiliza la acción **Imputar** del apunte existente. Los informes mantienen la deducción de las imputaciones activas al calcular el resto del gasto directo.
- Cada pago puede repartirse entre varios vencimientos del mismo proveedor. Los pagos y sus reversiones bloquean la fila del proveedor durante la transacción. La reversión restaura todos los saldos aplicados por el movimiento y conserva el motivo.

## Permisos y documentos

Solo propietario y administrador pueden leer las tablas del módulo. Las escrituras pasan por RPC con comprobación de rol y plan. Storage autoriza las rutas por empresa y factura. El bucket es privado. Los objetos son inmutables y el registro comprueba que exista el original referenciado. Se admiten PDF, JPEG, PNG y WebP de hasta 6 MiB. El adaptador de navegador comprueba la firma del tipo y calcula la huella SHA‑256. Los borradores descartados conservan su trazabilidad y los originales dejan de ser accesibles en la interfaz.

## Exportación

El ZIP mensual contiene CSV de facturas recibidas, desglose de IVA, otros gastos, aplicaciones de pagos y originales privados. El manifiesto incluye la versión de formato y la fecha de corte. Una sola consulta obtiene los datos; los originales se descargan después. El CSV de otros gastos omite todos los apuntes vinculados a facturas. Los pagos con varias aplicaciones comparten identificador. Se limita la descarga a 250 facturas y 96 MiB de originales por periodo.

## Alcance pendiente

El registro admite facturas ordinarias en EUR con tipos de IVA 4 %, 10 % o 21 % y deducción completa. Antes de activar el flujo en producción queda por cubrir el tratamiento de abonos y rectificativas. También quedan pendientes retenciones, recargo, ISP y otros regímenes, deducción parcial, anticipos, créditos y devoluciones, y el circuito completo de fiscalidad y exportación con gestoría.

El OCR actual es una lectura interactiva de justificantes. Quedan pendientes la cola persistente, confianza por campo y documento, y el reconocimiento avanzado de líneas e impuestos. El ZIP inicial cubre compras y otros gastos; la exportación de emitidas sigue disponible en Contabilidad. El historial de lotes, la conciliación avanzada con inventario y los avisos de vencimiento pueden añadirse sobre las entidades existentes.

## Verificación

```sh
pnpm test:migrations src/shared/domain/supplier-invoices-migration.test.ts
pnpm exec vitest run src/features/ledger/ui/ledger-tabs.test.ts
pnpm quality
pnpm build
```

La prueba de migración usa PostgreSQL en memoria con usuarios, empresas y documentos ficticios. La comprobación de dos sesiones simultáneas y la validación de Storage con el runtime completo requieren un entorno de pruebas autorizado. La migración se entrega para revisión junto al código.
