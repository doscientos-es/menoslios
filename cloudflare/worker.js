import { createServer } from 'node:http'

import { handleAsNodeRequest } from 'cloudflare:node'

import aiChat from '../api/ai_chat'
import aiSuggestion from '../api/ai_suggestion'
import customerPortal from '../api/customer_portal'
import stripeAuthorize from '../api/stripe_connect_authorize'
import stripeCallback from '../api/stripe_connect_callback'
import stripeWebhook from '../api/stripe_connect_webhook'
import reportPdf from '../api/visit_report_pdf'
import reportPdfWorker from '../api/visit_report_pdf_worker'
import { googleContactsApi } from '../server/google-contacts/http.ts'
import { processSupplierInvoiceOcr } from '../server/supplier-invoices/ocr-worker.ts'
import { interventionIntake } from './intervention-intake.js'
import { recordFinalFailure } from './open-incidents.js'
import { publicPricing } from './public-pricing.js'

const handlers = {
  '/api/ai_chat': aiChat,
  '/api/ai_suggestion': aiSuggestion,
  '/api/customer_portal': customerPortal,
  '/api/stripe_connect_authorize': stripeAuthorize,
  '/api/stripe_connect_callback': stripeCallback,
  '/api/stripe_connect_webhook': stripeWebhook,
  '/api/visit_report_pdf': reportPdf,
  '/api/visit_report_pdf_worker': reportPdfWorker,
}
const server = createServer((request, response) => {
  const path = new URL(request.url, 'https://worker.invalid').pathname
  const handler = Object.hasOwn(handlers, path) ? handlers[path] : undefined
  if (!handler) {
    response.writeHead(404, { 'Content-Type': 'application/json' })
    response.end('{"error":"not_found"}')
    return
  }
  Promise.resolve(handler(request, response)).catch(() => {
    if (!response.headersSent) response.writeHead(500, { 'Content-Type': 'application/json' })
    response.end('{"error":"unavailable"}')
  })
})
server.listen(8080)
export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(processSupplierInvoiceOcr(env))
  },
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    let response
    try {
      if (pathname.startsWith('/api/intervention-request/')) {
        response = await interventionIntake(request, env)
      } else if (pathname.startsWith('/api/google-contacts/')) {
        response = await googleContactsApi(request, env)
      } else if (pathname === '/api/public-pricing') {
        response = await publicPricing(request, env)
      } else {
        response = await handleAsNodeRequest(8080, request)
      }
    } catch {
      response = Response.json(
        { error: 'unavailable' },
        {
          status: 500,
          headers: { 'Cache-Control': 'no-store' },
        },
      )
    }
    return recordFinalFailure(pathname, response, env, ctx)
  },
}
