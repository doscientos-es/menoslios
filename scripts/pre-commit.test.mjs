import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const root = process.cwd()
const repositories = []

function command(cwd, executable, args) {
  // Git hooks export repository-specific variables. Never pass them to the
  // temporary repository or a test can modify the caller's index or branch.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('GIT_')),
  )
  // The sandbox git wrapper strips core.hooksPath from repo config and
  // forces hooks off; a caller -c wins over it by design, so pass the
  // hooks path on every git invocation instead of relying on `git config`.
  // In CI (no wrapper) this is equivalent to the config the test used
  // to set. A later -c in args still wins, so the baseline commit below
  // keeps hooks off with core.hooksPath=.git/hooks.
  if (executable === 'git') args = ['-c', 'core.hooksPath=.githooks', ...args]
  const result = spawnSync(executable, args, {
    cwd,
    encoding: 'utf8',
    env: { ...env, PATH: `${join(cwd, 'bin')}${delimiter}${process.env.PATH}` },
  })
  if (result.error) throw result.error
  return result
}

function git(cwd, ...args) {
  const result = command(cwd, 'git', args)
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout
}

function repository() {
  const cwd = mkdtempSync(join(tmpdir(), 'abaco-pre-commit-'))
  repositories.push(cwd)
  mkdirSync(join(cwd, '.githooks'))
  mkdirSync(join(cwd, 'bin'))
  writeFileSync(
    join(cwd, 'bin', 'pnpm'),
    '#!/bin/sh\nprintf "%s\\n" "$*" >> pnpm-called\n[ "$1" = "typecheck" ]\n',
  )
  chmodSync(join(cwd, 'bin', 'pnpm'), 0o755)
  for (const file of ['pre-commit', 'pre-commit.mjs', 'pre-push']) {
    copyFileSync(join(root, '.githooks', file), join(cwd, '.githooks', file))
  }
  chmodSync(join(cwd, '.githooks', 'pre-commit'), 0o755)
  chmodSync(join(cwd, '.githooks', 'pre-push'), 0o755)
  symlinkSync(resolve(root, 'node_modules'), join(cwd, 'node_modules'), 'junction')
  writeFileSync(
    join(cwd, 'package.json'),
    JSON.stringify({ scripts: { quality: 'node -e "process.exit(0)"' } }),
  )
  writeFileSync(
    join(cwd, '.oxlintrc.json'),
    JSON.stringify({ rules: { 'no-useless-escape': 'error', 'no-debugger': 'warn' } }),
  )
  writeFileSync(join(cwd, 'source.js'), 'console.log("original")\n')
  writeFileSync(join(cwd, 'unrelated.js'), 'console.log("original")\n')
  git(cwd, 'init', '-q')
  git(cwd, 'config', 'user.name', 'Hook Test')
  git(cwd, 'config', 'user.email', 'hook-test@example.invalid')
  git(cwd, 'add', 'source.js', 'unrelated.js')
  git(cwd, '-c', 'core.hooksPath=.git/hooks', 'commit', '-qm', 'baseline')
  return cwd
}

afterEach(() => {
  for (const cwd of repositories.splice(0)) rmSync(cwd, { recursive: true, force: true })
})

