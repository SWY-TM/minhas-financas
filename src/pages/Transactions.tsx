import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Transaction } from '../lib/db'
import { invoiceCountedCards, monthTotals } from '../lib/finance'
import { dateLabel, money } from '../lib/format'
import { MonthPicker, Segmented } from '../components/ui'
import { TransactionForm } from '../components/TransactionForm'
import { RecurrenceList } from '../components/Recurrences'
import { ImportDialog } from '../components/ImportDialog'
import { ReconcileDialog } from '../components/ReconcileDialog'

const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' })

export function Transactions({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const txs = useLiveQuery(() => db.transactions.where('date').startsWith(month).toArray(), [month]) ?? []
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []
  const [editing, setEditing] = useState<Transaction | null>(null)
  const [creating, setCreating] = useState(false)
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [cat, setCat] = useState('')
  const [view, setView] = useState<'list' | 'recurring'>('list')
  const [importing, setImporting] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [notice, setNotice] = useState('')

  const filtered = txs
    .filter((t) => !type || t.type === type)
    .filter((t) => !cat || String(t.categoryId ?? '') === cat)
    .filter((t) => !q || t.description.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)

  const groups = new Map<string, Transaction[]>()
  for (const t of filtered) groups.set(t.date, [...(groups.get(t.date) ?? []), t])
  // A lista segue a data de cada lançamento; os totais seguem a regra de cada cartão
  const byInvoice = invoiceCountedCards(cards)
  const allTxs = useLiveQuery(() => (byInvoice.size ? db.transactions.toArray() : Promise.resolve([] as Transaction[])), [byInvoice.size])
  const totals = monthTotals(byInvoice.size ? allTxs ?? [] : txs, month, byInvoice)

  const where = (t: Transaction) => {
    if (t.cardId) return '💳 ' + (cards.find((c) => c.id === t.cardId)?.name ?? 'Cartão')
    const a = accounts.find((x) => x.id === t.accountId)?.name ?? '—'
    if (t.type === 'transfer') return `${a} → ${accounts.find((x) => x.id === t.toAccountId)?.name ?? '—'}`
    return a
  }

  return (
    <>
      <div className="page-head">
        <h1>Lançamentos</h1>
        {view === 'list' && <MonthPicker value={month} onChange={setMonth} />}
      </div>

      <div className="row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ maxWidth: 360, flex: '1 1 260px' }}>
          <Segmented value={view} onChange={setView}
            options={[{ value: 'list', label: 'Lançamentos' }, { value: 'recurring', label: '🔁 Recorrentes' }]} />
        </div>
        <div style={{ flex: '0 1 auto', display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          <button className="btn" onClick={() => setImporting(true)}>⬆ Importar extrato</button>
          <button className="btn" onClick={() => setReconciling(true)}>✓ Conferir extrato</button>
        </div>
      </div>
      {notice && <p className="small pos">✓ {notice}</p>}

      {view === 'recurring' ? <RecurrenceList /> : <>
      <div className="toolbar">
        <input className="input" placeholder="🔍 Buscar descrição" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label="Tipo">
          <option value="">Todos os tipos</option>
          <option value="expense">Despesas</option>
          <option value="income">Receitas</option>
          <option value="transfer">Transferências</option>
          <option value="invoice_payment">Pagamentos de fatura</option>
        </select>
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoria">
          <option value="">Todas as categorias</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </div>

      <div className="panel">
        <div className="row small" style={{ marginBottom: 4 }}>
          <span>Receitas <b className="pos num">{money(totals.income)}</b></span>
          <span>Despesas <b className="neg num">{money(totals.expense)}</b></span>
          <span>Resultado <b className={`num ${totals.net >= 0 ? 'pos' : 'neg'}`}>{money(totals.net)}</b></span>
        </div>
        {byInvoice.size > 0 && (
          <p className="small muted" style={{ margin: '0 0 8px' }}>Nos totais, compras de cartões contados pela fatura entram no mês do vencimento.</p>
        )}
        {filtered.length === 0 ? (
          <p className="empty">Nenhum lançamento encontrado. Toque em <b>+</b> para adicionar.</p>
        ) : (
          [...groups.entries()].map(([date, items]) => {
            const [y, m, d] = date.split('-').map(Number)
            return (
              <div key={date}>
                <div className="date-head">{dateLabel(date)} · {weekday.format(new Date(y, m - 1, d))}</div>
                <ul className="list">
                  {items.map((t) => {
                    const c = categories.find((x) => x.id === t.categoryId)
                    const sign = t.type === 'income' ? '+' : t.type === 'expense' || t.type === 'invoice_payment' ? '−' : ''
                    const cls = t.type === 'income' ? 'pos' : t.type === 'expense' ? 'neg' : 'muted'
                    return (
                      <li key={t.id} className="list-item clickable" onClick={() => t.type !== 'invoice_payment' && setEditing(t)}>
                        <div className="avatar">{t.type === 'transfer' ? '🔁' : t.type === 'invoice_payment' ? '🧾' : c?.icon ?? '•'}</div>
                        <div className="list-main">
                          <div className="list-title">
                            {t.description}
                            {t.recurrenceId && <span title="Recorrente"> 🔁</span>}
                            {!t.paid && <span className="badge">pendente</span>}
                          </div>
                          <div className="list-sub">{c ? `${c.name} · ` : ''}{where(t)}</div>
                        </div>
                        <div className={`num ${cls}`}>{sign} {money(t.amount)}</div>
                        {!t.paid && (
                          <button className="btn sm" title={t.type === 'income' ? 'Marcar como recebido' : 'Marcar como pago'}
                            aria-label={t.type === 'income' ? 'Marcar como recebido' : 'Marcar como pago'}
                            onClick={(e) => { e.stopPropagation(); db.transactions.update(t.id, { paid: true }) }}>✓</button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })
        )}
      </div>
      </>}

      <button className="btn primary fab" onClick={() => setCreating(true)} aria-label="Novo lançamento">+</button>
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={setNotice} />}
      {reconciling && <ReconcileDialog onClose={() => setReconciling(false)} />}
      {creating && <TransactionForm onClose={() => setCreating(false)} />}
      {editing && <TransactionForm tx={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
