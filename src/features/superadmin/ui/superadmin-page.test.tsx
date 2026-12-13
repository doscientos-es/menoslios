import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  companyFromInvoice,
  companyFromOnboarding,
  type PlatformSearch,
} from '../domain/platform-navigation'
import { SuperadminPage } from './superadmin-page'

const tenantId = '37b30000-0000-0000-0000-000000000001'
const company = {
  id: tenantId,
  name: 'Empresa de prueba',
  plan: 'team',
  subscription_status: 'active',
  member_count: 3,
  current_period_end: null,
  billing_interval: 'year',
  is_complimentary: false,
}
const invoice = {
  id: 'pay-1',
  tenant_id: tenantId,
  company_name: company.name,
  invoice_number: 'FA-2030-01',
  invoice_status: 'sent',
  merchant_order: '0123AbCd',
  amount_cents: 3400,
  paid_at: '2030-07-15T12:00:00Z',
  invoice_portal_url: 'https://example.test/factura',
}
const state = vi.hoisted(() => ({
  allowed: false,
  queries: [] as unknown[][],
  role: null as 'user' | 'admin' | null,
  missingCompany: false,
  pendingPayment: false,
  latestFailed: false,
  external: false,
}))
vi.mock('@/features/auth', () => ({
  useSession: () => ({
    userId: 'platform-user',
    role: state.role,
    tenantId: state.role ? 'active-company' : null,
    companies: state.role
      ? [
          { id: 'other-company', name: 'Otra empresa' },
          { id: 'active-company', name: 'Empresa activa' },
        ]
      : [],
  }),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    search,
    'aria-current': current,
  }: {
    children: React.ReactNode
    to: string
    search?: PlatformSearch
    'aria-current'?: 'page'
  }) => {
    const params = new URLSearchParams()
    for (const [key, value] of Object.entries(search ?? {})) {
      if (value !== undefined) params.set(key, String(value))
    }
    return (
      <a href={params.size ? `${to}?${params}` : to} aria-current={current}>
        {children}
      </a>
    )
  },
  useNavigate: () => vi.fn(),
}))
vi.mock('./company-billing-agreement', () => ({
  CompanyBillingAgreement: () => <p>Condiciones de facturación</p>,
}))
vi.mock('@/features/product-modules', () => ({
  moduleCatalogQuery: { queryKey: ['module-catalog'] },
  modules: {},
  ModuleSubscriptions: ({ blocked }: { blocked: boolean }) => (
    <p>{blocked ? 'Cambios bloqueados' : 'Módulos opcionales'}</p>
  ),
}))
vi.mock('@tanstack/react-query', () => ({
  queryOptions: <T,>(options: T) => options,
  useQueryClient: () => ({}),
  useMutation: () => ({}),
  useQuery: ({ queryKey, enabled }: { queryKey: unknown[]; enabled?: boolean }) => {
    if (enabled === false) return {}
    state.queries.push(queryKey)
    if (queryKey[0] === 'platform-access') return { data: state.allowed }
    if (queryKey[0] === 'platform-activity')
      return {
        data: {
          rows: [
            {
              id: 'billing:1',
              tenant_id: tenantId,
              company_name: company.name,
              actor_email: 'operadora@example.test',
              occurred_at: '2026-11-27T18:00:00Z',
              kind: 'iva',
              subject: null,
              before: { vat_percent: 21 },
              after: { vat_percent: 0 },
            },
          ],
          hasMore: false,
        },
      }
    if (queryKey[0] === 'platform-open-incidents')
      return {
        data: {
          rows: [
            {
              id: 'fake-row',
              tenant_id: tenantId,
              company_name: company.name,
              area: 'ai_suggestion',
              http_status: 503,
              reason: 'upstream_timeout',
              upstream_status: null,
              occurrences: 3,
              first_seen_at: '2026-11-27T12:00:00Z',
              last_seen_at: '2026-11-27T18:00:00Z',
              last_reference: '9c000000-0000-4000-8000-000000000001',
            },
          ],
          hasMore: false,
          atCapacity: false,
        },
      }
    if (queryKey[0] === 'platform-onboarding')
      return {
        data: {
          rows: [
            {
              id: tenantId,
              name: company.name,
              created_at: '2030-07-14T08:00:00Z',
              stage: 'complete',
              appointment_at: '2030-07-15T12:00:00Z',
            },
          ],
          total: 51,
        },
      }
    if (queryKey[0] === 'platform-companies')
      return { data: { rows: [company], hasMore: false, counts: { active: 1 }, total: 1 } }
    if (queryKey[0] === 'platform-overview')
      return {
        data: {
          companies: { active: 2, courtesy: 1, attention: 1 },
          collections: [{ month: '2026-11', cents: 3400, count: 1 }],
        },
      }
    if (queryKey[0] === 'platform-company') return { data: state.missingCompany ? null : company }
    if (queryKey[0] === 'platform-manual-company')
      return {
        data: state.external
          ? { mode: 'external', seats: 5, vat: 21, until: '2030-12-01', updated_at: '2030-10-01' }
          : null,
      }
    if (queryKey[0] === 'platform-company-referral')
      return { data: { referrer_id: null, referrer_name: null } }
    if (queryKey[0] === 'platform-company-profile') {
      return {
        data: {
          name: company.name,
          legal_name: 'Empresa de prueba SL',
          tax_id: '',
          email: '',
          phone: '',
          address: '',
          postal_code: '',
          city: '',
          website: '',
          updated_at: '2026-11-22T10:00:00Z',
        },
      }
    }
    if (queryKey[0] === 'module-catalog') return { data: [] }
    if (queryKey[0] === 'billing-catalog') {
      return {
        data: [
          {
            plan: 'team',
            seats: 5,
            monthly_cents: 3490,
            yearly_cents: 34900,
            vat_percent: 21,
            plan_info: {
              name: 'Equipo Plus',
              audience: 'Para cuadrillas',
              benefit: 'Coordina el equipo',
              revision: 2,
            },
          },
        ],
      }
    }
    if (queryKey[0] === 'platform-invoices') {
      return {
        data: {
          rows: [invoice],
          hasMore: true,
        },
      }
    }
    if (queryKey[0] === 'platform-invoice-issuer') return { data: { revision: 0, profile: null } }
    if (queryKey[0] === 'platform-invoice') {
      return { data: queryKey[2] === invoice.merchant_order ? invoice : null }
    }
    if (queryKey[0] === 'billing-preview') return { data: { pending: state.pendingPayment } }
    if (queryKey[0] === 'platform-payment-summary') {
      return {
        data: { succeeded_count: 1, succeeded_cents: 3400, failed_count: 0, pending_count: 0 },
      }
    }
    if (queryKey[0] === 'platform-payments') {
      return {
        data: [
          {
            id: 'payment',
            kind: 'renewal',
            plan: 'team',
            period: 'year',
            amount_cents: 3400,
            status: state.latestFailed ? 'failed' : 'succeeded',
            created_at: '2030-07-15T12:00:00Z',
            invoice_number: 'PRUEBA-001',
            invoice_status: 'sent',
          },
        ],
      }
    }
    throw new Error('Unexpected query')
  },
}))

