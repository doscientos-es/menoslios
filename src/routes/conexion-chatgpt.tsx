import { Link, createFileRoute, redirect } from '@tanstack/react-router'
import { useState } from 'react'

import {
  consentApiPath,
  isChatGptCallback,
  mcpOrigin,
  validConsentHandle,
} from '@/shared/domain/mcp-consent'
import {
  beginMcpGoogle,
  clearMcpSession,
  googleSession,
  passwordSession,
} from '@/shared/lib/mcp-session'

export const Route = createFileRoute('/conexion-chatgpt')({
  validateSearch: (search: Record<string, unknown>) => ({
    handle:
      typeof search.handle === 'string' && validConsentHandle(search.handle) ? search.handle : '',
  }),
  beforeLoad: ({ context, location, search }) => {
    if (search.handle && !context.session) {
      throw redirect({
        to: '/entrar',
        search: { redirect: location.href },
        replace: true,
      })
    }
  },
  component: MenosLiosConsentPage,
})

function MenosLiosConsentPage() {
  const { handle } = Route.useSearch()
  const { session } = Route.useRouteContext()
  const [companyId, setCompanyId] = useState(
    session?.companies.length === 1 ? (session.companies[0]?.id ?? '') : '',
  )
  const [password, setPassword] = useState('')
  const google = googleSession(handle)
  const [billingAccess, setBillingAccess] = useState(false)
  const [dayAccess, setDayAccess] = useState(false)
  const [visitWrite, setVisitWrite] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const companies = session?.companies ?? []
  const selectedCompany = companies.find((company) => company.id === companyId)

  const office = !!selectedCompany && ['owner', 'admin'].includes(selectedCompany.role)

  async function submit(decision: 'approve' | 'deny') {
    if (
      busy ||
      (decision === 'approve' && !companies.some((company) => company.id === companyId))
    ) {
      return
    }
    setBusy(true)
    setError('')

    try {
      let renewal: string | undefined
      const headers = new Headers({ 'Content-Type': 'application/json' })
      if (decision === 'approve') {
        const delegated = google ?? (await passwordSession(session?.email ?? '', password))
        setPassword('')
        if (!delegated?.refresh_token || delegated.user.id !== session?.userId) {
          setError(
            google
              ? 'Selecciona en Google la misma cuenta que usas en Menos Líos.'
              : 'Comprueba tu contraseña o continúa con Google.',
          )
          return
        }
        renewal = delegated.refresh_token
        headers.set('Authorization', 'Bearer ' + delegated.access_token)
      }
      const result = await fetch(new URL(consentApiPath, mcpOrigin), {
        method: 'POST',
        credentials: 'include',
        headers,
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          companyId,
          decision,
          handle,
          renewal,
          billingAccess: office && billingAccess,
          dayAccess,
          visitWrite: dayAccess && visitWrite,
        }),
      })
      const data = (await result.json()) as {
        redirectTo?: unknown
        error?: unknown
      }
      if (
        !result.ok ||
        typeof data.redirectTo !== 'string' ||
        !isChatGptCallback(data.redirectTo)
      ) {
        setError(
          data.error === 'company_access_denied'
            ? 'Necesitas acceso a Lía y permisos para las funciones que intentas conectar.'
            : 'No se pudo completar la conexión. Vuelve a iniciarla desde ChatGPT.',
        )
        return
      }
      clearMcpSession()
      window.location.replace(data.redirectTo)
    } catch {
      setError('La conexión no está disponible. Vuelve a iniciarla desde ChatGPT.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="bg-muted/40 text-foreground h-dvh overflow-y-auto overscroll-contain px-3 py-4 sm:py-8">
      <section className="bg-background border-border [&_input]:accent-primary [&_:focus-visible]:outline-primary mx-auto grid w-full max-w-xl grid-cols-1 gap-4 rounded-lg border p-4 text-sm sm:p-6 [&_:focus-visible]:outline-2 [&_:focus-visible]:outline-offset-2 [&_button:enabled]:cursor-pointer">
        <header className="grid gap-1">
          <h1 className="text-xl font-semibold tracking-tight">Conectar Menos Líos con ChatGPT</h1>
          {session && handle && <p className="text-muted-foreground break-all">{session.email}</p>}
        </header>
        {!handle || !session ? (
          <div className="space-y-4">
            <p>Inicia la conexión desde ChatGPT. Este enlace no es válido por sí solo.</p>
            <Link to="/" className="text-primary underline">
              Volver a Menos Líos
            </Link>
          </div>
        ) : (
          <>
            {google && google.user.id === session.userId ? (
              <p>Cuenta verificada con Google.</p>
            ) : (
              <div className="grid gap-3">
                <button
                  type="button"
                  className="border-border hover:bg-muted min-h-11 rounded-md border font-medium"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true)
                    void beginMcpGoogle(handle).catch(() => {
                      setBusy(false)
                      setError('No se pudo abrir Google.')
                    })
                  }}
                >
                  Continuar con Google
                </button>
                {!google && (
                  <label className="grid gap-2">
                    O usa tu contraseña de Menos Líos
                    <input
                      className="border-border min-h-11 min-w-0 rounded-md border px-3 text-base"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </label>
                )}
                {google && (
                  <p role="alert">
                    La cuenta no coincide. Vuelve a Google y elige {session.email}.
                  </p>
                )}
              </div>
            )}
            <label className="flex flex-col gap-2 font-medium">
              Empresa
              <select
                className="border-border bg-background min-h-11 w-full min-w-0 rounded-md border px-3"
                value={companyId}
                disabled={busy || !companies.length}
                onChange={(event) => {
                  setBillingAccess(false)
                  setCompanyId(event.target.value)
                  setDayAccess(false)
                  setVisitWrite(false)
                }}
              >
                <option value="">Selecciona una empresa</option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
            </label>
            {selectedCompany && !office ? (
              <p className="text-muted-foreground text-sm">
                Podrás preparar partes de visitas asignadas a ti o a tu equipo. No se conectarán los
                datos de oficina.
              </p>
            ) : selectedCompany ? (
              <p className="text-muted-foreground text-sm">
                Podrás consultar proyectos y rentabilidades, y crear y modificar clientes y
                presupuestos en borrador. También podrás preparar propuestas de trabajos y partes.
              </p>
            ) : null}
            {selectedCompany && (
              <fieldset className="border-border grid min-w-0 divide-y text-sm" disabled={busy}>
                <legend className="font-semibold">Permisos opcionales de ChatGPT</legend>
                {office && (
                  <label className="hover:bg-muted/60 flex min-h-11 cursor-pointer items-center gap-3 py-2">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={billingAccess}
                      onChange={(e) => setBillingAccess(e.target.checked)}
                    />
                    Consultar trabajos pendientes de facturación, bloqueos e importes de borradores.
                  </label>
                )}
                <label className="hover:bg-muted/60 flex min-h-11 cursor-pointer items-center gap-3 py-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={dayAccess}
                    onChange={(e) => {
                      setDayAccess(e.target.checked)
                      setVisitWrite(false)
                    }}
                  />
                  Ver visitas, clientes, direcciones, horarios, notas y partes abiertos.
                </label>
                {dayAccess && (
                  <label className="hover:bg-muted/60 flex min-h-11 cursor-pointer items-center gap-3 py-2">
                    <input
                      type="checkbox"
                      className="size-4 shrink-0"
                      checked={visitWrite}
                      onChange={(e) => setVisitWrite(e.target.checked)}
                    />
                    Iniciar visitas y añadir texto a partes tras revisar la propuesta.
                  </label>
                )}
              </fieldset>
            )}
            {!companies.length && <p>Tu cuenta no tiene acceso a ninguna empresa.</p>}
            <p className="text-muted-foreground text-xs leading-relaxed">
              ChatGPT solo podrá actuar en la empresa elegida y no enviará documentos. La conexión
              se renueva hasta 90 días. Puedes retirarla en Ajustes → Integraciones.
            </p>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <div className="border-border flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
              <button
                type="button"
                className="hover:bg-muted min-h-11 rounded-md px-4"
                disabled={busy}
                onClick={() => void submit('deny')}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="bg-primary text-primary-foreground min-h-11 rounded-md px-4 font-medium hover:opacity-90 disabled:opacity-50"
                disabled={
                  busy || !companyId || (google ? google.user.id !== session.userId : !password)
                }
                onClick={() => void submit('approve')}
              >
                {busy ? 'Conectando…' : 'Autorizar en ChatGPT'}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
