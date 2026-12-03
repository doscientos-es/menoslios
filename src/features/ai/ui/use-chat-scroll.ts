import type { UIMessage } from 'ai'
import { useCallback, useEffect, useRef, useState, type UIEvent } from 'react'

import { isNearChatEnd } from '../application/chat-feedback'

/**
 * Keeps the conversation pinned to the newest message until the reader scrolls up, remembers
 * where they were when the panel closes, and offers a way back to the end.
 */
export function useChatScroll({
  open,
  messages,
}: {
  open: boolean
  messages: readonly UIMessage[]
}) {
  const ref = useRef<HTMLDivElement>(null)
  const stickToLatest = useRef(true)
  const scrollPosition = useRef(0)
  const lastSent = useRef<string | null>(null)
  const [showLatest, setShowLatest] = useState(false)
  const latestMessage = messages.at(-1)

  useEffect(() => {
    if (open && ref.current && !stickToLatest.current)
      ref.current.scrollTop = scrollPosition.current
  }, [open])

  useEffect(() => {
    // Sending a message always brings the reader back to the end.
    if (latestMessage?.role === 'user' && lastSent.current !== latestMessage.id) {
      lastSent.current = latestMessage.id
      stickToLatest.current = true
    }
    const element = ref.current
    if (element && stickToLatest.current) element.scrollTop = element.scrollHeight
  }, [messages, latestMessage, open])

  const onScroll = useCallback((event: UIEvent<HTMLElement>) => {
    scrollPosition.current = event.currentTarget.scrollTop
    const nearEnd = isNearChatEnd(event.currentTarget)
    stickToLatest.current = nearEnd
    setShowLatest(!nearEnd)
  }, [])

  /** Follow new messages again, without moving the view. */
  const followLatest = useCallback(() => {
    stickToLatest.current = true
    setShowLatest(false)
  }, [])

  const jumpToLatest = useCallback(() => {
    followLatest()
    const element = ref.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    element.focus({ preventScroll: true })
  }, [followLatest])

  return { ref, showLatest, onScroll, followLatest, jumpToLatest }
}
