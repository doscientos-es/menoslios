import { Badge, Button } from '@doscientos/ui'
import { useState, useSyncExternalStore } from 'react'

export type ProductUpdate = {
  id: string
  date: string
  category: 'feature' | 'improvement' | 'fix'
  title: string
  description: string
  image?: { src: string; alt: string }
}

const messages = {
  es: {
    heading: 'Novedades',
    description: 'Descubre las nuevas funciones y mejoras que hemos incorporado.',
    feature: 'Nueva funcionalidad',
    improvement: 'Mejora',
    fix: 'Corrección',
    empty: 'Pronto compartiremos novedades.',
    history: 'Historial de novedades',
    more: 'Ver más novedades',
    mark: 'Marcar todas como leídas',
    unread: 'Novedades sin leer',
  },
  ca: {
    heading: 'Novetats',
    description: 'Descobreix les noves funcionalitats i millores que hem incorporat.',
    feature: 'Nova funcionalitat',
    improvement: 'Millora',
    fix: 'Correcció',
    empty: 'Aviat compartirem novetats.',
    history: 'Historial de novetats',
    more: 'Mostra més novetats',
    mark: 'Marca-les totes com a llegides',
    unread: 'Novetats pendents de llegir',
  },
} as const

const eventName = 'doscientos:updates-read'

function subscribe(callback: () => void) {
  window.addEventListener('storage', callback)
  window.addEventListener(eventName, callback)
  return () => {
    window.removeEventListener('storage', callback)
    window.removeEventListener(eventName, callback)
  }
}

function getRead(key: string) {
  try {
    return window.localStorage.getItem(key) ?? '[]'
  } catch {
    return '[]'
  }
}

/** Only non-sensitive entry IDs, isolated per product and stable user ID. */
export function useProductUpdatesRead(
  entries: readonly ProductUpdate[],
  scope: string,
  viewerId: string | null,
) {
  const key = `doscientos:updates:${scope}:${viewerId ?? 'anonymous'}`
  const snapshot = useSyncExternalStore(
    subscribe,
    () => getRead(key),
    () => '[]',
  )
  const [temporary, setTemporary] = useState<{ key: string; ids: string[] } | null>(null)
  let ids: unknown
  try {
    ids = JSON.parse(snapshot)
  } catch {
    ids = []
  }
  const read = new Set(
    Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [],
  )
  if (temporary?.key === key) temporary.ids.forEach((id) => read.add(id))
  const unread = viewerId ? entries.filter((entry) => !read.has(entry.id)).length : 0
  function markAll() {
    if (!viewerId) return
    const next = entries.map((entry) => entry.id)
    setTemporary({ key, ids: next })
    try {
      window.localStorage.setItem(key, JSON.stringify(next))
      window.dispatchEvent(new Event(eventName))
    } catch {
      // The current view still works when storage is disabled.
    }
  }
  return { unread, markAll }
}

export function ProductUpdatesFeed({
  entries,
  language = 'es',
  scope,
  viewerId,
}: {
  entries: readonly ProductUpdate[]
  language?: 'es' | 'ca'
  scope: string
  viewerId: string | null
}) {
  const copy = messages[language]
  const [limit, setLimit] = useState(10)
  const { unread, markAll } = useProductUpdatesRead(entries, scope, viewerId)
  const date = new Intl.DateTimeFormat(language === 'ca' ? 'ca-ES' : 'es-ES', {
    dateStyle: 'long',
    timeZone: 'UTC',
  })
  const ordered = [...entries].sort((a, b) => b.date.localeCompare(a.date))

  return (
    <section className="mx-auto max-w-3xl space-y-6" aria-label={copy.heading}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{copy.heading}</h1>
          <p className="text-muted-foreground text-sm">{copy.description}</p>
        </div>
        {unread > 0 ? (
          <Button variant="outline" size="sm" onPress={markAll}>
            {copy.mark}
          </Button>
        ) : null}
      </header>
      {ordered.length ? (
        <ol className="space-y-4" aria-label={copy.history}>
          {ordered.slice(0, limit).map((entry) => (
            <li key={entry.id}>
              <article className="bg-card border-border space-y-3 rounded-xl border p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="secondary">{copy[entry.category]}</Badge>
                  <time className="text-muted-foreground text-xs" dateTime={entry.date}>
                    {date.format(new Date(`${entry.date}T00:00:00Z`))}
                  </time>
                </div>
                <h2 className="text-lg font-semibold tracking-tight">{entry.title}</h2>
                <p className="text-muted-foreground text-sm leading-relaxed whitespace-pre-line">
                  {entry.description}
                </p>
                {entry.image ? (
                  <img
                    src={entry.image.src}
                    alt={entry.image.alt}
                    loading="lazy"
                    decoding="async"
                    className="border-border h-auto max-w-full rounded-lg border"
                  />
                ) : null}
              </article>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground border-border rounded-lg border p-6 text-sm">
          {copy.empty}
        </p>
      )}
      {limit < ordered.length ? (
        <Button variant="outline" onPress={() => setLimit((value) => value + 10)}>
          {copy.more}
        </Button>
      ) : null}
    </section>
  )
}
