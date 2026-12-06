# Marca Doscientos en Menos Líos

Aplica estos tokens en los cambios de interfaz. Respeta las convenciones del repositorio y los componentes de `@doscientos/ui` instalados.

## Tecnologías y arquitectura

React 19, Tailwind CSS 4, TypeScript 7, shadcn, Base UI y Onest. Sigue SOLID y la arquitectura existente de Menos Líos; no añadas un segundo kit visual para una mejora funcional.

## Tokens

| Token                  | Valor                                         | Uso                                       |
| ---------------------- | --------------------------------------------- | ----------------------------------------- |
| `--primary`            | `#2a4227`                                     | Verde corporativo                         |
| `--primary-foreground` | `#ffffff`                                     | Texto sobre primary                       |
| `--accent`             | `#bdff7b`                                     | Badges, destacados y acciones secundarias |
| `--accent-foreground`  | `#1a2e18`                                     | Texto sobre accent                        |
| `--background`         | `#fafafa`                                     | Fondo base                                |
| `--foreground`         | `#171717`                                     | Texto principal                           |
| `--destructive`        | `#ef4444`                                     | Error o acción destructiva                |
| `--success`            | `#16a34a`                                     | Éxito                                     |
| `--warning`            | `#ca8a04`                                     | Advertencia                               |
| `--info`               | `#2563eb`                                     | Información                               |
| `--radius`             | `0.625rem`                                    | Radio base                                |
| `--font-sans`          | `Onest, ui-sans-serif, system-ui, sans-serif` | Tipografía                                |

Logo de marca: https://hnzyllbksqvamqfubhri.supabase.co/storage/v1/object/public/brand-assets/logo/3f8bbbcd-c9da-47df-ad20-f801d397610a/logo.png

En esta aplicación, los tokens CSS se definen en `src/styles.css` con `:root` y `@theme inline`. Conserva los tokens semánticos adicionales que necesita la app. El logo de cada empresa es configurable, por lo que el logo de Doscientos solo corresponde a las superficies de su propia marca.
