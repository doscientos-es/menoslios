export const mcpOrigin = 'https://mcp.menoslios.com'
export const consentPagePath = '/conexion-chatgpt'
export const consentApiPath = '/decision'
export const mcpEstimateReviewPath = '/estimate-review'
export const mcpWorkReviewPath = '/work-review'
export const oauthClientId = 'https://chatgpt.com/oauth/client.json'
export const oauthCallback = 'https://chatgpt.com/connector_platform_oauth_redirect'

const consentHandle = /^[A-Za-z0-9._~-]{16,200}$/
export const validConsentHandle = (handle: string) => consentHandle.test(handle)

export function isChatGptCallback(redirectTo: string) {
  try {
    const target = new URL(redirectTo)
    return (
      `${target.origin}${target.pathname}` === oauthCallback &&
      !target.username &&
      !target.password &&
      !target.hash
    )
  } catch {
    return false
  }
}
