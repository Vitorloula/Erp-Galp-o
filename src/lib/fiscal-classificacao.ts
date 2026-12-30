/**
 * Helpers puros da classificação fiscal versionada (T-066 / issue #47).
 * Nenhum valor fiscal é presumido aqui: só validação de formato (achado H-5,
 * espelhando o que a NotaaS aceita), mensagens em pt-BR e a escolha da versão
 * usável hoje (mesma regra de app.fiscal_classificacao_pendencias).
 */
import type { Crt } from './fiscal'
import { hojeISO } from './formato'
import type { RegimeIbsCbs } from './fiscal-cadastro'
import type { FiscalClassificacao } from './tipos'

export const OPCOES_ORIGEM_CLASSIFICACAO: { valor: number; rotulo: string }[] = [
  { valor: 0, rotulo: '0 — Nacional' },
  { valor: 1, rotulo: '1 — Importada' },
]

export interface FormularioClassificacao {
  codigo: string
  crt: Crt | ''
  regime_ibs_cbs: RegimeIbsCbs | ''
  ncm: string
  cfop: string
  cst_csosn: string
  origem: number | ''
  cst_ibs_cbs: string
  cclass_trib: string
  vigente_de: string
  vigente_ate: string
  fonte: string
}

export type CampoClassificacao = keyof FormularioClassificacao
export type ErrosClassificacaoLocal = Partial<Record<CampoClassificacao, string>>

export const MENSAGEM_CODIGO_OBRIGATORIO = 'Informe o código da classificação.'
export const MENSAGEM_NCM = 'NCM deve ter 8 dígitos.'
export const MENSAGEM_CFOP = 'CFOP deve ter 4 dígitos.'
export const MENSAGEM_CST_CSOSN = 'CST/CSOSN deve ter 3 dígitos.'
export const MENSAGEM_VIGENCIA_INICIO = 'Informe a data de início da vigência.'
export const MENSAGEM_VIGENCIA_ORDEM = 'A "vigência até" não pode ser antes do início.'
export const MENSAGEM_FONTE = 'Informe a fonte da regra.'
export const MENSAGEM_CODIGOS_INCOMPLETOS =
  'Preencha todos os códigos aprovados pelo contador (a classificação não pode ficar incompleta).'

/** Ordem visual dos campos no formulário (usada para focar o primeiro inválido). */
export const CAMPOS_CLASSIFICACAO: CampoClassificacao[] = [
  'codigo',
  'crt',
  'regime_ibs_cbs',
  'ncm',
  'cfop',
  'cst_csosn',
  'origem',
  'cst_ibs_cbs',
  'cclass_trib',
  'vigente_de',
  'vigente_ate',
  'fonte',
]

function texto(valor: string | number | null | undefined): string {
  return valor === null || valor === undefined ? '' : String(valor).trim()
}

/**
 * Valida o formulário de classificação ativa completa antes de qualquer
 * INSERT. Campo vazio de código obrigatório vira a mensagem única de
 * classificação incompleta; formato errado tem mensagem própria (H-5).
 */
export function errosClassificacaoLocal(form: Partial<FormularioClassificacao>): ErrosClassificacaoLocal {
  const erros: ErrosClassificacaoLocal = {}
  if (!texto(form.codigo)) erros.codigo = MENSAGEM_CODIGO_OBRIGATORIO

  if (form.crt === '' || form.crt === null || form.crt === undefined) erros.crt = MENSAGEM_CODIGOS_INCOMPLETOS
  if (!texto(form.regime_ibs_cbs)) erros.regime_ibs_cbs = MENSAGEM_CODIGOS_INCOMPLETOS

  const ncm = texto(form.ncm)
  if (!ncm) erros.ncm = MENSAGEM_CODIGOS_INCOMPLETOS
  else if (!/^\d{8}$/.test(ncm)) erros.ncm = MENSAGEM_NCM

  const cfop = texto(form.cfop)
  if (!cfop) erros.cfop = MENSAGEM_CODIGOS_INCOMPLETOS
  else if (!/^\d{4}$/.test(cfop)) erros.cfop = MENSAGEM_CFOP

  const cst = texto(form.cst_csosn)
  if (!cst) erros.cst_csosn = MENSAGEM_CODIGOS_INCOMPLETOS
  else if (!/^\d{3}$/.test(cst)) erros.cst_csosn = MENSAGEM_CST_CSOSN

  if (form.origem === '' || form.origem === null || form.origem === undefined) {
    erros.origem = MENSAGEM_CODIGOS_INCOMPLETOS
  }
  if (!texto(form.cst_ibs_cbs)) erros.cst_ibs_cbs = MENSAGEM_CODIGOS_INCOMPLETOS
  if (!texto(form.cclass_trib)) erros.cclass_trib = MENSAGEM_CODIGOS_INCOMPLETOS

  const vigenteDe = texto(form.vigente_de)
  const vigenteAte = texto(form.vigente_ate)
  if (!vigenteDe) erros.vigente_de = MENSAGEM_VIGENCIA_INICIO
  if (vigenteDe && vigenteAte && vigenteAte < vigenteDe) erros.vigente_ate = MENSAGEM_VIGENCIA_ORDEM

  if (!texto(form.fonte)) erros.fonte = MENSAGEM_FONTE
  return erros
}

/**
 * Versão corrente usável hoje por família: situação ativa, vigência iniciada,
 * não vencida e maior número de versão da família (mesma regra do banco).
 */
export function versaoCorrente(rows: FiscalClassificacao[], hoje: string = hojeISO()): FiscalClassificacao[] {
  const porCodigo = new Map<string, FiscalClassificacao>()
  for (const row of rows) {
    if (row.situacao !== 'ativa' || !row.vigente_de) continue
    if (row.vigente_de > hoje) continue
    if (row.vigente_ate && row.vigente_ate < hoje) continue
    const atual = porCodigo.get(row.codigo)
    if (!atual || row.versao > atual.versao) porCodigo.set(row.codigo, row)
  }
  return [...porCodigo.values()].sort((a, b) => a.codigo.localeCompare(b.codigo))
}

export interface ChipClassificacao {
  rotulo: string
  valor: string
}

/** Chips de resumo da classificação (só os códigos preenchidos). */
export function classificacaoResumo(row: FiscalClassificacao): ChipClassificacao[] {
  const pares: [string, string | null][] = [
    ['NCM', row.ncm],
    ['CFOP', row.cfop],
    ['CSOSN', row.cst_csosn],
    ['CST IBS-CBS', row.cst_ibs_cbs],
    ['cClassTrib', row.cclass_trib],
  ]
  return pares
    .filter((par): par is [string, string] => typeof par[1] === 'string' && par[1].trim() !== '')
    .map(([rotulo, valor]) => ({ rotulo, valor: valor.trim() }))
}
