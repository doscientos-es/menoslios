# Flujo operativo y límites

Este archivo conserva solo decisiones que no se pueden inferir de la interfaz o del
código. Para el uso actual, consulta la [guía de uso](../GUIA_DE_USO.md); para revisar
un cambio, inspecciona el código y las migraciones vigentes. La presencia de una
migración no confirma que esté aplicada en producción.

## Decisiones de producto pendientes

- **Conformidad del cliente:** decidir si la firma manuscrita es obligatoria o si se
  permite registrar un motivo de ausencia. Si se implementa, debe quedar claro que
  registra conformidad asociada al parte, no una firma electrónica cualificada.
- **Tareas no realizadas:** distinguir entre no hecha, no aplicable y no registrada
  cuando el parte requiera esa diferencia.
- **Evidencias sensibles:** definir acceso y retención para firmas, documentos en papel
  y ubicaciones puntuales antes de habilitarlos de forma general.
- **Avisos de cierre:** decidir si el aviso a administración será solo dentro de la
  aplicación o también por correo.

## Recorridos principales

- [Presupuestos y conversión](../src/features/estimates/ui/estimate-contract-conversion.tsx)
- [Planificación y revisión de partes](../src/features/work-orders/ui/work-orders-page.tsx)
- [Mi jornada](../src/features/visits/ui/my-day-page.tsx)
- [Facturación de visitas](../src/features/invoices/ui/visit-billing-reviews.tsx)

Estos enlaces apuntan a la implementación actual. Para saber si una capacidad está
disponible en un entorno concreto, verifica además su despliegue, configuración y
migraciones aplicadas.
