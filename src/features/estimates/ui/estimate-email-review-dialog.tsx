import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { EnvelopeSimple } from '@phosphor-icons/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import { getSaveStatus, refreshStore } from '@/shared/store/store'

import {
  confirmEstimateEmail,
  EstimateEmailReviewError,
  loadEstimateEmailReview,
  type EstimateEmailReview,
} from '../application/estimate-email-actions'

const messages: Record<string, string> = {
  no_client_email: 'No hay un email válido para este cliente. Actualiza su ficha antes de enviar.',
  forbidden: 'No tienes permiso para enviar este presupuesto.',
  not_found: 'No encontramos este presupuesto en la empresa activa.',
  publication_invalid:
    'Revisa los datos, las partidas y las secciones del presupuesto antes de enviarlo.',
  publication_missing: 'No se pudo cargar la versión publicada.',
  publication_failed: 'No se pudo publicar el presupuesto. No se envió ningún correo.',
  review_changed:
    'Cambió el documento, el destinatario o caducó la revisión. Revísalo otra vez para confirmar.',
  published_review_changed:
    'El presupuesto quedó publicado, pero no se envió el correo. Vuelve a revisar los datos.',
  send_failed:
    'No se confirmó el envío. El presupuesto puede haber quedado publicado. Puedes reintentar con esta misma revisión.',
  unavailable: 'No se pudo comprobar la operación. No se reintentará automáticamente.',
  save_pending: 'Espera a que el presupuesto termine de guardarse antes de continuar.',
}

function problem(error: unknown) {
  return error instanceof EstimateEmailReviewError ? error.code : 'unavailable'
}

type State =
  | { status: 'loading' }
  | { status: 'error'; code: string; review?: EstimateEmailReview }
  | { status: 'ready'; review: EstimateEmailReview }
  | { status: 'sent'; to: string }

export function EstimateEmailReviewDialog({
  tenantId,
  estimateId,
  onClose,
}: {
  tenantId: string
  estimateId: string
  onClose: () => void
}) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [sending, setSending] = useState(false)
  const operation = useRef(false)
  const generation = useRef(0)
  const currentReview = 'review' in state ? state.review : undefined
  const dismissible = !sending

  const load = useCallback(async () => {
    const version = ++generation.current
    try {
      if (getSaveStatus().state !== 'saved') throw new EstimateEmailReviewError('save_pending')
      const review = await loadEstimateEmailReview(tenantId, estimateId)
      if (version === generation.current) setState({ status: 'ready', review })
    } catch (error) {
      if (version === generation.current) setState({ status: 'error', code: problem(error) })
    }
  }, [tenantId, estimateId])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void load()
    })
    return () => {
      active = false
      generation.current += 1
    }
  }, [load])

  async function send() {
    if (!currentReview || operation.current) return
    if (getSaveStatus().state !== 'saved') {
      setState({ status: 'error', code: 'save_pending' })
      return
    }
    operation.current = true
    setSending(true)
    const version = generation.current
    try {
      await confirmEstimateEmail(tenantId, estimateId, currentReview)
      if (version === generation.current) setState({ status: 'sent', to: currentReview.to })
      void refreshStore().catch(() => {})
    } catch (error) {
      const code = problem(error)
      // The same token is safe to retry if the provider response was lost.
      const review = code === 'send_failed' || code === 'unavailable' ? currentReview : undefined
      if (version === generation.current)
        setState({ status: 'error', code, ...(review ? { review } : {}) })
      if (code === 'published_review_changed' || code === 'send_failed')
        void refreshStore().catch(() => {})
    } finally {
      operation.current = false
      if (version === generation.current) setSending(false)
    }
  }

  return (
    <DialogRoot
      open
      onOpenChange={(open) => {
        if (!open && dismissible) onClose()
      }}
    >
      <DialogContent
        className="app-dialog max-h-[90dvh] w-full overflow-y-auto"
        showCloseButton={dismissible}
      >
        <DialogHeader className="pr-8">
          <DialogTitle>Revisar envío del presupuesto</DialogTitle>
          <DialogDescription>
            Comprueba el documento y el destinatario antes de confirmar.
          </DialogDescription>
        </DialogHeader>
        {state.status === 'loading' ? (
          <output className="text-muted-foreground text-sm">
            Comprobando la versión guardada…
          </output>
        ) : null}
        {state.status === 'error' ? (
          <p role="alert" className="text-destructive text-sm">
            {messages[state.code] ?? messages.unavailable}
          </p>
        ) : null}
        {state.status === 'sent' ? (
          <output className="text-sm wrap-anywhere">
            El proveedor aceptó el correo para {state.to}.
          </output>
        ) : null}
        {currentReview ? (
          <dl className="grid gap-3 text-sm">
            <div>
              <dt className="text-muted-foreground text-xs">Presupuesto</dt>
              <dd className="font-medium wrap-anywhere">
                {currentReview.number} · {currentReview.title}
              </dd>
              <dd className="text-muted-foreground">
                {formatEuros(currentReview.totalCents)} IVA incluido
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Canal y destinatario</dt>
              <dd className="font-medium wrap-anywhere">Email a {currentReview.to}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-xs">Asunto</dt>
              <dd className="wrap-anywhere">{currentReview.subject}</dd>
            </div>
          </dl>
        ) : null}
        {currentReview?.draft ? (
          <p className="text-muted-foreground text-sm">
            Al confirmar se publicará esta versión y se enviará su enlace por correo.
          </p>
        ) : null}
        <DialogFooter className="flex-wrap">
          <DialogClose variant="outline" className="min-h-11" isDisabled={sending}>
            {state.status === 'sent' ? 'Cerrar' : 'Cancelar'}
          </DialogClose>
          {state.status === 'error' && !currentReview ? (
            <Button
              className="min-h-11"
              onPress={() => {
                setState({ status: 'loading' })
                void load()
              }}
            >
              Volver a revisar
            </Button>
          ) : null}
          {currentReview ? (
            <Button className="min-h-11 gap-2" isDisabled={sending} onPress={() => void send()}>
              <EnvelopeSimple aria-hidden="true" className="size-4" />
              {sending ? 'Enviando…' : 'Confirmar y enviar email'}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}
