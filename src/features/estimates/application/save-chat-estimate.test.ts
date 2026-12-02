import { beforeEach, expect, it, vi } from 'vitest'

import type { EstimateDraftProposal } from '@/features/ai'
import type { AuthSession } from '@/features/auth'
import type { Client, Tenant, TenantData } from '@/shared/domain/types'

const mocks = vi.hoisted(() => ({
  tenantId: 'company',
  userId: 'u',
  clientTenantId: 'company',
  estimates: [] as TenantData['estimates'],
  synchronize: vi.fn(),
  submit: vi.fn(),
  remove: vi.fn(),
}))
const tenant = {
  id: 'company',
  name: 'Prueba',
  defaultVatRate: 21,
  defaultDepositPercent: 30,
  nextEstimateNumber: 1,
} as Tenant

vi.mock('@/shared/store/store', () => ({
  currentTenantData: () => ({
    tenant: { ...tenant, id: mocks.tenantId },
    clients: [{ id: 'client', tenantId: mocks.clientTenantId, name: 'Cliente' }] as Client[],
    estimates: mocks.estimates,
  }),
  newId: () => crypto.randomUUID(),
  synchronizeStoreSaves: mocks.synchronize,
}))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: mocks.userId } } } }) },
  }),
}))
vi.mock('@/features/auth', () => ({ can: (role: string) => role === 'admin' }))
vi.mock('@/features/ai', async () => import('../../ai/domain/suggestions'))
vi.mock('./estimate-actions', () => ({
  submitEstimateDraft: mocks.submit,
  deleteEstimate: mocks.remove,
}))

import { saveChatEstimate, undoChatEstimate } from './save-chat-estimate'

const session: AuthSession = {
  role: 'admin',
  userId: 'u',
  tenantId: 'company',
  email: 'persona@example.test',
  fullName: 'Persona',
  companies: [],
  needsWelcome: false,
}
const proposal: EstimateDraftProposal = {
  title: 'Instalación',
  clientId: 'client',
  suggestion: {
    message: 'Propuesta',
    lines: [
      {
        description: 'Instalar',
        unit: 'hora',
        quantity: 2,
        kind: 'labor',
        details: null,
        unitPriceCents: 10_000,
      },
    ],
  },
}
const inputs = { session, proposal, tenantId: 'company', userId: 'u', draftId: 'opaque-id' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.tenantId = 'company'
  mocks.userId = 'u'
  mocks.clientTenantId = 'company'
  mocks.estimates = []
  mocks.synchronize.mockResolvedValue(undefined)
  mocks.submit.mockImplementation((draft: TenantData['estimates'][number]) => {
    mocks.estimates = [draft]
  })
})

it('confirms only after real save and reuses the same id on retry', async () => {
  let resolve!: () => void
  mocks.synchronize.mockResolvedValueOnce(undefined).mockReturnValueOnce(
    new Promise<void>((done) => {
      resolve = done
    }),
  )
  const save = saveChatEstimate(inputs)
  const done = vi.fn()
  void save.then(done)
  await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce())
  expect(done).not.toHaveBeenCalled()
  expect(mocks.estimates[0]).toMatchObject({ id: 'opaque-id', status: 'draft', clientId: 'client' })
  resolve()
  await expect(save).resolves.toEqual({ saved: true, id: 'opaque-id' })
  await expect(saveChatEstimate(inputs)).resolves.toEqual({ saved: true, id: 'opaque-id' })
  expect(mocks.submit).toHaveBeenCalledOnce()
})

it('undoes only a draft that still exists and is still a draft', async () => {
  await saveChatEstimate(inputs)
  expect(undoChatEstimate('opaque-id')).toEqual({ undone: true })
  expect(mocks.remove).toHaveBeenCalledWith('opaque-id')

  expect(undoChatEstimate('missing')).toMatchObject({ undone: false })
  mocks.estimates = mocks.estimates.map((item) => ({ ...item, status: 'sent' as const }))
  expect(undoChatEstimate('opaque-id')).toMatchObject({
    undone: false,
    reason: expect.stringContaining('ya no es un borrador'),
  })
  expect(mocks.remove).toHaveBeenCalledOnce()
})

it('reports why a draft cannot be removed instead of throwing', async () => {
  await saveChatEstimate(inputs)
  mocks.remove.mockImplementation(() => {
    throw new Error('Tiene facturas.')
  })
  expect(undoChatEstimate('opaque-id')).toEqual({ undone: false, reason: 'Tiene facturas.' })
})

it('does not write for another user, company, untrusted client or missing price', async () => {
  await expect(
    saveChatEstimate({ ...inputs, session: { ...session, role: 'user' } }),
  ).resolves.toMatchObject({ saved: false })
  mocks.userId = 'other-user'
  await expect(saveChatEstimate(inputs)).resolves.toMatchObject({ saved: false })
  mocks.userId = 'u'
  mocks.tenantId = 'other-company'
  await expect(saveChatEstimate(inputs)).resolves.toMatchObject({ saved: false })
  mocks.tenantId = 'company'
  mocks.clientTenantId = 'other-company'
  await expect(saveChatEstimate(inputs)).resolves.toMatchObject({ saved: false })
  mocks.clientTenantId = 'company'
  await expect(
    saveChatEstimate({
      ...inputs,
      proposal: {
        ...proposal,
        suggestion: {
          ...proposal.suggestion,
          lines: proposal.suggestion.lines.map((line) => ({ ...line, unitPriceCents: null })),
        },
      },
    }),
  ).resolves.toMatchObject({ saved: false })
  expect(mocks.submit).not.toHaveBeenCalled()
})
