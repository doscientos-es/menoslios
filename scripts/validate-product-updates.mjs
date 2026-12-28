import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const image = /^\/novedades\/[a-z0-9-]+\.(?:png|webp|jpe?g)$/
const categories = new Set(['feature', 'improvement', 'fix'])

function plain(value, max) {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= max &&
    !/[<>]/.test(value)
  )
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value
}

export function validateUpdates(entries, publicRoot) {
  if (!Array.isArray(entries)) throw new Error('Expected an array of published updates')
  const ids = new Set()
  for (const entry of entries) {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Object.keys(entry).some(
        (key) => !['id', 'date', 'category', 'title', 'description', 'image'].includes(key),
      )
    )
      throw new Error('Invalid entry fields')
    if (typeof entry.id !== 'string' || !slug.test(entry.id) || ids.has(entry.id))
      throw new Error('Invalid or duplicate ID')
    ids.add(entry.id)
    if (
      !validDate(entry.date) ||
      !categories.has(entry.category) ||
      !plain(entry.title, 120) ||
      !plain(entry.description, 1600)
    )
      throw new Error('Invalid date, category or editorial text')
    if (entry.image !== undefined) {
      if (
        !entry.image ||
        Object.keys(entry.image).some((key) => !['src', 'alt'].includes(key)) ||
        typeof entry.image.src !== 'string' ||
        !image.test(entry.image.src) ||
        !plain(entry.image.alt, 200)
      )
        throw new Error('Invalid screenshot path or alt')
      if (!existsSync(resolve(publicRoot, '.' + entry.image.src)))
        throw new Error('Screenshot does not exist: ' + entry.image.src)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [file, publicRoot = 'public'] = process.argv.slice(2)
  if (!file) throw new Error('Usage: node validate.mjs <updates.json> [public directory]')
  validateUpdates(JSON.parse(readFileSync(file, 'utf8')), publicRoot)
  process.stdout.write('Product updates validated\n')
}
