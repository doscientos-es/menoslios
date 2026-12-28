import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@doscientos/ui'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { AiTestSettings } from '@/features/ai'
import { useCompanyActions, useSession } from '@/features/auth'

import { ChangelogSection } from './changelog-section'
import { ChatGptSettings } from './chatgpt-settings'
import { GoogleCalendarSettings } from './google-calendar-settings'
import { TechnicianPractice } from './technician-practice'
import { WorkerPhotoSettings } from './worker-photo-settings'

export function UserSettingsPage() {
  const { tab } = useSearch({ from: '/ajustes' })
  const navigate = useNavigate()
  const session = useSession()
  const selectedTab = tab === 'integraciones' || tab === 'novedades' ? tab : 'cuenta'
  return (
    <div className="space-y-5">
      {selectedTab !== 'novedades' ? <h1 className="text-xl font-semibold">Ajustes</h1> : null}
      <Tabs
        selectedKey={selectedTab}
        onSelectionChange={(key) => {
          if (key === 'cuenta' || key === 'integraciones' || key === 'novedades')
            void navigate({ to: '/ajustes', search: { tab: key } })
        }}
      >
        <TabsList aria-label="Secciones de ajustes">
          <TabsTrigger id="cuenta">Mi cuenta</TabsTrigger>
          <TabsTrigger id="integraciones">Integraciones</TabsTrigger>
          <TabsTrigger id="novedades">Novedades</TabsTrigger>
        </TabsList>
      </Tabs>
      {selectedTab === 'integraciones' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <ChatGptSettings />
          <GoogleCalendarSettings />
          {session?.tenantId ? (
            <AiTestSettings tenantId={session.tenantId} userId={session.userId} />
          ) : null}
        </div>
      ) : selectedTab === 'novedades' ? (
        <ChangelogSection />
      ) : (
        <AccountSettings />
      )}
    </div>
  )
}

export function AccountSettings() {
  const session = useSession()
  const { switchTo } = useCompanyActions()
  const [switching, setSwitching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const companies = session?.companies ?? []

  async function changeCompany(id: string) {
    if (switching || id === session?.tenantId || !companies.some((company) => company.id === id))
      return
    setError(null)
    setSwitching(true)
    try {
      await switchTo(id)
    } catch {
      setError('No se pudo cambiar de empresa. Inténtalo de nuevo.')
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Cuenta y seguridad</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {session?.tenantId ? (
            <WorkerPhotoSettings userId={session.userId} name={session.fullName || session.email} />
          ) : null}
          {session?.fullName ? <p className="font-medium">{session.fullName}</p> : null}
          <p className="text-muted-foreground text-sm">{session?.email}</p>
          <Link to="/nueva-contrasena" className="text-sm font-medium underline">
            Cambiar contraseña
          </Link>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Mis empresas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-sm">
            {companies.length > 1
              ? 'Elige la empresa en la que quieres trabajar.'
              : 'Solo tienes acceso a esta empresa.'}
          </p>
          <ul className="space-y-2">
            {companies.map((company) => (
              <li key={company.id} className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-medium">{company.name}</span>
                {company.id === session?.tenantId ? (
                  <span className="text-muted-foreground text-sm">Empresa actual</span>
                ) : (
                  <Button
                    variant="outline"
                    isDisabled={switching}
                    onPress={() => void changeCompany(company.id)}
                  >
                    Cambiar a {company.name}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {switching ? <output>Cambiando de empresa…</output> : null}
          {error ? (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
      <TechnicianPractice />
    </div>
  )
}
