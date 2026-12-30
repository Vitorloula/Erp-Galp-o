/**
 * NFC-e (Nota Fiscal de Consumidor Eletrônica, modelo 65).
 *
 * Ponto de integração fiscal para o caixa. Pela Res. CGSN 195/2026 (art. 106-C,
 * efeitos a partir de 01/01/2027), a DASN-Simei pode servir de documento fiscal
 * nas vendas do MEI a consumidor final pessoa física sem CNPJ, com a nota mensal
 * consolidada prevista pela Res. CGSN 196/2026. Operações com qualquer CNPJ
 * continuam exigindo documento fiscal individual. Emitir a NFC-e direto no
 * fechamento da venda segue sendo o diferencial para quem precisa do documento
 * por venda (em vez do emissor gratuito manual da SEFAZ).
 *
 * Esta camada:
 *  - modela o estado da nota (pendente/emitida/cancelada/erro/resolvida);
 *  - monta os dados da nota a partir da venda (itens com NCM/CFOP/CST/origem);
 *  - fala com a Edge Function `emissor-fiscal` (Supabase) usando o JWT da
 *    sessão. Nenhuma chave do provedor fiscal vive aqui: o segredo da NotaaS
 *    fica só no servidor, que também é quem grava o resultado (chave/QR/erro).
 */
import { CHAVE_SESSAO, configurado as supabaseConfigurado, sb } from './dados/cliente'
import type { Produto } from './tipos'

/** Estado da NFC-e de uma venda. `resolvida` = saiu da fila por decisão do operador. */
export type NFCeStatus = 'pendente' | 'emitida' | 'cancelada' | 'erro' | 'resolvida'

/** Um item da nota, já com os campos fiscais do produto. */
export interface ItemNFCe {
  codigo: string
  nome: string
  ncm: string | null
  cfop: string | null
  cst: string | null
  origem: number | null
  unidade: string
  quantidade: number
  /** Valor total do item (quantidade × unitário − rateio do desconto). */
  valor: number
}

/** Dados prontos para o emissor (XML da nota). */
export interface DadosNFCe {
  vendaId: string
  /** Número da venda dentro do caixa (ex.: 02-000123). */
  numero: string
  /** Série da NFC-e = número do caixa, com 3 dígitos. */
  serie: string
  total: number
  emitidaEm: string
  /** CPF do consumidor (quando pediu "CPF na nota"); null = sem identificação. */
  cpf: string | null
  itens: ItemNFCe[]
}

/** Resposta do emissor já normalizada para a fila/UI. */
export interface ResultadoEmissor {
  /**
   * `pendente` = a NotaaS aceitou a nota e ela aguarda confirmação (202);
   * `erro` = rejeição, pré-requisito pendente, sessão/permissão ou falha de rede.
   */
  status: 'emitida' | 'pendente' | 'nao_configurado' | 'erro'
  chave?: string
  qrcode?: string
  mensagem?: string
}

export interface ResultadoCancelamento {
  status: 'cancelada' | 'nao_configurado' | 'erro'
  mensagem?: string
}

export interface EmissorNFCe {
  /** true quando o app fala com o Supabase e há sessão salva neste aparelho. */
  configurado: boolean
  emitir(venda: DadosNFCe): Promise<ResultadoEmissor>
  /** Cancela uma nota já emitida (ao cancelar a venda). */
  cancelar(chave: string, motivo: string): Promise<ResultadoCancelamento>
}

/** Série da NFC-e: o número do caixa, sempre com 3 dígitos (001…999). */
export function serieNFCe(numeroCaixa: number): string {
  return String(numeroCaixa).padStart(3, '0')
}

interface ItemVenda {
  produto: Pick<Produto, 'codigo_interno' | 'nome' | 'unidade' | 'ncm' | 'cfop' | 'cst_csosn' | 'origem'>
  quantidade: number
  valor: number
}

