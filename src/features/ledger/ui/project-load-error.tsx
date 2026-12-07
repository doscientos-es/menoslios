import { Button } from '@doscientos/ui'

export function ProjectLoadError({ retry }: { retry: () => void }) {
  return (
    <div role="alert" className="space-y-2 text-sm">
      <p>No se pudo cargar la información del proyecto. Comprueba tu conexión y tus permisos.</p>
      <Button variant="outline" size="sm" onPress={retry}>
        Reintentar
      </Button>
    </div>
  )
}
