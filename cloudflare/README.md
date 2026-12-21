# MenosLíos en Cloudflare Workers

Workers Builds: directorio raíz del repositorio, `pnpm run build` como comando de
compilación y `pnpm deploy:workers` como comando de despliegue de producción. Para
previews, usar `pnpm exec wrangler versions upload`.

Guarda `SUPABASE_MIGRATION_DB_URL` como secreto de **Workers Builds** para producción
con la conexión PostgreSQL directa o el **Session pooler** del proyecto
`vqyicgarlksirpzrngut` en el puerto 5432. El comando aplica las migraciones
versionadas antes de publicar el Worker. Si ese paso falla, Cloudflare conserva
la versión activa. Los cambios de esquema deben ser compatibles con esa versión
durante la publicación.
El frontend necesita `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en
tiempo de compilación, además de las otras variables VITE que se utilicen.

Configurar en el Worker las variables de servidor: `APP_URL`,
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `STRIPE_CLIENT_ID`,
`STRIPE_SECRET_KEY`, `STRIPE_CONNECT_MODE`, `STRIPE_CONNECT_WEBHOOK_SECRET`,
`AI_PROVIDER`, `AI_MODEL` y las claves de IA requeridas por el proveedor. Las claves
privadas deben ser secretos del Worker, no variables `VITE_` ni archivos en Git.
`APP_URL` debe ser el origen HTTPS público de la aplicación. La IA toma ese origen
si no se configura `APP_ORIGIN` de forma explícita; no acepta rutas ni deduce el
origen desde la petición.

En el panel del Worker que sirve el dominio de producción, abre **Settings → Runtime
variables and secrets → Production**. Para `SUPABASE_SERVICE_ROLE_KEY` elige **Secret**;
al guardar, verifica que el valor queda cifrado. No copies al repositorio el bloque
`vars` que propone el panel ni uses variables de compilación para la clave privada.
Si la clave se ha compartido o publicado en texto plano, revócala y guarda otra como
secreto; editar el archivo o el chat no invalida la clave anterior.

`pnpm config:public:check` se ejecuta en CI y antes del build de Vite. Verifica `vars`
de Wrangler y las variables públicas de Vite sin mostrar valores. No valida la
configuración efectiva del panel ni sustituye la comprobación posterior al despliegue.

Antes de mover el dominio, verificar login, datos, chat en streaming, conexión y
webhooks Stripe, generación y descarga de PDF con fotografías, y el procesamiento
programado. El proceso de Supabase usa `visit_report_pdf_worker_url` y `CRON_SECRET`;
verificar su configuración existente y las URL de callback de Stripe y Supabase.
No activar conexiones reales ni mover el tráfico mientras falte alguna comprobación.

El procesamiento de imágenes usa Cloudflare Images; su cuota y coste son independientes
de los de Workers. Solo se transforman las fotos al generar un PDF, sin modificar las
originales. En el plan Images Free hay hasta 5.000 transformaciones únicas al mes;
al agotarlas, las nuevas fallan y los trabajos de PDF se reintentan. Los planes de pago
pueden generar cargos. Workers Free limita la CPU por petición y puede no ser suficiente
para informes: medir con informes reales antes de decidir si se necesita Workers Paid.

Para ejecutar las pruebas locales de Workers y su simulación de Images, ejecutar
`node --test cloudflare/worker-smoke.test.mjs`. No usan Supabase real ni consumen la
cuota de Images. El proyecto `wrangler.probe.jsonc` es solo para pruebas locales y nunca
debe desplegarse. La simulación no sustituye la validación con imágenes reales en Cloudflare.

El portal de cliente utiliza la entrada Vite independiente `/portal-cliente`, sin el
arranque de sesión de la app, y `POST /api/customer_portal` en el Worker. El secreto de
lectura existe solo como fragmento al abrir el enlace y como hash en base de datos; la
API recibe el valor en el cuerpo, calcula el hash y no registra el cuerpo. Reusa los
secretos de servidor `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`. Antes de habilitarlo
verificar la migración de permisos, el Worker y la cabecera de no indexación/no caché
en el dominio de la aplicación. El smoke local, tras compilar, se ejecuta con
`node --test cloudflare/customer-portal-smoke.test.mjs` y usa exclusivamente datos de prueba.
No enviar un enlace real para la verificación.

La solicitud de intervención usa `APP_URL`, `SUPABASE_URL` y el mismo secreto de
**runtime** `SUPABASE_SERVICE_ROLE_KEY`. Poner el secreto solo en Build no lo hace
visible al Worker. Verificar también que la versión publicada tiene el binding
`INTERVENTION_IP_LIMITER` del Wrangler raíz (namespace 8301). El Worker usa el
`CF-Connecting-IP` que añade Cloudflare, nunca cabeceras alternativas aportadas
por el visitante. Si falta el binding, falla o Cloudflare quita la cabecera, aplica
por seguridad un límite agregado de diez peticiones por minuto por aislamiento.
Este límite de emergencia no se comparte entre aislamientos y no guarda IPs; los
límites por invitación y el presupuesto del proyecto siguen aplicándose en SQL.
Los avisos internos de esta ruta identifican el tipo de fallo sin grabar la IP,
la invitación, las credenciales ni el contenido del formulario.

### Diagnóstico de enlaces públicos

Antes de verificar una publicación, se puede reproducir la integración local
desde la raíz del repositorio (Node y dependencias del proyecto instalados):

```sh
pnpm build:assets
pnpm test:worker:smoke
```

Wrangler arranca en modo local y el upstream de las tres rutas públicas apunta
a un servidor de prueba en `127.0.0.1`. No copiar claves de producción para este
paso. El smoke valida una invitación ficticia, el portal con un grant simulado y
la generación y descarga de un PDF real con una foto de prueba. Comprueba
también que los identificadores no emitidos devuelven 404, no un fallo de
configuración. No verifica los permisos ni bindings del entorno desplegado, ni
la entrega de enlaces reales.

La solicitud, el portal de clientes y la descarga del PDF distinguen un enlace no
disponible, una caída temporal y un fallo de conexión en la pantalla. Si nuestro
servidor devuelve un 5xx, añade una referencia opaca en `X-Menoslios-Reference`.
El cliente puede comunicar esa referencia, **nunca el enlace original**.

En el Worker activo, abre **Logs → Live** y reproduce con datos ficticios. Filtra
`menoslios_public_failure` y busca la referencia. No guardes el evento completo:
el diagnóstico de la app solo contiene área, referencia, motivo y, cuando existe,
el estado HTTP de la dependencia. Un mismo motivo reutiliza una referencia hasta
60 s por aislamiento para limitar ruido; si ya había ocurrido antes de conectar
Live, espera ese intervalo para capturarlo al volver a probar. No se activa la
persistencia global de logs.

- `missing_runtime_url`, `missing_runtime_secret`, `missing_runtime_url_and_secret`,
  `invalid_runtime_url`: comprobar primero la versión activa y la configuración
  del Worker, no el formulario ni la base de datos.
- `upstream_http`, `upstream_timeout`, `upstream_transport`, `upstream_payload`:
  la configuración pasó la comprobación local; revisar el estado de Supabase o
  de la dependencia sin copiar cuerpos ni identificadores.
- `missing_runtime_images`, `photo_quota`, `photo_processing_unavailable`,
  `pdf_processing`: revisar la etapa que falló, no regenerar enlaces válidos.
