import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'

import type { Client, Estimate } from '@/shared/domain/types'

import { chatRequestBody, estimateContext } from './chat-request'

const clientId = '53dc7a50-4448-487b-ad1b-2d27cfdb8a22'
const estimateId = 'b09c0aa0-04b2-4a7a-bb51-ebc48792f843'
const client = { id: clientId, tenantId: 't', name: 'Alberto'.repeat(60) } as Client
const line = (index: number) => ({
  id: `line-${index}`,
  description: 'x'.repeat(300),
  quantity: 2,
  unit: 'h',
  unitPriceCents: 1000,
})
const estimate = {
  id: estimateId,
  tenantId: 't',
  clientId,
  title: 'T'.repeat(300),
  number: 'P-1',
  lines: Array.from({ length: 12 }, (_, index) => line(index)),
} as unknown as Estimate
const message = (id: string, role: 'user' | 'assistant', text: string): UIMessage => ({
  id,
  role,
  parts: [{ type: 'text', text }],
})
const base = {
  tenantId: 't',
  messages: [message('u1', 'user', 'Hola')],
  dismissed: new Set<string>(),
  transcripts: new Map<string, string>(),
  completed: new Set<string>(),
  pathname: '/',
  data: { clients: [client], estimates: [estimate] },
  estimate: undefined,
}

describe('contexto del presupuesto abierto', () => {
  it('no envía nada sin presupuesto abierto', () => {
    expect(estimateContext(undefined, [client])).toBeNull()
  })

  it('recorta textos, cuenta solo diez partidas y avisa de que hay más', () => {
    const context = estimateContext(estimate, [client])
    expect(context?.title).toHaveLength(200)
    expect(context?.clientName).toHaveLength(200)
    expect(context?.lines).toHaveLength(10)
    expect(context?.lines[0]?.description).toHaveLength(200)
    expect(context?.moreLines).toBe(true)
  })

  it('usa null si el cliente del presupuesto no se conoce', () => {
    expect(estimateContext(estimate, [])?.clientName).toBeNull()
  })
})

describe('cuerpo de la petición a Lía', () => {
  it('envía la conversación, sin contexto ni pantalla cuando no hay ninguno', () => {
    const body = chatRequestBody(base)
    expect(body.tenantId).toBe('t')
    expect(body.messages.map(({ id }) => id)).toEqual(['u1'])
    expect(body.context).toBeNull()
    expect(body).not.toHaveProperty('focus')
  })

  it('añade la pantalla abierta y el presupuesto abierto', () => {
    const body = chatRequestBody({ ...base, pathname: `/clientes/${clientId}`, estimate })
    expect(body.focus).toMatchObject({ type: 'cliente', id: clientId })
    expect(body.context?.id).toBe(estimateId)
  })

  it('no envía pantalla si no hay ruta (render en servidor)', () => {
    expect(chatRequestBody({ ...base, pathname: null })).not.toHaveProperty('focus')
  })

  it('descarta los turnos fallidos que el usuario cerró', () => {
    const messages = [message('bad', 'user', 'Falló'), message('u2', 'user', 'Reintento')]
    const body = chatRequestBody({ ...base, messages, dismissed: new Set(['bad']) })
    expect(body.messages.map(({ id }) => id)).toEqual(['u2'])
  })
})
