import type { CSSProperties, Ref } from 'react'

import '@/features/invoices/ui/invoice-document.css'
import { documentAccent } from '@/shared/domain/document-appearance'
import { formatEuros } from '@/shared/domain/money'

import type { Proforma } from '../domain/proforma'

const dates = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC' })
const dateLabel = (value: string) => dates.format(new Date(`${value}T00:00:00Z`))

function Party({ party, label }: { party: Proforma['issuer']; label: string }) {
  return (
    <>
      <p className="invoice-sheet-label">{label}</p>
      <h3>{party.name}</h3>
      {party.taxId ? <p>NIF / CIF: {party.taxId}</p> : null}
      {party.address ? <p className="invoice-sheet-address">{party.address}</p> : null}
      {party.locality ? <p>{party.locality}</p> : null}
      {party.email ? <p>{party.email}</p> : null}
    </>
  )
}

export function ProformaDocument({
  proforma,
  documentRef,
}: {
  proforma: Proforma
  documentRef?: Ref<HTMLElement>
}) {
  const { issuer, recipient } = proforma
  const base = Math.round(proforma.total_cents / (1 + proforma.vat_rate / 100))
  const style = {
    '--invoice-brand': documentAccent(issuer.brandColor ?? undefined) ?? '#2a4227',
    overflowWrap: 'anywhere',
  } as CSSProperties
  return (
    <article
      ref={documentRef}
      className="invoice-document invoice-sheet"
      style={style}
      aria-label={`Factura proforma ${proforma.number}`}
    >
      <header className="invoice-sheet-header">
        <div className="invoice-sheet-identity">
          {issuer.logoUrl ? (
            <img className="invoice-sheet-logo" src={issuer.logoUrl} alt="" />
          ) : null}
          <Party party={issuer} label="Emisor" />
        </div>
        <div className="invoice-sheet-reference">
          <h2>Factura proforma</h2>
          <p className="invoice-sheet-number">{proforma.number}</p>
          <p>
            <strong>
              {proforma.cancelled_at ? 'Anulada · ' : ''}No válida como factura fiscal
            </strong>
          </p>
          <dl className="invoice-sheet-dates">
            <div>
              <dt>Fecha del documento</dt>
              <dd>{dateLabel(proforma.document_date)}</dd>
            </div>
            {proforma.valid_until ? (
              <div>
                <dt>Válida hasta</dt>
                <dd>{dateLabel(proforma.valid_until)}</dd>
              </div>
            ) : null}
          </dl>
        </div>
      </header>
      <section aria-label="Datos del cliente" className="invoice-sheet-client">
        <div>
          <Party party={recipient} label="Cliente" />
        </div>
        <div className="invoice-sheet-origin">
          {proforma.estimate_number ? <p>Presupuesto: {proforma.estimate_number}</p> : null}
          {proforma.customer_reference ? (
            <p>Referencia del cliente: {proforma.customer_reference}</p>
          ) : null}
        </div>
      </section>
      <section aria-label="Importes de la proforma">
        <table className="invoice-sheet-lines">
          <thead>
            <tr>
              <th scope="col">Concepto</th>
              <th scope="col" className="invoice-sheet-amount">
                Importe sin IVA
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="invoice-sheet-concept">{proforma.concept}</td>
              <td className="invoice-sheet-amount">{formatEuros(base)}</td>
            </tr>
          </tbody>
        </table>
        <dl className="invoice-sheet-totals">
          <div>
            <dt>IVA {proforma.vat_rate}%</dt>
            <dd>{formatEuros(proforma.total_cents - base)}</dd>
          </div>
          <div className="invoice-sheet-total">
            <dt>Total proforma</dt>
            <dd>{formatEuros(proforma.total_cents)}</dd>
          </div>
        </dl>
      </section>
      <footer className="invoice-sheet-footer">
        {proforma.payment_instructions ? (
          <section className="invoice-sheet-payment" aria-label="Instrucciones de pago">
            <h3>Instrucciones de pago</h3>
            <p className="invoice-sheet-concept">{proforma.payment_instructions}</p>
          </section>
        ) : null}
        <p className="invoice-sheet-legal">
          Documento comercial sin validez fiscal. No acredita el pago.
        </p>
      </footer>
    </article>
  )
}
