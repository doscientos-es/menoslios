import {
  Button,
  DataViewState,
  DataViewStateActions,
  DataViewStateDescription,
  DataViewStateTitle,
  ErrorState,
  ErrorStateActions,
  ErrorStateDescription,
  ErrorStateIcon,
  ErrorStateTitle,
  Skeleton,
  Spinner,
} from '@doscientos/ui'
import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { describePageFailure, isAppAssetLoadFailure } from '@/shared/lib/app-error-feedback'
import { tryPageUpdate } from '@/shared/lib/page-update-recovery'
import { browserOnline, useBrowserOnline } from '@/shared/lib/use-browser-online'
import { getSaveStatus } from '@/shared/store/store'

/** Shown while a page is loading: mimics the layout (title, 4 cards, 2 panels) so nothing jumps. */
export function PageLoading({ layout = 'content' }: { layout?: 'content' | 'workspace' } = {}) {
  return (
    <div
      className={
        layout === 'workspace'
          ? 'mx-auto max-w-6xl min-w-0 space-y-5 px-4 py-6 sm:space-y-6 sm:px-8'
          : 'min-w-0 space-y-5 sm:space-y-6'
      }
    >
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Spinner aria-hidden="true" size="sm" />
        <output>Preparando tu espacio…</output>
      </div>
      <div className="space-y-2" aria-hidden="true">
        <Skeleton className="h-7 w-40 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-16 rounded-xl sm:h-20" />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-5" aria-hidden="true">
        <Skeleton className="h-44 rounded-xl sm:h-64 lg:col-span-3" />
        <Skeleton className="hidden h-64 rounded-xl sm:block lg:col-span-2" />
      </div>
    </div>
  )
}

/** Friendly error for a whole page. Explains what to do in plain words. */
export function PageError({ error }: { error: unknown }) {
  const router = useRouter()
  const retrying = useRef(false)
  const [pending, setPending] = useState(false)
  const offline = !useBrowserOnline()
  const feedback = describePageFailure(error, offline)
  const [checked, setChecked] = useState<{ error: unknown } | null>(null)
  const build =
    typeof document === 'undefined'
      ? null
      : document.querySelector<HTMLMetaElement>('meta[name="menoslios-build"]')?.content
  const canCheck = !!build && !offline && isAppAssetLoadFailure(error)
  const checking = canCheck && checked?.error !== error

  useEffect(() => {
    if (!checking) return
    const controller = new AbortController()
    let waitForNavigation: number | undefined
    const finish = () => {
      if (!controller.signal.aborted) setChecked({ error })
    }
    void tryPageUpdate({
      build,
      signal: controller.signal,
      canReload: () => browserOnline() && getSaveStatus().state === 'saved',
      loadLatest: async (signal) => {
        const response = await fetch('/build-version.json', {
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
        })
        if (!response.ok || !response.headers.get('content-type')?.includes('application/json'))
          return null
        const payload = (await response.json()) as { version?: unknown } | null
        return payload?.version
      },
      claim: (key) => {
        if (sessionStorage.getItem(key)) return false
        sessionStorage.setItem(key, '1')
        return true
      },
      reload: () => window.location.reload(),
    }).then((started) => {
      if (controller.signal.aborted) return
      if (started) waitForNavigation = window.setTimeout(finish, 2500)
      else finish()
    })
    return () => {
      controller.abort()
      window.clearTimeout(waitForNavigation)
    }
  }, [build, checking, error])

  async function retry() {
    if ('reload' in feedback) {
      window.location.reload()
      return
    }
    if (retrying.current) return
    retrying.current = true
    setPending(true)
    try {
      await router.invalidate()
    } finally {
      retrying.current = false
      setPending(false)
    }
  }

  if (checking) {
    return (
      <div className="text-muted-foreground mx-auto mt-8 flex max-w-lg items-center justify-center gap-2 px-4 py-10 text-sm">
        <Spinner aria-hidden="true" size="sm" />
        <output>Comprobando si hay una versión nueva…</output>
      </div>
    )
  }

  return (
    <ErrorState className="mx-auto mt-8 max-w-lg py-10">
      <ErrorStateIcon className="size-8" />
      <ErrorStateTitle>{feedback.title}</ErrorStateTitle>
      <ErrorStateDescription>{feedback.description}</ErrorStateDescription>
      <ErrorStateActions>
        <Button isDisabled={pending} onPress={() => void retry().catch(() => undefined)}>
          {pending ? 'Reintentando…' : 'reload' in feedback ? 'Recargar página' : 'Reintentar'}
        </Button>
        <Button variant="outline" onPress={() => window.location.assign('/')}>
          Ir al inicio
        </Button>
      </ErrorStateActions>
    </ErrorState>
  )
}

/** Empty list: big icon, plain explanation and one clear next step (a button). */
export function EmptyPanel({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <DataViewState className="border-dashed px-4 py-8 sm:py-10">
      <span
        aria-hidden="true"
        className="bg-secondary text-muted-foreground flex size-12 items-center justify-center rounded-full [&>svg]:size-6"
      >
        {icon}
      </span>
      <DataViewStateTitle>{title}</DataViewStateTitle>
      {description ? (
        <DataViewStateDescription className="max-w-sm">{description}</DataViewStateDescription>
      ) : null}
      {children ? <DataViewStateActions>{children}</DataViewStateActions> : null}
    </DataViewState>
  )
}

/** Friendly "not found" for pages and for records (e.g. a deleted estimate). */
export function PageNotFound({
  title = 'No encontramos esta página',
  description = 'Puede que el enlace sea antiguo o que se haya borrado.',
  backTo = '/',
  backLabel = 'Volver al inicio',
}: {
  title?: string
  description?: string
  backTo?: '/' | '/presupuestos' | '/clientes' | '/facturas' | '/trabajos'
  backLabel?: string
}) {
  return (
    <DataViewState className="mx-auto mt-8 max-w-lg py-10">
      <DataViewStateTitle>{title}</DataViewStateTitle>
      <DataViewStateDescription>{description}</DataViewStateDescription>
      <DataViewStateActions>
        <Link
          to={backTo}
          className="text-primary text-sm font-medium underline-offset-4 hover:underline"
        >
          {backLabel}
        </Link>
      </DataViewStateActions>
    </DataViewState>
  )
}
