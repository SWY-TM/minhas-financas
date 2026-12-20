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
}

/** Cria a transação; compras parceladas no cartão viram N lançamentos. */
export async function createTransaction(draft: TxDraft) {
  const { installments = 1, ...base } = draft
  if (base.type === 'expense' && base.cardId) {
    const card = await db.cards.get(base.cardId)
    if (!card) throw new Error('Cartão não encontrado')
    const n = Math.max(1, Math.floor(installments))
    const group = n > 1 ? crypto.randomUUID() : undefined
    // Divide o valor em centavos; a diferença de arredondamento vai na 1ª parcela.
    const each = Math.floor(base.amount / n)
    const first = base.amount - each * (n - 1)
    const firstInvoice = invoiceMonthFor(base.date, card)
    const rows: Omit<Transaction, 'id'>[] = []
    for (let i = 0; i < n; i++) {
      rows.push({
        ...base,
        accountId: undefined,
        amount: i === 0 ? first : each,
        date: addMonthsToDate(base.date, i),
        invoiceMonth: addMonths(firstInvoice, i),
        paid: true,
        description: n > 1 ? `${base.description} (${i + 1}/${n})` : base.description,
        installmentGroup: group,
        installmentNo: n > 1 ? i + 1 : undefined,
        installmentTotal: n > 1 ? n : undefined,
      })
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

/** Receitas e despesas de um mês (despesas no cartão contam pela data da compra/parcela). */
export function monthTotals(txs: Transaction[], month: string) {
  let income = 0
  let expense = 0
  for (const t of txs) {
    if (!t.date.startsWith(month)) continue
    if (t.type === 'income') income += t.amount
    else if (t.type === 'expense') expense += t.amount
  }
  return { income, expense, net: income - expense }
}

export function expensesByCategory(txs: Transaction[], month: string) {
  const map = new Map<number, number>()
  for (const t of txs) {
    if (t.type !== 'expense' || !t.date.startsWith(month)) continue
    const k = t.categoryId ?? -1
    map.set(k, (map.get(k) ?? 0) + t.amount)
  }
  return map
}
