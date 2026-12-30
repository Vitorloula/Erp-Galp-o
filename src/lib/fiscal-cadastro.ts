/**
 * Helpers puros do cadastro fiscal da loja (T-048 / P2-UI).
 * Nenhum valor fiscal é presumido aqui: só máscara, opções e as duas
 * validações duras que o gatilho do banco também repete (mesmo texto).
 */

export type CertificadoOuProcuracao = 'certificado_a1' | 'procuracao_rfb'
export type RegimeIbsCbs = 'simples_das' | 'regular_opcao' | 'regime_normal'

export interface OpcaoFiscal<T extends string> {
  valor: T
  rotulo: string
  ajuda: string
}

const AJUDA_CERTIFICADO =
  'O ERP nunca recebe o arquivo do certificado (.pfx) nem a senha — aqui você só registra qual via a loja vai usar.'
const AJUDA_REGIME_IBS_CBS =
  'Quem define é o contador, na matriz da LC 214/2025. Em dúvida, pergunte ao contador.'

/** Valores de banco (lojas.certificado_ou_procuracao) e rótulos exatos da tela. */
export const OPCOES_CERTIFICADO: OpcaoFiscal<CertificadoOuProcuracao>[] = [
  { valor: 'certificado_a1', rotulo: 'Certificado A1', ajuda: AJUDA_CERTIFICADO },
  { valor: 'procuracao_rfb', rotulo: 'Procuração RFB', ajuda: AJUDA_CERTIFICADO },
]

/** Valores de banco (lojas.regime_ibs_cbs) e rótulos exatos da tela. */
export const OPCOES_REGIME_IBS_CBS: OpcaoFiscal<RegimeIbsCbs>[] = [
  { valor: 'simples_das', rotulo: 'Simples Nacional (DAS)', ajuda: AJUDA_REGIME_IBS_CBS },
  { valor: 'regular_opcao', rotulo: 'Simples — Opção Regular', ajuda: AJUDA_REGIME_IBS_CBS },
  { valor: 'regime_normal', rotulo: 'Regime Normal', ajuda: AJUDA_REGIME_IBS_CBS },
]

export const MENSAGEM_CNPJ_INVALIDO = 'CNPJ da loja inválido: informe os 14 dígitos.'
export const MENSAGEM_SERIE_INVALIDA = 'Série fiscal inválida: informe um número de 1 a 999.'
export const MENSAGEM_UF_INVALIDA = 'UF da loja inválida: use a sigla do estado (ex.: BA).'
export const MENSAGEM_IBGE_INVALIDO = 'Código IBGE inválido: são 7 dígitos do município.'
export const MENSAGEM_CEP_INVALIDO = 'CEP da loja inválido: informe os 8 dígitos.'

/** Siglas canônicas das 27 UFs (mesma lista de app.fiscal_cadastro_pendencias). */
export const UFS_VALIDAS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
  'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const

export function ufValida(valor: string | null | undefined): boolean {
  const uf = (valor ?? '').trim().toUpperCase()
  return (UFS_VALIDAS as readonly string[]).includes(uf)
}

/** Formata 14 dígitos em "00.000.000/0000-00"; se inválido, devolve o texto original. */
export function formatarCnpj(valor: string): string {
  const d = (valor ?? '').replace(/\D/g, '')
  if (d.length !== 14) return valor ?? ''
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`
}

/** Formata 8 dígitos em "00000-000" (espelho de formatarCnpj); se incompleto, devolve o texto original. */
export function formatarCep(valor: string): string {
  const d = (valor ?? '').replace(/\D/g, '')
  if (d.length !== 8) return valor ?? ''
  return `${d.slice(0, 5)}-${d.slice(5, 8)}`
}

export interface EntradaCadastroLocal {
  cnpj?: string | null
  serie?: string | number | null
  uf?: string | null
  ibge?: string | null
  cep?: string | null
}

export interface ErrosCadastroLocal {
  cnpj?: string
  serie?: string
  uf?: string
  ibge?: string
  cep?: string
}

/**
 * Espelha as validações duras do gatilho (`lojas_fiscal_validar`) e da nova
 * migration do T-064, com as mensagens idênticas. Campo vazio não é erro
 * local: é pendência exibida pela lista da view `fiscal_cadastro_loja`.
 */
export function errosCadastroLocal({ cnpj, serie, uf, ibge, cep }: EntradaCadastroLocal): ErrosCadastroLocal {
  const erros: ErrosCadastroLocal = {}
  const digitos = (cnpj ?? '').replace(/\D/g, '')
  if (digitos.length > 0 && digitos.length !== 14) erros.cnpj = MENSAGEM_CNPJ_INVALIDO

  const serieTexto = serie === null || serie === undefined ? '' : String(serie).trim()
  if (serieTexto !== '') {
    const numero = Number(serieTexto)
    if (!Number.isInteger(numero) || numero < 1 || numero > 999) erros.serie = MENSAGEM_SERIE_INVALIDA
  }

  const ufTexto = (uf ?? '').trim()
  if (ufTexto !== '' && !ufValida(ufTexto)) erros.uf = MENSAGEM_UF_INVALIDA

  const ibgeTexto = (ibge ?? '').trim()
  if (ibgeTexto !== '' && !/^\d{7}$/.test(ibgeTexto.replace(/\D/g, ''))) erros.ibge = MENSAGEM_IBGE_INVALIDO

  const cepTexto = (cep ?? '').trim()
  if (cepTexto !== '' && !/^\d{8}$/.test(cepTexto.replace(/\D/g, ''))) erros.cep = MENSAGEM_CEP_INVALIDO
  return erros
}
