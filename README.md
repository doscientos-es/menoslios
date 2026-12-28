# Menos Líos

Menos Líos es una aplicación multiempresa de Doscientos para autónomos y empresas de
servicios e instalaciones. Reúne la gestión comercial, la planificación de visitas,
el trabajo de campo y el seguimiento de facturas y cobros.

El frontend es React y TypeScript. Cloudflare Workers sirve la aplicación y su API;
Supabase aporta Auth, base de datos, Storage y funciones Edge. Para empezar a trabajar
en el repositorio, consulta la [guía de desarrollo](docs/DESARROLLO.md).

## Qué permite hacer

| Área                       | Funcionalidad                                                                                                                                                              |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clientes y catálogo        | Clientes, contactos, ubicaciones, instalaciones, equipos y conceptos reutilizables.                                                                                        |
| Presupuestos               | Preparar propuestas, publicarlas y registrar la respuesta del cliente o una aceptación manual. La oficina puede convertir una propuesta aceptada en un trabajo o contrato. |
| Contratos                  | Configurar contratos recurrentes, sus trabajos, frecuencias, visitas y periodos de facturación.                                                                            |
| Planificación              | Consultar conjuntamente las visitas de contratos y las independientes, revisar partes y acceder a trabajos anteriores sin contrato.                                        |
| Trabajo de campo           | Consultar visitas asignadas en **Mi jornada**, registrar partes, mediciones, actividades, fotos e incidencias y completar visitas.                                         |
| Facturación y contabilidad | Revisar borradores, emitir facturas, registrar cobros y gastos, y consultar costes y márgenes provisionales.                                                               |
| Equipo                     | Gestionar miembros, equipos de trabajo y vacaciones.                                                                                                                       |

Los informes cerrados pueden compartirse mediante enlaces temporales revocables,
correo y PDF. Las visitas no emiten facturas. En contratos activos, el vencimiento
del borrador programa su emisión automática diaria, su envío por email al cliente
y un aviso a los administradores. Los vencimientos anteriores a la activación de
esta automatización quedan para revisión manual; los contratos inactivos no se emiten.

Al crear un presupuesto puedes elegir **Tabla de precios** o **Por secciones**.
El segundo formato permite añadir títulos con descripciones, bloques de precios,
tablas de trabajo y listas; ordenar, duplicar o eliminar secciones y marcar saltos
de página para imprimir o guardar un PDF de varias páginas. Las tablas de trabajo
son contenido de la propuesta: no programan visitas ni cambian la facturación.
Ambos formatos comparten las partidas y los cálculos económicos. La publicación
conserva el contenido acordado, también en el enlace del cliente.

Los contratos se muestran en una tabla con acciones por fila. Un administrador
puede **Marcar como firmado** y adjuntar un PDF firmado en papel (hasta 15 MB),
en ese momento o después. El documento es privado y no puede sustituirse.
Al firmar se asigna una persona o equipo a cada trabajo y se vincula cada tarea
de «Servicios» del presupuesto aceptado con su trabajo. Las tareas pueden heredar
el responsable del trabajo o tener varias personas o un equipo propios. Todas las
asignaciones se guardan junto con la firma; no se permiten responsables de otra empresa.
Registrar esta conformidad no activa el contrato ni programa visitas, y no
equivale a una firma digital del cliente.

**Estado:** el repositorio contiene funcionalidad en evolución. La existencia de
código o migraciones no garantiza su despliegue ni su validación en un entorno.
Consulta la [guía de uso](GUIA_DE_USO.md) para orientarte y el
[registro de decisiones pendientes](docs/FLUJO_OPERATIVO.md) para los límites de producto.
Comprueba siempre el entorno antes de afirmar que una capacidad está disponible.

### Del dictado al parte

