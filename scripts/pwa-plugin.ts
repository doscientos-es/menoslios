import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'
import type { Plugin } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))

/** Precache only build-owned static assets; API responses and private data never enter Cache Storage. */
export function pwaPlugin(): Plugin {
  return {
    name: 'menoslios-pwa',
    apply: 'build',
    async buildStart() {
      const icon = await readFile(`${root}/public/menoslios-mark.svg`)
      for (const size of [192, 512]) {
        const source = await sharp(icon).resize(size, size).png().toBuffer()
        this.emitFile({ type: 'asset', fileName: `menoslios-pwa-icon-${size}.png`, source })
      }
      // The centered glyph in the 128px source fits within the maskable safe circle at 512px.
      const mark = await sharp(icon).resize(512, 512).png().toBuffer()
      const maskable = await sharp({
        create: { width: 512, height: 512, channels: 4, background: '#2a4227' },
      })
        .composite([{ input: mark, gravity: 'centre' }])
        .png()
        .toBuffer()
      this.emitFile({ type: 'asset', fileName: 'menoslios-pwa-maskable-512.png', source: maskable })
      const appleIcon = await sharp(maskable).resize(180, 180).png().toBuffer()
      this.emitFile({ type: 'asset', fileName: 'menoslios-pwa-apple-180.png', source: appleIcon })
    },
    generateBundle: {
      order: 'post',
      async handler(_options, bundle) {
        const worker = await readFile(`${root}/src/app/pwa/service-worker.js`, 'utf8')
        const manifest = await readFile(`${root}/public/manifest.webmanifest`)
        const entry = bundle['index.html']
        if (entry?.type !== 'asset') this.error('PWA: falta index.html en el build.')
        // Vite writes the entry's static dependencies as script, modulepreload
        // and stylesheet links. The cold offline screen is part of this graph.
        const shellUrls = [
          ...String(entry.source).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g),
        ].flatMap(([, url]) => (url ? [url] : []))
        const essentials = [
          '/index.html',
          '/manifest.webmanifest',
          '/menoslios-mark.svg',
          ...shellUrls,
          ...Object.keys(bundle)
            .filter((name) => name.startsWith('menoslios-pwa-'))
            .map((name) => `/${name}`),
        ]
        const precache = Array.from(new Set(essentials)).sort()
        const assets = Array.from(
          new Set([
            ...precache,
            ...Object.keys(bundle)
              .filter((name) => name.startsWith('assets/'))
              .map((name) => `/${name}`),
          ]),
        ).sort()
        const hash = createHash('sha256')
          .update(worker)
          .update(manifest)
          .update(await readFile(`${root}/public/menoslios-mark.svg`))
        for (const asset of assets) {
          hash.update(asset)
          const file = bundle[asset.slice(1)]
          if (file?.type === 'chunk') hash.update(file.code)
          else if (file?.type === 'asset') hash.update(file.source)
        }
        const version = hash.digest('hex').slice(0, 16)
        entry.source = String(entry.source).replace(
          '</head>',
          `  <meta name="menoslios-build" content="${version}" />\n</head>`,
        )
        this.emitFile({
          type: 'asset',
          fileName: 'build-version.json',
          source: JSON.stringify({ version }),
        })
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: worker
            .replace('__PWA_VERSION__', version)
            .replace('__PWA_ASSETS__', JSON.stringify(assets))
            .replace('__PWA_PRECACHE__', JSON.stringify(precache)),
        })
      },
    },
  }
}
