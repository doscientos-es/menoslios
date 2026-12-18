# MCP de Menos Líos para ChatGPT

El Worker MCP se despliega por separado de la aplicación. La publicación del paquete en el directorio de ChatGPT requiere su propia revisión.

## Qué autoriza la conexión

- Usa una sola empresa, elegida explícitamente. Las herramientas de oficina requieren que seas propietario o administrador y tengas acceso vigente a Lía en esa empresa. Los técnicos con acceso a Lía trabajan sobre sus visitas asignadas o las de su equipo, con permisos opcionales de jornada. Forma parte del mismo módulo, sin alta o precio aparte. No consume créditos de Lía: las consultas son directas y las propuestas las prepara el cliente MCP.
- Además de clientes y agenda, hay permisos separados para consultar proyectos y rentabilidades; el permiso de oficina permite consultar trabajos, presupuestos, catálogo y stock con resultados acotados. Las conexiones anteriores deben volver a autorizar para usar las nuevas herramientas.
- Con permisos específicos de escritura, puede crear y modificar clientes y presupuestos en borrador, incluidas partidas existentes. Comprueba posibles clientes duplicados por NIF, correo o teléfono. La creación del presupuesto y sus partidas es atómica; requiere IVA, fecha y precios explícitos. No modifica presupuestos publicados.
- También puede proponer partidas de un presupuesto y devolver un enlace de revisión. La propuesta temporal está vinculada al usuario y empresa que la solicitan, caduca a los 15 minutos y no se guarda en el catálogo, clientes ni presupuestos. Esta propuesta temporal solo se guarda si el usuario abre el editor y confirma; la herramienta de creación directa es independiente. También puedes preparar un trabajo desde una conversación pegada o un parte desde una nota dictada en ChatGPT. La revisión mediante enlace sigue disponible. Con el permiso adicional también puedes guardar anotaciones desde ChatGPT. no se programa nada automáticamente, no se envían documentos ni se emiten facturas.

Conectar usa la sesión habitual de Menos Líos, incluso su opción de Google. El botón de consentimiento explica destino, datos y tiempo. ChatGPT recibe un token **opaco** del Worker, ligado exactamente a `https://mcp.menoslios.com/mcp`. Dura como máximo 15 minutos, o menos si caduca antes la autorización de Menos Líos; no tiene refresh token. Desconectar en ChatGPT elimina la copia del cliente; la conexión también caduca por sí sola. Volver a autorizar para ese cliente y recurso sustituye la autorización anterior. No hay token que copiar.

El Worker comprueba la sesión de Menos Líos con Supabase Auth al autorizar, guarda temporalmente la prueba de usuario cifrada dentro del grant (Cloudflare OAuth Provider) y usa esa prueba internamente para consultas con RLS. No recibe ni guarda el refresh token de la app, y jamás devuelve su JWT al cliente MCP. Cada consulta valida la membresía, el rol y el mismo acceso que usa Lía (`ai_my_access`), sin lista manual de empresas. Ninguna herramienta acepta la empresa como argumento; no hay credenciales de servicio o de administración de Supabase.

## Flujos de uso

### Clientes

`buscar_clientes` permite resolver por nombre, listar y pedir los últimos dados de alta.
Para «¿Cuál es el último cliente que hemos añadido?» basta una llamada con
`{ "order": "newest", "pageSize": 1 }`. «Último» significa fecha de creación de la ficha,
no de edición ni de un presupuesto. El orden alfabético y las páginas de 50 siguen siendo
los valores por defecto. El resultado contiene nombre, identificador y fecha de alta, sin
contacto. Si hay más, reutiliza los mismos filtros y orden con el valor de `nextPage`.

También está `ver_ficha_cliente`: enlaza a la ficha real de un cliente activo y
muestra hasta 20 centros activos con su localidad. Si hay más, el enlace lleva a la
ficha completa. Un identificador inexistente, archivado o de otra empresa no
devuelve una ficha.

### Agenda

