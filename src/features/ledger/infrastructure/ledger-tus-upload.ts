import { createBrowserSupabaseClient } from '@/shared/lib/supabase/client'

import { resumableLedgerChunkSize } from './ledger-upload-checkpoint'

const tusPath = '/storage/v1/upload/resumable'

function tusEndpoint(projectUrl: string) {
  const url = new URL(projectUrl)
  if (/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)) {
    url.hostname = url.hostname.replace('.supabase.co', '.storage.supabase.co')
  }
  return new URL(tusPath, url.origin)
}

type LedgerTusUpload = {
  userId: string
  path: string
  file: File
  uploadUrl: string | null
  signal?: AbortSignal
  onUrl: (url: string) => void
  onProgress?: (bytesSent: number, total: number) => void
}

export async function uploadLedgerFileInChunks(input: LedgerTusUpload) {
  const { VITE_SUPABASE_URL: projectUrl, VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey } =
    import.meta.env
  if (!projectUrl || !publishableKey) throw new Error('No se pudo conectar con el almacén.')
  const endpoint = tusEndpoint(projectUrl)
  const projectOrigin = new URL(projectUrl).origin

  function trusted(value: string, allowCreation: boolean) {
    try {
      const target = new URL(value, endpoint)
      return (
        (target.origin === endpoint.origin || target.origin === projectOrigin) &&
        !target.username &&
        !target.password &&
        !target.search &&
        !target.hash &&
        ((allowCreation && target.pathname === tusPath) ||
          target.pathname.startsWith(`${tusPath}/`))
      )
    } catch {
      return false
    }
  }

  const { Upload } = await import('tus-js-client')
  input.signal?.throwIfAborted()
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(input.file, {
      endpoint: endpoint.href,
      uploadUrl: input.uploadUrl && trusted(input.uploadUrl, false) ? input.uploadUrl : null,
      chunkSize: resumableLedgerChunkSize,
      // Register the upload URL before sending any bytes so the first chunk can also resume.
      uploadDataDuringCreation: false,
      storeFingerprintForResuming: false,
      retryDelays: [0, 1000, 3000, 7000, 15000],
      metadata: {
        bucketName: 'ledger-attachments',
        objectName: input.path,
        contentType: input.file.type,
        cacheControl: '3600',
      },
      onShouldRetry: (error) => {
        if (input.signal?.aborted || navigator.onLine === false) return false
        const status = error.originalResponse?.getStatus()
        return (
          status === 0 ||
          status === 408 ||
          status === 409 ||
          status === 423 ||
          status === 429 ||
          (status === undefined ? Boolean(error.originalRequest) : status >= 500)
        )
      },
      onBeforeRequest: async (request) => {
        if (!trusted(request.getURL(), true)) throw new Error('Destino de archivo no válido.')
        input.signal?.throwIfAborted()
        const { data } = await createBrowserSupabaseClient().auth.getSession()
        input.signal?.throwIfAborted()
        if (!data.session || data.session.user.id !== input.userId) {
          throw new Error('Sesión cambiada. Abre de nuevo este apunte.')
        }
        // Only forward credentials. Supabase still authorizes each operation via RLS.
        request.setHeader('authorization', `Bearer ${data.session.access_token}`)
        request.setHeader('apikey', publishableKey)
        request.setHeader('x-upsert', 'false')
        const underlying: unknown = request.getUnderlyingObject()
        if (typeof XMLHttpRequest !== 'undefined' && underlying instanceof XMLHttpRequest) {
          underlying.timeout = 300_000
        }
      },
      onAfterResponse: (request, response) => {
        const method = request.getMethod()
        const status = response.getStatus()
        // tus otherwise starts a fresh upload on a transient non-2xx HEAD result.
        if (method === 'HEAD' && (status >= 500 || status === 408 || status === 429)) {
          throw new Error('No se pudo consultar el progreso. Reintentando…')
        }
        if (method !== 'POST' || status !== 201) return
        const location = response.getHeader('Location')
        if (!location || !trusted(location, false)) throw new Error('Destino de archivo no válido.')
        input.onUrl(new URL(location, endpoint).href)
      },
      onProgress: input.onProgress ?? null,
      onSuccess: () => finish(),
      onError: (error) => finish(error),
    })
    function finish(error?: unknown) {
      input.signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    function abort() {
      void upload.abort().catch(() => undefined)
      finish(input.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    input.signal?.addEventListener('abort', abort, { once: true })
    upload.start()
  })
}
