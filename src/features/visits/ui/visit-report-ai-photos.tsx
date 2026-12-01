import { Button } from '@doscientos/ui'
import { CameraIcon, ImagesIcon, XIcon } from '@phosphor-icons/react'
import type { ChangeEvent } from 'react'

import { visitReportPhotoLimit } from '@/features/ai'

export type ReportPhoto = { id: string; file: File; url: string }

export function VisitReportAiPhotos({
  photos,
  disabled,
  onChoose,
  onRemove,
}: {
  photos: readonly ReportPhoto[]
  disabled: boolean
  onChoose?: (files: File[]) => void
  onRemove?: (id: string) => void
}) {
  const full = photos.length >= visitReportPhotoLimit
  function select(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length) onChoose?.(files)
  }

  return (
    <div className="space-y-2">
      {onChoose ? (
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Hacer foto', Icon: CameraIcon, capture: true },
            { label: 'Elegir fotos', Icon: ImagesIcon, capture: false },
          ].map(({ label, Icon, capture }) => (
            <label
              key={label}
              className={`border-border bg-background text-foreground focus-within:ring-ring inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium focus-within:ring-2 ${disabled || full ? 'opacity-50' : 'hover:bg-muted cursor-pointer'}`}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                {...(capture ? { capture: 'environment' } : { multiple: true })}
                className="sr-only"
                disabled={disabled || full}
                onChange={select}
              />
            </label>
          ))}
          <span className="text-muted-foreground self-center text-xs">
            {photos.length}/{visitReportPhotoLimit} fotos
          </span>
        </div>
      ) : null}
      {photos.length ? (
        <ul aria-label="Fotos seleccionadas" className="grid gap-2 sm:grid-cols-2">
          {photos.map((photo) => (
            <PhotoTile
              key={photo.id}
              photo={photo}
              disabled={disabled}
              {...(onRemove ? { onRemove: () => onRemove(photo.id) } : {})}
            />
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function PhotoTile({
  photo,
  onRemove,
  disabled,
}: {
  photo: ReportPhoto
  onRemove?: () => void
  disabled: boolean
}) {
  return (
    <li className="bg-card border-border flex min-w-0 items-center gap-2 rounded-lg border p-1.5">
      <img alt="" src={photo.url} className="size-11 shrink-0 rounded-md object-cover" />
      <span className="min-w-0 flex-1 truncate text-sm" title={photo.file.name}>
        {photo.file.name}
      </span>
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="size-11 shrink-0 p-0"
          aria-label={`Quitar ${photo.file.name}`}
          isDisabled={disabled}
          onPress={onRemove}
        >
          <XIcon size={16} aria-hidden="true" />
        </Button>
      ) : null}
    </li>
  )
}
