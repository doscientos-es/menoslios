import type { Role } from '@/features/auth'
import {
  buildAiPrompt,
  MAX_IMPORT_ROWS,
  normalizeHeader,
  type ImportSchema,
} from '@/shared/domain/table-import'

import { validWorkerDocumentId } from '../domain/worker-personal-data'
import type { TeamResult } from './team-actions'

/** `dni` only when the file has one; it is saved in the private record, never in auth metadata. */
export type TeamInvitation = { email: string; fullName: string; role: Role; dni?: string }

export const teamImportFields = ['Correo', 'Nombre', 'Rol', 'Número de identificación'] as const
const fields = teamImportFields
export type InvitationField = (typeof fields)[number]
export type TeamImportMapping = Partial<Record<InvitationField, number>>
/** Invitations go one by one (each one sends an email), so a batch is capped. */
export const MAX_TEAM_IMPORT_INVITATIONS = 100

export const teamImportSchema: ImportSchema<TeamInvitation> = {
  singular: 'persona',
  plural: 'personas del equipo',
  columns: [
    {
      label: 'Correo',
      aliases: ['Email', 'E-mail', 'Correo electrónico'],
      required: true,
      hint: 'Correo válido.',
      example: 'ana@example.test',
    },
    {
      label: 'Nombre',
      aliases: ['Nombre completo', 'Nombre y apellidos'],
      hint: 'Nombre opcional, entre 2 y 120 caracteres.',
      example: 'Ana Ejemplo',
    },
    {
      label: 'Rol',
      aliases: ['Perfil', 'Permisos'],
      hint: 'Usuario o Administrador. Vacío significa Usuario.',
      example: 'Usuario',
    },
    {
      label: 'Número de identificación',
      aliases: ['DNI', 'NIE', 'NIF', 'DNI/NIE', 'Documento de identidad', 'Número de documento'],
      hint: 'Opcional. DNI, NIE, pasaporte u otro documento, hasta 40 caracteres.',
      example: '12345678Z',
    },
  ],
  parse(row) {
    const email = (row['Correo'] ?? '').trim().toLowerCase()
    const fullName = (row['Nombre'] ?? '').trim()
    const role = (row['Rol'] ?? '').trim().toLowerCase()
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return { ok: false, error: 'Correo no válido.' }
    if (fullName && (fullName.length < 2 || fullName.length > 120))
      return { ok: false, error: 'El nombre debe tener entre 2 y 120 caracteres.' }
    if (!['', 'usuario', 'user', 'administrador', 'admin'].includes(role))
      return { ok: false, error: 'El rol debe ser Usuario o Administrador.' }
    const dni = (row['Número de identificación'] ?? '').trim()
    if (dni && !validWorkerDocumentId(dni))
      return { ok: false, error: 'El número de identificación no es válido.' }
    return {
      ok: true,
      value: {
        email,
        fullName,
        role: role === 'admin' || role === 'administrador' ? 'admin' : 'user',
        ...(dni ? { dni } : {}),
      },
    }
  },
  duplicateKeys: ({ email }) => [email],
}

// The phone is never imported: complete it in the private record.
const privateHeaders = new Set(['telefono', 'movil', 'phone'])

/** Prompt for ChatGPT that turns a big team file into several files that each fit one batch. */
export function buildTeamSplitPrompt(): string {
  return [
    buildAiPrompt(teamImportSchema),
    '',
    'Importante, tengo demasiadas personas para un solo archivo:',
    `- Divide el resultado en varios archivos CSV de como máximo ${MAX_TEAM_IMPORT_INVITATIONS} personas cada uno (sin contar la cabecera).`,
    '- Repite la fila de cabeceras al principio de cada archivo.',
    '- No repitas ninguna persona entre archivos y no dejes ninguna fuera.',
    '- Nómbralos personas-1.csv, personas-2.csv, etc., y dame un enlace de descarga para cada uno.',
  ].join('\n')
}

export function teamImportHeaders(table: string[][]) {
  const headerRow = table.findIndex((row) => row.some((cell) => cell.trim()))
  const headers = (table[headerRow] ?? []).slice(0, 200).flatMap((label, index) => {
    const clean = label.trim()
    return clean && !privateHeaders.has(normalizeHeader(clean)) ? [{ index, label: clean }] : []
  })
  return { headerRow, headers }
}

export function suggestTeamImportMapping(table: string[][]): TeamImportMapping {
  const { headers } = teamImportHeaders(table)
  const mapping: TeamImportMapping = {}
  for (const field of fields) {
    const column = teamImportSchema.columns.find((column) => column.label === field)
    const names = [field, ...(column?.aliases ?? [])].map(normalizeHeader)
    const matches = headers.filter((header) => names.includes(normalizeHeader(header.label)))
    if (matches.length === 1 && matches[0]) mapping[field] = matches[0].index
  }
  return mapping
}

