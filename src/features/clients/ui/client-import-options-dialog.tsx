import {
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { CaretRight, FileArrowUp, Files } from '@phosphor-icons/react'

export type ClientImportOption = 'clients' | 'workbook' | 'google'

export function ClientImportOptionsDialog({
  open,
  onClose,
  onSelect,
  canImportClients,
  googleAvailable,
  googleLoading,
}: {
  open: boolean
  onClose: () => void
  onSelect: (option: ClientImportOption) => void
  canImportClients: boolean
  googleAvailable: boolean
  googleLoading: boolean
}) {
  const options = [
    {
      id: 'clients' as const,
      title: 'Clientes desde Excel o CSV',
      description: 'Importa una lista de clientes con sus datos de contacto.',
      icon: <FileArrowUp aria-hidden="true" size={22} />,
      disabled: !canImportClients,
      note: !canImportClients ? 'Necesitas un tipo de cliente disponible.' : null,
    },
    {
      id: 'workbook' as const,
      title: 'Clientes y centros',
      description: 'Importa y relaciona clientes y centros desde Excel o CSV.',
      icon: <Files aria-hidden="true" size={22} />,
      disabled: false,
      note: null,
    },
    {
      id: 'google' as const,
      title: 'Contactos de Google',
      description: 'Elige los contactos de tu agenda que quieres añadir como clientes.',
      icon: <img src="/integraciones/google-contacts-logo.png" alt="" className="size-6" />,
      disabled: !googleAvailable,
      note: googleLoading
        ? 'Comprobando disponibilidad…'
        : !googleAvailable
          ? 'Conexión no disponible en este momento.'
          : null,
    },
  ]

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="app-dialog app-dialog--details max-h-[90dvh] w-full overflow-y-auto">
        <DialogHeader className="pr-8">
          <DialogTitle>Importar</DialogTitle>
          <DialogDescription>
            ¿Qué quieres importar? Elige una opción para continuar.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              disabled={option.disabled}
              onClick={() => onSelect(option.id)}
              className="border-border hover:border-primary/50 hover:bg-muted/50 focus-visible:ring-ring flex w-full items-center gap-4 rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55"
            >
              <span className="bg-muted text-foreground flex size-11 shrink-0 items-center justify-center rounded-xl">
                {option.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{option.title}</span>
                <span className="text-muted-foreground mt-1 block text-sm">
                  {option.description}
                </span>
                {option.note ? (
                  <span className="text-muted-foreground mt-1 block text-xs">{option.note}</span>
                ) : null}
              </span>
              <CaretRight aria-hidden="true" className="text-muted-foreground shrink-0" size={18} />
            </button>
          ))}
        </div>
      </DialogContent>
    </DialogRoot>
  )
}
