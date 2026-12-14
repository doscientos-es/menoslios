import type { FormEvent, ReactElement } from 'react'
import type * as React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as NewEstimate from '../domain/new-estimate'

const mocks = vi.hoisted(() => ({
  synchronize: vi.fn(),
  submit: vi.fn(),
  navigate: vi.fn(),
  issues: vi.fn(),
  blocker: vi.fn(),
  setters: [] as ReturnType<typeof vi.fn>[],
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useEffect: vi.fn(),
  useRef: (current: unknown) => ({ current }),
  useState: (initial: unknown) => {
    const setter = vi.fn()
    mocks.setters.push(setter)
    return [typeof initial === 'function' ? initial() : initial, setter]
  },
}))
vi.mock('@tanstack/react-router', () => ({
  useBlocker: mocks.blocker,
  useNavigate: () => mocks.navigate,
}))
vi.mock('@/features/auth', () => ({ useSession: () => ({ userId: 'user' }) }))
vi.mock('@/shared/store/store', () => ({
  synchronizeStoreSaves: mocks.synchronize,
  newId: () => crypto.randomUUID(),
  useSaveStatus: () => ({ state: 'saved' }),
  useTenantData: () => ({
    clients: [],
    tenant: {
      id: 'tenant',
      name: 'Empresa',
      defaultVatRate: 21,
      defaultDepositPercent: 30,
      nextEstimateNumber: 1,
    },
  }),
}))
vi.mock('../application/estimate-actions', () => ({ submitEstimateDraft: mocks.submit }))
vi.mock('../domain/new-estimate', async (original) => ({
  ...(await original<typeof NewEstimate>()),
  newEstimateIssues: mocks.issues,
}))
vi.mock('./estimate-editor-page', () => ({ EstimateEditorPage: () => null }))
vi.mock('./estimate-draft-context', () => ({ EstimateDraftProvider: () => null }))

import { EstimateCreatePage } from './estimate-create-page'

afterEach(() => vi.unstubAllGlobals())

function form(extra: Partial<Parameters<typeof EstimateCreatePage>[0]> = {}) {
  const tree = EstimateCreatePage({
    clientId: 'client',
    title: 'Nuevo',
    ...extra,
  }) as ReactElement<{
    children: ReactElement<{ onSubmit: (event: FormEvent<HTMLFormElement>) => void }>
  }>
  const target = { reportValidity: () => true }
  const event = {
    target,
    currentTarget: target,
    preventDefault: vi.fn(),
  } as unknown as FormEvent<HTMLFormElement>
  return { submit: () => tree.props.children.props.onSubmit(event) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.setters = []
  mocks.blocker.mockReturnValue({ status: 'idle' })
  mocks.synchronize.mockResolvedValue(undefined)
  mocks.issues.mockReturnValue({})
  vi.stubGlobal('document', { activeElement: null })
  vi.stubGlobal('HTMLElement', class {})
  vi.stubGlobal('window', { confirm: vi.fn(() => false) })
})

