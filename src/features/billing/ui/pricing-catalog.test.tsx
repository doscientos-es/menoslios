import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

import { moduleCatalogQuery } from '@/features/product-modules'

import { billingCatalogQuery } from '../application/billing-actions'
import { PricingCatalog } from './pricing-catalog'

vi.mock('@doscientos/ui', () => ({
  Button: ({ children }: { children: ReactNode }) => <button>{children}</button>,
  Input: () => <input />,
  Tabs: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: ReactNode }) => <button>{children}</button>,
}))
vi.mock('./custom-plan-card', () => ({ CustomPlanCard: () => null }))

function catalogClient() {
  const queryClient = new QueryClient()
  queryClient.setQueryData(billingCatalogQuery.queryKey, [
    {
      plan: 'standard',
      seats: 1,
      monthly_cents: 3480,
      yearly_cents: 34800,
      seat_monthly_cents: 800,
      vat_percent: 21,
      plan_info: {
        name: 'Menos Líos',
        audience: 'Para cuadrillas',
        benefit: 'Coordina el equipo',
        revision: 2,
      },
    },
  ])
  queryClient.setQueryData(moduleCatalogQuery.queryKey, [
    { code: 'workers', monthly_cents: 900, yearly_cents: 9000 },
    { code: 'procurement', monthly_cents: 1500, yearly_cents: 15000 },
    { code: 'mcp', monthly_cents: 900, yearly_cents: 9000 },
    { code: 'ai', monthly_cents: 1200, yearly_cents: 12000 },
  ])
  return queryClient
}

it('shows the annual base and additional-person prices for the requested capacity', () => {
  const html = renderToStaticMarkup(
    <QueryClientProvider client={catalogClient()}>
      <PricingCatalog actualMembers={3} />
    </QueryClientProvider>,
  )
  expect(html).toContain('Menos Líos, 3 personas')
  expect(html).toMatch(/45,00\s*€/)
  expect(html).toMatch(/653,40\s*€ con IVA/)
  expect(html).toMatch(/348,00\s*€ de cuota base/)
  expect(html).toMatch(/96,00\s*€ por cada plaza adicional/)
  expect(html).not.toContain('tramos')
})

it.each([
  [201, 1_954_800],
  [1000, 9_625_200],
])('offers annual billing in settings for %s people', (actualMembers, net) => {
  const action = vi.fn(() => null)
  renderToStaticMarkup(
    <QueryClientProvider client={catalogClient()}>
      <PricingCatalog actualMembers={actualMembers} renderAction={action} />
    </QueryClientProvider>,
  )
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ seats: actualMembers, net_cents: net }),
    expect.objectContaining({ id: 'standard' }),
  )
})

it('does not expose checkout when a company exceeds 1000 people', () => {
  const action = vi.fn(() => null)
  renderToStaticMarkup(
    <QueryClientProvider client={catalogClient()}>
      <PricingCatalog actualMembers={1001} renderAction={action} />
    </QueryClientProvider>,
  )
  expect(action).not.toHaveBeenCalled()
})

it('shows Lía and its ChatGPT connection without listing a separate MCP charge', () => {
  const queryClient = catalogClient()
  const action = vi.fn(() => null)

  const html = renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <PricingCatalog renderAction={action} />
    </QueryClientProvider>,
  )

  expect(html).toContain('contratos recurrentes y visitas')
  expect(html).toContain('Trabajadores')
  expect(html).toContain('Proveedores')
  expect(html).toMatch(/\+90,00\s*€ al año/)
  expect(html).toMatch(/\+150,00\s*€ al año/)
  expect(html).toContain('los ajustes de suscripción')
  expect(html).toContain('conexión con ChatGPT')
  expect(html).not.toContain('>MCP</strong>')
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ net_cents: 34800, amount_cents: 42108 }),
    expect.objectContaining({ id: 'standard', name: 'Menos Líos', benefit: 'Coordina el equipo' }),
  )
})

it('fails closed when the new catalogue price is unavailable', () => {
  const queryClient = catalogClient()
  queryClient.setQueryData(billingCatalogQuery.queryKey, [
    { plan: 'solo', seats: 1, monthly_cents: 2900, yearly_cents: 29000, vat_percent: 21 },
  ])
  const html = renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <PricingCatalog />
    </QueryClientProvider>,
  )
  expect(html).toContain('La tarifa por persona todavía no está disponible.')
})

it('quotes monthly billing when the URL selects it', () => {
  const action = vi.fn(() => null)
  renderToStaticMarkup(
    <QueryClientProvider client={catalogClient()}>
      <PricingCatalog
        periodControl={{ period: 'month', onChange: vi.fn() }}
        renderAction={action}
      />
    </QueryClientProvider>,
  )
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ period: 'month', net_cents: 3480 }),
    expect.objectContaining({ id: 'standard' }),
  )
})

it('quotes the negotiated price and keeps its period when choosing capacity', () => {
  const action = vi.fn(() => null)
  const html = renderToStaticMarkup(
    <QueryClientProvider client={catalogClient()}>
      <PricingCatalog
        fixedPrice={{ period: 'year', netCents: 29000 }}
        periodControl={{ period: 'month', onChange: vi.fn() }}
        renderAction={action}
        showModuleCatalog={false}
      />
    </QueryClientProvider>,
  )

  expect(html).toContain('Tu precio base pactado se mantiene al cambiar de capacidad')
  expect(html).not.toContain('2 meses de ahorro')
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({ period: 'year', net_cents: 29000, amount_cents: 35090 }),
    expect.objectContaining({ id: 'standard' }),
  )
})
