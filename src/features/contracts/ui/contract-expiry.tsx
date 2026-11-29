import { calendarDate } from '@/shared/lib/date-range'

import { contractExpiryLabel, contractRenewalModeLabels } from '../domain/contract-expiry'

const expiryDate = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })

export function ContractExpiry({
  endsOn,
  today,
  renewalMode,
}: {
  endsOn: string | null
  today: string
  renewalMode: keyof typeof contractRenewalModeLabels
}) {
  return (
    <div className="space-y-0.5 text-sm">
      {endsOn ? (
        <p className="text-foreground font-medium">
          {contractExpiryLabel(endsOn, today)}:{' '}
          <time dateTime={endsOn}>{expiryDate.format(calendarDate(endsOn))}</time>
        </p>
      ) : (
        <p className="text-foreground font-medium">Sin fecha de fin</p>
      )}
      <p className="text-muted-foreground">{contractRenewalModeLabels[renewalMode]}</p>
    </div>
  )
}
