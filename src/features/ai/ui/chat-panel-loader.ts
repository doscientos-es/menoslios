/** Share warm-up and render requests, but never keep a rejected load in our cache. */
export function createChatPanelLoader<T>(load: () => Promise<T>) {
  let pending: Promise<T> | undefined

  return () => {
    pending ??= Promise.resolve()
      .then(load)
      .catch((error: unknown) => {
        pending = undefined
        throw error
      })
    return pending
  }
}
