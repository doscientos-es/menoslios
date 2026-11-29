import { writeCsv } from '@/shared/lib/write-csv'

import { contractRenewalModeLabels } from './contract-expiry'
import { contractStatusLabels, type ContractStatus } from './contract-status'

type RenewalCsvRow = {
  title: string
  client_id: string
  ends_on: string | null
  status: ContractStatus
  renewal_mode: keyof typeof contractRenewalModeLabels
}

/** Only what an office team needs to review renewals; never export documents or notes. */
export function buildContractRenewalsCsv(
  rows: readonly RenewalCsvRow[],
  clientName: (id: string) => string,
): string {
  return writeCsv(
    ['Contrato', 'Cliente', 'Fecha de fin', 'Estado', 'Renovación'],
    rows.map((row) => [
      row.title,
      clientName(row.client_id),
      row.ends_on ?? '',
      contractStatusLabels[row.status],
      contractRenewalModeLabels[row.renewal_mode],
    ]),
  )
}
