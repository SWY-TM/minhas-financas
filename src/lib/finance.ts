import { db, type Account, type Card, type Transaction } from './db'
import { addMonths, addMonthsToDate } from './format'

/**
 * Mês de vencimento da fatura em que uma compra no cartão cai.
 * Compras até o dia de fechamento entram na fatura que fecha naquele mês;
 * depois disso, na do mês seguinte. Se o vencimento é antes do fechamento
 * no calendário (ex.: fecha dia 28, vence dia 5), a fatura vence no mês seguinte.
 */
export function invoiceMonthFor(purchaseDate: string, card: Pick<Card, 'closingDay' | 'dueDay'>): string {
  const month = purchaseDate.slice(0, 7)
  const day = Number(purchaseDate.slice(8, 10))
  const closingMonth = day <= card.closingDay ? month : addMonths(month, 1)
  return card.dueDay > card.closingDay ? closingMonth : addMonths(closingMonth, 1)
}

export interface TxDraft {
  date: string
  description: string
  amount: number
  type: Transaction['type']
  categoryId?: number
  accountId?: number
  toAccountId?: number
  cardId?: number
  paid: boolean
  notes?: string
  installments?: number
  /** Primeira parcela a lançar (compra que já estava em andamento); as anteriores não são criadas */
  firstInstallment?: number
}

/** Divide o total em centavos; a diferença de arredondamento vai na 1ª parcela. */
export function installmentAmounts(total: number, n: number) {
  const each = Math.floor(total / n)
  return { first: total - each * (n - 1), each }
}

/**
 * Cria a transação; compras parceladas viram um lançamento por parcela.
 * No cartão, `date` é a data da compra e cada parcela cai na sua fatura.
 * Em conta (boleto, Pix), `date` é o vencimento da primeira parcela lançada, `paid` vale só
 * para ela, e as seguintes ficam pendentes até serem pagas.
 */
export async function createTransaction(draft: TxDraft) {
  const { installments = 1, firstInstallment = 1, ...base } = draft
  const n = Math.max(1, Math.floor(installments))
  const start = Math.min(n, Math.max(1, Math.floor(firstInstallment)))
  const { first, each } = installmentAmounts(base.amount, n)
  const group = n > 1 ? crypto.randomUUID() : undefined
  const parcel = (no: number) => ({
    amount: no === 1 ? first : each,
    description: n > 1 ? `${base.description} (${no}/${n})` : base.description,
    installmentGroup: group,
    installmentNo: n > 1 ? no : undefined,
    installmentTotal: n > 1 ? n : undefined,
  })
  if (base.type === 'expense' && base.cardId) {
    const card = await db.cards.get(base.cardId)
    if (!card) throw new Error('Cartão não encontrado')
    const firstInvoice = invoiceMonthFor(base.date, card)
    const rows: Omit<Transaction, 'id'>[] = []
    for (let i = start - 1; i < n; i++) {
      rows.push({
        ...base,
        ...parcel(i + 1),
        accountId: undefined,
        date: addMonthsToDate(base.date, i),
        invoiceMonth: addMonths(firstInvoice, i),
        paid: true,
      })
    }
    await db.transactions.bulkAdd(rows as Transaction[])
    return
  }
  if (base.type === 'expense' && n > 1) {
    const rows: Omit<Transaction, 'id'>[] = []
    for (let no = start; no <= n; no++) {
      rows.push({ ...base, ...parcel(no), date: addMonthsToDate(base.date, no - start), paid: no === start && base.paid })
    }
    await db.transactions.bulkAdd(rows as Transaction[])
    return
  }
  await db.transactions.add({ ...base, cardId: base.type === 'transfer' ? undefined : base.cardId } as Transaction)
}

/** Saldo de cada conta: saldo inicial + movimentações pagas até hoje (ou até a data). */
export function accountBalances(accounts: Account[], txs: Transaction[], upToDate?: string) {
  const map = new Map<number, number>()
  for (const a of accounts) map.set(a.id, a.initialBalance)
  for (const t of txs) {
    if (!t.paid) continue
    if (upToDate && t.date > upToDate) continue
    const add = (id: number | undefined, v: number) => {
      if (id != null && map.has(id)) map.set(id, map.get(id)! + v)
    }
    switch (t.type) {
      case 'income':
        add(t.accountId, t.amount)
        break
      case 'expense':
        if (!t.cardId) add(t.accountId, -t.amount)
        break
      case 'transfer':
        add(t.accountId, -t.amount)
        add(t.toAccountId, t.amount)
        break
      case 'invoice_payment':
        add(t.accountId, -t.amount)
        break
    }
  }
  return map
}

export interface InvoiceSummary {
  month: string
  total: number // compras da fatura
  paid: number // pagamentos registrados para essa fatura
  items: Transaction[]
}

export function invoiceFor(cardId: number, month: string, txs: Transaction[]): InvoiceSummary {
  const items = txs.filter((t) => t.cardId === cardId && t.invoiceMonth === month && t.type === 'expense')
  const total = items.reduce((s, t) => s + t.amount, 0)
  const paid = txs
    .filter((t) => t.cardId === cardId && t.invoiceMonth === month && t.type === 'invoice_payment')
    .reduce((s, t) => s + t.amount, 0)
  return { month, total, paid, items: items.sort((a, b) => b.date.localeCompare(a.date)) }
}

/** Limite usado = todas as compras ainda não pagas (faturas futuras incluídas). */
export function cardUsedLimit(cardId: number, txs: Transaction[]) {
  let spent = 0
  for (const t of txs) {
    if (t.cardId !== cardId) continue
    if (t.type === 'expense') spent += t.amount
    if (t.type === 'invoice_payment') spent -= t.amount
  }
  return Math.max(0, spent)
}

const NO_CARDS: ReadonlySet<number> = new Set()

/** Cartões cujos gastos contam no mês de vencimento da fatura (arquivados incluídos, pelo histórico). */
export function invoiceCountedCards(cards: Pick<Card, 'id' | 'countBy'>[]): ReadonlySet<number> {
  return new Set(cards.filter((c) => c.countBy === 'invoice').map((c) => c.id))
}

/** Mês em que a transação entra nos totais: o da data, ou o da fatura nos cartões contados pela fatura. */
export function spendMonth(t: Transaction, byInvoice: ReadonlySet<number> = NO_CARDS): string {
  if (t.type === 'expense' && t.cardId != null && t.invoiceMonth && byInvoice.has(t.cardId)) return t.invoiceMonth
  return t.date.slice(0, 7)
}

/** Receitas e despesas de um mês (despesas no cartão contam pela data da compra/parcela, ou pela fatura). */
export function monthTotals(txs: Transaction[], month: string, byInvoice: ReadonlySet<number> = NO_CARDS) {
  let income = 0
  let expense = 0
  for (const t of txs) {
    if (spendMonth(t, byInvoice) !== month) continue
    if (t.type === 'income') income += t.amount
    else if (t.type === 'expense') expense += t.amount
  }
  return { income, expense, net: income - expense }
}

export function expensesByCategory(txs: Transaction[], month: string, byInvoice: ReadonlySet<number> = NO_CARDS) {
  const map = new Map<number, number>()
  for (const t of txs) {
    if (t.type !== 'expense' || spendMonth(t, byInvoice) !== month) continue
    const k = t.categoryId ?? -1
    map.set(k, (map.get(k) ?? 0) + t.amount)
  }
  return map
}
