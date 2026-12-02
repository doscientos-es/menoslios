import { beforeEach, describe, expect, it, vi } from 'vitest'

import { acceptEstimateManually, publishEstimate } from './estimate-publication-actions'
import { recordManualApproval } from './record-manual-approval'

vi.mock('./estimate-publication-actions', () => ({
  publishEstimate: vi.fn(),
  acceptEstimateManually: vi.fn(),
}))

const input = () => ({
  status: 'draft' as const,
  tenantId: 'tenant',
  estimateId: 'estimate',
  operationId: 'operation',
  onPublished: vi.fn(),
})

beforeEach(() => vi.resetAllMocks())

describe('recordManualApproval', () => {
  it('publica el borrador antes de registrar la aceptación recibida', async () => {
    const values = input()
    await recordManualApproval(values)
    expect(publishEstimate).toHaveBeenCalledWith('tenant', 'estimate')
    expect(acceptEstimateManually).toHaveBeenCalledWith(
      'tenant',
      'estimate',
      'operation',
      'Oficina',
      'Aprobación directa desde oficina, sin persona ni comprobante aportados.',
      undefined,
    )
    expect(vi.mocked(publishEstimate).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(acceptEstimateManually).mock.invocationCallOrder[0] ?? 0,
    )
    expect(values.onPublished).toHaveBeenCalledOnce()
  })

  it('envía los datos fiscales completos con el registro de aceptación', async () => {
    const fiscal = { postalCode: '08301', city: 'Mataró' }
    await recordManualApproval({ ...input(), status: 'sent', fiscal })
    expect(acceptEstimateManually).toHaveBeenCalledWith(
      'tenant',
      'estimate',
      'operation',
      'Oficina',
      'Aprobación directa desde oficina, sin persona ni comprobante aportados.',
      fiscal,
    )
  })

  it('no vuelve a publicar una versión enviada', async () => {
    const values = { ...input(), status: 'sent' as const }
    await recordManualApproval(values)
    expect(publishEstimate).not.toHaveBeenCalled()
    expect(values.onPublished).not.toHaveBeenCalled()
    expect(acceptEstimateManually).toHaveBeenCalledOnce()
  })

  it.each(['accepted', 'rejected'] as const)('no aprueba un presupuesto %s', async (status) => {
    await expect(recordManualApproval({ ...input(), status })).rejects.toThrow(
      'Solo se pueden aprobar',
    )
    expect(publishEstimate).not.toHaveBeenCalled()
    expect(acceptEstimateManually).not.toHaveBeenCalled()
  })

  it('no registra la aceptación si falla la publicación', async () => {
    vi.mocked(publishEstimate).mockRejectedValue(new Error('guardado pendiente'))
    const values = input()
    await expect(recordManualApproval(values)).rejects.toThrow('guardado pendiente')
    expect(acceptEstimateManually).not.toHaveBeenCalled()
    expect(values.onPublished).not.toHaveBeenCalled()
  })

  it('indica que se publicó cuando falla el registro posterior', async () => {
    vi.mocked(acceptEstimateManually).mockRejectedValue(new Error('sin permiso'))
    const values = input()
    await expect(recordManualApproval(values)).rejects.toThrow('sin permiso')
    expect(values.onPublished).toHaveBeenCalledOnce()
  })
})
