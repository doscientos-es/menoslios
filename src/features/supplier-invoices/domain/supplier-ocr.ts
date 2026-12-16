import { z } from 'zod'

export const invoiceOcrKeys = [
  'issuerName',
  'issuerTaxId',
  'issuerCountry',
  'recipientName',
  'recipientTaxId',
  'number',
  'issueDate',
  'operationDate',
  'receivedDate',
  'currency',
  'concept',
  'total',
  'purchaseReference',
  'deliveryReference',
  'rectifiedReference',
  'withholding',
] as const

export const invoiceOcrResult = z
  .object({
    fields: z
      .array(
        z
          .object({
            key: z.enum(invoiceOcrKeys),
            value: z.string().max(250).nullable(),
            confidence: z.number().min(0).max(1).nullable(),
            page: z.number().int().min(1).max(30).nullable(),
          })
          .strict(),
      )
      .max(invoiceOcrKeys.length),
    taxes: z
      .array(
        z
          .object({
            rate: z.number().min(0).max(100).nullable(),
            baseCents: z.number().int().safe().nullable(),
            vatCents: z.number().int().safe().nullable(),
            surchargeCents: z.number().int().safe().nullable(),
            withholdingCents: z.number().int().safe().nullable(),
          })
          .strict(),
      )
      .max(30),
    terms: z
      .array(
        z
          .object({
            date: z.string().max(10).nullable(),
            amountCents: z.number().int().safe().nullable(),
          })
          .strict(),
      )
      .max(36),
    lines: z
      .array(
        z
          .object({
            description: z.string().max(200),
            reference: z.string().max(60).nullable(),
            unit: z.string().max(40).nullable(),
            quantity: z.number().positive().nullable(),
            unitCents: z.number().nullable(),
            discountPercent: z.number().min(0).max(100).nullable(),
            baseCents: z.number().int().safe().nullable(),
            vatCents: z.number().int().safe().nullable(),
            rate: z.number().min(0).max(100).nullable(),
          })
          .strict(),
      )
      .max(80),
    multipleDocuments: z.boolean(),
  })
  .strict()

export type InvoiceOcrResult = z.infer<typeof invoiceOcrResult>
