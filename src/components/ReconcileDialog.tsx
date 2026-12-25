import { useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Transaction } from '../lib/db'
import { invoiceMonthFor } from '../lib/finance'
import { dateLabel, money, monthLabel } from '../lib/format'
import { readStatement } from '../lib/importer/read'
import { buildCategorizer, learnCategories, merchantKey } from '../lib/importer/categorize'
import { looksLikeInvoicePayment, reconcile, type StatementLine, type Target } from '../lib/importer/reconcile'
import { Modal, DateInput } from './ui'

interface Line extends StatementLine {
  selected: boolean
  categoryId?: number
  manual?: boolean
  warning?: string
}

type Step = 'select' | 'processing' | 'result'

const signed = (type: 'income' | 'expense', v: number) => (type === 'income' ? '+' : '−') + money(v)

export function ReconcileDialog({ onClose, initialTarget, initialMonth }: {
  onClose: () => void
  /** 'a:<id>' para conta, 'c:<id>' para cartão */
  initialTarget?: string
  initialMonth?: string
}) {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const cards = useLiveQuery(() => db.cards.filter((c) => !c.archived).toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []

  const [step, setStep] = useState<Step>('select')
  const [file, setFile] = useState<File | null>(null)
  const [target, setTarget] = useState(initialTarget ?? '')
  const [progress, setProgress] = useState<{ msg: string; pct?: number }>({ msg: '' })
  const [error, setError] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [invoiceMonth, setInvoiceMonth] = useState(initialMonth ?? '')
  const [dragOver, setDragOver] = useState(false)
  const [notice, setNotice] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const tgt = target || (accounts[0] ? `a:${accounts[0].id}` : '')
  const isCard = tgt.startsWith('c:')
  const targetId = Number(tgt.slice(2))
  const targetName = isCard ? cards.find((c) => c.id === targetId)?.name : accounts.find((a) => a.id === targetId)?.name

  const rTarget: Target | null = !tgt ? null : isCard ? (invoiceMonth ? { kind: 'card', id: targetId, invoiceMonth } : null) : { kind: 'account', id: targetId }

  // Recalcula sozinho quando os lançamentos mudam (ao lançar o que faltava, corrigir valor etc.)
  const result = useLiveQuery(
    () => (step === 'result' && rTarget ? reconcile(lines, rTarget) : undefined),
    [step, lines, tgt, invoiceMonth],
  )

  async function process() {
    if (!file) return setError('Escolha um arquivo.')
    if (!tgt) return setError('Cadastre uma conta ou cartão primeiro.')
    setError('')
    setStep('processing')
    try {
      const items = await readStatement(file, isCard ? 'card' : 'account', (msg, pct) => setProgress({ msg, pct }))
      const suggest = await buildCategorizer()
      setLines(
        items.map((it, i) => {
          const payment = !isCard && it.type === 'expense' && looksLikeInvoicePayment(it.description)
          return {
            id: i,
            date: it.date,
            description: it.description,
            amount: it.amount,
            type: it.type,
            skipReason: it.skipReason,
            selected: !payment && !it.ownTransfer,
            categoryId: suggest(it.description, it.type).categoryId,
            warning: payment ? 'Parece pagamento de fatura: registre em Cartões → Pagar fatura' : it.ownTransfer ? 'Parece transferência para você mesmo: lance como Transferência, não como gasto' : undefined,
          }
        }),
      )
      if (isCard && !initialMonth) {
        const card = cards.find((c) => c.id === targetId)!
        const latest = items.filter((i) => !i.skipReason).map((i) => i.date).sort().pop() ?? items[0].date
        setInvoiceMonth(invoiceMonthFor(latest, card))
      }
      setStep('result')
    } catch (e) {
      setError((e as Error).message || 'Não foi possível ler o arquivo.')
      setStep('select')
    }
  }

  function update(id: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  }

  function setCategory(line: Line, categoryId: number | undefined) {
    const key = merchantKey(line.description)
    setLines((ls) =>
      ls.map((l) => {
        if (l.id === line.id) return { ...l, categoryId, manual: true }
        if (key && !l.manual && l.type === line.type && merchantKey(l.description) === key) return { ...l, categoryId, manual: true }
        return l
      }),
    )
  }

  const catOptions = useMemo(
    () => ({ expense: categories.filter((c) => c.kind === 'expense'), income: categories.filter((c) => c.kind === 'income') }),
    [categories],
  )
  const catOf = (t: Transaction) => categories.find((c) => c.id === t.categoryId)

  const missing = result?.missing ?? []
  const missingLines = missing.map((m) => lines.find((l) => l.id === m.id)!).filter(Boolean)
  const toLaunch = missingLines.filter((l) => l.selected)
  const unpaidMatched = (result?.matched ?? []).filter((p) => !p.tx.paid)

  async function launchMissing() {
    if (!toLaunch.length) return
    const base = isCard ? { cardId: targetId, invoiceMonth, paid: true } : { accountId: targetId, paid: true }
    await db.transactions.bulkAdd(
      toLaunch.map((l) => ({
        date: l.date,
        description: l.description,
        amount: l.amount,
        type: l.type,
        categoryId: l.categoryId,
        notes: `Lançado na conferência de ${file?.name}`,
        ...base,
      })) as Transaction[],
    )
    await learnCategories(toLaunch.filter((l) => l.categoryId != null).map((l) => ({ description: l.description, categoryId: l.categoryId! })))
    setNotice(`${toLaunch.length} lançamento(s) incluído(s).`)
  }

  async function markPaid() {
    await db.transactions.bulkUpdate(unpaidMatched.map((p) => ({ key: p.tx.id, changes: { paid: true } })))
    setNotice(`${unpaidMatched.length} lançamento(s) marcado(s) como pago(s).`)
  }

  /** Fatura: total gasto. Conta: entradas menos saídas no período, com sinal. */
  const fmtTotal = (v: number) => (isCard ? money(Math.abs(v)) : (v < 0 ? '−' : '+') + money(Math.abs(v)))

  const allOk = result && !result.missing.length && !result.amountDiff.length && !result.onlyInApp.length

  return (
    <Modal title="Conferir extrato" onClose={onClose} wide={step === 'result'}>
      {step === 'select' && (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>
            Envie o extrato do mês ou a fatura do cartão. O app compara cada linha com o que você já lançou e mostra o que
            está faltando, o que tem valor diferente e o que só existe no app. A leitura acontece neste dispositivo.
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
            <label htmlFor="rtarget">Este extrato é de</label>
            <select id="rtarget" className="input" value={tgt} onChange={(e) => setTarget(e.target.value)}>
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
            <button className="btn primary" onClick={process} disabled={!file}>Conferir</button>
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

      {step === 'result' && (
        <>
          <div className="toolbar" style={{ alignItems: 'center' }}>
            <span className="small">
              <b>{isCard ? '💳 ' : ''}{targetName}</b>
              {result?.from && <> · extrato de {dateLabel(result.from)} a {dateLabel(result.to)}</>}
            </span>
            {isCard && (
              <label className="small" style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
                Comparar com a fatura que vence em
                <input type="month" className="input" style={{ width: 'auto' }} value={invoiceMonth} onChange={(e) => setInvoiceMonth(e.target.value)} />
              </label>
            )}
          </div>

          {!result ? (
            <p className="muted">{isCard && !invoiceMonth ? 'Escolha o mês da fatura.' : 'Comparando…'}</p>
          ) : (
            <div className="rec-body">
              <div className="rec-stats">
                <div className="rec-stat ok"><b>{result.matched.length}</b><span>✓ Conferidos</span></div>
                <div className={`rec-stat ${result.missing.length ? 'bad' : ''}`}><b>{result.missing.length}</b><span>Faltando no app</span></div>
                <div className={`rec-stat ${result.amountDiff.length ? 'warn' : ''}`}><b>{result.amountDiff.length}</b><span>Valor diferente</span></div>
                <div className={`rec-stat ${result.onlyInApp.length ? 'warn' : ''}`}><b>{result.onlyInApp.length}</b><span>Só no app</span></div>
              </div>
              <div className="rec-totals small">
                <span>{isCard ? 'Total do extrato' : 'Saldo do extrato'} <b className="num">{fmtTotal(result.statementTotal)}</b></span>
                <span>{isCard ? 'Total no app' : 'Saldo no app'} <b className="num">{fmtTotal(result.appTotal)}</b></span>
                {result.statementTotal !== result.appTotal && (
                  <span className="neg">Diferença <b className="num">{money(Math.abs(result.statementTotal - result.appTotal))}</b></span>
                )}
              </div>
              {notice && <p className="small pos">✓ {notice}</p>}
              {allOk && <p className="rec-allok">🎉 Tudo conferido: todos os lançamentos do extrato estão no app.</p>}

              {missingLines.length > 0 && (
                <section>
                  <h3 className="rec-h">Faltando no app <span className="badge">{missingLines.length}</span></h3>
                  <p className="small muted">Estão no extrato e não encontrei no app. Confira a categoria e lance os que faltam.</p>
                  <div className="import-list">
                    {missingLines.map((l) => (
                      <div key={l.id} className={`import-row ${l.selected ? '' : 'off'}`}>
                        <input type="checkbox" aria-label="Lançar este" checked={l.selected} onChange={(e) => update(l.id, { selected: e.target.checked })} />
                        <DateInput className="ir-date" aria-label="Data" value={l.date} onChange={(d) => update(l.id, { date: d })} />
                        <input className="input ir-desc" value={l.description} onChange={(e) => update(l.id, { description: e.target.value })} aria-label="Descrição" />
                        <div className="ir-cat">
                          <select className={`input ${l.categoryId == null ? 'missing' : ''}`} value={l.categoryId ?? ''} aria-label="Categoria"
                            onChange={(e) => setCategory(l, e.target.value ? Number(e.target.value) : undefined)}>
                            <option value="">— Escolha a categoria —</option>
                            {catOptions[l.type].map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                          </select>
                        </div>
                        <div className="ir-amount">
                          <span className={`num ${l.type === 'income' ? 'pos' : 'neg'}`} style={{ marginLeft: 'auto' }}>{signed(l.type, l.amount)}</span>
                        </div>
                        {l.warning && <div className="ir-warn">⚠ {l.warning}</div>}
                      </div>
                    ))}
                  </div>
                  <div className="modal-actions" style={{ marginTop: 8 }}>
                    <button className="btn primary" disabled={!toLaunch.length} onClick={launchMissing}>
                      Lançar {toLaunch.length} {isCard && invoiceMonth ? `na fatura de ${monthLabel(invoiceMonth)}` : ''}
                    </button>
                  </div>
                </section>
              )}

              {result.amountDiff.length > 0 && (
                <section>
                  <h3 className="rec-h">Valor diferente <span className="badge">{result.amountDiff.length}</span></h3>
                  <ul className="list">
                    {result.amountDiff.map(({ line, tx }) => (
                      <li key={line.id} className="list-item">
                        <div className="avatar">{catOf(tx)?.icon ?? '≠'}</div>
                        <div className="list-main">
                          <div className="list-title">{tx.description}</div>
                          <div className="list-sub">
                            {dateLabel(tx.date)} · no app <b className="num">{money(tx.amount)}</b> · no extrato <b className="num">{money(line.amount)}</b>
                          </div>
                        </div>
                        <button className="btn sm" onClick={() => db.transactions.update(tx.id, { amount: line.amount })}>Usar valor do extrato</button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {result.onlyInApp.length > 0 && (
                <section>
                  <h3 className="rec-h">Só no app <span className="badge">{result.onlyInApp.length}</span></h3>
                  <p className="small muted">
                    {isCard
                      ? 'Estão nesta fatura no app e não aparecem no extrato. Pode ser compra que caiu em outra fatura ou lançamento duplicado.'
                      : 'Estão no app neste período e não aparecem no extrato. Pode ser algo ainda não compensado, lançado na conta errada ou duplicado.'}
                  </p>
                  <ul className="list">
                    {result.onlyInApp.map((t) => (
                      <li key={t.id} className="list-item">
                        <div className="avatar">{catOf(t)?.icon ?? '?'}</div>
                        <div className="list-main">
                          <div className="list-title">{t.description} {!t.paid && <span className="badge">pendente</span>}</div>
                          <div className="list-sub">{dateLabel(t.date)}{catOf(t) ? ` · ${catOf(t)!.name}` : ''}</div>
                        </div>
                        <div className="num">{money(t.amount)}</div>
                        <button className="btn ghost sm danger" aria-label="Excluir lançamento"
                          onClick={() => confirm(`Excluir "${t.description}" do app?`) && db.transactions.delete(t.id)}>✕</button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {result.matched.length > 0 && (
                <details className="rec-details">
                  <summary>✓ {result.matched.length} conferidos</summary>
                  {unpaidMatched.length > 0 && (
                    <div className="toolbar" style={{ alignItems: 'center', marginTop: 8 }}>
                      <span className="small">{unpaidMatched.length} estavam como pendentes no app e já aparecem no extrato.</span>
                      <button className="btn sm primary" onClick={markPaid}>Marcar como pagos</button>
                    </div>
                  )}
                  <ul className="list">
                    {result.matched.map(({ line, tx }) => (
                      <li key={line.id} className="list-item">
                        <div className="avatar">{catOf(tx)?.icon ?? '✓'}</div>
                        <div className="list-main">
                          <div className="list-title">{tx.description} {!tx.paid && <span className="badge">pendente</span>}</div>
                          <div className="list-sub">{dateLabel(line.date)} · extrato: {line.description}</div>
                        </div>
                        <div className="num">{money(line.amount)}</div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {result.ignored.length > 0 && (
                <details className="rec-details">
                  <summary>{result.ignored.length} linha(s) fora da conferência (pagamentos e estornos)</summary>
                  <ul className="list">
                    {result.ignored.map((l) => (
                      <li key={l.id} className="list-item">
                        <div className="list-main">
                          <div className="list-title">{l.description}</div>
                          <div className="list-sub">{dateLabel(l.date)} · {l.skipReason}</div>
                        </div>
                        <div className="num">{money(l.amount)}</div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          <div className="modal-actions">
            <button className="btn" onClick={() => { setStep('select'); setLines([]); setNotice('') }}>← Outro arquivo</button>
            <span className="spacer" />
            <button className="btn primary" onClick={onClose}>Concluir</button>
          </div>
        </>
      )}
    </Modal>
  )
}
