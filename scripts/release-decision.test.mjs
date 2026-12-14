import { describe, expect, it } from 'vitest'

import { releaseShouldBumpPatch, releaseVersionForPush } from './release-decision.mjs'

describe('release decision', () => {
  it('bumps the patch when the package version is unchanged', () => {
    expect(releaseShouldBumpPatch('0.0.20', '0.0.20')).toBe(true)
  })

  it('retains manual versions and the first identifiable version', () => {
    expect(releaseShouldBumpPatch('0.0.20', '0.1.0')).toBe(false)
    expect(releaseShouldBumpPatch('', '0.0.20')).toBe(false)
  })

  it('rejects invalid input instead of generating an invalid release', () => {
    expect(() => releaseShouldBumpPatch('0.0.20', 'latest')).toThrow()
  })
})

describe('release version with prior tags', () => {
  it('skips orphaned patch tags without retagging them', () => {
    expect(releaseVersionForPush('0.0.137', '0.0.137', ['v0.0.138'])).toBe('0.0.139')
    expect(
      releaseVersionForPush('0.0.137', '0.0.137', [
        'v0.0.140',
        'v0.0.138',
        'v0.1.900',
        'v0.0.999-rc.1',
      ]),
    ).toBe('0.0.141')
  })

  it('keeps unused manual versions but rejects a manual collision', () => {
    expect(releaseVersionForPush('0.0.137', '0.1.0', ['v0.0.138'])).toBe('0.1.0')
    expect(() => releaseVersionForPush('0.0.137', '0.1.0', ['v0.1.0'])).toThrow('already has a tag')
  })
})
