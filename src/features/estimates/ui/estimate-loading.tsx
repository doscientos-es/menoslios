import { Skeleton } from '@doscientos/ui'

/** Pending editor route: fills only the workspace outlet. */
export function EstimateEditorLoading() {
  return (
    <div className="space-y-5">
      <output className="sr-only">Cargando presupuesto…</output>
      <div aria-hidden="true" className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-9 w-28" />
        </div>
        <div className="border-border space-y-4 rounded-xl border p-4 sm:p-5">
          <Skeleton className="h-5 w-32" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        </div>
        <div className="border-border space-y-4 rounded-xl border p-4 sm:p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  )
}

/** The list already renders its own heading and filters. */
export function EstimateRowsLoading() {
  return (
    <div>
      <output className="sr-only">Cargando presupuestos…</output>
      <div aria-hidden="true" className="space-y-2">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="border-border flex items-center gap-4 rounded-lg border p-3">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3 w-24 max-w-full" />
            </div>
            <Skeleton className="h-5 w-16 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  )
}
