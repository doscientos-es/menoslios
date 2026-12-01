const key = 'menoslios:estimate-review:v1'

export function getEstimateHandoff(): string | null {
  try {
    return globalThis.sessionStorage.getItem(key)
  } catch {
    // A blocked or unavailable storage must not break in-app navigation.
    return null
  }
}

export function setEstimateHandoff(value: string) {
  try {
    globalThis.sessionStorage.setItem(key, value)
  } catch {
    // The provider still holds the proposal in memory.
  }
}

export function clearEstimateHandoff() {
  try {
    globalThis.sessionStorage.removeItem(key)
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
