/**
 * Montagem pura do payload NFC-e (modelo 65) e helpers de idempotência
 * (T-048 / P4). Todo dado fiscal vem do snapshot aprovado no banco
 * (`fiscal_snapshot` + cadastro da loja); nada é presumido aqui.
 *
 * O grupo IBS/CBS não é enviado nesta etapa: a classificação ainda não tem
 * alíquotas aprovadas pelo contador (a matriz completa é gate da produção).
 * Nenhuma alíquota, CST ou cClassTrib é inventada neste arquivo.
 */
import type { DadosProjetoNotaas } from './notaas.ts'

export interface CadastroFiscalSnapshot {
  empresa_id?: string
  loja_id?: string
  loja_nome?: string
  cnpj: string | null
  inscricao_estadual: string | null
  inscricao_municipal: string | null
  ambiente: string | null
  serie: number | null
  certificado_ou_procuracao: string | null
  crt: number | null
  regime_ibs_cbs: string | null
  pendencias?: string[]
  obrigacoes_ativas?: boolean
  situacao?: string
}

export interface ContextoEmissao {
  empresa_id: string
  loja_id: string
  origem: 'venda' | 'os'
  origem_id: string
  empresa_nome?: string | null
  razao_social?: string | null
  loja_nome: string
  loja_endereco?: string | null
  loja_uf?: string | null
  loja_cod_municipio_ibge?: string | null
  documento_numero?: number | null
  documento_status?: string | null
  nfce_status?: string | null
  cancelada: boolean
  ja_emitida: boolean
  cadastro: CadastroFiscalSnapshot
}

export interface ContextoLoja {
  empresa_id: string
  loja_id: string
  empresa_nome?: string | null
  razao_social?: string | null
  loja_nome: string
  loja_endereco?: string | null
  loja_uf?: string | null
  loja_cod_municipio_ibge?: string | null
  cadastro_pendente?: boolean
  pendencias?: string[]
}

export interface ClassificacaoNoSnapshot {
  ncm?: string | null
  cfop?: string | null
  cst_csosn?: string | null
  origem?: number | string | null
  cst_ibs_cbs?: string | null
  cclass_trib?: string | null
}

export interface ItemSnapshotFiscal {
  id?: string
  ordem?: number | null
  produto_id?: string | null
  descricao?: string | null
  quantidade?: number | string | null
  valor_total?: number | string | null
  unidade?: string | null
  pendencias?: string[]
  classificacao?: ClassificacaoNoSnapshot | null
}

export interface PagamentoSnapshotFiscal {
  forma?: string | number | null
  valor?: number | string | null
}

export interface SnapshotFiscalEmissao {
  empresa_id: string
  loja_id: string
  origem: 'venda' | 'os'
  origem_id: string
  numero?: number | string | null
  total?: number | string | null
  cliente_cpf?: string | null
  ocorrido_em?: string | null
  status?: string | null
  cadastro: CadastroFiscalSnapshot | null
  pendencias?: string[]
  obrigacoes_ativas: boolean
  regra_versao?: string | null
  itens?: ItemSnapshotFiscal[]
  pagamentos?: PagamentoSnapshotFiscal[]
}

export const IDEMPOTENCY_KEY_REGEX = /^[A-Za-z0-9_.:-]{8,255}$/

export function idempotencyKeyValida(chave: string): boolean {
  return IDEMPOTENCY_KEY_REGEX.test(chave)
}

export function chaveIdempotenciaPadrao(origem: 'venda' | 'os', origemId: string): string {
  return `erp:${origem}:${origemId}:1`
}

export function somenteDigitos(valor: string | null | undefined): string {
  return String(valor ?? '').replace(/\D/g, '')
}

/**
 * Traduz o CRT informado no cadastro da loja para o código de regime da
 * Org API da NotaaS (documentação oficial):
 *   1/2 Simples Nacional -> "3" (ME/EPP) / "3e" (excesso de sublimite)
 *   3 Regime Normal      -> "1" (Não Optante)
 *   4 MEI                -> "2" (MEI)
 * Nunca presume regime: CRT nulo/desconhecido bloqueia o provisionamento.
 */
export function regimeTributarioNotaas(crt: number | null | undefined): DadosProjetoNotaas['regimeTributario'] {
  if (crt === 1) return '3'
  if (crt === 2) return '3e'
  if (crt === 3) return '1'
  if (crt === 4) return '2'
  throw new Error('Regime tributário (CRT) da loja não informado para o projeto NotaaS.')
}

