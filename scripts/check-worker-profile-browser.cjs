// Build with VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_PUBLISHABLE_KEY=fixture.
// Start the local Vite preview on port 4215, then run this script with Playwright.
const assert = require('node:assert/strict')
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')

const origin = 'http://127.0.0.1:4215'
const supabase = 'http://localhost:54399'
const tenant = '00000000-0000-4000-8000-000000000100'
const admin = '00000000-0000-4000-8000-000000000110'
const worker = '00000000-0000-4000-8000-000000000111'
const team = '00000000-0000-4000-8000-000000000120'

async function run() {
  const browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH && {
      executablePath: process.env.CHROMIUM_PATH,
      args: ['--disable-dev-shm-usage', '--disable-gpu', '--no-zygote', '--single-process'],
    }),
  })
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    })
    const user = {
      id: admin,
      email: 'admin@example.test',
      user_metadata: {},
      app_metadata: {},
      aud: 'authenticated',
    }
    const exp = Math.floor(Date.now() / 1000) + 3600
    const jwt = Buffer.from(JSON.stringify({ sub: admin, exp })).toString('base64url')
    await context.addInitScript(
      (session) => localStorage.setItem('sb-localhost-auth-token', JSON.stringify(session)),
      {
        user,
        expires_at: exp,
        access_token: `eyJhbGciOiJIUzI1NiJ9.${jwt}.fixture`,
        refresh_token: 'fixture',
      },
    )
    let color = 'rose'
    let personal = { dni: '', phone: '' }
    let personalUnavailable = false
    const mutations = []
    const teamFor = (id, name, role, email) => ({
      user_id: id,
      role,
      calendar_color: color,
      profiles: { full_name: name, email },
    })
    await context.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === origin) return route.continue()
      if (url.origin !== supabase) return route.abort()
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
      if (Number(url.searchParams.get('offset')) > 0) return json([])
      switch (url.pathname.split('/').at(-1)) {
        case 'my_company_memberships':
          return json([{ tenant_id: tenant, company_name: 'Empresa de pruebas', role: 'admin' }])
        case 'company_onboarding_status':
          return json(null)
        case 'tenant_can_write':
        case 'can_use_staff':
          return json(true)
        case 'is_platform_superadmin':
          return json(false)
        case 'tenants': {
          const company = { id: tenant, name: 'Empresa de pruebas', plan: 'standard' }
          const single = request.headers().accept?.includes('object')
          return json(single ? company : [company])
        }
        case 'memberships':
          return json([
            teamFor(admin, 'Alex Administrador', 'admin', user.email),
            teamFor(worker, 'Ana Ficticia', 'user', 'ana.nombre-largo@example.test'),
          ])
        case 'work_teams':
          return json([
            {
              id: team,
              name: 'Equipo norte',
              description: '',
              archived_at: null,
              updated_at: '2026-11-23',
              work_team_members: [{ user_id: worker }],
            },
          ])
        case 'worker_vacation_allowances':
          return json([{ worker_id: worker, annual_days: 25 }])
        case 'worker_personal_data':
          assert.equal(url.searchParams.get('tenant_id'), `eq.${tenant}`)
          if (personalUnavailable) return json({ message: 'Fixture failure' }, 400)
          return json(url.searchParams.get('worker_id') === `eq.${worker}` ? personal : null)
        case 'save_worker_personal_data': {
          const data = request.postDataJSON()
          assert.equal(data.p_tenant_id, tenant)
          assert.equal(data.p_worker_id, worker)
          personal = { dni: data.p_dni, phone: data.p_phone }
          mutations.push('personal')
          return json(null)
        }
        case 'set_member_calendar_color': {
          const data = request.postDataJSON()
          assert.equal(data.p_tenant_id, tenant)
          assert.equal(data.p_user_id, worker)
          color = data.p_color
          mutations.push('color')
          return json(null)
        }
        default:
          return json([])
      }
    })

    const page = await context.newPage()
    const detailUrl = `${origin}/trabajadores?persona=${worker}`
    await page.goto(detailUrl)
    const personalCard = page.getByRole('region', { name: 'Datos personales' })
    const organization = page.getByRole('region', { name: 'Organización del equipo' })
    const access = page.getByRole('region', { name: 'Acceso y permisos' })
    const calendar = page.getByRole('region', { name: 'Calendario y vacaciones' })
    const photo = page.getByRole('region', { name: 'Foto de Ana Ficticia' })
    await personalCard.getByText('Falta el DNI', { exact: true }).waitFor()
    await organization.getByRole('link', { name: 'Equipo norte' }).waitFor()
    await access.getByRole('button', { name: 'Quitar a Ana Ficticia del equipo' }).waitFor()
    await calendar.getByText('25 días', { exact: true }).waitFor()
    assert.equal(await page.getByText('Equipo norte', { exact: true }).count(), 1)

    const filechooser = page.waitForEvent('filechooser')
    await photo.getByRole('button', { name: 'Añadir foto' }).press('Enter')
    assert.equal(await (await filechooser).element().getAttribute('type'), 'file')
    await personalCard.getByRole('button', { name: 'Editar datos personales' }).press('Enter')
    const form = page.getByRole('dialog', { name: 'Datos personales' })
    await form.getByLabel('DNI').fill('12345678Z')
    await form.getByRole('button', { name: 'Guardar' }).click()
    await personalCard.getByText('12345678Z', { exact: true }).waitFor()
    assert.equal(await personalCard.getByText('Falta el DNI', { exact: true }).count(), 0)

    await calendar.getByRole('radio', { name: 'Rosa', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    await calendar.getByRole('radio', { name: 'Ámbar', exact: true, checked: true }).waitFor()
    assert.deepEqual(mutations, ['personal', 'color'])

    const desktopPersonal = await personalCard.boundingBox()
    const desktopAccess = await access.boundingBox()
    assert.ok(desktopAccess.x > desktopPersonal.x + desktopPersonal.width)
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 820 })
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        `Horizontal overflow at ${width}px`,
      )
      if (width <= 768) {
        const mobilePersonal = await personalCard.boundingBox()
        const mobileAccess = await access.boundingBox()
        assert.ok(mobileAccess.y > mobilePersonal.y + mobilePersonal.height)
      }
    }
    personalUnavailable = true
    await page.goto(detailUrl)
    await personalCard.getByRole('alert').waitFor()
    assert.equal(await personalCard.getByText('Falta el DNI', { exact: true }).count(), 0)
    personalUnavailable = false
    await personalCard.getByRole('button', { name: 'Reintentar' }).click()
    await personalCard.getByText('12345678Z', { exact: true }).waitFor()
    await page.goto(`${origin}/trabajadores?persona=${admin}`)
    await access.waitFor()
    assert.equal(await access.getByRole('button', { name: /Quitar/u }).count(), 0)
    assert.equal(await access.getByText('Administrador', { exact: true }).count(), 1)
    process.stdout.write(
      'Ficha de trabajador: 320–1440 px, datos personales, teclado, foto y permisos.\n',
    )
  } finally {
    await browser.close()
  }
}
run().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`)
  process.exitCode = 1
})
