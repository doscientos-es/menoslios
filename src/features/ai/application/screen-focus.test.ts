import { describe, expect, it } from 'vitest'

import type { Client, Estimate } from '@/shared/domain/types'

import { screenFocus } from './screen-focus'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const estimateId = 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843'
const data = {
  clients: [{ id: clientId, tenantId: 't', name: 'Alberto' } as Client],
  estimates: [{ id: estimateId, tenantId: 't', title: '', number: 'P-2026-001' } as Estimate],
}

describe('pantalla abierta de Lía', () => {
  it('identifica el cliente o presupuesto de la página abierta', () => {
    expect(screenFocus(`/clientes/${clientId}`, data, 't')).toEqual({
      type: 'cliente',
      id: clientId,
      name: 'Alberto',
    })
    expect(screenFocus(`/presupuestos/${estimateId}/`, data, 't')).toEqual({
      type: 'presupuesto',
      id: estimateId,
      name: 'P-2026-001',
    })
  })

  it('ignora listados, formularios nuevos, otras empresas y registros desconocidos', () => {
    expect(screenFocus('/clientes', data, 't')).toBeNull()
    expect(screenFocus('/presupuestos/nuevo', data, 't')).toBeNull()
    expect(screenFocus(`/clientes/${clientId}`, data, 'otra')).toBeNull()
    expect(screenFocus(`/clientes/${estimateId}`, data, 't')).toBeNull()
  })
})
