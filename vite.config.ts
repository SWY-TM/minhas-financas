import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Cabeçalhos do bloco "/*" de public/_headers, para o `npm run preview` se comportar como o servidor publicado. */
function headersFromFile(): Record<string, string> {
  const out: Record<string, string> = {}
  let inAll = false
  for (const line of readFileSync('public/_headers', 'utf8').split(/\r?\n/)) {
    if (/^\S/.test(line)) inAll = line.trim() === '/*'
    else if (inAll && /^\s+[\w-]+:/.test(line)) {
      const [k, ...v] = line.trim().split(':')
      out[k] = v.join(':').trim()
    }
  }
  return out
}

// Pasta onde o app fica publicado. Na raiz do domínio é '/'; no GitHub Pages é '/<nome-do-repositório>/'.
// Ex.: BASE_PATH=/minhas-financas/ npm run build
const base = process.env.BASE_PATH || '/'

// https://vite.dev/config/
export default defineConfig({
  base,
  preview: { headers: headersFromFile() },
  plugins: [
    react(),
    VitePWA({
      // Avisa quando há versão nova em vez de recarregar no meio de um lançamento
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'icon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Minhas Finanças',
        short_name: 'Finanças',
        description: 'Controle de gastos pessoal. Os dados ficam só no seu aparelho.',
        lang: 'pt-BR',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#257de0',
        background_color: '#257de0',
        categories: ['finance'],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // O app inteiro (inclusive o leitor de PDF) fica guardado para funcionar offline
        globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: `${base}index.html`,
        runtimeCaching: [
          {
            // Leitor de imagens (OCR): baixado na primeira importação de foto e guardado
            urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'tessdata.projectnaptha.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'ocr',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
})
