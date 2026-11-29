const pageSize = 500

/** Fetch an ordered offset-paginated query. Include a unique final sort key. */
export async function fetchAllPages<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
  errorMessage?: string,
  options?: { continueUntilEmpty?: boolean },
): Promise<T[]> {
  const rows: T[] = []
  for (let offset = 0; ;) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1)
    if (error) throw new Error(errorMessage ?? error.message)
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length === 0 || (!options?.continueUntilEmpty && page.length < pageSize)) return rows
    // A server-side row limit may be smaller than the requested range.
    offset += page.length
  }
}