export function montarProjetoDaLoja(contexto: ContextoEmissao, cadastro: CadastroFiscalSnapshot): DadosProjetoNotaas {
  const cnpj = somenteDigitos(cadastro.cnpj)
  if (cnpj.length !== 14) throw new Error('CNPJ da loja inválido para o projeto NotaaS.')
  const projeto: DadosProjetoNotaas = {
    name: contexto.loja_nome,
    cnpj,
    razaoSocial: (contexto.razao_social ?? '').trim() || contexto.empresa_nome?.trim() || contexto.loja_nome,
    ambiente: 2, // sempre homologação; produção é gate da onda 2 e nunca é promovida aqui
    regimeTributario: regimeTributarioNotaas(cadastro.crt),
  }
  const ie = cadastro.inscricao_estadual?.trim()
  if (ie) projeto.inscricaoEstadual = ie
  const im = cadastro.inscricao_municipal?.trim()
  if (im) projeto.inscricaoMunicipal = im
  const municipio = somenteDigitos(contexto.loja_cod_municipio_ibge)
  if (municipio.length === 7) projeto.codigoMunicipio = municipio
  return projeto
}

function textoObrigatorio(valor: unknown, mensagem: string): string {
  if (typeof valor !== 'string' || !valor.trim()) throw new Error(mensagem)
  return valor.trim()
}

/**
 * Monta o corpo de POST /api/v1/nfe/emitir (NFC-e modelo 65) a partir do
 * snapshot congelado. Qualquer ausência de dado fiscal vira erro explícito:
 * nunca inventa NCM/CFOP/CST/alíquota.
 */
export function montarPayloadNFCe(snapshot: SnapshotFiscalEmissao): Record<string, unknown> {
  const cadastro = snapshot.cadastro
  if (!cadastro) throw new Error('Cadastro fiscal da loja não encontrado no snapshot.')
  const pendenciasDoc = snapshot.pendencias ?? []
  if (!snapshot.obrigacoes_ativas || pendenciasDoc.length > 0) {
    throw new Error(`Snapshot fiscal com pendências: ${pendenciasDoc.join(' ') || 'obrigações fiscais desligadas.'}`)
  }
  const serie = Number(cadastro.serie)
  if (!Number.isInteger(serie) || serie < 1 || serie > 999) {
    throw new Error('Série fiscal da loja inválida no snapshot.')
  }
  const crt = Number(cadastro.crt)
  if (![1, 2, 3, 4].includes(crt)) {
    throw new Error('Regime tributário (CRT) da loja inválido no snapshot.')
  }
  const itensSnap = snapshot.itens ?? []
  if (itensSnap.length === 0) {
    throw new Error('Venda sem itens para emissão da NFC-e.')
  }

  const items = itensSnap.map((item, indice) => {
    const descricao = textoObrigatorio(item.descricao, `Item ${indice + 1} sem descrição.`)
    const pendenciasItem = item.pendencias ?? []
    if (pendenciasItem.length > 0) {
      throw new Error(`Item "${descricao}" com pendência fiscal: ${pendenciasItem.join(' ')}`)
    }
    const classificacao = item.classificacao
    if (!classificacao) throw new Error(`Item "${descricao}" sem classificação fiscal no snapshot.`)
    const ncm = textoObrigatorio(classificacao.ncm, `Item "${descricao}" sem NCM na classificação fiscal.`)
    const cfop = textoObrigatorio(classificacao.cfop, `Item "${descricao}" sem CFOP na classificação fiscal.`)
    const cst = textoObrigatorio(classificacao.cst_csosn, `Item "${descricao}" sem CST/CSOSN na classificação fiscal.`)
    const origem = Number(classificacao.origem)
    if (!Number.isInteger(origem) || origem < 0 || origem > 8) {
      throw new Error(`Item "${descricao}" sem origem fiscal (0 a 8) na classificação.`)
    }
    const unidade = textoObrigatorio(item.unidade, `Item "${descricao}" sem unidade na venda.`)
    const quantidade = Number(item.quantidade)
    const valorTotal = Number(item.valor_total)
    if (!Number.isFinite(quantidade) || quantidade <= 0) throw new Error(`Item "${descricao}" com quantidade inválida.`)
    if (!Number.isFinite(valorTotal) || valorTotal <= 0) throw new Error(`Item "${descricao}" com valor total inválido.`)
    const valorUnitario = Math.round((valorTotal / quantidade) * 1_000_000) / 1_000_000

    const saida: Record<string, unknown> = {
      codigo: item.produto_id ? String(item.produto_id) : `ITEM-${String(indice + 1).padStart(3, '0')}`,
      descricao,
      ncm,
      cfop,
      unidade,
      quantidade,
      valorUnitario,
      valorTotal,
      origem,
    }
    // NotaaS: CSOSN para CRT 1/4 (Simples/MEI), CST para CRT 2/3.
    if (crt === 1 || crt === 4) saida.csosn = cst
    else saida.cst = cst
    return saida
  })

  const pagamentosSnap = snapshot.pagamentos ?? []
  if (pagamentosSnap.length === 0) throw new Error('Venda sem pagamento registrado para emissão da NFC-e.')
  const pagamentos = pagamentosSnap.map((p, indice) => {
    const forma = String(p.forma ?? '').trim()
    if (!/^\d{2}$/.test(forma)) throw new Error(`Pagamento ${indice + 1} com forma inválida para a NotaaS.`)
    const valor = Number(p.valor)
    if (!Number.isFinite(valor) || valor <= 0) throw new Error(`Pagamento ${indice + 1} com valor inválido.`)
    return { tipoPagamento: forma, valor }
  })

  const payload: Record<string, unknown> = {
    modelo: 65,
    serie,
    naturezaOperacao: 'Venda de mercadoria',
    items,
    pagamentos,
  }

  const cpf = somenteDigitos(snapshot.cliente_cpf)
  if (cpf.length > 0) {
    if (cpf.length !== 11) throw new Error('CPF do cliente inválido para emissão da NFC-e.')
    payload.dest = { cpf }
  }
  return payload
}

