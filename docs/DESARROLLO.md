# Desarrollo de Menos Líos

## En un clon recién creado

1. Usa Node.js 22.18+ y la versión de pnpm fijada en `package.json`. Instala con `pnpm install --frozen-lockfile`.
2. Para usar la interfaz con datos, copia `.env.example` a `.env.local` y proporciona `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` de un entorno autorizado. Vite no levanta el backend.
3. Ejecuta `pnpm dev`. Para validar código y compilar no necesitas una sesión real, credenciales de servidor ni datos de clientes.

### Configuración por entorno

| Destino                          | Qué va ahí                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Vite / Cloudflare Workers Builds | Variables públicas `VITE_*`. Vite las incorpora al bundle al compilar; cambiar solo el runtime no altera ese bundle.                          |
| Runtime de Cloudflare Workers    | URLs de servidor, bindings y secretos que usan los handlers de `cloudflare/` y `api/`. Configúralos en el Worker, no solo en Build ni en Git. |
| Supabase                         | Auth, funciones Edge y Vault poseen su propia configuración y secretos. No copies claves privadas a la SPA ni las uses en fixtures.           |

Consulta [el contrato del Worker](../cloudflare/README.md) y [las variables de ejemplo](../.env.example). Para pruebas locales usa valores sintéticos, por ejemplo `VITE_SUPABASE_URL=http://localhost:54399` y `VITE_SUPABASE_PUBLISHABLE_KEY=fixture`. Esos valores no se deben desplegar. No ejecutes Wrangler con un fichero de variables que apunte a producción para probar un cambio de desarrollo.

## Comandos y pruebas

| Acción                                             | Comando                                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Gate completo, sin navegador ni Supabase conectado | `pnpm quality` (formato, lint, estructura, tipos, Vitest y el test unitario del Worker)                      |
| Un test TS/TSX o varias suites focales             | `pnpm exec vitest run <ruta>`; si falta memoria, añade `--pool=forks --maxWorkers=1`                         |
| Build independiente, con changelog y tipos         | `pnpm build`                                                                                                 |
| Solo artefactos de Vite, después de validar        | `pnpm build:assets`                                                                                          |
| Worker local y portal, con datos ficticios         | Tras compilar fixtures: `pnpm test:worker:smoke`. Arranca los emuladores locales de forma secuencial.        |
| Navegador, por recorrido                           | `node scripts/check-<recorrido>-browser.cjs`, con el puerto y el arranque indicados al principio del script. |

Por ejemplo, en una terminal Bash (arranca la previsualización y déjala abierta):

```bash
VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture pnpm build:assets
pnpm preview --host 127.0.0.1 --port 4198 --strictPort
```

En otra terminal del mismo clon, ejecuta `node scripts/check-login-scroll-browser.cjs`.

Los guiones de navegador usan Playwright disponible en el entorno de pruebas (`PLAYWRIGHT_MODULE` si no está en el proyecto y `CHROMIUM_PATH` si se usa un Chromium externo). Algunos prueban el build servido con `pnpm preview`, otros levantan Vite o Wrangler; no cambies el puerto sin revisar el guion. No apuntes esos checks a producción. Las pruebas de PostgreSQL con PGlite viven en Vitest; pgTAP en `supabase/tests/database` tiene su recorrido separado y no lo ejecuta CI.

Instala los hooks una vez por clon con `pnpm hooks:install`. El pre-commit corrige únicamente archivos preparados y rechaza archivos parcialmente preparados para no alterar el trabajo sin añadir; el pre-push comprueba tipos. CI es la comprobación completa: genera y verifica el changelog, ejecuta `pnpm quality` y solo entonces `pnpm build:assets`.

## Puntos de entrada que no son código huérfano

