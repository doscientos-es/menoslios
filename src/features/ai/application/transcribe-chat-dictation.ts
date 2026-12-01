import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { chatTranscriptTextSchema } from '../domain/chat-transcript'
import { prepareChatAudio } from './prepare-chat-attachment'

function encodeAudio(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('No se pudo leer el audio.'))
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('No se pudo leer el audio.'))
    }
    reader.readAsDataURL(file)
  })
}

const errors: Record<number, string> = {
  400: 'No se pudo leer el audio. Prueba con otra grabación.',
  401: 'Tu sesión ha caducado. Vuelve a iniciar sesión.',
  403: 'No tienes acceso a Lía en esta empresa.',
  422: 'No se pudo transcribir el audio. Prueba con otra grabación o escribe el mensaje.',
  429: 'Has agotado las solicitudes de IA disponibles.',
}

export async function transcribeChatDictation(
  blob: Blob,
  tenantId: string,
  signal: AbortSignal,
  onRequest: () => void,
  visitId?: string,
) {
  signal.throwIfAborted()
  const wav = await prepareChatAudio(blob)
  signal.throwIfAborted()
  const audio = await encodeAudio(wav)
  signal.throwIfAborted()
  const { data } = await createBrowserSupabaseClient().auth.getSession()
  signal.throwIfAborted()
  if (!data.session) throw new Error(errors[401])
  const response = await fetch('/api/ai_chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session.access_token}`,
    },
    body: JSON.stringify({ mode: 'dictation', tenantId, audio, ...(visitId ? { visitId } : {}) }),
    signal,
  }).finally(onRequest)
  if (!response.ok)
    throw new Error(errors[response.status] || 'El dictado con IA no está disponible ahora.')
  const payload = (await response.json().catch(() => null)) as { text?: unknown } | null
  const result = chatTranscriptTextSchema.safeParse(payload?.text)
  if (!result.success) throw new Error('No se encontró texto en la grabación.')
  return result.data
}
