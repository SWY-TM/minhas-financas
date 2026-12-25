import Dexie, { type EntityTable } from 'dexie'

// Valores monetários são sempre guardados em CENTAVOS (inteiros) para evitar
// erros de ponto flutuante. Datas em 'YYYY-MM-DD', meses em 'YYYY-MM'.

export type AccountType = 'corrente' | 'poupanca' | 'carteira' | 'outro'

export interface Account {
  id: number
  name: string
  type: AccountType
  initialBalance: number
  archived?: boolean
}

export interface Card {
  id: number
  name: string
  limit: number
  closingDay: number // dia de fechamento da fatura
  dueDay: number // dia de vencimento
  archived?: boolean
  /** Em que mês os gastos contam nos totais: na data da compra (padrão) ou no mês de vencimento da fatura */
  countBy?: 'purchase' | 'invoice'
}

export type CategoryKind = 'expense' | 'income'

export interface Category {
  id: number
  name: string
  kind: CategoryKind
  color: string
  icon: string
}

export type TxType = 'income' | 'expense' | 'transfer' | 'invoice_payment'

export interface Transaction {
  id: number
  date: string
  description: string
  amount: number // sempre positivo; o tipo define o sinal
  type: TxType
  categoryId?: number
  accountId?: number // origem (ou conta da receita/despesa)
  toAccountId?: number // destino, em transferências
  cardId?: number // despesa no cartão ou pagamento de fatura
  invoiceMonth?: string // 'YYYY-MM' — mês de vencimento da fatura
  paid: boolean
  installmentGroup?: string
  installmentNo?: number
  installmentTotal?: number
  recurrenceId?: number // gerado a partir de uma recorrência
  notes?: string
}

export type Frequency = 'weekly' | 'monthly' | 'yearly'

export interface Recurrence {
  id: number
  description: string
  amount: number
  type: 'income' | 'expense'
  categoryId?: number
  accountId?: number
  cardId?: number
  frequency: Frequency
  startDate: string // data da 1ª ocorrência; o dia do mês vem daqui
  endDate?: string // opcional: última data possível
  autoConfirm: boolean // marca como pago/recebido automaticamente na data
  active: boolean
  generated: number // quantas ocorrências já viraram lançamentos
  notes?: string
}

/** Categoria aprendida para um estabelecimento (chave normalizada da descrição). */
export interface CategoryRule {
  key: string
  categoryId: number
}

export interface Budget {
  categoryId: number // um limite mensal por categoria
  amount: number
}

export const db = new Dexie('app-finance') as Dexie & {
  accounts: EntityTable<Account, 'id'>
  cards: EntityTable<Card, 'id'>
  categories: EntityTable<Category, 'id'>
  transactions: EntityTable<Transaction, 'id'>
  budgets: EntityTable<Budget, 'categoryId'>
  recurrences: EntityTable<Recurrence, 'id'>
  categoryRules: EntityTable<CategoryRule, 'key'>
}

db.version(1).stores({
  accounts: '++id, name',
  cards: '++id, name',
  categories: '++id, kind, name',
  transactions:
    '++id, date, type, categoryId, accountId, cardId, invoiceMonth, installmentGroup',
  budgets: 'categoryId',
})

db.version(2).stores({
  transactions:
    '++id, date, type, categoryId, accountId, cardId, invoiceMonth, installmentGroup, recurrenceId',
  recurrences: '++id',
})

// v3: regras de categoria aprendidas + categorias Combustível e Pedágio
const NEW_IN_V3: Omit<Category, 'id'>[] = [
  { name: 'Combustível', kind: 'expense', color: '#f2a600', icon: '⛽' },
  { name: 'Pedágio', kind: 'expense', color: '#f2a600', icon: '🛣️' },
]

db.version(3)
  .stores({ categoryRules: 'key' })
  .upgrade(async (tx) => {
    const cats = tx.table<Category, number>('categories')
    const names = new Set((await cats.toArray()).map((c) => c.name.toLowerCase()))
    for (const c of NEW_IN_V3) if (!names.has(c.name.toLowerCase())) await cats.add(c as Category)
  })

const NEW_IN_V4: Omit<Category, 'id'>[] = [
  { name: 'Pets', kind: 'expense', color: '#ee7fac', icon: '🐱' },
]

db.version(4)
  .stores({})
  .upgrade(async (tx) => {
    const cats = tx.table<Category, number>('categories')
    const names = new Set((await cats.toArray()).map((c) => c.name.toLowerCase()))
    for (const c of NEW_IN_V4) if (!names.has(c.name.toLowerCase())) await cats.add(c as Category)
  })

const VEICULO: Omit<Category, 'id'> = { name: 'Veículo', kind: 'expense', color: '#f2a600', icon: '🚙' }
const ACADEMIA: Omit<Category, 'id'> = { name: 'Academia', kind: 'expense', color: '#ee7fac', icon: '🏋️' }

