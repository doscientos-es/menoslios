import type { MouseEvent, ReactElement, ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ documentFormat: 'flat', status: 'draft' }))

vi.mock('@doscientos/ui', () => {
  const box = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return { Button: box, Card: box, CardContent: box }
})
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/presupuestos">{children}</a>,
}))
vi.mock('@/features/ai', () => ({ useAiAccess: () => ({}), useAiChat: () => null }))
vi.mock('@/features/auth', () => ({ can: () => false, useSession: () => null }))
vi.mock('@/features/incidents', () => ({ IncidentQuoteDraftContext: () => null }))
vi.mock('@/shared/store/store', () => ({
  useTenantData: () => ({
    clients: [],
    catalog: [],
    tenant: { id: 'tenant' },
    ledger: [],
    estimates: [{ id: 'test', number: 'P-TEST', ...state }],
  }),
}))
vi.mock('@/shared/ui/form', () => ({ TextareaField: () => null }))
vi.mock('@/shared/ui/page-states', () => ({ PageNotFound: () => null }))
vi.mock('@/shared/ui/status-badge', () => ({ StatusBadge: () => null }))
vi.mock('@/shared/ui/workspace-page-chrome', () => ({
  WorkspacePageHeading: ({ title }: { title: ReactNode }) => <h1>{title}</h1>,
  WorkspacePageTabs: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('./estimate-draft-context', () => ({
  useEstimateDraft: () => null,
  usePatchEstimate: () => () => undefined,
}))
vi.mock('./estimate-auto-save-status', () => ({ EstimateAutoSaveStatus: () => null }))
vi.mock('./estimate-block-picker', () => ({ EstimateBlockPicker: () => null }))
vi.mock('./estimate-draft-details', () => ({ EstimateDraftDetails: () => null }))
vi.mock('./estimate-draft-preview', () => ({ EstimateDraftPreview: () => null }))
vi.mock('./estimate-options-menu', () => ({ EstimateOptionsMenu: () => null }))
vi.mock('./estimate-payment-milestones', () => ({ EstimatePaymentMilestones: () => null }))
vi.mock('./estimate-pricing-editor', () => ({ EstimatePricingEditor: () => null }))
vi.mock('./estimate-sections-editor', () => ({ EstimateSectionsEditor: () => null }))
vi.mock('./estimate-template-field', () => ({ EstimateTemplateField: () => null }))
vi.mock('./manual-acceptance-fiscal-dialog', () => ({ ManualAcceptanceFiscalDialog: () => null }))
vi.mock('./service-proposal-assistant', () => ({ ServiceProposalAssistant: () => null }))
vi.mock('./use-estimate-document-actions', () => ({ useEstimateDocumentActions: () => ({}) }))
vi.mock('./published-estimate-page', () => ({ PublishedEstimatePage: () => <p>Publicado</p> }))

import { EstimateEditorPage } from './estimate-editor-page'
import { EstimateCreationNavigation } from './estimate-navigation'

afterEach(() => {
  state.documentFormat = 'flat'
  state.status = 'draft'
  vi.unstubAllGlobals()
})

describe('edición del borrador de presupuesto', () => {
  it('mantiene todos los bloques montados y los enlaza en la misma página', () => {
    const markup = renderToStaticMarkup(<EstimateEditorPage estimateId="test" section="partidas" />)
    for (const id of ['datos', 'partidas', 'cobro', 'condiciones']) {
      expect(markup).toContain(`href="#presupuesto-${id}"`)
      expect(markup).toContain(`id="presupuesto-${id}"`)
    }
    expect(markup).not.toContain('seccion=')
  })

  it('omite solo las condiciones cuando están integradas en el formato por secciones', () => {
    state.documentFormat = 'sections'
    const markup = renderToStaticMarkup(<EstimateEditorPage estimateId="test" />)
    expect(markup).toContain('id="presupuesto-partidas"')
    expect(markup).toContain('id="presupuesto-cobro"')
    expect(markup).not.toContain('presupuesto-condiciones')
  })

  it('mantiene la vista publicada separada del editor', () => {
    state.status = 'sent'
    const markup = renderToStaticMarkup(<EstimateEditorPage estimateId="test" />)
    expect(markup).toContain('Publicado')
    expect(markup).not.toContain('id="presupuesto-datos"')
  })

  it('al pulsar Partidas mueve el foco y el scroll sin navegar', () => {
    const target = { focus: vi.fn(), scrollIntoView: vi.fn() }
    const getElementById = vi.fn(() => target)
    vi.stubGlobal('document', { getElementById })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    type Anchor = ReactElement<{
      href: string
      onClick: (event: MouseEvent<HTMLAnchorElement>) => void
    }>
    const nav = EstimateCreationNavigation({ showConditions: true }) as ReactElement<{
      children: Anchor[]
    }>
    const partidas = nav.props.children.find((link) => link.props.href === '#presupuesto-partidas')
    const preventDefault = vi.fn()
    expect(partidas).toBeDefined()
    partidas?.props.onClick({ preventDefault } as unknown as MouseEvent<HTMLAnchorElement>)
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(getElementById).toHaveBeenCalledWith('presupuesto-partidas')
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true })
    expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' })
  })
})
