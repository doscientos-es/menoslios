import { z } from 'zod'

import { formLimits } from '@/shared/domain/form-limits'

import type { InvoiceCollection } from '../domain/invoice-collection'
import { invoiceDraftSources, type InvoiceDraftSource } from '../domain/invoice-draft'
import { invoiceIssueDate, type IssuePeriod } from '../domain/invoice-issue-period'

export const invoiceTabs = ['emitidas', 'trabajos', 'borradores', 'visitas', 'proformas'] as const

export type InvoiceTab = (typeof invoiceTabs)[number]

const id = z.string().uuid()

export function validateInvoicesSearch(search: Record<string, unknown>): IssuePeriod & {
  q?: string
  cobro?: Exclude<InvoiceCollection, 'todas'>
  cliente?: string
  estado?: 'issued' | 'sent' | 'paid'
  tab?: InvoiceTab
  trabajo?: string
  visita?: string
  borrador?: string
  fuente?: InvoiceDraftSource
  proforma?: string
  presupuestoProforma?: string
  plazoProforma?: string
  paginaProformas?: number
} {
  const tab = invoiceTabs.find((candidate) => candidate === search.tab)
  const q =
    typeof search.q === 'string' && search.q !== ''
      ? search.q.slice(0, formLimits.searchQuery)
      : undefined

  const desde = invoiceIssueDate(search.desde)
  const hasta = invoiceIssueDate(search.hasta)
  const cobro = search.cobro
  const cliente = id.safeParse(search.cliente)
  const estado = search.estado
  const workId = tab === 'trabajos' ? id.safeParse(search.trabajo) : undefined
  const visitId = tab === 'visitas' ? id.safeParse(search.visita) : undefined
  const draftId = tab === 'borradores' ? id.safeParse(search.borrador) : undefined
  const fuente = invoiceDraftSources.find((candidate) => candidate === search.fuente)
  const proforma =
    tab === 'proformas'
      ? z.union([id, z.literal('nueva')]).safeParse(search.proforma).data
      : undefined
  const quote = proforma === 'nueva' ? id.safeParse(search.presupuestoProforma).data : undefined
  const milestone = quote ? id.safeParse(search.plazoProforma).data : undefined
  const page =
    tab === 'proformas'
      ? z.number().int().min(1).max(100000).safeParse(search.paginaProformas).data
      : undefined
  return {
    ...(q ? { q } : {}),
    ...(desde ? { desde } : {}),
    ...(hasta ? { hasta } : {}),
    ...(tab ? { tab } : {}),
    ...(workId?.success ? { trabajo: workId.data } : {}),
    ...(visitId?.success ? { visita: visitId.data } : {}),
    ...(draftId?.success && fuente ? { borrador: draftId.data, fuente } : {}),
    ...(proforma ? { proforma } : {}),
    ...(quote ? { presupuestoProforma: quote } : {}),
    ...(milestone ? { plazoProforma: milestone } : {}),
    ...(page ? { paginaProformas: page } : {}),
    ...(cliente.success ? { cliente: cliente.data } : {}),
    ...(estado === 'issued' || estado === 'sent' || estado === 'paid' ? { estado } : {}),
    ...(cobro === 'pendientes' || cobro === 'vencidas' ? { cobro } : {}),
  }
}
