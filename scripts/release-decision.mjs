import { pathToFileURL } from 'node:url'

const numericVersion = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/

/** Preserve versions chosen in the PR; only bump on an ordinary push of the same version. */
export function releaseShouldBumpPatch(previous, current) {
  if (!numericVersion.test(current) || (previous && !numericVersion.test(previous))) {
    throw new Error('The release workflow requires a numeric major.minor.patch version.')
  }
  return previous === current
}

/** Advance beyond existing patch tags on the same release line; never move them. */
export function releaseVersionForPush(previous, current, tagNames) {
  const bump = releaseShouldBumpPatch(previous, current)
  if (!bump) {
    if (tagNames.includes(`v${current}`)) {
      throw new Error(`The manual version v${current} already has a tag. Choose an unused version.`)
    }
    return current
  }

  const [major, minor, patch] = current.split('.')
  const prefix = `v${major}.${minor}.`
  let latestPatch = BigInt(patch)
  for (const tag of tagNames) {
    if (!tag.startsWith(prefix)) continue
    const candidate = tag.slice(prefix.length)
    if (!/^(?:0|[1-9]\d*)$/.test(candidate)) continue
    const candidatePatch = BigInt(candidate)
    if (candidatePatch > latestPatch) latestPatch = candidatePatch
  }
  return `${major}.${minor}.${latestPatch + 1n}`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , previous, current, tags = ''] = process.argv
  if (previous === undefined || current === undefined)
    throw new Error('Pass the previous and current package versions.')
  const version = releaseVersionForPush(previous, current, tags.split(/\r?\n/))
  process.stdout.write(`bump_patch=${version !== current}\nrelease_version=${version}\n`)
}
