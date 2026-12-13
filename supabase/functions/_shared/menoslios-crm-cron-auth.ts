import { isCronAuthorized } from './cron-auth.ts'

export function isMenosliosCrmCronAuthorized(
  request: Request,
  readEnv: (name: string) => string | undefined,
): boolean {
  const secret = readEnv('MENOSLIOS_CRM_CRON_SECRET')
  return (
    typeof secret === 'string' &&
    secret.length === 64 &&
    /^[0-9a-f]+$/.test(secret) &&
    isCronAuthorized(request, secret)
  )
}
