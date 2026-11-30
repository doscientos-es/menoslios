import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import { latestEstimateProposal, typedEstimateCommand } from './typed-estimate-command'

const user: UIMessage = {
  id: 'user',
  role: 'user',
  parts: [{ type: 'text', text: 'Haz el presupuesto' }],
}
const proposal = {
  type: 'tool-proponer_presupuesto' as const,
  state: 'output-available' as const,
  toolCallId: 'ready',
  input: {
    title: 'Instalación',
    clientId: null,
    suggestion: { message: 'Propuesta', lines: [] },
  },
  output: {},
}
const assistant = (parts: UIMessage['parts']): UIMessage => ({
  id: 'reply',
  role: 'assistant',
  parts,
})

describe('explicit estimate commands', () => {
  it('recognizes only standalone save and send-review commands', () => {
    expect(typedEstimateCommand('¡Guárdalo!')).toBe('save')
    expect(typedEstimateCommand('  Guardar   borrador  ')).toBe('save')
    expect(typedEstimateCommand('Desa’l')).toBe('save')
    expect(typedEstimateCommand('Envíalo al cliente.')).toBe('review-email')
    expect(typedEstimateCommand('Envía el presupuesto')).toBe('review-email')
    expect(typedEstimateCommand('No lo guárdes')).toBeNull()
    expect(typedEstimateCommand('Guárdalo si puedes y envíalo')).toBeNull()
    expect(typedEstimateCommand('¿Guárdalo?')).toBeNull()
    expect(typedEstimateCommand('La clienta dijo: «guárdalo»')).toBeNull()
  })

  it('rejects stale, unfinished and ambiguous proposals', () => {
    expect(latestEstimateProposal([user, assistant([proposal])])).toMatchObject({
      key: 'reply:ready',
      toolCallId: 'ready',
      proposal: proposal.input,
    })
    expect(latestEstimateProposal([assistant([proposal])])).toBeNull()
    expect(latestEstimateProposal([user, assistant([proposal]), user, assistant([])])).toBeNull()
    expect(
      latestEstimateProposal([user, assistant([proposal, { ...proposal, toolCallId: 'other' }])]),
    ).toBeNull()
    expect(
      latestEstimateProposal([
        user,
        assistant([
          {
            type: proposal.type,
            toolCallId: proposal.toolCallId,
            input: proposal.input,
            state: 'input-streaming',
          },
        ]),
      ]),
    ).toBeNull()
    expect(latestEstimateProposal([user, assistant([proposal]), assistant([])])).toBeNull()
  })
})
