/**
 * Cliente HTTP do Asaas (API v3), isolado por interface para os testes com
 * respostas gravadas (golden files) e para o QA validar sem chave real.
 *
 * A API key é segredo server-side, lida na Edge Function; nunca variável
 * pública do build do frontend.
 * O ambiente padrão é o SANDBOX do Asaas.
 *
 * Referência oficial: POST /v3/customers e POST /v3/subscriptions
 * (header access_token + User-Agent; docs.asaas.com).
 */

export const ASAAS_SANDBOX_URL = 'https://api-sandbox.asaas.com/v3'

export type FormaPagamento = 'pix' | 'boleto'

export const BILLING_TYPE: Record<FormaPagamento, 'PIX' | 'BOLETO'> = {
  pix: 'PIX',
  boleto: 'BOLETO',
}

export interface DadosClienteAsaas {
  nome: string
  cpfCnpj: string
  email?: string | null
  referenciaExterna: string
}

export interface ClienteAsaasCriado {
  id: string
}

export interface DadosAssinaturaAsaas {
  customerId: string
  valor: number
  formaPagamento: FormaPagamento
  proximoVencimento: string
  descricao: string
  referenciaExterna: string
}

export interface AssinaturaAsaasCriada {
  id: string
  status?: string
  billingType?: string
}

export interface ClienteAsaas {
  criarCliente(dados: DadosClienteAsaas): Promise<ClienteAsaasCriado>
  criarAssinatura(dados: DadosAssinaturaAsaas): Promise<AssinaturaAsaasCriada>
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

  private async postar(caminho: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.baseUrl}${caminho}`, {
        method: 'POST',
        headers: {
          access_token: this.apiKey,
          'Content-Type': 'application/json',
          'User-Agent': this.userAgent,
        },
        body: JSON.stringify(corpo),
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

  async criarCliente(dados: DadosClienteAsaas): Promise<ClienteAsaasCriado> {
    const corpo: Record<string, unknown> = {
      name: dados.nome,
      cpfCnpj: dados.cpfCnpj,
      externalReference: dados.referenciaExterna,
    }
    const email = dados.email?.trim()
    if (email) corpo.email = email

    const r = await this.postar('/customers', corpo)
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    if (!id) throw new ErroAsaas(502, 'resposta_invalida', 'Resposta do Asaas sem id do cliente.')
    return { id }
  }

  async criarAssinatura(dados: DadosAssinaturaAsaas): Promise<AssinaturaAsaasCriada> {
    const r = await this.postar('/subscriptions', {
      customer: dados.customerId,
      billingType: BILLING_TYPE[dados.formaPagamento],
      value: dados.valor,
      nextDueDate: dados.proximoVencimento,
      cycle: 'MONTHLY',
      description: dados.descricao,
      externalReference: dados.referenciaExterna,
    })
    const id = typeof r.id === 'string' ? r.id.trim() : ''
    if (!id) throw new ErroAsaas(502, 'resposta_invalida', 'Resposta do Asaas sem id da assinatura.')
    return {
      id,
      status: typeof r.status === 'string' ? r.status : undefined,
      billingType: typeof r.billingType === 'string' ? r.billingType : undefined,
    }
  }
}
