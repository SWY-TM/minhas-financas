import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Frequency, type Recurrence } from '../lib/db'
import { FREQUENCY_LABEL, deleteRecurrence, nextOccurrence, saveRecurrence } from '../lib/recurrence'
import { centsToInput, dateLabel, money, parseMoney, today } from '../lib/format'
import { Modal, Segmented } from './ui'

export function RecurrenceList() {
  const recs = useLiveQuery(() => db.recurrences.toArray(), []) ?? []
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []
  const [editing, setEditing] = useState<Recurrence | 'new' | null>(null)

  // Valor mensal equivalente, para dar noção do peso das recorrências no mês
  const perMonth = (r: Recurrence) => (r.frequency === 'weekly' ? (r.amount * 52) / 12 : r.frequency === 'yearly' ? r.amount / 12 : r.amount)
  const active = recs.filter((r) => r.active && nextOccurrence(r))
  const monthlyIncome = active.filter((r) => r.type === 'income').reduce((s, r) => s + perMonth(r), 0)
  const monthlyExpense = active.filter((r) => r.type === 'expense').reduce((s, r) => s + perMonth(r), 0)

  const sorted = [...recs].sort((a, b) => {
    const na = a.active ? nextOccurrence(a) ?? '9' : '9'
    const nb = b.active ? nextOccurrence(b) ?? '9' : '9'
    return na.localeCompare(nb)
  })

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <div className="small">
            Por mês: <b className="pos num">+{money(Math.round(monthlyIncome))}</b>{' '}
            <b className="neg num">−{money(Math.round(monthlyExpense))}</b>
          </div>
          <button className="btn sm" onClick={() => setEditing('new')}>+ Recorrência</button>
        </div>
        {recs.length === 0 ? (
          <p className="empty">
            Nenhuma recorrência ainda. Cadastre aluguel, salário, assinaturas…<br />
            Ou marque <b>🔁 Repetir</b> ao criar um lançamento.
          </p>
        ) : (
          <ul className="list">
            {sorted.map((r) => {
              const c = categories.find((x) => x.id === r.categoryId)
              const next = r.active ? nextOccurrence(r) : undefined
              const where = r.cardId
                ? '💳 ' + (cards.find((x) => x.id === r.cardId)?.name ?? 'Cartão')
                : accounts.find((x) => x.id === r.accountId)?.name ?? '—'
              const status = !r.active ? 'pausada' : next ? `próxima ${dateLabel(next)}` : 'encerrada'
              return (
                <li key={r.id} className="list-item clickable" onClick={() => setEditing(r)} style={{ opacity: next ? 1 : 0.6 }}>
                  <div className="avatar">{c?.icon ?? '🔁'}</div>
                  <div className="list-main">
                    <div className="list-title">
                      {r.description}
                      <span className="badge">{FREQUENCY_LABEL[r.frequency]}</span>
                    </div>
                    <div className="list-sub">{status} · {where}</div>
                  </div>
                  <div className={`num ${r.type === 'income' ? 'pos' : 'neg'}`}>
                    {r.type === 'income' ? '+' : '−'} {money(r.amount)}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {editing && <RecurrenceForm rec={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

export function RecurrenceForm({ rec, onClose }: { rec?: Recurrence; onClose: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []

  const [type, setType] = useState<'income' | 'expense'>(rec?.type ?? 'expense')
  const [amount, setAmount] = useState(rec ? centsToInput(rec.amount) : '')
  const [description, setDescription] = useState(rec?.description ?? '')
  const [categoryId, setCategoryId] = useState<number | ''>(rec?.categoryId ?? '')
  const [source, setSource] = useState(rec?.cardId ? `c:${rec.cardId}` : rec?.accountId ? `a:${rec.accountId}` : '')
  const [frequency, setFrequency] = useState<Frequency>(rec?.frequency ?? 'monthly')
  const [startDate, setStartDate] = useState(rec?.startDate ?? today())
  const [endDate, setEndDate] = useState(rec?.endDate ?? '')
  const [autoConfirm, setAutoConfirm] = useState(rec?.autoConfirm ?? true)
  const [active, setActive] = useState(rec?.active ?? true)
  const [error, setError] = useState('')

  const src = source || (accounts[0] ? `a:${accounts[0].id}` : '')
  const isCard = type === 'expense' && src.startsWith('c:')
  const cats = categories.filter((c) => c.kind === type)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const cents = parseMoney(amount)
    if (!(cents > 0)) return setError('Informe um valor maior que zero.')
    if (!description.trim()) return setError('Informe uma descrição.')
    if (!src) return setError('Cadastre uma conta em Ajustes primeiro.')
    if (endDate && endDate < startDate) return setError('A data final precisa ser depois da inicial.')
    const [kind, idStr] = src.split(':')
    const id = Number(idStr)
    await saveRecurrence(
      {
        type,
        amount: cents,
        description: description.trim(),
        categoryId: categoryId || undefined,
        accountId: kind === 'a' ? id : undefined,
        cardId: kind === 'c' && type === 'expense' ? id : undefined,
        frequency,
        startDate,
        endDate: endDate || undefined,
        autoConfirm,
        active,
        notes: rec?.notes,
      },
      rec?.id,
    )
    onClose()
  }

  async function remove() {
    if (!rec) return
    if (!confirm(`Excluir a recorrência "${rec.description}"?\n\nOs lançamentos futuros ainda pendentes serão removidos. Os já realizados continuam no histórico.`)) return
    await deleteRecurrence(rec.id)
    onClose()
  }

  return (
    <Modal title={rec ? 'Editar recorrência' : 'Nova recorrência'} onClose={onClose}>
      <form onSubmit={save}>
        <Segmented<'income' | 'expense'> value={type} onChange={(v) => { setType(v); setCategoryId('') }}
          options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }]} />
        <div className="row">
          <div className="field">
            <label htmlFor="ramount">Valor (R$)</label>
            <input id="ramount" className="input" inputMode="decimal" placeholder="0,00" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="rfreq">Frequência</label>
            <select id="rfreq" className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              {Object.entries(FREQUENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="rdesc">Descrição</label>
          <input id="rdesc" className="input" placeholder="Ex.: Aluguel" value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="rcat">Categoria</label>
            <select id="rcat" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Sem categoria</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rsrc">{type === 'income' ? 'Recebido em' : 'Pago com'}</label>
            <select id="rsrc" className="input" value={src} onChange={(e) => setSource(e.target.value)}>
              <optgroup label="Contas">
                {accounts.map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}</option>)}
              </optgroup>
              {type === 'expense' && cards.length > 0 && (
                <optgroup label="Cartões de crédito">
                  {cards.map((c) => <option key={c.id} value={`c:${c.id}`}>💳 {c.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="rstart">Primeira data</label>
            <input id="rstart" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="rend">Até (opcional)</label>
            <input id="rend" type="date" className="input" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
          </div>
        </div>
        {!isCard && (
          <label className="check">
            <input type="checkbox" checked={autoConfirm} onChange={(e) => setAutoConfirm(e.target.checked)} />
            Marcar como {type === 'income' ? 'recebido' : 'pago'} automaticamente em cada data
          </label>
        )}
        {rec && (
          <label className="check">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Ativa (desmarque para pausar)
          </label>
        )}
        {rec && <p className="small muted">As alterações valem para os lançamentos a partir de amanhã; os anteriores não mudam.</p>}
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          {rec && <button type="button" className="btn danger" onClick={remove}>Excluir</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Salvar</button>
        </div>
      </form>
    </Modal>
  )
}
