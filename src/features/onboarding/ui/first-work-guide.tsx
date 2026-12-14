import { Button } from '@doscientos/ui'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'

import { staffModuleQuery } from '@/features/product-modules'

import {
  firstWorkGuideKey,
  readFirstWorkGuideProgress,
  writeFirstWorkGuideProgress,
  type FirstWorkGuideProgress,
  type FirstWorkStepId,
} from '../domain/first-work-guide'

const steps: { id: FirstWorkStepId; title: string; description: string }[] = [
  {
    id: 'estimate',
    title: 'Envía tu primer presupuesto',
    description: 'Es lo que más rápido te da valor: prepáralo y compártelo con un enlace.',
  },
  {
    id: 'clients',
    title: 'Añade tus clientes',
    description: 'Importa tu Excel o crea el primer cliente y su dirección.',
  },
  {
    id: 'team',
    title: 'Invita a quien hará el trabajo',
    description: 'Añade a tu técnico para poder asignarle visitas.',
  },
  {
    id: 'visit',
    title: 'Programa la primera visita',
    description: 'Elige un cliente, una fecha y quién irá al trabajo.',
  },
]

function browserStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export function FirstWorkGuide({ tenantId, userId }: { tenantId: string; userId: string }) {
  const key = firstWorkGuideKey(tenantId, userId)
  const [progress, setProgress] = useState(() => readFirstWorkGuideProgress(browserStorage(), key))
  const staff = useQuery({ ...staffModuleQuery(tenantId), enabled: !progress.dismissed })
  const completedCount = progress.completedSteps.length
  const update = (next: FirstWorkGuideProgress) => {
    setProgress(next)
    writeFirstWorkGuideProgress(browserStorage(), key, next)
  }

  if (progress.dismissed) {
    return (
      <section className="border-border bg-card flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
        <p className="text-sm font-medium">Puedes continuar la puesta en marcha cuando quieras.</p>
        <Button
          variant="outline"
          size="sm"
          onPress={() => update({ ...progress, dismissed: false })}
        >
          Retomar primeros pasos
        </Button>
      </section>
    )
  }

  return (
    <section
      aria-labelledby="first-work-title"
      className="border-primary/20 bg-primary/5 space-y-4 rounded-xl border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="first-work-title" className="font-semibold">
            Pon tu primer trabajo en marcha
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {completedCount} de {steps.length} pasos completados
          </p>
        </div>
        <Button variant="ghost" size="sm" onPress={() => update({ ...progress, dismissed: true })}>
          Omitir por ahora
        </Button>
      </div>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => {
          const done = progress.completedSteps.includes(step.id)
          return (
            <li key={step.id} className="bg-card flex flex-col gap-3 rounded-lg border p-3">
              <div className="flex items-start gap-2">
                <label className="flex shrink-0 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={done}
                    aria-label={`Paso ${index + 1}: ${step.title}`}
                    onChange={(event) => {
                      const completedSteps = event.target.checked
                        ? [...progress.completedSteps, step.id]
                        : progress.completedSteps.filter((id) => id !== step.id)
                      update({ ...progress, completedSteps })
                    }}
                  />
                  <span className="font-semibold">{index + 1}.</span>
                </label>
                <div className="min-w-0">
                  <h3
                    className={
                      done ? 'text-muted-foreground font-medium line-through' : 'font-medium'
                    }
                  >
                    {step.title}
                  </h3>
                  <p className="text-muted-foreground mt-1 text-sm">{step.description}</p>
                </div>
              </div>
              {step.id === 'estimate' ? (
                <Link
                  to="/presupuestos"
                  className="text-primary mt-auto text-sm font-medium underline"
                >
                  Crear un presupuesto →
                </Link>
              ) : step.id === 'clients' ? (
                <Link to="/clientes" className="text-primary mt-auto text-sm font-medium underline">
                  Importar o crear clientes →
                </Link>
              ) : step.id === 'team' ? (
                staff.isPending ? (
                  <p className="text-muted-foreground mt-auto text-sm">
                    Comprobando el acceso al equipo…
                  </p>
                ) : staff.data ? (
                  <Link
                    to="/trabajadores"
                    className="text-primary mt-auto text-sm font-medium underline"
                  >
                    Invitar a un técnico →
                  </Link>
                ) : (
                  <Link
                    to="/ajustes"
                    search={{ tab: 'plan' }}
                    className="text-primary mt-auto text-sm font-medium underline"
                  >
                    Consultar acceso al equipo →
                  </Link>
                )
              ) : (
                <Link
                  to="/trabajos"
                  search={{ tab: 'planificacion' }}
                  className="text-primary mt-auto text-sm font-medium underline"
                >
                  Abrir agenda →
                </Link>
              )}
            </li>
          )
        })}
      </ol>
      <p className="text-muted-foreground text-xs">
        El progreso se guarda en este navegador y puedes retomarlo desde el resumen.
      </p>
    </section>
  )
}
