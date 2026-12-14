import { Button } from '@doscientos/ui'
import { Sparkle } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { receiptUpload } from '@/shared/domain/upload-file'
import { UploadFileField } from '@/shared/ui/upload-file-field'

import { createReceiptAnalysis } from '../application/receipt-analysis'
import { maxAiDocumentBytes } from '../domain/requests'
import type { ReceiptSuggestion } from '../domain/suggestions'

export function ReceiptAiReview({
  tenantId,
  file,
  onFileChange,
  onApply,
  canAnalyze,
  checkingAccess,
  onBusyChange,
  onAnalysisStart,
}: {
  tenantId: string
  file: File | null
  onFileChange: (file: File | null) => void
  onApply: (suggestion: ReceiptSuggestion) => void
  canAnalyze: boolean
  checkingAccess: boolean
  onBusyChange: (busy: boolean) => void
  onAnalysisStart: () => void
}) {
  const analyzer = useMemo(() => createReceiptAnalysis(tenantId), [tenantId])
  const queryClient = useQueryClient()
  const analyzing = useRef(false)
  const [suggestion, setSuggestion] = useState<ReceiptSuggestion | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => () => analyzer.cancel(), [analyzer])

  async function analyze(selected: File) {
    if (analyzing.current) return
    analyzing.current = true
    onAnalysisStart()
    onBusyChange(true)
    setBusy(true)
    setError('')
    setSuggestion(null)
    const result = await analyzer.analyze(selected)
    void queryClient.invalidateQueries({ queryKey: ['ai-credits', tenantId] })
    if (result.status === 'obsolete') return
    analyzing.current = false
    setBusy(false)
    onBusyChange(false)
    if (result.status === 'error') {
      setError(result.message)
      return
    }
    setSuggestion(result.suggestion)
    onApply(result.suggestion)
  }

  const attachmentOnly = !!file && file.size > maxAiDocumentBytes
  const detected =
    suggestion &&
    Object.entries(suggestion).some(([key, value]) =>
      key === 'materials' ? Array.isArray(value) && value.length > 0 : value !== null,
    )

  return (
    <section className="space-y-2" aria-label="Factura y análisis con IA">
      <UploadFileField
        label="Importar factura"
        compact
        rules={receiptUpload}
        file={file}
        disabled={checkingAccess}
        onChange={(selected) => {
          analyzer.cancel()
          analyzing.current = false
          setBusy(false)
          onBusyChange(false)
          setError('')
          setSuggestion(null)
          onFileChange(selected)
          if (selected && canAnalyze && selected.size <= maxAiDocumentBytes) void analyze(selected)
        }}
      />
      {checkingAccess || !file || (canAnalyze && attachmentOnly) ? (
        <p className="text-muted-foreground text-xs" role="status">
          {checkingAccess
            ? 'Comprobando acceso a IA…'
            : canAnalyze && attachmentOnly
              ? 'Se adjuntará sin analizar: supera los 2 MB. Puedes completar el gasto manualmente.'
              : canAnalyze
                ? 'Completa el gasto automáticamente con una factura de hasta 2 MB.'
                : 'Adjunta una factura o completa el gasto manualmente.'}
        </p>
      ) : null}
      {busy ? (
        <output className="text-muted-foreground block text-sm" aria-live="polite">
          Leyendo la factura…
        </output>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {suggestion && !busy ? (
        <output className="text-muted-foreground block text-sm">
          {detected
            ? 'Datos añadidos. Revísalos antes de guardar.'
            : 'No se han detectado datos fiables. Completa el apunte manualmente.'}
          {suggestion.date === null ? ' No se ha identificado la fecha.' : ''}
          {suggestion.vatRate === null && !suggestion.vatLines
            ? ' No se ha identificado un desglose fiable del IVA. Revísalo antes de guardar.'
            : ''}
        </output>
      ) : null}
      {file && canAnalyze && !attachmentOnly && !busy ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-label={
            error || suggestion
              ? 'Volver a analizar (consume una solicitud de IA)'
              : 'Completar con IA (consume una solicitud)'
          }
          onPress={() => void analyze(file)}
        >
          <Sparkle aria-hidden="true" className="size-4" />{' '}
          {error || suggestion ? 'Volver a analizar' : 'Completar con IA'}
        </Button>
      ) : null}
    </section>
  )
}
