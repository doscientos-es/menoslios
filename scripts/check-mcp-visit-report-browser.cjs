// Requires a local Vite server using the synthetic Supabase URL, never a hosted project:
// VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture pnpm exec vite --host 127.0.0.1 --port 4263
// PLAYWRIGHT_MODULE=playwright [CHROMIUM_PATH=/path/to/chromium] node scripts/check-mcp-visit-report-browser.cjs
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = 'http://127.0.0.1:4263'
const fakeSupabase = 'http://localhost:54399'
const id = (n) => `63000000-0000-4000-8000-${n.toString().padStart(12, '0')}`
const tenant = id(1)
const sourceId = id(20)
const user = {
  id: id(2),
  email: 'tecnica@example.test',
  user_metadata: { full_name: 'Técnica de prueba' },
  app_metadata: { provider: 'email' },
  aud: 'authenticated',
}
const expires = Math.floor(Date.now() / 1000) + 3600
const session = {
  access_token: `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: user.id, exp: expires })).toString('base64url')}.fixture`,
  refresh_token: 'fixture',
  expires_at: expires,
  expires_in: 3600,
  user,
}
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())
const source = {
  id: sourceId,
  title: 'Primera visita',
  client_name: 'Cliente ficticio',
  location_name: 'Centro ficticio',
  address: 'Calle ficticia 15',
  scheduled_start_at: `${today}T08:00:00Z`,
  scheduled_end_at: `${today}T09:00:00Z`,
  timezone: 'Europe/Madrid',
  updated_at: `${today}T07:00:00Z`,
  status: 'in_progress',
}
const startingNotes = 'Nota anterior sin cambiar.'
const proposalId = id(21)
const mcpOrigin = 'https://mcp.menoslios.com'
const suggestion = {
  workDone: 'Filtro limpio.',
  incidents: 'La junta está desgastada.',
  nextActions: 'Confirmar disponibilidad de la junta.',
  duration: '45 minutos',
  materials: '',
}

async function run() {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  )
  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 700 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    })
    await context.addInitScript(
      (fixture) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(fixture)),
      session,
    )
    const writes = []
    let allowed = true
    let report = {
      visit_id: sourceId,
      tenant_id: tenant,
      data: { notes: startingNotes, checklist: [], next_actions: '', recommendations: '' },
      revision: 1,
      updated_at: source.updated_at,
      updated_by: user.id,
    }
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) {
        assert.notEqual(url.pathname, '/api/ai_suggestion')
        return route.continue()
      }

      const json = (value, status = 200) =>
        route.fulfill({
          status,
          json: value,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': '*',
          },
        })
      if (url.origin === mcpOrigin) {
        assert.equal(url.pathname, '/visit-report-review')
        if (request.method() === 'OPTIONS') return json(null)
        assert.equal(request.headers().authorization, 'Bearer ' + session.access_token)
        assert.deepEqual(request.postDataJSON(), { companyId: tenant, reviewId: proposalId })
        return allowed ? json({ visitId: sourceId, suggestion }) : json({ error: 'not_found' }, 404)
      }
      if (url.origin !== fakeSupabase) return route.abort()
      if (request.method() === 'OPTIONS') return json(null)
      const name = url.pathname.split('/').at(-1)
      if (name === 'user') return json(user)
      if (name === 'my_company_memberships')
        return json([{ tenant_id: tenant, company_name: 'Empresa de pruebas', role: 'user' }])
      if (name === 'company_onboarding_status') return json(null)
      if (name === 'tenant_can_write') return json(true)
      if (name === 'is_platform_superadmin') return json(false)
      if (name === 'service_visits') {
        assert.equal(url.searchParams.get('id'), 'eq.' + sourceId)
        assert.equal(url.searchParams.get('tenant_id'), 'eq.' + tenant)
        return json({ ...source, service_locations: { timezone: 'Europe/Madrid' } })
      }
      if (name === 'ai_my_visit_report_access') {
        assert.deepEqual(request.postDataJSON(), { p_tenant: tenant, p_visit: sourceId })
        return json(allowed)
      }
      if (name === 'service_visit_reports') return json(report)
      if (name === 'visit_measurement_context')
        return json({ supported: false, parameters: [], readings: [] })
      if (name === 'list_service_visit_handoffs')
        return json({ has_scope: true, incoming: [], outgoing: [] })
      if (name === 'save_service_visit_report') {
        const args = request.postDataJSON()
        writes.push(args)
        report = { ...report, data: args.p_data, revision: report.revision + 1 }
        return json(report.revision)
      }
      return json([])
    })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const reviewUrl = origin + '/revision-parte?review=' + proposalId
    await page.goto(reviewUrl)
    const heading = page.getByRole('heading', { name: 'Revisa la propuesta de ChatGPT' })
    await heading.waitFor()
    assert.equal(new URL(page.url()).pathname, '/revision-parte')
    const notes = page.getByRole('textbox', { name: 'Notas del técnico' })
    assert.equal(await notes.inputValue(), startingNotes)
    assert.equal(writes.length, 0)
    await page.getByRole('textbox', { name: 'Trabajo realizado' }).fill('Se limpió el filtro.')
    await page.getByRole('button', { name: 'Añadir al borrador' }).click()
    assert.match(
      await notes.inputValue(),
      /Nota anterior sin cambiar\.[\s\S]*Se limpió el filtro\./,
    )
    assert.equal(writes.length, 0)
    const saved = page.waitForResponse((response) =>
      response.url().endsWith('/save_service_visit_report'),
    )
    await page.getByRole('button', { name: 'Guardar parte', exact: true }).click()
    await saved
    assert.equal(writes.length, 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)

    allowed = false
    await page.reload()
    await page.getByRole('heading', { name: 'No se pudo abrir la propuesta' }).waitFor()
    assert.equal(await heading.count(), 0)
    assert.equal(writes.length, 1)
    process.stdout.write(
      'ChatGPT a 320 px: técnico asignado, revisión editable, sin escritura hasta guardar; propuesta revocada no visible.\n',
    )
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  process.stderr.write(String(error.stack ?? error) + '\n')
  process.exitCode = 1
})
