import { useState } from 'react'

import { mcpOrigin } from '@/shared/domain/mcp-consent'
import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

export function ChatGptSettings() {
  const [message, setMessage] = useState('')
  const [confirm, setConfirm] = useState(false)
  const url = mcpOrigin + '/mcp'
  async function revoke() {
    setConfirm(false)
    try {
      const { data } = await createBrowserSupabaseClient().auth.getSession()
      if (!data.session) throw Error('Session')
      const result = await fetch(mcpOrigin + '/disconnect', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + data.session.access_token },
        redirect: 'error',
      })
      if (!result.ok) throw Error('Disconnect')
      setMessage('Acceso retirado. Para volver a conectar, autoriza la cuenta en ChatGPT.')
    } catch {
      setMessage('No se pudo retirar el acceso. Vuelve a iniciar sesión e inténtalo de nuevo.')
    }
  }
  return (
    <section className="bg-card border-border grid content-start gap-4 rounded-xl border p-5 text-sm">
      <h3 className="text-base font-semibold">ChatGPT</h3>
      <p>
        Consulta tu jornada y prepara partes desde el chat. Busca MenosLíos en Plugins, pulsa
        Conectar y elige tu empresa y permisos.
      </p>
      <a
        className="bg-primary text-primary-foreground inline-flex min-h-11 w-fit items-center rounded-md px-4 font-medium"
        href="https://chatgpt.com/plugins"
        target="_blank"
        rel="noopener noreferrer"
      >
        Abrir Plugins en ChatGPT ↗
      </a>
      <details>
        <summary className="cursor-pointer font-medium">¿No aparece MenosLíos?</summary>
        <p className="my-3">
          Si tu espacio lo permite, pulsa + y añade un servidor MCP personalizado. Usa MenosLíos
          como nombre, HTTPS y OAuth. Pega esta dirección y revisa las herramientas. Si no tienes
          permiso, pide al administrador que lo habilite para el equipo.
        </p>
        <code className="break-all select-all">{url}</code>
        <button
          type="button"
          className="text-primary block min-h-10 underline"
          onClick={() =>
            void navigator.clipboard
              .writeText(url)
              .then(() => setMessage('Dirección copiada.'))
              .catch(() => setMessage('Selecciona y copia la dirección.'))
          }
        >
          Copiar dirección
        </button>
      </details>
      {confirm ? (
        <div className="grid gap-2">
          <p>¿Retirar el acceso de ChatGPT a tu cuenta en todas tus empresas?</p>
          <div className="flex gap-4">
            <button type="button" onClick={() => setConfirm(false)}>
              Cancelar
            </button>
            <button type="button" className="text-destructive" onClick={() => void revoke()}>
              Sí, retirar acceso
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="text-muted-foreground w-fit underline"
          onClick={() => setConfirm(true)}
        >
          Retirar acceso de ChatGPT
        </button>
      )}
      <output aria-live="polite">{message}</output>
    </section>
  )
}
