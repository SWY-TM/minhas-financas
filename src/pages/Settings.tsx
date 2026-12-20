import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, exportBackup, importBackup, type Account, type AccountType, type Category, type CategoryKind } from '../lib/db'
import { accountBalances } from '../lib/finance'
import { centsToInput, money, parseMoney, today } from '../lib/format'
import { Modal, Segmented } from '../components/ui'
import { isIOS, isStandalone, useInstallPrompt } from '../lib/pwa'

const ACCOUNT_TYPES: Record<AccountType, string> = {
  corrente: 'Conta corrente',
  poupanca: 'Poupança',
  carteira: 'Carteira / dinheiro',
  outro: 'Outro',
}

/** Instalar na tela inicial: botão no Android/computador, passo a passo no iPhone. */
function InstallPanel() {
  const { canInstall, install } = useInstallPrompt()
  if (isStandalone()) return null
  if (!canInstall && !isIOS()) return null
  return (
    <section className="panel install-panel">
      <div className="install-icon"><img src={`${import.meta.env.BASE_URL}pwa-192x192.png`} alt="" width={48} height={48} /></div>
      <div style={{ flex: 1 }}>
        <h2 style={{ margin: 0 }}>Instalar no celular</h2>
        {canInstall ? (
          <p className="small muted" style={{ margin: '4px 0 0' }}>Abre em tela cheia, com ícone próprio, e funciona sem internet.</p>
        ) : (
          <p className="small muted" style={{ margin: '4px 0 0' }}>
            No Safari, toque em <b>Compartilhar</b> (o quadrado com a seta para cima) e depois em <b>Adicionar à Tela de Início</b>.
          </p>
        )}
      </div>
      {canInstall && <button className="btn primary" onClick={install}>Instalar app</button>}
    </section>
  )
}