En **Mi jornada → Abrir parte → Preparar parte con Lía** puedes dictar o escribir una nota
y elegir hasta dos fotos. Si el navegador no ofrece dictado local en español, puedes grabar
y decidir si envías el audio al proveedor de IA para transcribirlo. La propuesta separa
trabajo, tiempo, material, incidencias y próximos pasos; no registra consumos ni tiempos
por su cuenta. Al añadirla, el texto queda en el borrador local y las fotos en la cola de
**Fotografías**, pendientes de envío manual. Pide la propuesta, revísala y guarda el parte
con su acción habitual. Lía no lo guarda, cierra ni envía al cliente.

### Materiales de una visita

En **Mi jornada → Parte de visita → Añadir material rápido**, el técnico puede elegir un material
del catálogo de la empresa (solo nombre y unidad) o escribirlo. Se registra el consumo con cantidad
editable. La marca opcional **Marcar para revisión de oficina** se ve al abrir el parte en
**Trabajos → Partes por revisar**. Las correcciones conservan el historial pero la oficina ve la
última cantidad marcada. La marca no se incorpora al informe público, no mueve stock ni factura.
Si no se puede enviar, el registro queda pendiente en el dispositivo hasta un reintento manual.

### Incidencias de asignación

En **Trabajos → Planificación → Por resolver**, la oficina puede revisar las visitas
planificadas de hoy y mañana que no tienen persona ni equipo, o que coinciden con
una ausencia aprobada de la persona asignada. Desde ahí se abre el formulario de
reprogramación existente. La bandeja no confirma cobertura de equipos ni presenta
una asignación o ausencia como comprobada si sus datos no están disponibles.

### Calendario del equipo

En **Trabajadores → Calendario**, un administrador puede consultar la semana completa
o filtrar por equipo o trabajador. En móvil se puede elegir el día y filtrar por turno,
ausencias y falta de horario. Una ausencia aprobada deja de contar como turno; una
solicitud pendiente se señala, pero no retira el turno previsto. La fecha y el alcance
se conservan en el enlace. Las ausencias confirmadas y pendientes se distinguen del
horario semanal habitual; no se solicitan sus motivos ni comentarios para esta vista.
Los enlaces de gestión llevan a Horarios o Vacaciones respetando el filtro de persona
o equipo. El calendario no modifica solicitudes, turnos ni citas y no es un registro de fichajes.

### Acceso y seguridad

La interfaz distingue administrador y usuario: el primero gestiona la empresa;
el segundo accede a sus visitas asignadas, vacaciones y ajustes personales. La
pertenencia y los datos están asociados a una empresa. Los controles de interfaz
no sustituyen las políticas RLS de Supabase ni las comprobaciones del servidor.

## Catálogo de planes

Los precios, módulos y asientos se gestionan en **Superadmin → Planes y precios**.
El alta y la landing leen el catálogo activo; las cifras y los planes escritos en
documentos comerciales anteriores no son una oferta vigente. Consulta el
[catálogo público y sus reglas](docs/producto/CATALOGO_PUBLICO.md).

## Recorrido principal

1. La oficina registra el cliente y prepara un presupuesto con los conceptos del catálogo.
2. Publica la propuesta y registra su aceptación. Después puede convertirla manualmente
   en el trabajo o contrato elegido, conservando la versión aceptada.
3. Desde **Contratos** configura los trabajos contratados; desde **Planificación**
   organiza conjuntamente visitas recurrentes e independientes y revisa los partes.