- `index.html` arranca la SPA. Cambia rutas en `src/routes/`; Vite genera `src/routeTree.gen.ts`. No lo edites a mano.
- `portal-cliente.html` es la segunda entrada de Vite. `solicitud.html` se añade a través de `scripts/intervention-intake-entry.ts`; no tiene que aparecer en la lista estática de entradas de Vite.
- `scripts/pwa-plugin.ts` emite `sw.js` para el frontend instalado; el service worker se mantiene en `src/app/pwa/`. `public/` sirve recursos estáticos a las entradas web.
- `wrangler.jsonc` apunta a `cloudflare/worker.js`; su tabla de rutas e imports conecta los handlers de `api/` con `server/`. El proyecto `cloudflare/wrangler.probe.jsonc` es un fixture de Workers y no se despliega.
- Cada `supabase/functions/<nombre>/index.ts` puede ser una entrada HTTP/cron que no tiene importador en TypeScript. Lee `supabase/config.toml`, migraciones y referencias de URL antes de deducir que sobra.
- El changelog es generado, pero versionado deliberadamente para servir novedades en la aplicación y conservar las notas de release. No confundas esos archivos con logs locales o `*.tsbuildinfo`.

## Archivos en Supabase Storage

La app reutiliza [Doscientos Files](https://github.com/doscientos-es/files):
`@doscientos/files-core` para validaciones ligeras y `@doscientos/files-supabase`
para subir, descargar y firmar objetos con el cliente autenticado actual. No se
necesitan variables nuevas ni se cambian buckets, claves, RLS o registros de dominio.
Las fotos pendientes siguen en la cola local hasta que la persona pulsa **Enviar**;
los reintentos conservan identificadores y no sobrescriben objetos. Files valida las
rutas de objetos y conserva la causa de los errores del proveedor: solo un conflicto
por objeto existente permite continuar un reintento de subida inmutable. La versión
0.2.0 del adaptador requiere Supabase JS 2.116 o posterior; no se activa el versionado
de Storage ni se modifica la gestión de sesiones.

Los justificantes mantienen el SDK directo para listar de forma ordenada, comprobar
existencia en un reintento de subida y verificar cuántos objetos se borraron. Los
justificantes de más de 6 MiB usan [el transporte TUS de Supabase Storage](https://supabase.com/docs/guides/storage/uploads/resumable-uploads)
con el mismo alcance y políticas de acceso, sin sobrescribir. Tras recargar la
misma pestaña hay que volver a elegir el mismo archivo; solo se conserva el
progreso durante un máximo de 24 horas, no el archivo ni credenciales. El informe público sigue firmando con su propia función Edge tras comprobar el enlace
de acceso; no pasa por el adaptador de navegador.

## Facturación automática al aceptar presupuestos de trabajo

La aceptación pública y la registrada por oficina comparten la transición atómica
`sent → accepted`. El trigger `prepare_first_invoice_draft_on_acceptance` prepara
todos los plazos con importe positivo. Emite los marcados con
`estimate_milestones.invoice_on_acceptance = true` mediante los triggers habituales
de numeración y captura inmutable; los demás permanecen en **Facturas → Borradores**,
sin vencimiento hasta que se revisen y emitan. La factura de aceptación conserva
el vencimiento existente de 15 días. Emitir no registra un cobro ni envía correo.
Si falla la emisión, se revierte también la aceptación y los borradores.

La opción **Facturar al aceptar** se configura al editar el presupuesto y se conserva
en su publicación. Para presupuestos históricos cuyo indicador sea `NULL`, solo
la etiqueta exacta de fábrica «Señal a la aceptación» conserva la emisión automática.
Un `false` explícito la desactiva; no se interpretan descripciones personalizadas ni
se presupone que el primer plazo se cobre a la aceptación. Una señal de importe cero
no adelanta la factura del siguiente plazo. No se modifican presupuestos ya aceptados
ni se generan facturas retroactivas. Los contratos mantienen su facturación por periodo.

Regresión local con PostgreSQL en memoria y datos ficticios:

```sh
pnpm exec vitest run server/stripe-connect/installment-drafts-database.test.ts
```