export function Settings() {
  const accounts = useLiveQuery(() => db.accounts.filter((a) => !a.archived).toArray(), []) ?? []
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? []
  const categories = useLiveQuery(() => db.categories.toArray(), []) ?? []
  const [accForm, setAccForm] = useState<Account | 'new' | null>(null)
  const [catForm, setCatForm] = useState<Category | 'new' | null>(null)
  const [catKind, setCatKind] = useState<CategoryKind>('expense')
  const balances = accountBalances(accounts, txs, today())

  return (
    <>
      <div className="page-head"><h1>Ajustes</h1></div>
      <InstallPanel />
      <div className="grid grid-2">
        <section className="panel">
          <div className="panel-head">
            <h2>Contas</h2>
            <button className="btn sm" onClick={() => setAccForm('new')}>+ Conta</button>
          </div>
          <ul className="list">
            {accounts.map((a) => (
              <li key={a.id} className="list-item clickable" onClick={() => setAccForm(a)}>
                <div className="avatar">{a.type === 'carteira' ? '👛' : a.type === 'poupanca' ? '🐷' : '🏦'}</div>
                <div className="list-main">
                  <div className="list-title">{a.name}</div>
                  <div className="list-sub">{ACCOUNT_TYPES[a.type]}</div>
                </div>
                <div className={`num ${(balances.get(a.id) ?? 0) < 0 ? 'neg' : ''}`}>{money(balances.get(a.id) ?? 0)}</div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Categorias</h2>
            <button className="btn sm" onClick={() => setCatForm('new')}>+ Categoria</button>
          </div>
          <Segmented<CategoryKind> value={catKind} onChange={setCatKind}
            options={[{ value: 'expense', label: 'Despesas' }, { value: 'income', label: 'Receitas' }]} />
          <ul className="list">
            {categories.filter((c) => c.kind === catKind).map((c) => (
              <li key={c.id} className="list-item clickable" onClick={() => setCatForm(c)}>
                <div className="avatar">{c.icon}</div>
                <div className="list-main"><div className="list-title">{c.name}</div></div>
              </li>
            ))}
          </ul>
        </section>

        <DataSection />
      </div>

      {accForm && <AccountForm account={accForm === 'new' ? undefined : accForm} onClose={() => setAccForm(null)} />}
      {catForm && <CategoryForm category={catForm === 'new' ? undefined : catForm} defaultKind={catKind} onClose={() => setCatForm(null)} />}
    </>
  )
}

function download(filename: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v)
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

const TYPE_LABEL = { income: 'Receita', expense: 'Despesa', transfer: 'Transferência', invoice_payment: 'Pagamento de fatura' }

function DataSection() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [persisted, setPersisted] = useState<boolean | null>(null)

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted)
  }, [])

  async function exportJson() {
    const data = await exportBackup()
    download(`financas-backup-${today()}.json`, JSON.stringify(data, null, 2), 'application/json')
    setMsg(`Backup exportado com ${data.transactions.length} lançamentos.`)
  }

  async function exportCsv() {
    const [txs, accounts, cards, cats] = await Promise.all([
      db.transactions.orderBy('date').toArray(), db.accounts.toArray(), db.cards.toArray(), db.categories.toArray(),
    ])
    const name = <T extends { id: number; name: string }>(list: T[], id?: number) => list.find((x) => x.id === id)?.name ?? ''
    const header = ['Data', 'Tipo', 'Descrição', 'Categoria', 'Conta', 'Conta destino', 'Cartão', 'Fatura', 'Valor', 'Pago', 'Observações']
    const rows = txs.map((t) => [
      t.date.split('-').reverse().join('/'),
      TYPE_LABEL[t.type],
      t.description,
      name(cats, t.categoryId),
      name(accounts, t.accountId),
      name(accounts, t.toAccountId),
      name(cards, t.cardId),
      t.invoiceMonth ? t.invoiceMonth.split('-').reverse().join('/') : '',
      ((t.type === 'income' ? 1 : t.type === 'transfer' ? 1 : -1) * t.amount / 100).toFixed(2).replace('.', ','),
      t.paid ? 'Sim' : 'Não',
      t.notes ?? '',
    ])
    // ';' e BOM para o Excel em português abrir com acentos e colunas certas
    const csv = '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')
    download(`financas-lancamentos-${today()}.csv`, csv, 'text/csv;charset=utf-8')
    setMsg(`CSV exportado com ${txs.length} lançamentos.`)
  }

  async function onImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const data = JSON.parse(await file.text())
      if (!confirm(`Importar "${file.name}"?\n\nIsso SUBSTITUI todos os dados atuais deste navegador pelos do arquivo.`)) return
      await importBackup(data)
      setMsg(`Backup importado: ${data.transactions.length} lançamentos.`)
    } catch (err) {
      setMsg(`Erro ao importar: ${(err as Error).message}`)
    }
  }

  async function requestPersist() {
    const ok = await navigator.storage?.persist?.()
    setPersisted(!!ok)
    setMsg(ok ? 'O navegador vai manter os dados mesmo com pouco espaço.' : 'O navegador não concedeu armazenamento persistente. Instale o app ou faça backups regulares.')
  }

  async function wipe() {
    if (!confirm('Apagar TODOS os dados deste navegador? Isso não pode ser desfeito. Exporte um backup antes.')) return
    if (!confirm('Tem certeza? Última confirmação.')) return
    await db.delete()
    location.reload()
  }

  return (
    <section className="panel">
      <div className="panel-head"><h2>Seus dados</h2></div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Tudo fica salvo apenas neste navegador. Use o backup para levar os dados a outro dispositivo ou navegador.
      </p>
      <div className="toolbar">
        <button className="btn primary" onClick={exportJson}>⬇ Exportar backup (.json)</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>⬆ Importar backup</button>
        <button className="btn" onClick={exportCsv}>📊 Exportar planilha (.csv)</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onImport} />
      </div>
      <div className="small" style={{ marginBottom: 12 }}>
        Armazenamento persistente:{' '}
        {persisted ? <span className="pos">✓ ativo</span> : (
          <>
            <span className="muted">não ativo</span>{' '}
            <button className="btn sm" onClick={requestPersist}>Ativar</button>
          </>
        )}
      </div>
      {msg && <p className="small">{msg}</p>}
      <button className="btn danger sm" onClick={wipe}>Apagar todos os dados</button>
    </section>
  )
}

