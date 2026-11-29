import { Button } from '@doscientos/ui'
import { CopyIcon } from '@phosphor-icons/react'
import { useRef, useState } from 'react'

import { VisitMapsAction } from '@/shared/ui/contact-actions'

type CentreAddress = {
  name: string
  address?: string | null
  postal_code?: string | null
  city?: string | null
  latitude?: number | null
  longitude?: number | null
}

export function ClientCentreAddress({ location }: { location: CentreAddress }) {
  const street = location.address?.trim()
  const city = location.city?.trim()
  const postalCode = location.postal_code?.trim()
  const address = street ? [street, postalCode, city].filter(Boolean).join(', ') : ''
  const [status, setStatus] = useState<'idle' | 'copying' | 'copied' | 'failed'>('idle')
  const copying = useRef(false)

  async function copyAddress() {
    if (!address || copying.current) return
    copying.current = true
    setStatus('copying')
    try {
      await navigator.clipboard.writeText(address)
      setStatus('copied')
    } catch {
      setStatus('failed')
    } finally {
      copying.current = false
    }
  }

  return (
    <div className="min-w-0 space-y-2">
      <p className="text-muted-foreground text-sm wrap-break-word">
        {street || 'Sin dirección postal'}
        {city ? ` · ${city}` : ''}
        {postalCode ? ` · ${postalCode}` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 [&_a]:min-h-11">
          <VisitMapsAction
            showAddress={false}
            address={address}
            coordinates={{ latitude: location.latitude, longitude: location.longitude }}
            label={`Cómo llegar al centro ${location.name} en Google Maps`}
          />
        </div>
        {street ? (
          <Button
            variant="outline"
            size="sm"
            className="min-h-11"
            aria-label={`Copiar dirección de ${location.name}`}
            isDisabled={status === 'copying'}
            onPress={() => void copyAddress()}
          >
            <CopyIcon aria-hidden="true" />
            Copiar dirección
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" aria-atomic="true" className="text-sm">
        {status === 'copied' ? <p className="text-muted-foreground">Dirección copiada.</p> : null}
        {status === 'failed' ? (
          <p className="text-destructive">
            No se pudo copiar. Selecciona la dirección para copiarla manualmente.
          </p>
        ) : null}
      </div>
    </div>
  )
}
