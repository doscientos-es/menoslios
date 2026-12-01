import { Button } from '@doscientos/ui'
import { useMutation } from '@tanstack/react-query'

import { loadOrdinarySubscriptionInvoice } from '@/shared/lib/ordinary-subscription-invoice'

export function OrdinarySubscriptionInvoiceButton({
  paymentId,
  number,
}: {
  paymentId: string
  number: string
}) {
  const download = useMutation({
    mutationFn: async () => {
      const [invoice, { downloadOrdinarySubscriptionInvoicePdf }] = await Promise.all([
        loadOrdinarySubscriptionInvoice(paymentId),
        import('./ordinary-subscription-invoice-pdf'),
      ])
      await downloadOrdinarySubscriptionInvoicePdf(invoice)
    },
  })
  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        isDisabled={download.isPending}
        onPress={() => download.mutate()}
      >
        {download.isPending ? 'Descargando…' : `Factura ${number} (PDF)`}
      </Button>
      {download.isError ? (
        <p role="alert">No se pudo descargar la factura. Vuelve a intentarlo.</p>
      ) : null}
    </div>
  )
}