function AccountForm({ account, onClose }: { account?: Account; onClose: () => void }) {
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'corrente')
  const [initial, setInitial] = useState(account ? centsToInput(account.initialBalance) : '')
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const v = initial.trim() ? parseMoney(initial) : 0
    if (!name.trim()) return setError('Informe o nome.')
    if (Number.isNaN(v)) return setError('Saldo inicial inválido.')
    const data = { name: name.trim(), type, initialBalance: v }
    if (account) await db.accounts.update(account.id, data)
    else await db.accounts.add(data as Account)
    onClose()
  }

  async function archive() {
    if (!account || !confirm(`Arquivar "${account.name}"? Os lançamentos continuam no histórico.`)) return
    await db.accounts.update(account.id, { archived: true })
    onClose()
  }

  return (
    <Modal title={account ? 'Editar conta' : 'Nova conta'} onClose={onClose}>
      <form onSubmit={save}>
        <div className="field">
          <label htmlFor="aname">Nome</label>
          <input id="aname" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="atype">Tipo</label>
            <select id="atype" className="input" value={type} onChange={(e) => setType(e.target.value as AccountType)}>
              {Object.entries(ACCOUNT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label htmlFor="ainit">Saldo inicial (R$)</label>
            <input id="ainit" className="input" inputMode="decimal" placeholder="0,00" value={initial} onChange={(e) => setInitial(e.target.value)} />
          </div>
        </div>
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          {account && <button type="button" className="btn danger" onClick={archive}>Arquivar</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Salvar</button>
        </div>
      </form>
    </Modal>
  )
}

function CategoryForm({ category, defaultKind, onClose }: { category?: Category; defaultKind: CategoryKind; onClose: () => void }) {
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? '🏷️')
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? defaultKind)
  const [error, setError] = useState('')

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('Informe o nome.')
    const data = { name: name.trim(), icon: icon.trim() || '🏷️', kind, color: category?.color ?? '#666666' }
    if (category) await db.categories.update(category.id, data)
    else await db.categories.add(data as Category)
    onClose()
  }

  async function remove() {
    if (!category) return
    const used = await db.transactions.where('categoryId').equals(category.id).count()
    const msg = used > 0
      ? `"${category.name}" é usada em ${used} lançamento(s). Eles ficarão "Sem categoria". Excluir?`
      : `Excluir "${category.name}"?`
    if (!confirm(msg)) return
    await db.transaction('rw', db.transactions, db.categories, db.budgets, async () => {
      await db.transactions.where('categoryId').equals(category.id).modify({ categoryId: undefined })
      await db.budgets.delete(category.id)
      await db.categories.delete(category.id)
    })
    onClose()
  }

  return (
    <Modal title={category ? 'Editar categoria' : 'Nova categoria'} onClose={onClose}>
      <form onSubmit={save}>
        <Segmented<CategoryKind> value={kind} onChange={setKind}
          options={[{ value: 'expense', label: 'Despesa' }, { value: 'income', label: 'Receita' }]} />
        <div className="row">
          <div className="field" style={{ flex: '0 0 80px' }}>
            <label htmlFor="cicon">Ícone</label>
            <input id="cicon" className="input" value={icon} onChange={(e) => setIcon(e.target.value)} style={{ textAlign: 'center' }} />
          </div>
          <div className="field">
            <label htmlFor="cname2">Nome</label>
            <input id="cname2" className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
          </div>
        </div>
        {error && <p className="neg small">{error}</p>}
        <div className="modal-actions">
          {category && <button type="button" className="btn danger" onClick={remove}>Excluir</button>}
          <span className="spacer" />
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="submit" className="btn primary">Salvar</button>
        </div>
      </form>
    </Modal>
  )
}
