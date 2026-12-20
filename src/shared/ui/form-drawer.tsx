import {
  Button,
  DetailDrawer,
  DetailDrawerBody,
  DetailDrawerFooter,
  DetailDrawerHeader,
  DrawerDescription,
  DrawerTitle,
} from '@doscientos/ui'
import { CircleNotch } from '@phosphor-icons/react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'

import { DiscardConfirm } from './discard-confirm'

/**
 * Drawer form for create/edit flows: the list stays visible behind it, fields
 * run in one column with vertical scroll, and the submit action stays fixed in
 * the footer. The form wraps body and footer so Enter submits natively, the
 * same as {@link FormDialog}. Discarding a dirty form asks inline in the
 * footer, never in a second overlay on top of the drawer.
 */
export function FormDrawer({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  cancelLabel = 'Cancelar',
  submitHelp,
  submitDisabled = false,
  isSubmitting = false,
  isDirty = false,
  onSubmit,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  submitLabel: string
  cancelLabel?: string
  submitHelp?: string | undefined
  submitDisabled?: boolean
  isSubmitting?: boolean
  isDirty?: boolean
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
    <DetailDrawer
      className="max-sm:w-full! max-sm:max-w-full!"
      isOpen={open}
      showCloseButton={!isSubmitting}
      onOpenChange={requestOpenChange}
    >
      <DetailDrawerHeader>
        <DrawerTitle>{title}</DrawerTitle>
        {description ? <DrawerDescription>{description}</DrawerDescription> : null}
      </DetailDrawerHeader>
      <form
        onSubmit={handleSubmit}
        className="flex min-h-0 flex-1 flex-col"
        aria-busy={isSubmitting}
      >
        <DetailDrawerBody>
          <fieldset disabled={isSubmitting || confirmingDiscard} className="grid min-w-0 gap-4">
            {children}
          </fieldset>
          {submitHelp ? (
            <output
              id={submitHelpId}
              className="text-muted-foreground bg-muted/50 mt-4 block rounded-md px-3 py-2 text-xs leading-5"
            >
              {submitHelp}
            </output>
          ) : null}
        </DetailDrawerBody>
        <DetailDrawerFooter>
          {confirmingDiscard ? (
            <DiscardConfirm
              onKeepEditing={() => setConfirmingDiscard(false)}
              onDiscard={() => {
                setConfirmingDiscard(false)
                onOpenChange(false)
              }}
            />
          ) : (
            <>
              <Button
                variant="outline"
                className="max-sm:min-h-11"
                isDisabled={isSubmitting}
                onPress={() => requestOpenChange(false)}
              >
                {cancelLabel}
              </Button>
              <Button
                type="submit"
                className="max-sm:min-h-11"
                {...(submitHelp ? { 'aria-describedby': submitHelpId } : {})}
                isDisabled={submitDisabled || isSubmitting}
              >
                {isSubmitting ? (
                  <CircleNotch
                    aria-hidden="true"
                    className="size-4 shrink-0 motion-safe:animate-spin"
                  />
                ) : null}
                {submitLabel}
              </Button>
            </>
          )}
        </DetailDrawerFooter>
      </form>
    </DetailDrawer>
  )
}
