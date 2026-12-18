import { Button, Card, CardContent, CardHeader, CardTitle, toast } from '@doscientos/ui'
import { useState } from 'react'

import { can, useSession } from '@/features/auth'
import { ClientFormDialog } from '@/features/clients/ui/client-form-dialog'
import { formLimits } from '@/shared/domain/form-limits'
import type { Client, Estimate } from '@/shared/domain/types'
import { fieldIcons } from '@/shared/ui/field-icons'
import { SelectField, TextField } from '@/shared/ui/form'

import { estimatePurposePatch } from '../domain/new-estimate'
import {
  estimateFieldAnchor,
  useEstimateDraft,
  useEstimateFieldError,
  usePatchEstimate,
} from './estimate-draft-context'

export function EstimateDraftDetails({
  estimate,
  clients,
}: {
  estimate: Estimate
  clients: Client[]
}) {
  const creation = useEstimateDraft()
  const patchEstimate = usePatchEstimate()
  const session = useSession()
  const [titleEdit, setTitleEdit] = useState<string | null>(null)
  const [creatingClient, setCreatingClient] = useState(false)
  const titleDraft = titleEdit ?? estimate.title
  const titleError = useEstimateFieldError('title')
  const clientError = useEstimateFieldError('client')
  const validUntilError = useEstimateFieldError('validUntil')

  return (
    <>
      <Card className="@container">
        <CardHeader>
          <CardTitle>Datos generales</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 @min-[33rem]:grid-cols-2 @min-[52rem]:grid-cols-4">
          <div {...estimateFieldAnchor('title')} className="contents">
            <TextField
              label="Título del servicio o acuerdo"
              minLength={1}
              maxLength={formLimits.estimateTitle}
              required
              showCount
              className="@min-[33rem]:col-span-2"
              placeholder="Ej. Limpieza de oficinas"
              icon={fieldIcons.file}
              value={titleDraft}
              onChange={(title) =>
                creation ? patchEstimate(estimate.id, { title }) : setTitleEdit(title)
              }
              onBlur={() => {
                if (creation) return
                const title = titleDraft.trim()
                setTitleEdit(null)
                if (title.length >= 1 && title.length <= formLimits.estimateTitle) {
                  patchEstimate(estimate.id, { title })
                }
              }}
              error={titleError}
            />
          </div>
          <div
            {...estimateFieldAnchor('client')}
            className="flex min-w-0 flex-col gap-1.5 @min-[33rem]:col-span-2"
          >
            <SelectField
              label="Cliente"
              value={estimate.clientId}
              options={[
                { value: '', label: 'Sin cliente' },
                ...clients
                  .filter((client) => !client.archivedAt || client.id === estimate.clientId)
                  .map(({ id, name }) => ({ value: id, label: name })),
              ]}
              onChange={(clientId) => patchEstimate(estimate.id, { clientId })}
              error={clientError}
            />
            {can(session?.role, 'clients:write') ? (
              <button
                type="button"
                className="text-primary focus-visible:ring-ring min-h-10 cursor-pointer self-start rounded-md text-sm font-medium underline-offset-4 hover:underline focus-visible:ring-2 md:min-h-7"
                onClick={() => setCreatingClient(true)}
              >
                {clients.length === 0 ? '+ Crear tu primer cliente' : '+ Crear cliente nuevo'}
              </button>
            ) : null}
          </div>
          <div {...estimateFieldAnchor('validUntil')} className="contents">
            <TextField
              label="Válido hasta"
              type="date"
              placeholder="dd/mm/aaaa"
              helper="Pasada esta fecha el presupuesto caduca."
              value={estimate.validUntil}
              onChange={(validUntil) => patchEstimate(estimate.id, { validUntil })}
              error={validUntilError}
            />
          </div>
          <SelectField
            label="Tipo de presupuesto"
            value={estimate.conversionDestination ?? 'work'}
            options={[
              { value: 'work', label: 'Instalación · obra puntual' },
              { value: 'contract', label: 'Mantenimiento · con contrato' },
            ]}
            onChange={(purpose) => {
              if (purpose === 'work' || purpose === 'contract') {
                try {
                  patchEstimate(estimate.id, estimatePurposePatch(purpose))
                } catch (error) {
                  toast.error('No se pudo cambiar el tipo', {
                    description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
                  })
                }
              }
            }}
          />
          <p className="bg-muted/50 text-muted-foreground self-start rounded-md p-3 text-sm leading-relaxed @min-[33rem]:col-span-2">
            {estimate.conversionDestination !== 'contract'
              ? 'Obra puntual con precio total y pagos en plazos. Al aprobarla podrás crear el trabajo; no se crea ningún contrato.'
              : estimate.automaticContract
                ? 'Al aprobarlo se crea un contrato en borrador. Podrás configurar su inicio, fin opcional y trabajos antes de activarlo.'
                : 'Al aprobarlo podrás crear y configurar el contrato de mantenimiento.'}
          </p>
          {estimate.conversionDestination !== 'contract' &&
          estimate.contractBillingFrequency &&
          estimate.contractBillingFrequency !== 'once' ? (
            <div className="col-span-full space-y-2 text-sm">
              <p>
                Este borrador antiguo conserva un precio periódico. Puedes convertirlo en un precio
                único para la obra.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onPress={() => patchEstimate(estimate.id, { contractBillingFrequency: 'once' })}
              >
                Usar precio único
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <ClientFormDialog
        open={creatingClient}
        onClose={() => setCreatingClient(false)}
        onSaved={(clientId) => patchEstimate(estimate.id, { clientId })}
      />
    </>
  )
}
