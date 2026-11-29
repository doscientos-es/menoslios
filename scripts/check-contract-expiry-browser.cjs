// Build with VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture.
// Run against Vite preview on 4220, optionally setting PLAYWRIGHT_MODULE and CHROMIUM_PATH.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const origin = 'http://127.0.0.1:4220'
const supabase = 'http://localhost:54399'
const id = (n) => `d0970000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = id(1)
const user = {
  id: id(2),
  email: 'admin@example.test',
  aud: 'authenticated',
  user_metadata: {},
  app_metadata: {},
}
const fixedTime = new Date('2026-12-01T23:30:00Z') // 2 Dec in Madrid, 1 Dec in Honolulu.
const terms = [
  ['Termina ahora', '2026-12-02', 'manual'],
  ['Último día de 30', '2027-01-01', 'automatic'],
  ['Fuera de 30', '2027-01-02', 'manual'],
  ['Último día de 60', '2027-01-31', 'pending'],
  ['Fuera de 60', '2027-02-01', 'manual'],
  ['Contrato de ayer', '2026-12-01', 'pending'],
  ['Sin plazo acordado', null, 'manual'],
]
const contracts = terms.map(([title, ends_on, renewal_mode], index) => ({
  id: id(index + 10),
  tenant_id: tenant,
  client_id: id(3),
  title,
  active: true,
  status: index === 2 ? 'paused' : 'active',
  signed_at: null,
  price_cents: 25000,
  billing_frequency: 'monthly',
  starts_on: '2026-01-01',
  ends_on,
  renewal_mode,
  created_at: '2026-01-01T00:00:00Z',
  timezone: 'Europe/Madrid',
}))

async function run() {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  )
  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 820 },
      timezoneId: 'Pacific/Honolulu',
      serviceWorkers: 'block',
    })
    const exp = Math.floor(fixedTime.getTime() / 1000) + 3600
    const token = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')
    await context.addInitScript(
      (session) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session)),
      {
        user,
        expires_at: exp,
        access_token: `eyJhbGciOiJIUzI1NiJ9.${token}.fixture`,
        refresh_token: 'fixture',
      },
    )
    const queries = []
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (url.origin !== supabase) return route.abort()
      const send = (json, headers = {}) =>
        route.fulfill({
          json,
          headers: {
            ...headers,
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': '*',
            'access-control-expose-headers': 'Content-Range',
          },
        })
      if (request.method() === 'OPTIONS') return send(null)
      switch (url.pathname.split('/').at(-1)) {
        case 'user':
          return send(user)
        case 'my_company_memberships':
          return send([{ tenant_id: tenant, company_name: 'Empresa de prueba', role: 'admin' }])
        case 'company_onboarding_status':
          return send(null)
        case 'tenant_can_write':
        case 'can_use_staff':
          return send(true)
        case 'is_platform_superadmin':
          return send(false)
        case 'tenants':
          return send([{ id: tenant, name: 'Empresa de prueba' }])
        case 'service_contracts': {
          const p = url.searchParams
          const one = p.get('id')
          if (one) return send(contracts.find((contract) => `eq.${contract.id}` === one))
          const bounds = p.getAll('ends_on')
          const state = p.get('status')
          queries.push({ bounds, state, order: p.get('order'), offset: p.get('offset') })
          assert.equal(p.get('tenant_id'), `eq.${tenant}`)
          assert.equal(request.method(), 'GET')
          const matches = contracts.filter(
            (row) =>
              (!state || `eq.${row.status}` === state) &&
              bounds.every((bound) => {
                const date = bound.slice(bound.indexOf('.') + 1)
                if (bound === 'is.null') return row.ends_on === null
                if (!row.ends_on) return false
                if (bound.startsWith('gte.')) return row.ends_on >= date
                if (bound.startsWith('lte.')) return row.ends_on <= date
                if (bound.startsWith('lt.')) return row.ends_on < date
                throw Error(`Unexpected date filter: ${bound}`)
              }),
          )
          return send(matches, {
            'Content-Range': `0-${Math.max(0, matches.length - 1)}/${matches.length}`,
          })
        }
        default:
          return send([])
      }
    })
    const page = await context.newPage()
    await page.clock.setFixedTime(fixedTime)
    await page.goto(`${origin}/contratos`)
    const mobile = page.getByRole('list', { name: 'Contratos de servicio' })
    const select = async (control, name) => {
      await page.getByRole('button', { name: new RegExp(control) }).press('Space')
      await page.getByRole('option', { name, exact: true }).press('Enter')
    }
    const visible = (name) => mobile.getByRole('link', { name: new RegExp(name) })
    await visible('Contrato de ayer').waitFor()
    await select('Vencimiento', 'Próximos 30 días')
    await visible('Último día de 30').waitFor()
    await visible('Contrato de ayer').waitFor({ state: 'hidden' })
    assert.equal(await visible('Fuera de 30').count(), 0)
    assert.equal(
      await visible('Termina ahora').getByText('Termina hoy:', { exact: false }).count(),
      1,
    )
    assert.deepEqual(queries.at(-1).bounds, ['gte.2026-12-02', 'lte.2027-01-01'])
    assert.equal(queries.at(-1).offset, '0')
    assert.match(queries.at(-1).order, /^ends_on.asc/)
    assert.ok(await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await select('Vencimiento', 'Próximos 60 días')
    await visible('Último día de 60').waitFor()
    assert.equal(await visible('Fuera de 60').count(), 0)
    await select('Estado del contrato', 'Activos')
    await visible('Fuera de 30').waitFor({ state: 'hidden' })
    assert.equal(queries.at(-1).state, 'eq.active')
    await select('Vencimiento', 'Fecha de fin pasada')
    await visible('Contrato de ayer').waitFor()
    await visible('Último día de 60').waitFor({ state: 'hidden' })
    assert.deepEqual(queries.at(-1).bounds, ['lt.2026-12-02'])
    await select('Vencimiento', 'Sin fecha de fin')
    await visible('Sin plazo acordado').waitFor()
    assert.deepEqual(queries.at(-1).bounds, ['is.null'])
    const link = await visible('Sin plazo acordado').getAttribute('href')
    assert.equal(link, `/contratos/${id(16)}`)
    await page.setViewportSize({ width: 1440, height: 850 })
    await page.getByRole('columnheader', { name: 'Vencimiento' }).waitFor()
    await page
      .getByRole('table', { name: 'Contratos de servicio' })
      .getByRole('link', { name: 'Sin plazo acordado' })
      .press('Enter')
    await page.waitForURL(`${origin}${link}`)
    process.stdout.write(
      'Contract expiry: Madrid date boundary, keyboard filters, inclusive ranges, state combination, mobile and existing contract link.\n',
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`)
  process.exitCode = 1
})
