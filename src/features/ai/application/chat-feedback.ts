import { pendingContextLimitMessage } from './chat-context-window'

export function chatFailure(error: Error, offline: boolean) {
  if (offline)
    return { message: 'Estás sin conexión. Vuelve a conectarte para reintentar.', retry: true }
  if (error.message === pendingContextLimitMessage) return { message: error.message, retry: false }
  const message = error.message
  if (message.includes('Sesión') || message.includes('sesión') || message.includes('unauthorized'))
    return { message: 'Tu sesión ha caducado. Vuelve a iniciar sesión.', retry: false }
  if (message.includes('limit_reached'))
    return { message: 'Has agotado las solicitudes de IA disponibles.', retry: false }
  if (message.includes('forbidden'))
    return { message: 'No tienes acceso a Lía en esta empresa.', retry: false }
  if (message.includes('audio_transcription_failed'))
    return {
      message: 'No se pudo entender el audio. Prueba con otra grabación o escribe el mensaje.',
      retry: false,
    }
  if (message.includes('invalid_attachment'))
    return {
      message: 'No se pudo procesar un adjunto. Sustitúyelo o envía el texto sin él.',
      retry: false,
    }
  if (message === 'ai_input_too_large')
    return {
      message:
        'La conversación es demasiado larga para este mensaje. Recupera el texto y prueba en una conversación nueva.',
      retry: false,
    }
  if (message.includes('invalid_input'))
    return {
      message: 'No se pudo leer el mensaje. Puedes recuperar el texto y editarlo.',
      retry: false,
    }
  return { message: 'Lía no ha podido responder. Puedes reintentar.', retry: true }
}

export function isNearChatEnd(
  element: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>,
) {
  return element.scrollHeight - element.scrollTop - element.clientHeight < 96
}
