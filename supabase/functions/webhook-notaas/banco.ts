/**
 * Porta de acesso ao banco da Edge Function webhook-notaas (PostgREST),
 * isolada por interface para testes sem rede. Usa só a service role key
 * (segredo server-side) nas RPCs SECURITY DEFINER do webhook fiscal.
 */

export interface EventoFiscalNovo {
  eventoId: string
  tipo: string
  invoiceId: string
  payload: Record<string, unknown>
}

export interface RegistroEventoFiscal {
  novo: boolean
  processado: boolean
  resultado: string | null
}

export interface DadosResultadoWebhook {
  eventoId: string
  invoiceId: string
  status: 'emitida' | 'erro' | 'cancelada'
  chave?: string | null
  protocolo?: string | null
  qrcode?: string | null
  mensagem?: string | null
}

export interface ResultadoWebhook {
  resultado: string
  evento_id?: string | null
  invoice_id?: string | null
  empresa_id?: string | null
  loja_id?: string | null
  origem?: string | null
  origem_id?: string | null
  situacao?: string | null
}

export interface BancoWebhookFiscal {
  registrarEvento(evento: EventoFiscalNovo): Promise<RegistroEventoFiscal>
  registrarResultado(dados: DadosResultadoWebhook): Promise<ResultadoWebhook>
}

/** Erro normalizado do banco/PostgREST; nunca carrega chaves. */
export class ErroBanco extends Error {
  readonly status: number
  readonly codigo: string | null

  constructor(status: number, mensagem: string, codigo: string | null = null) {
    super(mensagem)
    this.name = 'ErroBanco'
    this.status = status
    this.codigo = codigo
  }
}

export interface OpcoesBancoHttp {
  url: string
  serviceRoleKey: string
  fetch?: typeof fetch
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

function extrairMensagem(dados: unknown): string | null {
  const obj = comoObjeto(dados)
  if (!obj) return null
  for (const chave of ['message', 'error_description', 'msg', 'error', 'hint']) {
    const valor = obj[chave]
    if (typeof valor === 'string' && valor.trim()) return valor.trim()
  }
  return null
}

function extrairCodigo(dados: unknown): string | null {
  const codigo = comoObjeto(dados)?.code
  return typeof codigo === 'string' && codigo.trim() ? codigo.trim() : null
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

export class BancoWebhookHttp implements BancoWebhookFiscal {
  private readonly url: string
  private readonly serviceRoleKey: string
  private readonly fetchImpl: typeof fetch

  constructor(opcoes: OpcoesBancoHttp) {
    const url = opcoes.url?.trim().replace(/\/+$/, '') ?? ''
    const serviceRoleKey = opcoes.serviceRoleKey?.trim() ?? ''
    if (!/^https:\/\//i.test(url)) throw new Error('SUPABASE_URL precisa usar HTTPS.')
    if (!serviceRoleKey) throw new Error('Chave do Supabase ausente no servidor.')
    this.url = url
    this.serviceRoleKey = serviceRoleKey
    this.fetchImpl = opcoes.fetch ?? fetch
  }

  private async chamarRpc(nome: string, corpo: Record<string, unknown>, mensagemErroPadrao: string): Promise<Record<string, unknown>> {
    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.url}/rest/v1/rpc/${nome}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
        },
        body: JSON.stringify(corpo),
      })
    } catch {
      throw new ErroBanco(502, mensagemErroPadrao)
    }

    let bruto = ''
    try {
      bruto = await resp.text()
    } catch {
      bruto = ''
    }
    let dados: unknown = null
    if (bruto.trim()) {
      try {
        dados = JSON.parse(bruto)
      } catch {
        dados = null
      }
    }

    if (!resp.ok) {
      const mensagem = extrairMensagem(dados)
      const codigo = extrairCodigo(dados)
      if (resp.status === 401 || resp.status === 403 || codigo === '42501') {
        throw new ErroBanco(403, mensagem || 'Acesso negado no servidor.', codigo)
      }
      if (resp.status === 400 || resp.status === 404 || resp.status === 409 || resp.status === 422 || codigo === 'P0001') {
        throw new ErroBanco(400, mensagem || mensagemErroPadrao, codigo)
      }
      throw new ErroBanco(502, mensagemErroPadrao, codigo)
    }
    const obj = comoObjeto(dados)
    if (!obj) throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    return obj
  }

  async registrarEvento(evento: EventoFiscalNovo): Promise<RegistroEventoFiscal> {
    const obj = await this.chamarRpc(
      'fiscal_evento_registrar',
      {
        p_evento_id: evento.eventoId,
        p_tipo: evento.tipo,
        p_invoice_id: evento.invoiceId,
        p_payload: evento.payload,
      },
      'Não foi possível registrar o evento fiscal agora.',
    )
    if (typeof obj.novo !== 'boolean' || typeof obj.processado !== 'boolean') {
      throw new ErroBanco(502, 'Resposta inesperada ao registrar o evento fiscal.')
    }
    return {
      novo: obj.novo,
      processado: obj.processado,
      resultado: texto(obj.resultado),
    }
  }

  async registrarResultado(dados: DadosResultadoWebhook): Promise<ResultadoWebhook> {
    const obj = await this.chamarRpc(
      'fiscal_resultado_registrar',
      {
        p_evento_id: dados.eventoId,
        p_invoice_id: dados.invoiceId,
        p_status: dados.status,
        p_chave: dados.chave ?? null,
        p_protocolo: dados.protocolo ?? null,
        p_qrcode: dados.qrcode ?? null,
        p_mensagem: dados.mensagem ?? null,
      },
      'Não foi possível registrar o resultado fiscal agora.',
    )
    const resultado = texto(obj.resultado)
    if (!resultado) throw new ErroBanco(502, 'Resposta inesperada ao registrar o resultado fiscal.')
    return {
      resultado,
      evento_id: texto(obj.evento_id),
      invoice_id: texto(obj.invoice_id),
      empresa_id: texto(obj.empresa_id),
      loja_id: texto(obj.loja_id),
      origem: texto(obj.origem),
      origem_id: texto(obj.origem_id),
      situacao: texto(obj.situacao),
    }
  }
}
