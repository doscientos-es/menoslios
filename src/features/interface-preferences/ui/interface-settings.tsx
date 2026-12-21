import { Button, Card, CardContent, CardHeader, CardTitle, IconButton } from '@doscientos/ui'
import { ArrowDown, ArrowUp, Desktop, Eye, EyeSlash, Star } from '@phosphor-icons/react'
import { useContext } from 'react'

import { NavigationLayoutContext } from '../application/use-navigation-layout'
import { moveNavigationItem, type Destination } from '../domain/navigation-layout'
import { MobileBarSettings } from './mobile-bar-settings'

export function InterfaceSettings() {
  const layout = useContext(NavigationLayoutContext)
  if (!layout) return null
  const {
    desktop,
    desktopHidden,
    desktopFavorites,
    setDesktopGroups,
    setDesktopItems,
    setDesktopVisibility,
    setDesktopFavorite,
  } = layout
  const linkSettings = {
    hidden: new Set(desktopHidden.map((item) => item.to)),
    favorites: new Set(desktopFavorites.map((item) => item.to)),
    onChange: setDesktopItems,
    onVisibilityChange: setDesktopVisibility,
    onFavoriteChange: setDesktopFavorite,
  }

  return (
    <div className="grid gap-5">
      <p className="text-muted-foreground text-sm">
        Los cambios se aplican al momento y se guardan en este navegador para tu cuenta y empresa.
      </p>
      <MobileBarSettings {...layout} />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Desktop aria-hidden="true" /> Barra lateral del ordenador
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground text-sm">
            Ordena los accesos, usa el ojo para mover a «Otros» los que menos utilizas y la estrella
            para fijar tus favoritos arriba, solo con icono.
          </p>
          {desktop.length === 1 && desktop[0] ? (
            <OrderedLinks items={desktop[0].items} {...linkSettings} />
          ) : (
            <ol className="space-y-2">
              {desktop.map((group, index) => (
                <li key={group.id} className="border-border space-y-1 rounded-lg border px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{group.label}</span>
                    <OrderButtons
                      label={`grupo ${group.label}`}
                      index={index}
                      count={desktop.length}
                      onMove={(direction) =>
                        setDesktopGroups(
                          moveNavigationItem(
                            desktop.map((item) => item.id),
                            index,
                            direction,
                          ),
                        )
                      }
                    />
                  </div>
                  {group.items.length > 0 ? (
                    <details>
                      <summary className="text-muted-foreground cursor-pointer py-2 text-sm">
                        Editar accesos de {group.label}
                      </summary>
                      <OrderedLinks items={group.items} {...linkSettings} />
                    </details>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          <Button variant="outline" size="sm" onPress={layout.resetDesktop}>
            Restaurar barra lateral
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}

function OrderedLinks({
  items,
  hidden,
  favorites,
  onChange,
  onVisibilityChange,
  onFavoriteChange,
}: {
  items: readonly Destination[]
  hidden: ReadonlySet<string>
  favorites: ReadonlySet<string>
  onChange: (ids: string[]) => void
  onVisibilityChange: (to: string, visible: boolean) => void
  onFavoriteChange: (to: string, favorite: boolean) => void
}) {
  return (
    <ol className="divide-border divide-y">
      {items.map((item, index) => {
        const isHidden = hidden.has(item.to)
        const isFavorite = favorites.has(item.to)
        return (
          <li key={item.to} className="flex items-center justify-between gap-2 py-1 text-sm">
            <div className="min-w-0">
              <span>{item.label}</span>
              {isHidden ? (
                <span className="text-muted-foreground block text-xs">En Otros</span>
              ) : null}
              {isFavorite ? (
                <span className="text-muted-foreground block text-xs">Favorito</span>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {isHidden ? null : (
                <IconButton
                  variant="ghost"
                  label={
                    isFavorite
                      ? `Quitar ${item.label} de favoritos`
                      : `Marcar ${item.label} como favorito`
                  }
                  onPress={() => onFavoriteChange(item.to, !isFavorite)}
                >
                  <Star aria-hidden="true" weight={isFavorite ? 'fill' : 'regular'} />
                </IconButton>
              )}
              {item.canHide !== false ? (
                <IconButton
                  variant="ghost"
                  label={isHidden ? `Mostrar ${item.label}` : `Ocultar ${item.label}`}
                  onPress={() => onVisibilityChange(item.to, isHidden)}
                >
                  {isHidden ? <EyeSlash aria-hidden="true" /> : <Eye aria-hidden="true" />}
                </IconButton>
              ) : null}
              {items.length > 1 ? (
                <OrderButtons
                  label={item.label}
                  index={index}
                  count={items.length}
                  onMove={(direction) =>
                    onChange(
                      moveNavigationItem(
                        items.map((entry) => entry.to),
                        index,
                        direction,
                      ),
                    )
                  }
                />
              ) : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function OrderButtons({
  label,
  index,
  count,
  onMove,
}: {
  label: string
  index: number
  count: number
  onMove: (direction: -1 | 1) => void
}) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Subir ${label}`}
        isDisabled={index === 0}
        onPress={() => onMove(-1)}
      >
        <ArrowUp aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Bajar ${label}`}
        isDisabled={index === count - 1}
        onPress={() => onMove(1)}
      >
        <ArrowDown aria-hidden="true" />
      </Button>
    </div>
  )
}
