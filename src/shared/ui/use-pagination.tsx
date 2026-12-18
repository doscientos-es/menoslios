import { Pagination, SelectField } from '@doscientos/ui'
import { useCallback, useState } from 'react'

/**
 * Client-side pagination. `resetKey` should change whenever the filters change so the
 * table goes back to the first page instead of showing an empty one.
 */
export function usePagination<T>(
  items: T[],
  resetKey: string,
  initialPageSize = 10,
  initialPage = 1,
) {
  const [state, setState] = useState({
    page: initialPage,
    key: resetKey,
    pageSize: initialPageSize,
  })
  const requested = state.key === resetKey ? state.page : 1
  const pageSize = state.pageSize
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize))
  const page = Math.min(requested, pageCount)
  const start = (page - 1) * pageSize

  return {
    page,
    pageCount,
    total: items.length,
    pageItems: items.slice(start, start + pageSize),
    setPage: (next: number) => setState((current) => ({ ...current, page: next, key: resetKey })),
    setPageSize: (next: number) => setState({ page: 1, key: resetKey, pageSize: next }),
    pageSize,
    from: items.length === 0 ? 0 : start + 1,
    to: Math.min(start + pageSize, items.length),
  }
}

/** Pagination controller for rows that have already been fetched from the server. */
export function useServerPagination(resetKey: string, initialPageSize = 10) {
  const [state, setState] = useState({
    page: 1,
    key: resetKey,
    pageSize: initialPageSize,
    total: 0,
  })
  const requested = state.key === resetKey ? state.page : 1
  const pageSize = state.pageSize
  const total = state.key === resetKey ? state.total : 0
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(requested, pageCount)
  const start = total === 0 ? 0 : (page - 1) * pageSize
  const setTotal = useCallback(
    (next: number) => setState((current) => serverPaginationWithTotal(current, resetKey, next)),
    [resetKey],
  )

  return {
    page,
    pageCount,
    total,
    pageItems: [] as never[],
    setPage: (next: number) => setState((current) => ({ ...current, page: next, key: resetKey })),
    setPageSize: (next: number) =>
      setState((current) => ({ ...current, page: 1, key: resetKey, pageSize: next })),
    setTotal,
    pageSize,
    from: total === 0 ? 0 : start + 1,
    to: Math.min(start + pageSize, total),
  }
}

export function serverPaginationWithTotal(
  state: { page: number; key: string; pageSize: number; total: number },
  resetKey: string,
  total: number,
) {
  const normalizedTotal = Math.max(0, Math.floor(total))
  if (state.key !== resetKey) return { ...state, page: 1, key: resetKey, total: normalizedTotal }
  const pageCount = Math.max(1, Math.ceil(normalizedTotal / state.pageSize))
  return {
    ...state,
    page: Math.min(state.page, pageCount),
    total: normalizedTotal,
  }
}

const pageSizes = [10, 25, 50].map((size) => ({ size }))

type Controller = ReturnType<typeof usePagination>

/** Footer under a table: "1–10 de 34" plus page buttons (hidden when there is one page). */
export function TablePagination({ controller, noun }: { controller: Controller; noun: string }) {
  const { page, pageCount, setPage, setPageSize, pageSize, from, to, total } = controller
  if (total === 0) return null
  return (
    <div className="border-border/70 -mt-2 flex flex-wrap items-center justify-between gap-3 border-t px-1 pt-3">
      <div className="flex items-center gap-2">
        <p className="text-muted-foreground text-sm tabular-nums">
          {from}–{to} de {total} {noun}
        </p>
        <span className="text-muted-foreground text-xs">·</span>
        <SelectField
          aria-label="Filas por página"
          className="w-[4.5rem]"
          items={pageSizes}
          getItemKey={(item) => item.size}
          getItemLabel={(item) => String(item.size)}
          value={pageSize}
          onChange={(key) => {
            if (typeof key === 'number') setPageSize(key)
          }}
        />
        <span className="text-muted-foreground text-xs">por página</span>
      </div>
      <Pagination
        className="w-full"
        page={page}
        pageCount={pageCount}
        onPageChange={setPage}
        ariaLabel={`Paginación de ${noun}`}
      />
    </div>
  )
}
