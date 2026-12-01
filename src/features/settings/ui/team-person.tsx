import { Badge } from '@doscientos/ui'
import { ShieldCheck } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'

import { UserAvatar } from '@/features/auth'

import type { TeamMember } from '../application/team-actions'

function PersonAvatar({ member }: { member: TeamMember }) {
  return (
    <UserAvatar
      name={member.fullName || member.email}
      userId={member.userId}
      className="size-11 shrink-0"
    />
  )
}

export function TeamPersonCard({
  member,
  isMe,
  functions,
}: {
  member: TeamMember
  isMe: boolean
  functions: string[] | null
}) {
  return (
    <li className="min-w-0">
      <Link
        to="/trabajadores"
        search={{ persona: member.userId }}
        className="border-border bg-card hover:border-primary/40 hover:bg-muted/40 focus-visible:ring-ring flex h-full min-w-0 flex-col gap-4 rounded-xl border p-4 transition-colors focus-visible:ring-2 focus-visible:outline-none"
      >
        <div className="flex min-w-0 items-start gap-3">
          <PersonAvatar member={member} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold break-words">
              {member.fullName || member.email}
              {isMe ? <span className="text-muted-foreground font-normal"> · Tú</span> : null}
              {member.role === 'admin' ? (
                <Badge variant="outline" title="Administrador" className="ml-2 align-middle">
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  <span className="sr-only">Administrador</span>
                </Badge>
              ) : null}
            </p>
            {member.fullName ? (
              <p className="text-muted-foreground mt-1 text-xs break-all">{member.email}</p>
            ) : null}
          </div>
          <span aria-hidden="true" className="text-muted-foreground text-lg">
            →
          </span>
        </div>
        {functions !== null ? (
          <span className="text-muted-foreground text-xs break-words">
            {functions.length ? functions.join(' · ') : 'Sin funciones asignadas'}
          </span>
        ) : null}
        <span className="text-primary mt-auto text-xs font-medium">Ver ficha →</span>
      </Link>
    </li>
  )
}
