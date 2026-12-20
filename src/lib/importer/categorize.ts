import { db, type Category, type Transaction } from '../db'
import type { ParsedItem } from './parse'

const strip = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()

// Palavras genéricas de extrato que não identificam o estabelecimento
const NOISE = new Set([
  'COMPRA', 'COMPRAS', 'CARTAO', 'DEB', 'CRED', 'BOLETO', 'DEBITO', 'CREDITO', 'PIX', 'ENVIADO', 'ENVIADA', 'RECEBIDO', 'RECEBIDA',
  'TRANSFERENCIA', 'TRANSF', 'TED', 'DOC', 'PAG', 'PAGTO', 'PAGAMENTO', 'LTDA', 'SA', 'ME', 'EIRELI', 'EPP', 'BR',
  'BRA', 'BRASIL', 'COM', 'DE', 'DA', 'DO', 'DOS', 'DAS', 'E', 'NO', 'NA', 'EM', 'PARC', 'PARCELA', 'INTERNACIONAL',
  'NACIONAL', 'ONLINE', 'APLICACAO', 'VISA', 'MASTERCARD', 'ELO', 'QRCODE', 'QR', 'CODE', 'AUT', 'CP', 'ID',
])

/**
 * Chave do estabelecimento: "IFD*IFOOD COM AGENCIA 02/03" e "IFOOD.COM AGENCIA"
 * viram "IFOOD AGENCIA". Usada para lembrar a categoria escolhida pelo usuário.
 */
export function merchantKey(description: string): string {
  const words = strip(description)
    .replace(/\b\d{1,2}\/\d{1,2}\b/g, ' ') // parcela 02/10
    .replace(/[^A-Z ]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 2 && !NOISE.has(w))
  // Prefixos de adquirentes: "IFD*", "MP*", "PAG*", "EC*"
  while (words.length > 1 && /^(IFD|MP|EC|PG|MERCPAGO|PAYPAL|SUMUP|STONE|CIELO|GETNET|PICPAY)$/.test(words[0])) words.shift()
  return words.slice(0, 3).join(' ')
}

