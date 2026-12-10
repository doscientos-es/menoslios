import { afterEach, expect, it, vi } from 'vitest'

import {
  browserDictation,
  cloudDictationAvailable,
  localRecognizer,
  localSpeechOptions,
  mergeDictation,
  splitDictation,
  type DictationRecognitionClass,
} from './chat-dictation-speech'

afterEach(() => vi.unstubAllGlobals())

it('offers server dictation when local capability is missing, but respects an explicit denial', () => {
  expect(cloudDictationAvailable(true, null)).toBe(true)
  expect(cloudDictationAvailable(true, true)).toBe(true)
  expect(cloudDictationAvailable(true, false)).toBe(false)
  expect(cloudDictationAvailable(false, null)).toBe(false)
})

function result(transcript: string, isFinal: boolean) {
  return Object.assign([{ transcript }], { isFinal })
}

it('rewrites provisional words instead of appending them and replaces them with the final result', () => {
  const confirmed = result(' Revisa ', true)
  expect(splitDictation([confirmed, result('la cita ', false)])).toEqual({
    confirmed: 'Revisa',
    provisional: 'la cita',
  })
  expect(splitDictation([confirmed, result('la visita', false)])).toEqual({
    confirmed: 'Revisa',
    provisional: 'la visita',
  })
  expect(splitDictation([confirmed])).toEqual({ confirmed: 'Revisa', provisional: '' })
  expect(splitDictation([confirmed, result('la visita de mañana.', true)])).toEqual({
    confirmed: 'Revisa la visita de mañana.',
    provisional: '',
  })
})

it('appends dictated text to the existing editable draft with the normal composer limit', () => {
  expect(mergeDictation('  Primer borrador.  ', '  Añade una visita. ', 4000)).toBe(
    '  Primer borrador. Añade una visita.',
  )
  expect(mergeDictation('', ' Visita ', 10)).toBe('Visita')
  expect(mergeDictation('Anota', ' la visita', 8)).toBe('Anota la')
})

it('never falls back to a speech engine that cannot guarantee local recognition', () => {
  class Legacy {
    static available = async () => 'available'
  }
  vi.stubGlobal('window', { isSecureContext: true, webkitSpeechRecognition: Legacy })
  expect(browserDictation()).toBeNull()
  vi.stubGlobal('window', { isSecureContext: true, SpeechRecognition: Legacy })
  const recognition = browserDictation()
  expect(recognition).not.toBeNull()
  if (recognition) expect(localRecognizer(recognition)).toBeNull()
})

it('asks the installed engine for continuous local Spanish speech and interim results', () => {
  class OnDevice {
    static available = async () => 'available'
    processLocally = false
  }
  const engine = localRecognizer(OnDevice as unknown as DictationRecognitionClass)
  expect(localSpeechOptions).toEqual({
    langs: ['es-ES'],
    processLocally: true,
    quality: 'dictation',
  })
  expect(engine).toMatchObject({
    lang: 'es-ES',
    processLocally: true,
    continuous: true,
    interimResults: true,
  })
})
