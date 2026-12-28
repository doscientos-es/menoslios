import { Button, Tabs, TabsList, TabsTrigger } from '@doscientos/ui'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'

import { AiTestSettings } from '@/features/ai'
import { useSession } from '@/features/auth'
import { BillingSection } from '@/features/billing'
import doscientosLogo from '@/shared/assets/logo.svg'
import type { Tenant } from '@/shared/domain/types'
import { brand } from '@/shared/lib/brand'
import { useTenantData } from '@/shared/store/store'
import { WorkspacePageHeading, WorkspacePageTabs } from '@/shared/ui/workspace-page-chrome'

import { version } from '../../../../package.json'
import { patchTenant } from '../application/settings-actions'
import { ChangelogSection } from './changelog-section'
import { ChatGptSettings } from './chatgpt-settings'
import { CompanyTab, OperatingDefaultsTab } from './company-tab'
import { GoogleCalendarSettings } from './google-calendar-settings'
import { GoogleContactsSettings } from './google-contacts-settings'
import {
  companyFields,
  companySettingsPatch,
  companySettingsValid,
  defaultsFields,
  defaultsSettingsPatch,
  defaultsSettingsValid,
  toForm,
  type Form,
} from './settings-form'
import { StripeConnectSettings } from './stripe-connect-settings'
import { AccountSettings } from './user-settings-page'

export type SettingsTab =
  | 'empresa'
  | 'operativa'
  | 'cuenta'
  | 'integraciones'
  | 'plan'
  | 'novedades'

const labels: Record<SettingsTab, string> = {
  empresa: 'Empresa',
  operativa: 'Presupuestos y facturas',
  cuenta: 'Mi cuenta',
  integraciones: 'Integraciones',
  plan: 'Suscripción de Menos Líos',
  novedades: 'Novedades',
}

export function SettingsPage() {
  const { tenant } = useTenantData()
  return <SettingsContent key={tenant.id} tenant={tenant} />
}

function SettingsContent({ tenant }: { tenant: Tenant }) {
  const session = useSession()
  const navigate = useNavigate()
  const { tab: requested, seccion, contacts, periodo } = useSearch({ from: '/ajustes' })
  const [form, setForm] = useState<Form>(() => toForm(tenant))
  const [saved, setSaved] = useState(false)

  const canPlan = Boolean(session?.tenantId && session.role === 'admin')
  const allowed: SettingsTab[] = ['empresa', 'operativa', 'cuenta', 'integraciones']
  if (canPlan) allowed.push('plan')
  allowed.push('novedades')
  const tab = allowed.find((id) => id === requested) ?? 'empresa'
  const editsCompany = tab === 'empresa' || tab === 'operativa'

  const set = (key: keyof Form) => (value: string) => {
    setForm((f) => ({ ...f, [key]: value }))
    setSaved(false)
  }
  const fields = tab === 'operativa' ? defaultsFields : companyFields
  const initial = toForm(tenant)
  const dirty = fields.some((key) => form[key] !== initial[key])
  const valid = tab === 'operativa' ? defaultsSettingsValid(form) : companySettingsValid(form)

  function save() {
    if (!valid) return
    patchTenant(
      tab === 'operativa' ? defaultsSettingsPatch(form, tenant) : companySettingsPatch(form),
    )
    setSaved(true)
  }

  return (
    <div className={editsCompany ? 'max-w-5xl space-y-4' : 'max-w-3xl space-y-6'}>
      {tab !== 'novedades' ? <WorkspacePageHeading title="Ajustes" /> : null}

      {tab !== 'novedades' ? (
        <WorkspacePageTabs>
          <Tabs
            selectedKey={tab}
            onSelectionChange={(key) => {
              setSaved(false)
              void navigate({ to: '/ajustes', search: { tab: key as SettingsTab } })
            }}
          >
            <TabsList aria-label="Secciones de ajustes">
              {allowed
                .filter((id) => id !== 'novedades')
                .map((id) => (
                  <TabsTrigger key={id} id={id}>
                    {labels[id]}
                  </TabsTrigger>
                ))}
            </TabsList>
          </Tabs>
        </WorkspacePageTabs>
      ) : (
        <Link to="/ajustes" search={{ tab: 'empresa' }} className="text-primary text-sm underline">
          Volver a Ajustes
        </Link>
      )}

      {tab === 'empresa' ? <CompanyTab form={form} set={set} tenant={tenant} /> : null}
      {tab === 'operativa' ? <OperatingDefaultsTab form={form} set={set} tenant={tenant} /> : null}
      {tab === 'cuenta' ? <AccountSettings /> : null}
      {tab === 'integraciones' ? (
        <section aria-labelledby="integrations-heading" className="space-y-4">
          <h2 id="integrations-heading" className="text-lg font-semibold">
            Integraciones
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {contacts ? null : (
              <>
                <StripeConnectSettings tenantId={tenant.id} />
                <ChatGptSettings />
                <GoogleCalendarSettings />
                <AiTestSettings tenantId={tenant.id} userId={session?.userId} />
              </>
            )}
            <GoogleContactsSettings key={tenant.id} tenantId={tenant.id} />
          </div>
        </section>
      ) : null}
      {tab === 'plan' && session?.tenantId ? (
        <BillingSection
          tenantId={session.tenantId}
          companyName={tenant.name}
          referralView={seccion === 'referidos'}
          periodControl={{
            period: periodo ?? 'year',
            onChange: (next) =>
              void navigate({
                to: '/ajustes',
                search: { tab: 'plan', ...(seccion ? { seccion } : {}), periodo: next },
              }),
          }}
        />
      ) : null}
      {tab === 'novedades' ? <ChangelogSection /> : null}

      {editsCompany ? (
        <div
          className={`bg-card border-border flex flex-wrap items-center justify-end gap-3 rounded-lg border p-3 ${dirty ? 'sticky bottom-0 z-10' : ''}`}
        >
          <p role="status" className="text-muted-foreground mr-auto text-sm">
            {dirty
              ? valid
                ? 'Cambios sin guardar'
                : 'Revisa los campos marcados antes de guardar.'
              : saved
                ? 'Cambios guardados'
                : null}
          </p>
          <Button isDisabled={!dirty || !valid} onPress={save}>
            Guardar cambios
          </Button>
        </div>
      ) : null}

      <footer className="border-border flex flex-wrap items-center justify-between gap-4 border-t pt-5">
        <div className="flex items-center gap-4">
          <span className="flex h-10 w-12 shrink-0 items-center justify-center">
            <img src={brand.mark} alt={brand.name} className="h-5 w-auto" />
          </span>
          <div className="leading-tight">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h2 className="text-sm font-semibold">{brand.name}</h2>
              <span className="text-muted-foreground text-xs">v{version}</span>
              <Link
                to="/ajustes"
                search={{ tab: 'novedades' }}
                className="text-muted-foreground hover:text-foreground text-xs underline"
              >
                Novedades
              </Link>
            </div>
            <p className="text-muted-foreground text-xs">{brand.tagline}</p>
          </div>
        </div>
        <a
          href={brand.makerUrl}
          target="_blank"
          rel="noopener"
          className="text-muted-foreground hover:text-foreground flex items-center gap-2 text-xs transition-colors"
        >
          Un producto de
          <img src={doscientosLogo} alt={brand.maker} className="h-3 w-auto" />
        </a>
      </footer>
    </div>
  )
}
