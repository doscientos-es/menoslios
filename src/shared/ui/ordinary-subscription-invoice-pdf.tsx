import { Document, Page, pdf, StyleSheet, Text, View } from '@react-pdf/renderer'

import { formatEuros } from '@/shared/domain/money'
import type { OrdinarySubscriptionInvoice } from '@/shared/lib/ordinary-subscription-invoice'

const styles = StyleSheet.create({
  page: { padding: 42, fontSize: 11, color: '#20251f', fontFamily: 'Helvetica' },
  title: { fontSize: 24, fontFamily: 'Helvetica-Bold', marginBottom: 9 },
  heading: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginBottom: 5 },
  party: { marginTop: 17, lineHeight: 1.4 },
  section: { marginTop: 22, lineHeight: 1.5 },
  divider: { marginTop: 18, paddingTop: 12, borderTopWidth: 1, borderTopColor: '#b7bfb5' },
})

function fiscalDate(date: string) {
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeZone: 'Europe/Madrid',
  }).format(new Date(date))
}

function Party({ title, party }: { title: string; party: OrdinarySubscriptionInvoice['issuer'] }) {
  return (
    <View style={styles.party} wrap={false}>
      <Text style={styles.heading}>{title}</Text>
      <Text>{party.legal_name}</Text>
      <Text>NIF: {party.tax_id}</Text>
      <Text>{party.street}</Text>
      <Text>{`${party.postal_code} ${party.city}, ${party.province}, España`}</Text>
    </View>
  )
}

function InvoicePage({ invoice }: { invoice: OrdinarySubscriptionInvoice }) {
  return (
    <Page size="A4" style={styles.page}>
      <Text style={styles.title}>Factura {invoice.number}</Text>
      <Text>Fecha de emisión: {fiscalDate(invoice.issueDate)}</Text>
      <Party title="Emisor" party={invoice.issuer} />
      <Party title="Destinatario" party={invoice.recipient} />
      <View style={styles.section} wrap={false}>
        <Text style={styles.heading}>{invoice.concept}</Text>
        <Text>
          Periodo: {fiscalDate(invoice.startsAt)} a {fiscalDate(invoice.endsAt)}
        </Text>
        <Text>Fecha de cobro: {fiscalDate(invoice.paidAt)}</Text>
        <Text>Cantidad: 1 suscripción</Text>
        <Text>
          Precio unitario sin IVA: {formatEuros(invoice.originalNetCents ?? invoice.netCents)}
        </Text>
        {invoice.originalNetCents !== null ? (
          <Text>Descuento sin IVA: {formatEuros(invoice.originalNetCents - invoice.netCents)}</Text>
        ) : null}
      </View>
      <View style={styles.divider} wrap={false}>
        <Text>Base imponible: {formatEuros(invoice.netCents)}</Text>
        <Text>
          IVA ({invoice.vatPercent} %): {formatEuros(invoice.vatCents)}
        </Text>
        <Text style={styles.heading}>Total: {formatEuros(invoice.totalCents)}</Text>
      </View>
    </Page>
  )
}

export function OrdinarySubscriptionInvoiceDocument({
  invoice,
}: {
  invoice: OrdinarySubscriptionInvoice
}) {
  return (
    <Document title={`Factura ${invoice.number} · Menos Líos`}>
      <InvoicePage invoice={invoice} />
    </Document>
  )
}

export async function downloadOrdinarySubscriptionInvoicePdf(invoice: OrdinarySubscriptionInvoice) {
  const blob = await pdf(<OrdinarySubscriptionInvoiceDocument invoice={invoice} />).toBlob()
  downloadPdfBlob(blob, `Factura-${invoice.number}.pdf`)
}

export async function downloadOrdinarySubscriptionQuarterPdf(
  invoices: OrdinarySubscriptionInvoice[],
  label: string,
) {
  // Bounded volumes keep PDF generation usable even on the assessor's phone.
  const volumeSize = 100
  for (let offset = 0; offset < invoices.length; offset += volumeSize) {
    const blob = await pdf(
      <Document title={`Facturas ${label} · Menos Líos`}>
        {invoices.slice(offset, offset + volumeSize).map((invoice) => (
          <InvoicePage key={invoice.number} invoice={invoice} />
        ))}
      </Document>,
    ).toBlob()
    const volume = invoices.length > volumeSize ? `-${offset / volumeSize + 1}` : ''
    downloadPdfBlob(blob, `menos-lios-facturas-${label}${volume}.pdf`)
  }
}

function downloadPdfBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = window.document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
