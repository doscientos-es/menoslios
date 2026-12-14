import { Button } from '@doscientos/ui'
import { Paperclip } from '@phosphor-icons/react'
import { useId, useState } from 'react'

import { uploadExtension, uploadHint } from '@/shared/domain/upload-file'

export function UploadFileField({
  label,
  file,
  onChange,
  rules,
  disabled = false,
  compact = false,
}: {
  label: string
  file: File | null
  onChange: (file: File | null) => void
  rules: Parameters<typeof uploadExtension>[1]
  disabled?: boolean
  compact?: boolean
}) {
  const id = useId()
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  function accept(selected: File | undefined) {
    if (!selected) return
    try {
      uploadExtension(selected, rules)
      setError('')
      onChange(selected)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo seleccionar el archivo.')
      onChange(null)
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      {!compact ? (
        <label htmlFor={id} className="block text-sm font-medium">
          {label}
        </label>
      ) : null}
      <div
        className={`border-input rounded-lg border border-dashed transition-colors ${compact ? 'focus-within:border-ring focus-within:ring-ring/40 relative flex min-h-11 items-center gap-2 px-3 focus-within:ring-2' : 'p-3'} ${dragging ? 'bg-accent' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          if (!disabled) setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
        }}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (!disabled) accept(event.dataTransfer.files[0])
        }}
      >
        {compact ? (
          <label htmlFor={id} className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <Paperclip aria-hidden="true" size={16} className="shrink-0" />
            <span className="truncate">{file ? 'Cambiar factura' : label}</span>
          </label>
        ) : (
          <p className="text-muted-foreground mb-2 text-center text-xs">
            Arrastra un archivo o selecciónalo
          </p>
        )}
        <input
          id={id}
          type="file"
          accept={Object.keys(rules.types).join(',')}
          aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}
          aria-invalid={!!error}
          disabled={disabled}
          className={
            compact
              ? 'absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed'
              : 'border-input file:bg-muted file:text-foreground focus-visible:outline-ring block min-h-11 w-full min-w-0 rounded-md border p-1 text-sm file:mr-2 file:cursor-pointer file:rounded file:border-0 file:px-3 file:py-2 disabled:opacity-50'
          }
          onChange={(event) => {
            accept(event.currentTarget.files?.[0])
            event.currentTarget.value = ''
          }}
        />
      </div>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        {uploadHint(rules)}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-destructive text-sm">
          {error}
        </p>
      ) : null}
      {file ? (
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
          <span
            className={compact ? 'min-w-0 flex-1 truncate' : 'min-w-0 flex-1 break-all'}
            title={file.name}
          >
            {file.name}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Quitar archivo seleccionado: ${file.name}`}
            className="min-h-11"
            isDisabled={disabled}
            onPress={() => {
              setError('')
              onChange(null)
            }}
          >
            Quitar
          </Button>
        </div>
      ) : null}
    </div>
  )
}
