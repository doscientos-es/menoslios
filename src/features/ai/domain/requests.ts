export type AiDocument = {
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp'
  data: string
}

export type AiRequest =
  | { task: 'receipt'; document: AiDocument }
  | { task: 'visit-report'; visitId: string; note: string }
  | {
      task: 'estimate'
      messages: { role: 'user' | 'model'; text: string }[]
      document?: AiDocument
    }
