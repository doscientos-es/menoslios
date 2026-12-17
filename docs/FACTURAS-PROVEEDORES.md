# Facturas de proveedores

Abre **Contabilidad → Facturas recibidas**. Desde **Proyectos → Gastos → Añadir gasto** también se puede abrir el alta con el proyecto preseleccionado. Los datos de contacto usan el directorio de proveedores. Los administradores pueden completar o archivar la ficha fiscal desde Facturas recibidas sin cambiar la identidad guardada en facturas ya registradas.

## Registro y contabilidad

- Los borradores, los originales y las lecturas con IA se guardan por empresa. Solo Registrar factura crea o vincula el apunte y da de alta los vencimientos.
- El registro guarda número del proveedor, referencia de recepción, datos fiscales históricos, fechas de emisión, operación, recepción y contabilización, periodo fiscal, impuestos y líneas opcionales. Se bloquean duplicados por identidad fiscal y huella del original. Puede enlazarse un gasto histórico cuando coinciden importe, desglose fiscal, fecha, proyecto y datos de identidad disponibles.
- El libro conserva el bruto del documento antes de retenciones. La proyección fiscal distingue base, cuota soportada, deducción, cuota autorrepercutida, retenciones, recargo, coste económico y saldo exigible. La ficha y el ZIP conservan el desglose por régimen. La rentabilidad usa el coste económico.
- Los originales se conservan. Una rectificativa por diferencias contabiliza el ajuste firmado en el documento. Una sustitución conserva lo que figura en el documento nuevo y resta el saldo fiscal que ya estaba registrado para esos originales. Se rechazan sustituciones que dejen fuera parte de un ajuste conjunto anterior.
- La firma del archivo se comprueba al subirlo desde la aplicación. La lectura con IA también verifica en servidor el tipo, la huella y el tamaño. Los documentos se descargan mediante Storage privado con autorización por empresa y factura. El acceso a los originales de borradores descartados se retira.

## Pagos, avisos e inventario

- Una factura positiva tiene uno o varios plazos. Pueden registrarse pagos parciales, pagos repartidos entre facturas del proveedor y reversiones con motivo. Los plazos reflejan las aplicaciones vigentes. Los pagos y las reversiones bloquean el proveedor durante la transacción.
- Los anticipos, las compensaciones de abonos y las devoluciones recibidas tienen historial independiente. Las compensaciones reducen deuda sin salida bancaria. Las reversiones conservan la operación anterior. La ficha muestra el saldo acreedor del proveedor y permite aplicarlo a vencimientos. Los avisos internos de vencimiento se configuran entre 7 y 90 días.
- Para repartir un gasto entre trabajos o contratos, abre **Apuntes → Imputar**. Puedes elegir importe, porcentaje o líneas. Se conserva el historial y se puede enlazar un coste operativo ya existente para que figure una sola vez. Las rectificativas se imputan mediante eventos firmados. Para una sustitución se imputa el ajuste por importe o porcentaje, dado que las líneas son las del documento completo.
- Una compra para almacén se recibe desde la factura registrada. Se requiere el módulo de compras y que la unidad coincida con el catálogo. Las entradas son idempotentes por factura y línea. Una factura recibida en almacén queda fuera de las imputaciones directas. Al registrar consumo se reutilizan los costes de trabajos o contratos; si el presupuesto ya reservó existencias, se limita al saldo de esa reserva y se evita otra salida de stock. Las fracciones se valoran con redondeo acumulado por línea.

## OCR y exportaciones

