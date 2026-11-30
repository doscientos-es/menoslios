/** Direct URL filters and quoted terms in a PostgREST logic expression use different escaping. */
export function containsSearchPattern(value: string) {
  const sqlPattern = '%' + value.replace(/[\\%_]/g, (character) => `\\${character}`) + '%'
  return {
    sqlPattern,
    logicPattern: '"' + sqlPattern.replace(/[\\"]/g, (character) => `\\${character}`) + '"',
  }
}
