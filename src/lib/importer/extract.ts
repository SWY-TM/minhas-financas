// Extração de texto de PDF e imagens, 100% no navegador.
// As bibliotecas são carregadas sob demanda para não pesar na abertura do app.

export type Progress = (msg: string, pct?: number) => void

export interface ExtractOptions {
  onProgress?: Progress
  /** Chamado quando o PDF tem senha (muitos bancos usam o CPF). */
  askPassword?: (wrong: boolean) => string | null
}

export async function extractText(file: File, opts: ExtractOptions = {}): Promise<string> {
  const name = file.name.toLowerCase()
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return extractPdf(file, opts)
  if (file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif)$/.test(name)) {
    return ocrImages([file], opts.onProgress)
  }
  // CSV, OFX, TXT: texto puro. Tenta UTF-8 e cai para Latin-1 (comum em bancos).
  const buf = await file.arrayBuffer()
  const utf8 = new TextDecoder('utf-8').decode(buf)
  return utf8.includes('�') ? new TextDecoder('windows-1252').decode(buf) : utf8
}

async function extractPdf(file: File, { onProgress, askPassword }: ExtractOptions): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

  onProgress?.('Abrindo PDF…')
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  task.onPassword = (update: (pw: string) => void, reason: number) => {
    const pw = askPassword?.(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD)
    if (pw == null) task.destroy()
    else update(pw)
  }
  let doc
  try {
    doc = await task.promise
  } catch (e) {
    if ((e as Error)?.name === 'PasswordException') throw new Error('PDF protegido por senha: importação cancelada.')
    throw e
  }

  const pages: string[] = []
  for (let p = 1; p <= doc.numPages; p++) {
    onProgress?.(`Lendo página ${p} de ${doc.numPages}…`, p / doc.numPages)
    const page = await doc.getPage(p)
    const content = await page.getTextContent()
    pages.push(itemsToLines(content.items as PdfItem[]))
  }
  const text = pages.join('\n')

  // PDF escaneado (só imagem, sem texto): renderiza as páginas e aplica OCR.
  if (text.replace(/\s/g, '').length < 40 * doc.numPages) {
    const canvases: HTMLCanvasElement[] = []
    for (let p = 1; p <= doc.numPages; p++) {
      onProgress?.(`PDF sem texto: preparando página ${p} para leitura…`)
      const page = await doc.getPage(p)
      const viewport = page.getViewport({ scale: 2.5 })
      const canvas = document.createElement('canvas')
      canvas.width = viewport.width
      canvas.height = viewport.height
      await page.render({ canvas, viewport }).promise
      canvases.push(canvas)
    }
    return ocrImages(canvases, onProgress)
  }
  return text
}

interface PdfItem {
  str: string
  transform: number[]
  width: number
}

/** Agrupa os pedaços de texto do PDF em linhas visuais (mesma altura), da esquerda para a direita. */
function itemsToLines(items: PdfItem[]): string {
  const rows: { y: number; parts: PdfItem[] }[] = []
  for (const it of items) {
    if (!it.str?.trim()) continue
    const y = it.transform[5]
    const row = rows.find((r) => Math.abs(r.y - y) < 3)
    if (row) row.parts.push(it)
    else rows.push({ y, parts: [it] })
  }
  rows.sort((a, b) => b.y - a.y)
  return rows
    .map((r) => {
      r.parts.sort((a, b) => a.transform[4] - b.transform[4])
      let line = ''
      let end = -Infinity
      for (const p of r.parts) {
        const x = p.transform[4]
        // Espaço grande entre colunas vira separador duplo, útil para achar os campos
        line += line ? (x - end > 12 ? '   ' : x - end > 1 ? ' ' : '') : ''
        line += p.str
        end = x + p.width
      }
      return line.trim()
    })
    .join('\n')
}

async function ocrImages(images: (File | HTMLCanvasElement)[], onProgress?: Progress): Promise<string> {
  onProgress?.('Carregando leitor de imagens (na primeira vez baixa o idioma português, ~2 MB)…')
  const [{ createWorker }, { default: workerPath }] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
  ])
  let current = 0
  const worker = await createWorker('por', 1, {
    // Worker servido pelo próprio app (não como blob): assim o service worker intercepta o
    // download do motor e do idioma e os guarda, e a leitura de fotos funciona offline.
    workerPath,
    workerBlobURL: false,
    logger: (m) => {
      if (m.status === 'recognizing text') {
        onProgress?.(`Lendo imagem ${current + 1} de ${images.length}…`, (current + m.progress) / images.length)
      }
    },
  })
  try {
    const out: string[] = []
    for (; current < images.length; current++) {
      const { data } = await worker.recognize(images[current])
      out.push(data.text)
    }
    return out.join('\n')
  } finally {
    await worker.terminate()
  }
}
