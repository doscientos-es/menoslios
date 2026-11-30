import { ArrowRight, WarningCircle } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import type { UIMessage } from 'ai'
import type { MouseEvent } from 'react'
import { z } from 'zod'

import { searchRecordsSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

const schema = z.object({
  type: searchRecordsSchema.shape.type,
  matches: z.array(z.object({ id: z.string(), name: z.string() })).max(10),
  error: z.string().optional(),
  truncated: z.boolean().optional(),
})

const copy = {
  clientes: {
    title: 'Clientes encontrados',
    empty: 'No encontré clientes que coincidan.',
    open: 'Abrir cliente',
  },
  presupuestos: {
    title: 'Presupuestos encontrados',
    empty: 'No encontré presupuestos que coincidan.',
    open: 'Abrir presupuesto',
  },
  inventario: {
    title: 'Materiales en inventario',
    empty: 'No encontré materiales que coincidan en el inventario.',
    open: 'Ver en el catálogo',
  },
  catalogo: {
    title: 'Coincidencias en el catálogo',
    empty: 'No encontré coincidencias en el catálogo.',
    open: 'Ver en el catálogo',
  },
}

/** One empty fallback per entity in a turn, and only if no later reply answers it. */
export function emptySearchFallbacks(messages: readonly UIMessage[], busy: boolean) {
  const fallbacks = new Set<string>()
  let answered = busy
  const laterTypes = new Set<keyof typeof copy>()
  for (const message of [...messages].reverse()) {
    if (message.role === 'user') {
      answered = false
      laterTypes.clear()
      continue
    }
    if (message.role !== 'assistant') continue
    for (const part of [...message.parts].reverse()) {
      if (part.type === 'text' && part.text.trim()) answered = true
      if (part.type !== 'tool-buscar' || part.state !== 'output-available') continue
      const parsed = schema.safeParse(part.output)
      if (!parsed.success) continue
      const { type, matches, error } = parsed.data
      if (!answered && !laterTypes.has(type) && !matches.length && !error)
        fallbacks.add(part.toolCallId)
      laterTypes.add(type)
    }
  }
  return fallbacks
}

const rowClass =
  'hover:bg-background focus-visible:ring-ring flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 focus-visible:ring-2 focus-visible:outline-none'

export function ChatSearchResults({
  output,
  showEmpty,
  onOpen,
}: {
  output: unknown
  showEmpty: boolean
  onOpen: () => void
}) {
  const parsed = schema.safeParse(output)
  if (!parsed.success) return <SearchError detail="No se pudieron mostrar los resultados." />
  const { type, matches, error, truncated } = parsed.data
  const labels = copy[type]
  if (error) return <SearchError detail={error} />
  if (!matches.length)
    return showEmpty ? <p className="text-muted-foreground text-sm">{labels.empty}</p> : null

  return (
    <ChatProposal title={labels.title}>
      <ul className="divide-border divide-y">
        {matches.map(({ id, name }) => {
          const caption = (
            <>
              <span className="min-w-0 wrap-anywhere">{name}</span>
              <ArrowRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
            </>
          )
          const shared = {
            'aria-label': `${labels.open}: ${name}`,
            onClick: (event: MouseEvent<HTMLAnchorElement>) => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen()
            },
            className: rowClass,
          }
          return (
            <li key={id}>
              {type === 'clientes' ? (
                <Link {...shared} to="/clientes/$clientId" params={{ clientId: id }}>
                  {caption}
                </Link>
              ) : type === 'presupuestos' ? (
                <Link {...shared} to="/presupuestos/$estimateId" params={{ estimateId: id }}>
                  {caption}
                </Link>
              ) : (
                <Link {...shared} to="/catalogo" search={{ q: name }}>
                  {caption}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      {truncated ? (
        <p className="text-muted-foreground text-xs">
          Mostrando {matches.length}. Añade más detalles para acotar la búsqueda.
        </p>
      ) : null}
    </ChatProposal>
  )
}

function SearchError({ detail }: { detail: string }) {
  return (
    <output className="text-destructive flex items-start gap-2 text-sm">
      <WarningCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong>No se pudo hacer la búsqueda.</strong> {detail}
      </span>
    </output>
  )
}
