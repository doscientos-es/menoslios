import type { InvoicePublicLinkAttempt } from '../domain/invoice-public-link'
import {
  createInvoicePublicLink as persistInvoicePublicLink,
  listInvoicePublicLinks as queryInvoicePublicLinks,
  revokeInvoicePublicLink as persistInvoicePublicLinkRevocation,
} from '../infrastructure/invoice-public-link-repository'

export type { OfficeInvoicePublicLink } from '../infrastructure/invoice-public-link-repository'

export const createInvoicePublicLink = (
  tenantId: string,
  invoiceId: string,
  attempt: InvoicePublicLinkAttempt,
) => persistInvoicePublicLink(tenantId, invoiceId, attempt)

export const listInvoicePublicLinks = (tenantId: string, invoiceId: string) =>
  queryInvoicePublicLinks(tenantId, invoiceId)

export const revokeInvoicePublicLink = (tenantId: string, linkId: string, operationId: string) =>
  persistInvoicePublicLinkRevocation(tenantId, linkId, operationId)
