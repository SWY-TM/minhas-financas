import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { db } from '../lib/db'
import { accountBalances, expensesByCategory, invoiceCountedCards, invoiceFor, monthTotals } from '../lib/finance'
import { addMonths, dateLabel, money, monthLabel, monthShort, today } from '../lib/format'
import { useTheme } from '../lib/theme'
import { MonthPicker, Progress } from '../components/ui'
import { CategoryPie } from '../components/CategoryPie'

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

const HIDE_INCOME_KEY = 'painel.ocultarReceitas'
const HIDDEN = 'R$ ••••'

/** Preferência guardada só neste aparelho; sem armazenamento, vale até fechar o app */
function useHideIncome(): [boolean, () => void] {
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDE_INCOME_KEY) === '1' } catch { return false }
  })
  const toggle = () => {
    const next = !hidden
    setHidden(next)
    try { localStorage.setItem(HIDE_INCOME_KEY, next ? '1' : '0') } catch { /* segue só na memória */ }
  }
  return [hidden, toggle]
}

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {off && <path d="M4 4l16 16" />}
    </svg>
  )
}

function ThemeButton() {
  const [theme, toggle] = useTheme()
  const label = theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro'
  return (
    <button className="theme-btn" onClick={toggle} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {theme === 'dark' ? (
          <>
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </>
        ) : (
          <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
        )}
      </svg>
    </button>
  )
}

const MAX_ALERTS = 3
const NO_CATEGORY = -1 // mesma chave usada por expensesByCategory

interface DashboardProps {
  month: string
  setMonth: (m: string) => void
  onOpenBudget: () => void
}

