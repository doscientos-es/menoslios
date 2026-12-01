// Build with VITE_SUPABASE_URL=http://localhost:54399 and VITE_SUPABASE_PUBLISHABLE_KEY=fixture.
// Serve the built HTML locally; this test intercepts all Supabase calls with synthetic responses.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const origin = new URL(process.env.LIA_URL || 'http://127.0.0.1:4197')
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use a synthetic local preview.')
const fakeSupabase = 'http://localhost:54399'
const tenant = '00000000-0000-4000-8000-000000000100'
const user = {
  id: '00000000-0000-4000-8000-000000000110',
  email: 'admin@example.test',
  user_metadata: {},
  app_metadata: {},
  aud: 'authenticated',
}
const exp = Math.floor(Date.now() / 1000) + 3600
const jwt = Buffer.from(JSON.stringify({ sub: user.id, exp })).toString('base64url')
const session = {
  user,
  expires_at: exp,
  access_token: `eyJhbGciOiJIUzI1NiJ9.${jwt}.fixture`,
  refresh_token: 'fixture',
}
const tenantRow = {
  id: tenant,
  name: 'Empresa ficticia',
  plan: 'basic',
  subscription_status: 'active',
  is_complimentary: true,
  default_vat_rate: 21,
  default_deposit_percent: 0,
  next_estimate_number: 1,
}

async function run() {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  )
  async function fixture(tested) {
    const context = await browser.newContext({
      viewport: { width: tested.width ?? 1440, height: 800 },
      serviceWorkers: 'block',
    })
    let probes = 0
    let requests = 0
    let documents = 0
    let current
    await context.addInitScript(
      (value) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(value)),
      session,
    )
    await context.addInitScript(() => {
      new MutationObserver(() => {
        if (document.body?.textContent?.includes('No se pudo abrir Lía'))
          sessionStorage.setItem('fixture:flash', '1')
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin.origin) {
        if (request.resourceType() === 'document') documents++
        if (url.pathname === '/build-version.json' && current) {
          probes++
          return route.fulfill({
            json: {
              version:
                tested.version === 'newer'
                  ? current === '1111111111111111'
                    ? '2222222222222222'
                    : '1111111111111111'
                  : current,
            },
          })
        }
        if (/^\/assets\/chat-panel-[\w-]+\.js$/.test(url.pathname)) {
          requests++
          if (documents === 1 && tested.failure === 'module' && requests === 1)
            return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
          if (documents === 1 && tested.failure === 'evaluation')
            return route.fulfill({
              contentType: 'text/javascript',
              body: 'throw new Error("Synthetic panel evaluation failure.")',
            })
        }
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} })
        return route.continue()
      }
      if (url.origin !== fakeSupabase) return route.abort()
      const name = url.pathname.split('/').at(-1)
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
      if (name === 'user') return json(user)
      if (name === 'my_company_memberships')
        return json([{ tenant_id: tenant, company_name: 'Empresa ficticia', role: 'admin' }])
      if (name === 'company_onboarding_status') return json(null)
      if (name === 'tenant_can_write') return json(true)
      if (name === 'is_platform_superadmin') return json(false)
      if (name === 'ai_my_access') return json(true)
      if (name === 'ai_my_credits')
        return json({ monthly_limit: 500, monthly_used: 0, extra_remaining: 0 })
      if (name === 'tenants') {
        if (request.headers().accept?.includes('object')) return json(tenantRow)
        return json(Number(url.searchParams.get('offset')) ? [] : [tenantRow])
      }
      return json([])
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10_000)
    try {
      await page.goto(new URL(tested.path || '/', origin).href)
      const launcher = page.getByRole('button', { name: 'Lía', exact: true })
      await launcher.waitFor()
      current = await page.locator('meta[name="menoslios-build"]').getAttribute('content')
      assert.equal(requests, 0)
      if (tested.editing) await page.getByRole('button', { name: 'Personalizar resumen' }).click()
      await launcher.click()
      await tested.expect({
        page,
        requests: () => requests,
        probes: () => probes,
        documents: () => documents,
        composer: page.getByRole('textbox', { name: 'Mensaje al asistente' }),
        reload: page.getByRole('button', { name: 'Recargar y abrir Lía' }),
        retry: page.getByRole('button', { name: 'Reintentar', exact: true }),
      })
    } finally {
      await context.close()
    }
  }

  try {
    if (process.env.LIA_BASELINE === '1') {
      await fixture({
        failure: 'module',
        version: 'newer',
        async expect({ page, retry, requests, documents }) {
          await page.getByText('No se pudo cargar el panel. Puedes reintentarlo aquí.').waitFor()
          await retry.click()
          await page.getByText('Si sigue sin cargar, puedes volver a descargar la app.').waitFor()
          assert.equal(requests(), 1, 'Chromium kept the failed native import in the same document')
          assert.equal(documents(), 1)
        },
      })
      return
    }

    await fixture({
      async expect({ composer, requests, probes, documents }) {
        await composer.waitFor()
        assert.equal(requests(), 1)
        assert.equal(probes(), 0)
        assert.equal(documents(), 1)
      },
    })
    await fixture({
      failure: 'module',
      version: 'newer',
      width: 390,
      async expect({ page, composer, probes, documents }) {
        await composer.waitFor()
        assert.equal(probes(), 1)
        assert.equal(documents(), 2)
        assert.equal(await page.evaluate(() => sessionStorage.getItem('fixture:flash')), null)
      },
    })
    await fixture({
      failure: 'module',
      version: 'same',
      async expect({ reload, composer, probes, documents }) {
        await reload.waitFor()
        assert.equal(probes(), 1)
        assert.equal(documents(), 1)
        await reload.click()
        await composer.waitFor()
        assert.equal(documents(), 2)
      },
    })
    await fixture({
      failure: 'module',
      version: 'newer',
      editing: true,
      async expect({ page, reload, probes, documents }) {
        await reload.waitFor()
        assert.equal(probes(), 0)
        assert.equal(documents(), 1)
        await page.getByRole('button', { name: 'Guardar diseño' }).waitFor()
      },
    })
    await fixture({
      failure: 'module',
      version: 'newer',
      path: '/clientes',
      async expect({ reload, probes, documents }) {
        await reload.waitFor()
        assert.equal(probes(), 0)
        assert.equal(documents(), 1)
      },
    })
    await fixture({
      failure: 'evaluation',
      version: 'newer',
      async expect({ retry, probes, documents }) {
        await retry.waitFor()
        assert.equal(probes(), 0)
        assert.equal(documents(), 1)
      },
    })
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
