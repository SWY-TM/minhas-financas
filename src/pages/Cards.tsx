import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Card, type Transaction } from '../lib/db'
import { cardUsedLimit, invoiceFor } from '../lib/finance'
import { centsToInput, dateLabel, money, monthLabel, parseMoney, today } from '../lib/format'
import { Modal, MonthPicker, Progress, DateInput } from '../components/ui'
import { TransactionForm } from '../components/TransactionForm'
import { ReconcileDialog } from '../components/ReconcileDialog'

export function Cards({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const txs = useLiveQuery(() => db.transactions.where('cardId').above(0).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [cardForm, setCardForm] = useState<Card | 'new' | null>(null)
  const [paying, setPaying] = useState(false)
  const [reconciling, setReconciling] = useState(false)
  const [editingTx, setEditingTx] = useState<Transaction | null>(null)

  const selected = cards.find((c) => c.id === selectedId) ?? cards[0]
  const inv = selected ? invoiceFor(selected.id, month, txs) : null
  const open = inv ? inv.total - inv.paid : 0
  const payments = selected
    ? txs.filter((t) => t.cardId === selected.id && t.invoiceMonth === month && t.type === 'invoice_payment')
    : []

  return (
    <>
      <div className="page-head">
        <h1>Cartões</h1>
        <button className="btn" onClick={() => setCardForm('new')}>+ Novo cartão</button>
      </div>

      {cards.length === 0 ? (
        <div className="panel empty">
          Nenhum cartão cadastrado.<br />
          <button className="btn primary" style={{ marginTop: 12 }} onClick={() => setCardForm('new')}>Cadastrar cartão</button>
        </div>
      ) : (
        <>
          <div className="cards-row">
            {cards.map((c) => {
              const used = cardUsedLimit(c.id, txs)
              return (
                <div key={c.id} className={`cc ${selected?.id === c.id ? 'selected' : ''}`} onClick={() => setSelectedId(c.id)}>
                  <div className="row">
                    <span className="cc-name">💳 {c.name}</span>
                    <button className="btn ghost sm" style={{ color: '#fff', flex: 0 }}
                      onClick={(e) => { e.stopPropagation(); setCardForm(c) }}>Editar</button>
                  </div>
                  <div className="bar-track"><div className="bar-fill" style={{ width: `${c.limit ? Math.min(100, (used / c.limit) * 100) : 0}%` }} /></div>
                  <div className="cc-meta">
                    Usado {money(used)} de {money(c.limit)} · Disponível {money(Math.max(0, c.limit - used))}
                  </div>
                  <div className="cc-meta">Fecha dia {c.closingDay} · vence dia {c.dueDay}{c.countBy === 'invoice' ? ' · gastos no mês da fatura' : ''}</div>
                </div>
              )
            })}
          </div>

          {selected && inv && (
            <section className="panel">
              <div className="page-head" style={{ marginBottom: 8 }}>
                <div>
                  <h2>Fatura de {monthLabel(month)}</h2>
                  <div className="small muted">{selected.name} · vence em {String(selected.dueDay).padStart(2, '0')}/{month.slice(5)}/{month.slice(0, 4)}</div>
                </div>
                <MonthPicker value={month} onChange={setMonth} />
              </div>
              <div className="stats" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                <div className="stat" style={{ padding: 0 }}>
                  <div className="stat-label">Total</div>
                  <div className="stat-value">{money(inv.total)}</div>
                </div>
                <div className="stat" style={{ padding: 0 }}>
                  <div className="stat-label">Pago</div>
                  <div className="stat-value pos">{money(inv.paid)}</div>
                </div>
                <div className="stat" style={{ padding: 0 }}>
                  <div className="stat-label">Em aberto</div>
                  <div className={`stat-value ${open > 0 ? 'neg' : ''}`}>{money(Math.max(0, open))}</div>
                </div>
              </div>
              {inv.total > 0 && <Progress value={inv.paid} max={inv.total} goal />}
              <div className="modal-actions" style={{ marginBottom: 8 }}>
                <button className="btn" onClick={() => setReconciling(true)}>✓ Conferir com a fatura do banco</button>
                <button className="btn primary" disabled={open <= 0} onClick={() => setPaying(true)}>Pagar fatura</button>
              </div>

              {inv.items.length === 0 ? (
                <p className="empty">Nenhuma compra nesta fatura.</p>
              ) : (
                <ul className="list">
                  {inv.items.map((t) => {
                    const c = categories.find((x) => x.id === t.categoryId)
                    return (
                      <li key={t.id} className="list-item clickable" onClick={() => setEditingTx(t)}>
                        <div className="avatar">{c?.icon ?? '•'}</div>
                        <div className="list-main">
                          <div className="list-title">{t.description}</div>
                          <div className="list-sub">{dateLabel(t.date)}{c ? ` · ${c.name}` : ''}</div>
                        </div>
                        <div className="num">{money(t.amount)}</div>
                      </li>
                    )
                  })}
                </ul>
              )}
              {payments.length > 0 && (
                <>
                  <div className="date-head">Pagamentos</div>
                  <ul className="list">
                    {payments.map((p) => (
                      <li key={p.id} className="list-item">
                        <div className="avatar">🧾</div>
                        <div className="list-main">
                          <div className="list-title">Pagamento</div>
                          <div className="list-sub">{dateLabel(p.date)}</div>
                        </div>
                        <div className="num pos">{money(p.amount)}</div>
                        <button className="btn ghost sm danger" aria-label="Excluir pagamento"
                          onClick={() => confirm('Excluir este pagamento?') && db.transactions.delete(p.id)}>✕</button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          )}
        </>
      )}

      {cardForm && <CardForm card={cardForm === 'new' ? undefined : cardForm} onClose={() => setCardForm(null)} />}
      {reconciling && selected && (
        <ReconcileDialog initialTarget={`c:${selected.id}`} initialMonth={month} onClose={() => setReconciling(false)} />
      )}
      {paying && selected && <PayInvoice card={selected} month={month} open={open} onClose={() => setPaying(false)} />}
      {editingTx && <TransactionForm tx={editingTx} onClose={() => setEditingTx(null)} />}
    </>
  )
}

function CardForm({ card, onClose }: { card?: Card; onClose: () => void }) {
  const [name, setName] = useState(card?.name ?? '')
  const [limit, setLimit] = useState(card ? centsToInput(card.limit) : '')
  const [closingDay, setClosingDay] = useState(String(card?.closingDay ?? 1))
  const [dueDay, setDueDay] = useState(String(card?.dueDay ?? 10))
  const [countBy, setCountBy] = useState<'purchase' | 'invoice'>(card?.countBy ?? 'purchase')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const l = parseMoney(limit || '0')
    const cd = Number(closingDay)
    const dd = Number(dueDay)
    if (!name.trim()) return setError('Informe o nome do cartão.')
    if (!(l >= 0)) return setError('Limite inválido.')
    if (!(cd >= 1 && cd <= 31 && dd >= 1 && dd <= 31)) return setError('Dias devem estar entre 1 e 31.')
    const data = { name: name.trim(), limit: l, closingDay: cd, dueDay: dd, countBy }
    if (card) await db.cards.update(card.id, data)
    else await db.cards.add(data as Card)
    onClose()
  }

  async function archive() {
    if (!card || !confirm(`Arquivar o cartão "${card.name}"? Os lançamentos continuam no histórico.`)) return
    await db.cards.update(card.id, { archived: true })
    onClose()
  }

  return (
    <Modal title={card ? 'Editar cartão' : 'Novo cartão'} onClose={onClose}>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="cname">Nome</label>
          <input id="cname" className="input" placeholder="Ex.: Nubank" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label htmlFor="climit">Limite (R$)</label>
          <input id="climit" className="input" inputMode="decimal" placeholder="0,00" value={limit} onChange={(e) => setLimit(e.target.value)} />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="cclose">Dia de fechamento</label>
            <input id="cclose" className="input" type="number" min={1} max={31} value={closingDay} onChange={(e) => setClosingDay(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="cdue">Dia de vencimento</label>
            <input id="cdue" className="input" type="number" min={1} max={31} value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
          </div>
        </div>
        <p className="small muted" style={{ marginTop: -4 }}>Compras feitas até o dia de fechamento entram na fatura daquele ciclo.</p>
        <div className="field">
          <label htmlFor="ccount">Contar os gastos no mês</label>
          <select id="ccount" className="input" value={countBy} onChange={(e) => setCountBy(e.target.value as 'purchase' | 'invoice')}>
            <option value="purchase">da compra</option>
            <option value="invoice">da fatura (vencimento)</option>
          </select>
        </div>
        <p className="small muted" style={{ marginTop: -4 }}>
          {countBy === 'invoice'
            ? 'Uma compra de 20/11 que vence em 05/12 conta como gasto de dezembro no Painel e no Orçamento.'
            : 'Cada compra conta como gasto no mês em que foi feita.'}
        </p>
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          {card && <button type="button" className="btn danger" onClick={archive}>Arquivar</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Salvar</button>
        </div>
      </form>
    </Modal>
  )
}

function PayInvoice({ card, month, open, onClose }: { card: Card; month: string; open: number; onClose: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const [amount, setAmount] = useState(centsToInput(open))
  const [accountId, setAccountId] = useState<number | ''>('')
  const [date, setDate] = useState(today())
  const [error, setError] = useState('')
  const acc = accountId || accounts[0]?.id

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const v = parseMoney(amount)
    if (!(v > 0)) return setError('Valor inválido.')
    if (!acc) return setError('Cadastre uma conta primeiro.')
    await db.transactions.add({
      type: 'invoice_payment',
      amount: v,
      date,
      description: `Fatura ${card.name} ${month.slice(5)}/${month.slice(0, 4)}`,
      accountId: Number(acc),
      cardId: card.id,
      invoiceMonth: month,
      paid: true,
    } as Transaction)
    onClose()
  }

  return (
    <Modal title={`Pagar fatura · ${card.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="pamount">Valor (R$)</label>
          <input id="pamount" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="pacc">Pagar com</label>
            <select id="pacc" className="input" value={acc ?? ''} onChange={(e) => setAccountId(Number(e.target.value))}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pdate">Data</label>
            <DateInput id="pdate" value={date} onChange={setDate} />
          </div>
        </div>
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Registrar pagamento</button>
        </div>
      </form>
    </Modal>
  )
}
