/** Short reasons that repeat in field work. Free text stays possible: this only saves typing. */
export const pendingReasonSuggestions = [
  'Sin acceso',
  'Cliente ausente',
  'Falta material',
  'Falta pieza',
  'No aplica',
  'Pendiente de autorización',
  'Por falta de tiempo',
] as const

export const pendingNoteMaxLength = 200

/** Text shown next to an unfinished check; a done check never shows a reason. */
export function checklistStatusLabel(item: { done: boolean; note?: string | undefined }): string {
  if (item.done) return 'Hecha'
  const note = item.note?.trim()
  return note ? `Pendiente (${note})` : 'Pendiente'
}

export function cleanPendingNote(value: string | undefined): string | undefined {
  const note = value?.trim().slice(0, pendingNoteMaxLength)
  return note ? note : undefined
}
