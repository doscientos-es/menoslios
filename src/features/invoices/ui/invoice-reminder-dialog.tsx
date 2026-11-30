import {
  Button,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from '@doscientos/ui'
import { Bell, CaretDown, Copy, Sparkle } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'

import { suggestReminderTone, useAiAccess } from '@/features/ai'

import { invoiceReminderMessage, type InvoiceReminderFacts } from '../domain/invoice-reminder'

export function InvoiceReminderDialog({
  tenantId,
  userId,
  facts,
}: {
  tenantId: string
  userId: string
  facts: InvoiceReminderFacts
}) {
  const [open, setOpen] = useState(false)
  const access = useAiAccess(tenantId, open ? userId : undefined)
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(() => invoiceReminderMessage(facts))
  const [style, setStyle] = useState('')
  const [suggestion, setSuggestion] = useState<string | null>(null)
  const [refining, setRefining] = useState(false)
  const [copyFeedback, setCopyFeedback] = useState('')
  const [aiFeedback, setAiFeedback] = useState('')
  const request = useRef<AbortController | null>(null)
  const copyVersion = useRef(0)
  const noteId = useId()
  const styleId = useId()
  const styleHelpId = useId()

  useEffect(
    () => () => {
      request.current?.abort()
      copyVersion.current += 1
    },
    [],
  )

  function reset() {
    request.current?.abort()
    request.current = null
    copyVersion.current += 1
    setDraft(invoiceReminderMessage(facts))
    setStyle('')
    setSuggestion(null)
    setCopyFeedback('')
    setAiFeedback('')
    setRefining(false)
  }

  async function refine() {
    if (!access.data || request.current || !style.trim()) return
    const controller = new AbortController()
    request.current = controller
    setRefining(true)
    setSuggestion(null)
    setAiFeedback('')
    try {
      const tone = await suggestReminderTone(tenantId, style, controller.signal)
      if (!controller.signal.aborted) {
        setSuggestion(invoiceReminderMessage(facts, tone))
        setAiFeedback('Tono preparado. Tu borrador sigue intacto.')
      }
    } catch {
      if (!controller.signal.aborted)
        setAiFeedback('No se pudo ajustar el tono. Puedes editar y copiar el borrador.')
    } finally {
      if (request.current === controller) {
        request.current = null
        setRefining(false)
      }
      void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId, userId] })
    }
  }

  async function copy() {
    const message = draft.trim()
    if (!message) return
    const version = ++copyVersion.current
    try {
      await navigator.clipboard.writeText(message)
      if (version === copyVersion.current) setCopyFeedback('Mensaje copiado.')
    } catch {
      if (version === copyVersion.current)
        setCopyFeedback('No se pudo copiar. Selecciona el texto para copiarlo manualmente.')
    }
  }

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) reset()
      }}
    >
      <DialogTrigger variant="outline" className="min-h-11 w-full justify-start gap-2">
        <Bell aria-hidden="true" className="size-4 shrink-0" />
        Preparar recordatorio
      </DialogTrigger>
      <DialogContent className="app-dialog max-h-[90dvh] w-full overflow-y-auto">
        <DialogHeader className="pr-8">
          <DialogTitle>Recordatorio de cobro</DialogTitle>
          <DialogDescription>
            Revisa y copia el mensaje. Desde aquí no se envía nada.
          </DialogDescription>
        </DialogHeader>
        <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-2 text-sm">
          <div className="min-w-0">
            <dt className="text-muted-foreground text-xs">Factura</dt>
            <dd className="font-medium wrap-anywhere">{facts.number}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-xs">Pendiente</dt>
            <dd className="font-medium tabular-nums">{facts.amount}</dd>
          </div>
          {facts.dueDate ? (
            <div>
              <dt className="text-muted-foreground text-xs">Vencimiento</dt>
              <dd>{facts.dueDate}</dd>
            </div>
          ) : null}
        </dl>
        <div className="grid min-w-0 gap-1.5">
          <label htmlFor={noteId} className="text-sm font-medium">
            Mensaje
          </label>
          <textarea
            id={noteId}
            className="border-input bg-background min-h-40 w-full min-w-0 resize-y rounded-md border px-3 py-2 text-base sm:text-sm"
            rows={7}
            maxLength={2000}
            value={draft}
            onChange={(event) => {
              copyVersion.current += 1
              setDraft(event.target.value)
              setCopyFeedback('')
            }}
          />
        </div>
        {access.data ? (
          <details className="group border-border border-t pt-2 text-sm">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md font-medium [&::-webkit-details-marker]:hidden">
              <Sparkle aria-hidden="true" className="size-4" />
              Ajustar tono con IA
              <CaretDown
                aria-hidden="true"
                className="text-muted-foreground ml-auto size-4 group-open:rotate-180"
              />
            </summary>
            <div className="grid min-w-0 gap-2 pb-1">
              <label htmlFor={styleId} className="text-sm font-medium">
                ¿Cómo quieres que suene?
              </label>
              <input
                id={styleId}
                aria-describedby={styleHelpId}
                className="border-input bg-background min-h-11 min-w-0 rounded-md border px-3 text-base sm:text-sm"
                value={style}
                maxLength={120}
                placeholder="Por ejemplo: breve y más formal"
                onChange={(event) => setStyle(event.target.value)}
              />
              <p id={styleHelpId} className="text-muted-foreground text-xs">
                Consume una solicitud. No incluyas datos del cliente.
              </p>
              <Button
                variant="outline"
                className="min-h-11 w-fit"
                isDisabled={!style.trim() || refining}
                onPress={() => void refine()}
              >
                {refining ? 'Preparando…' : 'Proponer tono'}
              </Button>
              {aiFeedback ? (
                <output className="text-muted-foreground text-sm">{aiFeedback}</output>
              ) : null}
              {suggestion ? (
                <div className="border-border border-l-2 pl-3">
                  <p className="text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap">
                    {suggestion}
                  </p>
                  <Button
                    variant="ghost"
                    className="mt-2 min-h-11"
                    onPress={() => {
                      copyVersion.current += 1
                      setDraft(suggestion)
                      setSuggestion(null)
                      setAiFeedback('Texto aplicado al borrador.')
                      setCopyFeedback('')
                      document.getElementById(noteId)?.focus()
                    }}
                  >
                    Usar este texto
                  </Button>
                </div>
              ) : null}
            </div>
          </details>
        ) : null}
        {copyFeedback ? <output className="text-sm">{copyFeedback}</output> : null}
        <DialogFooter className="flex-wrap">
          <DialogClose variant="outline" className="min-h-11">
            Cerrar
          </DialogClose>
          <Button className="min-h-11 gap-2" isDisabled={!draft.trim()} onPress={() => void copy()}>
            <Copy aria-hidden="true" className="size-4" />
            Copiar mensaje
          </Button>
        </DialogFooter>
      </DialogContent>
    </DialogRoot>
  )
}
