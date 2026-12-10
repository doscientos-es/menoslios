import { Button, Spinner } from '@doscientos/ui'
import {
  ArrowCounterClockwise,
  ArrowUpRight,
  CaretRight,
  CheckCircle,
  Circle,
  FileText,
  MagnifyingGlass,
  Package,
  Receipt,
  Question,
  SpeakerHigh,
  Stop,
} from '@phosphor-icons/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'

import type { AiCredits } from '../application/ai-access'
import type { PlanStep } from '../application/chat-plan'

import './chat-enter.css'

const renewalDate = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'long',
  timeZone: 'Europe/Madrid',
})
let activeSpeech: SpeechSynthesisUtterance | null = null

export function ChatCredits({
  credits,
  error,
}: {
  credits: AiCredits | null | undefined
  error: boolean
}) {
  const remaining = credits ? Math.max(0, credits.monthly_limit - credits.monthly_used) : 0
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      {credits ? (
        <div className="min-w-0 flex-1">
          <div className="text-muted-foreground flex items-center justify-between gap-2 text-xs tabular-nums">
            <span>Solicitudes disponibles</span>
            <span>
              {remaining} / {credits.monthly_limit}
              {credits.extra_remaining > 0 ? ` · +${credits.extra_remaining} extra` : ''}
            </span>
          </div>
          <progress
            aria-label="Solicitudes mensuales disponibles"
            aria-valuetext={`${remaining} de ${credits.monthly_limit} solicitudes mensuales disponibles`}
            max={Math.max(1, credits.monthly_limit)}
            value={Math.min(remaining, Math.max(1, credits.monthly_limit))}
            className="bg-muted [&::-moz-progress-bar]:bg-primary/70 [&::-webkit-progress-bar]:bg-muted [&::-webkit-progress-value]:bg-primary/70 mt-1.5 block h-1 w-full appearance-none overflow-hidden rounded-full [&::-moz-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full"
          />
          {credits.renews_at ? (
            <p className="text-muted-foreground mt-1 text-xs">
              Se renueva el{' '}
              <time dateTime={credits.renews_at}>
                {renewalDate.format(new Date(credits.renews_at))}
              </time>
            </p>
          ) : null}
        </div>
      ) : (
        <span className="text-muted-foreground flex-1 text-xs">
          {error || credits === null ? 'No se pudo consultar el saldo' : 'Consultando saldo…'}
        </span>
      )}
      <details className="contents">
        <summary
          aria-label="Información sobre Lía y las solicitudes"
          className="text-muted-foreground hover:bg-muted focus-visible:ring-ring flex size-8 cursor-pointer list-none items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden"
        >
          <Question aria-hidden="true" className="size-4" />
        </summary>
        <div className="text-muted-foreground col-span-2 space-y-2 text-xs leading-relaxed">
          <p>El saldo mensual y los créditos extra se muestran por separado.</p>
          <p>
            Cada llamada al modelo consume una solicitud, incluso si falla después de reservarse.
            Continuar tras una búsqueda puede consumir otra.
          </p>
          <p>
            Las propuestas se revisan antes de aplicarse. Tras completar una acción, Lía puede
            iniciar un contexto nuevo; los mensajes siguen visibles.
          </p>
        </div>
      </details>
    </div>
  )
}

const planIcons = {
  done: { icon: CheckCircle, className: 'text-primary', label: 'Hecho' },
  active: { icon: null, className: 'text-foreground', label: 'En curso' },
  pending: { icon: Circle, className: 'text-muted-foreground', label: 'Pendiente' },
  undone: { icon: ArrowCounterClockwise, className: 'text-muted-foreground', label: 'Deshecho' },
} as const