export function Dashboard({ month, setMonth, onOpenBudget }: DashboardProps) {
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? []
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []
  const budgets = useLiveQuery(() => db.budgets.toArray(), []) ?? []

  const [hideIncome, toggleHideIncome] = useHideIncome()
  const privateMoney = (v: number) => (hideIncome ? HIDDEN : money(v))

  const allCards = useLiveQuery(() => db.cards.toArray(), []) ?? []
  const byInvoice = invoiceCountedCards(allCards)
  const totals = monthTotals(txs, month, byInvoice)
  const balance = [...accountBalances(accounts, txs, today()).values()].reduce((a, b) => a + b, 0)
  const catName = (id: number) => categories.find((c) => c.id === id)
  const byCat = [...expensesByCategory(txs, month, byInvoice).entries()]
    .map(([id, value]) => ({ id, value, cat: catName(id) }))
    .sort((a, b) => b.value - a.value)
  const savingsRate = totals.income > 0 ? (totals.net / totals.income) * 100 : null

  // Gráfico mensal: null = geral; senão, só as despesas da categoria escolhida
  const [chartCat, setChartCat] = useState<number | null>(null)
  const showIncomeBars = !hideIncome && chartCat == null
  // Limite da categoria escolhida; o mesmo valor vale para todos os meses
  const chartLimit = chartCat == null ? 0 : budgets.find((b) => b.categoryId === chartCat)?.amount ?? 0
  const hasUncategorized = txs.some((x) => x.type === 'expense' && x.categoryId == null)

  const history = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => {
        const m = addMonths(month, i - 5)
        const t = monthTotals(txs, m, byInvoice)
        const expense = chartCat == null ? t.expense : expensesByCategory(txs, m, byInvoice).get(chartCat) ?? 0
        return { month: m, label: monthShort(m), Receitas: t.income / 100, Despesas: expense / 100 }
      }),
    [txs, month, chartCat, byInvoice],
  )

  const budgetRows = budgets
    .filter((b) => b.amount > 0)
    .map((b) => ({ ...b, cat: catName(b.categoryId), spent: expensesByCategory(txs, month, byInvoice).get(b.categoryId) ?? 0 }))
    .sort((a, b) => b.spent / b.amount - a.spent / a.amount)

  // Mesmo limiar da barra amarela (80%); budgetRows já vem do mais estourado para o menos
  const budgetAlerts = budgetRows.filter((b) => b.spent >= b.amount * 0.8)

  const invoices = cards.map((c) => ({ card: c, inv: invoiceFor(c.id, month, txs) })).filter((x) => x.inv.total > 0)

  // Pendências: tudo que ainda não foi pago/recebido até o fim do mês visto (inclui atrasados)
  const t = today()
  const pending = txs
    .filter((x) => !x.paid && x.date <= `${month}-31`)
    .sort((a, b) => a.date.localeCompare(b.date))
  const pendingIn = pending.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0)
  const pendingOut = pending.filter((x) => x.type !== 'income').reduce((s, x) => s + x.amount, 0)

  return (
    <>
      <div className="page-head with-theme">
        <h1>Painel</h1>
        <MonthPicker value={month} onChange={setMonth} />
        <ThemeButton />
      </div>

      {budgetAlerts.length > 0 && (
        <section className="panel budget-alert" aria-label="Avisos do orçamento">
          <div className="panel-head">
            <h2>Atenção ao orçamento</h2>
            <button className="btn sm" onClick={onOpenBudget}>Ver orçamento</button>
          </div>
          <ul>
            {budgetAlerts.slice(0, MAX_ALERTS).map((b) => {
              const left = b.amount - b.spent
              return (
                <li key={b.categoryId}>
                  <i className={left < 0 ? 'over' : 'warn'} />
                  <span>
                    <b>{b.cat ? `${b.cat.icon} ${b.cat.name}` : 'Sem categoria'}</b>:{' '}
                    {left < 0 ? <><span className="num neg">{money(-left)}</span> acima do limite</>
                      : left === 0 ? 'limite atingido'
                      : <>{Math.floor((b.spent / b.amount) * 100)}% do limite, restam <span className="num">{money(left)}</span></>}
                  </span>
                </li>
              )
            })}
          </ul>
          {budgetAlerts.length > MAX_ALERTS && (
            <p className="small muted">e mais {budgetAlerts.length - MAX_ALERTS} na aba Orçamento.</p>
          )}
        </section>
      )}

      <div className="stats">
        <div className="panel stat">
          <div className="stat-label stat-label-row">
            Receitas do mês
            <button className="eye-btn" onClick={toggleHideIncome}
              aria-label={hideIncome ? 'Mostrar receitas, resultado e saldo' : 'Ocultar receitas, resultado e saldo'}
              title={hideIncome ? 'Mostrar receitas, resultado e saldo' : 'Ocultar receitas, resultado e saldo'}>
              <EyeIcon off={hideIncome} />
            </button>
          </div>
          <div className="stat-value pos">{privateMoney(totals.income)}</div>
        </div>
        <div className="panel stat">
          <div className="stat-label">Despesas do mês</div>
          <div className="stat-value neg">{money(totals.expense)}</div>
        </div>
        <div className="panel stat">
          <div className="stat-label">Resultado</div>
          {/* Resultado + despesas revelaria a receita: some junto, inclusive a cor */}
          <div className={`stat-value ${hideIncome ? '' : totals.net >= 0 ? 'pos' : 'neg'}`}>{privateMoney(totals.net)}</div>
          {!hideIncome && savingsRate != null && <div className="small muted">{savingsRate.toFixed(0)}% da renda poupada</div>}
        </div>
        <div className="panel stat">
          <div className="stat-label">Saldo em contas (hoje)</div>
          <div className="stat-value">{privateMoney(balance)}</div>
        </div>
      </div>

      <div className="grid grid-2">
        {pending.length > 0 && (
          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <div className="panel-head">
              <h2>A pagar e a receber</h2>
              <span className="small num">
                <span className="pos">+{privateMoney(pendingIn)}</span> · <span className="neg">−{money(pendingOut)}</span>
              </span>
            </div>
            <ul className="list">
              {pending.slice(0, 8).map((x) => {
                const c = x.categoryId != null ? catName(x.categoryId) : undefined
                const late = x.date < t
                return (
                  <li key={x.id} className="list-item">
                    <div className="avatar">{c?.icon ?? (x.type === 'transfer' ? '🔁' : '•')}</div>
                    <div className="list-main">
                      <div className="list-title">{x.description}{x.recurrenceId && ' 🔁'}</div>
                      <div className={`list-sub ${late ? 'neg' : ''}`}>
                        {late ? '⚠ Atrasado · ' : x.date === t ? 'Hoje · ' : ''}{dateLabel(x.date)}
                      </div>
                    </div>
                    <div className={`num ${x.type === 'income' ? 'pos' : 'neg'}`}>
                      {x.type === 'income' ? `+ ${privateMoney(x.amount)}` : `− ${money(x.amount)}`}
                    </div>
                    <button className="btn sm" onClick={() => db.transactions.update(x.id, { paid: true })}>
                      {x.type === 'income' ? 'Recebi' : 'Paguei'}
                    </button>
                  </li>
                )
              })}
            </ul>
            {pending.length > 8 && <p className="small muted">e mais {pending.length - 8} na aba Lançamentos.</p>}
          </section>
        )}

        <section className="panel">
          <div className="panel-head">
            <h2>Despesas por categoria</h2>
            <span className="small muted">{monthLabel(month)}</span>
          </div>
          {byCat.length === 0 ? (
            <p className="empty">Nenhuma despesa neste mês.</p>
          ) : (
            <CategoryPie
              data={byCat.map((r) => ({
                key: String(r.id),
                label: r.cat ? `${r.cat.icon} ${r.cat.name}` : 'Sem categoria',
                value: r.value,
              }))}
            />
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>{showIncomeBars ? 'Receitas e despesas por mês' : 'Despesas por mês'}</h2>
            <div className="legend">
              {showIncomeBars && <span><i style={{ background: 'var(--series-1)' }} />Receitas</span>}
              <span><i style={{ background: 'var(--series-2)' }} />Despesas</span>
              {chartLimit > 0 && <span><i className="dash" />Limite {money(chartLimit)}</span>}
            </div>
          </div>
          <select className="input chart-filter" aria-label="Categoria do gráfico"
            value={chartCat ?? ''} onChange={(e) => setChartCat(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">Geral</option>
            {categories.filter((c) => c.kind === 'expense').map((c) => (
              <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
            ))}
            {hasUncategorized && <option value={NO_CATEGORY}>Sem categoria</option>}
          </select>
          {chartCat != null && history.every((h) => h.Despesas === 0) ? (
            <p className="empty">Nenhuma despesa nesta categoria nos seis meses até {monthLabel(month)}.</p>
          ) : (
            <div style={{ height: 240 }}>
              {/* A key recria o gráfico ao trocar as séries; sem ela, Receitas volta à direita de Despesas */}
              <ResponsiveContainer width="100%" height="100%">
                <BarChart key={showIncomeBars ? 'receitas-despesas' : 'despesas'} data={history} barGap={2} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--grid)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: 'var(--axis)' }} tick={{ fill: 'var(--text-2)', fontSize: 12 }} />
                  <YAxis tickLine={false} axisLine={false} width={48} tick={{ fill: 'var(--text-2)', fontSize: 12 }}
                    tickFormatter={(v: number) => compact.format(v)} />
                  <Tooltip
                    cursor={{ fill: 'var(--surface-2)' }}
                    content={({ active, payload }) =>
                      active && payload?.length ? (
                        <div className="chart-tooltip">
                          <div className="t">{monthLabel(payload[0].payload.month)}</div>
                          {payload.map((p) => (
                            <div key={String(p.dataKey)} className="num">
                              <span className="legend"><span><i style={{ background: p.color }} />{p.name}</span></span>{' '}
                              {money(Math.round(Number(p.value) * 100))}
                            </div>
                          ))}
                        </div>
                      ) : null
                    }
                  />
                  {showIncomeBars && <Bar dataKey="Receitas" fill="var(--series-1)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />}
                  <Bar dataKey="Despesas" fill="var(--series-2)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                  {chartLimit > 0 && (
                    <ReferenceLine className="limit-line" y={chartLimit / 100} ifOverflow="extendDomain"
                      stroke="var(--text)" strokeWidth={1.5} strokeDasharray="6 4" />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Orçamento do mês</h2></div>
          {budgetRows.length === 0 ? (
            <p className="empty">Defina limites por categoria na aba Orçamento.</p>
          ) : (
            budgetRows.slice(0, 6).map((b) => (
              <div key={b.categoryId} style={{ marginBottom: 12 }}>
                <div className="row small" style={{ marginBottom: 4 }}>
                  <span>{b.cat?.icon} {b.cat?.name}</span>
                  <span className="num" style={{ textAlign: 'right' }}>
                    {money(b.spent)} <span className="muted">de {money(b.amount)}</span>
                  </span>
                </div>
                <Progress value={b.spent} max={b.amount} />
              </div>
            ))
          )}
        </section>

        <section className="panel">
          <div className="panel-head"><h2>Faturas que vencem neste mês</h2></div>
          {invoices.length === 0 ? (
            <p className="empty">Nenhuma fatura com valor neste mês.</p>
          ) : (
            <ul className="list">
              {invoices.map(({ card, inv }) => {
                const open = inv.total - inv.paid
                return (
                  <li className="list-item" key={card.id}>
                    <div className="avatar">💳</div>
                    <div className="list-main">
                      <div className="list-title">{card.name}</div>
                      <div className="list-sub">Vence dia {card.dueDay}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="num">{money(inv.total)}</div>
                      <div className={`small ${open <= 0 ? 'pos' : 'muted'}`}>{open <= 0 ? '✓ Paga' : `Em aberto ${money(open)}`}</div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}
