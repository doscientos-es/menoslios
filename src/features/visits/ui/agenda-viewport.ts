import { useSyncExternalStore } from 'react'

const officeWideViewport = '(min-width: 48rem)'

function subscribe(listener: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const media = window.matchMedia(officeWideViewport)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

function desktopSnapshot() {
  return (
    typeof window === 'undefined' ||
    !window.matchMedia ||
    window.matchMedia(officeWideViewport).matches
  )
}

export function useWidePlanningViewport() {
  return useSyncExternalStore(subscribe, desktopSnapshot, () => true)
}
