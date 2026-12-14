import { toast } from '@doscientos/ui'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { canShareEstimate, shareEstimate } from './estimate-native-share'

vi.mock('@doscientos/ui', () => ({ toast: { error: vi.fn() } }))

const token = '90000000-abcd-4123-a000-123456789012'
const url = `https://app.example.test/p/${token}`

function browser(share: Navigator['share'], canShare?: Navigator['canShare']) {
  vi.stubGlobal('window', { location: { origin: 'https://app.example.test' } })
  vi.stubGlobal('navigator', { share, canShare })
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('enlace público compartido mediante el sistema', () => {
  it('requiere navegador compatible y token publicado válido', () => {
    expect(canShareEstimate(token)).toBe(false)
    browser(vi.fn(), () => false)
    expect(canShareEstimate(token)).toBe(false)
    browser(vi.fn(), () => true)
    expect(canShareEstimate('no-es-un-token')).toBe(false)
    expect(canShareEstimate(token)).toBe(true)
  })

  it('invoca compartir en el mismo gesto con el enlace público, nunca con la ruta interna', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    browser(share)
    shareEstimate(token, 'P-8')
    expect(share).toHaveBeenCalledWith({ title: 'Presupuesto P-8', url })
    await Promise.resolve()
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('no muestra un error al cancelar y conserva la alternativa de copiar en otro fallo', async () => {
    const share = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Cancelado', 'AbortError'))
      .mockRejectedValueOnce(new DOMException('No disponible', 'NotAllowedError'))
    browser(share)
    shareEstimate(token, 'P-8')
    await Promise.resolve()
    expect(toast.error).not.toHaveBeenCalled()
    shareEstimate(token, 'P-8')
    await Promise.resolve()
    expect(toast.error).toHaveBeenCalledWith('No se pudo compartir', {
      description: 'Puedes usar «Copiar enlace del cliente».',
    })
  })
})
