import type { QueryClient } from '@tanstack/react-query'

import { refreshStore } from '@/shared/store/store'

export {
  downloadSupplierOriginal,
  listSupplierInvoices,
  recordSupplierPayment,
  registerSupplierInvoice,
  reverseSupplierPayment,
  saveSupplierDraft,
  supplierDueSummary,
  supplierDues,
  supplierPaymentHistory,
  supplierPaymentOptions,
  uploadSupplierOriginal,
  type SupplierInvoice,
  type SupplierInvoiceListItem,
  type SupplierDue,
  type SupplierPayment,
} from '../infrastructure/supplier-invoice-repository'

export function invalidateSupplierInvoices(
  client: QueryClient,
  tenantId: string,
  affectsLedger = false,
) {
  void client.invalidateQueries({ queryKey: ['supplier-invoices', tenantId] })
  if (affectsLedger) {
    void client.invalidateQueries({ queryKey: ['ledger-list', tenantId] })
    void client.invalidateQueries({ queryKey: ['accounting-projects', tenantId] })
    void refreshStore()
  }
}
