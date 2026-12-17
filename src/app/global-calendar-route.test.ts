import type { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { Route } from '@/routes/calendario'

vi.mock('@/features/auth', async () => ({
  ...(await import('../features/auth/application/guards')),
  can: vi.fn(),
  useSession: vi.fn(),
}))
vi.mock('@/features/visits', () => ({ AgendaPage: () => null }))

describe('global calendar route', () => {
  it('requires an admin session before loading, independently of navigation visibility', async () => {
    const guard = Route.options.beforeLoad as (args: {
      context: { queryClient: QueryClient }
    }) => Promise<void>
    const load = (role: 'admin' | 'user' | null) =>
      guard({
        context: {
          queryClient: {
            ensureQueryData: vi.fn().mockResolvedValue(role ? { role } : null),
          } as unknown as QueryClient,
        },
      })
    await expect(load('admin')).resolves.toBeUndefined()
    await expect(load('user')).rejects.toMatchObject({ options: { to: '/' } })
    await expect(load(null)).rejects.toMatchObject({ options: { to: '/' } })
    expect(Route.options.validateSearch).toBeTypeOf('function')
  })
})
