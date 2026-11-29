# Carga inicial de Menos Líos

El arranque público no necesita cargar el panel de oficina, el del técnico ni el adaptador de datos de oficina. El asistente descarga su interfaz y consulta créditos al abrirlo por primera vez; el botón solo verifica que el usuario tenga acceso. Los controles de sesión, alta y suscripción anteceden al montaje de cada espacio.

El service worker instala HTML, iconos y dependencias estáticas de la entrada, incluida la vista de jornada para un arranque en frío sin conexión. Los módulos del build que se visiten después se cachean bajo demanda, solo si el service worker controla la página. No se guardan respuestas de API en esa caché; un módulo todavía no descargado necesita conexión. Tras un despliegue, si falta el JavaScript de una pestaña antigua, la aplicación permite recargar en lugar de reintentar la misma URL.

## Medición local (DEV-113)

Mismo entorno y dependencias, build de producción antes (`76fcfac`) y después. Se sumó el tamaño gzip de cada fichero por separado, sin navegar ni incluir datos de red o de producción.

| Recurso                                            | Antes                   | Después               |
| -------------------------------------------------- | ----------------------- | --------------------- |
| JS estático de la entrada (sin rutas bajo demanda) | 88 archivos / 938 KiB   | 40 archivos / 391 KiB |
| Primera instalación del service worker             | 171 archivos / 1.89 MiB | 50 archivos / 445 KiB |

Para repetir: ejecuta `pnpm build:assets --manifest` en cada versión y, desde el proyecto, ejecuta:

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const read = (path) => readFileSync('dist/' + path.replace(/^\//, ''))
const manifest = JSON.parse(read('.vite/manifest.json'))
const visited = new Set()
function visit(key) {
  if (visited.has(key)) return
  visited.add(key)
  manifest[key].imports?.forEach(visit)
}
visit('index.html')
const worker = read('sw.js').toString()
const precache = JSON.parse(worker.match(/^const (?:PRECACHE|ASSETS) = (\[.+\])$/m)[1])
for (const [label, files] of [
  ['Entrada estática JS', [...visited].map((key) => manifest[key].file)],
  ['Precaché inicial', precache],
]) {
  const bytes = files.reduce((total, path) => total + gzipSync(read(path)).length, 0)
  console.log(label, files.length, bytes, 'bytes gzip')
}
JS
```

Prueba en navegador con fixtures, sin tocar Supabase: `scripts/check-worker-cold-offline-browser.cjs`.
