import type { ReactElement } from 'react'
import type * as React from 'react'
import { beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  estimates: [] as { id: string; tenantId: string }[],
  savedOnEntry: undefined as boolean | undefined,
  saveState: 'saved',
  review: null as { draftId: string; saved: boolean; proposal: object } | null,
  search: { review: 'review-test', clientId: '', title: '', format: 'table', purpose: 'work' },
}))

vi.mock('react', async (original) => ({
  ...(await original<typeof React>()),
  useState: (initial: () => boolean) => [(mocks.savedOnEntry ??= initial()), vi.fn()],
}))

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: { component: () => ReactElement }) => ({
    ...options,
    useSearch: () => mocks.search,
  }),
  Navigate: () => null,
}))
vi.mock('@/features/ai', () => ({
  useEstimateReviews: () => ({ byDraftId: () => mocks.review, markSaved: vi.fn() }),
}))
vi.mock('@/features/auth', () => ({ requirePermission: () => undefined, useSession: () => null }))
vi.mock('@/features/estimates/ui/estimate-create-page', () => ({ EstimateCreatePage: () => null }))
vi.mock('@/features/estimates/ui/estimate-loading', () => ({ EstimateEditorLoading: () => null }))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({ tenant: { id: 'tenant-test' }, estimates: mocks.estimates }),
  useSaveStatus: () => ({ state: mocks.saveState }),
}))
vi.mock('@/shared/ui/page-states', () => ({ PageNotFound: () => null }))

import { Navigate } from '@tanstack/react-router'

import { EstimateCreatePage } from '@/features/estimates/ui/estimate-create-page'

import { Route } from './presupuestos.nuevo'

function renderReview() {
  const component = (Route as unknown as { component: () => ReactElement }).component()
  return (component.type as (props: unknown) => ReactElement)(component.props)
}

const estimate = { id: 'review-test', tenantId: 'tenant-test' }

beforeEach(() => {
  mocks.savedOnEntry = undefined
  mocks.estimates = []
  mocks.saveState = 'saved'
  mocks.review = { draftId: estimate.id, saved: false, proposal: {} }
})

it('does not redirect a live editor when optimistic data appears or persistence fails', () => {
  expect(renderReview().type).toBe(EstimateCreatePage)
  mocks.estimates = [estimate]
  mocks.saveState = 'saving'
  expect(renderReview().type).toBe(EstimateCreatePage)
  mocks.saveState = 'error'
  expect(renderReview().type).toBe(EstimateCreatePage)
})

it('recovers a confirmed estimate when its review link is reopened', () => {
  mocks.estimates = [estimate]
  mocks.review = null
  const destination = renderReview()
  expect(destination.type).toBe(Navigate)
  expect(destination.props).toMatchObject({
    to: '/presupuestos/$estimateId',
    params: { estimateId: estimate.id },
  })
})
