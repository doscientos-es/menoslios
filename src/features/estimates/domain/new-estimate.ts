import { companyEstimateDesign } from '@/shared/domain/document-library'
import { defaultMilestones, formatEstimateNumber } from '@/shared/domain/estimate'
import { estimateSectionsSchema, type EstimateFormat } from '@/shared/domain/estimate-document'
import { formLimits } from '@/shared/domain/form-limits'
import type { Estimate, Tenant } from '@/shared/domain/types'

import { createEstimateSection, requiredEstimateSectionsError } from './estimate-sections'

export type EstimatePurpose = 'work' | 'contract'

/** The existing conversion fields are also the persisted distinction between the two proposals. */
export function estimatePurposePatch(purpose: EstimatePurpose): Partial<Estimate> {
  return purpose === 'work'
    ? { conversionDestination: 'work', automaticContract: false, contractBillingFrequency: 'once' }
    : {
        conversionDestination: 'contract',
        automaticContract: true,
        contractBillingFrequency: 'monthly',
      }
}

/** Preparing a form never reserves a number or writes to the store. */
export function buildEstimateDraft(
  tenant: Tenant,
  clientId: string,
  title: string,
  documentFormat: EstimateFormat,
  newId: () => string,
  now = new Date(),
  purpose: EstimatePurpose = 'contract',
): Estimate {
  return {
    id: newId(),
    tenantId: tenant.id,
    number: formatEstimateNumber(tenant.nextEstimateNumber, now.getFullYear()),
    clientId,
    title: title.trim() || 'Nuevo servicio',
    status: 'draft',
    documentFormat,
    documentDesign: companyEstimateDesign(tenant),
    sections:
      documentFormat === 'sections'
        ? [
            createEstimateSection('description', newId),
            createEstimateSection('work_table', newId),
            createEstimateSection('prices', newId),
          ]
        : [],
    ...estimatePurposePatch(purpose),
    lines: [],
    discountType: 'none',
    discountValue: 0,
    vatRate: tenant.defaultVatRate,
    milestones: defaultMilestones(tenant.defaultDepositPercent).map((item) => ({
      ...item,
      id: newId(),
    })),
    clauses:
      documentFormat === 'sections'
        ? ''
        : 'Validez de 30 días. Los cambios sobre lo presupuestado se facturan aparte. Los plazos dependen de la disponibilidad de materiales.',
    validUntil: new Date(now.getTime() + 30 * 86_400_000).toISOString().slice(0, 10),
    createdAt: now.toISOString().slice(0, 10),
  }
}

/** Parts of the new-estimate form that can carry their own error message. */
export type NewEstimateField = 'title' | 'client' | 'validUntil' | 'price' | 'lines' | 'sections'

/** Every problem that blocks creating the estimate, keyed by the field that shows it. */
export function newEstimateIssues(estimate: Estimate): Partial<Record<NewEstimateField, string>> {
  const issues: Partial<Record<NewEstimateField, string>> = {}
  const add = (field: NewEstimateField, message: string) => {
    issues[field] ??= message
  }
  const sectionsError = requiredEstimateSectionsError(estimate)
  if (sectionsError) add('sections', sectionsError)
  if (!estimate.clientId) add('client', 'Selecciona un cliente.')
  if (!estimate.title.trim()) add('title', 'Escribe el título del presupuesto.')
  else if (estimate.title.trim().length > formLimits.estimateTitle)
    add('title', `El título no puede superar ${formLimits.estimateTitle} caracteres.`)
  const validDate = new Date(`${estimate.validUntil}T00:00:00Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(estimate.validUntil) ||
    !Number.isFinite(validDate.getTime()) ||
    validDate.toISOString().slice(0, 10) !== estimate.validUntil
  )
    add('validUntil', 'Indica hasta qué fecha es válido el presupuesto.')
  if (!estimate.lines.length)
    add('price', 'Añade al menos un precio o una partida antes de crear el presupuesto.')
  else if (
    estimate.lines.some(
      (line) =>
        !line.description.trim() ||
        !Number.isFinite(line.quantity) ||
        line.quantity <= 0 ||
        !Number.isSafeInteger(line.unitPriceCents) ||
        line.unitPriceCents < 0,
    )
  )
    add('lines', 'Revisa la descripción, cantidad y precio de las partidas.')
  if (estimate.documentFormat === 'sections') {
    const parsed = estimateSectionsSchema.safeParse(estimate.sections)
    if (
      !parsed.success ||
      !parsed.data.length ||
      parsed.data.some((section) => !section.title.trim())
    )
      add('sections', 'Revisa el contenido de las secciones del presupuesto.')
    else {
      const referenced = new Set(
        parsed.data.flatMap((section) => (section.type === 'prices' ? section.lineIds : [])),
      )
      if (
        referenced.size !== estimate.lines.length ||
        estimate.lines.some((line) => !referenced.has(line.id))
      )
        add('price', 'Revisa los precios de las secciones del presupuesto.')
    }
  }
  return issues
}

export function newEstimateError(estimate: Estimate): string | null {
  return Object.values(newEstimateIssues(estimate))[0] ?? null
}