/** Monta os dados da NFC-e a partir da venda e de seus itens. Puro e testável. */
export function montarDadosNFCe(args: {
  vendaId: string
  numero: string
  caixaNumero: number
  total: number
  emitidaEm: string
  cpf?: string | null
  itens: ItemVenda[]
}): DadosNFCe {
  return {
    vendaId: args.vendaId,
    numero: args.numero,
    serie: serieNFCe(args.caixaNumero),
    total: args.total,
    emitidaEm: args.emitidaEm,
    cpf: args.cpf ?? null,
    itens: args.itens.map(i => ({
      codigo: i.produto.codigo_interno,
      nome: i.produto.nome,
      ncm: i.produto.ncm ?? null,
      cfop: i.produto.cfop ?? null,
      cst: i.produto.cst_csosn ?? null,
      origem: i.produto.origem ?? null,
      unidade: i.produto.unidade,
      quantidade: i.quantidade,
      valor: i.valor,
    })),
  }
}

/** Resultado da emissão de uma venda (para a fila). */
export interface ResultadoEmissao extends ResultadoEmissor {
  vendaId: string
}

/** Emite uma venda pelo emissor e devolve o resultado (puro em relação ao emissor). */
export async function emitirVenda(emissor: EmissorNFCe, dados: DadosNFCe): Promise<ResultadoEmissao> {
  const r = await emissor.emitir(dados)
  return { vendaId: dados.vendaId, status: r.status, chave: r.chave, qrcode: r.qrcode, mensagem: r.mensagem }
}

// ───────────────────────── Configuração / emissor ─────────────────────────

const FUNCAO_EMISSOR = 'emissor-fiscal'
const TIMEOUT_EMISSOR_MS = 30_000
export const MENSAGEM_SEM_SESSAO = 'Sessão expirada. Entre novamente para emitir a nota fiscal.'
const MENSAGEM_NAO_CONFIGURADO = 'Integração NFC-e não configurada no servidor.'

function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : undefined
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

/** Junta o motivo principal com as pendências devolvidas pelo servidor (uma por linha). */
function comPendencias(erro: string | undefined, pendencias: unknown): string | undefined {
  const lista = Array.isArray(pendencias)
    ? pendencias
        .map(p => (typeof p === 'string' ? p : texto(objeto(p)?.message) ?? texto(objeto(p)?.aviso)))
        .filter((p): p is string => Boolean(p && p.trim()))
        .map(p => p.trim())
    : []
  const base = erro?.trim()
  if (!lista.length) return base || undefined
  const cabecalho = base || 'Não foi possível emitir a nota fiscal.'
  return `${cabecalho}\n${lista.map(p => `• ${p}`).join('\n')}`
}

/**
 * Converte o corpo de sucesso (2xx) da Edge Function no resultado da fila.
 * Puro: nenhuma chave/segredo passa por aqui, só o contrato público do emissor.
 */
export function mapearRespostaEmissao(corpo: unknown): ResultadoEmissor {
  const r = objeto(corpo)
  if (!r) return { status: 'erro', mensagem: 'O serviço de emissão respondeu em um formato inesperado.' }
  const status = texto(r.status)?.toLowerCase()
  if (status === 'emitida') {
    return { status: 'emitida', chave: texto(r.chave), qrcode: texto(r.qrcode) }
  }
  if (status === 'pendente') {
    return {
      status: 'pendente',
      mensagem: texto(r.mensagem) ?? 'Nota enviada ao emissor. Aguardando confirmação da SEFAZ.',
    }
  }
  if (status === 'nao_configurado') {
    return { status: 'nao_configurado', mensagem: texto(r.mensagem) ?? 'Emissão fiscal não configurada no servidor.' }
  }
  if (status === 'rejeitada') {
    return { status: 'erro', mensagem: comPendencias(texto(r.motivo) ?? texto(r.erro) ?? 'A emissão foi rejeitada.', r.pendencias) }
  }
  if (status === 'cancelada') {
    return { status: 'erro', mensagem: 'Esta venda já tem nota cancelada.' }
  }
  const erro = texto(r.erro)
  if (erro) return { status: 'erro', mensagem: comPendencias(erro, r.pendencias) }
  return { status: 'erro', mensagem: 'Não foi possível concluir a emissão fiscal agora. Tente novamente.' }
}

