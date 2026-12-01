// Build with VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture.
// Vite preview --host 127.0.0.1 --port 4217; then run via PLAYWRIGHT_MODULE.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const origin = 'http://127.0.0.1:4217'
const supabase = 'http://localhost:54399'
const id = (n) => `ab920000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = id(1)
const secondTenant = id(2)
const userId = id(3)
const visit = id(4)
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date())
const draftKey = `abaco:visit-report-draft:v1:${userId}:${tenant}:${visit}`

async function run() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    ...(process.env.CHROMIUM_RESTRICTED === '1'
      ? { args: ['--no-zygote', '--single-process', '--disable-gpu'] }
      : {}),
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 320, height: 740 },
      serviceWorkers: 'allow',
    })
    const user = {
      id: userId,
      email: 'worker@example.test',
      aud: 'authenticated',
      app_metadata: {},
      user_metadata: { active_company_id: tenant },
    }
    const exp = Math.floor(Date.now() / 1000) + 3600
    const payload = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')
    await context.addInitScript(
      (session) => {
        const setItem = Reflect.get(Storage.prototype, 'setItem')
        Object.defineProperty(Storage.prototype, 'setItem', {
          value(key, value) {
            if (window.blockDraftStorage && key.startsWith('abaco:visit-report-draft:'))
              throw new Error('Fixture: el navegador no pudo guardar el borrador')
            return Reflect.apply(setItem, this, [key, value])
          },
        })
        Object.defineProperty(Notification, 'permission', { value: 'granted' })
        Notification.requestPermission = async () => 'granted'
        ServiceWorkerRegistration.prototype.showNotification = async (title, options) => {
          localStorage.setItem('fixture-notification', JSON.stringify([title, options.body]))
        }
        if (!localStorage.getItem('cold-offline-fixture-seeded')) {
          localStorage.setItem('cold-offline-fixture-seeded', 'yes')
          localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session))
        }
      },
      {
        user,
        access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.fixture`,
        refresh_token: 'fixture',
        expires_at: exp,
      },
    )

    let disconnected = false
    let serverReport = {
      tenant_id: tenant,
      visit_id: visit,
      revision: 1,
      data: { notes: 'Nota ya recibida', checklist: [], recommendations: 'Mantener sin cambios' },
      updated_at: new Date().toISOString(),
    }
    let receipt = null
    const sends = []
    let offlineCalls = 0
    const deniedControls = []
    await context.route('**/*', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === origin) return route.continue()
      if (url.origin !== supabase) return route.abort('internetdisconnected')
      if (disconnected) {
        offlineCalls++
        return route.abort('internetdisconnected')
      }
      const send = (json, status = 200) =>
        route.fulfill({
          json,
          status,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
            'access-control-allow-headers': '*',
          },
        })
      if (req.method() === 'OPTIONS') return send(null)
      const name = url.pathname.split('/').at(-1)
      if (name === 'user') {
        if (req.method() === 'PUT')
          user.user_metadata.active_company_id = req.postDataJSON().data.active_company_id
        return send(user)
      }
      if (name === 'logout') return send(null)
      if (name === 'my_company_memberships')
        return send([
          { tenant_id: tenant, company_name: 'Primera empresa', role: 'user' },
          { tenant_id: secondTenant, company_name: 'Segunda empresa', role: 'user' },
        ])
      if (name === 'company_onboarding_status' || name === 'service_visit_report_versions')
        return send(null)
      if (name === 'tenant_can_write') return send(true)
      if (name === 'list_service_visit_handoffs')
        return send({
          can_create: false,
          can_resolve: false,
          has_scope: false,
          incoming: [],
          incoming_has_more: false,
          outgoing: [],
        })
      if (name === 'is_platform_superadmin') return send(false)
      if (name === 'my_assigned_visits') {
        const args = req.postDataJSON()
        if (args.p_tenant_id !== tenant || args.p_from > today || args.p_to < today) return send([])
        return send([
          {
            id: visit,
            title: 'Inspección sin cobertura',
            client_name: 'Cliente ficticio',
            location_name: 'Centro ficticio',
            address: 'Dirección ficticia',
            status: 'in_progress',
            timezone: 'Europe/Madrid',
            scheduled_start_at: `${today}T08:00:00Z`,
            scheduled_end_at: `${today}T14:00:00Z`,
            updated_at: `${today}T07:00:00Z`,
          },
        ])
      }
      if (name === 'service_visit_reports') {
        assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
        assert.equal(url.searchParams.get('visit_id'), `eq.${visit}`)
        return send(serverReport)
      }
      if (name === 'service_visit_report_writes') {
        assert.equal(url.searchParams.get('actor_id'), `eq.${userId}`)
        assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
        assert.equal(url.searchParams.get('visit_id'), `eq.${visit}`)
        return send(
          receipt && url.searchParams.get('operation_id') === `eq.${receipt.operationId}`
            ? receipt.data
            : null,
        )
      }
      if (name === 'save_service_visit_report') {
        const args = req.postDataJSON()
        assert.equal(args.p_tenant_id, tenant)
        assert.equal(args.p_visit_id, visit)
        assert.equal(args.p_expected_revision, 1)
        sends.push(args)
        const revision = args.p_expected_revision + 1
        serverReport = {
          revision,
          data: args.p_data,
          updated_by: user.id,
          updated_at: `${today}T10:00:00Z`,
          tenant_id: tenant,
          visit_id: visit,
        }
        receipt = {
          operationId: args.p_operation_id,
          data: { expected_revision: args.p_expected_revision, revision, data: args.p_data },
        }
        return send({ message: 'La red perdió la respuesta (fixture)' }, 500)
      }
      if (name === 'transition_service_visit') deniedControls.push(name)
      return send([])
    })

    let page = await context.newPage()
    page.setDefaultTimeout(15_000)
    async function connectivity(value) {
      disconnected = value
      await context.setOffline(value)
      if (!page.isClosed())
        await page.waitForFunction((expected) => navigator.onLine === !expected, value)
    }
    const readDraft = () =>
      page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), draftKey)
    const readPack = () =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem('menoslios:worker-offline-pack:v1') ?? 'null'),
      )

    await page.goto(`${origin}/mi-jornada`)
    const settings = page.getByRole('region', { name: 'Jornada sin conexión' })
    await settings.locator('summary').click()
    await settings.getByRole('checkbox', { name: /Guardar en este dispositivo/ }).press('Space')
    await settings
      .getByRole('checkbox', { name: /Enviar los partes pendientes al volver/ })
      .press('Space')
    await settings.getByRole('button', { name: /Activar aviso de entrega/ }).press('Enter')
    await settings.getByText(/Avisos activados/).waitFor()
    await settings.getByRole('button', { name: 'Preparar jornada sin conexión' }).press('Enter')
    await settings.getByText(/Última copia:/).waitFor()
    const firstPack = await readPack()
    assert.equal(firstPack.visits[0].address, '')
    assert.equal(firstPack.visits[0].client_name, '')
    assert.equal(firstPack.notifyOnReceipt, true)
    assert.equal(firstPack.autoSend, true)
    assert.ok(firstPack.preparedAt <= Date.now())
    assert.doesNotMatch(
      JSON.stringify(firstPack),
      /Dirección ficticia|Cliente ficticio|access_token|refresh_token|worker@example/,
    )

    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), {
      timeout: 60_000,
    })
    await connectivity(true)
    await page.close()
    page = await context.newPage()
    page.setDefaultTimeout(15_000)
    // Genuine cold document after closing the originating tab, with no local web
    // server or private network available to the browser during the request.
    await page.goto(`${origin}/mi-jornada`)
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    await page.getByText(/Última actualización:/).waitFor()
    await page.getByRole('heading', { name: 'Inspección sin cobertura' }).waitFor()
    assert.equal(await page.getByText('Dirección ficticia').count(), 0)
    await page.getByRole('button', { name: 'Abrir notas del parte' }).press('Enter')
    const notes = page.getByRole('textbox', { name: 'Notas del técnico' })
    assert.equal(await notes.inputValue(), 'Nota ya recibida')
    await page.evaluate(() => (window.blockDraftStorage = true))
    await notes.fill('No se debe perder si falla el espacio del dispositivo')
    await page
      .getByRole('alert')
      .filter({ hasText: /No se pudo guardar en este dispositivo/ })
      .waitFor()
    await connectivity(false)
    await page.getByText(/Conexión recuperada/).waitFor()
    assert.equal(await notes.inputValue(), 'No se debe perder si falla el espacio del dispositivo')
    assert.equal(sends.length, 0)
    await connectivity(true)
    await page.evaluate(() => (window.blockDraftStorage = false))
    await notes.fill('Nota escrita tras volver a abrir, sin cobertura')
    await page.getByRole('button', { name: 'Dejar pendiente para enviar al volver' }).press('Enter')
    await page.getByText('Pendiente de enviar · aún no recibido por la empresa.').waitFor()
    const queued = await readDraft()
    assert.equal(queued.automatic, true)
    assert.equal(queued.baseRevision, 1)
    assert.equal(sends.length, 0)
    assert.equal(offlineCalls, 0)
    const [scroll, viewport] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      document.documentElement.clientWidth,
    ])
    assert.ok(scroll <= viewport + 1)

    await connectivity(false)
    await page.getByText('1 parte recibido por la empresa.', { exact: true }).waitFor()
    assert.equal(sends.length, 1)
    assert.equal(sends[0].p_operation_id, queued.operationId)
    assert.equal(sends[0].p_data.recommendations, 'Mantener sin cambios')
    assert.equal(await readDraft(), null)
    await page.waitForFunction(() => localStorage.getItem('fixture-notification') !== null)
    assert.deepEqual(
      await page.evaluate(() => JSON.parse(localStorage.getItem('fixture-notification'))),
      ['Menos Líos', 'La empresa ha recibido un parte pendiente.'],
    )

    await page.getByRole('link', { name: 'Ajustes', exact: true }).click()
    await page.getByRole('button', { name: 'Cambiar a Segunda empresa' }).click()
    await page.getByRole('button', { name: 'Cambiar a Primera empresa' }).waitFor()
    assert.equal(await readPack(), null)
    await connectivity(true)
    await page.goto(`${origin}/mi-jornada`)
    await page.getByText(/No hay una jornada disponible/).waitFor()
    assert.equal(await page.getByRole('heading', { name: 'Inspección sin cobertura' }).count(), 0)
    assert.deepEqual(deniedControls, [])
    assert.equal(sends.length, 1)
    process.stdout.write(
      'Cold offline Chromium: real service worker, opt-in/timestamp, 320px keyboard, scoped auto-delivery with exact receipt after 500, generic notification bridge and tenant purge.\n',
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`)
  process.exitCode = 1
})
