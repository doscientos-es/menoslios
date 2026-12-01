// Build the app with synthetic VITE_SUPABASE_URL=http://localhost:54399 and
// VITE_SUPABASE_PUBLISHABLE_KEY=fixture, then serve the build with vite preview.
// NAVIGATION_URL=http://127.0.0.1:4199 PLAYWRIGHT_MODULE=playwright node scripts/check-navigation-recovery-browser.cjs
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const origin = new URL(process.env.NAVIGATION_URL || 'http://127.0.0.1:4199')
assert.ok(['127.0.0.1', 'localhost'].includes(origin.hostname), 'Use a synthetic local preview.')

async function run() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    ...(process.env.CHROMIUM_RESTRICTED === '1'
      ? {
          args: [
            '--no-zygote',
            '--single-process',
            '--disable-gpu',
            '--disable-software-rasterizer',
          ],
        }
      : {}),
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    page.setDefaultTimeout(10000)
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort(),
    )
    await page.addInitScript(() => {
      // Record even an error that appears briefly before the next document loads.
      new MutationObserver(() => {
        if (document.body?.textContent?.includes('No se pudo cargar esta pantalla'))
          sessionStorage.setItem('fixture:flash', '1')
      }).observe(document, { subtree: true, childList: true, characterData: true })
    })
    const registerAsset = '**/assets/registro-*.js'
    const versionAsset = '**/build-version.json'
    const form = page.getByRole('heading', { name: 'Empecemos por ti' })
    const fallback = page.getByRole('button', { name: 'Recargar página' })
    let documents = 0
    page.on('request', (request) => {
      if (request.resourceType() === 'document') documents++
    })
    async function login() {
      await context.setOffline(false)
      await page.unroute(registerAsset)
      await page.unroute(versionAsset)
      await page.goto(new URL('/entrar', origin).href)
      await page.getByRole('button', { name: 'Entrar', exact: true }).waitFor()
      await page.evaluate(() => sessionStorage.clear())
      documents = 0
      return page
        .locator('meta[name="menoslios-build"]')
        .getAttribute('content')
        .catch(() => null)
    }
    const navigate = () => page.locator('a[href="/registro"]').click()
    const didFlash = () => page.evaluate(() => sessionStorage.getItem('fixture:flash'))

    const baseline = process.env.NAVIGATION_BASELINE === '1'
    const current = await login()
    assert.match(current || '', baseline ? /^$/ : /^[a-f0-9]{16}$/)
    if (!baseline) {
      const metadata = await page.request.get(new URL('/build-version.json', origin).href)
      assert.deepEqual(await metadata.json(), { version: current })
      const worker = await page.request.get(new URL('/sw.js', origin).href)
      assert.equal((await worker.text()).includes('/build-version.json'), false)
    }
    const next = current === '1111111111111111' ? '2222222222222222' : '1111111111111111'
    let probes = 0
    if (!baseline)
      await page.route(versionAsset, (route) => {
        probes++
        return route.fulfill({ json: { version: next } })
      })
    await page.route(registerAsset, (route) =>
      documents === 0
        ? route.fulfill({
            status: 404,
            contentType: 'text/html',
            body: 'Old chunk no longer exists',
          })
        : route.continue(),
    )
    if (!baseline) {
      const failedPreload = page.waitForResponse((response) =>
        /\/assets\/registro-[\w-]+\.js$/.test(response.url()),
      )
      await page.locator('a[href="/registro"]').hover()
      await failedPreload
      assert.equal(documents, 0)
      assert.equal(probes, 0)
    }
    await navigate()
    await form.waitFor()
    assert.equal(documents, 1)
    assert.equal(await didFlash(), null)
    if (baseline) {
      process.stdout.write(
        'Baseline reproduced: missing lazy-route asset causes one automatic document reload.\n',
      )
      return
    }
    assert.equal(probes, 1)
    process.stdout.write('An expired route recovered once with no visible error flash.\n')

    await login()
    probes = 0
    await page.route(versionAsset, (route) => {
      probes++
      return route.fulfill({ json: { version: current } })
    })
    await page.route(registerAsset, (route) => route.abort())
    await navigate()
    await fallback.waitFor()
    assert.equal(probes, 1)
    assert.equal(documents, 0)
    process.stdout.write('The same build never triggers an automatic reload.\n')

    await login()
    await page.route(versionAsset, (route) => route.fulfill({ json: { version: next } }))
    await page.route(registerAsset, (route) => route.abort())
    await navigate()
    await fallback.waitFor()
    assert.equal(documents, 1)
    await page.waitForTimeout(300)
    assert.equal(documents, 1)
    process.stdout.write('A persistent failure leaves a manual exit after one automatic reload.\n')

    await login()
    probes = 0
    await page.route(versionAsset, (route) => {
      probes++
      return route.fulfill({ json: { version: next } })
    })
    await page.route(registerAsset, (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: 'throw new Error("synthetic feature failure")',
      }),
    )
    await navigate()
    await page.getByRole('button', { name: 'Reintentar', exact: true }).waitFor()
    assert.equal(probes, 0)
    assert.equal(documents, 0)
    assert.equal(await page.getByText('synthetic feature failure').count(), 0)
    process.stdout.write(
      'Real evaluation errors keep ordinary feedback and do not trigger version checks.\n',
    )

    await login()
    probes = 0
    await page.route(versionAsset, (route) => {
      probes++
      return route.fulfill({ json: { version: next } })
    })
    await page.route(registerAsset, (route) => route.abort())
    await context.setOffline(true)
    await navigate()
    await page.getByText('Sin conexión', { exact: true }).waitFor()
    assert.equal(probes, 0)
    assert.equal(documents, 0)
    process.stdout.write('Offline navigation keeps its dedicated feedback and never reloads.\n')
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`)
  process.exitCode = 1
})
