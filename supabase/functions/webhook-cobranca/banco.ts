/**
 * Porta de acesso ao banco da Edge Function webhook-cobranca (PostgREST),
 * isolada por interface para testes sem rede.
 *
 * Todas as chamadas usam a service role key (segredo server-side, nunca no
 * cliente) e apenas as RPCs SECURITY DEFINER do fluxo de cobrança:
 *   cobranca_evento_registrar       (dedup por evento)
 *   cobranca_empresa_por_asaas      (resolve empresa pelos ids revalidados)
 *   cobranca_evento_marcar          (ignorado / pendente de conciliação)
 *   cobranca_pagamento_confirmar    (prorrogação idempotente)
 *   cobranca_pagamento_estornar     (estorno com reversão clara)
 *   cobranca_pagamento_cancelar     (cancelamento de cobrança não paga)
 *   cobranca_assinatura_cancelar    (cancelamento da assinatura)
 */

export interface EventoNovo {
  eventoId: string
  tipo: string
  empresaId?: string | null
  pagamentoId?: string | null
  assinaturaId?: string | null
  payload: Record<string, unknown>
}

export interface IdsAsaasResolucao {
  assinaturaId?: string | null
  customerId?: string | null
  externalReference?: string | null
}

export interface DadosConfirmacao {
  eventoId: string
  empresaId: string
  pagamentoId: string
  assinaturaId?: string | null
  customerId?: string | null
  valor?: number | null
  pagoEm?: string | null
}

export interface DadosEstorno {
  eventoId: string
  empresaId: string
  pagamentoId: string
  assinaturaId?: string | null
  motivo?: string | null
}

export interface DadosCancelamentoPagamento {
  eventoId: string
  empresaId: string
  pagamentoId: string
  assinaturaId?: string | null
}

export interface DadosCancelamentoAssinatura {
  eventoId: string
  empresaId: string
  assinaturaId?: string | null
  motivo?: string | null
}

export interface ResultadoAssinatura {
  resultado: string
  empresa_id?: string | null
  alterado?: boolean
  status?: string | null
  status_anterior?: string | null
  pago_ate?: string | null
  pago_ate_anterior?: string | null
  asaas_pagamento_id?: string | null
}

export interface BancoWebhook {
  registrarEvento(evento: EventoNovo): Promise<boolean>
  resolverEmpresa(ids: IdsAsaasResolucao): Promise<string | null>
  marcarEvento(eventoId: string, resultado: string, empresaId?: string | null, processado?: boolean): Promise<boolean>
  confirmarPagamento(dados: DadosConfirmacao): Promise<ResultadoAssinatura>
  estornarPagamento(dados: DadosEstorno): Promise<ResultadoAssinatura>
  cancelarPagamento(dados: DadosCancelamentoPagamento): Promise<ResultadoAssinatura>
  cancelarAssinatura(dados: DadosCancelamentoAssinatura): Promise<ResultadoAssinatura>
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
  for (const chave of ['message', 'error_description', 'msg', 'error']) {
    const valor = obj[chave]
    if (typeof valor === 'string' && valor.trim()) return valor.trim()
  }
  return null
}

function extrairCodigo(dados: unknown): string | null {
  const codigo = comoObjeto(dados)?.code
  return typeof codigo === 'string' && codigo.trim() ? codigo.trim() : null
}

export class BancoWebhookHttp implements BancoWebhook {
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

  private async chamarRpc(
    nome: string,
    corpo: Record<string, unknown>,
    mensagemErroPadrao: string,
  ): Promise<unknown> {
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

    let texto = ''
    try {
      texto = await resp.text()
    } catch {
      texto = ''
    }
    let dados: unknown = null
    if (texto) {
      try {
        dados = JSON.parse(texto)
      } catch {
        dados = null
      }
    }

    if (!resp.ok) {
      const mensagem = extrairMensagem(dados)
      const codigo = extrairCodigo(dados)
      if (resp.status === 401 || resp.status === 403) {
        throw new ErroBanco(resp.status, mensagem || 'Acesso negado no servidor.', codigo)
      }
      if (resp.status === 400 || resp.status === 404 || resp.status === 409 || resp.status === 422) {
        throw new ErroBanco(400, mensagem || mensagemErroPadrao, codigo)
      }
      throw new ErroBanco(502, mensagemErroPadrao, codigo)
    }
    return dados
  }