// Palavras-chave -> nome da categoria padrão. A ordem importa: a primeira que casar vence.
const KEYWORDS: [string, RegExp][] = [
  ['Combustível', /POSTO|AUTO ?POSTO|COMBUST|SHELL|IPIRANGA|PETROBRAS|\bBR MANIA|ALE COMB|GASOLINA|ETANOL|DIESEL|RAIZEN/],
  ['Pedágio', /PEDAGIO|SEM ?PARAR|CONECTCAR|VELOE|MOVE ?MAIS|TAGGY|ECOVIAS|ECORODOVIAS|ARTERIS|CCR |AUTOBAN|VIAOESTE|RODOANEL|TRIANGULO DO SOL|ROTA DAS BANDEIRAS/],
  // Taxas, impostos e manutenção do carro (combustível e pedágio têm categoria própria)
  ['Veículo', /OFICINA|MECANICA|AUTO ?CENTER|AUTO ?PECAS|AUTO ?ELETRIC|PNEU|BORRACHARIA|FUNILARIA|LAVA ?(RAPIDO|JATO|CAR)|MARTELINHO|DETRAN|SENATRAN|\bIPVA\b|DPVAT|LICENCIAMENTO|EMPLACAMENTO|RENAVAM|VISTORIA VEIC|MULTAS? (DE )?TRANSITO|DESPACHANTE|AUTOMOTIV|TROCA DE OLEO|LUBRIFICANTE|RETIFICA/],
  ['Academia', /ACADEMIA|SMART ?FIT|BLUE ?FIT|BODYTECH|BIO ?RITMO|CROSS ?FIT|FITNESS|PILATES|\bGYM\b|GYMPASS|WELLHUB|TOTALPASS/],
  // Salão, barbearia e cosméticos; estética de pet e perfumaria de farmácia ficam nas categorias delas
  ['Beleza', /^(?!.*(\bPET|ANIMAL|VETERIN|DROGA|FARMA)).*(\bSALAO\b(?! DE FEST)|BELEZA|\bBEAUTY\b|BARBEAR|\bBARBER|BARBEIRO|CABELEIR|CABELO|\bHAIR\b|MANICURE|\bUNHAS?\b|\bNAILS?\b|ESMALT|ESTETICA|DEPILA|SOBRANCELHA|MAQUIAGEM|COSMETIC|PERFUMARIA|BOTICARIO|\bNATURA\b|\bAVON\b|SEPHORA|MARY KAY|EUDORA|QUEM DISSE BERENICE)/],
  ['Restaurantes', /IFOOD|IFD|RAPPI|RESTAUR|LANCHON|LANCHE|PADARIA|PANIFIC|BURGER|MCDONALD|MC DONALD|BK |SUBWAY|PIZZA|SUSHI|CHURRASC|BAR |BOTECO|CAFE|CAFETERIA|STARBUCKS|OUTBACK|COCO BAMBU|HABIB|SPOLETO|GIRAFFAS|DOCERIA|SORVET|ACAI|CHOPP|ZE DELIVERY|CERVEJARIA|\bZAMP\b/],
  ['Mercado', /SUPERMERC|MERCADO(?! ?LIVRE| ?PAGO)|CARREFOUR|ASSAI|ATACADAO|ATACAD|PAO DE ACUCAR|EXTRA|DIA %|SONDA|ZAFFARI|GUANABARA|BIG BOMPRECO|SAMS CLUB|MAKRO|HORTIFRUTI|SACOLAO|ACOUGUE|EMPORIO|OXXO|MINUTO PA/],
  ['Transporte', /UBER|\b99 ?(APP|POP|TAXI)?\b|CABIFY|TAXI|METRO|CPTM|BILHETE UNICO|SPTRANS|RIOCARD|ESTAPAR|ESTACIONAM|PARK|ZONA AZUL|LOCALIZA|MOVIDA|UNIDAS|LATAM|GOL LINHAS|AZUL LINHAS|CLICKBUS|BUSER|RODOVIARIA/],
  ['Pets', /PETZ|COBASI|PET ?SHOP|PETLOVE|PET CENTER|VETERIN|\bVET\b|AGROPET|CASA DE RACAO|RACAO|BANHO E TOSA|DOGHERO|\bPETS?\b/],
  ['Saúde', /DROGA|FARMA|RAIA|PACHECO|PANVEL|PAGUE MENOS|NISSEI|HOSPITAL|CLINICA|LABORAT|FLEURY|DASA|UNIMED|AMIL|SULAMERICA|BRADESCO SAUDE|HAPVIDA|ODONTO|DENTIST|PSICOL|FISIOTER/],
  ['Assinaturas', /NETFLIX|SPOTIFY|DEEZER|AMAZON ?PRIME|PRIME ?VIDEO|DISNEY|HBO|\bMAX\b|GLOBOPLAY|PARAMOUNT|STAR ?PLUS|YOUTUBE|APPLE\.COM|APPLE COM|ITUNES|GOOGLE ?(ONE|PLAY|STORAGE)|MICROSOFT|XBOX ?GAME ?PASS|PLAYSTATION ?PLUS|CHATGPT|OPENAI|CLAUDE|ANTHROPIC|ICLOUD|DROPBOX|CANVA|ADOBE/],
  // Operadoras e recargas; internet fixa e TV da mesma operadora seguem para Moradia
  ['Celular', /^(?!.*(FIBRA|INTERNET|BANDA LARGA|RESIDENC|\bNET\b|\bTV\b|TIM LIVE)).*(\bCELULAR\b|TELEFONIA MOVEL|RECARGA|\bCLARO\b|(?<!AO )\bVIVO\b|\bTIM\b|\bOI\b)/],
  ['Moradia', /ALUGUEL|CONDOMIN|IPTU|AGUA E (ESGOTO|GAS)|\bSAAE\b|TELEFONICA|TELECOM|ENEL|SABESP|CEMIG|COPEL|LIGHT S|CPFL|COELBA|CELPE|EQUATORIAL|ENERGISA|NEOENERGIA|COMGAS|NATURGY|CEDAE|SANEPAR|COPASA|EMBASA|CLARO|(?<!AO )\bVIVO\b|\bTIM\b|\bOI\b|NET SERV|SKY|INTERNET|LEROY|TELHA ?NORTE|C ?& ?C|CASA ?SHOW|TOK ?STOK|ETNA|CAMICADO|QUINTO ?ANDAR/],
  ['Educação', /ESCOLA|COLEGIO|FACULD|UNIVERSID|CURSO|UDEMY|ALURA|COURSERA|DUOLINGO|LIVRARIA|SARAIVA|ESTANTE VIRTUAL|KINDLE|PAPELARIA|KALUNGA/],
  ['Lazer', /CINEMA|CINEMARK|CINEPOLIS|UCI|INGRESSO|SYMPLA|EVENTIM|TICKET|TEATRO|SHOW|STEAM|PLAYSTATION|NINTENDO|EPIC ?GAMES|PARQUE|CLUBE|HOTEL|POUSADA|AIRBNB|BOOKING|DECOLAR|HURB|VIAGEM|TURISMO/],
  ['Compras', /AMAZON|MARKETPLACE|PERNAMBUCANAS|MERCADO ?LIVRE|MERCADOLIVRE|SHOPEE|SHEIN|ALIEXPRESS|MAGALU|MAGAZINE|AMERICANAS|CASAS BAHIA|PONTO FRIO|SUBMARINO|KABUM|RENNER|RIACHUELO|C ?& ?A\b|MARISA|ZARA|CENTAURO|NETSHOES|DECATHLON|NIKE|ADIDAS|BOTICARIO|NATURA|SEPHORA|O BOTICARIO|SHOPPING/],
  ['Salário', /SALARIO|C\/SAL\b|PROVENTOS|FOLHA ?(DE)? ?PAG|PAGTO SAL|REMUNERA/],
  ['Rendimentos', /RENDIMENTO|RENTAB|REND PAGO|JUROS|DIVIDENDO|JCP|RESGATE/],
]

