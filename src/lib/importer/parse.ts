// Identifica lançamentos (data, descrição, valor) em extratos e faturas.
// Funções puras: recebem texto, devolvem itens. Valores em centavos.

import { addDays, today } from '../format'

export interface ParsedItem {
  date: string // YYYY-MM-DD
  description: string
  amount: number // centavos, sempre positivo
  /** -1 = saída/débito, 1 = entrada/crédito, 0 = o extrato não indica */
  sign: -1 | 0 | 1
  /** O favorecido é o próprio titular do extrato: transferência, não gasto */
  ownTransfer?: boolean
}

export type SourceFormat = 'ofx' | 'csv' | 'text'

export function detectFormat(text: string, filename = ''): SourceFormat {
  const n = filename.toLowerCase()
  if (n.endsWith('.ofx') || /<OFX>|<STMTTRN>/i.test(text)) return 'ofx'
  if (n.endsWith('.csv') || n.endsWith('.tsv')) return 'csv'
  return 'text'
}

export function parseAny(text: string, filename = ''): ParsedItem[] {
  const fmt = detectFormat(text, filename)
  if (fmt === 'ofx') return parseOFX(text)
  if (fmt === 'csv') {
    const items = parseCSV(text)
    return items.length ? items : parseText(text.replace(/[;,\t]/g, '   '))
  }
  const blocks = parseLedger(text)
  return blocks.length ? blocks : parseText(text)
}

// ---------------- valores e datas ----------------

const MONTHS: Record<string, number> = {
  JAN: 1, FEV: 2, FEB: 2, MAR: 3, ABR: 4, APR: 4, MAI: 5, MAY: 5, JUN: 6,
  JUL: 7, AGO: 8, AUG: 8, SET: 9, SEP: 9, OUT: 10, OCT: 10, NOV: 11, DEZ: 12, DEC: 12,
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Monta a data; sem ano, usa o ano que não deixa a data no futuro. */
function makeDate(d: number, m: number, y?: number): string | null {
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null
  if (y != null && y < 100) y += 2000
  if (y == null) {
    const t = today()
    y = Number(t.slice(0, 4))
    if (`${y}-${pad(m)}-${pad(d)}` > addDays(t, 7)) y -= 1
  }
  const dt = new Date(y, m - 1, d)
  if (dt.getMonth() !== m - 1) return null // ex.: 31/02
  return `${y}-${pad(m)}-${pad(d)}`
}

/** "1.234,56" / "-1234,56" / "1,234.56" / "1234.56" -> centavos (com sinal) */
export function parseAmount(raw: string): number | null {
  let s = raw.replace(/R\$|\s/gi, '')
  let neg = false
  if (/^-|-$|^\(.*\)$/.test(s)) neg = true
  s = s.replace(/[-()+]/g, '')
  if (!/\d/.test(s)) return null
  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.')
  else if (lastDot > lastComma && lastComma >= 0) s = s.replace(/,/g, '')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '') // "1.234" = mil e pouco
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return Math.round(n * 100) * (neg ? -1 : 1)
}

// ---------------- texto (PDF / OCR) ----------------

// Valor monetário brasileiro: 1.234,56 com sinal opcional antes/depois e D/C no fim
// (não pode vir colado a outro número ou barra, para não juntar "03/10 199,90")
const MONEY = /(?<![\d/.,])(-\s?)?(?:R\$\s?)?(-\s?)?\d{1,3}(?:\.\d{3})*,\d{2}(?![\d])(\s?-)?(?:\s?([DC])\b)?/g
const DATE_NUM = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?!\d)/
const DATE_TXT = /^(\d{1,2})\s*(?:de\s+)?(jan|fev|feb|mar|abr|apr|mai|may|jun|jul|ago|aug|set|sep|out|oct|nov|dez|dec)[a-zç]*\.?(?:\s*(?:de\s+)?(\d{4}))?\b/i
// Linhas que não são lançamentos
const SKIP = /\bSALDO\b|S\s?A\s?L\s?D\s?O|\bTOTAL\b|LIMITE (DISPON|TOTAL)|PAGAMENTO M[IÍ]NIMO|VENCIMENTO|FATURA ANTERIOR/i

function matchDate(line: string): { date: string; rest: string } | null {
  let m = line.match(DATE_NUM)
  if (m) {
    const date = makeDate(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined)
    if (date) return { date, rest: line.slice(m[0].length) }
  }
  m = line.match(DATE_TXT)
  if (m) {
    const date = makeDate(Number(m[1]), MONTHS[m[2].toUpperCase().slice(0, 3)], m[3] ? Number(m[3]) : undefined)
    if (date) return { date, rest: line.slice(m[0].length) }
  }
  return null
}

