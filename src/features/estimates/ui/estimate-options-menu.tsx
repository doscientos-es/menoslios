import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@doscientos/ui'
import {
  CheckCircle,
  Copy,
  DotsThree,
  EnvelopeSimple,
  Eye,
  Files,
  Printer,
  Trash,
  WhatsappLogo,
} from '@phosphor-icons/react'
import { useNavigate } from '@tanstack/react-router'

import { deleteEstimate, duplicateEstimate } from '../application/estimate-actions'

export function EstimateOptionsMenu({
  estimateId,
  draft,
  canEdit,
  approval,
  onPreview,
  onCopyLink,
  onSendWhatsapp,
  onSendEmail,
  onPrint,
}: {
  estimateId: string
  draft: boolean
  canEdit: boolean
  approval?: { pending: boolean; run: () => Promise<void> } | undefined
  onPreview?: () => void
  onCopyLink?: () => Promise<void>
  onSendWhatsapp?: () => Promise<void>
  onSendEmail?: () => Promise<void>
  onPrint?: () => void
}) {
  const navigate = useNavigate()
  return (
    <DropdownMenuTrigger>
      <IconButton
        variant="outline"
        {...(!draft ? { size: 'icon-lg' } : {})}
        className="min-h-10 min-w-10"
        label="Más opciones del presupuesto"
      >
        <DotsThree aria-hidden="true" weight="bold" className="size-4" />
      </IconButton>
      <DropdownMenuContent placement="bottom end" className="max-w-[calc(100vw-2rem)] min-w-56">
        {onPreview ? (
          <DropdownMenuItem onAction={onPreview}>
            <Eye aria-hidden="true" className="size-4" />
            Diseño y vista previa
          </DropdownMenuItem>
        ) : null}
        {onSendEmail ? (
          <DropdownMenuItem onAction={() => void onSendEmail()}>
            <EnvelopeSimple aria-hidden="true" className="size-4" />
            Enviar por email
          </DropdownMenuItem>
        ) : null}
        {onSendWhatsapp ? (
          <DropdownMenuItem onAction={() => void onSendWhatsapp()}>
            <WhatsappLogo aria-hidden="true" className="size-4" />
            Enviar por WhatsApp
          </DropdownMenuItem>
        ) : null}
        {onCopyLink ? (
          <DropdownMenuItem onAction={() => void onCopyLink()}>
            <Copy aria-hidden="true" className="size-4" />
            Copiar enlace del cliente
          </DropdownMenuItem>
        ) : null}
        {onPrint ? (
          <DropdownMenuItem onAction={onPrint}>
            <Printer aria-hidden="true" className="size-4" />
            Imprimir o guardar PDF
          </DropdownMenuItem>
        ) : null}
        {canEdit ? (
          <>
            {onPreview || onSendEmail || onSendWhatsapp || onCopyLink || onPrint ? (
              <DropdownMenuSeparator />
            ) : null}
            {approval ? (
              <DropdownMenuItem isDisabled={approval.pending} onAction={() => void approval.run()}>
                <CheckCircle aria-hidden="true" className="size-4" />
                {approval.pending ? 'Aprobando presupuesto…' : 'Marcar como aprobado'}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem
              onAction={() => {
                const id = duplicateEstimate(estimateId)
                if (id)
                  void navigate({ to: '/presupuestos/$estimateId', params: { estimateId: id } })
              }}
            >
              <Files aria-hidden="true" className="size-4" />
              {draft ? 'Duplicar presupuesto' : 'Crear revisión'}
            </DropdownMenuItem>
          </>
        ) : null}
        {draft && canEdit ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onAction={() => {
                deleteEstimate(estimateId)
                void navigate({ to: '/presupuestos' })
              }}
            >
              <Trash aria-hidden="true" className="size-4" />
              Eliminar presupuesto
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenuTrigger>
  )
}