db.version(5)
  .stores({})
  .upgrade(async (tx) => {
    const cats = tx.table<Category, number>('categories')
    const names = new Set((await cats.toArray()).map((c) => c.name.toLowerCase()))
    for (const c of [VEICULO, ACADEMIA]) if (!names.has(c.name.toLowerCase())) await cats.add(c as Category)
  })

const CELULAR: Omit<Category, 'id'> = { name: 'Celular', kind: 'expense', color: '#00b894', icon: '📱' }

db.version(6)
  .stores({})
  .upgrade(async (tx) => {
    const cats = tx.table<Category, number>('categories')
    const names = new Set((await cats.toArray()).map((c) => c.name.toLowerCase()))
    if (!names.has('celular')) await cats.add(CELULAR as Category)
  })

const BELEZA: Omit<Category, 'id'> = { name: 'Beleza', kind: 'expense', color: '#ec4647', icon: '💅' }

db.version(7)
  .stores({})
  .upgrade(async (tx) => {
    const cats = tx.table<Category, number>('categories')
    const names = new Set((await cats.toArray()).map((c) => c.name.toLowerCase()))
    if (!names.has('beleza')) await cats.add(BELEZA as Category)
  })

const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Moradia', kind: 'expense', color: '#257de0', icon: '🏠' },
  { name: 'Mercado', kind: 'expense', color: '#f47230', icon: '🛒' },
  { name: 'Restaurantes', kind: 'expense', color: '#00b894', icon: '🍽️' },
  { name: 'Transporte', kind: 'expense', color: '#f2a600', icon: '🚗' },
  ...NEW_IN_V3,
  VEICULO,
  { name: 'Saúde', kind: 'expense', color: '#ee7fac', icon: '💊' },
  ACADEMIA,
  BELEZA,
  { name: 'Educação', kind: 'expense', color: '#008a17', icon: '📚' },
  { name: 'Lazer', kind: 'expense', color: '#6a4ce2', icon: '🎉' },
  { name: 'Assinaturas', kind: 'expense', color: '#ec4647', icon: '📺' },
  CELULAR,
  ...NEW_IN_V4,
  { name: 'Compras', kind: 'expense', color: '#257de0', icon: '🛍️' },
  { name: 'Outros', kind: 'expense', color: '#666666', icon: '📦' },
  { name: 'Salário', kind: 'income', color: '#008a17', icon: '💰' },
  { name: 'Freelance', kind: 'income', color: '#00b894', icon: '💻' },
  { name: 'Rendimentos', kind: 'income', color: '#257de0', icon: '📈' },
  { name: 'Outras receitas', kind: 'income', color: '#666666', icon: '➕' },
]

db.on('populate', async () => {
  await db.categories.bulkAdd(DEFAULT_CATEGORIES as Category[])
  await db.accounts.add({ name: 'Conta corrente', type: 'corrente', initialBalance: 0 } as Account)
  await db.accounts.add({ name: 'Carteira', type: 'carteira', initialBalance: 0 } as Account)
})

// ---------- Backup ----------

export interface BackupFile {
  app: 'app-finance'
  version: 1 | 2
  exportedAt: string
  accounts: Account[]
  cards: Card[]
  categories: Category[]
  transactions: Transaction[]
  budgets: Budget[]
  recurrences?: Recurrence[] // a partir da versão 2
  categoryRules?: CategoryRule[]
}

export async function exportBackup(): Promise<BackupFile> {
  return {
    app: 'app-finance',
    version: 2,
    exportedAt: new Date().toISOString(),
    accounts: await db.accounts.toArray(),
    cards: await db.cards.toArray(),
    categories: await db.categories.toArray(),
    transactions: await db.transactions.toArray(),
    budgets: await db.budgets.toArray(),
    recurrences: await db.recurrences.toArray(),
    categoryRules: await db.categoryRules.toArray(),
  }
}

export async function importBackup(data: BackupFile) {
  if (data?.app !== 'app-finance' || !Array.isArray(data.transactions)) {
    throw new Error('Arquivo de backup inválido.')
  }
  const tables = [db.accounts, db.cards, db.categories, db.transactions, db.budgets, db.recurrences, db.categoryRules]
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()))
    await db.accounts.bulkAdd(data.accounts)
    await db.cards.bulkAdd(data.cards)
    await db.categories.bulkAdd(data.categories)
    await db.transactions.bulkAdd(data.transactions)
    await db.budgets.bulkAdd(data.budgets)
    await db.recurrences.bulkAdd(data.recurrences ?? [])
    await db.categoryRules.bulkAdd(data.categoryRules ?? [])
  })
}
