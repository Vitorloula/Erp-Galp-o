/**
 * Porta de acesso ao banco para a cobrança (Supabase PostgREST), isolada por
 * interface para testes sem rede.
 *
 * - contexto(): usa o JWT do usuário + chave anon, e a RPC SECURITY DEFINER
 *   cobranca_contexto confere no banco que ele é dono da empresa.
 * - salvarIds(): usa a service role key (segredo server-side) para chamar a
 *   RPC cobranca_salvar_ids_asaas, que não é executável por authenticated.
 */

export interface ContextoCobranca {
  empresa: {
    id: string
    nome: string
    razao_social: string | null
    documento: string | null
  }
  assinatura: {
    plano_id: string
    status: string
    trial_ate: string | null
    pago_ate: string | null
    asaas_customer_id: string | null
    asaas_subscription_id: string | null
  }
  plano: {
    id: string
    nome: string
    preco_mensal: number | string
  }
  contato_email: string | null
}

export interface IdsAsaas {
  customerId?: string | null
  subscriptionId?: string | null
}

export interface BancoCobranca {
  contexto(empresaId: string, planoId: string, token: string): Promise<ContextoCobranca>
  salvarIds(empresaId: string, ids: IdsAsaas): Promise<void>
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
  anonKey: string
  serviceRoleKey: string
  fetch?: typeof fetch
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

function textoOuNulo(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor : null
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

export class BancoCobrancaHttp implements BancoCobranca {
  private readonly url: string
  private readonly anonKey: string
  private readonly serviceRoleKey: string
  private readonly fetchImpl: typeof fetch

  constructor(opcoes: OpcoesBancoHttp) {
    const url = opcoes.url?.trim().replace(/\/+$/, '') ?? ''
    const anonKey = opcoes.anonKey?.trim() ?? ''
    const serviceRoleKey = opcoes.serviceRoleKey?.trim() ?? ''
    if (!/^https:\/\//i.test(url)) throw new Error('SUPABASE_URL precisa usar HTTPS.')
    if (!anonKey || !serviceRoleKey) throw new Error('Chaves do Supabase ausentes no servidor.')
    this.url = url
    this.anonKey = anonKey
    this.serviceRoleKey = serviceRoleKey
    this.fetchImpl = opcoes.fetch ?? fetch
  }

  private async chamarRpc(
    nome: string,
    corpo: Record<string, unknown>,
    chave: string,
    token: string | undefined,
    mensagemErroPadrao: string,
  ): Promise<unknown> {
    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.url}/rest/v1/rpc/${nome}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          apikey: chave,
          Authorization: `Bearer ${token ?? chave}`,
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
      if (resp.status === 401) throw new ErroBanco(401, 'Sessão inválida. Entre novamente.', codigo)
      if (resp.status === 403 || (mensagem && /Somente o dono/i.test(mensagem))) {
        throw new ErroBanco(403, 'Somente o dono gerencia a assinatura.', codigo)
      }
      if (resp.status === 400 || resp.status === 404 || resp.status === 409 || resp.status === 422) {
        throw new ErroBanco(400, mensagem || 'Não foi possível gerar a cobrança para este plano.', codigo)
      }
      throw new ErroBanco(502, mensagemErroPadrao, codigo)
    }
    return dados
  }

  async contexto(empresaId: string, planoId: string, token: string): Promise<ContextoCobranca> {
    const dados = await this.chamarRpc(
      'cobranca_contexto',
      { p_empresa: empresaId, p_plano_id: planoId },
      this.anonKey,
      token,
      'Não foi possível consultar a assinatura agora. Tente novamente.',
    )
    const obj = comoObjeto(dados)
    const empresa = comoObjeto(obj?.empresa)
    const assinatura = comoObjeto(obj?.assinatura)
    const plano = comoObjeto(obj?.plano)
    if (
      !empresa ||
      typeof empresa.id !== 'string' ||
      typeof empresa.nome !== 'string' ||
      !assinatura ||
      typeof assinatura.plano_id !== 'string' ||
      typeof assinatura.status !== 'string' ||
      !plano ||
      typeof plano.id !== 'string' ||
      typeof plano.nome !== 'string' ||
      (typeof plano.preco_mensal !== 'number' && typeof plano.preco_mensal !== 'string')
    ) {
      throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    }
    return {
      empresa: {
        id: empresa.id,
        nome: empresa.nome,
        razao_social: textoOuNulo(empresa.razao_social),
        documento: textoOuNulo(empresa.documento),
      },
      assinatura: {
        plano_id: assinatura.plano_id,
        status: assinatura.status,
        trial_ate: textoOuNulo(assinatura.trial_ate),
        pago_ate: textoOuNulo(assinatura.pago_ate),
        asaas_customer_id: textoOuNulo(assinatura.asaas_customer_id),
        asaas_subscription_id: textoOuNulo(assinatura.asaas_subscription_id),
      },
      plano: {
        id: plano.id,
        nome: plano.nome,
        preco_mensal: plano.preco_mensal,
      },
      contato_email: textoOuNulo(obj?.contato_email),
    }
  }

  async salvarIds(empresaId: string, ids: IdsAsaas): Promise<void> {
    await this.chamarRpc(
      'cobranca_salvar_ids_asaas',
      {
        p_empresa: empresaId,
        p_customer_id: ids.customerId ?? null,
        p_subscription_id: ids.subscriptionId ?? null,
      },
      this.serviceRoleKey,
      undefined,
      'Não foi possível salvar a cobrança agora. Tente novamente.',
    )
  }
}
