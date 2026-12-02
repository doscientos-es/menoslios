# Preparar un parte de visita desde ChatGPT

1. Dicta lo realizado o pega una nota en ChatGPT. Indica el día y la visita.
2. ChatGPT consulta las visitas abiertas disponibles. Si hay varias, elige una. La propuesta solo contiene hechos de la nota: trabajo, tiempo, materiales, incidencias y próximos pasos.
3. Abre el enlace y revisa los campos. **Añadir al borrador** incorpora el texto a tu copia local sin sobrescribir las notas que ya estaban. **Guardar parte** lo guarda en Menos Líos. No se envía al cliente, no se cierra la visita ni se alteran inventario o fichajes.

Ejemplo para probar con una visita ficticia:

> En mi visita de revisión de caldera de hoy he limpiado el filtro. He tardado 45 minutos. La junta estaba desgastada y hay que confirmar si tenemos recambio. Prepara el parte en Menos Líos para que lo revise.

El conector no recibe archivos de audio ni la transcripción sin resumir. La voz se dicta en ChatGPT; Menos Líos recibe solo la propuesta estructurada. El enlace contiene únicamente un identificador temporal y caduca a los 15 minutos. Solo funciona con la misma cuenta y empresa, y con acceso vigente a Lía para la visita. El permiso de técnicos con acceso a Lía se limita a este flujo y a sus visitas asignadas; no da acceso a herramientas de oficina. Si la conexión es anterior, vuelve a autorizarla para que ChatGPT solicite el permiso de partes.

Para probar sin datos reales: `pnpm test server/mcp/visit-report-review.test.ts server/ai/visit-report-access.test.ts` y `pnpm test:worker:mcp`. El script `scripts/check-mcp-visit-report-browser.cjs` prueba la revisión móvil con un servidor Vite local y una cuenta ficticia sin llamadas a producción.
