import { extractText } from './extract'
import { parseAny } from './parse'
import { interpret, type Interpreted } from './categorize'

/** Lê o arquivo (PDF, imagem, OFX, CSV) e devolve os lançamentos já interpretados para conta ou cartão. */
export async function readStatement(
  file: File,
  kind: 'account' | 'card',
  onProgress: (msg: string, pct?: number) => void,
): Promise<Interpreted[]> {
  const text = await extractText(file, {
    onProgress,
    askPassword: (wrong) =>
      prompt(wrong ? 'Senha incorreta. Tente novamente:' : 'Este PDF tem senha (muitos bancos usam parte do CPF). Digite a senha:'),
  })
  onProgress('Identificando lançamentos…')
  const parsed = parseAny(text, file.name)
  if (!parsed.length) {
    throw new Error('Não encontrei lançamentos neste arquivo. Se for foto, tente uma imagem mais nítida e reta; se o banco oferecer, use o arquivo OFX ou CSV.')
  }
  return interpret(parsed, kind)
}
