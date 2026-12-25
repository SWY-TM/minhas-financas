import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../lib/db'
import { expensesByCategory, invoiceCountedCards } from '../lib/finance'
import { centsToInput, money, parseMoney } from '../lib/format'
import { MonthPicker, Progress } from '../components/ui'

export function Budget({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const categories = useLiveQuery(() => db.categories.where('kind').equals('expense').toArray(), []) ?? []
  const budgets = useLiveQuery(() => db.budgets.toArray(), []) ?? []
  // Todas as transações: compras de meses anteriores podem contar neste mês pela fatura
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? []
  const spent = expensesByCategory(txs, month, invoiceCountedCards(cards))

  const planned = budgets.reduce((s, b) => s + b.amount, 0)
  const spentPlanned = budgets.reduce((s, b) => s + (b.amount > 0 ? spent.get(b.categoryId) ?? 0 : 0), 0)

  async function setBudget(categoryId: number, value: string) {
    const v = value.trim() === '' ? 0 : parseMoney(value)
    if (!(v >= 0)) return
    if (v === 0) await db.budgets.delete(categoryId)
    else await db.budgets.put({ categoryId, amount: v })
  }

  return (
    <>
      <div className="page-head">
        <h1>Orçamento</h1>
        <MonthPicker value={month} onChange={setMonth} />
      </div>

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="row small" style={{ marginBottom: 6 }}>
          <span>Gasto nas categorias orçadas</span>
          <span className="num" style={{ textAlign: 'right' }}>
            <b>{money(spentPlanned)}</b> <span className="muted">de {money(planned)}</span>
          </span>
        </div>
        <Progress value={spentPlanned} max={planned} />
        <p className="small muted" style={{ marginBottom: 0 }}>
          O limite definido vale para todos os meses. Deixe em branco para não orçar a categoria.
        </p>
      </div>

      <div className="panel">
        <ul className="list">
          {categories.map((c) => {
            const b = budgets.find((x) => x.categoryId === c.id)
            const s = spent.get(c.id) ?? 0
            const left = b ? b.amount - s : 0
            return (
              <li key={c.id} className="list-item" style={{ alignItems: 'flex-start' }}>
                <div className="avatar">{c.icon}</div>
                <div className="list-main">
                  <div className="list-title">{c.name}</div>
                  <div className="list-sub">
                    Gasto {money(s)}
                    {b && (left >= 0 ? ` · restam ${money(left)}` : ` · ⚠ ${money(-left)} acima`)}
                  </div>
                  {b && <div style={{ marginTop: 6 }}><Progress value={s} max={b.amount} /></div>}
                </div>
                <input
                  key={`${c.id}-${b?.amount ?? 0}`}
                  className="input num"
                  style={{ width: 110, textAlign: 'right' }}
                  inputMode="decimal"
                  placeholder="Limite"
                  aria-label={`Limite mensal para ${c.name}`}
                  defaultValue={b ? centsToInput(b.amount) : ''}
                  onBlur={(e) => setBudget(c.id, e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}