`consultar_agenda_periodo` recibe `from` y `to` en formato ISO (días locales,
ambos incluidos), con hasta 31 días. Devuelve visita, cliente, centro, horario y estado.
Si una página de 50 está llena, usa `nextPage` con las mismas fechas y detente cuando
no haya más filas. La consulta de un solo día sigue siendo compatible.

### Alcance actual en el código

- **Clientes y presupuestos:** búsqueda y listado, detalle de presupuesto, altas y ediciones
  de cliente, creación y edición acotada de presupuestos en borrador, y propuesta para revisar.
- **Operaciones:** agenda por fechas, búsqueda de trabajos y proyectos, preparación de trabajos
  y de partes de visita. Preparar no equivale a programar, cerrar ni enviar.
- **Oficina:** búsqueda de catálogo, stock y rentabilidad de proyectos, con permisos separados.

### Probar la jornada y la cola de facturación

Conecta de nuevo la empresa y selecciona los permisos opcionales que necesites. Cambiar de empresa desmarca los permisos. Si el cliente solicita una lista fija de permisos, actualiza el paquete o la configuración antes de conectar.

1. «¿Qué visitas tengo hoy? Ordénalas por hora local y dime dónde ir». Con `visits:day`, `consultar_jornada` devuelve páginas de 50 visitas y hasta 500 caracteres de notas por visita. Oficina ve la agenda de empresa. `leer_parte_visita` devuelve el parte abierto que consta en servidor.
2. «Quiero empezar la visita de las diez». `proponer_inicio_visita` usa la versión de la visita planificada. Si la empresa exige ubicación usa la app.
3. «He cambiado el filtro en 40 minutos. Falta comprobar la presión mañana. Enséñame cómo queda». `proponer_anotacion_parte` conserva la lista de comprobación y el texto previo. Tiempo y materiales son texto, sin movimientos de stock.
4. Tras revisar, confirma el cambio. Las dos propuestas requieren `visits:write` además de la lectura. `confirmar_cambio_visita` recibe un identificador temporal vinculado al usuario y empresa y una confirmación afirmativa. La propuesta caduca en cinco minutos. ChatGPT debe pedir el sí en conversación. El servidor comprueba la propuesta y los permisos, pero no puede verificar el diálogo. Si cambia la revisión, vuelve a leer antes de proponer. Revisa los datos locales, fotos y cierre en la app.
5. «¿Qué trabajos terminados están pendientes de facturación y qué los bloquea?». Con `billing:read`, `consultar_trabajos_por_facturar` comparte la cola de Lía. Examina hasta 200 trabajos recientes o uno concreto, en páginas de 20 y hasta 10 conceptos por trabajo. Respeta las marcas de resultados parciales. No emite ni envía documentos.

### Siguientes entregas propuestas

| Prioridad | Flujo                            | Prueba de aceptación                                                                                                                                                                      |
| --------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1         | Continuidad de la conexión       | Renovación limitada y revocable sin volver a iniciar sesión a los 15 minutos. Comprobar rotación, cambio de empresa y retirada de permisos; no almacenar el refresh token de la app.      |
| 2         | Presupuesto completo en borrador | Añadir o quitar partidas con precios conocidos, ver el antes y después y guardar un borrador de forma idempotente. Nunca publicar ni enviar automáticamente.                              |
| 3         | Facturas, cobros y contratos     | Consultar vencidas, cobros pendientes y próximas visitas/renovaciones con permisos específicos, moneda e importes coherentes, y enlace al registro exacto. No emitir ni registrar cobros. |

Antes de añadir herramientas, verificar permisos por operación y por empresa, paginación,
fechas y estados, respuestas sin resultados y revocación del acceso. Para acciones con
efecto externo (enviar, emitir, publicar, cambiar permisos), conservar la revisión y
confirmación explícita de la aplicación. La prueba final será ejecutar los flujos desde una
conexión de prueba de ChatGPT además de probar el Worker, sin datos ni comunicaciones reales.

## Verificación sin publicar

```sh
pnpm install --frozen-lockfile
pnpm test server/mcp
pnpm test:worker:mcp
```

