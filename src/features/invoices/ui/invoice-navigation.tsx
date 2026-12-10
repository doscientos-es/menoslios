import { Link } from '@tanstack/react-router'

import {
  invoiceSectionLabels,
  invoiceSections,
  type InvoiceSection,
} from '../domain/invoice-navigation'

export function InvoiceNavigation({
  invoiceId,
  section,
}: {
  invoiceId: string
  section: InvoiceSection
}) {
  return (
    <nav aria-label="Secciones de la factura" className="flex gap-1">
      {invoiceSections.map((id) => (
        <Link
          key={id}
          to="/facturas/$invoiceId"
          params={{ invoiceId }}
          search={{ seccion: id }}
          aria-current={section === id ? 'page' : undefined}
          className="hover:bg-muted hover:text-foreground"
        >
          {invoiceSectionLabels[id]}
        </Link>
      ))}
    </nav>
  )
}
