import { useEffect, useRef } from 'react'

/**
 * Window behaviour of the assistant panel: focus on open, Escape and outside click close the
 * options menu before the panel, and on phones the panel follows the visual viewport so the
 * keyboard never covers the composer.
 */
export function useChatPanelBehavior({
  open,
  mobile,
  onOpenChange,
}: {
  open: boolean
  mobile: boolean
  onOpenChange: (open: boolean, restoreFocus?: boolean) => void
}) {
  const panelRef = useRef<HTMLElement>(null)
  const optionsRef = useRef<HTMLDetailsElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (open) titleRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open || !panelRef.current) return
    const dismissOptions = (event: PointerEvent) => {
      const options = optionsRef.current
      if (options?.open && event.target instanceof Node && !options.contains(event.target))
        options.open = false
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (!panelRef.current?.contains(document.activeElement)) return
      event.preventDefault()
      const options = optionsRef.current
      if (options?.open) {
        options.open = false
        options.querySelector('summary')?.focus()
      } else onOpenChange(false)
    }
    document.addEventListener('pointerdown', dismissOptions)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', dismissOptions)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [onOpenChange, open])

  useEffect(() => {
    if (!mobile || !open) return
    const panel = panelRef.current
    const viewport = window.visualViewport
    if (!panel || !viewport) return
    const update = () => {
      panel.style.setProperty('--ai-chat-viewport-height', `${viewport.height}px`)
      panel.style.setProperty('--ai-chat-viewport-top', `${viewport.offsetTop}px`)
    }
    update()
    viewport.addEventListener('resize', update)
    viewport.addEventListener('scroll', update)
    return () => {
      viewport.removeEventListener('resize', update)
      viewport.removeEventListener('scroll', update)
      panel.style.removeProperty('--ai-chat-viewport-height')
      panel.style.removeProperty('--ai-chat-viewport-top')
    }
  }, [mobile, open])

  return { panelRef, optionsRef, titleRef }
}