  private async chamarRpcResultado(
    nome: string,
    corpo: Record<string, unknown>,
    mensagemErroPadrao: string,
  ): Promise<ResultadoAssinatura> {
    const dados = await this.chamarRpc(nome, corpo, mensagemErroPadrao)
    const obj = comoObjeto(dados)
    if (!obj || typeof obj.resultado !== 'string' || !obj.resultado.trim()) {
      throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    }
    return obj as unknown as ResultadoAssinatura
  }

  async registrarEvento(evento: EventoNovo): Promise<boolean> {
    const dados = await this.chamarRpc(
      'cobranca_evento_registrar',
      {
        p_evento_id: evento.eventoId,
        p_tipo: evento.tipo,
        p_empresa: evento.empresaId ?? null,
        p_asaas_pagamento_id: evento.pagamentoId ?? null,
        p_asaas_assinatura_id: evento.assinaturaId ?? null,
        p_payload: evento.payload,
      },
      'Não foi possível registrar o evento agora.',
    )
    if (typeof dados !== 'boolean') throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    return dados
  }

  async resolverEmpresa(ids: IdsAsaasResolucao): Promise<string | null> {
    const dados = await this.chamarRpc(
      'cobranca_empresa_por_asaas',
      {
        p_assinatura_id: ids.assinaturaId ?? null,
        p_customer_id: ids.customerId ?? null,
        p_external_reference: ids.externalReference ?? null,
      },
      'Não foi possível identificar a empresa do evento.',
    )
    if (dados === null) return null
    if (typeof dados !== 'string' || !dados.trim()) throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    return dados
  }

  async marcarEvento(
    eventoId: string,
    resultado: string,
    empresaId: string | null = null,
    processado = false,
  ): Promise<boolean> {
    const dados = await this.chamarRpc(
      'cobranca_evento_marcar',
      {
        p_evento_id: eventoId,
        p_resultado: resultado,
        p_empresa: empresaId,
        p_processado: processado,
      },
      'Não foi possível atualizar o evento agora.',
    )
    if (typeof dados !== 'boolean') throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    return dados
  }

  async confirmarPagamento(dados: DadosConfirmacao): Promise<ResultadoAssinatura> {
    return this.chamarRpcResultado(
      'cobranca_pagamento_confirmar',
      {
        p_evento_id: dados.eventoId,
        p_empresa: dados.empresaId,
        p_asaas_pagamento_id: dados.pagamentoId,
        p_asaas_assinatura_id: dados.assinaturaId ?? null,
        p_asaas_customer_id: dados.customerId ?? null,
        p_valor: dados.valor ?? null,
        p_pago_em: dados.pagoEm ?? null,
      },
      'Não foi possível confirmar o pagamento agora.',
    )
  }

  async estornarPagamento(dados: DadosEstorno): Promise<ResultadoAssinatura> {
    return this.chamarRpcResultado(
      'cobranca_pagamento_estornar',
      {
        p_evento_id: dados.eventoId,
        p_empresa: dados.empresaId,
        p_asaas_pagamento_id: dados.pagamentoId,
        p_asaas_assinatura_id: dados.assinaturaId ?? null,
        p_motivo: dados.motivo ?? null,
      },
      'Não foi possível registrar o estorno agora.',
    )
  }

  async cancelarPagamento(dados: DadosCancelamentoPagamento): Promise<ResultadoAssinatura> {
    return this.chamarRpcResultado(
      'cobranca_pagamento_cancelar',
      {
        p_evento_id: dados.eventoId,
        p_empresa: dados.empresaId,
        p_asaas_pagamento_id: dados.pagamentoId,
        p_asaas_assinatura_id: dados.assinaturaId ?? null,
      },
      'Não foi possível registrar o cancelamento agora.',
    )
  }

  async cancelarAssinatura(dados: DadosCancelamentoAssinatura): Promise<ResultadoAssinatura> {
    return this.chamarRpcResultado(
      'cobranca_assinatura_cancelar',
      {
        p_evento_id: dados.eventoId,
        p_empresa: dados.empresaId,
        p_asaas_assinatura_id: dados.assinaturaId ?? null,
        p_motivo: dados.motivo ?? null,
      },
      'Não foi possível cancelar a assinatura agora.',
    )
  }
}
