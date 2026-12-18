import type { CatalogAttributeValues } from './catalog-attributes'
import type { CategoryChartFormat } from './category-chart-format'
import type { InvoiceAppearance } from './document-appearance'
import type { DocumentLibrary } from './document-library'
import type { EstimateAgreement } from './estimate-agreement'
import type { EstimateDesign } from './estimate-design'
import type { EstimateFormat, EstimateSection } from './estimate-document'
import type { InvoiceDesign } from './invoice-design'
import type { MonthlyChartFormat } from './monthly-chart-format'
import type { SupplierLedgerFiscal } from './supplier-tax'

/** Money is always stored as integer cents to avoid floating point drift. */
export type Cents = number

/** Company-wide dashboard composition; widgets are resolved against the current registry. */
export type DashboardConfig = {
  version: 1
  widgets: string[]
  widths?: Record<string, number>
  incomeChart?: MonthlyChartFormat
  incomeMonths?: 6 | 12
  charts?: {
    'expense-categories'?: { format: CategoryChartFormat; months: 1 | 6 | 12 }
    'estimate-status'?: { metric: 'amount' | 'count'; months: 'all' | 6 | 12 }
  }
}

export type Tenant = {
  id: string
  /** Trade name shown in the app and in messages. */
  name: string
  /** Registered company name (razón social) for invoices. */
  legalName?: string
  taxId: string
  email: string
  phone: string
  address?: string
  postalCode?: string
  city?: string
  website?: string
  iban?: string
  /** Branding applied to documents and emails. Empty means the Ábaco default look. */
  brandColor?: string
  logoUrl?: string
  dashboardConfig?: DashboardConfig
  emailFromName?: string
  emailSignature?: string
  invoiceEmailIntro?: string
  estimateEmailIntro?: string
  documentFooter?: string
  /** Copied to each new estimate; does not change existing drafts or publications. */
  defaultEstimateDesign?: EstimateDesign
  /** Captured when a new invoice is issued. */
  defaultInvoiceDesign?: InvoiceDesign
  documentLibrary?: DocumentLibrary
  /** Opt-in: the daily job emails clients about overdue invoices and estimates about to expire. */
  autoReminders?: boolean
  defaultVatRate: number
  defaultDepositPercent: number
  nextEstimateNumber: number
}

/** Stable value of a client type configured by the company. */
export type ClientKind = string

export type Client = {
  id: string
  tenantId: string
  name: string
  kind?: ClientKind
  taxId: string
  email: string
  phone: string
  address: string
  billingAddress?: string
  billingPostalCode?: string
  billingCity?: string
  archivedAt?: string | null
  notes: string
}

export type CatalogKind = 'material' | 'labor' | 'other'

export type CatalogItem = {
  id: string
  tenantId: string
  sku: string
  name: string
  kind: CatalogKind
  category: string
  unit: string
  unitPriceCents: Cents | null
  customAttributes?: CatalogAttributeValues
  catalogRevision?: string
}

export type EstimateLine = {
  id: string
  catalogItemId: string | null
  description: string
  /** Optional specifications shown beneath the line item in customer-facing estimates. */
  details?: string
  kind: CatalogKind
  unit: string
  quantity: number
  unitPriceCents: Cents
  /** Percentage taken off this line (0..100). */
  discountPercent: number
}

export type Milestone = {
  /** Explicit issuance trigger; absent on legacy payment plans. */
  invoiceOnAcceptance?: boolean
  id: string
  label: string
  description?: string
  percent: number
}

export type EstimateStatus = 'draft' | 'sent' | 'accepted' | 'rejected'

export type EstimateSignaturePoint = { x: number; y: number }
export type EstimateSignature = EstimateSignaturePoint[][]

export type Estimate = {
  id: string
  tenantId: string
  number: string
  clientId: string
  title: string
  status: EstimateStatus
  /** Missing on historical documents, which retain the original price-table layout. */
  documentFormat?: EstimateFormat
  documentDesign?: EstimateDesign
  sections?: EstimateSection[]
  /** Conversion route agreed in the published proposal. Legacy proposals use work. */
  conversionDestination?: 'work' | 'contract'
  contractBillingFrequency?: 'once' | 'monthly' | 'quarterly' | 'yearly'
  automaticContract?: boolean
  lines: EstimateLine[]
  /** Whole-estimate discount: a percentage, or an amount in cents. */
  discountType: 'none' | 'percent' | 'amount'
  discountValue: number
  vatRate: number
  milestones: Milestone[]
  clauses: string
  validUntil: string
  createdAt: string
  /** Secret of the public link; owned by the database, so it is absent on estimates not yet saved. */
  publicToken?: string
  /** Set when the client accepted or rejected through the public link. */
  respondedAt?: string
  respondedBy?: string
  /** Normalized signature strokes captured on the public link when accepted. */
  respondedSignature?: EstimateSignature
  /** Recorded only after the email provider confirms an estimate send. */
  emailSentAt?: string
}

export type LedgerKind = 'income' | 'expense'

export type LedgerVatLine = {
  rate: number
  baseCents: Cents
  vatCents: Cents
}

export type LedgerEntry = {
  id: string
  tenantId: string
  kind: LedgerKind
  date: string
  /** Actual or expected expense payment date; explicit null clears it. Independent of date. */
  paidOn?: string | null
  concept: string
  category: string
  amountCents: Cents
  /** Gross amount including VAT. */
  vatRate: number
  counterpartyName?: string
  counterpartyTaxId?: string
  documentNumber?: string
  vatBreakdown?: LedgerVatLine[]
  supplierFiscal?: SupplierLedgerFiscal
  estimateId: string | null
  milestoneId: string | null
}

export type InvoiceStatus = 'issued' | 'sent' | 'paid'

export type InvoiceSnapshot = {
  source: 'issuance' | 'migration'
  capturedAt: string
  design?: InvoiceDesign
  appearance?: InvoiceAppearance
  issuer: {
    name: string
    legalName: string
    taxId: string
    email: string
    phone: string
    address: string
    postalCode: string
    city: string
    website: string
    iban: string
    brandColor: string
    logoUrl: string
    documentFooter: string
  }
  client: { name: string; taxId: string; address: string; email: string }
  estimateNumber: string
  workTitle?: string
  extraDescription?: string
  contractTitle?: string
  contractPeriodStart?: string
  contractPeriodEnd?: string
  /** Original agreement, not the amount of this particular milestone or billing period. */
  estimateAgreement?: EstimateAgreement
}

/** Issued invoice from one estimate milestone, approved work extra, or contract period. */
export type Invoice = {
  id: string
  tenantId: string
  number: string
  estimateId: string | null
  milestoneId: string | null
  workExtraId: string | null
  contractPeriodId?: string | null
  clientId: string
  concept: string
  /** Gross amount including VAT. */
  totalCents: Cents
  /** Sum of the payments received so far (gross). The invoice is paid when it reaches the total. */
  paidCents: Cents
  vatRate: number
  /** Display summary derived from payment balance and accepted email delivery. */
  status: InvoiceStatus
  /** The legal document remains issued after delivery and settlement. */
  documentStatus: 'issued'
  emailAcceptedAt: string | null
  issuedAt: string
  dueDate: string
  /** Issuer and recipient as captured at issuance; legacy rows are marked as migration reconstructions. */
  snapshot?: InvoiceSnapshot
}

export type TenantData = {
  tenant: Tenant
  clients: Client[]
  catalog: CatalogItem[]
  estimates: Estimate[]
  ledger: LedgerEntry[]
  invoices: Invoice[]
}
