import { Button } from '@doscientos/ui'
import { useEffect, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'

import { loadPublicInvoice, type PublicInvoice } from '../application/public-invoice-actions'
import { invoiceOutstandingCents } from '../domain/invoice-collection'
import { InvoiceDocument } from './invoice-document'

function takeTokenFromFragment() {
  if (typeof window === 'undefined') return ''
  const token = window.location.hash.slice(1)
  if (window.location.pathname === '/factura' && window.location.hash)
    window.history.replaceState(window.history.state, '', window.location.pathname)
  return /^[0-9a-f]{64}$/.test(token) ? token : ''
}

export function PublicInvoicePage() {
  const [token] = useState(takeTokenFromFragment)
  const [data, setData] = useState<PublicInvoice | null>(null)
  const [loading, setLoading] = useState(Boolean(token))

  useEffect(() => {
    if (!token) return
    let cancelled = false
    void loadPublicInvoice(token).then((result) => {
      if (cancelled) return
      setData(result.ok ? result.data : null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [token])

  if (loading) return <main className="mx-auto max-w-3xl p-6 text-sm">Cargando factura…</main>
  if (!data) {
    return (
      <main className="mx-auto max-w-xl p-6">
        <h1 className="text-xl font-semibold">Enlace no disponible</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          La factura no está disponible. El enlace puede haber caducado o sido revocado; pide a la
          empresa que te envíe uno nuevo.
        </p>
      </main>
    )
  }

  const { invoice, tenant } = data
  const outstanding = invoiceOutstandingCents(invoice)
  return (
    <main className="bg-muted/30 min-h-screen overflow-x-auto px-3 py-6 sm:px-6 print:bg-white print:p-0">
      <header className="mx-auto mb-4 flex max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-xl font-semibold">Factura {invoice.number}</h1>
          <p className="text-lg font-semibold tabular-nums">
            {invoice.status === 'paid' ? 'Factura cobrada' : `Quedan ${formatEuros(outstanding)}`}
          </p>
          <p className="text-muted-foreground text-sm tabular-nums">
            Total {formatEuros(invoice.totalCents)}
            {invoice.paidCents > 0 && invoice.status !== 'paid'
              ? ` · Recibidos ${formatEuros(invoice.paidCents)}`
              : ''}
            {invoice.status !== 'paid' && invoice.dueDate ? ` · Vence el ${invoice.dueDate}` : ''}
          </p>
        </div>
        <Button variant="outline" onPress={() => window.print()}>
          Imprimir o guardar PDF
        </Button>
      </header>
      <div className="mx-auto w-fit max-w-full min-w-0">
        <InvoiceDocument
          invoice={invoice}
          client={undefined}
          tenant={tenant}
          estimateNumber={invoice.snapshot?.estimateNumber}
        />
      </div>
    </main>
  )
}