4. El usuario asignado realiza la visita desde **Mi jornada** y completa el parte.
   La vista de hoy muestra la siguiente visita con acceso al destino y a su ficha.
   Cuando no queda ninguna hoy, se consultan los próximos 7 días. La **Ficha de
   llegada** reúne el cliente, el centro y la dirección de la visita con acceso a
   Maps y copia de la dirección. En **Clientes → ficha del cliente → Centros de
   trabajo → Llegada para técnicos**, la oficina puede compartir indicaciones de
   entrada/aparcamiento y un teléfono de trabajo por separado. Ambas opciones están
   desactivadas al crear la ficha. Solo se muestran en visitas abiertas asignadas;
   no se copian ni consultan contactos internos ni notas privadas del centro.

   **Partes pendientes en este dispositivo** permite retomar borradores de visitas
   todavía asignadas. No se sincronizan entre dispositivos y se eliminan al cerrar
   sesión. Guarda el parte para enviarlo a la empresa.

   Usa **Preparar jornada sin conexión** antes de salir: carga hasta 20 visitas
   abiertas asignadas de un día. Si no marcas **Guardar en este dispositivo de
   confianza**, la copia solo vive en la pestaña. Si lo marcas, tras una primera
   carga con conexión, podrás reabrir **Mi jornada** sin red y consultar la fecha
   de actualización o editar notas. Se guarda una sola jornada, hasta 24 horas,
   y únicamente se muestra con la misma sesión local vigente. No se descargan
   direcciones, contactos ni notas de centro. No usar en dispositivos compartidos.

   **Guardar para enviar** conserva un parte local. Si activas **Enviar los partes
   pendientes al volver**, los partes que hayas puesto expresamente en esa cola
   se intentan con Mi jornada abierta en primer plano. Cada envío revalida la sesión,
   empresa, asignación y versión. Si hay conflicto se conserva el parte para
   revisar. **Recibido** exige una respuesta o acuse exacto del servidor. Con
   permiso se puede mostrar un aviso genérico del dispositivo, no push con la app
   cerrada. No envía fotos ni inicia o cierra visitas. Borrar la copia conserva los
   borradores de parte; cerrar sesión los borra.

   Prueba manual Android pendiente: usar una visita ficticia, preparar la copia,
   forzar modo avión y reabrir desde el icono, confirmar fecha y notas, dejar
   pendiente, volver a conectar con la app abierta y verificar **Recibido**. Si
   se concede permiso, verificar también el aviso del dispositivo. Chromium
   cubre el reinicio offline; no sustituye esta prueba física.

   **Envíos** reúne las fotos, incidencias y registros de actividad locales de las
   visitas asignadas en el periodo consultado. Cada acceso abre la sección exacta
   para reintentar manualmente. Los envíos no se inician automáticamente.
   La visita no se completa mientras haya elementos pendientes en el dispositivo.

   **Historial** permite buscar y consultar los partes cerrados de las visitas todavía
   asignadas, en periodos de 30 días. La consulta es de solo lectura.

   En **Fotografías antes y después** se puede usar la cámara o elegir una imagen,
   indicar su momento y una descripción, y prepararla antes de enviarla de forma
   manual. La galería agrupa por momento, permite ordenar por fecha y enlazar
   una foto de antes con una de después cuando ambas ya están enviadas.
   Separar una pareja no elimina fotografías ni modifica el informe cerrado.

5. El cierre conserva una instantánea del parte, pone en cola su PDF y crea un pendiente
   de revisión de facturación. La oficina revisa los borradores antes de emitir facturas
   y registra los cobros por separado.

Una asignación individual prevalece al resolver el acceso de un técnico; sin ella,
el acceso a una visita de equipo depende de la pertenencia vigente. Las aceptaciones
manuales y la conformidad en papel no deben confundirse con una firma digital del cliente.

## Documentación

- [Guía de uso](GUIA_DE_USO.md): recorrido de oficina y campo. Es una guía fechada;
  algunas etiquetas de navegación y roles han cambiado desde su publicación.
- [Flujo operativo](docs/FLUJO_OPERATIVO.md): objetivos, límites y decisiones pendientes.
- [Índice de documentación](docs/README.md): producto, decisiones y demos históricas.
- [Equipos de trabajo](docs/decisiones/WORK_TEAMS.md) y
  [ausencias y cobertura](docs/decisiones/COBERTURA_DE_VACACIONES.md).

## Desarrollo local

Requisitos: Node.js 22.18 o posterior y pnpm 9.15.2.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Antes del primer arranque, copia `.env.example` a `.env.local` y completa únicamente
las variables públicas de un entorno autorizado. `pnpm dev` levanta Vite, no las
funciones de Cloudflare ni de Supabase. La [guía de desarrollo](docs/DESARROLLO.md)
detalla qué comando usar, cómo ejecutar pruebas sin credenciales y dónde va cada
variable. Los secretos nunca llevan el prefijo `VITE_`.