/** Progress of a multi-step request: what is done, what is running and what is left. */
export function ChatPlan({ steps }: { steps: readonly PlanStep[] }) {
  if (!steps.length) return null
  return (
    <ol
      aria-label="Plan de la tarea"
      className="border-border bg-muted/30 flex flex-wrap items-center gap-x-1 gap-y-1.5 rounded-xl border px-3 py-2 text-xs"
    >
      {steps.map((step, index) => {
        const { icon: Icon, className, label } = planIcons[step.status]
        return (
          <li key={step.id} className="flex items-center gap-1">
            {index > 0 ? (
              <CaretRight aria-hidden="true" className="text-muted-foreground size-3" />
            ) : null}
            <span
              className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 ${className} ${
                step.status === 'active' ? 'bg-background font-medium shadow-xs' : ''
              } ${step.status === 'undone' ? 'line-through' : ''}`}
            >
              {Icon ? <Icon aria-hidden="true" weight="fill" className="size-3.5" /> : <Spinner />}
              {step.label}
              <span className="sr-only"> ({label})</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function ChatWelcome({
  onSuggest,
  clients,
  estimates,
  inventory,
  workBilling = false,
  purchases = false,
  focus = null,
}: {
  onSuggest: (prompt: string) => void
  clients: boolean
  estimates: boolean
  inventory: boolean
  workBilling?: boolean
  purchases?: boolean
  /** The client or estimate open on screen; its quick actions come first. */
  focus?: { type: 'cliente' | 'presupuesto'; name: string } | null
}) {
  const focused =
    focus?.type === 'cliente'
      ? [
          ...(estimates
            ? [
                {
                  label: 'Crearle un presupuesto',
                  prompt: 'Créale un presupuesto a este cliente',
                  icon: FileText,
                },
              ]
            : []),
          ...(clients
            ? [
                {
                  label: 'Ver sus presupuestos',
                  prompt: 'Dime qué presupuestos tiene este cliente',
                  icon: MagnifyingGlass,
                },
                {
                  label: 'Dime su contacto',
                  prompt: 'Dime el email y el teléfono de este cliente',
                  icon: MagnifyingGlass,
                },
              ]
            : []),
        ]
      : focus?.type === 'presupuesto' && estimates
        ? [
            {
              label: 'Resumir este presupuesto',
              prompt: 'Resúmeme este presupuesto: cliente, partidas y total',
              icon: FileText,
            },
          ]
        : []
  const suggestions = [
    ...focused,
    ...(clients
      ? [
          {
            label: 'Buscar un cliente',
            prompt: 'Ayúdame a buscar un cliente',
            icon: MagnifyingGlass,
          },
        ]
      : []),
    ...(estimates
      ? [
          {
            label: 'Preparar un presupuesto',
            prompt: 'Ayúdame a preparar un presupuesto',
            icon: FileText,
          },
        ]
      : []),
    ...(workBilling
      ? [
          {
            label: 'Dime qué falta para facturar',
            prompt: 'Dime qué falta para facturar los trabajos terminados.',
            icon: FileText,
          },
        ]
      : []),
    ...(inventory
      ? [
          {
            label: 'Consultar inventario',
            prompt: 'Ayúdame a consultar el inventario',
            icon: Package,
          },
        ]
      : []),
    ...(purchases
      ? [
          {
            label: 'Registrar una compra',
            prompt: 'Quiero registrar una compra con el ticket o factura',
            icon: Receipt,
          },
        ]
      : []),
  ]
  return (
    <div className="flex min-h-full flex-col justify-center py-6">
      <h3 className="text-xl font-semibold tracking-tight">¿En qué te echo una mano?</h3>
      {suggestions.length ? (
        <div className="mt-6 grid gap-2">
          {suggestions.map(({ label, prompt, icon: Icon }) => (
            <Button
              key={label}
              type="button"
              variant="outline"
              aria-label={label}
              onPress={() => onSuggest(prompt)}
              className="hover:bg-muted/60 h-auto min-h-12 w-full justify-start gap-3 rounded-xl px-3 text-left text-sm shadow-none"
            >
              <Icon aria-hidden="true" className="text-primary size-4 shrink-0" />
              <span className="flex-1">{label}</span>
              <ArrowUpRight aria-hidden="true" className="text-muted-foreground size-4" />
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * What the assistant is doing now, under the lookups it already finished in this request.
 * When the wait is long it says so and offers to stop.
 */
export function ChatActivity({
  children,
  steps = [],
  slow = false,
  onStop,
}: {
  children: ReactNode
  steps?: readonly { id: string; label: string }[]
  slow?: boolean
  onStop?: () => void
}) {
  return (
    <div className="ai-chat-enter text-muted-foreground space-y-1 py-1 text-xs">
      {steps.length ? (
        <ul className="space-y-1">
          {steps.map((step) => (
            <li key={step.id} className="flex items-center gap-2">
              <CheckCircle aria-hidden="true" weight="fill" className="text-primary size-4" />
              <span>{step.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <output className="flex items-center gap-2">
        <Spinner aria-hidden="true" size="sm" speed="slow" className="text-primary" />
        <span>{children}</span>
      </output>
      {slow ? (
        <p className="flex flex-wrap items-center gap-1">
          Tarda más de lo normal.
          {onStop ? (
            <Button type="button" variant="ghost" size="sm" onPress={onStop}>
              Parar
            </Button>
          ) : null}
        </p>
      ) : null}
    </div>
  )
}

export function ChatMessage({
  text,
  user,
  streaming = false,
}: {
  text: string
  user: boolean
  streaming?: boolean
}) {
  const [speaking, setSpeaking] = useState(false)
  const [speechNotice, setSpeechNotice] = useState('')
  const utterance = useRef<SpeechSynthesisUtterance | null>(null)
  useEffect(
    () => () => {
      if (activeSpeech !== utterance.current || !('speechSynthesis' in window)) return
      window.speechSynthesis.cancel()
      activeSpeech = null
    },
    [],
  )
  if (user)
    return (
      <div className="bg-primary text-primary-foreground ml-auto max-w-[90%] rounded-2xl rounded-br-md px-4 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
        {text}
      </div>
    )
  return (
    <div className="[&_a]:text-primary [&_blockquote]:border-border [&_code]:bg-muted min-w-0 text-sm leading-relaxed break-words [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_code]:rounded [&_code]:px-1 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:whitespace-pre-wrap [&_p:not(:first-child)]:mt-3 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown skipHtml disallowedElements={['img']} unwrapDisallowed>
        {text}
      </ReactMarkdown>
      {streaming && text ? (
        <span
          aria-hidden="true"
          data-streaming-cursor=""
          className="bg-primary/70 ml-0.5 inline-block h-3 w-1 rounded-full align-middle motion-safe:animate-pulse"
        />
      ) : null}
      {!streaming && text.trim() && typeof window !== 'undefined' && 'speechSynthesis' in window ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 min-h-9 px-2 text-xs"
          aria-label={speaking ? 'Detener lectura de Lía' : 'Escuchar respuesta de Lía'}
          onPress={() => {
            if (speaking) {
              window.speechSynthesis.cancel()
              if (activeSpeech === utterance.current) activeSpeech = null
              utterance.current = null
              setSpeaking(false)
              return
            }
            setSpeechNotice('')
            window.speechSynthesis.cancel()
            activeSpeech = null
            const next = new SpeechSynthesisUtterance(text)
            next.lang = 'es-ES'
            const spanishVoice = window.speechSynthesis
              .getVoices()
              .find((voice) => /^es([_-]|$)/i.test(voice.lang))
            if (spanishVoice) next.voice = spanishVoice
            next.onend = () => {
              if (utterance.current === next) {
                if (activeSpeech === next) activeSpeech = null
                utterance.current = null
                setSpeaking(false)
              }
            }
            next.onerror = (event) => {
              if (utterance.current === next) {
                if (activeSpeech === next) activeSpeech = null
                utterance.current = null
                setSpeaking(false)
                setSpeechNotice(
                  event.error === 'voice-unavailable'
                    ? 'La voz en español ya no está disponible. Prueba con otra voz del dispositivo.'
                    : 'No se pudo reproducir la respuesta. Comprueba el sonido del dispositivo e inténtalo de nuevo.',
                )
              }
            }
            utterance.current = next
            activeSpeech = next
            setSpeaking(true)
            try {
              window.speechSynthesis.speak(next)
            } catch {
              activeSpeech = null
              utterance.current = null
              setSpeaking(false)
              setSpeechNotice('No se pudo iniciar la lectura. Comprueba el sonido del dispositivo.')
            }
          }}
        >
          {speaking ? <Stop aria-hidden="true" /> : <SpeakerHigh aria-hidden="true" />}
          {speaking ? 'Detener voz' : 'Escuchar respuesta'}
        </Button>
      ) : null}
      {speechNotice ? (
        <output className="text-muted-foreground mt-1 text-xs">{speechNotice}</output>
      ) : null}
    </div>
  )
}

export function ChatProposal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="ai-chat-enter border-primary/25 bg-muted/35 min-w-0 overflow-hidden rounded-r-xl border-l-2 text-sm">
      <div className="px-4 pt-3">
        <h3 className="min-w-0 font-semibold break-words">{title}</h3>
      </div>
      <div className="space-y-3 px-4 pt-2 pb-4">{children}</div>
    </section>
  )
}