export function parseText(text: string): ParsedItem[] {
  const items: ParsedItem[] = []
  let lastDate: string | null = null
  let linesSinceDate = 99
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim()
    linesSinceDate++
    if (!line) continue
    const dm = matchDate(line)
    if (dm) { lastDate = dm.date; linesSinceDate = 0 }
    if (SKIP.test(line)) continue
    // Alguns extratos mostram a data só no 1º lançamento do dia
    const date = dm?.date ?? (linesSinceDate <= 6 ? lastDate : null)
    if (!date) continue
    const body = dm ? dm.rest : line

    const money = [...body.matchAll(MONEY)]
    if (!money.length) continue
    // Com duas ou mais colunas de valor (valor + saldo), a primeira é o lançamento
    const first = money[0]
    const description = body
      .slice(0, first.index)
      .replace(/\s{2,}/g, ' ')
      // tira sobras de OCR e separadores nas pontas: aspas, pontos, travessões, barras
      .replace(/^[^\p{L}\p{N}*]+|[\s\-–—|:.,"']+$/gu, '')
      .trim()
    if (description.length < 2 || !/[a-zA-Z]/.test(description)) continue
    const cents = parseAmount(first[0].replace(/\s?[DC]$/, ''))
    if (!cents) continue
    let sign: -1 | 0 | 1 = 0
    if (cents < 0 || first[4] === 'D') sign = -1
    else if (first[4] === 'C') sign = 1
    items.push({ date, description, amount: Math.abs(cents), sign })
  }
  return items
}

// ---------------- extrato em blocos (Bradesco) ----------------

// Cabeçalho "Data | Histórico | Docto. | Crédito | Débito | Saldo"
const LEDGER_HEADER = /^Data\s+Hist[oó]rico\s+Docto\.?\s+Cr[eé]dito.*D[eé]bito.*Saldo/i
// [data] [histórico] documento valor saldo
const LEDGER_ROW = /^(?:(\d{2}\/\d{2}\/\d{4})\s+)?(?:(.*?)\s+)?(\d{4,})\s+(-?\d[\d.]*,\d{2})\s+(-?\s?\d[\d.]*,\d{2})$/
const LEDGER_PAGE_TOP = /^(Bradesco (Celular|Internet Banking|Net Empresa)|Data: |Nome: |Extrato de: )/i

/**
 * Extrato em que cada lançamento ocupa até 3 linhas:
 *   PIX QR CODE DINAMICO            <- histórico
 *   05/12/2026  0001234  10,00  990,00   <- [data] documento, valor, saldo
 *   DES: PADARIA EXEMPLO 04/12      <- favorecido e data real da compra
 * O sinal vem da variação do saldo, porque o texto não diz de que coluna é o valor.
 */
export function parseLedger(text: string): ParsedItem[] {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  if (!lines.some((l) => LEDGER_HEADER.test(l))) return []
  const holder = lines.find((l) => /^Nome: /i.test(l))?.slice(6).trim().toUpperCase() ?? ''

  interface Row { date: string; title: string; details: string[]; amount: number; balance: number }
  const rows: Row[] = []
  let pending: string[] = [] // linhas sem valor desde o último lançamento
  let date: string | null = null
  let totals: { credit: number; debit: number } | null = null
  let inTable = false

  const closeDetails = () => { rows[rows.length - 1]?.details.push(...pending); pending = [] }
  for (const line of lines) {
    if (LEDGER_HEADER.test(line)) { inTable = true; continue }
    if (!inTable || LEDGER_PAGE_TOP.test(line)) continue
    const total = line.match(/^Total\s+(-?[\d.]+,\d{2})\s+(-?[\d.]+,\d{2})\s/i)
    if (total) {
      closeDetails()
      totals ??= { credit: Math.abs(parseAmount(total[1])!), debit: Math.abs(parseAmount(total[2])!) }
      inTable = false
      continue
    }
    const m = line.match(LEDGER_ROW)
    if (!m) { pending.push(line); continue }
    if (m[1]) date = matchDate(m[1])?.date ?? date
    // Sem histórico na própria linha, ele é a última linha pendente; as anteriores são do lançamento de cima
    const title = m[2] ?? pending.pop() ?? ''
    closeDetails()
    const amount = Math.abs(parseAmount(m[4]) ?? 0)
    if (date && amount) rows.push({ date, title, details: [], amount, balance: parseAmount(m[5]) ?? 0 })
  }
  closeDetails()

  const signs = rows.map((r, i): -1 | 0 | 1 => {
    const delta = i ? r.balance - rows[i - 1].balance : 0
    return delta === r.amount ? 1 : delta === -r.amount ? -1 : 0
  })
  // O 1º lançamento não tem saldo anterior: descobre pelo total de créditos e débitos
  if (totals && signs[0] === 0) {
    const sum = (s: number) => rows.reduce((t, r, i) => t + (signs[i] === s ? r.amount : 0), 0)
    if (sum(1) + rows[0].amount === totals.credit && sum(-1) === totals.debit) signs[0] = 1
    else if (sum(-1) + rows[0].amount === totals.debit && sum(1) === totals.credit) signs[0] = -1
  }

  return rows.map((r, i) => {
    const detail = r.details.join(' ')
    const payee = detail.match(/^DES(?:T)?[:.]\s*(.+?)(?:\s+(\d{2})\/(\d{2}))?$/i)
    let description = r.title
    if (payee) description = payee[1]
    else if (/COBRANCA/i.test(r.title) && detail) description = detail
    else if (detail && !/^BCO:/i.test(detail)) description = `${r.title} - ${detail}`

    // Compra no fim de semana é lançada na segunda: usa a data real, se for pouco antes
    let when = r.date
    if (payee?.[2]) {
      const year = Number(r.date.slice(0, 4))
      for (const y of [year, year - 1]) {
        const real = makeDate(Number(payee[2]), Number(payee[3]), y)
        if (real && real <= r.date && real >= addDays(r.date, -10)) { when = real; break }
      }
    }
    const name = payee?.[1].toUpperCase() ?? ''
    const ownTransfer = name.length >= 10 && name.includes(' ') && holder.startsWith(name)
    return { date: when, description: description || 'Sem descrição', amount: r.amount, sign: signs[i], ...(ownTransfer && { ownTransfer }) }
  })
}

// ---------------- OFX ----------------

export function parseOFX(text: string): ParsedItem[] {
  const items: ParsedItem[] = []
  const tag = (block: string, name: string) =>
    block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i'))?.[1]?.trim()
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    const dt = tag(block, 'DTPOSTED')
    const amt = tag(block, 'TRNAMT')
    if (!dt || !amt) continue
    const date = makeDate(Number(dt.slice(6, 8)), Number(dt.slice(4, 6)), Number(dt.slice(0, 4)))
    const cents = Math.round(Number(amt.replace(',', '.')) * 100)
    if (!date || !Number.isFinite(cents) || cents === 0) continue
    const description = [tag(block, 'NAME'), tag(block, 'MEMO')].filter(Boolean).join(' - ') || 'Sem descrição'
    items.push({ date, description, amount: Math.abs(cents), sign: cents < 0 ? -1 : 1 })
  }
  return items
}

