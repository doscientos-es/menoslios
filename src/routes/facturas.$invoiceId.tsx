import { createFileRoute } from '@tanstack/react-router'

import { requirePermission } from '@/features/auth'
import { InvoiceDetailPage } from '@/features/invoices'
import { validateInvoiceSearch } from '@/features/invoices/domain/invoice-navigation'

export const Route = createFileRoute('/facturas/$invoiceId')({
  beforeLoad: requirePermission('invoices:read'),
  validateSearch: validateInvoiceSearch,
  component: DetailRoute,
})

function DetailRoute() {
  const { invoiceId } = Route.useParams()
  const { seccion } = Route.useSearch()
  return <InvoiceDetailPage invoiceId={invoiceId} {...(seccion ? { section: seccion } : {})} />
}
