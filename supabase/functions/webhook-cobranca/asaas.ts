/**
 * Cliente HTTP do Asaas (API v3) para REVALIDAR o evento de webhook na fonte:
 * nunca confiamos só no payload recebido — antes de prorrogar, estornar ou
 * cancelar, a Edge Function webhook-cobranca faz GET no recurso citado.
 *
 * Isolado por interface para os testes com respostas gravadas (golden files)
 * e para o QA validar sem chave real. A API key é segredo server-side, lida
 * na Edge Function; nunca variável pública do build do frontend.
 * O ambiente padrão é o SANDBOX do Asaas.
 *
 * Referência oficial: GET /v3/payments/{id} e GET /v3/subscriptions/{id}
 * (header access_token + User-Agent; docs.asaas.com).
 */

export const ASAAS_SANDBOX_URL = 'https://api-sandbox.asaas.com/v3'

export interface PagamentoAsaas {
  id: string
  status: string
  subscription: string | null
  customer: string | null
  externalReference: string | null
  value: number | null
  paymentDate: string | null
  confirmedDate: string | null
  dueDate: string | null
  deleted: boolean
}

export interface AssinaturaAsaas {
  id: string
  status: string | null
  deleted: boolean
  customer: string | null
  externalReference: string | null
}

export interface ClienteAsaas {
  consultarPagamento(id: string): Promise<PagamentoAsaas>
  consultarAssinatura(id: string): Promise<AssinaturaAsaas>
}

/** Erro normalizado do Asaas; nunca carrega a API key. */
export class ErroAsaas extends Error {
  readonly status: number
  readonly codigo: string | null

  constructor(status: number, codigo: string | null, mensagem: string) {
    super(mensagem)
    this.name = 'ErroAsaas'
    this.status = status
    this.codigo = codigo
  }
}

export interface OpcoesAsaasHttp {
  apiKey: string
  baseUrl?: string
  fetch?: typeof fetch
  userAgent?: string
}

function textoOuNulo(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

function numeroOuNulo(valor: unknown): number | null {
  if (typeof valor === 'number' && Number.isFinite(valor)) return valor
  if (typeof valor === 'string' && valor.trim() && Number.isFinite(Number(valor))) return Number(valor)
  return null
}

export class ClienteAsaasHttp implements ClienteAsaas {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly userAgent: string

  constructor(opcoes: OpcoesAsaasHttp) {
    const apiKey = opcoes.apiKey?.trim() ?? ''
    if (!apiKey) throw new Error('API key do Asaas ausente.')
    this.apiKey = apiKey
    const baseUrl = (opcoes.baseUrl?.trim() || ASAAS_SANDBOX_URL).replace(/\/+$/, '')
    if (!/^https:\/\//i.test(baseUrl)) throw new Error('A URL do Asaas precisa usar HTTPS.')
    this.baseUrl = baseUrl
    this.fetchImpl = opcoes.fetch ?? fetch
    this.userAgent = opcoes.userAgent?.trim() || 'ERP-Galpao/1.0'
  }

  private async obter(caminho: string): Promise<Record<string, unknown>> {
    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.baseUrl}${caminho}`, {
        method: 'GET',
        headers: {
          access_token: this.apiKey,
          Accept: 'application/json',
          'User-Agent': this.userAgent,
        },
      })
    } catch {
      throw new ErroAsaas(0, 'rede', 'Não foi possível conectar ao Asaas.')
    }

    let dados: Record<string, unknown> | null = null
    try {
      const texto = await resp.text()
      const json: unknown = texto ? JSON.parse(texto) : null
      if (json && typeof json === 'object' && !Array.isArray(json)) dados = json as Record<string, unknown>
    } catch {
      dados = null
    }

    if (!resp.ok) {
      const erros = dados && Array.isArray(dados.errors) ? (dados.errors as unknown[]) : []
      const primeiro = erros[0] && typeof erros[0] === 'object' ? (erros[0] as Record<string, unknown>) : null
      const codigo = typeof primeiro?.code === 'string' ? primeiro.code : null
      const descricao = typeof primeiro?.description === 'string' && primeiro.description.trim()
        ? primeiro.description.trim()
        : null
      const mensagem = typeof dados?.message === 'string' && dados.message.trim() ? dados.message.trim() : null
      throw new ErroAsaas(resp.status, codigo, descricao ?? mensagem ?? `O Asaas respondeu HTTP ${resp.status}.`)
    }

    if (!dados) throw new ErroAsaas(resp.status, 'resposta_invalida', 'Resposta do Asaas sem dados.')
    return dados
  }

  async consultarPagamento(id: string): Promise<PagamentoAsaas> {
    const r = await this.obter(`/payments/${encodeURIComponent(id)}`)
    const pagamentoId = textoOuNulo(r.id)
    const status = textoOuNulo(r.status)
    if (!pagamentoId || !status) {
      throw new ErroAsaas(502, 'resposta_invalida', 'Resposta do Asaas sem id ou status do pagamento.')
    }
    return {
      id: pagamentoId,
      status,
      subscription: textoOuNulo(r.subscription),
      customer: textoOuNulo(r.customer),
      externalReference: textoOuNulo(r.externalReference),
      value: numeroOuNulo(r.value),
      paymentDate: textoOuNulo(r.paymentDate),
      confirmedDate: textoOuNulo(r.confirmedDate),
      dueDate: textoOuNulo(r.dueDate),
      deleted: r.deleted === true,
    }
  }

  async consultarAssinatura(id: string): Promise<AssinaturaAsaas> {
    const r = await this.obter(`/subscriptions/${encodeURIComponent(id)}`)
    const assinaturaId = textoOuNulo(r.id)
    if (!assinaturaId) {
      throw new ErroAsaas(502, 'resposta_invalida', 'Resposta do Asaas sem id da assinatura.')
    }
    return {
      id: assinaturaId,
      status: textoOuNulo(r.status),
      deleted: r.deleted === true,
      customer: textoOuNulo(r.customer),
      externalReference: textoOuNulo(r.externalReference),
    }
  }
}
