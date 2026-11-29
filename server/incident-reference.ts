export const incidentReferenceHeader = 'X-Menoslios-Reference'

type IncidentDiagnostic = {
  area: string
  reason: string
  tenant?: string
  upstreamStatus?: number
}

const diagnostics = new Map<string, IncidentDiagnostic>()

export function newIncidentReference(diagnostic: IncidentDiagnostic) {
  const reference = crypto.randomUUID()
  // Per isolate, short handoff from the request handler to its Worker wrapper.
  // External callers never supply an identifier for this map.
  if (diagnostics.size >= 512) {
    const first = diagnostics.keys().next().value
    if (first) diagnostics.delete(first)
  }
  diagnostics.set(reference, diagnostic)
  return reference
}

export function incidentDiagnostic(reference: string | null, area: string) {
  if (!reference) return undefined
  const diagnostic = diagnostics.get(reference)
  return diagnostic?.area === area ? diagnostic : undefined
}
