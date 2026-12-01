import {
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@doscientos/ui'
import { Buildings, Check, Key, Plus, SignOut } from '@phosphor-icons/react'

import { roleLabels, UserAvatar, type AuthSession } from '@/features/auth'

import { navIcons } from './nav-icons'
import { PlatformMenuSection } from './platform-menu-section'

const accountMenuIconClass =
  'grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground'

type AccountMenuPath = '/personalizar' | '/ajustes' | '/nueva-contrasena'

type AccountMenuProps = {
  placement: 'top start' | 'bottom end'
  session: AuthSession | null
  userName: string
  canSeeSettings: boolean
  hasPlatformAccess: boolean
  onSwitchCompany: (companyId: string) => void
  onCreateCompany: () => void
  onOpenPlatform: () => void
  onNavigate: (path: AccountMenuPath) => void
  onSignOut: () => void
}

/** Account actions shared by the desktop sidebar and mobile header. */
export function AccountMenu({
  placement,
  session,
  userName,
  canSeeSettings,
  hasPlatformAccess,
  onSwitchCompany,
  onCreateCompany,
  onOpenPlatform,
  onNavigate,
  onSignOut,
}: AccountMenuProps) {
  return (
    <DropdownMenuContent
      placement={placement}
      aria-label="Menú de cuenta"
      className="border-border/80 max-h-[calc(100dvh-1rem)] w-80 max-w-[calc(100vw-1rem)] rounded-2xl p-2 shadow-2xl"
    >
      <DropdownMenuLabel className="from-primary/10 via-primary/5 to-background rounded-xl bg-gradient-to-br p-3.5 font-normal">
        <div className="flex min-w-0 items-center gap-3">
          <div aria-hidden="true">
            <UserAvatar
              name={userName}
              avatarUrl={session?.avatarUrl}
              className="ring-background size-11 shadow-sm ring-2"
            />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-foreground block truncate text-sm font-semibold">{userName}</span>
            {session?.email && session.email !== userName ? (
              <span className="text-muted-foreground block truncate text-xs">{session.email}</span>
            ) : null}
            {session?.role ? (
              <span className="bg-background/80 text-muted-foreground mt-1.5 inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold">
                {roleLabels[session.role]}
              </span>
            ) : null}
          </div>
        </div>
      </DropdownMenuLabel>

      <DropdownMenuSeparator className="my-2" />
      <DropdownMenuGroup>
        <DropdownMenuLabel className="text-foreground px-2 pt-1 pb-1.5 text-xs font-semibold">
          Empresas
        </DropdownMenuLabel>
        {(session?.companies ?? []).map((company) => {
          const isActive = company.id === session?.tenantId
          return (
            <DropdownMenuItem
              key={company.id}
              textValue={`${company.name}${isActive ? ', empresa activa' : ''}`}
              className={`min-h-14 gap-3 rounded-xl px-2.5 py-2 ${
                isActive ? 'bg-primary/10 text-primary focus:bg-primary/15 focus:text-primary' : ''
              }`}
              onAction={() => {
                if (!isActive) onSwitchCompany(company.id)
              }}
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-xl ${
                  isActive ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'
                }`}
              >
                <Buildings className="size-[18px]" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{company.name}</span>
                <span className="text-muted-foreground block truncate text-xs">
                  {roleLabels[company.role]}
                </span>
              </span>
              {isActive ? (
                <span className="bg-background text-primary inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold">
                  <Check className="size-3" aria-hidden="true" />
                  Activa
                </span>
              ) : null}
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuItem
          textValue="Nueva empresa"
          className="mt-1 min-h-11 gap-3 rounded-xl px-2.5 py-2"
          onAction={onCreateCompany}
        >
          <span className="border-primary/30 bg-primary/5 text-primary grid size-8 shrink-0 place-items-center rounded-lg border border-dashed">
            <Plus className="size-4" aria-hidden="true" />
          </span>
          Nueva empresa…
        </DropdownMenuItem>
      </DropdownMenuGroup>

      {hasPlatformAccess ? (
        <>
          <DropdownMenuSeparator className="my-2" />
          <PlatformMenuSection onOpen={onOpenPlatform} />
        </>
      ) : null}

      <DropdownMenuSeparator className="my-2" />
      <DropdownMenuGroup>
        <DropdownMenuLabel className="text-foreground px-2 pt-1 pb-1.5 text-xs font-semibold">
          Cuenta
        </DropdownMenuLabel>
        {canSeeSettings ? (
          <>
            <DropdownMenuItem
              textValue="Personalizar Menos Líos"
              className="min-h-11 gap-3 rounded-xl px-2.5 py-2"
              onAction={() => onNavigate('/personalizar')}
            >
              <span className={accountMenuIconClass}>{navIcons.personalize}</span>
              Personalizar Menos Líos
            </DropdownMenuItem>
            <DropdownMenuItem
              textValue="Ajustes"
              className="min-h-11 gap-3 rounded-xl px-2.5 py-2"
              onAction={() => onNavigate('/ajustes')}
            >
              <span className={accountMenuIconClass}>{navIcons.settings}</span>
              Ajustes
            </DropdownMenuItem>
          </>
        ) : null}
        <DropdownMenuItem
          textValue="Cambiar contraseña"
          className="min-h-11 gap-3 rounded-xl px-2.5 py-2"
          onAction={() => onNavigate('/nueva-contrasena')}
        >
          <span className={accountMenuIconClass}>
            <Key className="size-[18px]" aria-hidden="true" />
          </span>
          Cambiar contraseña
        </DropdownMenuItem>
      </DropdownMenuGroup>

      <DropdownMenuSeparator className="my-2" />
      <DropdownMenuItem
        textValue="Cerrar sesión"
        variant="destructive"
        className="min-h-11 gap-3 rounded-xl px-2.5 py-2"
        onAction={onSignOut}
      >
        <span className="bg-destructive/10 text-destructive grid size-8 shrink-0 place-items-center rounded-lg">
          <SignOut className="size-[18px]" aria-hidden="true" />
        </span>
        Cerrar sesión
      </DropdownMenuItem>
    </DropdownMenuContent>
  )
}
