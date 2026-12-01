import { beforeEach, describe, expect, it, vi } from 'vitest'

const { uploaded, pending, saveBatch, upload } = vi.hoisted(() => ({
  uploaded: vi.fn(),
  pending: vi.fn(),
  saveBatch: vi.fn(),
  upload: vi.fn(),
}))
vi.mock('./visit-photo-actions', () => ({
  listVisitPhotos: uploaded,
  photoExtension: (file: File) => {
    if (file.type !== 'image/jpeg') throw new Error('Unsupported file')
    return 'jpg'
  },
  uploadVisitPhoto: upload,
}))
vi.mock('./visit-photo-queue', async (load) => ({
  ...(await load()),
  listPendingVisitPhotos: pending,
  savePendingVisitPhotoBatch: saveBatch,
}))

import { stageVisitReportPhotos } from './stage-visit-report-photos'

const file = new File(['image'], 'foto.jpg', { type: 'image/jpeg' })
const scope = ['authorized-user', 'authorized-tenant', 'assigned-visit'] as const

beforeEach(() => {
  vi.clearAllMocks()
  uploaded.mockResolvedValue([])
  pending.mockResolvedValue([])
})

describe('photos approved in report review', () => {
  it('stages the original locally under the assigned visit and never uploads it', async () => {
    await stageVisitReportPhotos(...scope, [file], new AbortController().signal)
    expect(uploaded).toHaveBeenCalledWith(scope[1], scope[2])
    expect(pending).toHaveBeenCalledWith(...scope)
    expect(saveBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: scope[0],
        tenantId: scope[1],
        visitId: scope[2],
        blob: file,
        phase: 'other',
        name: 'foto.jpg',
      }),
    ])
    expect(upload).not.toHaveBeenCalled()
  })

  it('does not stage on navigation or when the visit would exceed its attachment limit', async () => {
    uploaded.mockResolvedValue(Array.from({ length: 20 }))
    await expect(
      stageVisitReportPhotos(...scope, [file], new AbortController().signal),
    ).rejects.toThrow('hasta 20')
    await expect(stageVisitReportPhotos(...scope, [file], AbortSignal.abort())).rejects.toThrow()
    expect(saveBatch).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  })
})
