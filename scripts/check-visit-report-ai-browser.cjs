// Requires a local Vite server using the synthetic Supabase URL, never a hosted project:
// VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture pnpm exec vite --host 127.0.0.1 --port 4259
// PLAYWRIGHT_MODULE=playwright [CHROMIUM_PATH=/path/to/chromium] node scripts/check-visit-report-ai-browser.cjs
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = 'http://127.0.0.1:4259'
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
async function run() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    ...(process.env.CHROMIUM_RESTRICTED === '1'
      ? { args: ['--no-zygote', '--single-process', '--disable-gpu'] }
      : {}),
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 700 },
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'block',
    })
    await context.addInitScript((fixture) => {
      localStorage.setItem('sb-localhost-auth-token', JSON.stringify(fixture))
    }, session)
    const writes = []
    const generations = []
    let allowAi = true
    let providerError = false
    let report = {
      visit_id: sourceId,
      tenant_id: tenant,
      data: { notes: startingNotes, checklist: [], next_actions: '', recommendations: '' },
      revision: 1,
      updated_at: `${today}T07:00:00Z`,
      updated_by: user.id,
    }
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) {
        if (url.pathname !== '/api/ai_suggestion') return route.continue()
        assert.equal(request.method(), 'POST')
        assert.equal(request.headers().authorization, 'Bearer ' + session.access_token)
        generations.push(request.postDataJSON())
        if (providerError) return route.fulfill({ status: 503, json: { error: 'unavailable' } })
        return route.fulfill({
          json: {
            suggestion: {
              workDone: 'Filtro limpio.',
              incidents: 'La junta está desgastada.',
              nextActions: 'Confirmar disponibilidad de la junta.',
            },
          },
        })
      }
      if (url.origin !== fakeSupabase) return route.abort()
      const json = (value) =>
        route.fulfill({
          json: value,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, POST, OPTIONS',
            'access-control-allow-headers': '*',
          },
        })
      if (request.method() === 'OPTIONS') return json(null)
      const name = url.pathname.split('/').at(-1)
      if (name === 'my_company_memberships')
        return json([{ tenant_id: tenant, company_name: 'Empresa de pruebas', role: 'user' }])
      if (name === 'company_onboarding_status') return json(null)
      if (name === 'tenant_can_write') return json(true)
      if (name === 'is_platform_superadmin') return json(false)
      if (name === 'my_assigned_visits') {
        const args = request.postDataJSON()
        return json(args.p_from <= today && today <= args.p_to ? [source] : [])
      }
      if (name === 'ai_my_visit_report_access') {
        assert.deepEqual(request.postDataJSON(), { p_tenant: tenant, p_visit: sourceId })
        return json(allowAi)
      }
      if (name === 'service_visit_reports') return json(report)
      if (name === 'visit_measurement_context')
        return json({ supported: false, parameters: [], readings: [] })
      if (name === 'list_service_visit_handoffs')
        return json({
          can_create: true,
          can_resolve: true,
          has_scope: true,
          incoming: [],
          incoming_has_more: false,
          outgoing: [],
        })
      if (name === 'save_service_visit_report') {
        const args = request.postDataJSON()
        writes.push(args)
        report = { ...report, data: args.p_data, revision: report.revision + 1 }
        return json(report.revision)
      }
      return json([])
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await page.clock.setFixedTime(new Date(`${today}T08:30:00Z`))
    await page.goto(`${origin}/mi-jornada`)
    const visit = page.getByRole('article').filter({ hasText: source.title })
    await visit.getByRole('button', { name: 'Abrir parte' }).press('Enter')
    const notes = visit.getByRole('textbox', { name: 'Notas del técnico' })
    await page.waitForFunction(
      (value) =>
        document.querySelector('textarea[aria-label="Notas del técnico"]')?.value === value,
      startingNotes,
    )
    assert.equal(await notes.inputValue(), startingNotes)

    const ai = visit.getByRole('button', { name: 'Preparar parte con Lía' })
    await ai.press('Enter')
    assert.equal(generations.length, 0)
    const quick = visit.getByRole('textbox', { name: 'Nota rápida' })
    const sourceNote = 'Limpié el filtro. Junta desgastada; mirar si hay recambio.'
    await quick.fill(sourceNote)
    await visit.getByRole('button', { name: 'Preparar propuesta', exact: true }).click()
    const review = visit.getByRole('heading', { name: 'Revisa la propuesta' })
    await review.waitFor()
    assert.equal(await review.evaluate((node) => node === document.activeElement), true)
    assert.deepEqual(generations, [
      { tenantId: tenant, request: { task: 'visit-report', visitId: sourceId, note: sourceNote } },
    ])
    assert.equal(writes.length, 0)
    assert.equal(await notes.inputValue(), startingNotes)
    const work = visit.getByRole('textbox', { name: 'Trabajo realizado' })
    await work.fill('Se limpió el filtro de entrada.')
    await visit.getByRole('button', { name: 'Añadir al borrador' }).click()
    assert.equal(
      await notes.inputValue(),
      startingNotes +
        '\n\nSe limpió el filtro de entrada.\n\nIncidencias: La junta está desgastada.',
    )
    assert.equal(
      await visit.getByRole('textbox', { name: 'Próximas actuaciones' }).inputValue(),
      'Confirmar disponibilidad de la junta.',
    )
    assert.equal(writes.length, 0)
    await visit.getByRole('button', { name: 'Guardar parte', exact: true }).click()
    assert.equal(writes.length, 1)

    // Provider error keeps the typed source and lets the technician keep working without AI.
    providerError = true
    await ai.click()
    await quick.fill('Nota de seguimiento conservada.')
    await visit.getByRole('button', { name: 'Preparar propuesta', exact: true }).click()
    await visit.getByText('No se pudo generar la propuesta. Inténtalo de nuevo.').waitFor()
    assert.equal(await quick.inputValue(), 'Nota de seguimiento conservada.')
    await visit.getByRole('button', { name: 'Añadir nota sin IA' }).click()
    assert.match(await notes.inputValue(), /Nota de seguimiento conservada/)
    assert.equal(writes.length, 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)

    // An ineligible technician still gets the ordinary editor, not a dead AI action.
    allowAi = false
    await page.reload()
    const reloaded = page.getByRole('article').filter({ hasText: source.title })
    const check = page.waitForResponse((response) =>
      response.url().endsWith('/ai_my_visit_report_access'),
    )
    await reloaded.getByRole('button', { name: 'Abrir parte' }).press('Enter')
    await check
    assert.equal(await reloaded.getByRole('button', { name: 'Preparar parte con Lía' }).count(), 0)
    assert.match(
      await reloaded.getByRole('textbox', { name: 'Notas del técnico' }).inputValue(),
      /Nota de seguimiento conservada/,
    )
    assert.equal(generations.length, 2)
    process.stdout.write(
      'Mi jornada a 320 px: técnico, propuesta editable, revisión con foco, sin guardado automático, guardado explícito, fallo manual y cuenta sin permiso.\n',
    )
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  process.stderr.write(String(error.stack ?? error) + '\n')
  process.exitCode = 1
})
