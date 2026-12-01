# Redsys de pruebas · DEV-121

Este ejercicio local usa el constructor de formularios y el verificador de firmas de Menos Líos. Trabaja solo con el TPV genérico oficial de prueba, pedidos ficticios de 2,49 € y estado en memoria. No lee variables de producción; no toca Supabase, facturas, emails, Cal.com ni Backoffice.

## Abrir un checkout real de pruebas

Desde una copia del repositorio, con Node.js 22.18 o superior:

```sh
node scripts/redsys-sandbox.mjs
```

Abre `http://127.0.0.1:4178` **en el mismo ordenador**, crea un pedido y pulsa **Ir a Redsys de pruebas**. Comprueba que el host de pago es `sis-t.redsys.es:25443`. Usa únicamente los [datos de tarjeta publicados por Redsys para este sandbox](https://pagosonline.redsys.es/desarrolladores-inicio/integrate-con-nosotros/tarjetas-y-entornos-de-prueba/); no uses una tarjeta real. Prueba aprobación y denegación en dos pedidos (en la documentación de Redsys, el CVV 999 simula una denegación).

En un servidor de pruebas sin interfaz gráfica, `node scripts/redsys-sandbox.mjs --probe` envía un formulario real al sandbox y verifica que Redsys presenta la pantalla de tarjeta. **No autoriza un pago ni demuestra recepción de su aviso.**

El comercio genérico no requiere credenciales privadas. Este servidor escucha solo en localhost y no debe publicarse: la clave de firma del comercio genérico es conocida. Redsys no puede enviar una notificación servidor a servidor al localhost del operador. Volver desde Redsys no marcará el pago como confirmado por sí solo. No conectes el sandbox al webhook real. Una prueba del aviso real de punta a punta requiere un receptor HTTPS aislado, un comercio sandbox dedicado y una clave no compartida, y destinos de facturas, correo y citas separados.

## Verificación local de avisos

```sh
node --test scripts/redsys-sandbox.node-check.mjs
```

La prueba crea pedidos ficticios, demuestra que el retorno no activa nada, y envía al receptor local avisos firmados sintéticos (éxito, denegación, duplicado, firma errónea, importe o comercio incorrectos, pedido desconocido y resultados contradictorios). El ejercicio no prueba la activación de una suscripción en Supabase, ni confirma que BBVA permita cobros recurrentes reales.

Producción conserva `MENOSLIOS_ONBOARDING_PAYMENTS_LIVE` desactivado. La integración real exige comercio y clave propios de producción, notificaciones firmadas, facturación validada y confirmación de pagos recurrentes del banco.
