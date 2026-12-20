import { db, type Frequency, type Recurrence, type Transaction } from './db'
import { invoiceMonthFor } from './finance'
import { addDays, addMonths, addMonthsToDate, currentMonth, today } from './format'

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  weekly: 'Semanal',
  monthly: 'Mensal',
  yearly: 'Anual',
}

/** Data da i-ésima ocorrência (i = 0 é a data inicial). */
export function occurrenceDate(r: Pick<Recurrence, 'startDate' | 'frequency'>, i: number): string {
  switch (r.frequency) {
    case 'weekly':
      return addDays(r.startDate, 7 * i)
    case 'yearly':
      return addMonthsToDate(r.startDate, 12 * i)
    default:
      return addMonthsToDate(r.startDate, i)
  }
}

/** Próxima ocorrência a partir de hoje (inclusive), ou undefined se já terminou. */
export function nextOccurrence(r: Recurrence): string | undefined {
  const t = today()
  for (let i = 0; i < 5000; i++) {
    const d = occurrenceDate(r, i)
    if (r.endDate && d > r.endDate) return undefined
    if (d >= t) return d
  }
}

/**
 * Lançamentos são criados com antecedência até o fim do mês seguinte, para que
 * as contas futuras já apareçam como pendentes e entrem nas previsões.
 */
const horizon = () => `${addMonths(currentMonth(), 1)}-31`

/**
 * Transforma ocorrências de recorrências ativas em lançamentos. Seguro para
 * rodar várias vezes: cada recorrência guarda quantas ocorrências já gerou, e
 * tudo acontece numa transação, então execuções simultâneas não duplicam nada.
 */
export async function generateRecurrences() {
  const limit = horizon()
  const t = today()
  await db.transaction('rw', db.recurrences, db.transactions, db.cards, async () => {
    const recs = await db.recurrences.toArray()
    for (const r of recs) {
      if (!r.active) continue
      const card = r.cardId ? await db.cards.get(r.cardId) : undefined
      if (r.cardId && !card) continue
      const rows: Omit<Transaction, 'id'>[] = []
      let i = r.generated
      for (; i < r.generated + 2000; i++) {
        const date = occurrenceDate(r, i)
        if (date > limit || (r.endDate && date > r.endDate)) break
        rows.push({
          date,
          description: r.description,
          amount: r.amount,
          type: r.type,
          categoryId: r.categoryId,
          accountId: card ? undefined : r.accountId,
          cardId: card ? card.id : undefined,
          invoiceMonth: card ? invoiceMonthFor(date, card) : undefined,
          paid: card ? true : r.autoConfirm && date <= t,
          recurrenceId: r.id,
          notes: r.notes,
        })
      }
      if (rows.length) {
        await db.transactions.bulkAdd(rows as Transaction[])
        await db.recurrences.update(r.id, { generated: i })
      }
      if (r.autoConfirm && !card) {
        await db.transactions
          .where('recurrenceId').equals(r.id)
          .filter((x) => !x.paid && x.date <= t)
          .modify({ paid: true })
      }
    }
  })
}

/** Remove ocorrências futuras ainda não efetivadas (as de cartão contam como futuras pela data). */
async function deleteFutureOccurrences(id: number) {
  const t = today()
  await db.transactions
    .where('recurrenceId').equals(id)
    .filter((x) => x.date > t && (!x.paid || !!x.cardId))
    .delete()
}

export type RecurrenceDraft = Omit<Recurrence, 'id' | 'generated'>

/**
 * Cria ou altera uma recorrência. Alterações valem a partir de amanhã:
 * lançamentos passados (e os de hoje) ficam como estão.
 */
export async function saveRecurrence(draft: RecurrenceDraft, id?: number) {
  if (id == null) {
    await db.recurrences.add({ ...draft, generated: 0 } as Recurrence)
  } else {
    await db.transaction('rw', db.recurrences, db.transactions, async () => {
      await deleteFutureOccurrences(id)
      const t = today()
      let i = 0
      while (i < 5000 && occurrenceDate(draft, i) <= t) i++
      await db.recurrences.update(id, { ...draft, generated: i })
    })
  }
  await generateRecurrences()
}

export async function deleteRecurrence(id: number) {
  await db.transaction('rw', db.recurrences, db.transactions, async () => {
    await deleteFutureOccurrences(id)
    // Lançamentos passados continuam no histórico, só perdem o vínculo.
    await db.transactions.where('recurrenceId').equals(id).modify({ recurrenceId: undefined })
    await db.recurrences.delete(id)
  })
}
