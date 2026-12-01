import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@doscientos/ui'
import { Sparkle } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { useAiCredits } from '../application/ai-access'
import { requestSuggestion } from '../application/ai-actions'

/** Uses the same authorization and quota as the budget assistant. */
export function AiTestSettings({
  tenantId,
  userId,
}: {
  tenantId: string
  userId: string | undefined
}) {
  const credits = useAiCredits(tenantId, userId)
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function test() {
    if (busy) return
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const result = await requestSuggestion(tenantId, {
        task: 'estimate',
        messages: [{ role: 'user', text: '¿Qué datos necesitas para pintar una habitación?' }],
      })
      setMessage(result.message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo probar la IA.')
    } finally {
      void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId, userId] })
      setBusy(false)
    }
  }

  return (
    <Card variant="flat">
      <CardHeader className="gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="bg-muted/60 flex size-11 shrink-0 items-center justify-center rounded-lg">
            <Sparkle aria-hidden="true" className="text-primary size-6" />
          </span>
          {credits.data ? (
            <Badge variant="neutral">
              {credits.data.monthly_limit - credits.data.monthly_used} de{' '}
              {credits.data.monthly_limit} créditos · {credits.data.extra_remaining} extra
            </Badge>
          ) : null}
        </div>
        <div className="space-y-1">
          <CardTitle>
            <h3>Prueba de IA</h3>
          </CardTitle>
          <CardDescription>Consulta de ejemplo · 1 crédito, incluso si falla.</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {credits.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudo consultar el saldo.
          </p>
        ) : credits.data === null ? (
          <p className="text-muted-foreground text-sm">IA no activa para tu usuario.</p>
        ) : null}
        {message ? <output className="block text-sm">{message}</output> : null}
        {error ? (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        ) : null}
      </CardContent>
      <CardFooter className="mt-auto justify-end">
        <Button variant="outline" isDisabled={busy} onPress={() => void test()}>
          {busy ? 'Probando…' : 'Probar IA'}
        </Button>
      </CardFooter>
    </Card>
  )
}