### Proveedor de IA

La función de servidor usa AI SDK directamente, sin Vercel AI Gateway. Configura en el
entorno de servidor del Worker `AI_PROVIDER` (`google` u `openai`), `AI_MODEL` y la clave de servidor
correspondiente (`GEMINI_API_KEY` u `OPENAI_API_KEY`). Sin `AI_PROVIDER` ni `AI_MODEL`
se mantiene Gemini `gemini-3.1-flash-lite`; para OpenAI el modelo es obligatorio.
Actualiza las variables del entorno de destino y redespliega para aplicar el cambio.
La clave nunca debe llevar el prefijo `VITE_`. No hay cambio automático de proveedor.

El modelo elegido debe admitir salida JSON estructurada y, para adjuntos, imágenes y
PDF. Comprueba calidad, compatibilidad, condiciones de tratamiento de datos y precio
antes de activarlo. Se cuentan los tokens de entrada antes de generar y se limita la
salida, pero esto no garantiza un precio máximo. Configura también presupuestos y
alertas en el proveedor. Las reservas de créditos de Menos Líos se mantienen incluso si
el proveedor falla después de la reserva.

En el chat pueden enviarse hasta cinco imágenes JPEG, PNG o WebP, reducidas en el
navegador, y una nota de voz de hasta 15 s. La grabación y la vista previa no se
suben hasta pulsar Enviar. Los siguientes mensajes no vuelven a enviar adjuntos de
turnos anteriores. El chat no acepta PDF: el procesado de documentos tiene un
circuito separado con sus propios límites.

Con Gemini el modelo recibe directamente el audio validado. Con OpenAI el servidor
usa el mismo proyecto y clave para transcribirlo con `gpt-transcribe` y pasa solo
texto al modelo de chat. Se realiza como máximo una transcripción por turno normal,
incluida en la reserva de un crédito del chat; la transcripción tiene un precio
propio en OpenAI. No crea un archivo persistente en Menos Líos ni cambia de proveedor.

### Integraciones de informes e invitaciones

- **Invitaciones:** `APP_URL` determina el enlace. Para permitir otros orígenes,
  configura `INVITE_ALLOWED_ORIGINS` en Supabase Edge como lista separada por comas;
  permite localhost solo en entornos autorizados. CORS no sustituye la autenticación.
- **Acceso con Google:** habilita Google en Supabase Auth y configura allí el ID y
  secreto del cliente OAuth, sin exponer el secreto al navegador. En Google Cloud,
  añade `https://<referencia-de-supabase>.supabase.co/auth/v1/callback` a los URI de
  redirección del cliente; conserva también el URI de Calendar si se utiliza. En
  Supabase Auth → URL Configuration, permite `https://<dominio-de-la-app>/acceso-google`
  y, para desarrollo autorizado, `http://localhost:5173/acceso-google` (ajusta el
  puerto al de Vite). El registro conserva empresa y referido, pero no crea una
  empresa adicional si la cuenta ya pertenece a una. Google Calendar requiere un
  consentimiento y una conexión independientes; iniciar sesión no lo activa.
- **PDF de partes:** los handlers de la API necesitan `SUPABASE_URL` y
  `SUPABASE_SERVICE_ROLE_KEY` en el servidor. Para la cola, configura también
  `CRON_SECRET` en el Worker con el mismo valor de `cron_secret` en Supabase Vault,
  y `visit_report_pdf_worker_url` en Vault con la URL HTTPS de
  `/api/visit_report_pdf_worker`. El trabajador procesa la cola con reintentos;
  la descarga pública también puede generar el PDF si aún no está disponible.
