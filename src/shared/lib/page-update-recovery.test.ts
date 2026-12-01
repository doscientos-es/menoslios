import { expect, it, vi } from 'vitest'

import { tryPageUpdate } from './page-update-recovery'

const build = '1111111111111111'
const newerBuild = '2222222222222222'

function fixtures() {
  const claimed = new Set<string>()
  const controller = new AbortController()
  return {
    controller,
    input: {
      build,
      signal: controller.signal,
      canReload: vi.fn(() => true),
      loadLatest: vi.fn(async (): Promise<unknown> => newerBuild),
      claim: vi.fn((key: string) => {
        if (claimed.has(key)) return false
        claimed.add(key)
        return true
      }),
      reload: vi.fn(),
    },
  }
}

it('automatically reloads once per outdated build even when the old shell persists', async () => {
  const { input } = fixtures()
  expect(await tryPageUpdate(input)).toBe(true)
  expect(await tryPageUpdate(input)).toBe(false)
  expect(input.reload).toHaveBeenCalledOnce()
  expect(input.claim).toHaveBeenLastCalledWith('menoslios:asset-recovery:' + build)
})

it.each([build, null, 'unknown', { version: newerBuild }])(
  'does not reload or claim recovery for an inconclusive version response: %j',
  async (latest) => {
    const { input } = fixtures()
    input.loadLatest.mockResolvedValue(latest)
    expect(await tryPageUpdate(input)).toBe(false)
    expect(input.claim).not.toHaveBeenCalled()
    expect(input.reload).not.toHaveBeenCalled()
  },
)

it('skips automatically reloading if offline or saves are pending, and checks again after I/O', async () => {
  const { input } = fixtures()
  input.canReload.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValueOnce(false)
  expect(await tryPageUpdate(input)).toBe(false)
  expect(input.loadLatest).not.toHaveBeenCalled()
  expect(await tryPageUpdate(input)).toBe(false)
  expect(input.loadLatest).toHaveBeenCalledOnce()
  expect(input.claim).not.toHaveBeenCalled()
  expect(input.reload).not.toHaveBeenCalled()
})

it('falls back when the view disappears, the version probe fails, or storage is blocked', async () => {
  const cancelled = fixtures()
  cancelled.input.loadLatest.mockImplementation(async () => {
    cancelled.controller.abort()
    return newerBuild
  })
  expect(await tryPageUpdate(cancelled.input)).toBe(false)
  expect(cancelled.input.claim).not.toHaveBeenCalled()
  const network = fixtures()
  network.input.loadLatest.mockRejectedValue(new Error('timed out'))
  expect(await tryPageUpdate(network.input)).toBe(false)
  expect(network.input.claim).not.toHaveBeenCalled()
  const storage = fixtures()
  storage.input.claim.mockImplementation(() => {
    throw new Error('storage disabled')
  })
  expect(await tryPageUpdate(storage.input)).toBe(false)
  expect(storage.input.reload).not.toHaveBeenCalled()
})
