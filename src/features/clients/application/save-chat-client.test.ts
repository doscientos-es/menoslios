import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  data: undefined as unknown,
  update: vi.fn(),
  create: vi.fn(),
  sync: vi.fn(),
  userId: 'user',
}))

vi.mock('@/features/auth', () => ({ can: (role: string) => role === 'admin' }))
vi.mock('@/shared/lib/supabase/client', () => ({
  createBrowserSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { user: { id: mocks.userId } } } }) },
  }),
}))
vi.mock('@/shared/store/store', () => ({
  currentTenantData: () => mocks.data,
  synchronizeStoreSaves: mocks.sync,
  updateTenantData: mocks.update,
}))
vi.mock('./client-actions', () => ({ createClient: mocks.create }))

import { saveChatClient, undoChatClient } from './save-chat-client'

const session = { tenantId: 'tenant', userId: 'user', role: 'admin' } as never
const proposal = { name: 'Alberto', phone: '655 35 54 22', taxId: null, email: null, address: null }
const base = { tenantId: 'tenant', userId: 'user', session, proposal }
const existing = { id: 'old', tenantId: 'tenant', name: 'Otro', taxId: '', email: '', phone: '' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.userId = 'user'
  mocks.data = { tenant: { id: 'tenant' }, clients: [], estimates: [], invoices: [] }
  mocks.create.mockReturnValue('new-id')
})

describe('saveChatClient', () => {
  it('creates a valid new client with its type and waits for persistence', async () => {
    await expect(saveChatClient({ ...base, kind: 'person' })).resolves.toEqual({
      saved: true,
      id: 'new-id',
    })
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Alberto', phone: '655 35 54 22', kind: 'person' }),
    )
    expect(mocks.sync).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['sin permiso', { session: { ...(session as object), role: 'user' } }],
    ['sesión de otra empresa', { session: { ...(session as object), tenantId: 'otra' } }],
    ['nombre vacío', { proposal: { ...proposal, name: '  ' } }],
    ['teléfono no válido', { proposal: { ...proposal, phone: '12' } }],
    ['email no válido', { proposal: { ...proposal, email: 'sin-arroba' } }],
  ])('no crea el cliente: %s', async (_name, override) => {
    const result = await saveChatClient({ ...base, ...override } as never)
    expect(result.saved).toBe(false)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('no crea el cliente si la sesión ha cambiado', async () => {
    mocks.userId = 'otro'
    expect((await saveChatClient(base)).saved).toBe(false)
    expect(mocks.create).not.toHaveBeenCalled()
  })

  it('deja los posibles duplicados para el formulario de revisión', async () => {
    mocks.data = {
      tenant: { id: 'tenant' },
      clients: [{ ...existing, phone: '655355422' }],
      estimates: [],
      invoices: [],
    }
    const result = await saveChatClient(base)
    expect(result).toMatchObject({ saved: false, reason: expect.stringContaining('ya exista') })
    expect(mocks.create).not.toHaveBeenCalled()
  })
})

describe('undoChatClient', () => {
  it('removes a client nothing refers to', () => {
    mocks.data = { clients: [{ id: 'c1' }], estimates: [], invoices: [] }
    expect(undoChatClient('c1')).toEqual({ undone: true })
    const apply = mocks.update.mock.calls[0]?.[0] as (data: unknown) => { clients: unknown[] }
    expect(apply(mocks.data).clients).toEqual([])
  })

  it('keeps a client that already has documents', () => {
    mocks.data = { clients: [{ id: 'c1' }], estimates: [{ clientId: 'c1' }], invoices: [] }
    expect(undoChatClient('c1')).toMatchObject({ undone: false })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('reports a client that no longer exists', () => {
    mocks.data = { clients: [], estimates: [], invoices: [] }
    expect(undoChatClient('c1')).toMatchObject({ undone: false })
  })
})