El smoke test empaqueta con `--dry-run` y ejecuta el Worker local con Cloudflare workerd y servicios ficticios, sin publicar. El test comprueba el canje PKCE con una aserción de cliente firmada (CIMD, private_key_jwt), permisos y aislamiento. La compilación habitual de la app sigue usando `wrangler.jsonc`; es un Worker aparte en el mismo repositorio.

## Despliegue del Worker

1. Fusionar y desplegar la app de Menos Líos con la ruta `/conexion-chatgpt`; verificar que inicia sesión y no la incrusta un tercero. No reutilizar la configuración de hosting de la app para el Worker.
2. En la cuenta Cloudflare de `menoslios.com`, crear un namespace KV exclusivo de OAuth para este Worker, p. ej. `pnpm exec wrangler kv namespace create menoslios-mcp-oauth`. En una copia local **no versionada** de `wrangler.mcp.jsonc` en la raíz, sustituir el ID de ejemplo por el ID real. Reutilizar solo el namespace ya asignado a este Worker en el mismo entorno.
3. En esa copia, añadir a `vars`: `MCP_SUPABASE_URL` con la URL del proyecto Menos Líos, `MCP_SUPABASE_PUBLISHABLE_KEY` con su clave publicable `sb_publishable_…`. No configurar `MCP_ALLOWED_COMPANY_IDS`: el acceso se resuelve en Supabase para cada empresa. Mantener `MCP_ENABLED=false`. No introducir una clave secreta, `service_role` o contraseña.
4. Ejecutar `pnpm exec wrangler deploy --config wrangler.mcp.local.jsonc` y añadir el **Custom Domain** `mcp.menoslios.com` para ese Worker en Workers & Pages → Settings → Domains & Routes. Cloudflare crea el DNS y certificado; no añadir un CNAME manual. Mantener desactivados `workers.dev` y previews. Si existe otro registro con ese nombre, resolverlo antes de seguir, no reemplazarlo automáticamente.
5. Con el dominio confirmado, poner `MCP_ENABLED=true` en la configuración de despliegue y desplegar de nuevo. Comprobar `/healthz`, `/.well-known/oauth-authorization-server`, `/.well-known/oauth-protected-resource/mcp` y que una llamada a una herramienta sin token no devuelve datos. No activar registros de URLs ni cuerpos de OAuth o MCP.
6. Crear el MCP personalizado en un workspace permitido de ChatGPT: URL `https://mcp.menoslios.com/mcp`, OAuth, **CIMD** y callbacks exactos. El piloto solo admite `https://chatgpt.com/oauth/client.json` y `https://chatgpt.com/connector_platform_oauth_redirect`. Si la UI muestra variantes ligadas a una conexión, verificar la identidad del emisor y configurar ese par exacto antes de desplegar; no aceptar URLs arbitrarias. No requiere activar Supabase OAuth Server ni DCR.
7. Validar en ChatGPT real: comprueba las herramientas publicadas, conecta con un propietario/admin con Lía, elige una empresa sin datos reales y prueba las lecturas y la revisión de presupuestos. Comprueba que otra empresa, un técnico, un admin sin Lía o un usuario que pierde acceso a Lía no reciben datos. Comprueba también el vencimiento, cancelar y desconectar. Verificar que la prueba de Supabase no aparece en el canje ni en resultados. Probar también el retorno a la pantalla de consentimiento por el login de Google y por email si aplica.
8. Para parar: redeplegar con `MCP_ENABLED=false` o retirar el Custom Domain. No tocar el DNS ni la aplicación principal. No publicar el plugin para otros usuarios hasta validar OAuth en un navegador real, permisos y recuperación de errores.

Para preparar el ZIP, verificar el dominio y completar la revisión, sigue la [guía del directorio de ChatGPT](MCP-CHATGPT-DIRECTORIO.md). Para sesiones más largas y revocación por conexión en Ajustes, diseñar una credencial interna de alcance mínimo dedicada; no prolongar indefinidamente el JWT de la app ni almacenar su refresh token.

Referencias: [MCP personalizado en ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server), [autenticación](https://developers.openai.com/plugins/build/auth), [publicación](https://developers.openai.com/plugins/deploy/submission), [Cloudflare OAuth Provider](https://github.com/cloudflare/workers-oauth-provider), [Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
