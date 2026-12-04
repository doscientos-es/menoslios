import { z } from 'zod'

import { purchaseProposalSchema } from '../domain/chat-tools'

const key = 'menoslios.purchase-handoff.v1'
const imageSchema = z.object({
  name: z.string().min(1).max(120),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  data: z.string().min(1).max(1_500_000),
})
const handoffSchema = z.object({ suggestion: purchaseProposalSchema, image: imageSchema })

export type PurchaseHandoff = {
  suggestion: z.infer<typeof purchaseProposalSchema>
  file: File
}

/** Stages a reviewed AI suggestion and its source photo for the accounting form. */
export async function stagePurchaseHandoff(
  suggestion: z.infer<typeof purchaseProposalSchema>,
  imageUrl: string,
): Promise<void> {
  const response = await fetch(imageUrl)
  if (!response.ok) throw new Error('No se pudo recuperar la foto adjunta. Vuelve a adjuntarla.')
  const blob = await response.blob()
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type) || blob.size > 1_000_000)
    throw new Error('La foto no se puede pasar a Contabilidad. Adjunta una imagen JPG, PNG o WebP.')
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  const parsed = handoffSchema.safeParse({
    suggestion,
    image: { name: 'ticket.jpg', mimeType: blob.type, data: btoa(binary) },
  })
  if (!parsed.success)
    throw new Error('La propuesta ya no es válida. Pide a Lía que vuelva a leer el ticket.')
  sessionStorage.setItem(key, JSON.stringify(parsed.data))
}

/** Reads once so refreshes or repeated route renders cannot replay a purchase handoff. */
export function consumePurchaseHandoff(): PurchaseHandoff | null {
  const raw = sessionStorage.getItem(key)
  if (!raw) return null
  sessionStorage.removeItem(key)
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  const parsed = handoffSchema.safeParse(value)
  if (!parsed.success) return null
  const binary = atob(parsed.data.image.data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return {
    suggestion: parsed.data.suggestion,
    file: new File([bytes], parsed.data.image.name, { type: parsed.data.image.mimeType }),
  }
}
