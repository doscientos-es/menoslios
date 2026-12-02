import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'

import { ModuleSubscriptions } from './module-subscriptions'

const modulesFixture = vi.hoisted(() => ({ subscriptions: [] as object[] }))
beforeEach(() => {
  modulesFixture.subscriptions = []
})

vi.mock('@doscientos/ui', () => ({
  Alert: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AlertAction: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  AlertTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Button: ({ children, ...props }: { children: ReactNode; 'aria-label'?: string }) => (
    <button aria-label={props['aria-label']}>{children}</button>
  ),
  FormFeedback: () => null,
  Spinner: () => null,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    isSuccess: true,
    data:
      queryKey[0] === 'catalog'
        ? [
            { code: 'workers', monthly_cents: 900, yearly_cents: 9000 },
            { code: 'mcp', monthly_cents: 500, yearly_cents: 5000 },
          ]
        : modulesFixture.subscriptions,
  }),
  useMutation: () => ({ isPending: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}))
vi.mock('../application/module-queries', () => ({
  moduleCatalogQuery: { queryKey: ['catalog'] },
  moduleSubscriptionsQuery: () => ({ queryKey: ['subscriptions'] }),
  scheduleModule: vi.fn(),
  setTenantModuleGift: vi.fn(),
  tenantModulesQuery: () => ({ queryKey: ['modules'] }),
}))

it('lets a trial customer preselect a formerly included module for the new paid offer', () => {
  const html = renderToStaticMarkup(
    <ModuleSubscriptions
      tenantId="company"
      active={false}
      plan="trial"
      allowIncludedSelection
      onChanged={() => {}}
    />,
  )
  expect(html).toContain('Incluido en el plan')
  expect(html).toContain('Contratar para Menos Líos: Trabajadores')
  expect(html).toContain('El suplemento se añade a la cuota de la empresa.')
  expect(html).toMatch(/\+9,00\s*€\/mes/)
  expect(html).toMatch(/\+90,00\s*€\/año/)
})

it('retains the old read-only included-module treatment when no migration is offered', () => {
  const html = renderToStaticMarkup(
    <ModuleSubscriptions tenantId="company" active plan="team" onChanged={() => {}} />,
  )
  expect(html).toContain('Incluido en el plan')
  expect(html).not.toContain('Contratar para Menos Líos')
})

const legacyRate = { module_code: 'mcp', monthly_cents: 500, yearly_cents: 5000, gifted: false }

function renderLegacy(editing = false) {
  return renderToStaticMarkup(
    <ModuleSubscriptions
      tenantId="company"
      active
      plan="standard"
      onChanged={() => {}}
      {...(editing ? { navigation: { code: 'mcp' as const, editing: true, editLink: null } } : {})}
    />,
  )
}

it('does not sell the retired MCP supplement to an unsubscribed company', () => {
  expect(renderLegacy()).not.toContain('MCP')
})

it('allows cancelling an active legacy MCP subscription without affecting Lia', () => {
  modulesFixture.subscriptions = [{ ...legacyRate, enabled: true, next_enabled: null }]
  const html = renderLegacy()
  expect(html).toContain('Cancelar suplemento: MCP')
  expect(html).toContain('no cambia tu acceso a Lía')
  expect(html).not.toContain('Activar: MCP')
  expect(renderLegacy(true)).toContain('Desactivar MCP')
})

it('allows withdrawing a scheduled activation before payment', () => {
  modulesFixture.subscriptions = [{ ...legacyRate, enabled: false, next_enabled: true }]
  expect(renderLegacy()).toContain('Retirar el alta programada: MCP')
  expect(renderLegacy(true)).toContain('Deshacer el cambio de MCP')
})

it('keeps a scheduled cancellation visible but never offers reactivation', () => {
  modulesFixture.subscriptions = [{ ...legacyRate, enabled: true, next_enabled: false }]
  expect(renderLegacy()).toContain('Baja programada')
  expect(renderLegacy()).not.toContain('Cancelar suplemento: MCP')
  expect(renderLegacy(true)).not.toContain('Guardar cambio')
})
