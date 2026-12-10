export const dictationLanguage = 'es-ES'

export type SpeechResults = ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
type LocalSpeechOptions = { langs: string[]; processLocally: true; quality: 'dictation' }

export type DictationRecognition = {
  lang: string
  processLocally: boolean
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onsoundstart: (() => void) | null
  onsoundend: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { results: SpeechResults }) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

export type DictationRecognitionClass = {
  new (): DictationRecognition
  available(options: LocalSpeechOptions): Promise<string>
  install?(options: LocalSpeechOptions): Promise<boolean>
}

export const localSpeechOptions: LocalSpeechOptions = {
  langs: [dictationLanguage],
  processLocally: true,
  quality: 'dictation',
}

/** Use server dictation when the browser lacks on-device recognition, unless the server disables it. */
export function cloudDictationAvailable(canRecord: boolean, capability: boolean | null) {
  return canRecord && capability !== false
}

export function browserDictation() {
  if (typeof window === 'undefined' || !window.isSecureContext) return null
  const Recognition = (window as unknown as { SpeechRecognition?: DictationRecognitionClass })
    .SpeechRecognition
  return typeof Recognition?.available === 'function' ? Recognition : null
}

export function localRecognizer(Recognition: DictationRecognitionClass) {
  const recognition = new Recognition()
  // Older browsers silently accept unknown properties without offering on-device processing.
  if (!('processLocally' in recognition)) return null
  recognition.processLocally = true
  if (!recognition.processLocally) return null
  recognition.lang = dictationLanguage
  recognition.interimResults = true
  recognition.continuous = true
  return recognition
}

export function splitDictation(results: SpeechResults) {
  const confirmed: string[] = []
  const provisional: string[] = []
  for (const result of Array.from(results)) {
    const words = result[0]?.transcript.trim()
    if (words) (result.isFinal ? confirmed : provisional).push(words)
  }
  return { confirmed: confirmed.join(' '), provisional: provisional.join(' ') }
}

export function mergeDictation(draft: string, words: string, limit: number) {
  return [draft.trimEnd(), words.trim()].filter(Boolean).join(' ').slice(0, limit)
}
