# MCP de Menos Líos para ChatGPT

**Estado:** Worker y pantalla de consentimiento implementados en este repositorio. El Worker no se despliega desde CI, está deshabilitado por defecto en el fichero de ejemplo. No está publicado en el directorio de ChatGPT.

## Qué autoriza la conexión

- Usa una sola empresa, elegida explícitamente. Las herramientas de oficina requieren que seas propietario o administrador y tengas acceso vigente a Lía en esa empresa. Los técnicos con acceso a Lía solo pueden preparar partes de visitas asignadas. Forma parte del mismo módulo, sin alta o precio aparte. No consume créditos de Lía: las consultas son directas y las propuestas las prepara el cliente MCP.
- Además de clientes y agenda, hay permisos separados para consultar proyectos y rentabilidades; el permiso de oficina permite consultar trabajos, presupuestos, catálogo y stock con resultados acotados. Las conexiones anteriores deben volver a autorizar para usar las nuevas herramientas.
- Con permisos específicos de escritura, puede crear y modificar clientes y presupuestos en borrador, incluidas partidas existentes. Comprueba posibles clientes duplicados por NIF, correo o teléfono. La creación del presupuesto y sus partidas es atómica; requiere IVA, fecha y precios explícitos. No modifica presupuestos publicados.
- También puede proponer partidas de un presupuesto y devolver un enlace de revisión. La propuesta temporal está vinculada al usuario y empresa que la solicitan, caduca a los 15 minutos y no se guarda en el catálogo, clientes ni presupuestos. Esta propuesta temporal solo se guarda si el usuario abre el editor y confirma; la herramienta de creación directa es independiente. También puedes preparar un trabajo desde una conversación pegada o un parte desde una nota dictada en ChatGPT. Revisas y guardas tú en Menos Líos; no se programa nada automáticamente, no se envían documentos ni se emiten facturas.

Conectar usa la sesión habitual de Menos Líos, incluso su opción de Google. El botón de consentimiento explica destino, datos y tiempo. ChatGPT recibe un token **opaco** del Worker, ligado exactamente a `https://mcp.menoslios.com/mcp`. Dura como máximo 15 minutos, o menos si caduca antes la autorización de Menos Líos; no tiene refresh token. Desconectar en ChatGPT elimina la copia del cliente; la conexión también caduca por sí sola. Volver a autorizar para ese cliente y recurso sustituye la autorización anterior. No hay token que copiar.

El Worker comprueba la sesión de Menos Líos con Supabase Auth al autorizar, guarda temporalmente la prueba de usuario cifrada dentro del grant (Cloudflare OAuth Provider) y usa esa prueba internamente para consultas con RLS. No recibe ni guarda el refresh token de la app, y jamás devuelve su JWT al cliente MCP. Cada consulta valida la membresía, el rol y el mismo acceso que usa Lía (`ai_my_access`), sin lista manual de empresas. Ninguna herramienta acepta la empresa como argumento; no hay credenciales de servicio o de administración de Supabase.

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
