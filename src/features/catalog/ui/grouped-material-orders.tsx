import { Button } from '@doscientos/ui'
import { useId, useRef, useState } from 'react'

import type { Supplier } from '../application/inventory-actions'
import { groupedMaterialOrderText } from '../domain/grouped-material-order'
import type { SupplierOrderLine } from '../domain/supplier-order'

export function GroupedMaterialOrder({
  supplier,
  companyName,
  lines,
  references,
}: {
  supplier: Supplier
  companyName: string
  lines: readonly SupplierOrderLine[]
  references: readonly string[]
}) {
  const textField = useRef<HTMLTextAreaElement>(null)
  const id = useId()
  const [notice, setNotice] = useState('')
  const text = groupedMaterialOrderText(supplier.name, companyName, lines)

  async function copy() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable')
      await navigator.clipboard.writeText(text)
      setNotice('Pedido copiado. No se ha enviado ni se ha modificado el stock.')
    } catch {
      textField.current?.focus()
      textField.current?.select()
      setNotice('Texto seleccionado. Cópialo manualmente.')
    }
  }

  return (
    <details className="border-border rounded-lg border px-3">
      <summary className="focus-visible:outline-ring flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-1 rounded-sm py-2 font-medium focus-visible:outline-2">
        <span className="min-w-0 break-words">{supplier.name}</span>
        <span className="text-muted-foreground text-sm font-normal">
          {lines.length} {lines.length === 1 ? 'línea' : 'líneas'}
        </span>
      </summary>
      <div className="space-y-2 pb-3">
        {references.length ? (
          <p className="text-muted-foreground text-sm break-words">
            Presupuestos relacionados: {references.join(', ')}. Estas referencias no se copian.
          </p>
        ) : null}
        <label htmlFor={id} className="block text-sm font-medium">
          Borrador para {supplier.name}
        </label>
        <textarea
          id={id}
          ref={textField}
          value={text}
          readOnly
          rows={Math.min(9, lines.length + 4)}
          className="border-border bg-background min-h-24 w-full rounded-md border px-3 py-2 text-sm"
        />
        <Button variant="outline" className="min-h-11" onPress={() => void copy()}>
          Copiar pedido para {supplier.name}
        </Button>
        <output className="text-muted-foreground block text-sm empty:sr-only">{notice}</output>
      </div>
    </details>
  )
}
