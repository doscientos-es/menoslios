import assert from 'node:assert/strict'
import { createCipheriv, createHmac } from 'node:crypto'
import { test } from 'node:test'

import { createSandbox, probeSandbox } from './redsys-sandbox.mjs'

const readParameters = (parameters) =>
  JSON.parse(Buffer.from(parameters, 'base64url').toString('utf8'))

function signedNotice(order, overrides = {}) {
  const body = {
    Ds_Order: order,
    Ds_Response: '0000',
    Ds_Amount: '249',
    Ds_MerchantCode: '999008881',
    Ds_Terminal: '1',
    Ds_Currency: '978',
    ...overrides,
  }
  const parameters = Buffer.from(JSON.stringify(body)).toString('base64url')
  // Independent callback fixture using the official public test key and documented algorithm.
  const cipher = createCipheriv('aes-128-cbc', 'sq7HjrUOBfKmC576', Buffer.alloc(16))
  const orderKey = Buffer.concat([cipher.update(body.Ds_Order, 'utf8'), cipher.final()]).toString(
    'base64',
  )
  return {
    Ds_SignatureVersion: 'HMAC_SHA512_V2',
    Ds_MerchantParameters: parameters,
    Ds_Signature: createHmac('sha512', orderKey).update(parameters).digest('base64url'),
  }
}

await test('probe pins the official sandbox with no redirects and requires its card form', async () => {
  await probeSandbox(async (url, request) => {
    assert.equal(url, 'https://sis-t.redsys.es:25443/sis/realizarPago')
    assert.equal(request.redirect, 'error')
    assert.equal(request.method, 'POST')
    assert.equal(request.body.get('Ds_SignatureVersion'), 'HMAC_SHA512_V2')
    const fields = readParameters(request.body.get('Ds_MerchantParameters'))
    assert.equal(fields.DS_MERCHANT_MERCHANTCODE, '999008881')
    assert.equal(fields.DS_MERCHANT_COF_TYPE, 'R')
    assert.equal(new URL(fields.DS_MERCHANT_MERCHANTURL).hostname, '127.0.0.1')
    return new Response('<form name="formTarjeta"><input id="card-number"></form>')
  })
  await assert.rejects(
    probeSandbox(async () => new Response('Error SIS')),
    /formulario/,
  )
})

await test('only matching signed notices settle the isolated checkout; a replay is idempotent', async (t) => {
  const sandbox = createSandbox()
  const origin = await sandbox.start(0)
  t.after(() => sandbox.close())
  assert.equal((await fetch(origin)).headers.get('referrer-policy'), 'same-origin')
  assert.equal((await fetch(origin + '/checkout', { method: 'POST' })).status, 403)

  const checkout = async () => {
    const response = await fetch(origin + '/checkout', {
      method: 'POST',
      headers: { Origin: origin },
    })
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /action="https:\/\/sis-t\.redsys\.es:25443\/sis\/realizarPago"/)
    const fields = readParameters(/name="Ds_MerchantParameters" value="([^"]+)"/.exec(html)[1])
    assert.equal(fields.DS_MERCHANT_IDENTIFIER, 'REQUIRED')
    assert.equal(fields.DS_MERCHANT_COF_INI, 'S')
    assert.equal(fields.DS_MERCHANT_MERCHANTCODE, '999008881')
    assert.equal(new URL(fields.DS_MERCHANT_MERCHANTURL).origin, origin)
    return fields
  }
  const first = await checkout()
  const notify = (data, format = 'application/json') =>
    fetch(first.DS_MERCHANT_MERCHANTURL, {
      method: 'POST',
      headers: { 'Content-Type': format },
      body: format === 'application/json' ? JSON.stringify(data) : new URLSearchParams(data),
    })
  const portal = (url) => fetch(url).then((r) => r.text())

  assert.match(await portal(first.DS_MERCHANT_URLOK), /Sin notificación firmada/)
  const accepted = signedNotice(first.DS_MERCHANT_ORDER)
  assert.equal((await notify({ ...accepted, Ds_Signature: 'wrong' })).status, 400)
  assert.equal(
    (await notify(signedNotice(first.DS_MERCHANT_ORDER, { Ds_Amount: '250' }))).status,
    400,
  )
  assert.equal(
    (await notify(signedNotice(first.DS_MERCHANT_ORDER, { Ds_MerchantCode: '999999999' }))).status,
    400,
  )
  assert.equal((await notify(signedNotice('0000AABBCCDD'))).status, 404)
  assert.match(await portal(first.DS_MERCHANT_URLOK), /Sin notificación firmada/)
  assert.deepEqual(await (await notify(accepted, 'application/x-www-form-urlencoded')).json(), {
    state: 'approved',
    repeated: false,
  })
  assert.deepEqual(await (await notify(accepted)).json(), { state: 'approved', repeated: true })
  assert.match(await portal(first.DS_MERCHANT_URLOK), /Pago ficticio confirmado/)
  assert.equal(
    (await notify(signedNotice(first.DS_MERCHANT_ORDER, { Ds_Response: '0190' }))).status,
    409,
  )

  const second = await checkout()
  assert.deepEqual(
    await (await notify(signedNotice(second.DS_MERCHANT_ORDER, { Ds_Response: '0190' }))).json(),
    { state: 'declined', repeated: false },
  )
  assert.match(await portal(second.DS_MERCHANT_URLKO), /Pago ficticio rechazado/)
})
