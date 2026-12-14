import { Button, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@doscientos/ui'
import { CaretDown, EnvelopeSimple, ShareNetwork, WhatsappLogo } from '@phosphor-icons/react'
import { useNavigate } from '@tanstack/react-router'

import { validateEstimateSearch } from '../domain/estimate-navigation'
import { canShareEstimate, shareEstimate } from './estimate-native-share'

export function EstimateSendMenu({
  estimateId,
  estimateNumber,
  hasEmail,
  onSendWhatsapp,
  shareToken,
}: {
  estimateId: string
  estimateNumber: string
  hasEmail: boolean
  onSendWhatsapp?: (() => Promise<void>) | undefined
  shareToken?: string | undefined
}) {
  const navigate = useNavigate()
  const share = shareToken && canShareEstimate(shareToken)
  if (!hasEmail && !onSendWhatsapp && !share) return null

  return (
    <DropdownMenuTrigger>
      <Button type="button" variant="outline" className="min-h-11 shrink-0 sm:min-h-10">
        Enviar
        <CaretDown aria-hidden="true" className="size-3.5" />
      </Button>
      <DropdownMenuContent
        aria-label="Canales de envío"
        placement="bottom end"
        className="max-w-[calc(100vw-2rem)] min-w-48"
      >
        {onSendWhatsapp ? (
          <DropdownMenuItem onAction={() => void onSendWhatsapp()}>
            <WhatsappLogo aria-hidden="true" className="size-4" />
            Enviar por WhatsApp
          </DropdownMenuItem>
        ) : null}
        {hasEmail ? (
          <DropdownMenuItem
            onAction={() =>
              void navigate({
                to: '/presupuestos/$estimateId',
                params: { estimateId },
                search: (previous) => ({ ...validateEstimateSearch(previous), revisarEnvio: true }),
                replace: true,
                resetScroll: false,
              })
            }
          >
            <EnvelopeSimple aria-hidden="true" className="size-4" />
            Enviar por correo
          </DropdownMenuItem>
        ) : null}
        {share ? (
          <DropdownMenuItem onAction={() => shareEstimate(shareToken, estimateNumber)}>
            <ShareNetwork aria-hidden="true" className="size-4" />
            Compartir…
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenuTrigger>
  )
}
