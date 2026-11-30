import { describe, expect, it, vi } from 'vitest'

import { createChatPanelLoader } from './chat-panel-loader'

describe('createChatPanelLoader', () => {
  it('shares preload and open, and keeps the loaded panel for the next open', async () => {
    const panel = { default: () => null }
    const load = vi.fn().mockResolvedValue(panel)
    const request = createChatPanelLoader(load)

    const warmup = request()
    expect(request()).toBe(warmup)
    expect(await warmup).toBe(panel)
    expect(await request()).toBe(panel)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('never locks Lía into a failed initial download', async () => {
    const error = new TypeError('Failed to fetch dynamically imported module')
    const panel = { default: () => null }
    const load = vi.fn().mockRejectedValueOnce(error).mockResolvedValueOnce(panel)
    const request = createChatPanelLoader(load)

    const failed = request()
    await expect(failed).rejects.toBe(error)
    const retried = request()
    expect(retried).not.toBe(failed)
    expect(await retried).toBe(panel)
    expect(load).toHaveBeenCalledTimes(2)
  })
})
