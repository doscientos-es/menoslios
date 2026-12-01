import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { useId, useState, type FormEvent, type ReactNode } from 'react'

/**
 * Modal form for create/edit flows. Scrolls inside the viewport, submits with Enter
 * and is announced by screen readers through its title and description.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  submitHelp,
  submitDisabled = false,
  isSubmitting = false,
  isDirty = false,
  compact = false,
  wide = false,
  onSubmit,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  submitLabel: string
  submitHelp?: string | undefined
  submitDisabled?: boolean
  isSubmitting?: boolean
  isDirty?: boolean
  compact?: boolean
  wide?: boolean
  onSubmit: () => void
  children: ReactNode
}) {
  const [discardOpen, setDiscardOpen] = useState(false)
  const submitHelpId = useId()

  function requestOpenChange(next: boolean) {
    if (isSubmitting) return
    if (!next && isDirty) setDiscardOpen(true)
    else onOpenChange(next)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!submitDisabled && !isSubmitting) onSubmit()
  }

  return (
    <>
      <DialogRoot open={open} onOpenChange={requestOpenChange}>
        <DialogContent
          className={
            wide
              ? 'app-dialog app-dialog--wide max-h-[94dvh] w-full overflow-y-auto'
              : compact
                ? 'app-dialog app-dialog--compact max-h-[90dvh] w-full overflow-y-auto'
                : 'app-dialog max-h-[90dvh] w-full overflow-y-auto'
          }
          showCloseButton={!isSubmitting}
        >
          <form onSubmit={handleSubmit} className="grid gap-5" aria-busy={isSubmitting}>
            <DialogHeader className="pr-8">
              <DialogTitle>{title}</DialogTitle>
              {description ? <DialogDescription>{description}</DialogDescription> : null}
            </DialogHeader>
            <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 sm:grid-cols-2">
              {children}
            </fieldset>
            <DialogFooter className="border-border border-t pt-4">
              {submitHelp ? (
                <p
                  id={submitHelpId}
                  role="status"
                  className="text-muted-foreground basis-full text-xs sm:mr-auto"
                >
                  {submitHelp}
                </p>
              ) : null}
              <Button
                variant="outline"
                isDisabled={isSubmitting}
                onPress={() => requestOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                {...(submitHelp ? { 'aria-describedby': submitHelpId } : {})}
                isDisabled={submitDisabled || isSubmitting}
              >
                {submitLabel}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </DialogRoot>
      <AlertDialog open={open && discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent size="sm" className="app-dialog--alert">
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar los cambios?</AlertDialogTitle>
            <AlertDialogDescription>
              Los cambios de este formulario todavía no se han guardado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir editando</AlertDialogCancel>
            <Button
              variant="destructive"
              onPress={() => {
                setDiscardOpen(false)
                onOpenChange(false)
              }}
            >
              Descartar cambios
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
