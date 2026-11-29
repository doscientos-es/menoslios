import { logoUpload, uploadExtension } from '@/shared/domain/upload-file'
import { browserFileStorage } from '@/shared/lib/supabase/browser-file-storage'

export async function uploadBrandLogo(tenantId: string, file: File): Promise<string> {
  const extension = uploadExtension(file, logoUpload)
  const storage = browserFileStorage('brand-logos')
  const path = `${tenantId}/${crypto.randomUUID()}.${extension}`
  try {
    await storage.upload({ path, body: file, contentType: file.type, upsert: false })
  } catch {
    throw new Error('No se pudo subir el logo. Vuelve a intentarlo.')
  }
  return storage.getPublicUrl(path).url
}
