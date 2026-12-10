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
  404: 'El dictado con IA no está disponible en este servidor.',
  422: 'No se entendió el audio. Prueba en un lugar más silencioso o habla más cerca del micrófono.',
  429: 'Has agotado las solicitudes de IA disponibles.',
  503: 'El dictado no está disponible ahora. Conservamos la grabación para que puedas reintentar.',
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
    throw new Error(
      errors[response.status] ||
        (response.status >= 500
          ? 'El dictado no está disponible ahora. Conservamos la grabación para que puedas reintentar.'
          : 'No se pudo completar el dictado con IA.'),
    )
  const payload = (await response.json().catch(() => null)) as { text?: unknown } | null
  const result = chatTranscriptTextSchema.safeParse(payload?.text)
  if (!result.success)
    throw new Error('La respuesta de transcripción no era válida. Puedes reintentar.')
  return result.data
}
