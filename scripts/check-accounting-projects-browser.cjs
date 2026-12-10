/* oxlint-disable eslint/no-console -- standalone browser-check output */
// Build with fixture Supabase configuration and serve on port 4197.
// PLAYWRIGHT_MODULE=/path/to/playwright CHROMIUM_PATH=/path/to/chrome node this-file.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = process.env.PROJECTS_BROWSER_ORIGIN || 'http://127.0.0.1:4197'
const supabase = 'http://localhost:54399'
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = uuid(1)
const client = uuid(2)
const project = uuid(3)
const work = uuid(4)
const contractEstimate = uuid(50)
const contract = uuid(51)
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
  memberships: [{ tenant_id: tenant, user_id: user.id, profiles: { full_name: 'María García' } }],
  clients: [{ id: client, tenant_id: tenant, name: 'Cliente ficticio' }],
  estimates: [
    estimate(project, 'Proyecto principal con un nombre largo para comprobar el diseño en móvil'),
    estimate(uuid(30), 'Proyecto finalizado'),
    {
      ...estimate(contractEstimate, 'Contrato de prueba'),
      conversion_destination: 'contract',
      estimate_lines: [{ id: uuid(52), kind: 'labor', quantity: 1, unit_price_cents: 30_000 }],
    },
    ...Array.from({ length: 11 }, (_, i) => estimate(uuid(100 + i), `Sin iniciar ${i}`)),
    { ...estimate(uuid(200), 'Presupuesto enviado'), status: 'sent' },
  ],
  accepted_project_overview: [
    {
      estimate_id: project,
      tenant_id: tenant,
      client_id: client,
      client_name: 'Cliente ficticio',
      estimate_number: 'P-003',
      title: 'Proyecto principal',
      accepted_at: '2026-12-01',
      conversion_destination: 'work',
      destination: 'work',
      work_order_id: work,
      project_status: 'in_progress',
      work_status: 'in_progress',
      target_id: work,
    },
    {
      estimate_id: contractEstimate,
      tenant_id: tenant,
      client_id: client,
      client_name: 'Cliente ficticio',
      estimate_number: 'P-050',
      title: 'Contrato de prueba',
      accepted_at: '2026-12-01',
      conversion_destination: 'contract',
      destination: 'contract',
      project_status: 'in_progress',
      contract_id: contract,
      contract_status: 'active',
      target_id: contract,
    },
  ],
  service_contracts: [
    { id: contract, tenant_id: tenant, origin_estimate_id: contractEstimate, status: 'active' },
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
      estimate_id: project,
      concept: 'Desplazamiento imputado',
      entry_date: '2026-12-02',
      amount_cents: 12100,
      vat_rate: 21,
      category: 'Transporte',
    },
    {
      id: uuid(53),
      tenant_id: tenant,
      kind: 'expense',
      estimate_id: contractEstimate,
      concept: 'Desplazamiento antes de facturar',
      entry_date: '2026-12-02',
      amount_cents: 9680,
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
  let workCostsCents = 50000
  let failContact = false
  let failHistory = false
  const historyEvents = [
    {
      event_id: 'invoice:F-TEST',
      occurred_at: '2026-12-01T10:00:00+00:00',
      category: 'change',
      kind: 'invoice.issued',
      detail: 'F-TEST',
      actor_id: null,
      channel: null,
      invoice_id: uuid(10),
      previous_state: null,
      next_state: null,
    },
    ...Array.from({ length: 20 }, (_, index) => ({
      event_id: `work:${index}`,
      occurred_at: new Date(Date.UTC(2026, 10, 28 - index, 10)).toISOString(),
      category: 'change',
      kind: 'work.plan_changed',
      detail: `Cambio de planificación ${index + 1}`,
      actor_id: user.id,
      channel: null,
      invoice_id: null,
      previous_state: null,
      next_state: null,
    })),
  ]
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
            'content-range': '0-0/1',
          },
        })
      if (request.method() === 'OPTIONS') return json(null)
      if (name === 'list_project_history') {
        if (failHistory) return json({ message: 'Fixture denied' }, 403)
        const input = request.postDataJSON()
        if (input.p_tenant_id !== tenant || input.p_estimate_id !== project) return json([])
        const rows = historyEvents.filter(
          (row) =>
            (!input.p_category || row.category === input.p_category) &&
            (!input.p_before_at || row.occurred_at < input.p_before_at),
        )
        return json(rows.slice(0, 21))
      }
      if (name === 'project_history_entries' && request.method() === 'POST') {
        if (failContact) return json({ message: 'Fixture save failure' }, 503)
        const contact = request.postDataJSON()
        assert.equal(contact.tenant_id, tenant)
        assert.equal(contact.estimate_id, project)
        historyEvents.unshift({
          event_id: `entry:${contact.id}`,
          occurred_at: contact.occurred_at,
          category: 'communication',
          kind: 'contact',
          detail: contact.detail,
          actor_id: user.id,
          channel: contact.channel,
          invoice_id: null,
          previous_state: null,
          next_state: null,
        })
        return json(null, 201)
      }
      if (name === 'ledger_entries' && request.method() === 'POST') {
        const payload = request.postDataJSON()
        for (const row of Array.isArray(payload) ? payload : [payload]) {
          const index = tables.ledger_entries.findIndex((entry) => entry.id === row.id)
          if (index < 0) tables.ledger_entries.push(row)
          else tables.ledger_entries[index] = row
        }
        return json(null, 201)
      }
      if (name === 'my_company_memberships')
        return json([{ tenant_id: tenant, company_name: 'Empresa ficticia', role }])
      if (name === 'company_onboarding_status') return json(null)
      if (name === 'tenant_can_write') return json(true)
      if (name === 'is_platform_superadmin') return json(false)
      if (name === 'user') return json(user)
      if (name === 'work_profitability_summary')
        return json({
          costsReviewed: false,
          actualCostCents: workCostsCents,
          activeCostCount: 2,
          billedNetCents: 100000,
          collectedGrossCents: 60500,
          invoiceCount: 1,
        })
      if (name === 'contract_profitability_summary')
        return json({
          actualCostCents: 0,
          activeCostCount: 0,
          billedNetCents: 0,
          collectedGrossCents: 0,
          invoiceCount: 0,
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
    const metric = (scope, label) =>
      scope.getByText(label, { exact: true }).locator('xpath=following-sibling::dd')
    const colorOf = (locator) => locator.evaluate((node) => getComputedStyle(node).color)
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
    await metric(principal, 'Margen acumulado')
      .filter({ hasText: /^500,00\s*€$/ })
      .waitFor()
    const profitability = metric(principal, 'Rentabilidad del proyecto')
    await profitability.filter({ hasText: /^50 %$/ }).waitFor()
    const orange = await colorOf(profitability)
    assert.equal(await principal.getByText('Cobrado con IVA', { exact: true }).count(), 0)
    await principal
      .getByText('Margen provisional. Revisión de costes pendiente.', { exact: true })
      .waitFor()
    const contractCard = page.getByRole('link', { name: /Contrato de prueba/ })
    await contractCard.getByText(/^-80,00\s*€$/).waitFor()
    await metric(contractCard, 'Rentabilidad del proyecto')
      .filter({ hasText: 'Sin facturación positiva' })
      .waitFor()
    await contractCard
      .getByText('Margen provisional. Sin facturas emitidas.', { exact: true })
      .waitFor()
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
    const tierColors = new Map()
    for (const [cost, percentage] of [
      [84900, '15,1 %'],
      [85000, '15 %'],
      [100000, '0 %'],
      [49900, '50,1 %'],
    ]) {
      workCostsCents = cost
      await page.reload()
      await profitability.filter({ hasText: percentage }).waitFor()
      tierColors.set(percentage, await colorOf(profitability))
    }
    assert.equal(tierColors.get('15,1 %'), orange)
    assert.equal(tierColors.get('0 %'), tierColors.get('15 %'))
    assert.equal(new Set([orange, tierColors.get('15 %'), tierColors.get('50,1 %')]).size, 3)
    workCostsCents = 50000
    await page.reload()
    await profitability.filter({ hasText: /^50 %$/ }).waitFor()
    await principal.focus()
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => url.searchParams.get('project') === project)
    await visible('Material instalado').waitFor()
    await visible('Desplazamiento imputado').waitFor()
    assert.equal(await page.getByText('Desplazamiento imputado', { exact: true }).count(), 1)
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
    const notStarted = page.getByRole('link', { name: /Sin iniciar 10/ })
    await notStarted
      .locator('dd')
      .nth(2)
      .filter({ hasText: /^0,00\s*€$/ })
      .waitFor()
    await notStarted
      .getByText('Margen provisional. Sin facturas emitidas. Revisión de costes pendiente.', {
        exact: true,
      })
      .waitFor()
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
    failHistory = true
    await page.goto(`${origin}/proyectos/${project}`)
    const projectNavigation = page.getByRole('navigation', { name: 'Secciones del proyecto' })
    await projectNavigation.getByRole('link', { name: 'Historial', exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get('seccion') === 'historial')
    const history = page.getByRole('region', { name: 'Historial del proyecto' })
    await history
      .getByRole('alert')
      .getByText('No se pudo cargar el historial del proyecto.')
      .waitFor()
    failHistory = false
    await history.getByRole('button', { name: 'Reintentar' }).click()
    await history.getByText('Factura emitida', { exact: true }).waitFor()
    await history.getByRole('button', { name: 'Cargar más actividad' }).click()
    await history.getByText('Cambio de planificación 20', { exact: true }).waitFor()
    assert.equal(
      await page
        .locator('#main-content')
        .locator('section')
        .last()
        .getByRole('heading', {
          name: 'Historial del proyecto',
        })
        .count(),
      1,
    )
    await history.getByRole('button', { name: 'Filtrar historial' }).click()
    await page.getByRole('option', { name: 'Comunicaciones' }).click()
    await history.getByText('Todavía no hay comunicaciones registradas.').waitFor()
    await history.getByRole('button', { name: 'Registrar comunicación' }).click()
    await history.getByRole('button', { name: 'Canal' }).click()
    await page.getByRole('option', { name: 'WhatsApp' }).click()
    const detail = history.getByRole('textbox', { name: 'Resumen de la comunicación' })
    await detail.fill('Fecha acordada con el cliente.')
    failContact = true
    await history.getByRole('button', { name: 'Guardar comunicación' }).click()
    await history.getByRole('alert').waitFor()
    assert.equal(await detail.inputValue(), 'Fecha acordada con el cliente.')
    failContact = false
    await history.getByRole('button', { name: 'Guardar comunicación' }).click()
    const contact = history
      .getByRole('listitem')
      .filter({ hasText: 'Fecha acordada con el cliente.' })
    await contact.getByText('WhatsApp', { exact: true }).waitFor()
    await contact.getByText('María García', { exact: true }).waitFor()
    await history.getByRole('button', { name: 'Registrar comunicación' }).waitFor()
    for (const width of [320, 375, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await noOverflow()
      if (width === 375 || width === 1440) {
        await history.screenshot({ path: `/tmp/menoslios-project-history-${width}.png` })
      }
    }
    await page.reload()
    await contact.waitFor()
    await projectNavigation.getByRole('link', { name: 'Economía', exact: true }).click()
    await page.waitForURL((url) => url.searchParams.get('seccion') === 'economia')
    await page.getByRole('button', { name: 'Añadir gasto' }).click()
    await page.getByRole('textbox', { name: 'Base imponible sin IVA (€)' }).fill('2000')
    await page.getByRole('textbox', { name: 'Concepto' }).fill('Gasto nuevo desde proyecto')
    await page.getByRole('spinbutton', { name: 'IVA %' }).fill('21')
    await page.getByRole('button', { name: 'Guardar gasto' }).click()
    await visible('Gasto nuevo desde proyecto').waitFor()
    const updatedCosts = /^2[.\s]?500,00\s*€$/
    const updatedMargin = /^-1[.\s]?500,00\s*€$/
    const loss = metric(page, 'Rentabilidad del proyecto').filter({ hasText: /^-150 %$/ })
    await loss.waitFor()
    assert.equal(
      new Set([await colorOf(loss), orange, tierColors.get('15 %'), tierColors.get('50,1 %')]).size,
      4,
    )
    await page.getByText(updatedCosts).first().waitFor()
    await page.getByText(updatedMargin).first().waitFor()
    const saved = tables.ledger_entries.filter(
      (row) => row.concept === 'Gasto nuevo desde proyecto',
    )
    assert.equal(saved.length, 1)
    assert.equal(saved[0].estimate_id, project)
    assert.equal(saved[0].amount_cents, 242000)
    assert.equal(saved[0].vat_breakdown[0].baseCents, 200000)
    await page.goto(`${origin}/proyectos/`)
    await page.getByText(updatedCosts).first().waitFor()
    await page.getByText(updatedMargin).first().waitFor()
    await page.getByRole('link', { name: /Contrato de prueba/ }).waitFor()
    await visible('300,00 €').waitFor()
    await page.goto(`${origin}/contabilidad?tab=proyectos&project=${project}`)
    await visible('Gasto nuevo desde proyecto').waitFor()
    await page.getByText(updatedCosts).first().waitFor()
    await page.getByText(updatedMargin).first().waitFor()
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
      'Projects: accounting, history filters and paging, manual contact and retry, tenant permissions, and mobile and desktop layouts passed.',
    )
  } finally {
    await browser.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
