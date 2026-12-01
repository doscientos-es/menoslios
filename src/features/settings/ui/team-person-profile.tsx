import { Badge, Button } from '@doscientos/ui'
import { ArrowUpRight, Check, PencilSimple, ShieldCheck, UsersThree } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'

import { isRole, roleDescriptions, roleLabels, type Role } from '@/features/auth'
import { WorkerVacationAllowance } from '@/features/vacations'
import {
  calendarColors,
  resolveCalendarColor,
  type CalendarColor,
} from '@/shared/domain/calendar-color'
import { SelectField } from '@/shared/ui/form'

import type { TeamMember } from '../application/team-actions'
import { WorkerPersonalDataSection } from './worker-personal-data'
import { WorkerPhotoSettings } from './worker-photo-settings'

const card = 'border-border bg-card min-w-0 space-y-4 rounded-xl border p-4 sm:p-5'

export type PersonTeam = { id: string; name: string }

type ProfileProps = {
  tenantId: string
  member: TeamMember
  teams: readonly PersonTeam[]
  isMe: boolean
  editable: boolean
  options: Role[]
  functions: string[] | null
  busy: boolean
  onEditFunctions: () => void
  onChangeRole: (role: Role) => void
  onChangeCalendarColor: (color: CalendarColor) => void
  onRemove: () => void
}

export function TeamPersonProfile({
  tenantId,
  member,
  teams,
  isMe,
  editable,
  options,
  functions,
  busy,
  onEditFunctions,
  onChangeRole,
  onChangeCalendarColor,
  onRemove,
}: ProfileProps) {
  const name = member.fullName || member.email
  const color = resolveCalendarColor(member.userId, member.calendarColor)
  const colorLabel = calendarColors.find((item) => item.id === color)?.label

  return (
    <div className="max-w-6xl space-y-4">
      <div className={card}>
        <WorkerPhotoSettings
          userId={member.userId}
          name={name}
          identity={
            <>
              <h3 className="text-lg font-semibold wrap-anywhere">
                {name}
                {isMe ? (
                  <span className="text-muted-foreground text-sm font-normal"> · Tú</span>
                ) : null}
              </h3>
              {member.fullName ? (
                <p className="text-muted-foreground text-sm wrap-anywhere">{member.email}</p>
              ) : null}
            </>
          }
        />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <div className={card}>
            <WorkerPersonalDataSection tenantId={tenantId} workerId={member.userId} />
          </div>
          <section aria-label="Organización del equipo" className={card}>
            <h3 className="flex items-center gap-2 font-semibold">
              <UsersThree aria-hidden="true" size={18} />
              Organización del equipo
            </h3>
            <div className="space-y-2">
              <h4 className="text-muted-foreground text-xs font-medium">Equipos</h4>
              {teams.length ? (
                <ul className="flex flex-wrap gap-2">
                  {teams.map((team) => (
                    <li key={team.id} className="min-w-0">
                      <Link
                        to="/trabajadores"
                        search={{ equipo: team.id }}
                        className="border-border hover:bg-muted focus-visible:ring-ring inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border px-3 py-1 text-sm focus-visible:ring-2 focus-visible:outline-none"
                      >
                        <span className="wrap-anywhere">{team.name}</span>
                        <ArrowUpRight aria-hidden="true" className="size-3.5 shrink-0" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground text-sm">Sin equipos asignados.</p>
              )}
            </div>
            <div className="border-border flex flex-wrap items-end justify-between gap-3 border-t pt-4">
              <div className="min-w-0 space-y-1">
                <h4 className="text-muted-foreground text-xs font-medium">Funciones</h4>
                <p className="text-sm wrap-anywhere">
                  {functions === null
                    ? 'No disponibles'
                    : functions.length
                      ? functions.join(' · ')
                      : 'Sin funciones asignadas'}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="min-h-9"
                isDisabled={functions === null || busy}
                aria-label={`Editar funciones de ${name}`}
                onPress={onEditFunctions}
              >
                <PencilSimple aria-hidden="true" />
                Editar funciones
              </Button>
            </div>
          </section>
        </div>
        <div className="min-w-0 space-y-4">
          <section aria-label="Acceso y permisos" className={card}>
            <h3 className="flex items-center gap-2 font-semibold">
              <ShieldCheck aria-hidden="true" size={18} />
              Acceso y permisos
            </h3>
            {editable ? (
              <SelectField
                label="Rol en la empresa"
                value={member.role}
                isDisabled={busy}
                options={options.map((role) => ({ value: role, label: roleLabels[role] }))}
                onChange={(value) => {
                  if (isRole(value)) onChangeRole(value)
                }}
              />
            ) : (
              <Badge variant="outline">{roleLabels[member.role]}</Badge>
            )}
            <p className="text-muted-foreground text-sm">{roleDescriptions[member.role]}</p>
            {editable ? (
              <div className="border-border border-t pt-3">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive min-h-9"
                  isDisabled={busy}
                  aria-label={`Quitar a ${name} del equipo`}
                  onPress={onRemove}
                >
                  Quitar acceso
                </Button>
              </div>
            ) : null}
          </section>
          <section aria-label="Calendario y vacaciones" className={card}>
            <fieldset disabled={busy} className="min-w-0">
              <legend className="font-semibold">Color en el horario</legend>
              <p className="text-muted-foreground mt-1 text-sm">
                Color de esta persona en el calendario:{' '}
                <span className="text-foreground">{colorLabel}</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {calendarColors.map((item) => (
                  <label
                    key={item.id}
                    className="relative block"
                    title={item.label}
                    aria-label={item.label}
                  >
                    <input
                      type="radio"
                      name={`calendar-color-${member.userId}`}
                      value={item.id}
                      checked={color === item.id}
                      onChange={() => onChangeCalendarColor(item.id)}
                      className="peer sr-only"
                    />
                    <span className="border-border peer-checked:border-primary peer-focus-visible:ring-ring grid size-10 cursor-pointer place-items-center rounded-lg border peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-disabled:cursor-not-allowed peer-disabled:opacity-60">
                      <span
                        aria-hidden="true"
                        className="grid size-5 place-items-center rounded-full text-white"
                        style={{ backgroundColor: item.swatch }}
                      >
                        {color === item.id ? <Check weight="bold" size={13} /> : null}
                      </span>
                      <span className="sr-only">{item.label}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="border-border border-t pt-4">
              <WorkerVacationAllowance tenantId={tenantId} workerId={member.userId} />
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
