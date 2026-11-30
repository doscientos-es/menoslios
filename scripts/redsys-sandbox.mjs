import { randomUUID } from 'node:crypto'
// Local-only Redsys exercise. Deliberately not a deployment entry point.
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'

import {
  firstPaymentForm,
  isSuccess,
  newMerchantOrder,
  readNotification,
  redsysTerminalMatches,
} from '../supabase/functions/_shared/redsys.ts'

const HOST = '127.0.0.1'
const GATEWAY = 'https://sis-t.redsys.es:25443/sis/realizarPago'
const MAX_BODY_BYTES = 8192
const MAX_OPERATIONS = 20
const AMOUNT_CENTS = 249

// Generic terminal and key published by Redsys. Never read a production .env file.
const config = Object.freeze({
  currency: '978',
  environment: 'test',
  merchantCode: '999008881',
  secretKey: 'sq7HjrUOBfKmC576ILgskD5srU870gJ7',
  terminal: '001',
})

function newPayment(origin, order, notifyPath) {
  const form = firstPaymentForm({
    config,
    order,
    amountCents: AMOUNT_CENTS,
    notifyUrl: origin + notifyPath,
    okUrl: origin + '/return/' + order + '/ok',
    koUrl: origin + '/return/' + order + '/ko',
  })
  if (form.url !== GATEWAY) throw new Error('Se ha bloqueado un destino distinto del sandbox')
  return {
    Ds_SignatureVersion: form.signatureVersion,
    Ds_MerchantParameters: form.merchantParameters,
    Ds_Signature: form.signature,
  }
}

function html(res, title, body, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy':
      "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://sis-t.redsys.es:25443",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(
    '<!doctype html><html lang="es"><meta charset="utf-8"><title>' +
      title +
      '</title><h1>Menos Líos · Redsys de pruebas</h1>' +
      body +
      '</html>',
  )
}

function json(res, status, value) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

async function readFields(req) {
  const type = req.headers['content-type']?.split(';')[0]?.trim()
  if (type !== 'application/json' && type !== 'application/x-www-form-urlencoded') return null
  const chunks = []
  let size = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) return null
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  try {
    if (type === 'application/json') {
      const body = JSON.parse(raw)
      return body && typeof body === 'object' && !Array.isArray(body) ? body : null
    }
    return Object.fromEntries(new URLSearchParams(raw))
  } catch {
    return null
  }
}

