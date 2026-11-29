import type { SearchItem } from '../domain/search'

const maxRecentSections = 5
const prefix = 'menoslios:recent-sections:v1:'

export function recentSectionScope(
  session: { tenantId?: string | null; userId?: string; role?: string | null } | null | undefined,
): string | undefined {
  if (!session?.tenantId || !session.userId || !session.role) return
  return JSON.stringify([session.tenantId, session.userId, session.role])
}

function isSection(item: SearchItem) {
  return item.category === 'Navegación' && item.id.startsWith('page:')
}

export function currentSectionId(navigation: SearchItem[], pathname: string) {
  const normalized = pathname !== '/' ? pathname.replace(/\/+$/, '') : pathname
  return navigation.find((item) => isSection(item) && item.target.to === normalized)?.id
}

export function readRecentSectionIds(scope?: string): string[] {
  if (!scope) return []
  try {
    const raw = sessionStorage.getItem(prefix + scope)
    if (!raw || raw.length > 1024) return []
    const ids: unknown = JSON.parse(raw)
    if (!Array.isArray(ids)) return []
    return [...new Set(ids.filter((id): id is string => isSectionId(id)))].slice(
      0,
      maxRecentSections,
    )
  } catch {
    return []
  }
}

export function rememberSection(scope: string | undefined, id: string | undefined) {
  if (!scope || !isSectionId(id)) return
  try {
    const previous = readRecentSectionIds(scope)
    const ids = [id, ...previous.filter((item) => item !== id)]
    sessionStorage.setItem(prefix + scope, JSON.stringify(ids.slice(0, maxRecentSections)))
  } catch {
    // Private mode or blocked storage must not affect navigation.
  }
}

function isSectionId(id: unknown): id is string {
  return typeof id === 'string' && /^page:[a-z/-]{1,60}$/.test(id)
}

export function prioritizeRecentSections(items: SearchItem[], storedIds: string[]) {
  const allowed = new Map(items.filter(isSection).map((item) => [item.id, item]))
  const recent = storedIds.flatMap((id) => {
    const item = allowed.get(id)
    return item ? [item] : []
  })
  const recentIds = new Set(recent.map((item) => item.id))
  return {
    items: [...recent, ...items.filter((item) => !recentIds.has(item.id))],
    recentIds,
  }
}
