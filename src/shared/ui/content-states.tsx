import { Button, Skeleton } from '@doscientos/ui'
import { useId, useRef, useState, type ReactNode } from 'react'

export function ContentLoading({
  label,
  layout = 'panel',
}: {
  label: string
  layout?: 'panel' | 'rows' | 'detail'
}) {
  if (layout === 'rows') {
    return (
      <div>
        <output className="sr-only">{label}</output>
        <div aria-hidden="true" className="divide-border border-border divide-y rounded-lg border">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="flex items-center justify-between gap-4 p-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-44 max-w-full" />
                <Skeleton className="h-3 w-24 max-w-full" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    )
  }
  return (
    <div>
      <output className="sr-only">{label}</output>
      <div aria-hidden="true" className="space-y-4">
        {layout === 'detail' ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {[0, 1, 2].map((card) => (
              <Skeleton key={card} className="h-16 rounded-lg" />
            ))}
          </div>
        ) : null}
        <div className="border-border space-y-3 rounded-lg border p-4">
          <Skeleton className="h-4 w-36 max-w-full" />
          <Skeleton className="h-3 w-2/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
    </div>
  )
}

export function ContentError({
  title,
  description = 'Comprueba la conexión y vuelve a intentarlo.',
  onRetry,
  children,
}: {
  title: string
  description?: string
  onRetry: () => Promise<unknown>
  children?: ReactNode
}) {
  const titleId = useId()
  const retrying = useRef(false)
  const [pending, setPending] = useState(false)

  async function retry() {
    if (retrying.current) return
    retrying.current = true
    setPending(true)
    try {
      await onRetry()
    } catch {
      // The query owns the error state. Leave the retry action available.
    } finally {
      retrying.current = false
      setPending(false)
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="border-border space-y-3 rounded-lg border p-4 text-sm"
    >
      <div role="alert" className="space-y-1">
        <p id={titleId} className="font-medium">
          {title}
        </p>
        <p className="text-muted-foreground">{description}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" isPending={pending} onPress={() => void retry()}>
          {pending ? 'Reintentando…' : 'Reintentar'}
        </Button>
        {children}
      </div>
    </section>
  )
}
