import { Button, Input } from '@doscientos/ui'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { downloadTextFile } from '@/shared/domain/csv'
import { loadOrdinarySubscriptionQuarter } from '@/shared/lib/ordinary-subscription-invoice'

import {
  lastClosedQuarter,
  quarterPeriod,
  subscriptionInvoicesCsv,
} from '../domain/subscription-invoice-export'
import { PlatformField, PlatformSelect } from './platform-form-field'
import { platformPanelClass } from './platform-ui'

export function PlatformInvoiceQuarter() {
  const [initial] = useState(() => lastClosedQuarter(new Date()))
  const [year, setYear] = useState(String(initial.year))
  const [quarter, setQuarter] = useState(String(initial.quarter))
  const validYear = /^\d{4}$/.test(year) && +year >= 2000 && +year <= 9998
  const download = useMutation({
    mutationFn: async (format: 'csv' | 'pdf') => {
      const period = quarterPeriod(Number(year), Number(quarter))
      const invoices = await loadOrdinarySubscriptionQuarter(period.start, period.end)
      const label = `${period.year}-T${period.quarter}`
      if (format === 'pdf') {
        const { downloadOrdinarySubscriptionQuarterPdf } =
          await import('@/shared/ui/ordinary-subscription-invoice-pdf')
        await downloadOrdinarySubscriptionQuarterPdf(invoices, label)
        return invoices.length
      }
      const csv = subscriptionInvoicesCsv(
        invoices.map((invoice) => ({
          ...invoice,
          issuerName: invoice.issuer.legal_name,
          issuerTaxId: invoice.issuer.tax_id,
          recipientName: invoice.recipient.legal_name,
          recipientTaxId: invoice.recipient.tax_id,
        })),
        period,
      )
      downloadTextFile(`menos-lios-facturas-${label}.csv`, csv)
      return invoices.length
    },
  })
  return (
    <section aria-label="Exportación trimestral" className={`${platformPanelClass} space-y-2 p-4`}>
      <h2 className="font-semibold">Libro trimestral para gestoría</h2>
      <p className="text-muted-foreground text-sm">
        Incluye las facturas ordinarias emitidas en Menos Líos. Las facturas históricas de
        Backoffice se exportan desde Backoffice.
      </p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (validYear && !download.isPending) download.mutate('csv')
        }}
      >
        <PlatformField label="Año" className="w-28">
          {(control) => (
            <Input
              {...control}
              inputMode="numeric"
              maxLength={4}
              value={year}
              onChange={(event) => {
                setYear(event.currentTarget.value)
                download.reset()
              }}
            />
          )}
        </PlatformField>
        <PlatformField label="Trimestre" className="w-32">
          {(control) => (
            <PlatformSelect
              {...control}
              value={quarter}
              options={[1, 2, 3, 4].map((value) => ({
                id: String(value),
                label: `T${value}`,
              }))}
              onChange={(value) => {
                setQuarter(value)
                download.reset()
              }}
            />
          )}
        </PlatformField>
        <Button type="submit" variant="outline" isDisabled={!validYear || download.isPending}>
          {download.isPending && download.variables === 'csv' ? 'Preparando…' : 'Descargar CSV'}
        </Button>
        <Button
          type="button"
          variant="outline"
          isDisabled={!validYear || download.isPending}
          onPress={() => download.mutate('pdf')}
        >
          {download.isPending && download.variables === 'pdf'
            ? 'Preparando…'
            : 'Descargar PDF agrupado'}
        </Button>
      </form>
      {download.isError ? <p role="alert">No se pudo exportar el trimestre.</p> : null}
      {download.isSuccess ? (
        <output>
          {download.data === 0
            ? 'No hay facturas para este trimestre.'
            : `Facturas incluidas: ${download.data}.`}
        </output>
      ) : null}
    </section>
  )
}
