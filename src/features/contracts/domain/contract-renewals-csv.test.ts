import { describe, expect, it } from 'vitest'

import { buildContractRenewalsCsv } from './contract-renewals-csv'

describe('CSV de vencimientos', () => {
  it('usa solo las columnas operativas y conserva el orden visible', () => {
    const first = {
      title: 'Mantenimiento; anual',
      client_id: 'one',
      ends_on: '2026-12-19',
      status: 'active' as const,
      renewal_mode: 'manual' as const,
      notes: 'No exportar',
      signed_document_path: 'documento-privado',
    }
    const csv = buildContractRenewalsCsv(
      [first, { ...first, title: 'Segundo', client_id: 'two', status: 'paused' }],
      (id) => (id === 'one' ? 'Alborán' : 'Empresa Norte'),
    )
    expect(csv).toBe(
      '\uFEFFContrato;Cliente;Fecha de fin;Estado;Renovación\r\n' +
        '"Mantenimiento; anual";Alborán;2026-12-19;Activo;Renovación manual\r\n' +
        'Segundo;Empresa Norte;2026-12-19;Inactivo;Renovación manual\r\n',
    )
    expect(csv).not.toContain('No exportar')
    expect(csv).not.toContain('documento-privado')
  })

  it('previene interpretar título o cliente como fórmula de hoja de cálculo', () => {
    const csv = buildContractRenewalsCsv(
      [
        {
          title: '=1+1',
          client_id: 'one',
          ends_on: '2026-12-19',
          status: 'active',
          renewal_mode: 'pending',
        },
      ],
      () => '+1+2',
    )
    expect(csv).toContain('"\'=1+1";"\'+1+2"')
  })
})
