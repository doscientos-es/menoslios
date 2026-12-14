import { z } from 'zod'

import { estimateTotals, milestoneAmounts } from '@/shared/domain/estimate'
import { parseEuros } from '@/shared/domain/money'
import type { Estimate } from '@/shared/domain/types'

export const proformaLimits = { concept: 200, reference: 100, instructions: 500, cents: 1e9 }

export const parseProformaDraft = (input: unknown, today: string) =>
  z
    .object({
      clientId: z.string().uuid('Selecciona un cliente.'),
      concept: z.string().trim().min(1, 'Escribe un concepto.').max(proformaLimits.concept),
      amount: z
        .string()
        .trim()
        .regex(/^\d+(?:[.,]\d{1,2})?$/, 'Introduce un importe con hasta dos decimales.')
        .transform(parseEuros)
        .pipe(
          z.number().int().min(1, 'El importe debe ser mayor que cero.').max(proformaLimits.cents),
        ),
      vat: z
        .string()
        .trim()
        .regex(/^\d+(?:[.,]\d{1,2})?$/, 'Introduce un tipo de IVA válido.')
        .transform((value) => Number(value.replace(',', '.')))
        .pipe(z.number().min(0).max(100, 'El IVA no puede superar el 100 %.')),
      validUntil: z
        .union([z.literal(''), z.string().date()])
        .refine((value) => !value || value >= today, {
          message: 'La validez no puede terminar antes de hoy.',
        }),
      instructions: z.string().trim().max(proformaLimits.instructions),
      customerReference: z.string().trim().max(proformaLimits.reference),
    })
    .safeParse(input)

export type ProformaDraft = NonNullable<ReturnType<typeof parseProformaDraft>['data']>

export function proformaEstimateDefaults(estimate: Estimate, milestoneId?: string) {
  const { totalCents } = estimateTotals(estimate)
  const milestone = milestoneId
    ? milestoneAmounts(estimate.milestones, totalCents).find((item) => item.id === milestoneId)
    : undefined
  if (milestoneId && !milestone) return null
  return {
    concept: [estimate.title, milestone?.label]
      .filter(Boolean)
      .join(' · ')
      .slice(0, proformaLimits.concept),
    amount: milestone?.amountCents ?? totalCents,
    vat: estimate.vatRate,
  }
}

const party = z.object({
  name: z.string(),
  taxId: z.string().nullish(),
  address: z.string().nullish(),
  locality: z.string().nullish(),
  email: z.string().nullish(),
  logoUrl: z.string().nullish(),
  brandColor: z.string().nullish(),
})

export const proformaSummarySchema = z.object({
  id: z.string().uuid(),
  number: z.string(),
  concept: z.string(),
  total_cents: z.number().int(),
  recipient: party,
  cancelled_at: z.string().nullable(),
})

export const proformaSchema = proformaSummarySchema.extend({
  client_id: z.string().uuid(),
  estimate_id: z.string().uuid().nullable(),
  milestone_id: z.string().uuid().nullable(),
  estimate_number: z.string().nullable(),
  vat_rate: z.number(),
  document_date: z.string().date(),
  valid_until: z.string().date().nullable(),
  payment_instructions: z.string(),
  customer_reference: z.string(),
  issuer: party,
})

export type Proforma = z.infer<typeof proformaSchema>