// ---------------- CSV ----------------

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (q && line[i + 1] === '"') { cur += '"'; i++ } else q = !q
    } else if (ch === sep && !q) { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

function parseDateCell(s: string): string | null {
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return makeDate(Number(iso[3]), Number(iso[2]), Number(iso[1]))
  return matchDate(s)?.date ?? null
}

export function parseCSV(text: string): ParsedItem[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const sample = lines.slice(0, 10).join('\n')
  const sep = [';', '\t', ','].sort((a, b) => sample.split(b).length - sample.split(a).length)[0]
  const rows = lines.map((l) => splitCsvLine(l, sep))

  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  const headerIdx = rows.findIndex((r) => r.some((c) => /^data|^date/.test(norm(c))) && r.some((c) => /valor|quantia|amount|debito|credito/.test(norm(c))))
  if (headerIdx < 0) return []
  const header = rows[headerIdx].map(norm)
  const col = (re: RegExp) => header.findIndex((h) => re.test(h))
  const cDate = col(/^data|^date/)
  const cDesc = col(/descri|hist|lanc|estabelec|title|memo|detalhe/)
  const cValue = col(/^valor|quantia|amount/)
  const cDebit = col(/debito|saida/)
  const cCredit = col(/credito|entrada/)

  const items: ParsedItem[] = []
  for (const r of rows.slice(headerIdx + 1)) {
    const date = parseDateCell(r[cDate] ?? '')
    if (!date) continue
    let cents: number | null = null
    if (cValue >= 0) cents = parseAmount(r[cValue] ?? '')
    else {
      const d = cDebit >= 0 ? parseAmount(r[cDebit] ?? '') : null
      const c = cCredit >= 0 ? parseAmount(r[cCredit] ?? '') : null
      if (d) cents = -Math.abs(d)
      else if (c) cents = Math.abs(c)
    }
    if (!cents) continue
    const description = (cDesc >= 0 ? r[cDesc] : r.filter((_, i) => i !== cDate && i !== cValue).join(' ')) || 'Sem descrição'
    items.push({ date, description, amount: Math.abs(cents), sign: cents < 0 ? -1 : 1 })
  }
  return items
}