export type TeamImportRow =
  | { line: number; status: 'ready'; invitation: TeamInvitation }
  | { line: number; status: 'duplicate' | 'invalid'; message: string }
export type ReadyTeamImportRow = Extract<TeamImportRow, { status: 'ready' }>
export type TeamImportPlan = { fatal: string } | { rows: TeamImportRow[] }

export function previewTeamImport(
  table: string[][],
  mapping: TeamImportMapping,
  existingEmails: readonly string[],
): TeamImportPlan {
  const { headerRow, headers } = teamImportHeaders(table)
  if (headerRow === -1) return { fatal: 'La hoja está vacía.' }
  const available = new Set(headers.map(({ index }) => index))
  const mapped = fields.flatMap((field) => {
    const index = mapping[field]
    return index === undefined ? [] : [index]
  })
  if (mapping.Correo === undefined) return { fatal: 'Elige la columna del correo.' }
  if (mapped.some((index) => !available.has(index)))
    return { fatal: 'Una columna elegida no es válida.' }
  if (new Set(mapped).size !== mapped.length)
    return { fatal: 'Usa una columna distinta para cada campo.' }
  const data = table
    .slice(headerRow + 1)
    .flatMap((cells, index) =>
      cells.some((cell) => cell.trim()) ? [{ cells, line: headerRow + index + 2 }] : [],
    )
  if (data.length === 0) return { fatal: 'La hoja solo tiene cabeceras, sin datos.' }
  if (data.length > MAX_IMPORT_ROWS)
    return { fatal: `La hoja tiene más de ${MAX_IMPORT_ROWS} filas. Divídela en varios archivos.` }

  const members = new Set(existingEmails.map((email) => email.trim().toLowerCase()))
  const countByEmail = new Map<string, number>()
  const emailIndex = mapping.Correo
  for (const { cells } of data) {
    const email = cells[emailIndex]?.trim().toLowerCase() ?? ''
    if (email) countByEmail.set(email, (countByEmail.get(email) ?? 0) + 1)
  }
  const rows: TeamImportRow[] = data.map(({ cells, line }) => {
    const item: Record<string, string> = {}
    for (const field of fields) {
      const index = mapping[field]
      item[field] = index === undefined ? '' : (cells[index] ?? '')
    }
    // Reserve the email even when another cell of its first row was invalid: never
    // send an ambiguously repeated address from the file.
    const email = item['Correo']?.trim().toLowerCase() ?? ''
    if (email && members.has(email))
      return { line, status: 'duplicate', message: 'La persona ya pertenece al equipo.' }
    if ((countByEmail.get(email) ?? 0) > 1)
      return { line, status: 'duplicate', message: 'El correo se repite en la hoja.' }
    const result = teamImportSchema.parse(item)
    return result.ok
      ? { line, status: 'ready', invitation: result.value }
      : { line, status: 'invalid', message: result.error }
  })
  return { rows }
}

export type TeamImportOutcome = {
  line: number
  status: 'invited' | 'added' | 'unconfirmed' | 'skipped' | 'not-attempted'
  message?: string
}

export async function sendTeamInvitations(
  rows: ReadyTeamImportRow[],
  existingEmails: readonly string[],
  send: (invitation: TeamInvitation) => Promise<TeamResult>,
  /** Called after each processed row, with how many of `rows` are done. */
  onProgress?: (done: number, total: number) => void,
): Promise<TeamImportOutcome[]> {
  const membership = new Set(existingEmails.map((email) => email.trim().toLowerCase()))
  const results: TeamImportOutcome[] = []
  let stopped = false
  for (const { line, invitation } of rows) {
    // The previous row is finished (or this is the first one): report before the next wait.
    if (!stopped) onProgress?.(results.length, rows.length)
    if (stopped) {
      results.push({ line, status: 'not-attempted' })
      continue
    }
    if (membership.has(invitation.email)) {
      results.push({ line, status: 'skipped', message: 'La persona ya pertenece al equipo.' })
      continue
    }
    try {
      const response = await send(invitation)
      if (response.ok && response.status) {
        results.push({ line, status: response.status })
        membership.add(invitation.email)
        continue
      }
      results.push({
        line,
        status: 'unconfirmed',
        message: response.ok ? 'El servidor no confirmó el resultado.' : response.message,
      })
    } catch {
      results.push({ line, status: 'unconfirmed', message: 'Se perdió la respuesta del servidor.' })
    }
    // A timeout or a failure can occur after sending the email but before adding
    // membership. Never retry automatically or pretend that nothing was sent.
    stopped = true
  }
  onProgress?.(rows.length, rows.length)
  return results
}
