import { Input } from '@doscientos/ui'

import { FormField, SelectField } from '@/shared/ui/form'

import {
  invoiceQuarterOptions,
  invoiceQuarterPeriod,
  type IssuePeriod,
} from '../domain/invoice-issue-period'

export function InvoiceIssuePeriodFields({
  period: { desde, hasta },
  dates,
  today,
  onChange,
}: {
  period: IssuePeriod
  dates: readonly string[]
  today: string
  onChange: (period: IssuePeriod) => void
}) {
  const hasIssuePeriod = Boolean(desde || hasta)
  const quarters = invoiceQuarterOptions(dates, today)
  const selectedQuarter = quarters.find(({ value }) => {
    const quarter = invoiceQuarterPeriod(value)
    return quarter.desde === desde && quarter.hasta === hasta
  })?.value
  return (
    <>
      <SelectField
        label="Trimestre de emisión"
        className="w-full"
        value={selectedQuarter ?? (hasIssuePeriod ? 'custom' : 'all')}
        options={[
          { value: 'all', label: 'Todos los periodos' },
          ...quarters,
          ...(hasIssuePeriod && !selectedQuarter
            ? [{ value: 'custom', label: 'Fechas personalizadas' }]
            : []),
        ]}
        onChange={(value) => {
          if (value !== 'custom') onChange(invoiceQuarterPeriod(value))
        }}
      />
      <div className="grid w-full min-w-0 gap-2">
        <FormField label="Emisión desde" className="min-w-0">
          <Input
            type="date"
            className="w-full min-w-0 max-md:min-h-11"
            value={desde ?? ''}
            onChange={({ target: { value } }) =>
              onChange({
                ...(value ? { desde: value } : {}),
                ...(hasta ? { hasta } : {}),
              })
            }
          />
        </FormField>
        <FormField label="Emisión hasta" className="min-w-0">
          <Input
            type="date"
            className="w-full min-w-0 max-md:min-h-11"
            value={hasta ?? ''}
            onChange={({ target: { value } }) =>
              onChange({
                ...(desde ? { desde } : {}),
                ...(value ? { hasta: value } : {}),
              })
            }
          />
        </FormField>
      </div>
    </>
  )
}
