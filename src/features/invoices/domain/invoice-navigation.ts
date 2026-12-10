export const invoiceSections = ['resumen', 'documento', 'cobros'] as const
export type InvoiceSection = (typeof invoiceSections)[number]

export const invoiceSectionLabels: Record<InvoiceSection, string> = {
  resumen: 'Resumen',
  documento: 'Documento',
  cobros: 'Cobros',
}

export type InvoiceSearch = {
  seccion?: InvoiceSection
}

/** Unknown sections are dropped so old or mistyped links land on the summary. */
export function validateInvoiceSearch(search: Record<string, unknown>): InvoiceSearch {
  const seccion = invoiceSections.find((section) => section === search.seccion)
  return seccion ? { seccion } : {}
}
