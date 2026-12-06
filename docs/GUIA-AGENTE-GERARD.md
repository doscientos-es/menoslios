# Menos Líos: guía de trabajo para el agente de Gerard

Vas a modificar **una aplicación existente**. Trabaja sobre [doscientos-es/menoslios](https://github.com/doscientos-es/menoslios), no sobre la landing ni sobre el Backoffice de Doscientos. Tu objetivo es resolver lo que pida Gerard con el menor cambio completo posible: interfaz, datos, permisos y pruebas cuando correspondan. No crees una segunda app para resolver un flujo que ya existe.

## 1. Antes de escribir código

1. Lee el [AGENTS.md del repo](https://github.com/doscientos-es/menoslios/blob/main/AGENTS.md), la [guía de desarrollo](https://github.com/doscientos-es/menoslios/blob/main/docs/DESARROLLO.md) y `package.json` de la rama actual. Si hay tarea de Jira, lee también criterios y comentarios. Usa **Jira de Doscientos**, no el de Mesalvo.
2. Revisa `git status --short`. Parte de `main` actualizado en una rama propia (por ejemplo `feat/DEV-123-editar-centro` si esa clave existe). Si el checkout tiene trabajo de otra persona, no lo sobreescribas: usa un worktree aparte.
3. Sigue primero el recorrido que ya existe: **ruta → feature → consulta/mutación → repositorio o RPC → permisos**. Busca una pantalla parecida y copia el patrón, no el código. Aclara quién puede hacer qué y qué datos cambian. Si solo cambias la interfaz, no toques base de datos, auth ni infraestructura.
4. Si el entorno no tiene credenciales autorizadas, trabaja con fixtures. No copies credenciales, datos ni configuración de SACMA, Sardà u otro proyecto.

## 2. Arquitectura: dónde poner cada cosa

Menos Líos usa **React + TypeScript + Vite + TanStack Router + TanStack Query + Tailwind v4**. Es una SPA con API en **Cloudflare Workers** y backend **Supabase**. No lo migres a Next.js ni a TanStack Start por una mejora funcional.

| Ubicación                                     | Responsabilidad                                                                                                                                                |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/routes/`                                 | Rutas finas: params y filtros de URL tipados, acceso a la página y composición. TanStack genera `src/routeTree.gen.ts`; no lo edites a mano.                   |
| `src/features/<dominio>/ui`                   | Pantallas, formularios y componentes del negocio. Mantén las consultas y mutaciones fuera de las piezas puramente visuales.                                    |
| `src/features/<dominio>/application`          | Casos de uso, consultas, mutaciones y coordinación. Sigue las convenciones del vertical que estés tocando.                                                     |
| `src/features/<dominio>/domain`               | Tipos y reglas de negocio puras, cuando existan. No metas reglas de negocio en JSX.                                                                            |
| `src/features/<dominio>/infrastructure`       | Repositorios, adaptadores, RPC y mapeo de filas. Deja una API pública pequeña en el `index.ts` de la feature; no importes sus tripas desde otra.               |
| `src/app/` y `src/shared/`                    | Shell y proveedores de la app; utilidades y UI transversal. No conviertas `shared` en un cajón para código de una sola feature.                                |
| `cloudflare/`, `api/`, `server/`              | Entradas y lógica de servidor. Si añades una ruta HTTP, comprueba cómo la registra `cloudflare/worker.js`. No importes módulos de servidor desde el navegador. |
| `supabase/migrations/`, `supabase/functions/` | Migraciones SQL versionadas y funciones Edge existentes. Revisa también cron, webhooks y entradas públicas antes de dar algo por muerto.                       |

**Ejemplo:** añadir un filtro a Clientes. Empieza en `src/routes/clientes.index.tsx` y `src/features/clients/`. Valida el filtro en la URL si debe sobrevivir a recarga, añádelo a la clave de la consulta y reutiliza la tabla y los filtros de la app. No crees otro cliente Supabase ni otra tabla para guardar el filtro. Si la lista pagina en servidor, filtra antes de paginar; no filtres solo los registros visibles en una página.

### Consultas, guardados y PWA

- Usa TanStack Query para estado remoto: claves que separen empresa y, cuando corresponda, usuario, filtros y paginación. Reutiliza las opciones de consulta existentes e invalida solo los recursos afectados. No dupliques resultados en un store global.
- Valida en la frontera de entrada con los esquemas del proyecto (Zod donde ya se use). Usa tipos estrictos; no hagas pasar un objeto sin validar con `as` o `any`. Reutiliza las reglas existentes de cantidades, impuestos, horas y estados en vez de calcularlas de nuevo en el componente.
- Al guardar, evita el doble envío, conserva los datos si hay error y navega solo al confirmarse. Si una operación requiere varios cambios inseparables, resuélvela como una operación atómica. Haz idempotentes los reintentos de operaciones que podrían duplicar registros.
- Mantén el shell al navegar; pon el skeleton en la zona que cambia. No rompas la PWA: no añadas cachés de datos privados sin una política explícita y no muestres «Guardado» para una acción que solo está en cola. Exponer offline o cambio de empresa requiere probarlo.

## 3. UI, autenticación y archivos: reutiliza Doscientos

### Interfaz: `@doscientos/ui`

Consulta la [guía para agentes](https://github.com/doscientos-es/ui/blob/main/AGENT-GUIDE.md), las [guías de diseño](https://github.com/doscientos-es/ui/blob/main/DESIGN-GUIDELINES.md) y el [Storybook](https://ui.doscientos.es). Busca primero cómo importa la app la pieza en la **versión instalada**: botones, campos, tablas, tabs, menús, diálogos, avisos y skeletons. Usa tokens y estilos de Menos Líos; no instales otro kit ni clones componentes del Storybook. Una ficha de cliente o un editor de presupuesto es UI de la app; una primitiva reutilizable ausente se propone en un PR separado a `doscientos-es/ui`.

Diseña **primero para móvil**. Una acción principal por vista; agrupa las secundarias en un menú con nombre accesible. Usa el título en la cabecera existente, sin repetirlo en el cuerpo ni añadir rótulos decorativos. Comprueba foco, teclado, contraste, scroll y nombres largos. Una pantalla con datos debe distinguir carga, vacío, error recuperable y falta de permisos; si hay botones de solo icono, dales nombre. Mantén el castellano de producto y el vocabulario de la pantalla.

### Autenticación y autorización: Supabase + Doscientos Auth

- Para editar una pantalla existente, **reutiliza** `src/features/auth/`, las guardas y el cliente de navegador de `src/shared/lib/supabase/`. No crees otro cliente ni otro mecanismo de sesión.
- Si la tarea introduce una pieza de auth reutilizable o migra una existente, consulta [doscientos-es/auth](https://github.com/doscientos-es/auth): `@doscientos/auth-core` para contratos y permisos tipados; `@doscientos/auth-supabase` como adaptador. **No son dependencias directas de Menos Líos en el `package.json` revisado**: añadirlas es una integración deliberada, no un supuesto ni una reescritura incidental. La UI de login pertenece a `@doscientos/ui`.
- El servidor valida identidad, pertenencia a la empresa activa, rol y alcance del registro. Supabase **RLS** aplica esas reglas también a las llamadas directas y a cada operación, incluida lectura. Un botón oculto o una ruta protegida no son autorización. No confíes en la empresa, rol o importe enviados por el cliente: valida contra sesión y datos persistidos.
- Si cambias permisos, prueba con datos ficticios: rol permitido, rol denegado y usuario de otra empresa. Conserva el comportamiento de superadmin y no amplíes permisos de rebote.

### Archivos: Doscientos Files + Supabase Storage

- Usa [doscientos-es/files](https://github.com/doscientos-es/files): `@doscientos/files-core` para contratos y validación y `@doscientos/files-supabase` para Storage. Ya están instalados. Reutiliza `src/shared/lib/supabase/browser-file-storage.ts` y el repositorio de la feature. El adaptador usa la sesión existente; no necesita claves nuevas.
- Valida tamaño y tipo permitido; usa el bucket privado y el esquema de rutas de la feature. Los enlaces de descarga deben estar autorizados y ser temporales cuando corresponda. Verifica los permisos sobre el registro y sobre el objeto, y no sobreescribas archivos ajenos. El portal público conserva su validación de enlace y firma en servidor; no lo conviertas en un bucket público.
- Si un flujo tiene un motivo documentado para usar el SDK directamente (p. ej. listar justificantes o comprobar reintentos), preserva ese contrato. No reescribas otros adjuntos aprovechando un cambio pequeño.

## 4. Supabase y despliegue

- **Menos Líos:** [app.menoslios.com](https://app.menoslios.com) se sirve desde Cloudflare Workers. Consulta [cloudflare/README.md](https://github.com/doscientos-es/menoslios/blob/main/cloudflare/README.md) y `wrangler.jsonc`. Auth, PostgreSQL, Storage y funciones Edge viven en Supabase. Si la tarea toca el conector ChatGPT, consulta también `wrangler.mcp.jsonc`: es un Worker aparte.
- **SACMA y Sardà usan Render para la app. Resend es correo, no hosting.** No cambies Menos Líos de proveedor ni copies sus pipelines. Usa la configuración real del repo, no supongas Heroku.
- Las `VITE_*` son **públicas** y quedan en el bundle al compilar. URL y clave _publishable_ de Supabase van ahí cuando las necesita la SPA. Claves de servidor, pagos o email van en el almacén de secretos del runtime correspondiente (Worker o Supabase), nunca en Git, `.env.example`, logs o código cliente.
- Si hace falta SQL, añade una migración nueva; no edites una aplicada. Haz el cambio compatible con la versión anterior cuando pueda haber despliegues desfasados; comprueba impacto, RLS, índices necesarios y si hay datos que rellenar. Para aplicar cambios, sigue `AGENTS.md`, verifica el proyecto exacto de Menos Líos (conexión Supabase-05) y la autorización del cambio. **No crees ramas de pago ni un Supabase nuevo**. Si la tarea no autoriza tocar producción, deja la migración revisable en el PR; nunca uses producción como banco de pruebas.
- No pruebes cobros reales, no envíes correos ni documentos a clientes y no actives integraciones para «ver si funciona». Usa fixtures o sandbox autorizado. Si el cambio afecta una acción externa de Lía, conserva la confirmación explícita de usuario.

## 5. Validación y entrega

Desde la raíz, usa Node **22.18+** y el pnpm fijado en `package.json` (9.15.2 al revisar). Copia `.env.example` a `.env.local` solo si necesitas arrancar con un entorno autorizado o simulado; Vite no levanta Supabase.

```sh
pnpm install --frozen-lockfile
pnpm dev
# En otra terminal, o al terminar de revisar la interfaz:
pnpm quality
pnpm build
```

- Ejecuta primero el test focal del cambio con Vitest; añade una regresión para el bug o una regla nueva, no un test para cada detalle visual. Para UI, prueba la acción completa en navegador a ancho móvil y escritorio. Si afecta API/portal, usa los smoke locales de Workers de la guía; si afecta MCP, añade `pnpm test:worker:mcp`.
- Para un formulario, comprueba éxito, datos inválidos y fallo de guardado sin perder cambios. Para cambios de acceso, comprueba los casos denegados, no solo el camino feliz. Usa acceso y datos ficticios. Indica lo que no pudiste probar; no lo des por validado.
- Sube una rama y abre PR con objetivo, capturas si cambia la UI, pruebas ejecutadas y nota sobre migraciones/funciones si aplica. Vincula la clave Jira cuando exista. Mantén un tema por PR y deja que CI gestione versión y changelog según su workflow.
- No des por desplegado lo que solo está en un PR o compilado. No hagas merge ni publiques por tu cuenta salvo que te lo hayan pedido y estén verdes los checks. Si hubo despliegue autorizado, comprueba el dominio, la versión y el flujo relevante sin tocar datos reales de clientes.

**Entrega al terminar:** enlace al PR, qué puede hacer ahora la persona usuaria, cómo lo probaste y cualquier paso pendiente. Si falta una decisión que afecte permisos, datos o cobros, deja el resto listo y plantea una pregunta concreta.
