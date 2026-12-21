import {
  Field,
  FieldLabel,
  FieldTitle,
  Button,
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  Input,
  PasswordInput,
  Select,
  SelectContent,
  SelectItem,
  SelectList,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@doscientos/ui'
import { CaretDown, WarningCircle } from '@phosphor-icons/react'
import { useId, type ReactNode } from 'react'

import { fuzzySearch } from '../domain/fuzzy-search'

function Helper({ children, id }: { children: ReactNode; id?: string | undefined }) {
  return (
    <span id={id} className="text-muted-foreground block text-xs leading-5 font-normal">
      {children}
    </span>
  )
}

/** Mensaje de error reutilizable. No renderiza nada si no hay error. */
function FieldError({ id, children }: { id?: string; children?: string | undefined }) {
  if (!children) return null
  return (
    <span
      id={id}
      role="alert"
      className="text-destructive flex items-start gap-1.5 text-xs leading-5 font-medium"
    >
      <WarningCircle aria-hidden="true" weight="fill" className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </span>
  )
}

export function FormField({
  label,
  helper,
  helperId,
  required = false,
  children,
  className,
}: {
  label: string
  helper?: string | undefined
  helperId?: string | undefined
  required?: boolean
  children: ReactNode
  className?: string | undefined
}) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 ${className ?? ''}`}>
      <span className="text-foreground text-[13px] leading-5 font-medium">
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true" title="Obligatorio">
            {' '}
            *
          </span>
        ) : null}
      </span>
      {children}
      {helper ? <Helper id={helperId}>{helper}</Helper> : null}
    </label>
  )
}

/** Text input with a required placeholder, an optional leading icon, helper text and error message. */
export function TextField({
  label,
  value,
  onChange,
  onBlur,
  type = 'text',
  placeholder,
  icon,
  helper,
  className,
  name,
  autoComplete,
  inputMode,
  maxLength,
  minLength,
  required = false,
  showCount = false,
  min,
  max,
  step,
  error,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  type?: string
  placeholder: string
  icon?: ReactNode
  helper?: string
  className?: string
  name?: string
  autoComplete?: string
  inputMode?: 'decimal' | 'email' | 'numeric' | 'search' | 'tel' | 'text' | 'url'
  maxLength?: number
  minLength?: number
  required?: boolean
  showCount?: boolean
  min?: number | string
  max?: number | string
  step?: number | string
  error?: string | undefined
}) {
  const helperId = useId()
  const countId = useId()
  const errorId = useId()
  const hasCount = showCount && maxLength !== undefined
  const describedBy =
    [helper ? helperId : null, hasCount ? countId : null, error ? errorId : null]
      .filter(Boolean)
      .join(' ') || undefined

  return (
    <FormField
      label={label}
      helper={helper}
      helperId={helperId}
      required={required}
      className={className}
    >
      <div className="relative">
        {icon ? (
          <span
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute inset-y-0 left-3 flex items-center"
          >
            {icon}
          </span>
        ) : null}
        <Input
          type={type}
          aria-label={label}
          aria-required={required || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          name={name}
          autoComplete={autoComplete}
          inputMode={inputMode}
          value={value}
          placeholder={placeholder}
          {...(maxLength === undefined ? {} : { maxLength })}
          {...(minLength === undefined ? {} : { minLength })}
          {...(min === undefined ? {} : { min })}
          {...(max === undefined ? {} : { max })}
          {...(step === undefined ? {} : { step })}
          className={[
            icon ? 'pl-9' : '',
            error ? 'border-destructive focus-visible:ring-destructive' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          {...(hasCount ? { style: { paddingRight: '5rem' } } : {})}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
        {hasCount ? (
          <>
            <span
              aria-hidden="true"
              className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs tabular-nums"
            >
              {value.length} / {maxLength}
            </span>
            <span id={countId} className="sr-only">
              {value.length} de {maxLength} caracteres.
            </span>
          </>
        ) : null}
      </div>
      {/* Fuera del div.relative para que el contador no se desplace */}
      <FieldError id={errorId}>{error}</FieldError>
    </FormField>
  )
}

/** Password input with an explicit label, visibility toggle, optional helper text and error message. */
export function PasswordField({
  label,
  value,
  onChange,
  placeholder,
  helper,
  className,
  name,
  autoComplete,
  maxLength,
  error,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  helper?: string
  className?: string
  name?: string
  autoComplete?: string
  maxLength?: number
  error?: string | undefined
}) {
  const id = useId()
  const helperId = useId()
  const errorId = useId()
  return (
    <Field className={`gap-1.5 ${className ?? ''}`} data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="text-foreground text-[13px] leading-5 font-medium">
        {label}
      </FieldLabel>
      <PasswordInput
        id={id}
        name={name}
        autoComplete={autoComplete}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={
          [error && errorId, helper && helperId].filter(Boolean).join(' ') || undefined
        }
        onChange={(event) => onChange(event.target.value)}
      />
      {helper ? <Helper id={helperId}>{helper}</Helper> : null}
      <FieldError id={errorId}>{error}</FieldError>
    </Field>
  )
}

const NONE_KEY = '__none__'

export type SelectOption = { value: string; label: string }

/** Accessible dropdown built on the design-system Select. An empty-string value is a valid option. */
export function SelectField({
  label,
  hideLabel = false,
  isDisabled = false,
  value,
  options,
  onChange,
  placeholder,
  className,
  controlClassName,
  searchable,
  emptyMessage,
  error,
}: {
  label: string
  hideLabel?: boolean
  isDisabled?: boolean
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  controlClassName?: string
  searchable?: boolean
  emptyMessage?: string
  error?: string | undefined
}) {
  const errorId = useId()
  const hasEmpty = options.some((option) => option.value === '')
  const selectedKey = value === '' && !hasEmpty ? null : value || NONE_KEY
  const control =
    (searchable ?? options.length >= 8) ? (
      <Combobox
        aria-label={label}
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        {...(error ? { 'aria-describedby': errorId } : {})}
        selectedKey={selectedKey}
        defaultFilter={(text, query) => fuzzySearch(query, text)}
        menuTrigger="focus"
        allowsEmptyCollection={emptyMessage !== undefined}
        onSelectionChange={(key) => {
          if (key !== null) onChange(key === NONE_KEY ? '' : String(key))
        }}
      >
        <div className="relative">
          <ComboboxInput placeholder={placeholder ?? 'Seleccionar o buscar…'} className="pr-10" />
          <Button
            variant="ghost"
            aria-label={`Mostrar opciones de ${label.toLocaleLowerCase('es')}`}
            className="absolute top-0 right-0 h-full w-10 px-0"
          >
            <CaretDown aria-hidden="true" className="text-muted-foreground size-4" />
          </Button>
        </div>
        <ComboboxContent>
          <ComboboxList
            emptyState={
              <p className="text-muted-foreground p-3 text-sm">
                {emptyMessage ?? 'No hay coincidencias. Prueba con otra búsqueda.'}
              </p>
            }
          >
            {options.map((option) => (
              <ComboboxItem
                key={option.value || NONE_KEY}
                id={option.value || NONE_KEY}
                textValue={option.label}
              >
                {option.label}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    ) : (
      <Select
        aria-label={label}
        isDisabled={isDisabled}
        isInvalid={Boolean(error)}
        {...(error ? { 'aria-describedby': errorId } : {})}
        selectedKey={selectedKey}
        onSelectionChange={(key) => {
          if (key === null) return
          onChange(key === NONE_KEY ? '' : String(key))
        }}
        {...(placeholder ? { placeholder } : {})}
      >
        <SelectTrigger {...(controlClassName ? { className: controlClassName } : {})}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectList>
            {options.map((option) => (
              <SelectItem key={option.value || NONE_KEY} id={option.value || NONE_KEY}>
                {option.label}
              </SelectItem>
            ))}
          </SelectList>
        </SelectContent>
      </Select>
    )

  const errorText = <FieldError id={errorId}>{error}</FieldError>

  if (hideLabel) {
    return (
      <div className={className}>
        {control}
        {errorText}
      </div>
    )
  }
  return (
    <Field className={`min-w-0 gap-1.5 ${className ?? ''}`} data-invalid={error ? true : undefined}>
      <FieldTitle className="text-foreground text-[13px] leading-5 font-medium">{label}</FieldTitle>
      {control}
      {errorText}
    </Field>
  )
}

export function TextareaField({
  label,
  hideLabel = false,
  value,
  onChange,
  placeholder,
  helper,
  className,
  maxLength,
  minLength,
  error,
}: {
  label: string
  hideLabel?: boolean
  value: string
  onChange: (value: string) => void
  placeholder: string
  helper?: string
  className?: string
  maxLength?: number
  minLength?: number
  error?: string | undefined
}) {
  const errorId = useId()
  const helperId = useId()
  const id = useId()
  const control = (
    <Textarea
      id={id}
      aria-label={label}
      aria-invalid={error ? true : undefined}
      aria-describedby={
        [error && errorId, helper && helperId].filter(Boolean).join(' ') || undefined
      }
      value={value}
      placeholder={placeholder}
      {...(maxLength === undefined ? {} : { maxLength })}
      {...(minLength === undefined ? {} : { minLength })}
      onChange={(event) => onChange(event.target.value)}
    />
  )
  const errorText = <FieldError id={errorId}>{error}</FieldError>

  if (hideLabel) {
    return (
      <div className={className}>
        {control}
        {helper ? <Helper id={helperId}>{helper}</Helper> : null}
        {errorText}
      </div>
    )
  }
  return (
    <Field className={`min-w-0 gap-1.5 ${className ?? ''}`} data-invalid={error ? true : undefined}>
      <FieldLabel htmlFor={id} className="text-foreground text-[13px] leading-5 font-medium">
        {label}
      </FieldLabel>
      {control}
      {helper ? <Helper id={helperId}>{helper}</Helper> : null}
      {errorText}
    </Field>
  )
}
