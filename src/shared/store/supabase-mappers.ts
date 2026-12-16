import { invoiceAppearanceSchema } from '../domain/document-appearance'
import { documentLibrarySchema } from '../domain/document-library'
import { estimateAgreementSchema } from '../domain/estimate-agreement'
import { estimateDesignSchema } from '../domain/estimate-design'
import { estimateSectionsSchema } from '../domain/estimate-document'
import { isEstimateSignature } from '../domain/estimate-signature'
import { invoiceDesignSchema } from '../domain/invoice-design'
import { ledgerVatBreakdownSchema } from '../domain/ledger-vat'
import { supplierLedgerFiscalSchema } from '../domain/supplier-tax'
import type {
  CatalogItem,
  Client,
  ClientKind,
  DashboardConfig,
  Estimate,
  EstimateLine,
  Invoice,
  InvoiceSnapshot,
  LedgerEntry,
  Milestone,
  Tenant,
} from '../domain/types'

/**
 * Translation between Postgres rows (snake_case) and the frontend model (camelCase).
 * Columns the database owns (document numbers, counters, timestamps) are never written back
 * from here, except `number`, which the insert trigger overwrites anyway.
 */

type Row = Record<string, unknown>

export type LineRow = Row & { id: string; estimate_id: string }
export type MilestoneRow = Row & { id: string; estimate_id: string }
export type EstimateRow = Row & {
  estimate_lines: LineRow[] | null
  estimate_milestones: MilestoneRow[] | null
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')
const num = (value: unknown): number => Number(value ?? 0)
/** Optional model fields are omitted (not undefined) when the column is null or empty. */
function present<K extends string>(key: K, value: unknown): { [P in K]?: string } {
  return typeof value === 'string' && value ? ({ [key]: value } as { [P in K]?: string }) : {}
}

export function tenantFromRow(row: Row): Tenant {
  const design = estimateDesignSchema.safeParse(row.default_estimate_design)
  const invoiceDesign = invoiceDesignSchema.safeParse(row.default_invoice_design)
  const library = documentLibrarySchema.safeParse(row.document_library)
  return {
    id: str(row.id),
    name: str(row.name),
    taxId: str(row.tax_id),
    email: str(row.email),
    phone: str(row.phone),
    defaultVatRate: num(row.default_vat_rate),
    defaultDepositPercent: num(row.default_deposit_percent),
    nextEstimateNumber: num(row.next_estimate_number),
    ...present('legalName', row.legal_name),
    ...present('address', row.address),
    ...present('postalCode', row.postal_code),
    ...present('city', row.city),
    ...present('website', row.website),
    ...present('iban', row.iban),
    ...present('brandColor', row.brand_color),
    ...present('logoUrl', row.logo_url),
    ...(isDashboardConfig(row.dashboard_config) ? { dashboardConfig: row.dashboard_config } : {}),
    ...present('emailFromName', row.email_from_name),
    ...present('emailSignature', row.email_signature),
    ...present('invoiceEmailIntro', row.invoice_email_intro),
    ...present('estimateEmailIntro', row.estimate_email_intro),
    ...present('documentFooter', row.document_footer),
    ...(design.success ? { defaultEstimateDesign: design.data } : {}),
    ...(invoiceDesign.success ? { defaultInvoiceDesign: invoiceDesign.data } : {}),
    ...(library.success ? { documentLibrary: library.data } : {}),
    autoReminders: row.auto_reminders === true,
  }
}

/** Editable company settings only; the numbering counters belong to the database. */
export function tenantToRow(tenant: Tenant): Row {
  return {
    id: tenant.id,
    name: tenant.name,
    legal_name: tenant.legalName ?? null,
    tax_id: tenant.taxId,
    email: tenant.email,
    phone: tenant.phone,
    address: tenant.address ?? null,
    postal_code: tenant.postalCode ?? null,
    city: tenant.city ?? null,
    website: tenant.website ?? null,
    iban: tenant.iban ?? null,
    brand_color: tenant.brandColor || null,
    logo_url: tenant.logoUrl || null,
    dashboard_config: tenant.dashboardConfig ?? null,
    email_from_name: tenant.emailFromName || null,
    email_signature: tenant.emailSignature || null,
    invoice_email_intro: tenant.invoiceEmailIntro || null,
    estimate_email_intro: tenant.estimateEmailIntro || null,
    document_footer: tenant.documentFooter || null,
    default_estimate_design: tenant.defaultEstimateDesign ?? null,
    default_invoice_design: tenant.defaultInvoiceDesign ?? null,
    document_library: tenant.documentLibrary ?? null,
    auto_reminders: tenant.autoReminders === true,
    default_vat_rate: tenant.defaultVatRate,
    default_deposit_percent: tenant.defaultDepositPercent,
  }
}

function isDashboardConfig(value: unknown): value is DashboardConfig {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const config = value as Record<string, unknown>
  return (
    config.version === 1 &&
    Array.isArray(config.widgets) &&
    config.widgets.every((id) => typeof id === 'string')
  )
}

export function clientFromRow(row: Row): Client {
  return {
    id: str(row.id),
    tenantId: str(row.tenant_id),
    name: str(row.name),
    kind: (str(row.kind) || 'person') as ClientKind,
    taxId: str(row.tax_id),
    email: str(row.email),
    phone: str(row.phone),
    address: str(row.address),
    billingAddress: str(row.billing_address),
    ...(typeof row.billing_postal_code === 'string'
      ? { billingPostalCode: row.billing_postal_code }
      : {}),
    ...(typeof row.billing_city === 'string' ? { billingCity: row.billing_city } : {}),
    archivedAt: typeof row.archived_at === 'string' ? row.archived_at : null,
    notes: str(row.notes),
  }
}

export const clientToRow = (c: Client): Row => ({
  id: c.id,
  tenant_id: c.tenantId,
  name: c.name,
  kind: c.kind ?? 'person',
  tax_id: c.taxId,
  email: c.email,
  phone: c.phone,
  address: c.address,
  billing_address: c.billingAddress ?? '',
  ...(c.billingPostalCode !== undefined ? { billing_postal_code: c.billingPostalCode } : {}),
  ...(c.billingCity !== undefined ? { billing_city: c.billingCity } : {}),
  archived_at: c.archivedAt ?? null,
  notes: c.notes,
})

export function catalogFromRow(row: Row): CatalogItem {
  return {
    id: str(row.id),
    tenantId: str(row.tenant_id),
    sku: str(row.sku),
    name: str(row.name),
    kind: str(row.kind) as CatalogItem['kind'],
    category: str(row.category),
    unit: str(row.unit),
    unitPriceCents: row.unit_price_cents == null ? null : num(row.unit_price_cents),
    ...(row.custom_attributes &&
    typeof row.custom_attributes === 'object' &&
    !Array.isArray(row.custom_attributes)
      ? { customAttributes: row.custom_attributes as NonNullable<CatalogItem['customAttributes']> }
      : {}),
    ...(typeof row.updated_at === 'string' ? { catalogRevision: row.updated_at } : {}),
  }
}

export const catalogToRow = (i: CatalogItem): Row => ({
  id: i.id,
  tenant_id: i.tenantId,
  sku: i.sku,
  name: i.name,
  kind: i.kind,
  category: i.category,
  unit: i.unit,
  unit_price_cents: i.unitPriceCents,
})

export function estimateFromRow(row: EstimateRow): Estimate {
  const design = estimateDesignSchema.safeParse(row.document_design)
  const lines = [...(row.estimate_lines ?? [])].sort((a, b) => num(a.position) - num(b.position))
  const milestones = [...(row.estimate_milestones ?? [])].sort(
    (a, b) => num(a.position) - num(b.position),
  )
  return {
    id: str(row.id),
    tenantId: str(row.tenant_id),
    number: str(row.number),
    clientId: str(row.client_id),
    title: str(row.title),
    status: str(row.status) as Estimate['status'],
    documentFormat: row.document_format === 'sections' ? 'sections' : 'table',
    ...(design.success ? { documentDesign: design.data } : {}),
    sections: estimateSectionsSchema.parse(row.document_sections ?? []),
    conversionDestination: str(row.conversion_destination) === 'contract' ? 'contract' : 'work',
    automaticContract: row.automatic_contract === true,
    contractBillingFrequency: (['once', 'quarterly', 'yearly'].includes(
      str(row.contract_billing_frequency),
    )
      ? str(row.contract_billing_frequency)
      : 'monthly') as NonNullable<Estimate['contractBillingFrequency']>,
    vatRate: num(row.vat_rate),
    discountType: (['percent', 'amount'].includes(str(row.discount_type))
      ? str(row.discount_type)
      : 'none') as Estimate['discountType'],
    discountValue: num(row.discount_value),
    clauses: str(row.clauses),
    validUntil: str(row.valid_until),
    createdAt: str(row.created_at).slice(0, 10),
    ...present('publicToken', row.public_token),
    ...present('respondedAt', row.responded_at),
    ...present('respondedBy', row.responded_by),
    ...(isEstimateSignature(row.responded_signature)
      ? { respondedSignature: row.responded_signature }
      : {}),
    ...present('emailSentAt', row.email_sent_at),
    lines: lines.map((l): EstimateLine => ({
      id: str(l.id),
      catalogItemId: typeof l.catalog_item_id === 'string' ? l.catalog_item_id : null,
      description: str(l.description),
      ...present('details', l.details),
      kind: str(l.kind) as EstimateLine['kind'],
      unit: str(l.unit),
      quantity: num(l.quantity),
      unitPriceCents: num(l.unit_price_cents),
      discountPercent: num(l.discount_percent),
    })),
    milestones: milestones.map((m): Milestone => ({
      id: str(m.id),
      label: str(m.label),
      percent: num(m.percent),
      ...(typeof m.invoice_on_acceptance === 'boolean'
        ? { invoiceOnAcceptance: m.invoice_on_acceptance }
        : m.label === 'Señal a la aceptación'
          ? { invoiceOnAcceptance: true }
          : {}),
      ...present('description', m.description),
    })),
  }
}

export const estimateToRow = (e: Estimate): Row => ({
  id: e.id,
  tenant_id: e.tenantId,
  number: e.number,
  client_id: e.clientId,
  title: e.title,
  status: e.status,
  document_format: e.documentFormat ?? 'table',
  document_design: e.documentDesign ?? null,
  document_sections: e.sections ?? [],
  conversion_destination: e.conversionDestination ?? 'work',
  contract_billing_frequency: e.contractBillingFrequency ?? 'monthly',
  automatic_contract: e.automaticContract ?? false,
  vat_rate: e.vatRate,
  discount_type: e.discountType,
  discount_value: e.discountType === 'none' ? 0 : e.discountValue,
  clauses: e.clauses,
  valid_until: e.validUntil,
})

export const lineToRow = (e: Estimate, l: EstimateLine, position: number): Row => ({
  id: l.id,
  tenant_id: e.tenantId,
  estimate_id: e.id,
  catalog_item_id: l.catalogItemId,
  position,
  description: l.description,
  details: l.details?.trim() || null,
  kind: l.kind,
  unit: l.unit,
  quantity: l.quantity,
  unit_price_cents: l.unitPriceCents,
  discount_percent: l.discountPercent,
})

export const milestoneToRow = (e: Estimate, m: Milestone, position: number): Row => ({
  id: m.id,
  tenant_id: e.tenantId,
  estimate_id: e.id,
  position,
  label: m.label,
  description: m.description ?? null,
  percent: m.percent,
  invoice_on_acceptance: m.invoiceOnAcceptance ?? null,
})

export function ledgerFromRow(row: Row): LedgerEntry {
  const breakdown =
    row.vat_breakdown == null ? undefined : ledgerVatBreakdownSchema.parse(row.vat_breakdown)
  return {
    id: str(row.id),
    tenantId: str(row.tenant_id),
    kind: str(row.kind) as LedgerEntry['kind'],
    date: str(row.entry_date),
    ...present('paidOn', row.paid_on),
    concept: str(row.concept),
    category: str(row.category),
    amountCents: num(row.amount_cents),
    vatRate: num(row.vat_rate),
    ...present('counterpartyName', row.counterparty_name),
    ...present('counterpartyTaxId', row.counterparty_tax_id),
    ...present('documentNumber', row.document_number),
    ...(breakdown ? { vatBreakdown: breakdown } : {}),
    ...(row.supplier_fiscal == null
      ? {}
      : { supplierFiscal: supplierLedgerFiscalSchema.parse(row.supplier_fiscal) }),
    estimateId: typeof row.estimate_id === 'string' ? row.estimate_id : null,
    milestoneId: typeof row.milestone_id === 'string' ? row.milestone_id : null,
  }
}

export const ledgerToRow = (l: LedgerEntry): Row => ({
  id: l.id,
  tenant_id: l.tenantId,
  kind: l.kind,
  entry_date: l.date,
  ...(l.paidOn !== undefined ? { paid_on: l.paidOn } : {}),
  concept: l.concept,
  category: l.category,
  amount_cents: l.amountCents,
  vat_rate: l.vatRate,
  ...(l.counterpartyName !== undefined ? { counterparty_name: l.counterpartyName } : {}),
  ...(l.counterpartyTaxId !== undefined ? { counterparty_tax_id: l.counterpartyTaxId } : {}),
  ...(l.documentNumber !== undefined ? { document_number: l.documentNumber } : {}),
  ...(l.vatBreakdown !== undefined ? { vat_breakdown: l.vatBreakdown } : {}),
  estimate_id: l.estimateId,
  milestone_id: l.milestoneId,
})

export function invoiceFromRow(row: Row): Invoice {
  const paidCents = num(row.paid_cents)
  const totalCents = num(row.total_cents)
  const emailAcceptedAt = typeof row.email_accepted_at === 'string' ? row.email_accepted_at : null
  const snapshot = row.document_snapshot as Record<string, unknown> | null
  const issuer = snapshot?.issuer as Record<string, unknown> | undefined
  const client = snapshot?.client as Record<string, unknown> | undefined
  const design = invoiceDesignSchema.safeParse(snapshot?.design)
  const appearance = invoiceAppearanceSchema.safeParse(snapshot?.appearance)
  const documentSnapshot: InvoiceSnapshot | undefined =
    snapshot && issuer && client
      ? {
          source: snapshot.source === 'issuance' ? 'issuance' : 'migration',
          capturedAt: str(snapshot.capturedAt),
          ...(design.success ? { design: design.data } : {}),
          ...(appearance.success ? { appearance: appearance.data } : {}),
          issuer: {
            name: str(issuer.name),
            legalName: str(issuer.legalName),
            taxId: str(issuer.taxId),
            email: str(issuer.email),
            phone: str(issuer.phone),
            address: str(issuer.address),
            postalCode: str(issuer.postalCode),
            city: str(issuer.city),
            website: str(issuer.website),
            iban: str(issuer.iban),
            brandColor: str(issuer.brandColor),
            logoUrl: str(issuer.logoUrl),
            documentFooter: str(issuer.documentFooter),
          },
          client: {
            name: str(client.name),
            taxId: str(client.taxId),
            address: str(client.address),
            email: str(client.email),
          },
          estimateNumber: str(snapshot.estimateNumber),
          ...(typeof snapshot.workTitle === 'string' ? { workTitle: snapshot.workTitle } : {}),
          ...(typeof snapshot.extraDescription === 'string'
            ? { extraDescription: snapshot.extraDescription }
            : {}),
          ...(typeof snapshot.contractTitle === 'string'
            ? { contractTitle: snapshot.contractTitle }
            : {}),
          ...(typeof snapshot.contractPeriodStart === 'string'
            ? { contractPeriodStart: snapshot.contractPeriodStart }
            : {}),
          ...(typeof snapshot.contractPeriodEnd === 'string'
            ? { contractPeriodEnd: snapshot.contractPeriodEnd }
            : {}),
          ...(snapshot.estimateAgreement != null
            ? { estimateAgreement: estimateAgreementSchema.parse(snapshot.estimateAgreement) }
            : {}),
        }
      : undefined
  return {
    id: str(row.id),
    tenantId: str(row.tenant_id),
    number: str(row.number),
    estimateId: typeof row.estimate_id === 'string' ? row.estimate_id : null,
    milestoneId: typeof row.milestone_id === 'string' ? row.milestone_id : null,
    workExtraId: typeof row.work_extra_id === 'string' ? row.work_extra_id : null,
    contractPeriodId: typeof row.contract_period_id === 'string' ? row.contract_period_id : null,
    clientId: str(row.client_id),
    concept: str(row.concept),
    totalCents,
    paidCents,
    vatRate: num(row.vat_rate),
    status:
      totalCents > 0 && paidCents >= totalCents ? 'paid' : emailAcceptedAt ? 'sent' : 'issued',
    documentStatus: 'issued',
    emailAcceptedAt,
    issuedAt: str(row.issued_at),
    dueDate: str(row.due_date),
    ...(documentSnapshot ? { snapshot: documentSnapshot } : {}),
  }
}

export const invoiceToRow = (i: Invoice): Row => ({
  id: i.id,
  tenant_id: i.tenantId,
  number: i.number,
  estimate_id: i.estimateId,
  milestone_id: i.milestoneId,
  work_extra_id: i.workExtraId,
  contract_period_id: i.contractPeriodId ?? null,
  client_id: i.clientId,
  concept: i.concept,
  total_cents: i.totalCents,
  paid_cents: i.paidCents,
  vat_rate: i.vatRate,
  status: i.documentStatus,
  issued_at: i.issuedAt,
  due_date: i.dueDate,
})
