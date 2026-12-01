import { beforeEach, describe, expect, it, vi } from 'vitest'

import { saveWorkerPersonalData } from './worker-personal-data-actions'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))

vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({ rpc }),
}))

describe('saving worker personal data', () => {
  beforeEach(() => rpc.mockReset().mockResolvedValue({ error: null }))

  it('rejects invalid documents or phones before calling the database', async () => {
    await expect(
      saveWorkerPersonalData('tenant', 'worker', { dni: 'ID/123', phone: '' }),
    ).rejects.toThrow('Revisa el documento identificativo')
    await expect(
      saveWorkerPersonalData('tenant', 'worker', {
        dni: 'DE-123 456',
        phone: '600-ABC-456',
      }),
    ).rejects.toThrow('Revisa el documento identificativo')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('trims generic document and phone values before saving', async () => {
    await saveWorkerPersonalData('tenant', 'worker', {
      dni: ' DE-123 456 ',
      phone: ' +49 30 1234-5678 ',
    })
    expect(rpc).toHaveBeenCalledWith('save_worker_personal_data', {
      p_tenant_id: 'tenant',
      p_worker_id: 'worker',
      p_dni: 'DE-123 456',
      p_phone: '+49 30 1234-5678',
    })
  })
})
