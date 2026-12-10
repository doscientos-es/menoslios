# Guía de diseño aplicada a Menos Líos

> Estado: plan aprobado por Pol el 2026-12-09. El piloto (contratos) y las fases 1
> (mapa de estados, #184), 2 (tablas, #185) y 3 (detalle con pestañas, #187) están
> hechas y mergeadas; la fase 4 (formularios y overlays) está
> fusionada en #189. Las fases restantes se entregan por separado: estados de lectura (#190), acciones por teclado (#191) y foco y protección de acciones (#192).
> Fecha del inventario: 2026-12-09. Rama del piloto: `feat/contrato-tabs-navbar`.

Fuentes:

- Investigación de referencia (Vercel Geist, Stripe, Linear, Cloudflare):
  `~/workspace/research_notes/pro-design-guidelines-vercel-cloudflare-20261209-1821/report.md`
  (§6 brecha, §7.2 checklist, §7.3 fases). Cada principio lleva su etiqueta de evidencia
  ([Primaria]/[Observada]/[Secundaria]); lo marcado [Observada] o [Secundaria] no se
  presenta como cita literal de ningún equipo.
- Inventario completo de fase 0 (solo lectura, 2026-12-09):
  `~/workspace/menoslios-design-inventory-2026-12-09.md` (fuera del repo; aquí va el
  resumen con los hallazgos que mandan en cada fase).

## Principios rectores (resumen)

1. **Una sola forma buena de hacer cada cosa** (Linear, "Purpose-built" [Primaria]).
2. **La página es el defecto; el overlay es la excepción** (§4a): diálogo solo para
   decisión consecuente o tarea corta (≤5 campos); drawer para crear/editar sin perder
   la lista (Stripe FocusView [Primaria]); inline solo para cambios pequeños y
   reversibles; página para flujos complejos.
3. **Resumen primero, detalle a demanda** (Stripe "Progressive" [Primaria]).
4. **El color es significado, no decoración** (Geist [Primaria]): un color = un
   significado en toda la app.
5. **Los números se comparan, no se leen**: derecha + `tabular-nums` + total al pie.
6. **Todo estado tiene pantalla diseñada**: carga, vacío, error, éxito (§4d, Stripe
   [Primaria]). No existe "la pantalla en blanco".
7. **Nombrar como habla el negocio** (Linear "Aim for clarity" [Primaria]).

## Piloto: contratos (hecho)

PR del piloto (rama `feat/contrato-tabs-navbar`): detalle de contrato con pestañas
integradas en la navbar y en la URL (`Resumen · Trabajos · Documento · Facturación ·
Planificación e historial`, `?seccion=`), mismo patrón aplicado al detalle de trabajo,
la ficha de cliente y el detalle de proyecto; mejora visual de la lista de costes del
contrato; y rediseño de contratos:

- "Añadir coste" (8 campos) pasa de formulario en línea a `DetailDrawer` ("Añadir
  coste", una columna, validación on blur con error junto al campo, botón con estado
  "Guardando…", la lista visible detrás; el borrador se conserva si se cierra sin
  guardar). Anular un coste pide confirmación en `AlertDialog` que nombra el objeto
  ("¿Anular este coste?") y explica que se conserva el original como anulado.
- Valorar un periodo facturable (2 campos) y desactivar un contrato (motivo
  obligatorio) pasan a `FormDialog`.
- Jerarquía del detalle: acción de firma visible en la cabecera cuando falta firmar
  (antes solo vivía en el menú ⋯), nombre del cliente en texto primario, total de
  contratos arriba en la lista, vista previa del documento abierta por defecto en su
  pestaña, "Añadir frecuencia" disponible aunque el borrador no tenga pautas, y la
  carga muestra antes la estructura (miga de pan + cabecera + pestañas) en vez de una
  página en blanco.
- Queda fuera del piloto, anotado y con motivo: el formulario "Editar datos" del
  contrato sigue en línea tras su botón (contiene "Crear centro", que abre un diálogo;
  un drawer apilaría un modal encima de otro); los editores de la biblioteca de
  plantillas siguen en línea (la vista previa debe quedar visible al lado del
  formulario); los diálogos `FormDialog` ya existentes (trabajos, frecuencia, firma)
  se mantienen (el subconjunto visible de campos es pequeño y ya gestionan el
  descarte); `ContractTemplateEditor`, `WeeklyScheduleEditor` y
  `ContractPeoplePicker` no se renderizan en ningún sitio — código muerto por
  confirmar antes de borrar.

Lo que el piloto demostró: el patrón funciona sin tocar datos ni migraciones y sin
romper tests (contratos 214/214; clientes 121/121; trabajos 76/76; proyectos 7/7).

## Fase 0 — Inventario (resumen)

~45 rutas. Con pestañas en URL: contratos (lista y detalle), clientes (ficha),
proyectos (detalle), trabajos (lista y detalle), trabajadores, contabilidad, facturas
(lista), ajustes, personalización, mi jornada. Todavía páginas-sábana: detalle de
factura (`invoices/ui/invoice-detail-page.tsx`), editor de presupuesto
(`estimates/ui/estimate-editor-page.tsx`), ficha de empresa en superadmin
(`superadmin/ui/company-detail.tsx`) y dashboard (paneles apilados).

**Overlays.** ~40 usos de `FormDialog`; **10 con más de 5 campos** (apunte contable
13, artículo de catálogo 11, cliente 10, agenda 8, ausencia 7, pagos 7, invitar /
proveedor / presupuesto 6). `FormDialog` impone 2 columnas en `sm:`
(`src/shared/ui/form-dialog.tsx`), contra la regla de una columna. Solo un
`DetailDrawer` en toda la app (el piloto). 3 `AlertDialog`. **10 `window.confirm`**
(decisiones y descartes con textos genéricos, sin objeto nombrado). Modal-sobre-modal
por diseño: todo `FormDialog` sucio abre el `AlertDialog` "¿Descartar los cambios?"
encima de sí mismo (`form-dialog.tsx:118`).

**Formularios en línea fuera de contratos (17 archivos).** Peores: informe de avance
de proyecto (7 campos, `projects/ui/project-progress-report-form.tsx`), entrada rápida
de material (6, `field-entries/ui/quick-material-entry.tsx`), plan de trabajo (5).
La misma entidad se edita por dos vías: cliente en página y en modal de 10 campos.

**Estados.** Mapa por área en el inventario (§4). Conflictos: "Emitida" es neutral en
la app (`invoices-page.tsx:75`) y success en superadmin
(`platform-invoices.tsx:287`); el badge de contrato colapsa borrador/pausado/
caducado/cancelado en un único "Inactivo" neutral; "Correo por revisar" es neutral
cuando es lo único que exige acción; `success` se usa como decoración ("equipo con
miembros"); vacaciones y contabilidad no tienen badge de estado.

**Vacíos / errores / carga.** `PageLoading` (esqueleto con forma) y `PageError`
existen pero casi no se usan: **~40 `<output>Cargando …</output>` pelados** y dos
`return null` mientras cargan. Los vacíos mezclan tres fórmulas ("Aún no hay…",
"Sin…", "No hay…") sin criterio, y muchos vacíos de sección son un `<p>` sin acción.
Los errores interpolan `error.message` crudo y casi ninguno ofrece reintento (solo
trabajos lo hace).

**Tablas (12 principales).** Importes a la derecha con `tabular-nums` donde hay
dinero; **sin fila de totales** en contratos, presupuestos, apuntes y catálogo
(facturas muestra el total filtrado fuera de la tabla). Catálogo empieza por "Ref."
(SKU) antes que "Artículo". Trabajos es una `<ul>` custom y proyectos son tarjetas,
no tablas. Contratos pagina con botones Anterior/Siguiente (sin números de página);
trabajos y proyectos no muestran paginación.

**Top 10 violaciones (por impacto):** 1) carga pelada; 2) modal comodín (>5 campos)

