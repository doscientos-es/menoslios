import { toast } from '@doscientos/ui'

import { estimateReminderLink } from '../domain/estimate-reminder'

function getShareUrl(token: string): string | null {
  if (typeof window === 'undefined') return null
  try {
    return estimateReminderLink(window.location.origin, token)
  } catch {
    return null
  }
}

export function canShareEstimate(token: string): boolean {
  const url = getShareUrl(token)
  return Boolean(
    url &&
      typeof navigator.share === 'function' &&
      (typeof navigator.canShare !== 'function' || navigator.canShare({ url })),
  )
}

export function shareEstimate(token: string | undefined, estimateNumber: string) {
  const url = token && getShareUrl(token)
  if (!url || typeof navigator.share !== 'function') return
  // Invoke directly in the menu's gesture; no publishing, metadata fetch or send tracking.
  void navigator.share({ title: `Presupuesto ${estimateNumber}`, url }).catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'AbortError') return
    toast.error('No se pudo compartir', { description: 'Puedes usar «Copiar enlace del cliente».' })
  })
}
