import { Focusable, Tooltip } from '@doscientos/ui'
import { CaretRight } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { brand } from '@/shared/lib/brand'

import type { NavTo } from './navigation-model'

export type { NavTo } from './navigation-model'

export type NavItem = { to: NavTo; label: string; icon: ReactNode; mobileLabel?: string }

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase())
      .join('') || '?'
  )
}

export function SidebarLink({ to, label, icon }: NavItem) {
  return (
    <Link
      to={to}
      activeOptions={{ exact: to === '/' }}
      activeProps={{ className: 'sidebar-link--active' }}
      className="sidebar-link text-muted-foreground flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium"
    >
      {icon}
      {label}
    </Link>
  )
}

/** Favorites as an icon-only grid of real links; the label lives in each tooltip. */
export function FavoriteSidebarLinks({ items }: { items: readonly NavItem[] }) {
  if (!items.length) return null
  return (
    <div className="grid grid-cols-4 gap-1.5 px-0.5 pb-1">
      {items.map(({ to, label, icon }) => (
        <Tooltip key={to} label={label}>
          <Focusable>
            <Link
              to={to}
              aria-label={label}
              activeOptions={{ exact: to === '/' }}
              activeProps={{ className: 'sidebar-link--active' }}
              className="sidebar-link bg-muted/60 text-muted-foreground flex h-11 items-center justify-center rounded-xl"
            >
              {icon}
            </Link>
          </Focusable>
        </Tooltip>
      ))}
    </div>
  )
}

export function OtherSidebarLinks({ items }: { items: readonly NavItem[] }) {
  if (!items.length) return null
  return (
    <details className="border-border group border-t pt-2">
      <summary className="sidebar-link text-muted-foreground flex min-h-10 cursor-pointer list-none items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <CaretRight aria-hidden="true" className="size-4 shrink-0 group-open:rotate-90" />
        Otros
      </summary>
      <div className="space-y-1">
        {items.map((item) => (
          <SidebarLink key={item.to} {...item} />
        ))}
      </div>
    </details>
  )
}

export function MobileBrandLink({
  to,
  label,
  name,
  logoUrl,
}: {
  to: NavTo
  label: string
  name: string
  logoUrl?: string | undefined
}) {
  return (
    <Link
      to={to}
      aria-label={label}
      className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 leading-tight"
    >
      <img src={logoUrl || brand.mark} alt="" className="h-7 w-9 shrink-0 object-contain" />
      <span className="truncate text-sm font-semibold tracking-tight">{name}</span>
    </Link>
  )
}
