import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Transaction } from '../lib/db'
import { invoiceMonthFor } from '../lib/finance'
import { money, parseMoney, centsToInput, monthLabel } from '../lib/format'
import { readStatement } from '../lib/importer/read'
import { buildCategorizer, learnCategories, merchantKey, type Suggestion } from '../lib/importer/categorize'
import { Modal, DateInput } from './ui'

interface Row {
  id: number
  selected: boolean
  date: string
  description: string
  amount: number
  type: 'income' | 'expense'
  categoryId?: number
  source?: Suggestion['source'] | 'manual'
  warning?: string
}

type Step = 'select' | 'processing' | 'review'

export function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []

  const [step, setStep] = useState<Step>('select')
  const [file, setFile] = useState<File | null>(null)
  const [target, setTarget] = useState('')
  const [progress, setProgress] = useState<{ msg: string; pct?: number }>({ msg: '' })
  const [error, setError] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [invoiceMonth, setInvoiceMonth] = useState('')
  const [onlyUncategorized, setOnlyUncategorized] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const tgt = target || (accounts[0] ? `a:${accounts[0].id}` : '')
  const isCard = tgt.startsWith('c:')
  const targetId = Number(tgt.slice(2))

  async function process() {
    if (!file) return setError('Escolha um arquivo.')
    if (!tgt) return setError('Cadastre uma conta ou cartão primeiro.')
    setError('')
    setStep('processing')
    try {
      const items = await readStatement(file, isCard ? 'card' : 'account', (msg, pct) => setProgress({ msg, pct }))
      const suggest = await buildCategorizer()

      // Possíveis duplicados: mesmo dia e valor já lançados nesta conta/cartão
      const existing = await db.transactions
        .filter((t: Transaction) => (isCard ? t.cardId === targetId : t.accountId === targetId) && (t.type === 'expense' || t.type === 'income'))
        .toArray()
      const seen = new Set(existing.map((t) => `${t.date}|${t.amount}`))

      setRows(
        items.map((it, i) => {
          const s = suggest(it.description, it.type)
          const dup = seen.has(`${it.date}|${it.amount}`)
          return {
            id: i,
            selected: !it.skipReason && !dup && !it.ownTransfer,
            date: it.date,
            description: it.description,
            amount: it.amount,
            type: it.type,
            categoryId: s.categoryId,
            source: s.source,
            warning: it.skipReason ?? (dup ? 'Possível duplicado: já existe lançamento igual' : it.ownTransfer ? 'Parece transferência para você mesmo: lance como Transferência, não como gasto' : undefined),
          }
        }),
      )
      if (isCard) {
        const card = cards.find((c) => c.id === targetId)!
        const latest = items.filter((i) => !i.skipReason).map((i) => i.date).sort().pop() ?? items[0].date
        setInvoiceMonth(invoiceMonthFor(latest, card))
      }
      setStep('review')
    } catch (e) {
      setError((e as Error).message || 'Não foi possível ler o arquivo.')
      setStep('select')
    }
  }

  function update(id: number, patch: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  /** Ao escolher a categoria de um gasto, aplica aos outros do mesmo estabelecimento que não foram mexidos. */
  function setCategory(row: Row, categoryId: number | undefined) {
    const key = merchantKey(row.description)
    setRows((rs) =>
      rs.map((r) => {
        if (r.id === row.id) return { ...r, categoryId, source: 'manual' }
        if (key && r.source !== 'manual' && r.type === row.type && merchantKey(r.description) === key) {
          return { ...r, categoryId, source: 'manual' }
        }
        return r
      }),
    )
  }

  const selected = rows.filter((r) => r.selected)
  const totalOut = selected.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0)
  const totalIn = selected.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0)
  const uncategorized = selected.filter((r) => r.categoryId == null).length
  const visible = onlyUncategorized ? rows.filter((r) => r.categoryId == null) : rows
  const allSelected = rows.length > 0 && rows.every((r) => r.selected)

  async function confirm() {
    if (!selected.length) return
    const base = isCard
      ? { cardId: targetId, invoiceMonth, paid: true }
      : { accountId: targetId, paid: true }
    await db.transactions.bulkAdd(
      selected.map((r) => ({
        date: r.date,
        description: r.description,
        amount: r.amount,
        type: r.type,
        categoryId: r.categoryId,
        notes: `Importado de ${file?.name}`,
        ...base,
      })) as Transaction[],
    )
    await learnCategories(selected.filter((r) => r.categoryId != null).map((r) => ({ description: r.description, categoryId: r.categoryId! })))
    onDone(`${selected.length} lançamento(s) importado(s).`)
    onClose()
  }

  const catOptions = useMemo(
    () => ({
      expense: categories.filter((c) => c.kind === 'expense'),
      income: categories.filter((c) => c.kind === 'income'),
    }),
    [categories],
  )

  return (
    <Modal title="Importar extrato" onClose={onClose} wide={step === 'review'}>
      {step === 'select' && (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            PDF do extrato ou da fatura, foto/print, ou arquivo OFX/CSV do banco. A leitura acontece neste
            dispositivo: o arquivo não é enviado para lugar nenhum.
          </p>
          <div
            className={`dropzone ${dragOver ? 'over' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); setFile(e.dataTransfer.files[0] ?? null) }}
          >
            {file ? <><b>📄 {file.name}</b><br /><span className="small muted">Toque para trocar</span></> : <>⬆ Toque para escolher ou arraste o arquivo aqui<br /><span className="small muted">PDF, JPG, PNG, OFX ou CSV</span></>}
          </div>
          <input ref={fileRef} type="file" hidden accept=".pdf,.ofx,.csv,.txt,image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="field" style={{ marginTop: 14 }}>
            <label htmlFor="itarget">Este extrato é de</label>
            <select id="itarget" className="input" value={tgt} onChange={(e) => setTarget(e.target.value)}>
              <optgroup label="Contas (extrato bancário)">
                {accounts.map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}</option>)}
              </optgroup>
              {cards.length > 0 && (
                <optgroup label="Cartões (fatura)">
                  {cards.map((c) => <option key={c.id} value={`c:${c.id}`}>💳 {c.name}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          {error && <p className="neg small">{error}</p>}
          <div className="modal-actions">
            <button className="btn" onClick={onClose}>Cancelar</button>
            <button className="btn primary" onClick={process} disabled={!file}>Ler arquivo</button>
          </div>
        </>
      )}

      {step === 'processing' && (
        <div style={{ padding: '24px 0' }}>
          <p>{progress.msg || 'Processando…'}</p>
          <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round((progress.pct ?? 0.05) * 100)}%` }} /></div>
          <p className="small muted">Fotos podem levar alguns segundos por página.</p>
        </div>
      )}

      {step === 'review' && (
        <>
          <div className="import-summary">
            <span><b>{rows.length}</b> encontrados · <b>{selected.length}</b> selecionados</span>
            <span className="num"><span className="neg">−{money(totalOut)}</span>{totalIn > 0 && <> · <span className="pos">+{money(totalIn)}</span></>}</span>
          </div>
          <div className="toolbar" style={{ alignItems: 'center' }}>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={allSelected} onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, selected: e.target.checked })))} />
              Selecionar todos
            </label>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={onlyUncategorized} onChange={(e) => setOnlyUncategorized(e.target.checked)} />
              Só sem categoria {uncategorized > 0 && <span className="badge">{uncategorized}</span>}
            </label>
            {isCard && (
              <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                Fatura que vence em
                <input type="month" className="input" style={{ width: 'auto' }} value={invoiceMonth} onChange={(e) => setInvoiceMonth(e.target.value)} />
              </label>
            )}
          </div>

          <div className="import-list">
            {visible.map((r) => (
              <div key={r.id} className={`import-row ${r.selected ? '' : 'off'}`}>
                <input type="checkbox" aria-label="Importar este lançamento" checked={r.selected} onChange={(e) => update(r.id, { selected: e.target.checked })} />
                <DateInput className="ir-date" aria-label="Data" value={r.date} onChange={(d) => update(r.id, { date: d })} />
                <input className="input ir-desc" value={r.description} onChange={(e) => update(r.id, { description: e.target.value })} aria-label="Descrição" />
                <div className="ir-cat">
                  <select className={`input ${r.categoryId == null ? 'missing' : ''}`} value={r.categoryId ?? ''} aria-label="Categoria"
                    onChange={(e) => setCategory(r, e.target.value ? Number(e.target.value) : undefined)}>
                    <option value="">— Escolha a categoria —</option>
                    {catOptions[r.type].map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                  </select>
                  {r.source && r.source !== 'manual' && <span className="ir-tag">sugerida ({r.source})</span>}
                </div>
                <div className="ir-amount">
                  {!isCard && (
                    <button type="button" className={`btn sm ${r.type === 'income' ? 'pos' : 'neg'}`} title="Alternar entre despesa e receita"
                      onClick={() => update(r.id, { type: r.type === 'income' ? 'expense' : 'income', categoryId: undefined, source: undefined })}>
                      {r.type === 'income' ? '+' : '−'}
                    </button>
                  )}
                  <input className="input num" inputMode="decimal" style={{ textAlign: 'right' }} aria-label="Valor"
                    defaultValue={centsToInput(r.amount)}
                    onBlur={(e) => { const v = parseMoney(e.target.value); if (v > 0) update(r.id, { amount: v }) }} />
                </div>
                {r.warning && <div className="ir-warn">⚠ {r.warning}</div>}
              </div>
            ))}
            {visible.length === 0 && <p className="empty">Todos os lançamentos já têm categoria. 🎉</p>}
          </div>

          <div className="modal-actions">
            <button className="btn" onClick={() => { setStep('select'); setRows([]) }}>← Outro arquivo</button>
            <span className="spacer" />
            {uncategorized > 0 && <span className="small muted">{uncategorized} sem categoria</span>}
            <button className="btn primary" disabled={!selected.length || (isCard && !invoiceMonth)} onClick={confirm}>
              Lançar {selected.length} {isCard && invoiceMonth ? `na fatura de ${monthLabel(invoiceMonth)}` : ''}
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
