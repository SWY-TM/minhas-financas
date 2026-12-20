import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Frequency, type Transaction, type TxType } from '../lib/db'
import { createTransaction, installmentAmounts, invoiceMonthFor } from '../lib/finance'
import { FREQUENCY_LABEL, saveRecurrence } from '../lib/recurrence'
import { learnCategories } from '../lib/importer/categorize'
import { addMonths, centsToInput, money, parseMoney, today } from '../lib/format'
import { Modal, Segmented } from './ui'

const MAX_CARD = 24
const MAX_ACCOUNT = 60 // boletos e carnês costumam ser mais longos

type FormType = Exclude<TxType, 'invoice_payment'>

export function TransactionForm({ tx, onClose }: { tx?: Transaction; onClose: () => void }) {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []

  const editing = !!tx
  const [type, setType] = useState<FormType>((tx?.type as FormType) ?? 'expense')
  const [amount, setAmount] = useState(tx ? centsToInput(tx.amount) : '')
  const [description, setDescription] = useState(tx?.description ?? '')
  const [date, setDate] = useState(tx?.date ?? today())
  const [categoryId, setCategoryId] = useState<number | ''>(tx?.categoryId ?? '')
  // Origem: 'a:<id>' para conta, 'c:<id>' para cartão
  const [source, setSource] = useState<string>(
    tx?.cardId ? `c:${tx.cardId}` : tx?.accountId ? `a:${tx.accountId}` : '',
  )
  const [toAccountId, setToAccountId] = useState<number | ''>(tx?.toAccountId ?? '')
  const [paid, setPaid] = useState<boolean | null>(tx?.paid ?? null) // null = ainda não mexeu
  const [installments, setInstallments] = useState('1')
  const [firstNo, setFirstNo] = useState('1')
  const [notes, setNotes] = useState(tx?.notes ?? '')
  const [repeat, setRepeat] = useState(false)
  const [frequency, setFrequency] = useState<Frequency>('monthly')
  const [endDate, setEndDate] = useState('')
  const [error, setError] = useState('')

  const firstAccount = accounts[0] ? `a:${accounts[0].id}` : ''
  const src = source || firstAccount
  const isCard = type === 'expense' && src.startsWith('c:')
  const cats = categories.filter((c) => c.kind === (type === 'income' ? 'income' : 'expense'))
  const cents = parseMoney(amount)
  // Parcelar vale para despesas novas, no cartão ou em conta (boleto, Pix)
  const canSplit = !editing && type === 'expense'
  const maxInstallments = isCard ? MAX_CARD : MAX_ACCOUNT
  const n = canSplit ? Math.min(maxInstallments, Math.max(1, Number(installments) || 1)) : 1
  const start = Math.min(n, Math.max(1, Number(firstNo) || 1))
  // Parcela que ainda vai vencer começa como não paga
  const isPaid = paid ?? !(n > 1 && date > today())
  const card = isCard ? cards.find((c) => c.id === Number(src.slice(2))) : undefined
  // Repetir só vale para lançamentos novos, à vista, que não sejam transferências
  const canRepeat = !editing && type !== 'transfer' && n === 1
  const repeating = canRepeat && repeat

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!(cents > 0)) return setError('Informe um valor maior que zero.')
    if (!description.trim()) return setError('Informe uma descrição.')
    if (!src) return setError('Cadastre uma conta em Ajustes primeiro.')
    const [kind, idStr] = src.split(':')
    const id = Number(idStr)
    if (type === 'transfer') {
      if (!toAccountId) return setError('Escolha a conta de destino.')
      if (toAccountId === id) return setError('Origem e destino precisam ser diferentes.')
    }
    const data = {
      type,
      amount: cents,
      description: description.trim(),
      date,
      categoryId: type === 'transfer' ? undefined : categoryId || undefined,
      accountId: kind === 'a' ? id : undefined,
      cardId: kind === 'c' && type === 'expense' ? id : undefined,
      toAccountId: type === 'transfer' ? Number(toAccountId) : undefined,
      paid: isCard ? true : isPaid,
      notes: notes.trim() || undefined,
    }
    // Lembra a categoria escolhida para este estabelecimento (usado na importação)
    if (data.categoryId) await learnCategories([{ description: data.description, categoryId: data.categoryId }])
    if (repeating) {
      if (endDate && endDate < date) return setError('A data final precisa ser depois da primeira.')
      await saveRecurrence({
        description: data.description,
        amount: data.amount,
        type: type as 'income' | 'expense',
        categoryId: data.categoryId,
        accountId: data.accountId,
        cardId: data.cardId,
        frequency,
        startDate: date,
        endDate: endDate || undefined,
        // Marcado como pago = efetivar sozinho em cada data
        autoConfirm: data.paid,
        active: true,
        notes: data.notes,
      })
      return onClose()
    }
    if (editing) {
      const patch: Partial<Transaction> = { ...data }
      if (data.cardId && !tx.installmentGroup) {
        const c = await db.cards.get(data.cardId)
        if (c) patch.invoiceMonth = invoiceMonthFor(date, c)
      } else if (!data.cardId) {
        patch.invoiceMonth = undefined
      }
      await db.transactions.update(tx.id, patch)
    } else {
      await createTransaction({ ...data, installments: n, firstInstallment: start })
    }
    onClose()
  }

  async function remove() {
    if (!tx) return
    if (tx.installmentGroup) {
      const all = confirm(
        `Este lançamento é a parcela ${tx.installmentNo}/${tx.installmentTotal}.\n\nOK = excluir TODAS as parcelas\nCancelar = escolher outra opção`,
      )
      if (all) {
        await db.transactions.where('installmentGroup').equals(tx.installmentGroup).delete()
        return onClose()
      }
      if (!confirm('Excluir apenas esta parcela?')) return
    } else if (!confirm('Excluir este lançamento?')) return
    await db.transactions.delete(tx.id)
    onClose()
  }

  const title = editing ? 'Editar lançamento' : 'Novo lançamento'

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={save}>
        <Segmented<FormType>
          value={type}
          onChange={(v) => { setType(v); setCategoryId('') }}
          options={[
            { value: 'expense', label: 'Despesa' },
            { value: 'income', label: 'Receita' },
            { value: 'transfer', label: 'Transferência' },
          ]}
        />
        <div className="field">
          <label htmlFor="amount">{n > 1 ? 'Valor total, somando todas as parcelas (R$)' : 'Valor (R$)'}</label>
          <input id="amount" className="input" inputMode="decimal" placeholder="0,00" autoFocus
            value={amount} onChange={(e) => setAmount(e.target.value)} style={{ fontSize: '1.3rem', fontWeight: 600 }} />
        </div>
        <div className="field">
          <label htmlFor="desc">Descrição</label>
          <input id="desc" className="input" placeholder="Ex.: Supermercado" value={description}
            onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="date">{isCard ? 'Data da compra' : n > 1 ? `Vencimento da ${start}ª parcela` : 'Data'}</label>
            <input id="date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          {type !== 'transfer' && (
            <div className="field">
              <label htmlFor="cat">Categoria</label>
              <select id="cat" className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Sem categoria</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
              </select>
            </div>
          )}
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="src">{type === 'income' ? 'Recebido em' : type === 'transfer' ? 'De' : 'Pago com'}</label>
            <select id="src" className="input" value={src} onChange={(e) => setSource(e.target.value)}
              disabled={editing && !!tx.installmentGroup}>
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
          {type === 'transfer' && (
            <div className="field">
              <label htmlFor="to">Para</label>
              <select id="to" className="input" value={toAccountId} onChange={(e) => setToAccountId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Escolha…</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}
          {canSplit && (
            <div className="field">
              <label htmlFor="inst">Parcelas</label>
              <select id="inst" className="input" value={n} onChange={(e) => setInstallments(e.target.value)}>
                {Array.from({ length: maxInstallments }, (_, i) => i + 1).map((i) => (
                  <option key={i} value={i}>{i === 1 ? 'À vista' : `${i}x`}</option>
                ))}
              </select>
            </div>
          )}
        </div>
        {n > 1 && (
          <div className="field">
            <label htmlFor="first">Começar na parcela nº</label>
            <select id="first" className="input" value={start} onChange={(e) => setFirstNo(e.target.value)}>
              {Array.from({ length: n }, (_, i) => i + 1).map((i) => (
                <option key={i} value={i}>{i === 1 ? '1 (compra nova)' : `${i} (já paguei ${i === 2 ? 'a anterior' : `as ${i - 1} anteriores`})`}</option>
              ))}
            </select>
          </div>
        )}
        {canSplit && (n > 1 || card) && (
          <p className="small muted" style={{ marginTop: -4 }}>
            {n > 1 && cents > 0 ? `${n}x de ${money(installmentAmounts(cents, n).each)} · ` : ''}
            {start > 1 ? `Lança da ${start}/${n} à ${n}/${n} · ` : ''}
            {card
              ? `${start}ª parcela na fatura que vence em ${addMonths(invoiceMonthFor(date, card), start - 1).split('-').reverse().join('/')}`
              : 'As próximas ficam pendentes, uma por mês, até você marcar como pagas'}
          </p>
        )}
        {canRepeat && (
          <label className="check">
            <input type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            🔁 Repetir (aluguel, salário, assinatura…)
          </label>
        )}
        {repeating && (
          <div className="row">
            <div className="field">
              <label htmlFor="freq">Frequência</label>
              <select id="freq" className="input" value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
                {Object.entries(FREQUENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="end">Até (opcional)</label>
              <input id="end" type="date" className="input" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
        )}
        {!isCard && (
          <label className="check">
            <input type="checkbox" checked={isPaid} onChange={(e) => setPaid(e.target.checked)} />
            {repeating
              ? `Marcar como ${type === 'income' ? 'recebido' : 'pago'} automaticamente em cada data`
              : type === 'income' ? 'Já recebido' : type === 'transfer' ? 'Já efetivada' : n > 1 ? `${start}ª parcela já paga` : 'Já pago'}
          </label>
        )}
        {editing && tx.recurrenceId && (
          <p className="small muted">🔁 Este lançamento vem de uma recorrência. Mudanças aqui valem só para ele; para alterar as próximas, edite na aba Recorrentes.</p>
        )}
        <div className="field">
          <label htmlFor="notes">Observações</label>
          <textarea id="notes" className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          {editing && <button type="button" className="btn danger" onClick={remove}>Excluir</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Salvar</button>
        </div>
      </form>
    </Modal>
  )
}