- `FormDialog` en 2 columnas; 3) `window.confirm`; 4) modal-sobre-modal por diseño;

5. tablas de dinero sin totales; 6) factura y editor de presupuesto como
   página-sábana; 7) mismo estado, distinto color; 8) dos formas de hacer lo mismo;
6. vacíos mudos e inconsistentes; 10) errores técnicos sin reintento.

## Plan por fases (§7.3, adaptado)

Una PR por fase (o por pantalla grande dentro de la fase). Cada PR: typecheck, lint,
`format:check` y tests afectados en verde, verificación en el dev server, sin cambios
de datos ni migraciones. Si una fase toca comportamiento y no solo presentación, se
dice explícitamente en su PR.

| Fase                                          | Qué                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Pantallas concretas                                                                                                                                                                                                                                      | Señal de "hecho"                                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **1 — Tokens y mapa de estados**              | Un único mapa semántico estado → badge (variante + etiqueta) en toda la app; revisar que ningún color/hex viva fuera de tokens; corregir los conflictos del inventario §4.2 ("Emitida", "Inactivo" de contratos, "Correo por revisar" → warning, `success` decorativo, `outline` mezclado con estados)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `shared/ui/status-badge.tsx`, `contracts/domain/contract-status.ts`, `work-orders/ui/work-status-badge.tsx`, `invoices/ui/invoices-page.tsx`, `superadmin/ui/platform-invoices.tsx`, `catalog/ui/suppliers-page.tsx`, `work-teams/ui/work-team-card.tsx` | El mismo estado tiene el mismo badge en todas las pantallas; ningún hex fuera de tokens                    |
| **2 — Tablas**                                | §4c en las tablas más usadas: totales al pie donde hay dinero; catálogo con "Artículo" primero; paginación visible donde falte (trabajos, proyectos); `tabular-nums` donde falte (clientes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Contratos, presupuestos, facturas, apuntes, catálogo, clientes, trabajos, proyectos                                                                                                                                                                      | Importes alineados y con total; cada tabla con paginación o contador explícito                             |
| **3 — Detalle con pestañas (hecha)**          | Plantilla única de detalle (breadcrumb + título con identificador + KPIs + pestañas con URL) aplicada a las páginas-sábana que quedan. Hecha en la rama `feat/ui-fase3-detalle-pestanas`: detalle de factura (Resumen · Documento · Cobros), editor de presupuesto (borrador: Datos · Partidas · Cobro · Condiciones; publicado: Documento · Gestión) y ficha de empresa en superadmin (pestañas unificadas con el patrón compartido). La página recibe la sección como prop desde la ruta; el documento queda siempre montado oculto para imprimir/descargar desde cualquier pestaña. En creación, el `useBlocker` deja pasar los cambios de pestaña (misma ruta) y el envío con errores navega a la pestaña del primer problema antes de enfocarlo.                                                                                                 | Detalle de factura, editor de presupuesto, ficha de empresa en superadmin; dashboard: no son pestañas, se deja como paneles con resumen arriba                                                                                                           | Cada detalle principal tiene resumen, pestañas compartibles y sin secciones vacías                         |
| **4 — Formularios y overlays (hecha)**        | Decidir por formulario: página / drawer / diálogo / inline (§4a). Hecha en la rama `feat/ui-fase4-formularios-overlays`: `FormDialog` a una columna con descarte en línea (`DiscardConfirm` presentacional, sin segundo overlay); nuevo `FormDrawer` con la misma API sobre `DetailDrawer`; migrados a drawer los 11 diálogos de más de 5 campos (apunte contable, catálogo, cliente, agenda, ausencia, pagos, invitar, proveedor, presupuesto, entrada de material y parte de trabajo); informe de avance (7 campos) y entrada rápida de material (6) se quedan en línea por su flujo (§4a, documentado en la PR); sustituidos los 10 `window.confirm` por `AlertDialog` nombrado (guardias de navegación con `useBlocker` + resolver, descartes de actividad/incidencia/nota/coste, aplicar plantilla y cambiar selección con cambios sin guardar). | Apunte contable (13), catálogo (11), cliente (10), agenda (8), ausencia (7), pagos (7), invitar/proveedor/presupuesto (6); informe de avance (7) y entrada de material (6) en línea                                                                      | Ningún modal con >5 campos; ningún modal encima de otro; crear/editar en drawer                            |
| **5 — Estados**                               | Esqueletos con forma donde hoy hay `<output>` pelado (empezar por las páginas: ficha de cliente, detalle de trabajo, contratos, facturas); vacíos con porqué + siguiente paso y una sola fórmula ("Aún no hay…" + acción con el mismo verbo); errores con lenguaje llano + reintento, sin `error.message` crudo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | ~40 sitios de carga; vacíos de sección (`client-passport-page.tsx`, `visit-field-entries-panel.tsx`, `incident-panel.tsx`, `invoice-payment-history.tsx`…); errores de contratos, presupuestos, facturas                                                 | No existe ninguna pantalla en blanco; vacío ≠ error en ninguna vista                                       |
| **6 — Navegación y teclado**                  | La paleta `Ctrl/⌘+K` **ya existe** (búsqueda + atajos `g`, `/`, `?` en `features/global-search`) — ampliarla a acciones ("Nuevo presupuesto", "Añadir coste"…), no crearla; hacer visibles los atajos en la UI donde falten                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `features/global-search/*`, `src/app/app-frame.tsx`                                                                                                                                                                                                      | Se puede llegar a cualquier registro y a las acciones frecuentes por teclado; un enlace reproduce la vista |
| **7 — Accesibilidad y rendimiento percibido** | Contraste y foco (revisión WCAG AA básica), errores con texto además de color, UI optimista en cambios reversibles con reversión visible, ningún botón permite doble envío                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Toda la app, con pasada por las pantallas tocadas en fases 1–6                                                                                                                                                                                           | Ningún botón permite doble envío; revisión WCAG AA básica superada                                         |

## Propuestas nuevas (para decidir, no implementadas en silencio)

Cada propuesta: problema, cambio, riesgo y qué hay que decidir. Pol decide; ninguna
se ejecuta sin su visto bueno en su PR.

### P1. Paleta de comandos con acciones (no solo búsqueda)

- **Problema:** `Ctrl/⌘+K` ya busca y navega, pero no ejecuta acciones; las tareas
  repetidas (crear presupuesto, registrar coste, cambiar estado) exigen navegar y
  hacer clic.
- **Cambio:** añadir a la paleta existente acciones con nombre de negocio, con
  permisos y contexto (la acción sabe desde dónde se invoca). Sin reescribir la
  búsqueda.
- **Riesgo:** bajo-medio. Hay que decidir qué acciones entran (las 5–10 más
  repetidas primero) y no convertir la paleta en un segundo menú.
- **Decidir:** lista inicial de acciones y si alguna abre drawer directamente.

### P2. Mapa semántico único de estados (fase 1)

- **Problema:** §4.2 del inventario — el mismo estado cambia de color según la
  pantalla y el mismo color significa cosas distintas.
- **Cambio:** un único mapa en `shared/` (estado → variante + etiqueta) usado por
  todas las áreas, incluido superadmin.
- **Riesgo:** medio. Cambia etiquetas visibles (p. ej. el "Inactivo" de contratos
  se desglosa en Borrador / Pausado / Caducado / Cancelado). Es presentación, pero
  los usuarios verán textos distintos; hay que comunicarlo.
- **Decidir:** el mapa exacto estado por estado antes de implementarlo.

### P3. Sistema de drawer para crear/editar en todas las entidades (fase 4)

- **Problema:** crear/editar vive en modales de hasta 13 campos y en páginas, sin
  criterio único; el drawer solo existe en el piloto.
- **Cambio:** `DetailDrawer` como superficie estándar de crear/editar (una columna,
  validación on blur, botón con pending, borrador conservado al cerrar), con
  `FormDialog` reservado a decisiones y tareas ≤5 campos.
- **Riesgo:** medio-alto. Toca los formularios más usados; cada migración es una PR
  pequeña y reversible por entidad (empezar por catálogo y cliente, los más visibles).
- **Decidir:** orden de entidades y si el drawer lleva el guardado de descarte
  dentro del propio drawer (ver P6).

### P4. Esqueletos de carga en vez de pantallas en blanco (fase 5)

- **Problema:** ~40 cargas peladas; dos `return null` mientras cargan.
- **Cambio:** estructura primero (miga + cabecera + pestañas) y esqueleto con forma
  dentro de la pestaña/panel; `PageLoading` donde encaje, esqueletos de fila donde
  ya existen (trabajos, proveedores, equipos) como modelo.
- **Riesgo:** bajo. Es presentación; el riesgo es hacerlo a medias (un esqueleto que
  no imita la forma final se siente más lento que un spinner honesto).
- **Decidir:** nada: aplicar el patrón existente; medir por pantalla.

### P5. UI optimista en cambios reversibles

- **Problema:** cada guardado espera al servidor sin feedback inmediato; el doble
  clic puede duplicar registros donde no hay `pending`.
- **Cambio:** reflejar el cambio antes de la confirmación del servidor (con
  reversión visible si falla) solo en cambios cortos, reversibles y de alta tasa de
  éxito (cambiar un estado, añadir una fila); nunca en pagos ni destructivas; botón
  en `pending` siempre al guardar.
- **Riesgo:** medio. Exige manejo de error con reversión en cada sitio; no se
  aplica a ciegas.
- **Decidir:** qué 3–5 acciones son las primeras (p. ej. cambiar estado de trabajo,
  añadir coste) y cómo se muestra la reversión.

### P6. Resolver el modal-sobre-modal del descarte

- **Problema:** `FormDialog` abre un `AlertDialog` encima de sí mismo cuando hay
  cambios sin guardar (por diseño, en todas las pantallas).
- **Cambio:** la confirmación de descarte pasa a ser en línea dentro del propio
  diálogo (el pie cambia a "¿Descartar los cambios? [Seguir editando]
  [Descartar]") en vez de un segundo overlay.
- **Riesgo:** medio. Toca el componente compartido por ~40 diálogos; hay que
  verificar que ningún diálogo dependa del `AlertDialog` actual.
- **Decidir:** el diseño exacto del pie en línea antes de tocar el componente.

### P7. Selector de densidad en las tablas más usadas

- **Problema:** la densidad es única; los operadores expertos hacen mucho scroll y
  la vista cómoda no existe.
- **Cambio:** cómodo (filas 40–48 px) / compacto (~32 px) en contratos, presupuestos,
  facturas y apuntes, con preferencia guardada; nunca por debajo de 12 px de texto.
- **Riesgo:** bajo-medio. Es presentación, pero añade estado persistente por usuario
  y hay que mantener dos densidades legibles.
- **Decidir:** si la preferencia vive en local o en el perfil del usuario, y en qué
  tablas se ofrece primero.

## Fuera de alcance (por ahora)

- Migraciones y cambios de datos: ninguna fase los necesita.
- Borrar código muerto (`ContractTemplateEditor`, `WeeklyScheduleEditor`,
  `ContractPeoplePicker`): confirmar antes con Pol.
- Superadmin como producto aparte: se aplica el mapa de estados y los patrones de
  tabla, pero su rediseño completo no entra en estas fases.
- La guía general para backoffice y SACMA vive aparte; aquí solo Menos Líos.

## Cómo mantenerla

- **Pestañas navegables en la URL:** guarda también la pestaña secundaria con un
  parámetro validado por la ruta. Cambiar de pestaña añade historial, conserva
  los parámetros de contexto compatibles y no ejecuta acciones. Un enlace
  antiguo o inválido vuelve a la pestaña por defecto.

- **Una sola forma buena** (Linear [Primaria]): cada patrón nuevo que no encaje aquí
  se discute y se añade a esta guía, o no se hace.
- **Revisión por patrón, no por pantalla:** cuando se toque una tabla, se aplica §4c
  completa; cuando se toque un formulario, §4a + validación. No "medio aplicar".
- **Medir lo que duele:** tiempo para añadir un coste / registrar un peso / cambiar
  un estado; nº de modales por flujo; nº de pantallas en blanco vistas en una semana.
  Si la métrica no mejora, el rediseño no funcionó.
