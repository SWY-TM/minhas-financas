const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

/** Centavos -> "R$ 1.234,56" */
export const money = (cents: number) => brl.format(cents / 100)

/** "1.234,56" | "1234.56" | "12" -> centavos. Retorna NaN se inválido. */
export function parseMoney(input: string): number {
  let s = input.trim().replace(/[R$\s]/g, '')
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

/** Centavos -> "1234,56" para preencher inputs */
export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const currentMonth = () => today().slice(0, 7)

/** 'YYYY-MM' + n meses */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' + n meses, ajustando o dia ao fim do mês se preciso */
export function addMonthsToDate(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const target = addMonths(`${y}-${String(m).padStart(2, '0')}`, n)
  const [ty, tm] = target.split('-').map(Number)
  const lastDay = new Date(ty, tm, 0).getDate()
  return `${target}-${String(Math.min(d, lastDay)).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' + n dias */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
const monthShortFmt = new Intl.DateTimeFormat('pt-BR', { month: 'short' })

export function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number)
  const s = monthFmt.format(new Date(y, m - 1, 1))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function monthShort(month: string) {
  const [y, m] = month.split('-').map(Number)
  return monthShortFmt.format(new Date(y, m - 1, 1)).replace('.', '')
}

/** 'YYYY-MM-DD' -> 'DD/MM/AA' */
export function shortDate(date: string) {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(2, 4)}`
}

export function dateLabel(date: string) {
  const [y, m, d] = date.split('-')
  return `${d}/${m}/${y}`
}
