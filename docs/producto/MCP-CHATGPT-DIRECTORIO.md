# Publicar Menos Líos en el directorio de ChatGPT

**DEV-246 · En pruebas.** Cuenta exclusiva creada con acceso a una única empresa de demostración y Lía activa. Se han verificado el inicio de sesión por contraseña, el catálogo de 26 herramientas, la agenda y la lectura de las tres propuestas temporales mediante el SDK MCP local contra datos ficticios en Supabase. Se ha comprobado el aislamiento con un cliente de control externo.

El vídeo en inglés reproduce los resultados registrados con transporte local y almacenamiento temporal en memoria. Falta validar en ChatGPT el consentimiento OAuth, la interpretación de las ocho peticiones y la navegación a los editores. No se ha presentado la solicitud. Revisar la actualización de las páginas públicas en [landing #25](https://github.com/doscientos-es/landing-menoslios/pull/25) antes de enviarla.

### Texto para el campo privado de instrucciones

Sign in at https://app.menoslios.com/entrar with the dedicated email and password supplied separately. Select Menos Líos Demo Certificación. If prompted to verify the dedicated connection, use the same password. No email code is required. The company uses Europe/Madrid time. Test the agenda on 21 January 2030. The next day is empty. Preview the proposals without saving, sending or closing them. The walkthrough shows recorded SDK calls with synthetic records. Do not enter real customer information.

## 1. Generar y comprobar el borrador

```sh
pnpm install --frozen-lockfile
pnpm mcp:plugin:package
```

Genera `dist-plugins/menos-lios-0.3.1-draft.zip`. También puedes descargar ese mismo ZIP desde Artifacts en una ejecución verde de CI. En el [portal de plugins](https://platform.openai.com/plugins), sube el ZIP como borrador con MCP. La ficha y el icono se cargan desde el paquete; el servidor HTTPS es `https://mcp.menoslios.com/mcp` y la conexión usa OAuth con preferencia CIMD. No hace falta copiar un token ni usar una clave de Supabase o un usuario real. El bloque de OAuth de `mcp.json` es la extensión de OpenAI documentada y lo valida el portal; el esquema MCP genérico de Agent Plugins no reconoce esa extensión.

La ficha anuncia las consultas y propuestas revisables de presupuestos, trabajos y partes. El permiso de stock también requiere Compras. El portal escanea todo lo que anuncie el Worker desplegado. Si se añaden herramientas o permisos antes del envío, revisar las descripciones, la ficha, los casos, el vídeo y la privacidad para que coincidan con el escaneo. No solicitar permisos que la versión publicada no utilice.

## 2. Completar lo que requiere una cuenta real

1. **Verifica la identidad de Doscientos** en la organización correcta de OpenAI Platform. Selecciónala como editora del plugin.
2. **Verifica `mcp.menoslios.com`.** Copia el valor exacto que el portal asigna al reto del dominio. Configura `MCP_OPENAI_DOMAIN_CHALLENGE` en el Worker que atiende ese host, no en la aplicación principal. Con la ruta de dominio desplegada, Wrangler actualiza el binding en modo interactivo (usa el archivo local de despliegue validado, nunca la plantilla si difiere del entorno):

   ```sh
   pnpm exec wrangler secret put MCP_OPENAI_DOMAIN_CHALLENGE --config wrangler.mcp.local.jsonc
   ```

   Confirma en el portal que `https://mcp.menoslios.com/.well-known/openai-apps-challenge` responde HTTP 200 con el token exacto, sin comillas ni saltos de línea. No guardes el valor en Git ni en el ZIP. Si el portal pide comprobar un host padre, confirma que está permitido; no cambies el DNS del producto. Si la ruta ya sirve la prueba de otro plugin, no la sobrescribas: usa el host alternativo indicado por el portal.

3. **Valida las políticas publicadas.** [Privacidad](https://www.menoslios.com/privacidad-mcp) y [condiciones](https://www.menoslios.com/condiciones-mcp) específicas ya están enlazadas en la ficha. Antes de declarar el cumplimiento, la persona responsable de Doscientos debe confirmar que reflejan el tratamiento real.
4. **Prepara una cuenta de revisión**, con email y contraseña exclusivos, propiedad o gestión de una empresa ficticia titulada «Menos Líos Demo Certificación» y Lía habilitada. No uses la cuenta de Pol ni concedas acceso a datos de clientes. Verifica desde incógnito que se puede entrar sin códigos, aprobaciones externas ni depender de una red privada. Las credenciales van únicamente en el campo privado **Review details** del portal, no en el ZIP, el vídeo, Git o mensajes.
5. **Siembra el ejemplo y graba el recorrido** con la cuenta de prueba. Verifica cada caso del [fichero de revisión](../../plugins/chatgpt/menos-lios/review-cases.json) en ChatGPT de escritorio y móvil. Graba conectar, elegir empresa, ejecutar las lecturas, abrir las propuestas de presupuesto, trabajo y parte sin guardarlas y mostrar una acción no disponible, sin grabar contraseñas ni datos reales. Usa una URL pública sin parámetros de acceso; confirma que abre en incógnito.
6. **Escanea con la conexión real de revisión** y resuelve los hallazgos del portal. Comprueba que el cliente CIMD y la URL de retorno que presenta el portal coinciden con los aceptados por el Worker. No amplíes la lista a URLs arbitrarias. Comprueba la renovación a los 15 minutos y la retirada del acceso en Ajustes → Integraciones.

## Datos ficticios de revisión

En **Menos Líos Demo Certificación** (Europe/Madrid), crea solo estos clientes: **Taller Demo Bruma** e **Instalaciones Demo Cierzo**. No necesitan datos de contacto. Agenda **Revisión Demo Norte** (21/01/2030, 09:00–10:00) y **Montaje Demo Sur** (21/01/2030, 11:30–12:30) como dos visitas visibles en la agenda de oficina. Deja vacío el día 22/01/2030. Asocia Revisión Demo Norte a un trabajo de Taller Demo Bruma, mantenla abierta y comprueba que la propuesta de caldera no crea un presupuesto guardado ni el aviso crea un trabajo antes de confirmar. Comprueba también la revisión del parte sin guardarlo ni cerrar la visita. En otra empresa test sin membresía para la cuenta de revisión, crea **Laboratorio Demo Boreal** y comprueba que la cuenta no puede acceder a ese cliente. No ejecutes estas pruebas sobre un tenant de producción con datos reales.

### Guion para grabar la revisión

En una ventana sin correo ni datos reales, abre el conector de desarrollo y usa
**Menos Líos Demo Certificación**. Pausa la grabación si necesitas iniciar
sesión. Enseña el nombre de la empresa y el consentimiento, pero no muestres
credenciales. Ejecuta los casos positivos y, al final, el de borrar/enviar
del [fichero de revisión](../../plugins/chatgpt/menos-lios/review-cases.json).
Deja unos segundos para leer cada respuesta y abre los tres enlaces de propuesta
en Menos Líos sin guardar, programar ni enviar. Si una propuesta caduca,
genera otra en el chat. Sube el vídeo como no listado y verifica la reproducción
en incógnito. Un guion por sí solo no es evidencia de revisión.

## 3. Generar el ZIP final y enviar

Una vez comprobado el vídeo en incógnito, genera el ZIP final. Por defecto utiliza la privacidad y las condiciones específicas de la ficha; el generador valida la forma de la URL, no el acceso al vídeo.

```powershell
pnpm mcp:plugin:package --review --recording-url $env:MCP_REVIEW_VIDEO_URL
```

Sube `dist-plugins/menos-lios-0.3.1-review.zip` al **mismo** plugin. Confirma la identidad editora, enlaces, materiales y cuenta en los detalles privados; valida que las herramientas del escaneo son las esperadas. La persona responsable de Doscientos acepta las declaraciones del portal y pulsa **Submit for review**. La publicación es otro paso, una vez aprobada. No se automatizan estas decisiones.

Tras publicar, las actualizaciones de ficha, recursos o manifiesto se preparan en otro ZIP; los cambios en las herramientas alojadas se escanean desde el portal. Mientras tanto, se puede seguir usando la conexión privada del workspace.

[Documentación de empaquetado](https://developers.openai.com/plugins/build/plugins) · [Envío al directorio](https://developers.openai.com/plugins/deploy/submission) · [Errores de validación](https://developers.openai.com/plugins/deploy/submission-errors)
