import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Gera os ícones do PWA a partir de public/icon.svg: `npx pwa-assets-generator`
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    // Fundo da mesma cor do ícone: o sistema recorta no formato dele (círculo, squircle) sem emenda
    maskable: { ...minimal2023Preset.maskable, padding: 0, resizeOptions: { background: '#257de0' } },
    apple: { ...minimal2023Preset.apple, padding: 0, resizeOptions: { background: '#257de0' } },
  },
  images: ['public/icon.svg'],
})
