import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { migrationTestGlobs } from './migration-test-globs.ts'

const root = process.cwd()

function globToRegExp(glob) {
  // Supports **/, * and {a,b}: enough for migration-test-globs.ts.
  let out = ''
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (glob.startsWith('**/', i)) {
      out += '(?:.*/)?'
      i += 2
    } else if (ch === '*') {
      out += '[^/]*'
    } else if (ch === '{') {
      const end = glob.indexOf('}', i)
      out += `(?:${glob
        .slice(i + 1, end)
        .split(',')
        .join('|')})`
      i = end
    } else if ('.+^$()|[]\\'.includes(ch)) {
      out += `\\${ch}`
    } else {
      out += ch
    }
  }
  return new RegExp(`^${out}$`)
}

function* testFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* testFiles(path)
    else if (/\.test\.(ts|tsx|mjs)$/.test(entry.name)) yield path
  }
}

describe('migration test split', () => {
  it('every test file that imports PGlite is listed in migration-test-globs.ts', () => {
    const patterns = migrationTestGlobs.map(globToRegExp)
    const missing = []
    for (const dir of ['src', 'server', 'supabase']) {
      for (const file of testFiles(join(root, dir))) {
        const relative = file.slice(root.length + 1)
        if (
          readFileSync(file, 'utf8').includes("from '@electric-sql/pglite'") &&
          !patterns.some((pattern) => pattern.test(relative))
        ) {
          missing.push(relative)
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('every listed pattern matches at least one test file', () => {
    const files = []
    for (const dir of ['src', 'server', 'supabase']) files.push(...testFiles(join(root, dir)))
    const relative = files.map((file) => file.slice(root.length + 1))
    const stale = migrationTestGlobs.filter(
      (glob) => !relative.some((file) => globToRegExp(glob).test(file)),
    )
    expect(stale).toEqual([])
  })
})
