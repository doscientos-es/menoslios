import { z } from 'zod'

export const visitReportSuggestionLimit = 850
export const visitReportSourceLimit = 2000
export const visitReportDetailLimit = 280
export const visitReportPhotoLimit = 2

export const visitReportSuggestionSchema = z
  .object({
    workDone: z.string().trim().max(visitReportSuggestionLimit),
    incidents: z.string().trim().max(visitReportSuggestionLimit),
    nextActions: z.string().trim().max(visitReportSuggestionLimit),
    duration: z.string().trim().max(visitReportDetailLimit).default(''),
    materials: z.string().trim().max(visitReportDetailLimit).default(''),
  })
  .strict()

export type VisitReportSuggestion = z.infer<typeof visitReportSuggestionSchema>
