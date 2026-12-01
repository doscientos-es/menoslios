import { loadPublicInvoice as fetchPublicInvoice } from '../infrastructure/public-invoice-api'

export type { PublicInvoice, PublicInvoiceResult } from '../infrastructure/public-invoice-api'

export const loadPublicInvoice = (token: string) => fetchPublicInvoice(token)
