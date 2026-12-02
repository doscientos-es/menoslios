# MCP de Menos Líos para ChatGPT

**Estado:** base de servidor en `server/mcp/menoslios-mcp.ts`. Hay tres herramientas registradas y un test del protocolo con datos ficticios. El servidor no está conectado a HTTP, OAuth ni a los datos de producción. No hay endpoint que los clientes puedan activar todavía.

## Piloto

1. **Buscar clientes** por nombre. Máximo 10 resultados con nombre e identificador; sin datos de contacto.
2. **Consultar agenda** para un día de la empresa. Máximo 20 trabajos visibles para la persona conectada.
3. **Preparar un presupuesto** desde un cliente y una descripción. Devuelve un enlace de revisión en Menos Líos; no fija precios a partir de texto libre ni envía, emite o cobra nada.

## Trabajo pendiente antes de publicar

- [ ] **Adaptadores reales.** Reutilizar la lógica y los permisos de Clientes, Agenda y revisión de presupuestos de Lía. No replicar sus reglas en el MCP. Resolver la zona horaria de la empresa para la agenda. Comprobar que el cliente del presupuesto pertenece a la empresa y devolver un enlace canónico a Menos Líos. Añadir idempotencia para que un reintento no duplique la propuesta.
- [ ] **Cuenta y consentimiento.** Reutilizar el inicio de sesión de Menos Líos. Elegir explícitamente una empresa con membresía activa y mostrar qué se autoriza: clientes, agenda y, opcionalmente, borradores. Guardar la vinculación usuario–empresa en el servidor y permitir revocarla desde Ajustes → Integraciones.
- [ ] **OAuth 2.1.** Usar un proveedor/servidor de autorización compatible, con Authorization Code + PKCE S256, metadatos de descubrimiento y un método de registro de cliente que admita ChatGPT. Validar firma, emisor, audiencia/recurso, vencimiento, revocación y alcance; emitir tokens de vida corta. No reutilizar claves de servicio ni tokens de la sesión de la web como credenciales externas.
- [ ] **Autorización por llamada.** Derivar empresa y usuario de la vinculación y comprobar membresía, rol, módulo y permisos actuales. Ejecutar operaciones con controles de servidor y RLS, sin llaves privilegiadas que los salten. Un argumento del chat nunca cambia la empresa conectada. Quitar acceso si se revoca la vinculación o la membresía.
- [ ] **Transporte HTTPS.** Conectar el servidor al transporte Streamable HTTP (p. ej. `https://mcp.menoslios.com/mcp`, hostname por confirmar). Validar el SDK en el runtime elegido antes de decidir si se aloja en Cloudflare o en un servicio Node. Publicar metadatos del recurso protegido, anunciar los permisos por herramienta y devolver el desafío OAuth documentado. Sin rutas anónimas a datos de clientes. Limitar tamaño, frecuencia y tiempo de ejecución; registrar resultados técnicos sin volcar datos, prompts o tokens.
- [ ] **Pruebas del piloto.** Probar MCP Inspector y el MCP personalizado en el workspace de Doscientos con datos ficticios; conexión, selección de empresa, dos roles y dos empresas, permisos retirados, token vencido, cancelación, y presupuesto reintentado sin duplicar. Verificar que ningún paso envía, emite ni cobra.
- [ ] **Publicación.** Preparar el paquete, verificar el dominio, configurar OAuth en el portal de OpenAI, adjuntar política de privacidad, soporte e instrucciones de revisión con cuenta de prueba. Enviar a revisión y publicar solo después de aprobarse. La UI embebida puede esperar: el primer piloto funciona con herramientas y enlaces.

Referencias: [MCP personalizado en ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server), [autenticación](https://developers.openai.com/plugins/build/auth), [envío y publicación](https://developers.openai.com/plugins/deploy/submission).
