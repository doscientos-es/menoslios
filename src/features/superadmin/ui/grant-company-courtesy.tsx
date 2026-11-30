import {
  Button,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogRoot,
  DialogTitle,
  DialogTrigger,
} from '@doscientos/ui'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { useActionLock } from '@/shared/lib/use-action-lock'

import { grantCompanyCourtesy } from '../application/manual-company'
import type { PlatformCompany } from '../application/superadmin-queries'
import { platformPanelClass } from './platform-ui'

export function GrantCompanyCourtesy({ company }: { company: PlatformCompany }) {
  const [open, setOpen] = useState(false)
  const cache = useQueryClient()
  const lock = useActionLock()
  const mutation = useMutation({
    mutationFn: () => grantCompanyCourtesy(company.id),
    onSuccess: async () => {
      setOpen(false)
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['platform-company', company.id] }),
        cache.invalidateQueries({ queryKey: ['platform-manual-company', company.id] }),
        cache.invalidateQueries({ queryKey: ['platform-companies'] }),
        cache.invalidateQueries({ queryKey: ['platform-overview'] }),
        cache.invalidateQueries({ queryKey: ['platform-activity'] }),
        cache.invalidateQueries({ queryKey: ['subscription', company.id] }),
        cache.invalidateQueries({ queryKey: ['tenant-access', company.id] }),
      ])
    },
    onSettled: () => lock.release(),
  })

  return (
    <div className={`${platformPanelClass} flex flex-wrap items-center justify-between gap-3 p-4`}>
      <div>
        <h3 className="text-sm font-semibold">Acceso de cortesía</h3>
        <p className="text-muted-foreground text-sm">Da acceso sin cobrar cuotas de suscripción.</p>
      </div>
      <DialogRoot
        open={open}
        onOpenChange={(next) => {
          if (mutation.isPending) return
          if (next) mutation.reset()
          setOpen(next)
        }}
      >
        <DialogTrigger variant="outline">Conceder cortesía</DialogTrigger>
        <DialogContent className="app-dialog">
          <DialogHeader>
            <DialogTitle>¿Conceder acceso de cortesía a {company.name}?</DialogTitle>
            <DialogDescription>
              El acceso no caduca y no se hacen cobros ni renovaciones. Se conservan el plan actual,
              los módulos, las facturas y el historial. Si hay una renovación activa, primero hay
              que pausarla y esperar a que acabe el periodo abonado.
            </DialogDescription>
          </DialogHeader>
          {mutation.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {mutation.error.message}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              isDisabled={mutation.isPending}
              onPress={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              isPending={mutation.isPending}
              onPress={() => {
                if (lock.acquire()) mutation.mutate()
              }}
            >
              Confirmar cortesía
            </Button>
          </DialogFooter>
        </DialogContent>
      </DialogRoot>
    </div>
  )
}
