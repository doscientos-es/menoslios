import { Button } from '@doscientos/ui'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { formatEuros } from '@/shared/domain/money'
import type { Client, Invoice, Tenant } from '@/shared/domain/types'
import { openWhatsapp } from '@/shared/lib/whatsapp'

import {
  createInvoicePublicLink,
  listInvoicePublicLinks,
  revokeInvoicePublicLink,
} from '../application/invoice-public-link-actions'
import {
  createInvoicePublicLinkAttempt,
  invoicePublicLinkUrl,
  type InvoicePublicLinkAttempt,
} from '../domain/invoice-public-link'

export function InvoicePublicLinkManager({
  invoice,
  client,
  tenant,
}: {
  invoice: Invoice
  client: Client | undefined
  tenant: Tenant
}) {
  const queryClient = useQueryClient()
  const queryKey = ['invoice-public-links', tenant.id, invoice.id]
  const links = useQuery({
    queryKey,
    queryFn: () => listInvoicePublicLinks(tenant.id, invoice.id),
  })
  const attempt = useRef<InvoicePublicLinkAttempt | null>(null)
  const revokeAttempts = useRef(new Map<string, string>())
  const [createdLinkId, setCreatedLinkId] = useState('')
  const [url, setUrl] = useState('')
  const [failure, setFailure] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function create() {
    if (busy) return
    setBusy(true)
    setFailure('')
    setNotice('')
    const pending = attempt.current ?? createInvoicePublicLinkAttempt()
    attempt.current = pending
    try {
      const linkId = await createInvoicePublicLink(tenant.id, invoice.id, pending)
      setCreatedLinkId(linkId)
      setUrl(invoicePublicLinkUrl(window.location.origin, pending.token))
      setNotice(
        `Enlace creado. Caduca el ${new Date(pending.expiresAt).toLocaleDateString('es-ES')}.`,
      )
      attempt.current = null
      await queryClient.invalidateQueries({ queryKey })
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'No se pudo crear el enlace.')
    } finally {
      setBusy(false)
    }
  }

  async function revoke(linkId: string) {
    if (busy) return
    setBusy(true)
    setFailure('')
    setNotice('')
    let operationId = revokeAttempts.current.get(linkId)
    if (!operationId) {
      operationId = crypto.randomUUID()
      revokeAttempts.current.set(linkId, operationId)
    }
    try {
      await revokeInvoicePublicLink(tenant.id, linkId, operationId)
      revokeAttempts.current.delete(linkId)
      if (createdLinkId === linkId) {
        setCreatedLinkId('')
        setUrl('')
      }
      setNotice('Enlace revocado. Ya no se puede abrir.')
      await queryClient.invalidateQueries({ queryKey })
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'No se pudo revocar el enlace.')
    } finally {
      setBusy(false)
    }
  }

  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <section className="space-y-3 border-t pt-4" aria-label="Enlace público de factura">
      <div>
        <h2 className="text-sm font-semibold">Compartir factura</h2>
        <p className="text-muted-foreground mt-1 text-xs">
          Crea un enlace privado válido durante 30 días. Puedes revocarlo cuando quieras.
        </p>
      </div>
      {links.isError ? (
        <p role="alert" className="text-destructive text-sm">
          No se pudieron comprobar los enlaces.{' '}
          <Button size="sm" variant="outline" onPress={() => void links.refetch()}>
            Reintentar
          </Button>
        </p>
      ) : links.isPending ? (
        <output className="text-muted-foreground text-sm">Comprobando enlaces…</output>
      ) : (
        <>
          <Button size="sm" isDisabled={busy} onPress={() => void create()}>
            {busy ? 'Guardando…' : 'Crear enlace seguro'}
          </Button>
          {url ? (
            <div className="space-y-2">
              <label className="grid gap-1 text-xs">
                Enlace listo para compartir
                <input
                  readOnly
                  value={url}
                  className="border-input bg-background min-h-10 w-full min-w-0 rounded-md border px-2 text-sm"
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => {
                    void navigator.clipboard
                      .writeText(url)
                      .then(() => setNotice('Enlace copiado.'))
                      .catch(() => setFailure('No se pudo copiar; selecciona el enlace y cópialo.'))
                  }}
                >
                  Copiar enlace
                </Button>
                {client?.phone ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      openWhatsapp(
                        client.phone,
                        `Hola ${client.name}, aquí puedes consultar la factura ${invoice.number} por ${formatEuros(invoice.totalCents)}: ${url}`,
                      )
                    }
                  >
                    Enviar por WhatsApp
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          {links.data.map((link) => {
            const active = !link.revoked_at && Date.parse(link.expires_at) > now
            return (
              <div
                key={link.id}
                className="bg-muted/50 flex items-center justify-between gap-2 rounded-md p-2"
              >
                <p className="text-muted-foreground min-w-0 text-xs">
                  {active ? 'Activo' : link.revoked_at ? 'Revocado' : 'Caducado'} · vence{' '}
                  {new Date(link.expires_at).toLocaleDateString('es-ES')}
                </p>
                {active ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={busy}
                    onPress={() => void revoke(link.id)}
                  >
                    Revocar
                  </Button>
                ) : null}
              </div>
            )
          })}
        </>
      )}
      {failure ? (
        <p role="alert" className="text-destructive text-xs">
          {failure}
        </p>
      ) : null}
      {notice ? <output className="text-muted-foreground text-xs">{notice}</output> : null}
    </section>
  )
}
