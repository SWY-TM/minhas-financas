import { db, type Transaction } from '../db'
import { addDays } from '../format'
import { merchantKey } from './categorize'

/** Uma linha do extrato, com o valor já em centavos e o tipo interpretado. */
export interface StatementLine {
  id: number
  date: string
  description: string
  amount: number
  type: 'income' | 'expense'
  skipReason?: string
}

export interface Pair {
  line: StatementLine
  tx: Transaction
}

export interface ReconcileResult {
  /** Período coberto pelo extrato (datas da primeira e da última linha) */
  from: string
  to: string
  matched: Pair[]
  /** Mesmo estabelecimento e data próxima, mas valor diferente */
  amountDiff: Pair[]
  /** No extrato e não no app */
  missing: StatementLine[]
  /** No app (no período ou na fatura) e não no extrato */
  onlyInApp: Transaction[]
  /** Linhas que não entram na conferência (pagamento da fatura anterior, estorno) */
  ignored: StatementLine[]
  statementTotal: number
  appTotal: number
}

export type Target = { kind: 'account'; id: number } | { kind: 'card'; id: number; invoiceMonth: string }

/** Dias de folga entre a data do extrato e a do lançamento (compensação, fim de semana). */
const ACCOUNT_SLACK = 4
const DIFF_SLACK = 3

const dayNum = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000
const daysApart = (a: string, b: string) => Math.abs(dayNum(a) - dayNum(b))

/** Valor com sinal como ele aparece na conta: saída negativa, entrada positiva. */
function signedForAccount(t: Transaction, accountId: number): number | null {
  switch (t.type) {
    case 'income':
      return t.accountId === accountId ? t.amount : null
    case 'expense':
      return t.accountId === accountId && !t.cardId ? -t.amount : null
    case 'invoice_payment':
      return t.accountId === accountId ? -t.amount : null
    case 'transfer':
      if (t.accountId === accountId) return -t.amount
      if (t.toAccountId === accountId) return t.amount
      return null
  }
}

const signedLine = (l: StatementLine) => (l.type === 'income' ? l.amount : -l.amount)

/** Palavras do estabelecimento em comum: "SUPERMERCADO ASSAI" e "Assaí" compartilham ASSAI. */
function similar(a: string, b: string) {
  const ka = merchantKey(a).split(' ').filter((w) => w.length >= 3)
  const kb = new Set(merchantKey(b).split(' ').filter((w) => w.length >= 3))
  return ka.some((w) => kb.has(w))
}

/**
 * Confere as linhas do extrato com os lançamentos do app.
 * Casa primeiro por valor exato (e data próxima, na conta); depois procura
 * o mesmo estabelecimento com valor diferente. O resto sobra dos dois lados.
 */
export async function reconcile(lines: StatementLine[], target: Target): Promise<ReconcileResult> {
  const considered = lines.filter((l) => !l.skipReason)
  const ignored = lines.filter((l) => l.skipReason)
  const dates = considered.map((l) => l.date).sort()
  const from = dates[0] ?? ''
  const to = dates[dates.length - 1] ?? ''

  // Lançamentos do app que podem aparecer neste extrato, com o valor com sinal
  let entries: { tx: Transaction; signed: number; inPeriod: boolean }[]
  if (target.kind === 'card') {
    const txs = await db.transactions
      .where('invoiceMonth').equals(target.invoiceMonth)
      .filter((t) => t.cardId === target.id && t.type === 'expense')
      .toArray()
    entries = txs.map((tx) => ({ tx, signed: -tx.amount, inPeriod: true }))
  } else {
    const txs = from
      ? await db.transactions.where('date').between(addDays(from, -ACCOUNT_SLACK), addDays(to, ACCOUNT_SLACK), true, true).toArray()
      : []
    entries = []
    for (const tx of txs) {
      const signed = signedForAccount(tx, target.id)
      if (signed != null) entries.push({ tx, signed, inPeriod: tx.date >= from && tx.date <= to })
    }
  }

  const slack = target.kind === 'card' ? Infinity : ACCOUNT_SLACK
  const usedLine = new Set<number>()
  const usedTx = new Set<number>()

  // 1) Valor exato. Entre vários candidatos, prefere o mesmo estabelecimento e a data mais próxima.
  const candidates: { line: StatementLine; e: (typeof entries)[number]; score: number }[] = []
  for (const line of considered) {
    const s = signedLine(line)
    for (const e of entries) {
      if (e.signed !== s) continue
      const gap = daysApart(line.date, e.tx.date)
      if (gap > slack) continue
      candidates.push({ line, e, score: Math.min(gap, 60) - (similar(line.description, e.tx.description) ? 100 : 0) })
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  const matched: Pair[] = []
  for (const c of candidates) {
    if (usedLine.has(c.line.id) || usedTx.has(c.e.tx.id)) continue
    usedLine.add(c.line.id)
    usedTx.add(c.e.tx.id)
    matched.push({ line: c.line, tx: c.e.tx })
  }

  // 2) Mesmo estabelecimento, mesmo sentido e data próxima, mas valor diferente
  const amountDiff: Pair[] = []
  for (const line of considered) {
    if (usedLine.has(line.id)) continue
    const s = signedLine(line)
    const best = entries
      .filter((e) => !usedTx.has(e.tx.id) && Math.sign(e.signed) === Math.sign(s))
      .filter((e) => daysApart(line.date, e.tx.date) <= DIFF_SLACK && similar(line.description, e.tx.description))
      .sort((a, b) => Math.abs(a.signed - s) - Math.abs(b.signed - s))[0]
    if (!best) continue
    usedLine.add(line.id)
    usedTx.add(best.tx.id)
    amountDiff.push({ line, tx: best.tx })
  }

  const missing = considered.filter((l) => !usedLine.has(l.id))
  // Fora do período só conta o que casou; o que sobra de fora é de outro extrato.
  const onlyInApp = entries.filter((e) => e.inPeriod && !usedTx.has(e.tx.id)).map((e) => e.tx)

  const byDate = <T,>(get: (x: T) => string) => (a: T, b: T) => get(a).localeCompare(get(b))
  matched.sort(byDate((p) => p.line.date))
  amountDiff.sort(byDate((p) => p.line.date))
  missing.sort(byDate((l) => l.date))
  onlyInApp.sort(byDate((t) => t.date))

  return {
    from,
    to,
    matched,
    amountDiff,
    missing,
    onlyInApp,
    ignored,
    statementTotal: considered.reduce((s, l) => s + signedLine(l), 0),
    appTotal: entries.filter((e) => e.inPeriod || usedTx.has(e.tx.id)).reduce((s, e) => s + e.signed, 0),
  }
}

/** Parece pagamento de fatura de cartão saindo da conta: deve ser registrado em Cartões → Pagar fatura. */
export const looksLikeInvoicePayment = (desc: string) =>
  /FATURA|PAGTO CARTAO|PAG CARTAO|PAGAMENTO CARTAO|CARTAO DE CREDITO/.test(desc.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase())