/** Converte erro HTTP/rede do invoke em mensagem clara para o usuário (sem detalhes técnicos). */
export function mapearErroEmissor(erro: unknown, corpo?: unknown, httpStatus?: number): ResultadoEmissor {
  const r = objeto(corpo)
  const doCorpo = texto(r?.erro) ?? texto(r?.motivo) ?? texto(r?.mensagem)
  if (doCorpo) return { status: 'erro', mensagem: comPendencias(doCorpo, r?.pendencias) }
  if (httpStatus === 401) return { status: 'erro', mensagem: MENSAGEM_SEM_SESSAO }
  if (httpStatus === 403) return { status: 'erro', mensagem: 'Sem permissão para emitir a nota fiscal desta venda.' }
  const nome = erro && typeof erro === 'object' && 'name' in erro ? String((erro as { name?: unknown }).name) : ''
  if (nome === 'FunctionsFetchError') {
    const causa = erro && typeof erro === 'object' && 'context' in erro ? objeto((erro as { context?: unknown }).context) : null
    if (texto(causa?.name) === 'AbortError') {
      return { status: 'erro', mensagem: 'Tempo esgotado ao falar com o serviço de emissão. Tente novamente.' }
    }
    return { status: 'erro', mensagem: 'Sem conexão com o servidor. Verifique a internet e tente novamente.' }
  }
  if (nome === 'FunctionsRelayError') {
    return { status: 'erro', mensagem: 'O serviço de emissão está indisponível agora. Tente novamente.' }
  }
  return { status: 'erro', mensagem: 'Não foi possível concluir a emissão fiscal agora. Tente novamente.' }
}

/** Converte o corpo de sucesso do cancelamento. */
export function mapearRespostaCancelamento(corpo: unknown): ResultadoCancelamento {
  const r = objeto(corpo)
  if (!r) return { status: 'erro', mensagem: 'O serviço de emissão respondeu em um formato inesperado.' }
  const status = texto(r.status)?.toLowerCase()
  if (status === 'cancelada' || status === 'pendente' || status === 'enfileirado') return { status: 'cancelada' }
  if (status === 'nao_configurado') {
    return { status: 'nao_configurado', mensagem: texto(r.mensagem) ?? 'Emissão fiscal não configurada no servidor.' }
  }
  const erro = texto(r.erro) ?? texto(r.motivo) ?? texto(r.mensagem) ?? 'Não foi possível cancelar a nota fiscal.'
  return { status: 'erro', mensagem: comPendencias(erro, r.pendencias) }
}

/**
 * true quando o app está ligado ao Supabase e há uma sessão salva neste aparelho.
 * É a leitura síncrona que permite ao botão da fila respeitar a decisão D-9
 * (só aparece com emissor configurado); a chamada em si confere a sessão de novo.
 */
export function temSessaoSalva(): boolean {
  if (!supabaseConfigurado) return false
  try {
    if (typeof localStorage === 'undefined') return false
    const bruto = localStorage.getItem(CHAVE_SESSAO)
    if (!bruto) return false
    const sessao = JSON.parse(bruto) as { access_token?: unknown } | null
    return typeof sessao?.access_token === 'string' && sessao.access_token.length > 0
  } catch {
    return false
  }
}

async function temSessaoAtiva(): Promise<boolean> {
  try {
    const { data } = await sb.auth.getSession()
    return Boolean(data.session?.access_token)
  } catch {
    return false
  }
}

