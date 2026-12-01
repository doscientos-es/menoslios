import { Button } from '@doscientos/ui'
import { CopySimple, MapPinIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'

import { contactWhatsappLink, visitMapsLink } from '@/shared/lib/contact-links'

export function ClientContactAction({
  value,
  href,
  openLabel,
  copyLabel,
  copyAriaLabel,
  helper,
}: {
  value: string
  href?: string | null
  openLabel: string
  copyLabel: string
  copyAriaLabel: string
  helper: string
}) {
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle')
  const copying = useRef(false)

  async function copyContact() {
    if (copying.current) return
    copying.current = true
    setStatus('copying')
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(value)
      setStatus('copied')
    } catch {
      setStatus('failed')
    } finally {
      copying.current = false
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {href ? (
          <a
            href={href}
            className="text-primary focus-visible:ring-ring inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium focus-visible:ring-2"
          >
            {openLabel}
          </a>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          aria-label={copyAriaLabel}
          isDisabled={status === 'copying'}
          onPress={() => void copyContact()}
        >
          <CopySimple aria-hidden="true" />
          {copyLabel}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">{helper}</p>
      <div aria-live="polite" aria-atomic="true" className="text-xs">
        {status === 'copied' ? <p className="text-muted-foreground">Dato copiado.</p> : null}
        {status === 'failed' ? (
          <p className="text-destructive">No se pudo copiar. Selecciona el dato para copiarlo.</p>
        ) : null}
      </div>
    </div>
  )
}

export function VisitMapsAction({
  address,
  label,
  showAddress = true,
  coordinates,
  addressMayBeIncomplete = false,
}: {
  address: string | null | undefined
  label: string
  showAddress?: boolean
  coordinates?: { latitude: number | null | undefined; longitude: number | null | undefined }
  addressMayBeIncomplete?: boolean
}) {
  const href = visitMapsLink(address, coordinates)
  if (!href) return <p className="text-muted-foreground text-sm">Sin dirección de visita.</p>
  return (
    <div className="space-y-1 text-sm">
      {showAddress ? (
        <p className="text-muted-foreground">{address || 'Sin dirección de visita.'}</p>
      ) : null}
      {addressMayBeIncomplete ? (
        <p className="text-muted-foreground">
          La dirección puede estar incompleta. Comprueba la localidad y el destino en Google Maps.
        </p>
      ) : null}
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className="text-primary inline-flex min-h-10 items-center gap-1 font-medium underline"
      >
        <MapPinIcon aria-hidden="true" />
        Cómo llegar en Google Maps
      </a>
    </div>
  )
}

export function ClientWhatsappAction({
  phone,
  label,
}: {
  phone: string | null | undefined
  label: string
}) {
  const href = contactWhatsappLink(phone)
  if (!href) {
    return (
      <p className="text-muted-foreground text-sm">
        {phone?.trim()
          ? 'WhatsApp no disponible: revisa el teléfono e incluye el prefijo internacional.'
          : 'WhatsApp no disponible: sin teléfono.'}
      </p>
    )
  }
  return (
    <div className="text-sm">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className="text-primary inline-flex min-h-10 items-center font-medium underline"
      >
        Abrir WhatsApp
      </a>
      <p className="text-muted-foreground">
        Podrás revisar y editar el mensaje en WhatsApp antes de enviarlo.
      </p>
    </div>
  )
}
