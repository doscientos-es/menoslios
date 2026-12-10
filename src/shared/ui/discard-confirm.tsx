import { Button } from '@doscientos/ui'

/**
 * Inline discard confirmation. Rendered inside the overlay that asks, never as
 * a second overlay on top of it: an overlay never opens another overlay.
 */
export function DiscardConfirm({
  title = '¿Descartar los cambios?',
  description = 'Los cambios de este formulario todavía no se han guardado.',
  discardLabel = 'Descartar cambios',
  onKeepEditing,
  onDiscard,
  className,
}: {
  title?: string
  description?: string
  discardLabel?: string
  onKeepEditing: () => void
  onDiscard: () => void
  className?: string
}) {
  return (
    <div role="alert" className={className}>
      <p className="text-sm font-medium">{title}</p>
      <p className="text-muted-foreground mt-1 text-xs">{description}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- The user explicitly requested a decision; focus the non-destructive answer.
          autoFocus
          onPress={onKeepEditing}
        >
          Seguir editando
        </Button>
        <Button type="button" variant="destructive" onPress={onDiscard}>
          {discardLabel}
        </Button>
      </div>
    </div>
  )
}
