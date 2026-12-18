import {
  ArrowRight,
  EnvelopeSimple,
  Package,
  Phone,
  Plus,
  User,
  WarningCircle,
} from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import type { UIMessage } from 'ai'
import { useId, type MouseEvent } from 'react'
import { z } from 'zod'

import type { Client } from '@/shared/domain/types'

import { searchRecordsSchema } from '../domain/chat-tools'
import { ChatProposal } from './chat-presentation'

const schema = z.object({
  type: searchRecordsSchema.shape.type,
  matches: z.array(z.object({ id: z.string(), name: z.string() })).max(10),
  error: z.string().optional(),
  truncated: z.boolean().optional(),
})

const copy = {
  trabajos: {
    title: 'Trabajos encontrados',
    empty: 'No encontré trabajos que coincidan.',
    open: 'Abrir trabajo',
  },
  proyectos: {
    title: 'Proyectos encontrados',
    empty: 'No encontré proyectos que coincidan.',
    open: 'Abrir proyecto',
  },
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

/** Only an unfiltered, successful inventory search can establish that it is empty. */
export function emptyInventorySearches(messages: readonly UIMessage[], busy: boolean) {
  const empty = new Set<string>()
  let pending = busy
  let laterInventorySearch = false
  for (const message of [...messages].reverse()) {
    if (message.role === 'user') {
      pending = false
      laterInventorySearch = false
      continue
    }
    if (message.role !== 'assistant') continue
    for (const part of [...message.parts].reverse()) {
      if (part.type !== 'tool-buscar') continue
      const input = searchRecordsSchema.safeParse(part.input)
      if (!input.success || input.data.type !== 'inventario') continue
      if (!pending && !laterInventorySearch && part.state === 'output-available') {
        const output = schema.safeParse(part.output)
        if (
          output.success &&
          output.data.type === 'inventario' &&
          !output.data.error &&
          !output.data.matches.length &&
          !input.data.query &&
          !input.data.recordId
        )
          empty.add(part.toolCallId)
      }
      laterInventorySearch = true
    }
  }
  return empty
}

const rowClass =
  'hover:bg-background focus-visible:ring-ring flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5 focus-visible:ring-2 focus-visible:outline-none'

export function ChatSearchResults({
  output,
  showEmpty,
  showEmptyInventory,
  canCreateCatalog,
  clients,
  tenantId,
  onOpen,
}: {
  output: unknown
  showEmpty: boolean
  showEmptyInventory: boolean
  canCreateCatalog: boolean
  clients: readonly Client[]
  tenantId: string
  onOpen: () => void
}) {
  const parsed = schema.safeParse(output)
  if (!parsed.success) return <SearchError detail="No se pudieron mostrar los resultados." />
  const { type, matches, error, truncated } = parsed.data
  const labels = copy[type]
  if (error) return <SearchError detail={error} />
  if (!matches.length && type === 'inventario' && showEmptyInventory) {
    return (
      <section className="border-border bg-card rounded-xl border p-4 text-sm">
        <span className="bg-primary/10 text-primary mb-3 flex size-10 items-center justify-center rounded-xl">
          <Package aria-hidden="true" className="size-5" />
        </span>
        <h3 className="font-semibold">
          {showEmpty ? 'Aún no hay materiales en tu inventario' : 'Empieza tu inventario'}
        </h3>
        <p className="text-muted-foreground mt-1 leading-relaxed">
          Añade materiales al catálogo y después configura su stock para llevar el control.
        </p>
        {canCreateCatalog ? (
          <Link
            to="/catalogo"
            search={{ nuevo: 'material' }}
            onClick={(event) => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen()
            }}
            className="bg-primary text-primary-foreground focus-visible:ring-ring mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg px-3 font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            <Plus aria-hidden="true" className="size-4" /> Añadir material
          </Link>
        ) : null}
      </section>
    )
  }
  if (!matches.length)
    return showEmpty ? <p className="text-muted-foreground text-sm">{labels.empty}</p> : null

  const handleOpen = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onOpen()
  }
  const limitNotice = truncated ? (
    <p className="text-muted-foreground text-xs">
      Mostrando {matches.length}. Añade más detalles para acotar la búsqueda.
    </p>
  ) : null

  if (type === 'clientes') {
    return (
      <section className="min-w-0 space-y-2 text-sm">
        <h3 className="text-sm font-semibold">{labels.title}</h3>
        <ul className="space-y-2">
          {matches.map(({ id, name }) => (
            <li key={id}>
              <ClientSearchCard
                id={id}
                name={name}
                client={clients.find(
                  (client) =>
                    client.id === id && client.tenantId === tenantId && !client.archivedAt,
                )}
                onOpen={handleOpen}
              />
            </li>
          ))}
        </ul>
        {limitNotice}
      </section>
    )
  }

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
            onClick: handleOpen,
            className: rowClass,
          }
          return (
            <li key={id}>
              {type === 'trabajos' ? (
                <Link {...shared} to="/trabajos/$workOrderId" params={{ workOrderId: id }}>
                  {caption}
                </Link>
              ) : type === 'proyectos' ? (
                <Link {...shared} to="/proyectos/$estimateId" params={{ estimateId: id }}>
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
      {limitNotice}
    </ChatProposal>
  )
}

function ClientSearchCard({
  id,
  name,
  client,
  onOpen,
}: {
  id: string
  name: string
  client: Client | undefined
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const detailsId = useId()
  const email = client?.email.trim()
  const phone = client?.phone.trim()
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toLocaleUpperCase('es')

  return (
    <Link
      to="/clientes/$clientId"
      params={{ clientId: id }}
      onClick={onOpen}
      aria-label={`${copy.clientes.open}: ${name}`}
      aria-describedby={email || phone ? detailsId : undefined}
      className="border-border bg-background hover:bg-muted/50 hover:border-primary/30 focus-visible:ring-ring flex min-h-12 min-w-0 items-center gap-2.5 rounded-xl border p-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      <span
        aria-hidden="true"
        className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
      >
        {initials || <User className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block leading-snug font-semibold wrap-anywhere">{name}</span>
        {email || phone ? (
          <span id={detailsId} className="text-muted-foreground mt-1 block space-y-0.5 text-xs">
            {email ? (
              <span className="flex items-start gap-1.5">
                <EnvelopeSimple aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                <span className="min-w-0 wrap-anywhere">{email}</span>
              </span>
            ) : null}
            {phone ? (
              <span className="flex items-start gap-1.5">
                <Phone aria-hidden="true" className="mt-0.5 size-3 shrink-0" />
                <span className="min-w-0 wrap-anywhere">{phone}</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      <ArrowRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
    </Link>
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