describe('pre-commit automatic fixes', () => {
  it('commits automatic fixes and suggestions without staging unrelated changes', () => {
    const cwd = repository()
    writeFileSync(join(cwd, 'source.js'), 'debugger;\nconst value="\\#"; console.log(value);\n')
    writeFileSync(join(cwd, 'unrelated.js'), 'const unchanged   =  1;\n')
    git(cwd, 'add', 'source.js')

    const result = command(cwd, 'git', ['commit', '-m', 'fix'])
    expect(result.status, result.stderr + result.stdout).toBe(0)
    expect(existsSync(join(cwd, 'pnpm-called'))).toBe(false)
    const committed = git(cwd, 'show', 'HEAD:source.js')
    expect(committed).not.toContain('debugger')
    expect(committed).toContain("const value = '#'")
    expect(readFileSync(join(cwd, 'source.js'), 'utf8')).toBe(committed)
    expect(readFileSync(join(cwd, 'unrelated.js'), 'utf8')).toBe('const unchanged   =  1;\n')
    expect(git(cwd, 'diff', '--name-only').trim()).toBe('unrelated.js')
  }, 30000)

  it('rejects partial staging without changing the index or working file', () => {
    const cwd = repository()
    writeFileSync(join(cwd, 'source.js'), 'const staged=1;\n')
    git(cwd, 'add', 'source.js')
    writeFileSync(join(cwd, 'source.js'), 'const staged=1;\nconst unstaged=2;\n')
    const before = git(cwd, 'show', ':source.js')

    const result = command(cwd, 'git', ['commit', '-m', 'partial'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Partially staged files')
    expect(git(cwd, 'show', ':source.js')).toBe(before)
    expect(readFileSync(join(cwd, 'source.js'), 'utf8')).toBe(
      'const staged=1;\nconst unstaged=2;\n',
    )
  }, 30000)

  it('blocks the commit when lint reports an unfixable error', () => {
    const cwd = repository()
    writeFileSync(join(cwd, '.oxlintrc.json'), JSON.stringify({ rules: { 'no-eval': 'error' } }))
    const source = 'eval("1 + 1");\n'
    writeFileSync(join(cwd, 'source.js'), source)
    git(cwd, 'add', 'source.js')

    const result = command(cwd, 'git', ['commit', '-m', 'invalid'])
    expect(result.status).not.toBe(0)
    expect(result.stdout + result.stderr).toContain('no-eval')
    expect(git(cwd, 'show', ':source.js')).toBe(source)
  }, 30000)

  it('refuses glob-like filenames rather than modifying other files', () => {
    const cwd = repository()
    writeFileSync(join(cwd, '[item].js'), 'const value=1;\n')
    git(cwd, 'add', '--', '[item].js')

    const result = command(cwd, 'git', ['commit', '-m', 'glob'])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('glob-like filename')
    expect(readFileSync(join(cwd, '[item].js'), 'utf8')).toBe('const value=1;\n')
  }, 30000)

  it('runs typecheck once when pushing multiple commits', () => {
    const cwd = repository()
    git(cwd, 'init', '--bare', '-q', 'remote.git')
    git(cwd, 'remote', 'add', 'origin', join(cwd, 'remote.git'))
    for (const value of [1, 2]) {
      writeFileSync(join(cwd, 'source.js'), `console.log(${value})\n`)
      git(cwd, 'add', 'source.js')
      git(cwd, '-c', 'core.hooksPath=.git/hooks', 'commit', '-qm', `change ${value}`)
    }
    const result = command(cwd, 'git', ['push', 'origin', 'HEAD:refs/heads/main'])
    expect(result.status, result.stderr + result.stdout).toBe(0)
    expect(readFileSync(join(cwd, 'pnpm-called'), 'utf8').trim()).toBe('typecheck')
    expect(git(cwd, '--git-dir', 'remote.git', 'rev-parse', 'refs/heads/main').trim()).toBe(
      git(cwd, 'rev-parse', 'HEAD').trim(),
    )
  }, 30000)

  it('blocks the push if typecheck fails', () => {
    const cwd = repository()
    git(cwd, 'init', '--bare', '-q', 'remote.git')
    git(cwd, 'remote', 'add', 'origin', join(cwd, 'remote.git'))
    writeFileSync(join(cwd, 'bin', 'pnpm'), '#!/bin/sh\nexit 7\n')
    const result = command(cwd, 'git', ['push', 'origin', 'HEAD:refs/heads/main'])
    expect(result.status).not.toBe(0)
    expect(
      command(cwd, 'git', ['--git-dir', 'remote.git', 'rev-parse', '--verify', 'refs/heads/main'])
        .status,
    ).not.toBe(0)
  }, 30000)
})