describe('platform administration navigation', () => {
  beforeEach(() => {
    state.allowed = false
    state.queries = []
    state.role = null
    state.missingCompany = false
    state.pendingPayment = false
    state.latestFailed = false
    state.external = false
  })

  it.each<PlatformSearch>([
    { empresa: tenantId, seccion: 'pagos' },
    { vista: 'facturas' },
    { vista: 'facturas', referencia: invoice.merchant_order },
    { vista: 'planes' },
    { vista: 'resumen' },
    { vista: 'altas' },
  ])('does not request platform data without access: %j', (search) => {
    const html = renderToStaticMarkup(<SuperadminPage search={search} />)
    expect(html).toContain('No tienes acceso')
    expect(state.queries).toEqual([['platform-access', 'platform-user']])
  })

  it('shows compact guided registrations to platform admins and keeps the filtered return link', () => {
    state.allowed = true
    const search = {
      vista: 'altas',
      q: 'prueba',
      alta: 'complete',
      page: 2,
    } satisfies PlatformSearch
    const html = renderToStaticMarkup(<SuperadminPage search={search} />)
    expect(html).toMatch(/<table[^>]*data-density="compact"[^>]*aria-label="Altas de empresas"/)
    expect(html).toContain('Alta completada')
    expect(html).toContain('2030-07-15T12:00:00Z')
    expect(state.queries).toContainEqual([
      'platform-onboarding',
      'platform-user',
      'prueba',
      'complete',
      50,
    ])
    const detail = renderToStaticMarkup(
      <SuperadminPage search={companyFromOnboarding(search, tenantId)} />,
    )
    expect(detail).toContain('Volver a altas')
    expect(detail).toContain('vista=altas&amp;q=prueba&amp;alta=complete&amp;page=2')
  })

  it('does not query activity without platform access', () => {
    renderToStaticMarkup(<SuperadminPage search={{ vista: 'actividad' }} />)
    expect(state.queries).toEqual([['platform-access', 'platform-user']])
  })

  it('shows the scoped actor and before/after in company activity', () => {
    state.allowed = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ vista: 'actividad', empresa: tenantId, accion: 'iva' }} />,
    )
    expect(html).toContain('Actividad de Empresa de prueba')
    expect(html).toContain('operadora@example.test')
    expect(html).toContain('IVA 21 %')
    expect(html).toContain('IVA 0 %')
    expect(state.queries).toContainEqual(['platform-activity', 'platform-user', tenantId, 'iva', 1])
  })

  it('shows platform aggregates with links to matching companies', () => {
    state.allowed = true
    const html = renderToStaticMarkup(<SuperadminPage search={{ vista: 'resumen' }} />)
    expect(html).toContain('Resumen de Menos Líos')
    expect(html).toContain('Cobros confirmados')
    expect(html).toContain('noviembre de 2026')
    expect(html).toContain('estado=attention')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-overview', 'platform-user'],
    ])
  })

  it('shows all-time collected amount and a separate failed-renewal alert', () => {
    state.allowed = true
    state.latestFailed = true
    const html = renderToStaticMarkup(<SuperadminPage search={{ empresa: tenantId }} />)
    expect(html).toContain('Total cobrado')
    expect(html).toContain('Falló el cobro automático')
    expect(html).toContain('Ver historial de pagos')
    expect(html).toContain('Conceder cortesía')
  })

  it('shows external access without offering an automatic renewal', () => {
    state.allowed = true
    state.external = true
    const html = renderToStaticMarkup(<SuperadminPage search={{ empresa: tenantId }} />)
    expect(html).toContain('Facturación externa')
    expect(html).toContain('Acceso hasta')
    expect(html).not.toContain('Conceder cortesía')
    expect(html).not.toContain('Condiciones de facturación')
    expect(html).not.toContain('Falló el cobro automático')
    expect(state.queries).not.toContainEqual(['billing-preview', tenantId])
  })

  it('queries the chosen directory page and carries it into the company link', () => {
    state.allowed = true
    const html = renderToStaticMarkup(<SuperadminPage search={{ q: 'prueba', page: 3 }} />)
    expect(html).toMatch(
      /<table[^>]*data-density="compact"[^>]*aria-label="Empresas de Menos Líos"/,
    )
    expect(html).toContain('Empresa de prueba')
    expect(html).toContain('3 personas')
    expect(html).toContain(`?q=prueba&amp;page=3&amp;empresa=${tenantId}`)
    expect(html).toContain('aria-label="Acciones de Empresa de prueba"')
    expect(html).toContain('Fin del periodo')
    expect(html).toContain('Archivadas')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-companies', 'platform-user', 'prueba', 100, null, null, 'name'],
      ['billing-catalog'],
    ])
  })

  it('loads the company profile without querying payments or subscription controls', () => {
    state.allowed = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ empresa: tenantId, seccion: 'datos' }} />,
    )
    expect(html).toContain('Empresa de prueba SL')
    expect(html).toContain('Editar datos')
    expect(html).toContain('Ir a suscripción y precio')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-company', tenantId],
      ['billing-catalog'],
      ['platform-manual-company', tenantId],
      ['platform-company-profile', tenantId],
      ['platform-company-referral', tenantId],
    ])
  })

  it('loads a direct payment link by company ID and preserves the return to the directory', () => {
    state.allowed = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ q: 'prueba', page: 3, empresa: tenantId, seccion: 'pagos' }} />,
    )

    expect(html).toContain('Factura PRUEBA-001')
    expect(html).toMatch(/<table[^>]*data-density="compact"[^>]*aria-label="Historial de cobros"/)
    expect(html).toContain('Correo aceptado por el proveedor')
    expect(html).toContain(`empresa=${tenantId}&amp;seccion=pagos" aria-current="page"`)
    expect(html).toMatch(/href="\/superadmin\?q=prueba&amp;page=3">[^<]*</)
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-company', tenantId],
      ['billing-catalog'],
      ['platform-manual-company', tenantId],
      ['platform-payments', tenantId, 0, ''],
      ['platform-payment-summary', tenantId],
    ])
  })

  it('keeps commercial and payment views unmounted in modules and preserves the billing block', () => {
    state.allowed = true
    state.pendingPayment = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ empresa: tenantId, seccion: 'modulos' }} />,
    )

    expect(html).toContain('Cambios bloqueados')
    expect(html).not.toContain('Condiciones de facturación')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-company', tenantId],
      ['billing-catalog'],
      ['platform-manual-company', tenantId],
      ['billing-preview', tenantId],
    ])
  })

  it('links a filtered invoice list to the read-only detail without opening the portal', () => {
    state.allowed = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ vista: 'facturas', q: 'FA', factura: 'issued', page: 2 }} />,
    )
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-invoices', 'platform-user', 'FA', 2, 'issued', null],
      ['platform-invoice-issuer', 'platform-user'],
    ])
    expect(html).toContain('FA-2030-01')
    expect(html).toMatch(
      /<table[^>]*data-density="compact"[^>]*aria-label="Facturas de suscripción"/,
    )
    expect(html).toContain('Correo aceptado por el proveedor')
    expect(html).toContain(
      `vista=facturas&amp;q=FA&amp;factura=issued&amp;page=2&amp;referencia=${invoice.merchant_order}`,
    )
    expect(html).not.toContain('href="https://example.test/factura"')
  })

  it('scopes the invoice view by company ID without mounting global issuer settings', () => {
    state.allowed = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ vista: 'facturas', empresa: tenantId }} />,
    )
    expect(html).toContain('Facturas de Empresa de prueba')
    expect(html).toContain('Ver todas las facturas')
    expect(html).toContain('Acciones de factura FA-2030-01')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-invoices', 'platform-user', '', 1, null, tenantId],
      ['platform-company', tenantId],
    ])
  })

  it('opens an invoice detail directly and retains the original list and company links', () => {
    state.allowed = true
    const search = {
      vista: 'facturas',
      q: 'FA',
      factura: 'issued',
      page: 2,
      referencia: invoice.merchant_order,
    } as const
    const html = renderToStaticMarkup(<SuperadminPage search={search} />)
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-invoice', 'platform-user', invoice.merchant_order, null],
    ])
    expect(html).toContain('Referencia bancaria')
    expect(html).toContain(invoice.merchant_order)
    expect(html).toContain(`empresa=${tenantId}&amp;seccion=pagos`)
    expect(html).toContain(
      `origen=facturas&amp;q=FA&amp;page=2&amp;factura=issued&amp;referencia=${invoice.merchant_order}`,
    )
    expect(html).toContain(
      'href="/superadmin?vista=facturas&amp;q=FA&amp;factura=issued&amp;page=2"',
    )
    expect(html).toContain('href="https://example.test/factura"')
  })

  it('links back to the filtered invoice list from the company profile', () => {
    state.allowed = true
    const search = companyFromInvoice(
      { vista: 'facturas', q: 'FA', factura: 'issued', page: 2 },
      tenantId,
    )
    const html = renderToStaticMarkup(<SuperadminPage search={search} />)
    expect(html).toMatch(
      /href="\/superadmin\?vista=facturas&amp;q=FA&amp;factura=issued&amp;page=2">[^]*?Volver a facturas<\/a>/,
    )
    expect(html).toContain('aria-label="Secciones de la empresa"')
  })

  it('shows the published catalog as a list, then a plan detail, then an explicit editor', () => {
    state.allowed = true
    const list = renderToStaticMarkup(<SuperadminPage search={{ vista: 'planes' }} />)
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['billing-catalog'],
      ['module-catalog'],
    ])
    expect(list).toContain('Equipo Plus')
    expect(list).toMatch(/<table[^>]*data-density="compact"[^>]*aria-label="Tarifas de catálogo"/)
    expect(list).toContain('href="/precios"')
    expect(list).toContain('href="/superadmin?vista=planes&amp;plan=team"')
    expect(list).not.toContain('<input')

    const plan = { vista: 'planes', plan: 'team' } as const
    const detail = renderToStaticMarkup(<SuperadminPage search={plan} />)
    expect(detail).toContain('Coordina el equipo')
    expect(detail).toMatch(/349,00\s*€ al año/)
    expect(detail).toContain('href="/superadmin?vista=planes&amp;plan=team&amp;edicion=plan"')
    expect(detail).not.toContain('<input')

    const html = renderToStaticMarkup(<SuperadminPage search={{ ...plan, edicion: 'plan' }} />)
    expect(html).toContain('value="34,90"')
    expect(html).toMatch(/349,00\s*€ al año/)
    const priceId = /<label\b[^>]*for="([^"]+)"[^>]*>Hasta 5 personas · €\/mes<\/label>/.exec(
      html,
    )?.[1]
    expect(priceId).toBeDefined()
    expect(html).toContain(`aria-describedby="${priceId}-hint"`)
    expect(html).toContain('placeholder="Ej. 34,90"')
    expect(html).toContain('Volver al plan')
  })

  it('handles a company that no longer exists without requesting its payments', () => {
    state.allowed = true
    state.missingCompany = true
    const html = renderToStaticMarkup(
      <SuperadminPage search={{ empresa: tenantId, seccion: 'pagos' }} />,
    )
    expect(html).toContain('No se ha encontrado la empresa')
    expect(state.queries).toEqual([
      ['platform-access', 'platform-user'],
      ['platform-company', tenantId],
    ])
  })

  it.each([
    { role: 'user', path: '/mi-jornada', label: 'Empresa activa' },
    { role: 'admin', path: '/', label: 'Empresa activa' },
    { role: null, path: '/', label: 'la aplicación' },
  ] as const)('returns the $role account to the right workspace', ({ role, path, label }) => {
    state.allowed = true
    state.role = role
    const html = renderToStaticMarkup(<SuperadminPage search={{ empresa: tenantId }} />)

    expect(html).toContain(`<a href="${path}">`)
    expect(html).toContain(`Volver a ${label}</span>`)
    expect(html).toContain('Condiciones de facturación')
  })
})

it('shows only the pending inbox for an authorized superadmin with a company filter', () => {
  state.allowed = false
  state.queries.length = 0
  renderToStaticMarkup(<SuperadminPage search={{ vista: 'incidencias' }} />)
  expect(state.queries.flat()).not.toContain('platform-open-incidents')
  state.allowed = true
  const html = renderToStaticMarkup(
    <SuperadminPage search={{ vista: 'incidencias', empresa: tenantId }} />,
  )
  expect(html).toContain('Incidencias abiertas')
  expect(html).toContain('HTTP 503')
  expect(html).toContain('3 fallos')
  expect(html).toContain('Marcar como resuelta')
  expect(html).toContain('9c000000-0000-4000-8000-000000000001')
  expect(state.queries).toContainEqual([
    'platform-open-incidents',
    'platform-user',
    tenantId,
    false,
    1,
  ])
})
