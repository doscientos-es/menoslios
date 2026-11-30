import { describe, expect, it, vi } from 'vitest'

import {
  executeConfirmedEstimateEmail,
  prepareEstimateEmail,
  readConfirmedEmailAction,
  type PreparedEstimateEmail,
} from '../supabase/functions/_shared/confirmed-estimate-email'

const status = 'draft'
const preview = { mode: 'preview' } as const
const fixedNonce = () => '00000000-0000-4000-8000-000000000001'
const fixedNow = 1_800_000_000_000

function fixture() {
  let draft = true
  let to = 'cliente@example.test'
  let clauses = 'Validez de seis semanas'
  let now = fixedNow
  const publishedKeys = new Set<string>()
  const inspect = async () => {
    const snapshot = {
      estimate: {
        status: draft ? status : 'sent',
        number: 'P-015',
        title: 'Revisar filtros',
        valid_until: '2027-02-01',
        clauses,
        estimate_lines: [
          {
            quantity: 1,
            unit_price_cents: 20000,
            description: 'Revisar unidad exterior',
          },
        ],
      },
      agreement: { version: 1, price: { totalCents: 24200 } },
      client: { name: 'Cliente ficticio' },
      tenant: { name: 'Empresa ficticia' },
    }
    const result = prepareEstimateEmail({
      snapshot,
      to,
      tenant: {},
      link: 'https://fixture.example.test/p/document-link',
      draft,
      updatedAt: '2026-11-30T08:00:00.000Z',
    })
    if (!result) throw new Error('Invalid fixture')
    return result
  }
  const publish = vi.fn(async (_reviewed: PreparedEstimateEmail) => {
    draft = false
  })
  const deliver = vi.fn(async (_message: { to: string; text: string }, key: string) => {
    if (publishedKeys.has(key)) return
    publishedKeys.add(key)
  })
  const dependencies = {
    scope: 'actor/tenant/document',
    secret: 'fixture-secret-never-a-production-value',
    inspect,
    publish,
    deliver,
    now: () => now,
    nonce: fixedNonce,
  }
  const changeRecipient = () => {
    to = 'otro@example.test'
  }
  const editDocument = () => {
    clauses = 'Texto nuevo con mismo importe y asunto'
  }
  const expire = () => {
    now += 11 * 60_000
  }
  async function takeReview() {
    const result = await executeConfirmedEstimateEmail(preview, dependencies)
    if (!('token' in result) || !result.token) throw new Error('missing review token')
    return {
      result,
      confirm: { mode: 'confirm', token: result.token } as const,
    }
  }
  return { dependencies, takeReview, changeRecipient, editDocument, expire, publishedKeys }
}

describe('confirmed estimate email', () => {
  it('previews the real recipient and summary without publishing, sending, or disclosing the link', async () => {
    const { takeReview, dependencies } = fixture()
    const { result } = await takeReview()
    expect(result).toMatchObject({
      channel: 'email',
      to: 'cliente@example.test',
      number: 'P-015',
      title: 'Revisar filtros',
      totalCents: 24200,
      draft: true,
    })
    expect(JSON.stringify(result)).not.toContain('document-link')
    expect(dependencies.publish).not.toHaveBeenCalled()
    expect(dependencies.deliver).not.toHaveBeenCalled()
    expect(readConfirmedEmailAction({ mode: 'preview', to: 'otro@example.test' })).toBeNull()
    expect(readConfirmedEmailAction({ mode: 'confirm' })).toBeNull()
  })

  it('publishes only after confirmation; retry after a lost response uses the same provider key', async () => {
    const { takeReview, dependencies, publishedKeys } = fixture()
    const { confirm } = await takeReview()
    const deliver = dependencies.deliver.getMockImplementation()
    dependencies.deliver.mockImplementationOnce(async (message, key) => {
      await deliver?.(message, key)
      throw new Error('Provider response lost after accepting the message')
    })
    await expect(executeConfirmedEstimateEmail(confirm, dependencies)).rejects.toThrow(
      'response lost',
    )
    await expect(executeConfirmedEstimateEmail(confirm, dependencies)).resolves.toEqual({
      to: 'cliente@example.test',
    })
    expect(dependencies.publish).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ updatedAt: '2026-11-30T08:00:00.000Z' }),
    )
    expect(dependencies.deliver).toHaveBeenCalledTimes(2)
    expect(dependencies.deliver.mock.calls[0]).toEqual(dependencies.deliver.mock.calls[1])
    expect(publishedKeys.size).toBe(1)
    expect(dependencies.deliver.mock.calls[0]?.[0].text).toContain('/p/document-link')
  })

  it('does not publish or send when the contact or any content changed since review', async () => {
    for (const change of ['editDocument', 'changeRecipient'] as const) {
      const state = fixture()
      const { confirm } = await state.takeReview()
      state[change]()
      await expect(
        executeConfirmedEstimateEmail(confirm, state.dependencies),
      ).rejects.toMatchObject({
        code: 'review_changed',
      })
      expect(state.dependencies.publish).not.toHaveBeenCalled()
      expect(state.dependencies.deliver).not.toHaveBeenCalled()
    }
  })

  it('stops before the provider if the stored publication changed during publish', async () => {
    const { takeReview, dependencies, editDocument } = fixture()
    const { confirm } = await takeReview()
    const publish = dependencies.publish.getMockImplementation()
    dependencies.publish.mockImplementationOnce(async (revision) => {
      editDocument()
      await publish?.(revision)
    })
    await expect(executeConfirmedEstimateEmail(confirm, dependencies)).rejects.toMatchObject({
      code: 'published_review_changed',
    })
    expect(dependencies.deliver).not.toHaveBeenCalled()
  })

  it('rejects a review from another actor or a stale confirmation before any side effect', async () => {
    const { dependencies, takeReview, expire } = fixture()
    const { confirm } = await takeReview()
    await expect(
      executeConfirmedEstimateEmail(confirm, { ...dependencies, scope: 'another actor' }),
    ).rejects.toMatchObject({ code: 'review_changed' })
    expire()
    await expect(executeConfirmedEstimateEmail(confirm, dependencies)).rejects.toMatchObject({
      code: 'review_changed',
    })
    expect(dependencies.publish).not.toHaveBeenCalled()
    expect(dependencies.deliver).not.toHaveBeenCalled()
  })
})
