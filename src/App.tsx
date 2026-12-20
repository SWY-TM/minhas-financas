import { useEffect, useState } from 'react'
import { currentMonth } from './lib/format'
import { generateRecurrences } from './lib/recurrence'
import { Dashboard } from './pages/Dashboard'
import { Transactions } from './pages/Transactions'
import { Cards } from './pages/Cards'
import { Budget } from './pages/Budget'
import { Settings } from './pages/Settings'
import { UpdateBanner } from './components/UpdateBanner'
import './lib/pwa'
import './lib/theme'

type Page = 'dashboard' | 'transactions' | 'cards' | 'budget' | 'settings'

const NAV: { id: Page; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Painel', icon: '📊' },
  { id: 'transactions', label: 'Lançamentos', icon: '📝' },
  { id: 'cards', label: 'Cartões', icon: '💳' },
  { id: 'budget', label: 'Orçamento', icon: '🎯' },
  { id: 'settings', label: 'Ajustes', icon: '⚙️' },
]

export default function App() {
  const [page, setPage] = useState<Page>('dashboard')
  // O mês selecionado é compartilhado entre as telas
  const [month, setMonth] = useState(currentMonth())
  const props = { month, setMonth }

  // Gera os lançamentos das recorrências ao abrir o app e sempre que ele volta
  // ao primeiro plano (ex.: aba deixada aberta de um dia para o outro).
  useEffect(() => {
    const run = () => generateRecurrences().catch((e) => console.error('Recorrências:', e))
    run()
    const onVisible = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  const nav = NAV.map((n) => (
    <button key={n.id} className={`nav-item ${page === n.id ? 'active' : ''}`} onClick={() => setPage(n.id)}
      aria-current={page === n.id ? 'page' : undefined}>
      <span className="nav-icon">{n.icon}</span>
      {n.label}
    </button>
  ))

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">💸 Minhas <span>Finanças</span></div>
        {nav}
      </aside>
      <main>
        {page === 'dashboard' && <Dashboard {...props} onOpenBudget={() => setPage('budget')} />}
        {page === 'transactions' && <Transactions {...props} />}
        {page === 'cards' && <Cards {...props} />}
        {page === 'budget' && <Budget {...props} />}
        {page === 'settings' && <Settings />}
      </main>
      <nav className="bottom-nav">{nav}</nav>
      <UpdateBanner />
    </div>
  )
}
