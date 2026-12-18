import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type ChromeTargets = { heading: HTMLElement | null; tabs: HTMLElement | null }

export const WorkspaceChromeContext = createContext<ChromeTargets | null>(null)

/** Render page-owned controls in the shell, or in place when there is no shell. */
function ChromeSlot({ target, children }: { target: HTMLElement | null; children: ReactNode }) {
  return target ? createPortal(children, target) : children
}

export function WorkspacePageHeading({
  title,
  actions,
  breadcrumb,
}: {
  title: ReactNode
  actions?: ReactNode
  breadcrumb?: ReactNode
}) {
  const chrome = useContext(WorkspaceChromeContext)
  return (
    <ChromeSlot target={chrome?.heading ?? null}>
      {breadcrumb}
      <div className="workspace-page-heading">
        <h1>{title}</h1>
        {actions ? <div className="workspace-page-heading__actions">{actions}</div> : null}
      </div>
    </ChromeSlot>
  )
}

export function WorkspacePageTabs({ children }: { children: ReactNode }) {
  const chrome = useContext(WorkspaceChromeContext)
  const strip = useRef<HTMLDivElement>(null)

  // Deep links can open a tab beyond the right edge. Move only this strip,
  // without changing the page's restored scroll position or keyboard focus.
  useEffect(() => {
    const container = strip.current
    if (!container) return
    function revealActiveTab() {
      if (!container || container.scrollWidth <= container.clientWidth) return
      const active = container.querySelector(
        '[role="tab"][aria-selected="true"], nav a[aria-current], .workspace-view-switcher button[aria-pressed="true"]',
      )
      if (!active) return
      const viewport = container.getBoundingClientRect()
      const tab = active.getBoundingClientRect()
      if (tab.left < viewport.left || tab.right > viewport.right) {
        container.scrollLeft += tab.left - viewport.left - (viewport.width - tab.width) / 2
      }
    }
    revealActiveTab()
    const observer = new MutationObserver(revealActiveTab)
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-selected', 'aria-current', 'aria-pressed'],
    })
    window.addEventListener('resize', revealActiveTab)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', revealActiveTab)
    }
  }, [chrome?.tabs])

  return (
    <ChromeSlot target={chrome?.tabs ?? null}>
      <div ref={strip} className="workspace-section-tabs">
        {children}
      </div>
    </ChromeSlot>
  )
}

export function WorkspaceBreadcrumb({
  label,
  current,
  children,
}: {
  label: string
  current: ReactNode
  children: ReactNode
}) {
  return (
    <nav
      aria-label={label}
      className="text-muted-foreground flex min-w-0 items-center gap-2 text-xs [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_a]:underline-offset-4 md:[&_a]:min-h-7 [&_a:hover]:underline"
    >
      {children}
      <span aria-hidden="true">/</span>
      <span aria-current="page" className="truncate">
        {current}
      </span>
    </nav>
  )
}
