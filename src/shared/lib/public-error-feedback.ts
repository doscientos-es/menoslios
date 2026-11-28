/** Only display references produced by the server. Never echo a response body as error copy. */
export function withSupportReference(message: string, headers?: Headers): string {
  const reference = headers?.get('X-Menoslios-Reference')
  if (
    !reference ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(reference)
  )
    return message
  return `${message} Referencia: ${reference}.`
}
