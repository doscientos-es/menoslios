# Edge Functions

Implementa aquí únicamente operaciones privilegiadas o con efectos externos:
webhooks, emisión fiscal, pagos, emails y acciones con service role. Cada
función valida input, sesión, tenant y permisos antes de actuar.

## Redsys de Menoslios

`billing` admite `https://app.menoslios.com` y el origen HTTPS anterior
configurado en `APP_URL`. El alta real queda cerrada por defecto: solo abrir
`MENOSLIOS_ONBOARDING_PAYMENTS_LIVE=true` cuando estén validados el TPV
recurrente, el circuito fiscal y la agenda de puesta en marcha.

El banco debe facilitar código de comercio, terminal y clave de firma del
entorno correspondiente, y confirmar la operativa COF/MIT recurrente.
Configura esos valores solo en los secretos de Edge Functions
(`REDSYS_MERCHANT_CODE`, `REDSYS_TERMINAL`, `REDSYS_SECRET_KEY`,
`REDSYS_ENVIRONMENT`; `REDSYS_CURRENCY` vale 978 por defecto). Configura
también `REDSYS_REFERENCE_KEY`, separada de la clave de firma, para cifrar las
referencias (genera al menos 32 bytes aleatorios y usa su Base64). No rotarla sin un plan de migración para tarjetas ya vinculadas.
Durante la preapertura, solo un superadmin propietario de un alta nueva sin
condiciones pactadas puede iniciar un pago de prueba. Usa el comercio genérico
documentado por Redsys o el juego completo de `REDSYS_SANDBOX_MERCHANT_CODE`,
`REDSYS_SANDBOX_TERMINAL` y `REDSYS_SANDBOX_SECRET_KEY` de un TPV de prueba
propio. No lee los datos del TPV real. Se desactiva con
`MENOSLIOS_ONBOARDING_SANDBOX=false` o al habilitar
`MENOSLIOS_ONBOARDING_PAYMENTS_LIVE=true`.

Las notificaciones de prueba van a `redsys-webhook?mode=test` y solo actualizan
el resultado en el alta. No se guardan referencias de tarjeta, no se activa la
empresa, no se reserva una cita y no se crean cobros, facturas ni renovaciones
reales. La URL de retorno nunca confirma el pago.

### Confirmación de email de un presupuesto desde el asistente

`review-estimate-email` requiere la migración `20261130083405_confirmed_estimate_email_publication.sql`.
Usa la misma autenticación y configuración de Resend del correo de documentos. Por defecto,
el único origen permitido por CORS y el origen de los enlaces enviados es
`https://app.menoslios.com`. Para otro entorno, configura `MENOSLIOS_ESTIMATE_EMAIL_APP_URL`
con un origen HTTPS sin ruta, credenciales, parámetros ni fragmento. No hereda
`APP_URL` ni `INVITE_ALLOWED_ORIGINS`.
`preview` solo lee y devuelve un resumen con una revisión firmada válida diez minutos; no publica,
envía ni devuelve el enlace público. Solo `confirm` con esa revisión exacta puede publicar y
pasar al proveedor. Si cambió el documento o destinatario, exige revisar de nuevo. Los reintentos
de la misma revisión comparten clave de idempotencia. No se usa el envío legado como alternativa.