async function lerCorpoDeErro(erro: unknown): Promise<{ corpo: unknown; httpStatus?: number }> {
  if (!erro || typeof erro !== 'object' || !('context' in erro)) return { corpo: null }
  const contexto = (erro as { context?: unknown }).context
  if (!contexto || typeof contexto !== 'object' || !('status' in contexto) || typeof (contexto as { text?: unknown }).text !== 'function') {
    return { corpo: null }
  }
  const resp = contexto as Response
  try {
    const bruto = await resp.text()
    if (!bruto.trim()) return { corpo: null, httpStatus: resp.status }
    try {
      return { corpo: JSON.parse(bruto), httpStatus: resp.status }
    } catch {
      return { corpo: null, httpStatus: resp.status }
    }
  } catch {
    return { corpo: null, httpStatus: resp.status }
  }
}

type RespostaChamada =
  | { ok: true; data: unknown }
  | { ok: false; erro: unknown; corpo: unknown; httpStatus?: number }

/** Chama a Edge Function emissor-fiscal; o supabase-js anexa o JWT da sessão. */
async function chamarEmissor(corpo: Record<string, unknown>): Promise<RespostaChamada> {
  let resposta: Awaited<ReturnType<typeof sb.functions.invoke>>
  try {
    resposta = await sb.functions.invoke(FUNCAO_EMISSOR, { body: corpo, timeout: TIMEOUT_EMISSOR_MS })
  } catch (erro) {
    return { ok: false, erro, corpo: null }
  }
  if (resposta.error) {
    const lido = await lerCorpoDeErro(resposta.error)
    return {
      ok: false,
      erro: resposta.error,
      corpo: lido.corpo,
      httpStatus: lido.httpStatus ?? resposta.response?.status,
    }
  }
  return { ok: true, data: resposta.data }
}

/** Cliente real da Edge Function emissor-fiscal (o segredo fiscal segue só no servidor). */
export function criarEmissorNFCe(): EmissorNFCe {
  const configurado = supabaseConfigurado && temSessaoSalva()
  return {
    configurado,
    async emitir(venda: DadosNFCe): Promise<ResultadoEmissor> {
      if (!configurado) return { status: 'nao_configurado', mensagem: MENSAGEM_NAO_CONFIGURADO }
      if (!(await temSessaoAtiva())) return { status: 'erro', mensagem: MENSAGEM_SEM_SESSAO }
      // O servidor monta o payload a partir do snapshot fiscal do banco: o cliente
      // só manda o identificador da venda (nunca valores fiscais nem segredos).
      const r = await chamarEmissor({ acao: 'emitir', origem: 'venda', origem_id: venda.vendaId })
      if (!r.ok) return mapearErroEmissor(r.erro, r.corpo, r.httpStatus)
      return mapearRespostaEmissao(r.data)
    },
    async cancelar(chave: string, motivo: string): Promise<ResultadoCancelamento> {
      if (!configurado) return { status: 'nao_configurado', mensagem: MENSAGEM_NAO_CONFIGURADO }
      const chaveLimpa = chave.trim()
      const motivoLimpo = motivo.trim()
      if (!chaveLimpa) return { status: 'erro', mensagem: 'Informe a chave da nota para cancelar.' }
      if (!motivoLimpo) return { status: 'erro', mensagem: 'Informe o motivo do cancelamento.' }
      if (!(await temSessaoAtiva())) return { status: 'erro', mensagem: MENSAGEM_SEM_SESSAO }
      const r = await chamarEmissor({ acao: 'cancelar', chave: chaveLimpa, motivo: motivoLimpo })
      if (!r.ok) {
        const erroServidor = texto(objeto(r.corpo)?.erro)
        if (r.httpStatus === 400 && erroServidor && /ação não disponível/i.test(erroServidor)) {
          // O emissor-fiscal desta etapa só expõe "emitir"/"dry_run_fixture".
          return { status: 'erro', mensagem: 'O cancelamento de NFC-e ainda não está disponível no servidor.' }
        }
        return { status: 'erro', mensagem: mapearErroEmissor(r.erro, r.corpo, r.httpStatus).mensagem }
      }
      return mapearRespostaCancelamento(r.data)
    },
  }
}
