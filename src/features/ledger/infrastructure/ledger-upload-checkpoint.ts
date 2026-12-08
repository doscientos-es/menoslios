const ttlMs = 24 * 60 * 60 * 1000

export const resumableLedgerChunkSize = 6 * 1024 * 1024

type Scope = { userId: string; tenantId: string; id: string }
export type LedgerUploadCheckpoint = {
  attachmentId: string
  fingerprint: string
  expiresAt: number
  uploadUrl: string | null
}

function key({ userId, tenantId, id }: Scope) {
  return `menoslios:ledger-upload:${JSON.stringify([userId, tenantId, id])}`
}

export function readLedgerUploadCheckpoint(scope: Scope): LedgerUploadCheckpoint | null {
  try {
    const raw = sessionStorage.getItem(key(scope))
    if (!raw) return null
    const checkpoint = JSON.parse(raw) as Partial<LedgerUploadCheckpoint> | null
    if (
      checkpoint &&
      typeof checkpoint.attachmentId === 'string' &&
      /^[\da-f-]{36}$/.test(checkpoint.attachmentId) &&
      typeof checkpoint.fingerprint === 'string' &&
      /^[\da-f]{64}$/.test(checkpoint.fingerprint) &&
      typeof checkpoint.expiresAt === 'number' &&
      Number.isFinite(checkpoint.expiresAt) &&
      checkpoint.expiresAt > Date.now() &&
      checkpoint.expiresAt <= Date.now() + ttlMs &&
      (checkpoint.uploadUrl === null || typeof checkpoint.uploadUrl === 'string')
    ) {
      return {
        attachmentId: checkpoint.attachmentId,
        fingerprint: checkpoint.fingerprint,
        expiresAt: checkpoint.expiresAt,
        uploadUrl: checkpoint.uploadUrl,
      }
    }
    sessionStorage.removeItem(key(scope))
  } catch {
    // Closing a tab or a browser blocking storage must not block uploads.
  }
  return null
}

export function saveLedgerUploadCheckpoint(scope: Scope, checkpoint: LedgerUploadCheckpoint) {
  try {
    sessionStorage.setItem(key(scope), JSON.stringify(checkpoint))
    return true
  } catch {
    return false
  }
}

export function clearLedgerUploadCheckpoint(scope: Scope) {
  try {
    sessionStorage.removeItem(key(scope))
  } catch {
    // Upload may have succeeded even if browser storage is unavailable.
  }
}

export async function makeLedgerUploadFingerprint(file: File) {
  // At most the existing 15 MiB limit, checked before hashing. Neither bytes nor filename are stored.
  const contentHash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const metadata = new TextEncoder().encode(JSON.stringify([file.name, file.type, file.size]))
  const input = new Uint8Array(contentHash.byteLength + metadata.length)
  input.set(new Uint8Array(contentHash))
  input.set(metadata, contentHash.byteLength)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', input)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export function ledgerUploadExpiration() {
  return Date.now() + ttlMs
}