- La aplicación pone el original en cola mediante una acción explícita. El Worker reclama un trabajo por ejecución, usa los créditos y el proveedor de IA ya configurados, y permite hasta tres intentos. Guarda el resultado, el modelo, la página y la confianza estimada cuando están disponibles. Si el PDF es complejo, está cifrado o no se puede acotar a 30 páginas, se conserva el original para alta manual. La lectura admite hasta 2 MB; la carga de documentos admite hasta 6 MiB.
- La respuesta de IA propone los importes, referencias y partidas visibles. El usuario elige si los incorpora y revisa destinatario, impuestos y fechas. La detección de varias facturas, una moneda distinta de EUR o un destinatario diferente bloquea la incorporación de esas sugerencias. La lectura no actualiza el IBAN del proveedor.
- **Exportar periodo** crea una instantánea con facturas recibidas y emitidas, desglose fiscal, otros gastos, movimientos, aplicaciones y originales. Las emitidas incluyen una copia PDF generada desde su registro de emisión. Los adjuntos y archivos se enumeran en el manifiesto. El lote cerrado guarda fecha de corte, versión, archivo privado y huella. Se puede volver a descargar desde **Historial de exportaciones**.
- La exportación de otros gastos omite apuntes representados por facturas recibidas. El listado permite ver documentos añadidos o cambiados desde el último lote del periodo. El ZIP admite hasta 24 MiB. Si un periodo es mayor, se puede dividir por meses.

## Validación fiscal y activación

El flujo conserva en EUR las magnitudes de IVA ordinario, exentas, no sujetas, inversión del sujeto pasivo, adquisiciones intracomunitarias e importación; distingue cuota deducible, retención y recargo. La cuota de una importación documentada en aduanas no se añade a la deuda con el proveedor. En criterio de caja y bienes de inversión se conserva la información para revisión de gestoría y queda identificada como pendiente en los informes. La exportación contable no presenta impuestos ni se declara compatible con SII, A3 o Sage.

Antes de habilitar en producción hay que comprobar con la gestoría la deducibilidad, periodos, tratamientos especiales y formatos de intercambio. Referencias de la AEAT consultadas.

- [Libro registro de facturas recibidas](https://sede.agenciatributaria.gob.es/Sede/iva/facturacion-registro/libros-registro-iva/libro-registro-facturas-recibidas.html)
- [Preguntas frecuentes sobre registros, incluida la rectificación por sustitución](https://sede.agenciatributaria.gob.es/Sede/impuestos-tasas/iva/iva-libros-registro-iva-traves-aeat/preguntas-frecuentes/2-registro-cuestiones-comunes.html?faqId=d6ce6c3d02bc9510VgnVCM100000dc381e0aRCRD)

Para probar el módulo, aplica el conjunto de migraciones del PR al entorno autorizado y arranca ese código con su configuración. La lectura persistente requiere el Worker actualizado con su programación y las credenciales de IA que ya usa Menos Líos. Las migraciones y el Worker quedan para revisión y publicación conjunta.

## Recorridos para la revisión manual

1. Crea un borrador con dos tipos de IVA y un original. Solicita la lectura, comprueba los datos contra el archivo y registra. Reintenta el alta con el mismo documento y verifica que solo quede un apunte.
2. Vincula otro documento a un gasto histórico con los mismos datos, y comprueba que conserva su ID. Intenta cambiar ese apunte desde la ruta de apuntes.
3. Registra una factura con retención y deducción parcial. Comprueba por separado coste, deducible, bruto y total a pagar. Repite con inversión del sujeto pasivo.
4. Abre una factura con dos plazos, aplica un pago parcial, reviértelo y verifica que la deuda cambia sin alterar el coste. Registra también un anticipo y aplícalo.
5. Registra un abono por diferencias y compensa parte del crédito. Crea una sustitución y comprueba los importes del documento y su ajuste en contabilidad.
6. Reparte un gasto por líneas y por porcentaje entre trabajos. Recibe otra factura como material de almacén y registra consumo en un trabajo o contrato. Revisa la rentabilidad.
7. Exporta un periodo y descarga el mismo lote desde el historial. Revisa el manifiesto, los originales, las copias de emitidas y la ausencia de facturas recibidas en otros gastos.
8. Con un usuario trabajador y otro de una empresa distinta, intenta acceder a las facturas, los originales, las fichas fiscales y los ZIP. Comprueba también dos operaciones simultáneas sobre el mismo vencimiento.