describe('creation synchronization', () => {
  it('waits for pending changes before creating the estimate, including repeated clicks', async () => {
    let resolve!: () => void
    mocks.synchronize.mockReturnValueOnce(
      new Promise<void>((done) => {
        resolve = done
      }),
    )
    const page = form()
    page.submit()
    page.submit()
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(mocks.synchronize).toHaveBeenCalledOnce()
    resolve()
    await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce())
    expect(mocks.submit).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Nuevo', clientId: 'client' }),
    )
  })

  it('keeps the unsubmitted draft and displays the real error when synchronization fails', async () => {
    mocks.synchronize.mockRejectedValueOnce(new Error('Sin conexión al servidor'))
    const page = form()
    page.submit()
    await vi.waitFor(() =>
      expect(mocks.setters[4]).toHaveBeenLastCalledWith('Sin conexión al servidor'),
    )
    expect(mocks.submit).not.toHaveBeenCalled()
    page.submit()
    await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce())
    expect(mocks.submit).toHaveBeenCalledWith(expect.objectContaining({ title: 'Nuevo' }))
  })

  it('does not create the document again when retrying its own save', async () => {
    const page = form()
    page.submit()
    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledOnce())
    page.submit()
    await vi.waitFor(() => expect(mocks.setters[3]).toHaveBeenLastCalledWith(false))
    expect(mocks.submit).toHaveBeenCalledOnce()
    expect(mocks.synchronize).toHaveBeenCalledTimes(4)
  })

  it('opens the created estimate only after the save is confirmed', async () => {
    let resolve!: () => void
    mocks.synchronize.mockResolvedValueOnce(undefined).mockReturnValueOnce(
      new Promise<void>((done) => {
        resolve = done
      }),
    )
    const page = form()
    page.submit()
    await vi.waitFor(() => expect(mocks.submit).toHaveBeenCalledOnce())
    expect(mocks.navigate).not.toHaveBeenCalled()
    const guard = mocks.blocker.mock.calls[0]?.[0] as {
      shouldBlockFn: () => boolean
      enableBeforeUnload: () => boolean
    }
    expect(guard.enableBeforeUnload()).toBe(true)
    const draft = mocks.submit.mock.calls[0]?.[0] as { id: string }
    resolve()
    await vi.waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith({
        to: '/presupuestos/$estimateId',
        params: { estimateId: draft.id },
        replace: true,
        ignoreBlocker: true,
      }),
    )
    expect(guard.shouldBlockFn()).toBe(false)
    expect(guard.enableBeforeUnload()).toBe(false)
    expect(window.confirm).not.toHaveBeenCalled()
  })

  it('does not submit an AI proposal with unresolved lines', () => {
    const onProposalSaved = vi.fn()
    const page = form({
      proposalDraftId: 'proposal',
      onProposalSaved,
      proposal: {
        title: null,
        clientId: null,
        suggestion: {
          message: 'Revisa el precio',
          lines: [
            {
              description: 'Revisión',
              details: null,
              kind: 'labor',
              unit: 'hora',
              quantity: 2,
              unitPriceCents: null,
            },
          ],
        },
      },
    })
    page.submit()
    expect(mocks.submit).not.toHaveBeenCalled()
    expect(onProposalSaved).not.toHaveBeenCalled()
    expect(mocks.setters[4]).toHaveBeenLastCalledWith(
      'Completa o quita las partidas pendientes antes de guardar.',
    )
  })

  it('stays on the form after a failed save and retries without duplicating the estimate', async () => {
    mocks.synchronize
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Sin conexión'))
    const page = form()
    page.submit()
    await vi.waitFor(() => expect(mocks.setters[4]).toHaveBeenLastCalledWith('Sin conexión'))
    expect(mocks.navigate).not.toHaveBeenCalled()
    const guard = mocks.blocker.mock.calls[0]?.[0] as { shouldBlockFn: () => boolean }
    expect(guard.shouldBlockFn()).toBe(true)
    page.submit()
    await vi.waitFor(() => expect(mocks.navigate).toHaveBeenCalledOnce())
    expect(mocks.submit).toHaveBeenCalledOnce()
  })

  it('lets tab switches through without asking to discard the draft', () => {
    form()
    const guard = mocks.blocker.mock.calls[0]?.[0] as {
      shouldBlockFn: (details?: {
        current: { pathname: string }
        next: { pathname: string }
      }) => boolean
    }
    expect(
      guard.shouldBlockFn({
        current: { pathname: '/presupuestos/nuevo' },
        next: { pathname: '/presupuestos/nuevo' },
      }),
    ).toBe(false)
    expect(window.confirm).not.toHaveBeenCalled()
    expect(
      guard.shouldBlockFn({
        current: { pathname: '/presupuestos/nuevo' },
        next: { pathname: '/presupuestos' },
      }),
    ).toBe(true)
  })

  it('marks the fields with problems and does not save an invalid draft', () => {
    mocks.issues.mockReturnValue({ client: 'Selecciona un cliente.' })
    vi.stubGlobal('requestAnimationFrame', vi.fn())
    form().submit()
    expect(mocks.setters[5]).toHaveBeenLastCalledWith(true)
    expect(mocks.synchronize).not.toHaveBeenCalled()
    expect(mocks.submit).not.toHaveBeenCalled()
  })
})
