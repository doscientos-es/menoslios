/* oxlint-disable eslint/no-console -- standalone fixture browser check */
// Build with VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture.
// Serve with pnpm preview --port 4209. Uses no production requests or customer data.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = 'http://127.0.0.1:4209'
const supabase = 'http://localhost:54399'
const id = (n) => `ad000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenantId = id(1)
const user = {
  id: id(2),
  email: 'admin@example.test',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
}
const tenant = {
  id: tenantId,
  name: 'Empresa ficticia',
  default_vat_rate: 21,
  default_deposit_percent: 50,
  subscription_status: 'active',
  plan: 'pro',
  is_complimentary: false,
}
const client = {
  id: id(3),
  tenant_id: tenantId,
  name: 'Cliente ficticio',
  tax_id: 'FIXTURE',
  address: 'Dirección ficticia',
}
const exp = Math.floor(Date.now() / 1000) + 3600
const jwt = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')

async function check(browser, width) {
  const context = await browser.newContext({
    viewport: { width, height: 900 },
    serviceWorkers: 'block',
  })
  const errors = []
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (error) => errors.push(error.message))
  const estimate = {
    id: id(4),
    tenant_id: tenantId,
    client_id: client.id,
    number: 'P-FIXTURE',
    status: 'draft',
    title: 'Trabajo ficticio',
    document_format: 'table',
    conversion_destination: 'work',
    contract_billing_frequency: 'once',
    vat_rate: 21,
    discount_type: 'none',
    discount_value: 0,
    valid_until: '2099-12-31',
    public_token: id(9),
    created_at: '2026-12-01T10:00:00Z',
    estimate_lines: [
      {
        id: id(5),
        estimate_id: id(4),
        description: 'Servicio ficticio',
        kind: 'labor',
        unit: 'ud',
        quantity: 1,
        unit_price_cents: 10000,
        discount_percent: 0,
      },
    ],
    estimate_milestones: [
      {
        id: id(6),
        estimate_id: id(4),
        position: 0,
        label: 'Señal a la aceptación',
        percent: 50,
        invoice_on_acceptance: true,
      },
      {
        id: id(7),
        estimate_id: id(4),
        position: 1,
        label: 'Entrega final',
        percent: 50,
        invoice_on_acceptance: false,
      },
    ],
  }
  let publication = null
  let invoices = []
  let drafts = []
  const savedFlags = []
  await context.addInitScript(
    (session) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session)),
    {
      user,
      expires_at: exp,
      access_token: `eyJhbGciOiJIUzI1NiJ9.${jwt}.fixture`,
      refresh_token: 'fixture',
    },
  )
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin) return route.continue()
    if (url.origin !== supabase) return route.abort()
    const name = url.pathname.split('/').at(-1)
    const json = (value) =>
      route.fulfill({
        json: value,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS',
          'access-control-allow-headers': '*',
        },
      })
    const single = request.headers().accept?.includes('object')
    const rows = (items) => {
      const offset = Number(
        url.searchParams.get('offset') ?? request.headers().range?.split('-')[0] ?? 0,
      )
      return json(single ? (items[0] ?? null) : items.slice(offset))
    }
    if (request.method() === 'OPTIONS') return json(null)
    if (name === 'my_company_memberships')
      return json([{ tenant_id: tenantId, company_name: tenant.name, role: 'admin' }])
    if (name === 'company_onboarding_status') return json(null)
    if (name === 'tenant_can_write') return json(true)
    if (name === 'is_platform_superadmin') return json(false)
    if (name === 'user') return json(user)
    if (name === 'estimate_acceptance_fiscal_requirements') return json([])
    if (name === 'accept_estimate_manually_with_fiscal') {
      estimate.status = 'accepted'
      estimate.responded_at = '2026-12-07T12:00:00Z'
      // This response models the transaction tested with real PostgreSQL in Vitest.
      invoices = [
        {
          id: id(10),
          tenant_id: tenantId,
          client_id: client.id,
          estimate_id: estimate.id,
          milestone_id: id(6),
          number: 'F-FIXTURE',
          concept: 'Trabajo ficticio · Señal',
          total_cents: 6050,
          vat_rate: 21,
          paid_cents: 0,
          status: 'issued',
          issued_at: '2026-12-07',
          due_date: '2026-12-22',
        },
      ]
      drafts = [
        {
          id: id(11),
          tenantId,
          originId: estimate.id,
          milestone_id: id(7),
          concept: 'Trabajo ficticio · Entrega final',
          totalCents: 6050,
          dueDate: null,
          revision: 1,
        },
      ]
      return json(estimate.responded_at)
    }
    if (name === 'estimates' && request.method() === 'PATCH') {
      Object.assign(estimate, request.postDataJSON())
      if (estimate.status === 'sent')
        publication = {
          snapshot: { estimate: structuredClone(estimate), client, tenant },
          source: 'publication',
        }
      return rows([estimate])
    }
    if (name === 'estimate_milestones' && request.method() === 'PATCH') {
      const target = estimate.estimate_milestones.find(
        (m) => `eq.${m.id}` === url.searchParams.get('id'),
      )
      Object.assign(target, request.postDataJSON())
      savedFlags.push(target.invoice_on_acceptance)
      return rows([{ id: target.id }])
    }
    if (name === 'invoice_milestone_drafts') return rows(drafts)
    if (name === 'estimate_publications') return rows(publication ? [publication] : [])
    const tables = { tenants: [tenant], clients: [client], estimates: [estimate], invoices }
    return rows(tables[name] ?? [])
  })
  try {
    await page.goto(`${origin}/presupuestos/${estimate.id}`)
    const checkbox = page.getByRole('checkbox', {
      name: 'Facturar al aceptar · Señal a la aceptación',
      exact: true,
    })
    await checkbox.waitFor()
    assert.equal(await checkbox.isChecked(), true)
    await checkbox.focus()
    await checkbox.press('Space')
    await page.waitForResponse(
      (response) =>
        response.url().includes('/estimate_milestones') &&
        response.request().method() === 'PATCH' &&
        response.request().postDataJSON().invoice_on_acceptance === false,
    )
    await checkbox.press('Space')
    await page.waitForResponse(
      (response) =>
        response.url().includes('/estimate_milestones') &&
        response.request().method() === 'PATCH' &&
        response.request().postDataJSON().invoice_on_acceptance === true,
    )
    assert.ok(savedFlags.includes(false) && savedFlags.includes(true))
    await page.screenshot({ path: `/private/tmp/ml-invoice-editor-${width}.png`, fullPage: true })
    await page
      .getByText('Forma y plazos de pago', { exact: true })
      .locator('xpath=../..')
      .screenshot({ path: `/private/tmp/ml-invoice-payments-${width}.png` })
    await page.getByRole('button', { name: 'Más opciones del presupuesto' }).click()
    await page.getByRole('menuitem', { name: 'Marcar como aprobado' }).click()
    await page.getByRole('link', { name: 'Ver factura F-FIXTURE' }).waitFor()
    const draftLink = page.getByRole('link', { name: 'Ver en borradores' })
    await draftLink.waitFor()
    await draftLink.click()
    await page.waitForURL(
      (url) => url.pathname === '/facturas' && url.searchParams.get('tab') === 'borradores',
    )
    await page.getByRole('textbox', { name: /Concepto/ }).waitFor()
    assert.ok(await page.getByRole('button', { name: /Emitir factura/ }).isDisabled())
    const dims = await page
      .locator('#main-content')
      .evaluate((node) => [node.scrollWidth, node.clientWidth])
    assert.ok(dims[0] <= dims[1] + 1, `Overflow at ${width}: ${dims}`)
    await page.screenshot({ path: `/private/tmp/ml-invoice-${width}.png`, fullPage: true })
    assert.deepEqual(errors, [])
    console.log(`Acceptance invoice UI passed at ${width}px`)
  } catch (error) {
    await page.screenshot({ path: `/private/tmp/ml-invoice-failure-${width}.png`, fullPage: true })
    console.error(await page.locator('body').innerText())
    throw error
  } finally {
    await context.close()
  }
}
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    for (const width of [375, 1440]) await check(browser, width)
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
