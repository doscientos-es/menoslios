import type { UIMessage } from 'ai'
import { z } from 'zod'

export const chatTranscriptTextSchema = z.string().trim().min(1).max(1200)

export const chatTranscriptSchema = z.object({
  messageId: z.string().min(1).max(128),
  text: chatTranscriptTextSchema,
})

export type ChatTranscript = z.infer<typeof chatTranscriptSchema>

export function isChatAudio(part: UIMessage['parts'][number]) {
  return part.type === 'file' && part.mediaType === 'audio/wav'
}

export function applyChatTranscripts(
  messages: UIMessage[],
  transcripts: ReadonlyMap<string, string>,
): UIMessage[] {
  return messages.map((message) => {
    const transcript = message.role === 'user' ? transcripts.get(message.id) : undefined
    if (!transcript || !message.parts.some(isChatAudio)) return message
    return {
      ...message,
      parts: message.parts.map((part) =>
        isChatAudio(part)
          ? { type: 'text', text: `[Nota de voz transcrita]\n${transcript}` }
          : part,
      ),
    }
  })
}
