import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

// public/tema.js lê a mesma chave antes da primeira pintura, para o app não piscar no tema errado
const KEY = 'tema'
const system = window.matchMedia('(prefers-color-scheme: dark)')
const listeners = new Set<() => void>()

function readChoice(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch { return null }
}

/** null = ninguém escolheu ainda: acompanha o tema do aparelho */
let choice = readChoice()

const current = (): Theme => choice ?? (system.matches ? 'dark' : 'light')

function apply() {
  document.documentElement.dataset.theme = current()
  listeners.forEach((l) => l())
}

system.addEventListener('change', apply)
// Escolha feita em outra aba do app (key null = armazenamento limpo)
window.addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) { choice = readChoice(); apply() }
})
apply()

function setTheme(theme: Theme) {
  choice = theme
  try { localStorage.setItem(KEY, theme) } catch { /* segue só na memória */ }
  apply()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, current)
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')]
}