export function createSandbox() {
  const operations = new Map()
  const notifyPath = '/notify/' + randomUUID()
  async function handle(req, res) {
    try {
      const origin = 'http://' + HOST + ':' + server.address().port
      if (req.headers.host !== new URL(origin).host) {
        return json(res, 400, { error: 'Host no válido' })
      }

      const path = new URL(req.url, origin).pathname
      if (req.method === 'GET' && path === '/') {
        return html(
          res,
          'Pago de pruebas',
          '<p>No uses tarjetas reales. No se cobra ni se crea una factura.</p>' +
            '<p><a href="https://pagosonline.redsys.es/desarrolladores-inicio/integrate-con-nosotros/tarjetas-y-entornos-de-prueba/">Tarjetas ficticias oficiales de Redsys</a></p>' +
            '<form action="/checkout" method="post"><button>Probar un pago de 2,49 €</button></form>',
        )
      }

      if (req.method === 'POST' && path === '/checkout') {
        if (req.headers.origin !== origin) return json(res, 403, { error: 'Origen no válido' })
        if (operations.size >= MAX_OPERATIONS) {
          return json(res, 429, { error: 'Reinicia la prueba para generar más pedidos' })
        }

        let order
        do order = newMerchantOrder()
        while (operations.has(order))
        const fields = newPayment(origin, order, notifyPath)
        operations.set(order, 'pending')
        const inputs = Object.entries(fields)
          .map(([key, value]) => '<input type="hidden" name="' + key + '" value="' + value + '">')
          .join('')
        return html(
          res,
          'Ir al sandbox oficial',
          '<p>Pedido ficticio de 2,49 €. El formulario solo puede ir al sandbox oficial.</p>' +
            '<form action="' +
            GATEWAY +
            '" method="post">' +
            inputs +
            '<button>Ir a Redsys de pruebas</button></form>',
        )
      }

      const returned = /^\/return\/([A-Z0-9]{12})\/(ok|ko)$/.exec(path)
      if (req.method === 'GET' && returned && operations.has(returned[1])) {
        const state = operations.get(returned[1])
        const label = {
          pending: 'Sin notificación firmada. La vuelta del navegador no confirma el pago.',
          approved: 'Pago ficticio confirmado mediante notificación firmada.',
          declined: 'Pago ficticio rechazado mediante notificación firmada.',
        }[state]
        return html(
          res,
          'Resultado de la prueba',
          '<p>' + label + '</p><p><a href="/">Nueva prueba</a></p>',
        )
      }

      if (req.method === 'POST' && path === notifyPath) {
        const body = await readFields(req)
        const notice =
          body?.Ds_SignatureVersion === 'HMAC_SHA512_V2' &&
          typeof body.Ds_MerchantParameters === 'string' &&
          typeof body.Ds_Signature === 'string'
            ? readNotification(config, body.Ds_MerchantParameters, body.Ds_Signature)
            : null
        if (!notice) return json(res, 400, { error: 'Aviso o firma no válidos' })
        if (
          notice.merchantCode !== config.merchantCode ||
          notice.currency !== config.currency ||
          !redsysTerminalMatches(notice.terminal, config.terminal) ||
          notice.amountCents !== AMOUNT_CENTS ||
          !/^\d{1,4}$/.test(notice.code)
        )
          return json(res, 400, { error: 'Contexto del aviso no válido' })
        const existing = operations.get(notice.order)
        if (!existing) return json(res, 404, { error: 'Pedido desconocido' })
        const state = isSuccess(notice.code) ? 'approved' : 'declined'
        if (existing !== 'pending' && existing !== state) {
          return json(res, 409, { error: 'El pedido ya se resolvió con otro resultado' })
        }
        operations.set(notice.order, state)
        return json(res, 200, { state, repeated: existing === state })
      }

      return json(res, 404, { error: 'Ruta no encontrada' })
    } catch {
      if (!res.headersSent) return json(res, 500, { error: 'No se pudo completar la prueba' })
      res.end()
    }
  }
  const server = createServer((req, res) => {
    void handle(req, res)
  })

  return {
    async start(port) {
      await new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, HOST, () => {
          server.off('error', reject)
          resolve()
        })
      })
      return 'http://' + HOST + ':' + server.address().port
    },
    close() {
      return new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    },
  }
}

export async function probeSandbox(fetcher = fetch) {
  const fields = newPayment('http://' + HOST + ':4178', newMerchantOrder(), '/probe/notify')
  const result = await fetcher(GATEWAY, {
    method: 'POST',
    body: new URLSearchParams(fields),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  })
  if (!result.ok) throw new Error('El sandbox devolvió HTTP ' + result.status)
  const body = await result.text()
  if (!/name=["']formTarjeta["']/i.test(body) || !/id=["']card-number["']/i.test(body)) {
    throw new Error('El sandbox no devolvió el formulario de tarjeta')
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      probe: { type: 'boolean', default: false },
      port: { type: 'string', default: '4178' },
    },
  })
  try {
    if (values.probe) {
      await probeSandbox()
      process.stdout.write(
        'Redsys de pruebas aceptó la solicitud firmada y devolvió la pantalla de tarjeta.\n' +
          'No se introdujo una tarjeta ni se confirmó ninguna autorización.\n',
      )
    } else {
      if (!/^\d+$/.test(values.port) || Number(values.port) < 1024 || Number(values.port) > 65535) {
        throw new Error('Selecciona un puerto libre entre 1024 y 65535')
      }
      const origin = await createSandbox().start(Number(values.port))
      process.stdout.write('Prueba aislada de Redsys: ' + origin + '\n')
    }
  } catch (error) {
    process.stderr.write(
      (error instanceof Error ? error.message : 'La prueba de Redsys ha fallado') + '\n',
    )
    process.exitCode = 1
  }
}
