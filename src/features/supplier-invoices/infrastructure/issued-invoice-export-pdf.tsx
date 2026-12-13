import { Document, Page, StyleSheet, Text, View, pdf } from '@react-pdf/renderer'

import { formatEuros } from '@/shared/domain/money'
import type { Invoice } from '@/shared/domain/types'

const styles = StyleSheet.create({
  page: { padding: 42, fontSize: 10, color: '#171717', lineHeight: 1.5 },
  heading: { fontSize: 21, color: '#2a4227', marginBottom: 15 },
  section: { marginTop: 16, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#b9cbb7' },
  label: { fontSize: 11, fontWeight: 700, marginBottom: 5 },
  total: { fontWeight: 700, marginTop: 6 },
})

export function issuedInvoicePdf(
  invoice: Invoice,
  fallback: { name: string; taxId: string; address: string | null },
  cutoff: string,
) {
  const issuer = invoice.snapshot?.issuer ?? fallback
  const recipient = invoice.snapshot?.client
  const base = Math.round(invoice.totalCents / (1 + invoice.vatRate / 100))
  return pdf(
    <Document
      title={'Factura ' + invoice.number}
      creationDate={new Date(cutoff)}
      modificationDate={new Date(cutoff)}
    >
      <Page size="A4" style={styles.page}>
        <Text style={styles.heading}>Factura {invoice.number}</Text>
        <Text>
          Emisión {invoice.issuedAt} · Vencimiento {invoice.dueDate}
        </Text>
        <View style={styles.section}>
          <Text style={styles.label}>Emisor</Text>
          <Text>
            {issuer.name} · {issuer.taxId}
          </Text>
          {issuer.address ? <Text>{issuer.address}</Text> : null}
        </View>
        <View style={styles.section}>
          <Text style={styles.label}>Destinatario</Text>
          <Text>
            {recipient?.name ?? invoice.clientId}
            {recipient?.taxId ? ' · ' + recipient.taxId : ''}
          </Text>
          {recipient?.address ? <Text>{recipient.address}</Text> : null}
        </View>
        <View style={styles.section}>
          <Text style={styles.label}>{invoice.snapshot?.extraDescription ?? invoice.concept}</Text>
          <Text>Base imponible {formatEuros(base)}</Text>
          <Text>
            IVA {invoice.vatRate} % · {formatEuros(invoice.totalCents - base)}
          </Text>
          <Text style={styles.total}>Total {formatEuros(invoice.totalCents)}</Text>
        </View>
        {invoice.snapshot?.issuer.documentFooter ? (
          <Text style={styles.section}>{invoice.snapshot.issuer.documentFooter}</Text>
        ) : null}
      </Page>
    </Document>,
  ).toBlob()
}