// ---------------------------------------------------------------------
// Fixture de homologação (SOMENTE dryRun; nunca gravada em lojas/produtos)
// ---------------------------------------------------------------------
export const FIXTURE_HOMOLOGACAO_NOME = 'FIXTURE HOMOLOGACAO ERP GALPAO'
export const FIXTURE_HOMOLOGACAO_PREFIXO = 'FIXTURE HOMOLOGACAO ERP GALPAO - NAO USAR EM PRODUCAO'

/** Projeto de homologação claramente marcado como fixture de teste. */
export const PROJETO_FIXTURE_DRYRUN: DadosProjetoNotaas = {
  name: FIXTURE_HOMOLOGACAO_PREFIXO,
  cnpj: '19131243000197',
  razaoSocial: 'FIXTURE HOMOLOGACAO ERP GALPAO NAO USAR EM PRODUCAO',
  nomeFantasia: 'FIXTURE HOMOLOGACAO',
  inscricaoEstadual: 'ISENTO',
  inscricaoMunicipal: 'ISENTO',
  regimeTributario: '3',
  codigoMunicipio: '3550308',
  endereco: {
    logradouro: 'AVENIDA PAULISTA',
    numero: '1000',
    bairro: 'BELA VISTA',
    cidade: 'SAO PAULO',
    uf: 'SP',
    cep: '01310100',
  },
  ambiente: 2,
}

/**
 * Payload mínimo de NFC-e usado SÓ no dryRun de homologação (sem
 * certificado, sem custo, sem enfileirar nota). CST/CSOSN/alíquotas são
 * omitidos de propósito para a NotaaS aplicar o default do regime do
 * projeto de teste — o ERP não inventa regra fiscal.
 */
export const PAYLOAD_FIXTURE_DRYRUN: Record<string, unknown> = {
  modelo: 65,
  serie: 1,
  naturezaOperacao: 'VENDA DE MERCADORIA - FIXTURE HOMOLOGACAO',
  items: [
    {
      codigo: 'FIXTURE-HOMOLOGACAO-001',
      descricao: 'PRODUTO FIXTURE HOMOLOGACAO - NAO USAR EM PRODUCAO',
      ncm: '84713012',
      cfop: '5102',
      unidade: 'UN',
      quantidade: 1,
      valorUnitario: 1,
      valorTotal: 1,
    },
  ],
  pagamentos: [{ tipoPagamento: '01', valor: 1 }],
}

// ---------------------------------------------------------------------
// Hash canônico do payload (SHA-256) para idempotência local
// ---------------------------------------------------------------------
export function canonizarJson(valor: unknown): string {
  if (valor === null) return 'null'
  if (typeof valor === 'number') return Number.isFinite(valor) ? JSON.stringify(valor) : 'null'
  if (typeof valor === 'boolean' || typeof valor === 'string') return JSON.stringify(valor)
  if (Array.isArray(valor)) return `[${valor.map(v => canonizarJson(v ?? null)).join(',')}]`
  if (typeof valor === 'object') {
    const obj = valor as Record<string, unknown>
    const chaves = Object.keys(obj)
      .filter(k => obj[k] !== undefined)
      .sort()
    return `{${chaves.map(k => `${JSON.stringify(k)}:${canonizarJson(obj[k])}`).join(',')}}`
  }
  return 'null'
}

export async function sha256Hex(texto: string): Promise<string> {
  const bytes = new TextEncoder().encode(texto)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export function hashPayload(payload: Record<string, unknown>): Promise<string> {
  return sha256Hex(canonizarJson(payload))
}
