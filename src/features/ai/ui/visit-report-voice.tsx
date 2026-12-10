import { Button } from '@doscientos/ui'
import { MicrophoneIcon } from '@phosphor-icons/react'
import { useEffect, useRef } from 'react'

import { ChatDictation } from './chat-dictation'
import { browserDictation } from './chat-dictation-speech'
import { useChatDictation } from './use-chat-dictation'
import { useCloudChatDictation } from './use-cloud-chat-dictation'

const reportUsage = () => undefined

export function VisitReportVoice({
  tenantId,
  visitId,
  onTranscript,
  onActiveChange,
}: {
  tenantId: string
  visitId: string
  onTranscript: (value: string) => void
  onActiveChange: (value: boolean) => void
}) {
  const local = useChatDictation({ onActiveChange, onTranscript })
  const cloud = useCloudChatDictation({
    tenantId,
    visitId,
    onActiveChange,
    onTranscript,
    onRequest: reportUsage,
  })
  const trigger = useRef<HTMLButtonElement>(null)
  const wasActive = useRef(false)
  const active = local.phase !== 'idle' || cloud.phase !== 'idle'

  useEffect(() => () => onActiveChange(false), [onActiveChange])
  useEffect(() => {
    if (!active && wasActive.current) trigger.current?.focus({ preventScroll: true })
    wasActive.current = active
  }, [active])

  const canRecord =
    typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  function startCloud() {
    local.dismissNotice()
    local.cancel()
    cloud.open()
  }

  if (cloud.phase !== 'idle') return <ChatDictation mode="cloud" dictation={cloud} visitReport />
  if (local.phase !== 'idle')
    return (
      <ChatDictation dictation={local} {...(canRecord ? { onCloudFallback: startCloud } : {})} />
    )
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-2">
        <Button
          ref={trigger}
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          onPress={() => {
            cloud.dismissNotice()
            if (!browserDictation() && canRecord) startCloud()
            else
              void local.start(() => {
                if (!canRecord) return false
                startCloud()
                return true
              })
          }}
        >
          <MicrophoneIcon size={18} aria-hidden="true" />
          Dictar
        </Button>
        {canRecord && (local.notice || cloud.notice) ? (
          <Button type="button" variant="ghost" size="sm" className="min-h-11" onPress={startCloud}>
            Grabar con la IA
          </Button>
        ) : null}
      </div>
      {local.notice || cloud.notice ? (
        <output className="text-muted-foreground block text-xs">
          {cloud.notice || local.notice}
        </output>
      ) : null}
    </div>
  )
}
