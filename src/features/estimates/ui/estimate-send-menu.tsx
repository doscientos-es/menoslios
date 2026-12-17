import {
  Button,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@doscientos/ui'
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
  desktopShortcuts = false,
}: {
  estimateId: string
  estimateNumber: string
  hasEmail: boolean
  onSendWhatsapp?: (() => Promise<void>) | undefined
  shareToken?: string | undefined
  desktopShortcuts?: boolean
}) {
  const navigate = useNavigate()
  const share = shareToken && canShareEstimate(shareToken)
  if (!hasEmail && !onSendWhatsapp && !share) return null

  // Keep the mobile menu and desktop shortcuts on exactly the same channel flow.
  const prepareWhatsapp = () => void onSendWhatsapp?.()
  const reviewEmail = () =>
    void navigate({
      to: '/presupuestos/$estimateId',
      params: { estimateId },
      search: (previous) => ({ ...validateEstimateSearch(previous), revisarEnvio: true }),
      replace: true,
      resetScroll: false,
    })

  const menu = (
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
          <DropdownMenuItem onAction={prepareWhatsapp}>
            <WhatsappLogo aria-hidden="true" className="size-4" />
            Enviar por WhatsApp
          </DropdownMenuItem>
        ) : null}
        {hasEmail ? (
          <DropdownMenuItem onAction={reviewEmail}>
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
  if (!desktopShortcuts || share) return menu

  return (
    <>
      <div className="md:hidden">{menu}</div>
      <div role="group" aria-label="Accesos directos de envío" className="hidden gap-2 md:flex">
        {onSendWhatsapp ? (
          <IconButton
            variant="outline"
            className="min-h-11 min-w-11"
            label="Preparar envío por WhatsApp"
            onPress={prepareWhatsapp}
          >
            <WhatsappLogo aria-hidden="true" className="size-5" />
          </IconButton>
        ) : null}
        {hasEmail ? (
          <IconButton
            variant="outline"
            className="min-h-11 min-w-11"
            label="Revisar envío por correo"
            onPress={reviewEmail}
          >
            <EnvelopeSimple aria-hidden="true" className="size-5" />
          </IconButton>
        ) : null}
      </div>
    </>
  )
}