- **Correo del parte:** configura los secretos Edge `REPORT_DELIVERY_KEY` (32 bytes
  en Base64), `RESEND_API_KEY`, `RESEND_FROM`, `APP_URL` y `CRON_SECRET`. En Vault,
  configura `cron_secret` con el mismo valor y `visit_report_email_worker_url` con
  la URL HTTPS de `visit-report-email-worker`. Conserva la clave de cifrado mientras
  haya entregas pendientes: cambiarla impide descifrar sus enlaces. Los reintentos
  automáticos se detienen tras 23 horas para evitar duplicados fuera de la ventana
  de idempotencia del proveedor.
- **Eventos de correo:** configura `RESEND_WEBHOOK_SECRET` en Edge y registra en
  Resend `/functions/v1/visit-report-email-events` para `email.delivery_delayed`,
  `email.delivered`, `email.bounced`, `email.complained`, `email.failed` y
  `email.suppressed`. Verifica la entrega de eventos con un envío de prueba.
- **Facturas de contratos:** `contract-invoice-issuance` emite diariamente a las
  06:15 UTC; `contract-invoice-email-worker` envía la cola cada cinco minutos.
  Despliega `contract-invoice-worker` con `RESEND_API_KEY` y `RESEND_FROM`.
  La migración crea su credencial en Vault sin exponerla al navegador. El email
  contiene los datos fiscales de la factura, sin PDF adjunto. Los reintentos usan
  una clave estable y se detienen tras ocho intentos o veinte horas desde el primero.
  El aviso **Facturas automáticas** muestra el resultado; emitir no registra un cobro.

Otras integraciones, como pagos o envío de documentos, requieren su propia
configuración y validación. Consulta las funciones correspondientes antes de activarlas.

## Arquitectura y organización

El frontend usa React 19, Vite, TypeScript, TanStack Router y Query, Tailwind CSS
y `@doscientos/ui`. Las funcionalidades se agrupan en `src/features` con capas de
dominio, aplicación, infraestructura e interfaz según sus necesidades. La URL
pertenece al router y la caché remota a TanStack Query.