export type Suggestion = { categoryId?: number; source?: 'aprendida' | 'histórico' | 'palavra-chave' }

/** Monta o classificador com o que o app já sabe: regras aprendidas, histórico e palavras-chave. */
export async function buildCategorizer(): Promise<(desc: string, kind: 'income' | 'expense') => Suggestion> {
  const [rules, categories, txs] = await Promise.all([
    db.categoryRules.toArray(),
    db.categories.toArray(),
    db.transactions.filter((t: Transaction) => t.categoryId != null && (t.type === 'income' || t.type === 'expense')).toArray(),
  ])
  const catById = new Map(categories.map((c) => [c.id, c]))
  const byName = new Map(categories.map((c) => [strip(c.name), c]))
  const learned = new Map(rules.filter((r) => catById.has(r.categoryId)).map((r) => [r.key, r.categoryId]))

  // Histórico: categoria mais usada para cada estabelecimento
  const counts = new Map<string, Map<number, number>>()
  for (const t of txs) {
    const k = merchantKey(t.description)
    if (!k) continue
    const m = counts.get(k) ?? new Map<number, number>()
    m.set(t.categoryId!, (m.get(t.categoryId!) ?? 0) + 1)
    counts.set(k, m)
  }

  const fits = (c: Category | undefined, kind: 'income' | 'expense') => c && c.kind === kind

  return (desc, kind) => {
    const key = merchantKey(desc)
    const l = learned.get(key)
    if (l != null && fits(catById.get(l), kind)) return { categoryId: l, source: 'aprendida' }
    const h = counts.get(key)
    if (h) {
      const best = [...h.entries()].sort((a, b) => b[1] - a[1])[0][0]
      if (fits(catById.get(best), kind)) return { categoryId: best, source: 'histórico' }
    }
    const text = ` ${strip(desc)} `
    for (const [name, re] of KEYWORDS) {
      if (!re.test(text)) continue
      const c = byName.get(strip(name))
      if (fits(c, kind)) return { categoryId: c!.id, source: 'palavra-chave' }
    }
    return {}
  }
}

/** Guarda a escolha do usuário para os próximos extratos. */
export async function learnCategories(pairs: { description: string; categoryId: number }[]) {
  const rows = pairs
    .map((p) => ({ key: merchantKey(p.description), categoryId: p.categoryId }))
    .filter((r) => r.key)
  if (rows.length) await db.categoryRules.bulkPut(rows)
}

// ---------------- interpretação para conta ou cartão ----------------

const INCOME_HINT = /RECEBID|SALARIO|PROVENTO|DEPOSITO|DEP\b|CREDITO EM CONTA|ESTORNO|RENDIMENTO|RENTAB|REND PAGO|RESGATE|TED REC|DOC REC|PIX REC|DEVOLU/
const CARD_CREDIT_HINT = /PAGAMENTO|PAGTO|ESTORNO|CREDITO|DEVOLU|REEMBOLSO|ANUIDADE DIFERENCIADA ESTORNO/

export interface Interpreted extends ParsedItem {
  type: 'income' | 'expense'
  /** Itens que provavelmente não devem ser lançados (pagamento de fatura, estorno) */
  skipReason?: string
}

export function interpret(items: ParsedItem[], target: 'account' | 'card'): Interpreted[] {
  if (target === 'account') {
    return items.map((i) => ({
      ...i,
      type: i.sign === -1 ? 'expense' : i.sign === 1 ? 'income' : INCOME_HINT.test(strip(i.description)) ? 'income' : 'expense',
    }))
  }
  // Fatura: a maioria dos itens são compras. Se a maioria vier negativa (OFX), negativo = compra.
  const neg = items.filter((i) => i.sign === -1).length
  const pos = items.filter((i) => i.sign === 1).length
  const purchaseSign = neg > pos ? -1 : 1
  return items.map((i) => {
    const isCredit = (i.sign !== 0 && i.sign !== purchaseSign) || CARD_CREDIT_HINT.test(strip(i.description))
    return { ...i, type: 'expense', skipReason: isCredit ? 'Pagamento ou estorno' : undefined }
  })
}
