import {
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
} from '@doscientos/ui'
import { useId, useState, type FormEvent, type ReactNode } from 'react'

import { DiscardConfirm } from './discard-confirm'

/**
 * Modal form for short, self-contained tasks (≤5 fields) and decisions. One
 * column, scrolls inside the viewport, submits with Enter and is announced by
 * screen readers through its title and description. Longer create/edit flows
 * belong in {@link FormDrawer}. Discarding a dirty form asks inline in the
 * footer, never in a second overlay on top of this one.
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
  const [confirmingDiscard, setConfirmingDiscard] = useState(false)
  const submitHelpId = useId()

  function requestOpenChange(next: boolean) {
    if (isSubmitting) return
    if (!next) {
      if (isDirty && !confirmingDiscard) {
        setConfirmingDiscard(true)
        return
      }
      if (confirmingDiscard) {
        setConfirmingDiscard(false)
        return
      }
    }
    onOpenChange(next)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!confirmingDiscard && !submitDisabled && !isSubmitting) onSubmit()
  }

  return (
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
          <fieldset disabled={isSubmitting || confirmingDiscard} className="grid min-w-0 gap-4">
            {children}
          </fieldset>
          <DialogFooter className="border-border border-t pt-4">
            {confirmingDiscard ? (
              <DiscardConfirm
                className="w-full"
                onKeepEditing={() => setConfirmingDiscard(false)}
                onDiscard={() => {
                  setConfirmingDiscard(false)
                  onOpenChange(false)
                }}
              />
            ) : (
              <>
                {submitHelp ? (
                  <output
                    id={submitHelpId}
                    className="text-muted-foreground basis-full text-xs sm:mr-auto"
                  >
                    {submitHelp}
                  </output>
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
              </>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </DialogRoot>
  )
}