| Carpeta                   | Responsabilidad                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/app`                 | Router, consultas compartidas y marco de la aplicación.                                                |
| `src/routes`              | Rutas y comprobaciones de acceso. `routeTree.gen.ts` se genera automáticamente.                        |
| `src/features`            | Pantallas y casos de uso por funcionalidad.                                                            |
| `src/shared/domain`       | Tipos y cálculos sin dependencia del proveedor de datos.                                               |
| `src/shared/store`        | Estado heredado y adaptador de Supabase. Se sustituirá gradualmente por comandos y consultas acotadas. |
| `src/shared/ui`           | Componentes compartidos, incluidos estados de carga, error y contenido vacío.                          |
| `cloudflare`              | Entrada del Worker, rutas API propias, assets y adaptadores de runtime.                                |
| `api`                     | Handlers compatibles con Node, utilizados por el Worker; también hay configuración de Vercel.          |
| `server/visit-report-pdf` | Proyección, renderizado y acceso a datos para esos PDF. Usa `@react-pdf/renderer` y `sharp`.           |
| `supabase/migrations`     | Esquema, restricciones, funciones transaccionales y RLS.                                               |
| `supabase/functions`      | Funciones Edge para enlaces públicos, correos, invitaciones y facturación SaaS.                        |
| `supabase/tests/database` | Pruebas SQL con pgTAP.                                                                                 |

El frontend, las funciones Edge y las funciones de PDF están escritos en
TypeScript; no se necesita Python para la generación de PDF.

## Base de datos y pruebas

Para reproducir la validación de CI, ejecuta `pnpm quality`. CI sincroniza y
comprueba el changelog antes del gate y compila Vite una sola vez después del gate.
`pnpm build` conserva TypeScript y changelog para usos independientes, incluido el
build de Cloudflare. Consulta [comandos, hooks y pruebas](docs/DESARROLLO.md#comandos-y-pruebas).

### Base de datos

Las migraciones están en `supabase/migrations` y las pruebas pgTAP en
`supabase/tests/database`. Crea nuevas migraciones con
`supabase migration new <nombre>` y sigue las instrucciones de `AGENTS.md` para
aplicarlas al entorno correspondiente.

La CI no ejecuta las pruebas pgTAP. El historial requiere un replay en orden de
dependencias con versiones sintéticas; no asumas que un reset directo con los
nombres originales es equivalente. Usa solo bases desechables para pruebas,
nunca las enlaces a producción ni uses su historial para reparaciones.

Antes de aplicar cambios a un proyecto con datos, compara esquema e historial,
verifica copias y restauración en staging y prueba los datos existentes. No
ejecutes `db reset` en producción.

## Despliegue y operación

1. Aplica migraciones compatibles y valida RLS, numeración, saldos y datos históricos en staging.
2. Despliega las funciones Edge con sus secretos de servidor y la configuración de JWT indicada en `supabase/config.toml`.
3. Compila el frontend y comprueba el runtime, endpoints y colas según la [guía del Worker](cloudflare/README.md).
4. Comprueba aceptación, envío, factura y cobro con cuentas de prueba separadas.
5. Observa errores de guardado, operaciones pendientes, correo, renovaciones y webhooks. Un error de guardado no equivale a confirmación del servidor.

Las integraciones externas pendientes requieren proveedor elegido, credenciales, pruebas de contrato y validación productiva antes de activarse. La fuente de precios es el catálogo activo, no las etiquetas de interfaz ni el plan comercial histórico.

## Versiones

El workflow valida PR y `main`. Tras validar un push a `main`, el job de
versionado usa `scripts/release-decision.mjs` para conservar una versión elegida
manualmente o incrementar el patch, y publica el tag con el changelog generado.
No publica paquetes npm. Actualiza `CHANGELOG.md` y `src/shared/lib/changelog.json`
con `pnpm changelog:sync`; no los edites manualmente.

### Edición del catálogo de Menos Líos

**Superadmin → Planes y precios** es el editor de la cuota base, asientos
adicionales y precios de módulos. El catálogo de Supabase alimenta tanto el
alta guiada y los cobros para nuevas contrataciones como `/api/public-pricing`,
que lee la landing. La cuota anual base se calcula como 10 mensualidades; cada
asiento adicional se factura por 12 meses. Los módulos se tarifan por empresa
salvo IA (una licencia individual en el alta). Se conservan las condiciones
pactadas y los importes de facturas ya emitidas.

### Incidencias técnicas abiertas

**Superadmin → Incidencias** muestra solo los grupos abiertos: empresa verificada
(o plataforma), área, HTTP, causa normalizada, repeticiones, primera y última
detección y referencia opaca. Se refresca cada 30 s con la pantalla visible. Marcar
un grupo como resuelto elimina la fila; una ocurrencia posterior crea otro grupo
sin historial. Si cambió desde que se abrió la página, la acción no borra los fallos
nuevos. El límite de 5.000 grupos conserva los abiertos y se anuncia en la bandeja.

El Worker de Cloudflare registra únicamente respuestas HTTP 5xx finales de rutas
`/api/` seleccionadas. Solo se asigna una empresa cuando el servidor ya autorizó
esa operación para ella (hoy: sugerencias y chat de IA antes del streaming).
Las peticiones del navegador a Supabase, los fallos en streams HTTP 200 y los
fallos antes de ejecutar el Worker no entran en esta bandeja. No se almacenan
cuerpos, correos, IP, tokens, URL ni errores brutos. El registro es asíncrono y
necesita acceso a la base de datos con el secreto de servidor ya existente:
si faltan el binding o Supabase, la bandeja no es una prueba de salud y se deben
consultar los diagnósticos del despliegue.

## Novedades de producto

La vista editorial lee `src/features/product-updates/updates.json`. Mantiene separado el historial técnico de Git. Edita el JSON mediante una PR siguiendo la [skill de changelog](https://github.com/doscientos-es/skills/tree/main/skills/product-changelog); incluye solo notas verificadas para todos los usuarios. Las capturas aprobadas se guardan en `public/novedades/`. El estado de lectura es una preferencia local por usuario, sin datos de negocio.

Valida el contenido con `node scripts/validate-product-updates.mjs src/features/product-updates/updates.json`.
