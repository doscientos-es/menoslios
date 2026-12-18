import { Button } from '@doscientos/ui'
import { PencilSimple } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'

import { contractBillingLabels } from '@/shared/domain/contract-billing'
import { formatEuros } from '@/shared/domain/money'
import type { Client } from '@/shared/domain/types'
import { calendarDate } from '@/shared/lib/date-range'

import type { ServiceContract } from '../application/contract-actions'
import { ContractAgreementForm } from './contract-agreement-form'
import { ContractLocations } from './contract-locations'
import { ContractQuickActions } from './contract-quick-actions'
import { ContractResourcesSummary } from './contract-resources-summary'
import { ContractStatusPanel } from './contract-status-panel'

const dateFormat = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })
const dateLabel = (date: string | null) =>
  date ? dateFormat.format(calendarDate(date)) : 'Sin definir'

function StepHeading({ number, title }: { number: number; title: string }) {
  return (
    <div className="flex items-start gap-3">
      <span
        aria-hidden="true"
        className="bg-primary/10 text-primary flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
      >
        {number}
      </span>
      <h2 className="text-base font-semibold tracking-tight">{title}</h2>
    </div>
  )
}

export function ContractSummary({
  contract,
  canEdit,
  client,
  active = true,
  onPrint,
  onViewDocument,
  children,
}: {
  contract: ServiceContract
  canEdit: boolean
  client?: Client | undefined
  active?: boolean
  onPrint: () => void
  onViewDocument: () => void
  children: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const canEditDetails = canEdit && (contract.status === 'draft' || contract.status === 'active')

  return (
    <div className="grid items-start gap-5 wrap-anywhere xl:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
      <div className="min-w-0 space-y-6">
        <section className="space-y-4" aria-label="Datos básicos del contrato">
          <StepHeading number={1} title="Datos básicos" />
          <div className="border-border bg-card space-y-4 rounded-lg border p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold">Condiciones del contrato</h3>
              {canEditDetails && !editing ? (
                <Button variant="outline" size="sm" onPress={() => setEditing(true)}>
                  <PencilSimple aria-hidden="true" className="size-4" /> Editar datos
                </Button>
              ) : null}
            </div>
            {editing && canEditDetails ? (
              <ContractAgreementForm
                key={contract.updated_at}
                contract={contract}
                onSaved={() => setEditing(false)}
                onCancel={() => setEditing(false)}
              />
            ) : null}
            <dl className="border-border grid grid-cols-2 gap-4 border-y py-4 tabular-nums lg:grid-cols-4">
              <div>
                <dt className="text-muted-foreground text-xs">Inicio</dt>
                <dd className="mt-1 text-sm font-medium">{dateLabel(contract.starts_on)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Fin</dt>
                <dd className="mt-1 text-sm font-medium">{dateLabel(contract.ends_on)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Hora preferente</dt>
                <dd className="mt-1 text-sm font-medium">
                  {contract.preferred_start?.slice(0, 5) ?? 'Sin definir'}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  Importe · {contractBillingLabels[contract.billing_frequency]}
                </dt>
                <dd className="text-primary mt-1 text-base font-semibold">
                  {contract.price_cents > 0
                    ? formatEuros(contract.price_cents)
                    : 'Pendiente / no facturable'}
                </dd>
              </div>
            </dl>
            {active ? <ContractResourcesSummary contract={contract} /> : null}
            {contract.notes ? (
              <div>
                <h4 className="text-muted-foreground text-xs font-medium">Notas</h4>
                <p className="mt-1 text-sm whitespace-pre-wrap">{contract.notes}</p>
              </div>
            ) : null}
            {contract.origin_estimate_id ? (
              <Link
                to="/presupuestos/$estimateId"
                params={{ estimateId: contract.origin_estimate_id }}
                className="text-primary inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
              >
                Ver presupuesto aceptado →
              </Link>
            ) : null}
            {canEdit && contract.status !== 'draft' ? (
              <p className="text-muted-foreground text-xs">
                La vigencia, la hora preferente y las notas solo se pueden editar antes de activar
                el contrato.
              </p>
            ) : null}
          </div>
          {active ? <ContractLocations contract={contract} /> : null}
        </section>
        <section className="space-y-4" aria-label="Configuración de trabajos">
          <StepHeading number={2} title="Configurar trabajos" />
          {children}
        </section>
        <section className="space-y-4" aria-label="Activación del contrato">
          <StepHeading number={3} title="Activación" />
          <ContractStatusPanel key={contract.id} contract={contract} />
        </section>
      </div>
      {active ? (
        <aside className="space-y-5" aria-label="Acciones del contrato">
          <ContractQuickActions
            contract={contract}
            client={client}
            onPrint={onPrint}
            onViewDocument={onViewDocument}
          />
        </aside>
      ) : null}
    </div>
  )
}
