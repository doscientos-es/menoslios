import { useId, useState } from 'react'

import {
  contractBillingLabels,
  type ContractBillingFrequency,
} from '@/shared/domain/contract-billing'
import { formatEuros } from '@/shared/domain/money'
import type { Estimate } from '@/shared/domain/types'
import { newId } from '@/shared/store/store'
import { FormField, SelectField } from '@/shared/ui/form'

import {
  changeSectionPrice,
  estimatePriceFrequency,
  sectionPriceBreakdown,
  sectionPriceBeforeDiscount,
  sectionPriceTotal,
  type PriceSection,
} from '../domain/estimate-section-price'
import {
  estimateFieldAnchor,
  useEstimateFieldError,
  usePatchEstimate,
} from './estimate-draft-context'
import { EstimatePriceNarrative } from './estimate-price-narrative'
import { PriceInput } from './price-input'

export function EstimateSectionPriceEditor({
  estimate,
  section,
}: {
  estimate: Estimate
  section: PriceSection
}) {
  const patchEstimate = usePatchEstimate()
  const [error, setError] = useState<string | null>(null)
  const priceError = useEstimateFieldError('price')
  const priceErrorId = useId()
  const frequency = estimatePriceFrequency(estimate)
  const breakdown = sectionPriceBreakdown(estimate, section)
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div {...estimateFieldAnchor('price')}>
          <FormField label="Precio con impuestos incluidos (€)">
            <PriceInput
              label="Precio con impuestos incluidos"
              invalid={Boolean(priceError)}
              describedBy={priceError ? priceErrorId : undefined}
              cents={sectionPriceBeforeDiscount(estimate, section)}
              onCommit={(cents) => {
                const result = changeSectionPrice(estimate, section, cents, newId)
                if (!result.ok) {
                  setError(result.error)
                  return
                }
                setError(null)
                patchEstimate(estimate.id, result.patch)
              }}
            />
            {priceError ? (
              <span id={priceErrorId} role="alert" className="text-destructive mt-1 block text-xs">
                {priceError}
              </span>
            ) : null}
          </FormField>
        </div>
        {estimate.conversionDestination === 'contract' ? (
          <SelectField
            label="Periodicidad del precio"
            value={frequency}
            options={Object.entries(contractBillingLabels).map(([value, label]) => ({
              value,
              label,
            }))}
            onChange={(value) =>
              patchEstimate(estimate.id, {
                contractBillingFrequency: value as ContractBillingFrequency,
              })
            }
          />
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {section.lineIds.length > 1 ? (
        <p className="text-muted-foreground text-xs">
          Al cambiar el precio, las partidas de esta sección se resumirán en un único importe.
        </p>
      ) : null}
      <dl
        aria-label="Desglose del precio antes del descuento global"
        className="bg-muted/30 grid gap-x-4 gap-y-1 rounded-lg border p-3 text-sm sm:grid-cols-3"
      >
        <BreakdownRow label="Base imponible" cents={breakdown.baseCents} />
        <BreakdownRow label={`IVA ${estimate.vatRate}%`} cents={breakdown.vatCents} />
        <BreakdownRow label="Total calculado" cents={breakdown.totalCents} total />
      </dl>
      <p className="text-muted-foreground text-xs">
        {estimate.conversionDestination === 'contract'
          ? 'La periodicidad se aplica a todo el presupuesto.'
          : frequency === 'once'
            ? 'El importe corresponde a la obra completa, no a una cuota periódica.'
            : 'Este borrador conserva un precio periódico anterior; revísalo en los datos generales.'}
        {estimate.discountType !== 'none'
          ? ' Introduce el precio antes del descuento global; la redacción incluye el descuento aplicado.'
          : ''}
      </p>
      <div aria-label="Redacción del precio" className="bg-muted/30 rounded-lg border p-4 text-sm">
        <EstimatePriceNarrative
          amountCents={sectionPriceTotal(estimate, section)}
          frequency={frequency}
        />
      </div>
    </div>
  )
}

function BreakdownRow({
  label,
  cents,
  total = false,
}: {
  label: string
  cents: number
  total?: boolean
}) {
  return (
    <div className={total ? 'border-t pt-1 font-semibold sm:border-t-0 sm:pt-0' : ''}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{formatEuros(cents)}</dd>
    </div>
  )
}
