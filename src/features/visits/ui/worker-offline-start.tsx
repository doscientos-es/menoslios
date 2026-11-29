import { Button } from '@doscientos/ui'
import { useEffect, useState } from 'react'

import {
  readVisitReportLocalDraft,
  visitReportDraftKey,
  writeVisitReportLocalDraft,
  type LocalVisitReportDraft,
} from '../application/visit-report-local-draft'
import {
  listenForWorkerPackChange,
  readWorkerOfflinePack,
  readWorkerOfflinePackForSdk,
  removeWorkerOfflinePack,
} from '../application/worker-offline-pack'

type OfflinePack = NonNullable<Awaited<ReturnType<typeof readWorkerOfflinePackForSdk>>>
const displayTime = new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' })
const emptyData = { notes: '', checklist: [], recommendations: '', next_actions: '' }

export function WorkerOfflineStart({
  connectionRecovered,
  hasUnpersistedNote,
  onUnpersistedNote,
}: {
  connectionRecovered: boolean
  hasUnpersistedNote: boolean
  onUnpersistedNote: (failed: boolean) => void
}) {
  const [pack, setPack] = useState<OfflinePack | null | undefined>(undefined)
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    let canceled = false
    let attempt = 0
    let timeout: number | undefined
    const refresh = () => {
      const current = ++attempt
      window.clearTimeout(timeout)
      if (!readWorkerOfflinePack()) {
        setPack(null)
        setActive(null)
        onUnpersistedNote(false)
        return
      }
      timeout = window.setTimeout(() => {
        if (!canceled && current === attempt) {
          attempt++
          setPack(null)
          setActive(null)
          onUnpersistedNote(false)
        }
      }, 3500)
      void readWorkerOfflinePackForSdk().then(
        (value) => {
          if (canceled || current !== attempt) return
          window.clearTimeout(timeout)
          setPack(value)
          if (!value) {
            setActive(null)
            onUnpersistedNote(false)
          }
        },
        () => {
          if (canceled || current !== attempt) return
          window.clearTimeout(timeout)
          setPack(null)
          setActive(null)
          onUnpersistedNote(false)
        },
      )
    }
    refresh()
    const unsubscribe = listenForWorkerPackChange(refresh)
    const expiryCheck = window.setInterval(refresh, 60_000)
    return () => {
      canceled = true
      unsubscribe()
      window.clearInterval(expiryCheck)
      window.clearTimeout(timeout)
    }
  }, [onUnpersistedNote])

  return (
    <main className="bg-background text-foreground mx-auto min-h-dvh max-w-xl space-y-4 px-4 py-8">
      <div>
        <p className="text-muted-foreground text-sm font-medium">
          Menos Líos · {connectionRecovered ? 'Conexión recuperada' : 'Sin conexión'}
        </p>
        <h1 className="text-2xl font-semibold">Mi jornada</h1>
      </div>
      {pack === undefined ? <output>Comprobando la copia del dispositivo…</output> : null}
      {pack === null ? (
        <p role="alert" className="text-muted-foreground">
          No hay una jornada disponible para la sesión de este dispositivo. Vuelve a conectarte para
          entrar o preparar una nueva copia.
        </p>
      ) : null}
      {pack ? (
        <>
          <div className="border-border bg-card space-y-2 rounded-lg border p-4 text-sm">
            <p>
              <strong>Jornada del {pack.date.split('-').reverse().join('/')}</strong>
            </p>
            <p>Última actualización: {displayTime.format(pack.preparedAt)}</p>
            <p className="text-muted-foreground">
              Copia del dispositivo, no datos en directo. Solo se pueden editar notas de partes.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              isDisabled={hasUnpersistedNote}
              onPress={removeWorkerOfflinePack}
            >
              Borrar copia de la jornada
            </Button>
          </div>
          {!pack.visits.length ? <p>No había visitas abiertas al preparar esta jornada.</p> : null}
          <ul className="space-y-3">
            {pack.visits.map((visit) => (
              <li
                key={visit.id}
                className="border-border bg-card min-w-0 space-y-2 rounded-lg border p-4"
              >
                <h2 className="font-semibold wrap-anywhere">{visit.title}</h2>
                <p className="text-muted-foreground text-sm">
                  {new Date(visit.scheduled_start_at).toLocaleString('es-ES', {
                    timeZone: visit.timezone,
                  })}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  aria-expanded={active === visit.id}
                  isDisabled={hasUnpersistedNote}
                  onPress={() => setActive(active === visit.id ? null : visit.id)}
                >
                  {active === visit.id ? 'Ocultar notas' : 'Abrir notas del parte'}
                </Button>
                {active === visit.id ? (
                  <OfflineNotes
                    pack={pack}
                    visitId={visit.id}
                    onUnpersistedNote={onUnpersistedNote}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </main>
  )
}

function OfflineNotes({
  pack,
  visitId,
  onUnpersistedNote,
}: {
  pack: OfflinePack
  visitId: string
  onUnpersistedNote: (failed: boolean) => void
}) {
  const key = visitReportDraftKey(pack.userId, pack.tenantId, visitId)
  const base = pack.reports.find(([id]) => id === visitId)?.[1]
  const [draft, setDraft] = useState<LocalVisitReportDraft | null>(() =>
    readVisitReportLocalDraft(key),
  )
  const [failed, setFailed] = useState(false)
  const contents = draft?.data ?? base?.data ?? emptyData

  function change(notes: string) {
    if (!base || notes === contents.notes) return
    const edited: LocalVisitReportDraft = {
      baseRevision: draft?.baseRevision ?? base.revision,
      data: { ...contents, notes },
      operationId: crypto.randomUUID(),
      visitDay: pack.date,
    }
    setDraft(edited)
    const failed = !writeVisitReportLocalDraft(key, edited)
    setFailed(failed)
    onUnpersistedNote(failed)
  }

  function queue() {
    if (!draft) return
    const pending: LocalVisitReportDraft = {
      ...draft,
      delivery: 'queued',
      ...(pack.autoSend ? { automatic: true } : {}),
    }
    if (writeVisitReportLocalDraft(key, pending)) {
      setDraft(pending)
      setFailed(false)
      onUnpersistedNote(false)
    } else {
      setFailed(true)
      onUnpersistedNote(true)
    }
  }

  useEffect(() => {
    if (!failed) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      Reflect.set(event, 'returnValue', '')
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [failed])

  if (!base) return <p role="alert">No está disponible una versión del parte para editar.</p>

  return (
    <div className="space-y-2 border-t pt-3">
      <label className="block text-sm font-medium">
        Notas del técnico
        <textarea
          className="border-input mt-1 block w-full rounded-md border p-2"
          rows={4}
          maxLength={4000}
          value={contents.notes}
          onChange={(event) => change(event.target.value)}
        />
      </label>
      {failed ? (
        <div className="space-y-2">
          <p role="alert" className="text-destructive text-sm">
            No se pudo guardar en este dispositivo. No cierres la página sin copiar tus notas.
          </p>
          <Button
            variant="outline"
            size="sm"
            onPress={() => {
              setDraft(readVisitReportLocalDraft(key))
              setFailed(false)
              onUnpersistedNote(false)
            }}
          >
            Descartar los cambios sin guardar
          </Button>
        </div>
      ) : null}
      {draft?.delivery === 'queued' ? (
        <output className="block text-sm">
          Pendiente de enviar · aún no recibido por la empresa.
        </output>
      ) : draft ? (
        <output className="block text-sm">Borrador del dispositivo · no enviado.</output>
      ) : null}
      <Button
        size="sm"
        className="min-h-11"
        isDisabled={!draft || draft.delivery === 'queued'}
        onPress={queue}
      >
        {pack.autoSend ? 'Dejar pendiente para enviar al volver' : 'Guardar para enviar'}
      </Button>
    </div>
  )
}
