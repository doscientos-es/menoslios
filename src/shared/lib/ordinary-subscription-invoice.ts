import { z } from 'zod'

import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

const party = z.object({
  legal_name: z.string().min(1),
  tax_id: z.string().regex(/^[A-Z0-9]{9}$/),
  street: z.string().min(1),
  postal_code: z.string().regex(/^\d{5}$/),
  city: z.string().min(1),
  province: z.string().min(1),
})

const document = z
  .object({
    number: z.string().regex(/^ML-ORD-\d{4}-\d{6,}$/),
    issueDate: z.string().date(),
    type: z.literal('ordinary'),
    issuer: party,
    recipient: party,
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    paidAt: z.string().datetime({ offset: true }),
    concept: z.string().min(1),
    originalNetCents: z.number().int().positive().nullable(),
    netCents: z.number().int().nonnegative(),
    vatPercent: z.literal(21),
    vatCents: z.number().int().nonnegative(),
    totalCents: z.number().int().nonnegative(),
  })
  .refine(
    (invoice) =>
      invoice.netCents + invoice.vatCents === invoice.totalCents &&
      (invoice.originalNetCents === null || invoice.originalNetCents > invoice.netCents),
  )

export type OrdinarySubscriptionInvoice = z.infer<typeof document>

export function isOrdinarySubscriptionInvoiceNumber(value: string | null): value is string {
  return /^ML-ORD-\d{4}-\d{6,}$/.test(value ?? '')
}

export async function loadOrdinarySubscriptionInvoice(paymentId: string) {
  const { data, error } = await createBrowserSupabaseClient().rpc(
    'read_ordinary_subscription_invoice',
    { p_payment: paymentId },
  )
  const invoice = document.safeParse(data)
  if (error || !invoice.success) throw new Error('No se pudo descargar la factura.')
  return invoice.data
}

export async function loadOrdinarySubscriptionQuarter(start: string, end: string) {
  const client = createBrowserSupabaseClient()
  const invoices: OrdinarySubscriptionInvoice[] = []
  let after: string | null = null
  for (;;) {
    const { data, error } = await client.rpc('export_ordinary_subscription_invoices', {
      p_start: start,
      p_end: end,
      p_after: after,
    })
    const page = z.array(document).safeParse(data)
    if (error || !page.success) throw new Error('No se pudo exportar el trimestre.')
    invoices.push(...page.data)
    if (page.data.length < 100) return invoices
    const next = page.data.at(-1)?.number
    if (!next || (after !== null && next <= after)) {
      throw new Error('No se pudo completar la exportación.')
    }
    after = next
  }
}
