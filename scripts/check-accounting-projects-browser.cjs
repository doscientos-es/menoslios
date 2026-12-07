/* oxlint-disable eslint/no-console -- standalone browser-check output */
// Build with fixture Supabase configuration and serve on port 4197.
// PLAYWRIGHT_MODULE=/path/to/playwright CHROMIUM_PATH=/path/to/chrome node this-file.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = 'http://127.0.0.1:4197'
const supabase = 'http://localhost:54399'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = uuid(1)
const client = uuid(2)
const project = uuid(3)
const work = uuid(4)
const user = {
  id: uuid(5),
  email: 'admin@example.test',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
}
const exp = Math.floor(Date.now() / 1000) + 3600
const jwt = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')
const estimate = (id, title) => ({
  id,
  tenant_id: tenant,
  client_id: client,
  number: `P-${id.slice(-3)}`,
  title,
  status: 'accepted',
  estimate_lines: [],
  estimate_milestones: [],
})
const tables = {
  tenants: [{ id: tenant, name: 'Empresa ficticia' }],
  clients: [{ id: client, tenant_id: tenant, name: 'Cliente ficticio' }],
  estimates: [
    estimate(project, 'Proyecto principal con un nombre largo para comprobar el diseño en móvil'),
    estimate(uuid(30), 'Proyecto finalizado'),
    ...Array.from({ length: 11 }, (_, i) => estimate(uuid(100 + i), `Sin iniciar ${i}`)),
    { ...estimate(uuid(200), 'Presupuesto enviado'), status: 'sent' },
  ],
  work_orders: [
    { id: work, tenant_id: tenant, origin_estimate_id: project, status: 'in_progress' },
    { id: uuid(31), tenant_id: tenant, origin_estimate_id: uuid(30), status: 'completed' },
  ],
  invoices: [
    {
      id: uuid(10),
      tenant_id: tenant,
      client_id: client,
      estimate_id: project,
      number: 'F-TEST',
      concept: 'Factura del proyecto',
      issued_at: '2026-12-01',
      due_date: '2027-01-01',
      total_cents: 121000,
      vat_rate: 21,
      paid_cents: 60500,
    },
  ],
  work_cost_entries: [
    {
      id: uuid(11),
      tenant_id: tenant,
      work_order_id: work,
      reversal_of: null,
      description: 'Material instalado',
      incurred_on: '2026-12-01',
      signed_total_cost_cents: 40000,
    },
  ],
  ledger_expense_allocations: [
    {
      id: uuid(12),
      tenant_id: tenant,
      work_order_id: work,
      reversal_of: null,
      ledger_entry_id: uuid(13),
      net_cents: 10000,
      work_cost_entry_id: null,
      contract_cost_entry_id: null,
    },
  ],
  ledger_entries: [
    {
      id: uuid(13),
      tenant_id: tenant,
      kind: 'expense',
      concept: 'Desplazamiento imputado',
      entry_date: '2026-12-02',
      amount_cents: 12100,
      vat_rate: 21,
      category: 'Transporte',
    },
  ],
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const errors = []
  const requests = []
  let failProjects = false
  let role = 'admin'
  try {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      hasTouch: true,
      isMobile: true,
      serviceWorkers: 'block',
    })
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
      const json = (value, status = 200) =>
        route.fulfill({
          json: value,
          status,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': '*',
          },
        })
      if (request.method() === 'OPTIONS') return json(null)
      if (name === 'my_company_memberships')
        return json([{ tenant_id: tenant, company_name: 'Empresa ficticia', role }])
      if (name === 'company_onboarding_status') return json(null)
      if (name === 'tenant_can_write') return json(true)
      if (name === 'is_platform_superadmin') return json(false)
      if (name === 'user') return json(user)
      if (name === 'work_profitability_summary')
        return json({
          costsReviewed: true,
          actualCostCents: 50000,
          activeCostCount: 2,
          billedNetCents: 100000,
          collectedGrossCents: 60500,
          invoiceCount: 1,
        })
      if (url.pathname.includes('/rest/v1/') && !url.pathname.includes('/rpc/'))
        requests.push({ name, tenant: url.searchParams.get('tenant_id') })
      if (
        failProjects &&
        name === 'estimates' &&
        url.searchParams.get('select') === 'id,title,number,client_id'
      )
        return json({ message: 'Fixture denied' }, 403)
      let rows = tables[name] ?? []
      for (const [key, value] of url.searchParams) {
        if (value.startsWith('eq.'))
          rows = rows.filter((row) => String(row[key]) === value.slice(3))
        if (value === 'not.is.null') rows = rows.filter((row) => row[key] != null)
        if (value.startsWith('in.(')) {
          const ids = value
            .slice(4, -1)
            .split(',')
            .map((item) => item.replaceAll('"', ''))
          rows = rows.filter((row) => ids.includes(String(row[key])))
        }
      }
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 1000)
      rows = rows.slice(offset, offset + limit)
      return json(rows)
    })
    const page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(15000)
    const visible = (text) =>
      page.getByText(text, { exact: true }).filter({ visible: true }).first()
    const noOverflow = async () => {
      const dimensions = await page
        .locator('#main-content')
        .evaluate((node) => [
          node.scrollWidth,
          node.clientWidth,
          document.documentElement.scrollWidth,
          document.documentElement.clientWidth,
        ])
      assert.ok(
        dimensions[0] <= dimensions[1] + 1 && dimensions[2] <= dimensions[3] + 1,
        `Overflow ${dimensions}`,
      )
    }
    await page.goto(`${origin}/contabilidad`)
    const tab = page.getByRole('tab', { name: 'Proyectos', exact: true })
    await tab.waitFor()
    await tab.press('Enter')
    await page.waitForURL((url) => url.searchParams.get('tab') === 'proyectos')
    const principal = page.getByRole('link', { name: /Proyecto principal/ })
    await principal.waitFor()
    await visible('500,00 €').waitFor()
    assert.equal(
      await page.getByRole('heading', { name: 'Proyecto finalizado', exact: true }).count(),
      0,
    )
    assert.equal(
      await page.getByRole('heading', { name: 'Presupuesto enviado', exact: true }).count(),
      0,
    )
    await noOverflow()
    await page.screenshot({ path: '/tmp/menoslios-projects-mobile.png', fullPage: false })
    assert.equal(requests.filter((request) => request.name === 'work_cost_entries').length, 0)
    await principal.focus()
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.searchParams.get('project') === project)
    await visible('Material instalado').waitFor()
    await visible('Desplazamiento imputado').waitFor()
    await page.getByRole('link', { name: 'F-TEST · Factura del proyecto' }).waitFor()
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await noOverflow()
      if (width === 1440)
        await page.screenshot({ path: '/tmp/menoslios-project-detail-desktop.png', fullPage: true })
    }
    await page.reload()
    await visible('Material instalado').waitFor()
    await page.getByRole('link', { name: '← Volver a proyectos', exact: true }).click()
    await page.getByRole('textbox', { name: 'Buscar proyectos' }).fill('Sin iniciar 10')
    await page.getByRole('heading', { name: 'Sin iniciar 10', exact: true }).waitFor()
    await visible('Revisión de costes pendiente. El margen aún no es calculable.').waitFor()
    await page.getByRole('textbox', { name: 'Buscar proyectos' }).fill('sin coincidencias')
    await visible('No hay proyectos con estos filtros').waitFor()
    await page.getByRole('textbox', { name: 'Buscar proyectos' }).fill('')
    await page.getByRole('button', { name: 'Estado de los proyectos' }).click()
    await page.getByRole('option', { name: 'Todos los proyectos', exact: true }).click()
    await page.getByRole('heading', { name: 'Proyecto finalizado', exact: true }).waitFor()
    await noOverflow()
    await page.goto(`${origin}/contabilidad?tab=proyectos&project=${uuid(900)}`)
    await visible('Proyecto no disponible').waitFor()
    failProjects = true
    await page.reload()
    await visible(
      'No se pudo cargar la información del proyecto. Comprueba tu conexión y tus permisos.',
    ).waitFor({ timeout: 20000 })
    failProjects = false
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
    await visible('Proyecto no disponible').waitFor()
    role = 'user'
    const before = requests.length
    await page.reload()
    await page.waitForURL((url) => url.pathname !== '/contabilidad')
    assert.equal(
      requests
        .slice(before)
        .filter((request) =>
          ['work_cost_entries', 'ledger_expense_allocations', 'invoices'].includes(request.name),
        ).length,
      0,
    )
    assert.deepEqual(errors, [])
    console.log(
      'Accounting projects: tab, net margin, income and expenses, direct URL/reload, filters, empty/error/retry, denied role and layouts at 320/375/1440 passed.',
    )
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
