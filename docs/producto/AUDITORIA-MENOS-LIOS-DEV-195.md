# Menos Líos: 20 mejoras para vender, ejecutar y cobrar con confianza

13 de diciembre de 2026 · [DEV-195](https://doscientos.atlassian.net/browse/DEV-195) · Base `12f8fd67` de `menoslios/main` (v0.0.129). Auditoría y propuesta, no implementación.

## Decisión comercial

**Haría demostraciones guiadas con datos ficticios ya. No ampliaría la venta autónoma del circuito de cobro hasta cerrar las contradicciones de dinero, fechas y respuesta del cliente.** Para vender planificación de equipos añadiría la prueba de alcance del calendario. No hace falta acabar veinte proyectos antes de aprender del primer piloto.

La demostración que importa: una instaladora presupuesta una reparación, el cliente pide un cambio y acepta la nueva versión desde el móvil, el técnico entrega el parte y oficina prepara la factura sin volver a escribir nada. El dueño entra al día siguiente y sabe **a quién llamar, cuánto queda y qué trabajo se quedó sin facturar**. Si hace falta que alguien explique qué significa un número, la demo ha encontrado una tarea pendiente.

El [plan comercial](PLAN_COMERCIAL.md) sitúa el primer valor en enviar un presupuesto. Hoy la guía empieza por clientes, equipo y visita. A la vez, el producto ya tiene piezas difíciles de conseguir: publicación de documentos, plazos, revisión por versión de parte, cobros parciales y colas locales. **Conservaría esas piezas. Cambiaría las decisiones que conectan unas con otras.**

### Cómo leer el diagnóstico

- **R**: resultado reproducido localmente con datos inventados. Se especifica qué parte se ejecutó. **C**: comportamiento visible en código, sin afirmar incidencia en producción. **H**: riesgo o hipótesis de producto con una prueba para decidir si merece inversión.
- **P0**: corregir o demostrar que el riesgo está controlado antes de vender ese flujo sin supervisión. **P1**: prioridad de piloto porque afecta a conversión, dinero o trabajo diario. **P2**: invertir según uso o medición. El orden dentro de cada grupo es una recomendación, no una frecuencia observada.
- **S**: cambio localizado; **M**: coordinar pantallas, consultas o estados; **L**: contrato de datos, persistencia o varias disciplinas. No son plazos. Las rutas de evidencia parten de la raíz de la app; las líneas corresponden a la versión auditada.

### Mapa para decidir en dos minutos

- **P0 · Confianza:** 01 cobros coherentes (M), 02 transferencia correcta (M), 03 alcance de agenda (S), 04 día comercial (M), 05 cambios solicitados (M), 06 guardado íntegro (L; verificar primero).
- **P1 · Oficina:** 07 inicio que distingue ventas de deuda (M), 08 salto al parte exacto (M), 09 visita a borrador sin duplicar (L), 10 cola global de facturación (L).
- **P1 · Venta y navegación:** 11 primer valor (M), 12 creación sin suposiciones (M), 13 recuperación de borrador (M), 14 seguimiento accionable (M), 15 firma móvil (M), 16 volver sin perder contexto (M).
- **P1 · Campo:** 17 entrega comprobable (M). **P2 · Diferenciación y escala:** 18 excepciones de servicio (L), 19 autoservicio del cliente (M), 20 carga proporcional (L; medir desde el principio).

**Si solo cabe una entrega:** corregir 01, dejar de pedir transferencias sin saldo comprobado en 02 y hacer que el enlace de 08 aterrice en el parte. Mostrarlo con una factura parcialmente pagada y dos visitas del mismo cliente. Esto no elimina los demás requisitos P0.

## P0: evitar decisiones equivocadas

### 01. Que «Vencidas» contenga solo facturas que aún se pueden cobrar

**R · M · Oficina y propietario.** Una persona puede usar la lista de vencidas para reclamar a quien ya pagó. No he observado un recordatorio enviado. El fallo está en a quién selecciona la consulta, no necesariamente en el importe del indicador.

**Evidencia.** `supabase/migrations/20261027144323_invoice_delivery_and_settlement_states.sql:52-54` restringe el estado documental a `issued`. `src/shared/store/supabase-mappers.ts:402-405` deriva el estado visible a partir de importe cobrado y correo aceptado. Pero `src/features/invoices/infrastructure/invoice-list-repository.ts:24-55` filtra por el estado físico antes del mapeo. Afecta a listado, recuento, selección para CSV y total filtrado. El agregado de cartera sí descarta saldos cero al sumar (líneas 140-167).

**Reproducción.** En PGlite, con la restricción anterior y los predicados capturados de `countInvoices`, fijar hoy en 13/12/2026. Tres facturas de 100 €: A venció el día 10 y se cobró íntegra; B venció el 10, se cobraron 40 € y el correo fue aceptado; C vence el 20, sin envío ni cobro. Todas tienen `status = issued`.

- Vencidas: salen A y B; debe salir B, **60 €**. Pendientes: salen A, B y C; deben salir B y C, **160 €**.
- Cobradas y enviadas devuelven vacío; deberían devolver A y B respectivamente si se conserva el filtro exclusivo actual. Emitidas da las tres; si significa «solo emitida», debe quedar C. Si significa todas, quitar la opción duplicada.

**Cambio.** Separar emisión, entrega y saldo. Definir una proyección de lectura en PostgreSQL con saldo no negativo, vencimiento relativo al día de negocio y estado derivado equivalente al mapeador. Filtrar antes de paginar, con los permisos actuales, y compartir la selección entre pantalla, exportación y recuentos. No volver a almacenar `paid` en la columna documental ni filtrar solo la página que llegó. Diferenciar «correo aceptado» de «leída».

**Aceptación y prueba.** Convertir A/B/C en prueba de integración. En `src/features/invoices/infrastructure/invoice-list-repository.test.ts:55` se exige la llamada `neq('status', 'paid')`: sustituir esa expectativa de implementación por conjuntos de identificadores y saldos. Añadir vencimiento hoy, saldo cero, abono parcial, dos páginas, cliente y periodo, exportación y actualización tras el último cobro. Objetivo: cero diferencias entre superficies con el mismo filtro y momento de lectura.

### 02. No confundir el primer plazo pactado con el importe que toca transferir

**C · M · Cliente final.** Quien vuelve a abrir un presupuesto aceptado puede ver instrucciones de pago aunque el primer plazo no se haya emitido, ya esté pagado o sea una cuota de otro tipo. Es un riesgo de transferencia equivocada, no evidencia de un doble cobro.

**Evidencia.** `src/features/estimates/ui/public-estimate-page.tsx:184-186,344-365` toma el primer elemento de `milestoneAmounts` y muestra la transferencia al existir aceptación y cuenta bancaria. `supabase/functions/public-estimate/index.ts:316-346` no aporta ahí un saldo de factura actualizado. `supabase/migrations/20261207132502_automatic_acceptance_invoices.sql:41-77` excluye contratos, distingue emisión automática de borrador y contempla plazos sin importe. El orden no determina qué hay que pagar.

**Cambio.** Como contención, sustituir la instrucción por «Presupuesto aceptado. Consulta la factura para pagar» cuando no haya deuda verificable. Después, resolver en servidor la factura asociada y autorizada, estado, referencia y saldo según 01. Si hay varias, listar cada vencimiento; no sumar automáticamente ni abrir otros documentos por asociación implícita. Conservar el documento aceptado sin modificarlo. El estado de cobro es información viva, fuera del PDF contractual.

**Aceptación y prueba.** Presupuesto de 1.000 €, primer plazo 300 €, cobro registrado 120 €: mostrar 180 € y la referencia correcta; después de completar el pago, «Cobrado», sin copiar importe ni ordenar transferencia. Probar contrato, primer plazo cero, emisión manual, varias facturas, saldo no disponible y recarga. No inferir pago de copiar un dato o abrir el banco. Medir consultas de clientes por importe o referencia incorrectos.

### 03. No mover el trabajo de otro técnico desde una agenda filtrada

**R · S para contener · Planificación.** Si filtro por Ana, espero que lo que arrastro sea de Ana. Para una operación colectiva tengo que ver a quién más afecta antes de confirmar.

**Evidencia.** `src/features/visits/ui/agenda-page.tsx:211-213,231-251,412-435` agrupa el conjunto completo y mantiene cada grupo con alguna coincidencia. El movimiento prepara los identificadores del grupo entero. Prueba local con `groupVisitsByContractDay` de `src/features/visits/ui/visit-calendar-groups.ts`: mismo contrato y día, visitas A y B de distintos técnicos; filtro visible `[A]`, grupo resultante `[A, B]`. No se arrastró en navegador ni se escribió una visita.

**Cambio.** Separar miembros visibles y alcance de la operación. Bloquear el arrastre colectivo en grupos parciales; mostrar «1 de 2 trabajos · Ver contrato completo». Tras abrir el grupo completo, presentar personas, horarios anteriores y nuevos, conflictos y acción «Mover los 2 trabajos». Para mover uno, usar el flujo individual autorizado. No enviar un subconjunto a `replan_contract_day`: `supabase/migrations/20261119175634_move_contract_day.sql:43-74` comprueba que esté el día completo y que las revisiones coincidan.

**Aceptación y prueba.** Repetir con técnico, equipo, búsqueda y sin filtro; probar arrastre y alternativa por teclado. En vista parcial no debe salir ninguna petición de cambio colectivo. Al cambiar B en otra pestaña se actualiza la vista y se pide nueva confirmación; cancelar no altera horarios. Medir rectificaciones inmediatamente posteriores a un movimiento.

### 04. Una sola fecha de negocio para caducidad y vencimientos

**R · M · Venta, cliente y administración.** A las 00:30 del 16 de julio en Madrid, una oferta válida hasta el 15 ya figura pasada en oficina, mientras el portal aún la considera vigente.

**Evidencia.** Se probó `2026-07-15T22:30:00Z` con `todayInMadrid` de `src/shared/lib/date-range.ts:17-21` y `matchesEstimateFollowUp` de `src/features/estimates/domain/estimate-follow-up.ts:17-28`: fecha pasada, sí. La comparación UTC de `src/features/estimates/ui/public-estimate-page.tsx:184` da no. `supabase/functions/public-estimate/index.ts:180,202` también usa UTC. En `src/features/dashboard/ui/dashboard-page.tsx:66-73,321` el resumen de vencidas y su fila tampoco usan el mismo reloj. No se intentó firmar fuera de plazo.

**Cambio.** Acordar que «válido hasta» incluye el día completo de la empresa; para el mercado inicial, Madrid salvo configuración explícita. Servidor decide con una fecha civil y devuelve vigencia y motivo; cliente reutiliza esa semántica. Revisar asimismo `current_date` en emisión y vencimiento, sin desplazar fechas históricas. Mantener la zona del centro para la hora de una visita: es un problema distinto.

**Aceptación y prueba.** Reloj inyectado en listado, portal, función y operación SQL. Probar último minuto, primer minuto siguiente, verano, invierno, cambios de hora y navegador en otra zona. Una pestaña abierta al cruzar medianoche debe refrescar al recuperar foco y revalidar al responder. No convertir fechas sin hora a instantes UTC para comparar días. Objetivo: cero decisiones divergentes.

### 05. Que «He pedido cambios» sea un estado, no un aviso de una sola pantalla

**C · M · Cliente y comercial.** El texto asegura que la empresa revisará la petición antes de poder responder. La pantalla sigue ofreciendo acciones incompatibles con ese mensaje. Recargar puede borrar la única pista de que el cliente ya hizo su parte.

**Evidencia.** `supabase/functions/public-estimate/index.ts:176-198,339-346` incluye `changeRequest: received` en la respuesta a solicitar cambios, no por defecto en la lectura. `src/features/estimates/ui/public-estimate-page.tsx:157-160,217-232,276-302` muestra el aviso y construye los botones por separado. Esto acredita la contradicción de interfaz, no que el servidor admita una firma indebida.

**Cambio.** Hacer que consultar y actuar devuelvan el mismo estado por versión publicada: pendiente de respuesta, en revisión, sustituida, aceptada, rechazada o caducada. Devolver acciones posibles según decisión de negocio. Recomiendo pausar firma y rechazo mientras se revisa; si se permite retirar la petición, ofrecerlo expresamente. En oficina destacar «Responder cambio», no «Recordar firma». Conservar los reintentos de la misma operación.

**Aceptación y prueba.** Solicitar, perder respuesta, reintentar, recargar y abrir en otro dispositivo: una petición, estado consistente y sin mensajes internos. Resolver sin cambios o publicar otra versión debe indicar cuál se puede firmar. Probar dos pestañas, petición y firma simultáneas y caducidad durante la revisión. Medir intentos repetidos por solicitud y tiempo hasta respuesta de oficina.

### 06. Guardar el presupuesto entero o mantener intacta la versión anterior

**H · L · Oficina.** El riesgo más caro de persistencia no es ver un error: es ver el error y que al volver haya desaparecido una partida o cambiado solo la cabecera. Primero intentar reproducirlo; no propongo reescribir el almacén completo por intuición.

**Evidencia.** `src/features/estimates/application/estimate-actions.ts:28-52` compone el documento y el siguiente número localmente. `src/shared/store/supabase-repository.ts:145-209` valida, calcula diferencias, elimina hijos, cambia ajustes y escribe cabecera, plazos y líneas en llamadas separadas. El orden respeta relaciones; por sí solo no demuestra una transacción común ni una pérdida real. Verificar reglas de numeración existentes antes de moverlas.

**Cambio.** En entorno aislado, provocar fallo tras borrar una línea y antes de escribir la sustituta; releer desde una sesión limpia. Si persiste una mezcla, encapsular el guardado de un presupuesto en una operación transaccional con revisión esperada e identificador de operación. Repetir la misma petición devuelve el mismo resultado. Un conflicto conserva la copia local y ofrece comparar. Reutilizar numeración del servidor y restricciones de hitos ya facturados. No mezclar en la transacción otros cambios de empresa.

**Aceptación y prueba.** Crear, editar y quitar líneas y plazos con error intermedio, dos editores y respuesta perdida tras confirmar. Relectura siempre igual a una versión completa, sin doble alta. «Guardado» solo tras confirmación. Si una protección existente ya garantiza todo esto, añadir la prueba y cerrar sin migrar. Medir recuperaciones fallidas y documentos cuya suma no cuadra.

## P1: que la oficina convierta trabajo en dinero

### 07. Un inicio que responda «¿qué hago ahora?» y no duplique la deuda

**C · M · Propietario.** En un presupuesto aceptado de 1.000 € con factura de 300 € y 100 € cobrados e imputados al presupuesto, restan 900 € del acuerdo y 200 € de esa factura. **No hay 1.100 € que reclamar.** Si la única factura cubre 300 €, quedan 700 € aún no emitidos en este ejemplo. No aplicar esa resta a cuotas periódicas o extras sin relación comprobada.

**Evidencia.** `src/features/dashboard/ui/dashboard-page.tsx:66-87,234-251,307-321` calcula «Pendiente de cobro» desde acuerdos y apuntes, y «por cobrar» desde facturas. `src/features/dashboard/ui/office-today-panel.tsx:29-79,88-154` ofrece seis destinos con explicaciones. El bloque de recientes toma los primeros cinco sin ordenar por fecha (líneas 369-405 del panel principal); la carga de `src/shared/store/supabase-repository.ts:31-54` ordena por identificador.

**Cambio.** Arriba, vencido y saldo facturado, con «de los cuales» si uno contiene al otro. Debajo, tres tareas por urgencia y antigüedad, cada una con importe o cantidad, razón corta y acción. Mover previsión comercial a su propia sección. No sumar periodicidades incompatibles. Mantener personalización y enlaces actuales. Ordenar recientes por creación con desempate estable, no por orden accidental de hidratación.

**Aceptación y prueba.** Con el ejemplo anterior, identificar en cinco segundos qué dinero se puede reclamar y abrir exactamente esas facturas. Probar visibilidad por rol, importes parciales, inicio vacío, datos en actualización y seis presupuestos con identificadores desordenados tras recarga. Medir aciertos al preguntar «¿cuánto te deben ya?» y tiempo hasta primera acción útil.

### 08. De «parte pendiente» al parte exacto y de vuelta a facturar

**C · M · Administración.** Desde una visita ya identificada se obliga a redescubrir el parte entre los de otros clientes. Con varias visitas al mismo centro, no basta con filtrar por nombre.

**Evidencia.** `src/features/invoices/ui/visit-billing-reviews.tsx:104-128` envía a `/trabajos` con `tab: revision`. `supabase/migrations/20261112080442_closed_report_review_inbox.sql:18-40,47-63` devuelve versión y visita, pagina y registra la revisión por versión. El dato que importa es la versión cerrada, no la posición de la fila.

**Cambio.** Enlace «Revisar parte» con visita y versión cuando esté disponible. Validar parámetros de ruta y resolver directamente el detalle aunque esté en la página 4. Si falta parte, ofrecer «Ver visita», no un enlace a una bandeja que no lo contiene. Tras revisar, invalidar parte, cola de visitas, trabajos e inicio afectados; volver a la fila y ofrecer «Incluida» o «Facturar aparte». Respetar origen, filtros y foco según 16.

**Aceptación y prueba.** Preparar 45 versiones pendientes, dos del mismo cliente. Una activación abre la correcta sin buscar. Si alguien ya la revisó, mostrarlo y continuar; si se cerró una versión nueva, no heredar revisión sin confirmación. Probar enlace directo, vuelta y sin permisos. Medir tiempo entre pulsar «Revisar» y decidir cobertura, y búsquedas repetidas.

### 09. De visita aparte a borrador sin doble facturación

**C · L · Administración.** «Aparte» expresa intención, no que haya una factura. El salto de mayor valor es dejar la visita resuelta con un documento rastreable, no obligar a reconstruir cliente, servicio e importe.

**Evidencia.** `src/features/invoices/ui/visit-invoice-coverage.tsx:81-115,146-211` localiza por número una factura emitida y exige confirmar cobertura completa. `src/features/invoices/domain/invoice-draft.ts:1-13` define orígenes de plazo, extra y periodo de contrato, no visita. `src/features/invoices/infrastructure/work-billing-queue-repository.ts:255-294` ya calcula bloqueos. No se debe saltar esa lógica ni suponer que todas las visitas son ventas nuevas.

**Cambio.** Tras revisar, comprobar cobertura, borradores y origen económico. Si existe un plazo, periodo o extra aplicable, abrirlo. Si hay varios, solicitar elección. Para una visita independiente sin origen, decidir si se admite un extra aprobado o hace falta un origen propio; nunca inventar un trabajo. Precargar cliente, centro, concepto y evidencias; precio e IVA requieren fuente o confirmación. Acción «Preparar borrador», nunca «Emitir» por defecto. Conservar «Vincular emitida» y «Dejar en revisión» para histórico, externos o parciales.

**Aceptación y prueba.** Dos pestañas preparan la misma visita: un único borrador activo por concepto facturable y ambas llegan a él. Impedir incompatibilidad entre cobertura completa y nueva emisión; una factura puede cubrir varias visitas justificadas. Verificar incluida, parte sin revisar, extra sin aprobar, importe desconocido, retirada de vínculo y reintento. Medir visitas aparte sin resolver tras siete días y tiempo parte → borrador sin contar esperas del cliente.

### 10. Facturación por prioridad global, no por lo que cayó en una página

**C · L · Gestoría y oficina.** Una visita antigua lista para facturar puede quedar detrás de muchas recientes que todavía no se pueden tramitar. La interfaz reconoce los límites de página; eso es honesto, pero no permite saber por dónde empezar.

**Evidencia.** `src/features/invoices/ui/visit-billing-reviews.tsx:269-315` categoriza y cuenta después de recibir una página. `src/features/invoices/infrastructure/work-billing-queue-repository.ts:44-82,159-199,239-294` pagina trabajos antes de componer su situación. `src/features/dashboard/ui/office-today-panel.tsx:31-59` cuenta acciones recientes, no toda la cola. En `src/features/invoices/ui/invoices-page.tsx:148-173,357-366` la ausencia de datos de los indicadores se convierte en cero, incluso durante una primera carga fallida.

**Cambio.** Definir estados y orden antes de paginar: listos, falta revisar, falta dato, resueltos. Un resumen de servidor por empresa y periodo devuelve cantidades globales y antigüedad; importe solo si se conoce, sin duplicar trabajos y visitas. Permitir «Más antiguos primero». Mostrar indicador pendiente, error con reintento o última actualización; reservar cero para una consulta correcta. Validar la proyección contra la lógica actual antes de sustituirla.

**Aceptación y prueba.** Cargar más de dos páginas con un único listo al final. Filtrar «Listos» debe traerlo primero, y el inicio debe coincidir. Al resolver el último de una página, no dejar pantalla vacía si quedan anteriores. Simular fallo solo del resumen: lista usable, ningún falso «0 €». Medir antigüedad del pendiente más viejo y cierres sin acción siguiente.

## P1: vender sin formación y recuperar el contexto

### 11. Poner el primer presupuesto por delante de configurar un equipo

**H · M · Autónomo y empresa nueva.** La puesta en marcha enseña a organizar trabajo antes de que el propietario haya ganado el primero. Una guía que se puede completar marcando casillas no demuestra que se haya entregado valor.

**Evidencia.** `src/features/onboarding/ui/first-work-guide.tsx:16-49,85-98` propone clientes, equipo y visita, guarda progreso en el navegador y permite marcar pasos. `src/features/onboarding/application/company-onboarding.ts:32-40` gestiona otra cosa: el acceso inicial. No confundir sugerir otra guía con saltarse selección, pago o reserva.

**Cambio.** Después del alta, dos entradas: «Enviar mi primer presupuesto» y «Ya tengo trabajo, programar visita». Elegir por intención, no por plan. Mostrar solo el siguiente paso, con ejemplo editable y opción de omitir. Reutilizar creación rápida de cliente. Derivar avance de datos confirmados; la preferencia de ocultar puede seguir siendo local. Distinguir documento publicado, enlace copiado y envío aceptado por un canal; no llamar entregado a un clic en WhatsApp.

**Aceptación y prueba.** Persona sola sin módulo de personal llega a propuesta compartible sin invitar a nadie. Una empresa con clientes existentes no repite importación. Al volver desde otro dispositivo se reconoce lo ya hecho. Medir desde primer acceso operativo hasta primera publicación y hasta primer envío confirmado, por separado. Objetivo de piloto: cuatro de cinco personas publican sin ayuda en menos de diez minutos con los precios disponibles.

### 12. Elegir el negocio antes que el diseño del presupuesto

**C · M · Comercial.** Al empezar desde el listado ya hay un destinatario y un tipo elegidos. Además, escoger cómo se ve el documento determina inicialmente qué sucede al aceptarlo. El error de destinatario o modalidad cuesta más que un clic de selección.

**Evidencia.** `src/features/estimates/ui/estimate-list-page.tsx:228-245,599-650` preselecciona el primer cliente activo, inicia en secciones y deriva `purpose` del formato. `src/features/estimates/ui/estimate-format-picker.tsx:4-35` sí explica la diferencia con ilustraciones. `src/features/estimates/ui/estimate-draft-details.tsx:105-130` permite cambiar el destino después. `src/routes/presupuestos.nuevo.tsx:31-35` aplica valores por defecto independientes.

**Cambio.** Desde lista general, cliente vacío con búsqueda y alta rápida; desde ficha, cliente de origen visible. Pregunta «¿Qué vas a vender?» con dos opciones: «Trabajo puntual · precio total» y «Mantenimiento · cuota y contrato». Proponer formato compatible sin que cambiar la plantilla altere cobros. Si solo se admiten dos combinaciones, presentarlas como modalidades, no ofrecer combinaciones ficticias. Antes de enviar, resumir destinatario, unidad de precio y consecuencia de aceptación calculada a partir de las opciones reales.

**Aceptación y prueba.** Probar cliente homónimo, archivado durante la edición, cliente recién creado, acceso directo y propuesta generada con asistente. Verificar en cada modalidad la conversión y los plazos reales. No perder líneas al cambiar presentación; confirmar cambios con consecuencias económicas. Medir correcciones de destinatario o tipo antes del primer envío.

### 13. Recuperar una oferta a medio hacer aunque el móvil cierre la pestaña

**H · M · Comercial en obra.** Una advertencia al navegar ayuda con «Atrás», pero no resuelve que el sistema cierre la pestaña después de una llamada. No se ha observado una pérdida real en dispositivo.

**Evidencia.** `src/features/estimates/ui/estimate-create-page.tsx:70-105,120-153` usa estado local, referencia, bloqueo de salida y sincronización al confirmar. `src/features/estimates/application/estimate-actions.ts:28-52` inserta el borrador al envío final. No tratar la copia provisional como un presupuesto numerado ni sustituir el control de guardado existente.

**Cambio.** Guardar copia de recuperación versionada al pausar la edición y al pasar a segundo plano, incluida una línea aún incompleta. Separar por empresa, usuario y borrador, caducar según política acordada y limpiar al guardar o descartar explícitamente. «Copia en este dispositivo · 12:41» no significa «Guardado en la empresa». Si el almacenamiento falla, explicar la limitación antes de salir. Resolver primero si una respuesta perdida ya creó el documento en servidor.

**Aceptación y prueba.** Escribir tres partidas, cerrar el proceso sin evento de salida y volver: ofrecer restaurar o descartar con fecha y resumen. Probar cuota agotada, cambio de empresa, copia antigua y pestañas concurrentes. Nunca asignar dos números por recuperar. Medir restauraciones exitosas y reescrituras; si usuarios nunca interrumpen, limitar la inversión a recuperación local segura.

### 14. Separar «me debe una respuesta» de «yo le debo una respuesta»

**C · M · Comercial.** Un presupuesto enviado y caducado entra en «sin respuesta» y «fecha pasada». El solapamiento puede ser legítimo, pero no sirve para decidir si recordar, corregir o renovar. Insistir cuando el cliente ha pedido un cambio desgasta la relación.

**Evidencia.** `src/features/estimates/domain/estimate-follow-up.ts:17-34` incluye cualquier `sent` en sin respuesta; `src/features/estimates/infrastructure/estimate-list-repository.ts:31-40` aplica el seguimiento a la consulta. El criterio del dominio solo conoce estado y validez. Conservar los filtros históricos si son útiles y añadir una decisión operativa distinta.

**Cambio.** Una próxima acción por propuesta: resolver cambio abierto primero; si ya no es válida, preparar renovación; si sigue vigente y procede, contactar; si está aplazada, mostrar fecha de retorno. Para aceptadas, enlazar el destino real, no insistir en firma. Al contactar, previsualizar el mensaje, comprobar versión y registrar por separado apertura del canal y confirmación. Empezar sin envío automático ni puntuaciones opacas.

**Aceptación y prueba.** Matriz de enviada vigente, vista, caducada, cambio pendiente, aplazada, aceptada y sustituida. Cambio más caducidad produce una acción y dos motivos visibles en detalle. Verificar recuentos, paginación y inicio. Medir días hasta resolver solicitudes y seguimientos repetidos; no optimizar número bruto de mensajes.

### 15. Que el cliente pueda explicar qué firma antes de dibujar su firma

**H · M · Cliente en móvil.** Una hoja contractual y un proceso de decisión no necesitan la misma composición. Un botón deshabilitado no le dice al cliente qué le falta. La carga visual se infiere de los componentes; hay que comprobarla en pantalla.

**Evidencia.** `src/features/estimates/ui/public-estimate-page.tsx:188-240,276-343` combina documento, nombre, requisitos fiscales, confirmación, firma, rechazo, solicitud e impresión. La acción principal depende de varias condiciones simultáneas. La función ya permite devolver requisitos fiscales; no pedir datos que no falten.

**Cambio.** Resumen móvil con emisor, alcance, total con impuestos o cuota con frecuencia, validez y consecuencia de aceptar. «Revisar y firmar» lleva a datos pendientes y firma, no acepta aún. Mantener oferta íntegra accesible, condiciones junto a la confirmación y PDF por separado. Acciones secundarias «Pedir cambios» y «Rechazar» visibles pero distintas; confirmar rechazo irreversible. Mensaje concreto al lado del campo y foco al primer error. Al éxito, mostrar justificante y el siguiente paso real de 02.

**Aceptación y prueba.** A 360 px y con teclado abierto, leer precio, abrir alcance, pedir cambio o firmar sin desplazamiento horizontal de la interfaz. Probar firma incompleta, borrado, datos fiscales sobrevenidos, red interrumpida y retorno; no perder campos válidos. Validar alternativa de asistencia si no puede trazarse la firma, sin saltar el requisito. Medir éxito sin ayuda y comprensión de total frente a cuota. No presentar la aceptación como firma certificada.

### 16. Volver al mismo sitio: filtros, fila, página y búsqueda global

**C · M · Usuarios intensivos.** Un administrativo que revisa diez facturas no debería reconstruir diez veces la vista de un cliente. El criterio es reproducir la selección, no conservar pantallas en memoria indefinidamente.

**Evidencia.** `src/features/invoices/ui/invoices-page.tsx:101-125,180-233` mezcla búsqueda de ruta con estado local para cliente y estado. `src/features/estimates/ui/estimate-list-page.tsx:137-149` mantiene el tipo en estado local. `src/features/global-search/domain/search.ts:27-39,85-100` apunta a fichas para algunos resultados y a texto de búsqueda para apuntes y catálogo. Dos conceptos iguales no identifican una fila.

**Cambio.** En los validadores de ruta ya existentes, persistir filtros funcionales, orden y página compatibles; guardar posición y fila en el historial de navegación. No añadir datos fiscales, texto privado ni enlaces públicos a la URL. Devolver el foco al origen; si la fila salió de la cola, seleccionar la siguiente y anunciar el resultado. Para búsquedas ambiguas, usar identificador estable y abrir detalle o resaltar la fila exacta. Prever búsqueda global también desde móvil sin depender de un atajo.

**Aceptación y prueba.** Abrir página 3, filtrar por cliente y periodo, ir a ficha y volver con navegador y botón interno. Probar recarga, enlace compartido entre compañeros autorizados, parámetros inválidos, cambio de empresa y elemento eliminado. A igual selección, la exportación incluye exactamente esas filas. Medir cambios repetidos del mismo filtro al volver.

## Campo, cliente recurrente y crecimiento

### 17. Que el técnico sepa qué parte ha recibido la oficina

**C · P1 · M · Técnico.** Dos filas «Visita pendiente de cierre» del mismo día son difíciles de distinguir. Además, tener guardado el parte, haber subido las fotos y haber terminado la visita no son el mismo hecho.

**Evidencia.** `src/features/visits/ui/my-day-page.tsx:792-859` presenta conexión, acuse de partes, finalizaciones, avisos y cambios. `src/features/visits/ui/worker-pending-visit-completions.tsx:30-95` ya distingue reintento y revisión, ofrece abrir y mantiene controles grandes, pero encabeza cada fila con el mismo texto y fecha. La pantalla avisa de que sin conexión no se inician visitas. No vender funcionamiento íntegro sin red.

**Cambio.** En «Mi jornada», una fila por visita con hora, nombre corto de centro autorizado y estado más importante: «Guardado aquí», «Enviando 2 de 3», «Revisar cambio» o «Recibido por oficina». Si no hay nombre local, franja y referencia breve. Detalle desplegable para fotos, actividad, parte y cierre. Reflejar las colas reales, sin crear otra cola ni porcentaje ficticio. Antes de retirar una operación, explicar qué se conserva. Mantener acción principal alcanzable con una mano.

**Aceptación y prueba.** Dos visitas ya iniciadas del mismo día, desconexión durante foto, reinicio, reconexión y respuesta perdida. El mismo reintento no crea dos cierres. Un cambio de oficina obliga a revisar solo la afectada. Nunca enseñar acuse de cierre si solo llegó el parte. Medir cierres pendientes al acabar la jornada, tiempo a confirmación y duplicados.

### 18. Convertir una tarea no hecha en una decisión de servicio

**H · P2 · L · Mantenimiento.** «Pendiente» puede significar que faltó material, que nadie dio acceso o que esa comprobación no aplica. El cliente ve un servicio incompleto y oficina no sabe si tiene que volver. Validar con empresas de mantenimiento antes de cambiar el modelo.

**Evidencia.** `src/features/visits/ui/visit-report-editor.tsx:334-337,501-547` crea y modifica elementos con `done`. `src/features/visits/ui/closed-visit-report.tsx:113-119` y `src/features/visits/ui/public-visit-report-page.tsx:128-134` traducen a hecha o pendiente. Existen actividades e incidencias; la propuesta es ligar la excepción al elemento, no duplicar el registro general.

**Cambio.** Marcar «Hecha» sigue costando un toque. Solo al dejar algo sin hacer, ofrecer «No aplica», «Sin acceso», «Falta material» u «Otro» con nota. Si requiere volver, enlazar incidencia o acción existente y responsable de oficina; confirmar antes de programar o facturar. Diferenciar nota interna y resumen para el cliente. Versionar el parte y lector de copias locales; preservar documentos cerrados y los antiguos `false` como pendientes, sin inventar motivo.

**Aceptación y prueba.** Parte con 8 hechas, 1 no aplicable y 1 sin acceso: cliente entiende qué se hizo y qué se acordó; oficina tiene una acción, no dos. Probar sincronización repetida, PDF, vista pública y lectura histórica. Medir llamadas aclaratorias y excepciones sin responsable. Descartar si la incidencia existente resuelve igual de bien el caso en piloto.

### 19. Un portal que responda «¿cuándo vienen, qué hicieron y qué debo?»

**H · P2 · M para la primera fase · Cliente recurrente.** La empresa puede reducir consultas si cada documento explica el siguiente paso. No convertir un enlace a una visita en acceso automático a las finanzas de todo un cliente.

**Evidencia.** `src/features/clients/domain/customer-portal.ts:1-22,70-80` define próximas visitas y resúmenes de partes, con límites de 20 y 10. La visita contiene horarios, zona y estado; el documento, fecha, versión y recuentos. `src/features/invoices/ui/public-invoice-page.tsx:34-70` ya muestra saldo y permite imprimir; ante falta de datos muestra enlace no disponible. Hay información útil, repartida entre experiencias distintas.

**Cambio.** Primera fase: próxima cita con centro distinguible, horario local y estado; último servicio con resultado comprensible y contacto. Indicar si hay más registros que los mostrados. En la factura individual, saldo destacado, vencimiento, referencia y documento imprimible; diferenciar fallo temporal recuperable de enlace no disponible cuando la respuesta lo permita. Segunda fase solo si se confirma demanda: documentos económicos expresamente compartidos con el destinatario adecuado, sin ampliar enlaces existentes. Reutilizar 01 y 02.

**Aceptación y prueba.** Dos centros con visitas simultáneas, sin citas, más registros que el límite, enlace caducado, cliente que solo recibe partes, factura parcial y cobrada. El usuario distingue los centros y no ve deuda sin autorización específica. Simular red lenta y reintento sin perder el documento. Medir consultas de próxima visita, justificantes y saldo por cada cien servicios.

### 20. Que abrir la agenda no cueste descargar años de facturación

**H · P2 · L · Empresas que crecen.** Hay trabajo proporcional al histórico en el arranque de oficina. No hay aquí una medición que permita decir que hoy la app sea lenta. Si el piloto muestra bloqueo, subir a P1 antes de ampliar funcionalidades.

**Evidencia.** `src/routes/__root.tsx:156-160` espera `hydrateStore()` para administración. En carga inicial `src/shared/store/supabase-repository.ts:31-71` recupera páginas de clientes, catálogo, presupuestos con líneas y plazos, apuntes y facturas, y luego agrupa por empresa. `src/features/invoices/infrastructure/invoice-list-repository.ts:123-167` vuelve a recorrer páginas para sumar. `src/features/global-search/domain/search.ts:54-100` consume también datos en memoria. No equivale a descargar todo en cada navegación.

**Cambio.** Medir primero rutas frías y calientes, consultas, bytes y tiempo hasta primera acción con 100, 1.000 y 10.000 documentos ficticios. Empezar por agregados en servidor y proyecciones pequeñas para listados. Después cargar detalles bajo demanda por empresa y ruta. Migrar búsqueda y mutaciones antes de retirar datos del almacén: una colección parcial jamás debe interpretarse como borrados en `saveTenant`. Mantener la copia de jornada independiente. Justificar índices con planes medidos, no por intuición.

**Aceptación y prueba.** Comparar mismo dispositivo y red con varias repeticiones. Al multiplicar por diez el histórico, la primera página no debe transferir diez veces más documentos. Objetivo inicial a validar: percentil 75 hasta acción útil inferior a 2,5 s en el móvil de referencia. Comprobar búsqueda de registros antiguos, exportación completa, guardado concurrente, cambio de empresa y modo sin red. Si no hay mejora perceptible, detener la extracción.

## Dirección visual para la implementación

**No quitaría texto a ciegas.** Sustituir instrucciones repetidas por estructura; mantener consecuencias económicas, errores, motivos y compromisos junto a la acción. Estos son bocetos de contenido, no capturas ni una evaluación de píxeles actuales. Datos inventados.

### Oficina: lo que debería leerse en un vistazo

> **Hoy** · Nuevo presupuesto
>
> **1.240 € por cobrar** · de los cuales **320 € vencidos** → Ver 2 facturas
>
> **Requiere tu atención**
>
> Centro Norte · Parte 42 · Hace 3 días → **Revisar parte**
>
> Taller Sur · Cambio solicitado · Ayer → **Ver petición**
>
> Local Este · Trabajo finalizado · 480 € → **Preparar borrador**

Sustituir las seis explicaciones permanentes por excepciones ordenadas. Si no hay urgencias, enseñar la siguiente tarea real, no seis felicitaciones. En una tabla de facturas, fijar como primera lectura cliente y número, vencimiento, saldo alineado a la derecha y siguiente acción. Total original, envío y responsable pueden ser columnas configurables. Filtros visibles cuando estén activos y total con alcance escrito: «Saldo de 12 resultados», no «Total» a secas.

### Técnico: la visita ocupa el primer plano, no los avisos

> **10:30 · Centro Norte**
>
> En curso · 4 de 5 comprobaciones
>
> **Continuar parte**
>
> 1 cierre guardado en este móvil → Ver envío

Un bloque de próxima visita o visita actual; debajo, línea temporal del resto del día. Fijar la acción inferior solo si no tapa campos ni el teclado. Agrupar avisos secundarios, pero subir un conflicto que impide cerrar. Mantener controles táctiles de al menos 44 × 44 px como objetivo de diseño, alternativa a arrastrar, foco visible y texto junto al estado. Sin relleno decorativo sobre los títulos.

### Cliente: el documento es el respaldo, la decisión es la pantalla

> **Sustitución de termo** · Instalaciones Ejemplo
>
> **840 € con IVA** · Válido hasta el 18 dic
>
> Al aceptar se emitirá una señal de 252 €. No se cargará automáticamente.
>
> Ver partidas y condiciones → **Revisar y firmar** · Pedir cambios · Rechazar

Esa frase solo vale si se emitirá la señal. En mantenimiento usar, por ejemplo, «70 €/mes con IVA · contrato pendiente de configurar», si corresponde. En una factura parcial, invertir la jerarquía: **«Quedan 180 €»** primero, «Total 300 € · Recibidos 120 €» después. Impresión sin botones ni contenido que altere el original emitido.

### Criterios visuales compartidos

- Escritorio: filas compactas, importes con cifras tabulares, una acción dominante por contexto y menú para lo infrecuente. Móvil: dos líneas por registro antes de abrir detalle; no encoger seis columnas. A 320, 360, 390, 768 y 1.440 px, probar texto largo, zoom al 200 %, teclado y nombres repetidos.
- Reutilizar componentes de `@doscientos/ui`, filtros de listas y selectores visuales existentes. Evitar tarjeta dentro de tarjeta, títulos duplicados, subtítulos que repiten el botón y colores que compiten. Un icono sin etiqueta no sustituye «Emitir», «Descartar» o «Cobrar».
- Estados mínimos: cargando sin cifras falsas; vacío inicial con creación; sin coincidencias con limpiar filtros; error con reintento; parcial con alcance; copia local con hora; conflicto con acción de recuperación. Los avisos importantes persisten hasta resolverse, no solo en notificaciones fugaces.
- Referencias de criterio, no plantillas: [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines) para navegación y recuperación de contexto; [Stripe Apps UI](https://docs.stripe.com/stripe-apps/design) para decisiones dentro de un flujo financiero; [Apple HIG: Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons) para jerarquía y acción táctil; [WCAG 2.2](https://www.w3.org/TR/WCAG22/) para foco, contraste, ampliación y alternativas de interacción. No constituyen certificación de la app.

## Estado de implementación (13 de diciembre de 2026)

Rama `feat/DEV-195-mejoras-producto`. Verificado: `tsc` sin errores y 678 pruebas correctas en las áreas tocadas (invoices, estimates, visits, dashboard, work-orders), más una prueba de base de datos con PGlite. No se ha ejecutado la suite completa ni se ha comprobado nada en navegador ni en dispositivo.

| Nº  | Estado     | Qué se hizo / qué falta                                                                                                                                                                                  |
| --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 01  | Hecha      | Columnas generadas `outstanding_cents` y `settlement_status` en `invoices` (migración aplicada en producción). Listado, recuento, CSV y totales filtran por ellas. Prueba PGlite con las facturas A/B/C. |
| 02  | Hecha      | Las instrucciones de transferencia salen de las facturas con saldo (`pending_invoices`), no del primer plazo. Función `public-estimate` desplegada (v23).                                                |
| 03  | Hecha      | Un contrato con visitas ocultas por el filtro ya no se puede mover como grupo. El calendario indica «1 de 2 trabajos».                                                                                   |
| 04  | Hecha      | Caducidad con el día de Madrid en oficina, portal, recordatorio y función. Quedan fuera otras comparaciones UTC no relacionadas.                                                                         |
| 05  | Hecha      | El estado «cambios solicitados» se calcula en servidor en cada lectura; firmar y rechazar quedan pausados mientras hay petición pendiente.                                                               |
| 06  | Verificada | El reintento de un guardado interrumpido es idempotente; fijado con prueba. No se cambió el almacén. No se ha probado el fallo real con dos editores.                                                    |
| 07  | Hecha      | «Por facturar» sustituye a «Pendiente de cobro» y excluye lo ya facturado. Recientes ordenados por fecha. No se rediseñó el panel entero.                                                                |
| 08  | Hecha      | `/trabajos?tab=revision&visita=…` abre el parte exacto aunque esté en otra página.                                                                                                                       |
| 09  | Parcial    | Decisión tomada: no se crea un origen nuevo; la visita aparte enlaza con la cola de facturación de su trabajo, que ya conoce plazos y extras. No hay borrador automático para visitas sin trabajo.       |
| 10  | Hecha      | Orden por prioridad sobre los últimos 200 trabajos terminados, con resumen global y antigüedad. Más allá de 200 no se analiza (se indica).                                                               |
| 11  | Parcial    | «Envía tu primer presupuesto» es ahora el primer paso de la guía. Falta derivar el avance de datos reales (hoy es una casilla local).                                                                    |
| 12  | Parcial    | Ya no se preselecciona cliente. El texto explica que el tipo decide qué pasa al aceptar. Falta la pregunta por modalidad.                                                                                |
| 13  | Pendiente  | Recuperación local de borrador.                                                                                                                                                                          |
| 14  | Hecha      | Cada presupuesto enviado muestra una sola «Siguiente acción»; la petición del cliente va primero.                                                                                                        |
| 15  | Pendiente  | Rediseño móvil de la firma; necesita revisión visual.                                                                                                                                                    |
| 16  | Parcial    | Cliente y estado de facturas, y estado y tipo de presupuestos, viven en la URL. Faltan página y fila.                                                                                                    |
| 17  | Parcial    | Cada cierre pendiente se nombra con cliente y visita. Falta el estado por fases (guardado, enviando, recibido).                                                                                          |
| 18  | Pendiente  | Cambia el modelo del parte; validar antes con empresas de mantenimiento.                                                                                                                                 |
| 19  | Pendiente  | Segunda fase condicionada a demanda.                                                                                                                                                                     |
| 20  | Pendiente  | Primero medir; sin cambios de arquitectura todavía.                                                                                                                                                      |

## Pruebas realizadas y límites

- **Vitest local: 800 de 800 correctas, 157 archivos, cero omitidas, salida 0.** Selección: onboarding, dashboard, global-search, invoices, visits/application, visits/domain, work-orders, estimates, clients, ledger, rutas y `server/customer-portal-api.test.ts`. No equivale a toda la suite ni a cobertura de los 20 casos. En concreto, 01 explica por qué una prueba verde puede proteger un filtro incorrecto.
- **Tres contrastes locales adicionales, salida 0:** predicados reales de recuento aplicados a una tabla mínima en PGlite (01); función real de agrupación y criterio de visibilidad de agenda (03); comparación de fecha de seguimiento y expresión del portal con reloj fijo (04). Salida 0 significa que se ejecutó el contraste, no que el producto diese el resultado deseado. No se añadieron esas pruebas al repositorio en esta auditoría.
- **Alcance:** lectura estática de React, rutas, repositorios, funciones y migraciones de la versión indicada. No se verificó el esquema desplegado ni se ejecutó el circuito real de emisión, cobro o entrega. No se usaron datos de clientes ni se hicieron cambios en producción. No se certifica cumplimiento fiscal, legal, accesibilidad ni rendimiento.
- **Pendiente:** navegación real, capturas comparativas, dispositivos físicos, conectividad intermitente, entrevistas y métricas de negocio. Las conclusiones visuales proceden de jerarquía y contenido de componentes, no de observar a usuarios. No se afirma que haya habido cobros duplicados, pérdida de datos o visitas movidas en producción.

## Piloto y criterio de salida

Usar dos empresas ficticias: una persona sola que hace instalaciones puntuales y un equipo que presta mantenimiento en varios centros. Preparar dos clientes con nombres parecidos, dos técnicos, 45 partes, tres facturas del caso 01 y un presupuesto con una revisión. Nada de enviar mensajes reales, emitir documentos fiscales reales ni reutilizar datos o enlaces de producción en pruebas.

1. **Venta.** Dar precios y alcance, no explicar pantallas. Pedir crear y compartir una oferta, corregir una petición de cambio y distinguir qué se emitirá al aceptar. Registrar tiempo, retrocesos, destinatario y ayudas.
2. **Cliente.** En móvil, preguntar «¿qué pagarías ahora y por qué?» antes y después de un cobro parcial. Pedir localizar la fecha, cambiar una condición y firmar la versión correcta. Un importe erróneo bloquea el flujo, aunque se complete rápido.
3. **Campo.** Filtrar agenda, intentar mover una visita, interrumpir la conexión después de iniciar, cerrar con foto y recuperar red. Preguntar qué ha recibido la empresa sin consultar otro dispositivo; contrastar con el estado real.
4. **Oficina.** Desde facturación, revisar el parte correcto, preparar un único borrador y regresar a la cola. Probar simultáneamente desde dos pestañas. Objetivo propuesto: menos de dos minutos de trabajo activo si el precio ya está confirmado.
5. **Propietario.** Preguntar cuánto está vencido, qué falta facturar y a quién llamar hoy. Contrastar lista, indicador y CSV con el conjunto conocido. Ninguna deuda ficticia, ningún duplicado, ninguna operación colectiva inesperada.

Repetir antes y después con cinco personas del perfil inicial; observar sin indicar dónde pulsar y registrar la primera duda literal. Es una muestra cualitativa, no una estimación de conversión. Comparar mediana de tiempo, porcentaje sin ayuda y errores críticos. No registrar nombres, firmas, documentos o enlaces en analítica. Medir por empresa activa y por recorrido iniciado, no por número de clics. Los objetivos son propuestas; no hay línea base de uso real.

**Decisión de lanzamiento:** cero errores críticos en los escenarios del módulo vendido y al menos cuatro de cinco participantes completan la tarea principal sin ayuda. Si falla una hipótesis P2, no bloquear el piloto por ella. Si falla una regla de dinero, integridad o alcance, contener esa acción y repetir la prueba antes de ampliar ventas.

## Relevo para desarrollo

**Elegiría Sonnet de las opciones propuestas** como primera opción para implementar por tareas acotadas de TypeScript, React y SQL con pruebas. No hay aquí una comparativa controlada ni información fiable sobre qué modelo o configuración hay detrás de Sol, Luna y Terra. La forma de validar la elección es pedirle primero el caso 01: si solo cambia una etiqueta, filtra tras paginar o vuelve a guardar `paid`, no ha resuelto el problema.

- **Primera tanda:** 01 como prueba roja y corrección; 02 depende del saldo de 01. En paralelo, 03 y 04 son independientes. Reproducir 06 antes de diseñar migraciones. 05 fija la regla que usarán 14 y 15. Cada cambio con prueba de regresión y revisión humana de dinero y persistencia.
- **Segunda tanda:** 08 y 16 comparten el retorno; 09 necesita decidir el origen económico; 10 y 07 deben compartir recuentos y significado. Diseñar 11 y 12 con el mismo vocabulario que 15. Resolver recuperación 13 sobre la garantía de 06. Probar 17 en un móvil real.
- **Tercera tanda:** medir 20 desde el principio, pero cambiar arquitectura solo con evidencia. Validar demanda de 18 y 19 antes de ampliar esquema y alcance de documentos compartidos.
- **Definición de terminado por tarea:** reproducir en la versión vigente, documentar decisión de producto, escribir prueba de comportamiento que falle antes, aplicar el cambio mínimo, ejecutar pruebas afectadas y de migraciones si procede, verificar compilación, revisar móvil y escritorio cuando haya UI y dejar evidencia de antes/después. Para cambios de datos, compatibilidad con versiones previas y plan de reversión. No reescribir el producto de una vez.

**No invertiría primero** en otro rediseño de marca, una nueva capa de IA, más widgets o cobro automático. El argumento comercial más fuerte es poder enseñar, con el mismo trabajo, que lo aceptado, lo realizado, lo facturado y lo cobrado encajan y que cualquier diferencia tiene una acción clara.
