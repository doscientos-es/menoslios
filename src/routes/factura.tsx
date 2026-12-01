import { createFileRoute } from '@tanstack/react-router'

import { PublicInvoicePage } from '@/features/invoices'

export const Route = createFileRoute('/factura')({ component: PublicInvoicePage })
