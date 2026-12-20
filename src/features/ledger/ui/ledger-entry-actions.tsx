import {
  Button,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@doscientos/ui'
import {
  ArrowsSplit,
  CaretRight,
  DotsThree,
  Paperclip,
  PencilSimple,
  Trash,
} from '@phosphor-icons/react'
import { useQuery } from '@tanstack/react-query'

import { formatEuros } from '@/shared/domain/money'
import type { LedgerEntry } from '@/shared/domain/types'

import { loadExpenseAllocations } from '../application/expense-allocation-actions'
import { listLedgerAttachments } from '../application/ledger-attachment-actions'

export type EntryActions = {
  edit?: (() => void) | undefined
  attachments?: (() => void) | undefined
  allocate?: (() => void) | undefined
  allocationDisabled: boolean
  remove: () => void
}

export function EntryMenu({
  entry,
  actions,
  onOpen,
}: {
  entry: LedgerEntry
  actions: EntryActions
  onOpen: () => void
}) {
  return (
    <DropdownMenuTrigger>
      <Button
        aria-label={'Más acciones de ' + entry.concept}
        variant="ghost"
        size="sm"
        className="max-md:min-h-11 max-md:min-w-11"
      >
        <DotsThree aria-hidden="true" weight="bold" size={18} />
      </Button>
      <DropdownMenuContent placement="bottom end">
        <DropdownMenuItem onAction={onOpen}>Ver detalle</DropdownMenuItem>
        {actions.edit ? (
          <DropdownMenuItem onAction={actions.edit}>Modificar</DropdownMenuItem>
        ) : null}
        {actions.attachments ? (
          <DropdownMenuItem onAction={actions.attachments}>Justificantes</DropdownMenuItem>
        ) : null}
        {actions.allocate ? (
          <DropdownMenuItem isDisabled={actions.allocationDisabled} onAction={actions.allocate}>
            Imputar gasto
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive" onAction={actions.remove}>
          Eliminar
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuTrigger>
  )
}

export function EntryLinks({ entry, actions }: { entry: LedgerEntry; actions: EntryActions }) {
  const files = useQuery({
    queryKey: ['ledger-attachments', entry.tenantId, entry.id],
    queryFn: () => listLedgerAttachments(entry),
    enabled: !!actions.attachments,
    retry: false,
  })
  const costs = useQuery({
    queryKey: ['expense-allocations', entry.tenantId, entry.id],
    queryFn: () => loadExpenseAllocations(entry.tenantId, entry.id),
    enabled: !!actions.allocate,
    retry: false,
  })
  const count = files.data?.length ?? 0
  const amount = costs.data?.reduce((sum, line) => sum + line.gross_cents, 0) ?? 0
  const available = entry.supplierFiscal?.economicCents ?? entry.amountCents
  const linkClass =
    'hover:bg-muted flex w-full min-h-12 cursor-pointer items-center gap-2 py-3 text-left text-sm disabled:opacity-60'
  if (!actions.attachments && !actions.allocate) return null
  return (
    <div className="mt-5 divide-y border-y">
      {actions.attachments ? (
        <button
          className={linkClass}
          type="button"
          onClick={actions.attachments}
          aria-haspopup="dialog"
        >
          <Paperclip aria-hidden="true" size={16} /> <span>Justificantes</span>
          <span className="text-muted-foreground ml-auto text-xs">
            {files.isError
              ? 'Ver archivos'
              : files.isPending
                ? 'Cargando…'
                : count === 0
                  ? 'Añadir'
                  : count === 1
                    ? '1 archivo'
                    : count + ' archivos'}
          </span>
          <CaretRight size={14} aria-hidden="true" />
        </button>
      ) : null}
      {actions.allocate ? (
        <button
          className={linkClass}
          disabled={actions.allocationDisabled}
          type="button"
          onClick={actions.allocate}
          aria-haspopup="dialog"
        >
          <ArrowsSplit aria-hidden="true" size={16} />
          <span className="min-w-0 flex-1">
            Imputar gasto
            <span className="text-muted-foreground block text-xs tabular-nums">
              {costs.isError
                ? 'Ver imputaciones'
                : costs.isPending
                  ? 'Cargando…'
                  : formatEuros(amount) + ' de ' + formatEuros(available) + ' imputados'}
            </span>
          </span>
          <CaretRight size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function EntryFooter({ actions, onClose }: { actions: EntryActions; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button className="text-destructive max-sm:min-h-11" variant="ghost" onPress={actions.remove}>
        <Trash size={16} aria-hidden="true" />
        Eliminar
      </Button>
      {actions.edit ? (
        <Button className="max-sm:min-h-11" onPress={actions.edit}>
          <PencilSimple size={16} aria-hidden="true" />
          Modificar
        </Button>
      ) : (
        <Button variant="outline" onPress={onClose}>
          Cerrar
        </Button>
      )}
    </div>
  )
}
