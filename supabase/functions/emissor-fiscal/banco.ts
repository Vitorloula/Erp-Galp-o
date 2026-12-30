/**
 * Porta de acesso ao banco da Edge Function emissor-fiscal (PostgREST),
 * isolada por interface para testes sem rede.
 *
 * - Contexto/consulta da loja: usa o JWT do usuário + anon key para a RPC
 *   fiscal_emissao_contexto(_loja), que confere papel/loja/assinatura no
 *   banco (service_role também é aceito para rotinas server-side).
 * - Cofre, snapshot, tentativa e resultado: usa a service role key
 *   (segredo server-side) para as RPCs SECURITY DEFINER que não são
 *   executáveis por authenticated/anon.
 */
import type { ContextoEmissao, ContextoLoja, SnapshotFiscalEmissao } from './emissao.ts'

export interface CredencialFiscal {
  empresa_id?: string
  loja_id?: string
  ambiente?: string
  finalidade?: string
  projeto_externo_id: string | null
  api_key: string
}

export interface DadosCredencial {
  empresaId: string
  lojaId: string
  ambiente: 'homologacao' | 'producao'
  finalidade: 'loja' | 'fixture_homologacao'
  projetoExternoId?: string | null
  apiKey: string
}

export interface DadosInicioEmissao {
  empresaId: string
  lojaId: string
  origem: 'venda' | 'os'
  origemId: string
  idempotencyKey: string
  payloadHash: string
  payload: Record<string, unknown>
  ambiente: 'homologacao' | 'producao'
}

export interface ResultadoInicioEmissao {
  acao: 'nova' | 'existente' | 'conflito' | 'ja_emitida' | 'documento_cancelado'
  id?: string
  situacao?: string
  invoice_id?: string | null
  chave_acesso?: string | null
  protocolo?: string | null
  qrcode?: string | null
  mensagem?: string | null
  origem?: string
  origem_id?: string
}

export interface DadosResultadoFiscal {
  eventoId?: string | null
  invoiceId: string
  status: 'emitida' | 'erro' | 'cancelada'
  chave?: string | null
  protocolo?: string | null
  qrcode?: string | null
  mensagem?: string | null
}

export interface ResultadoFiscal {
  resultado: string
  evento_id?: string | null
  invoice_id?: string | null
  empresa_id?: string | null
  loja_id?: string | null
  origem?: string | null
  origem_id?: string | null
  situacao?: string | null
}

export interface BancoFiscal {
  contexto(origem: 'venda' | 'os', origemId: string, token: string): Promise<ContextoEmissao>
  contextoLoja(lojaId: string, token: string): Promise<ContextoLoja>
  registrarSnapshot(empresaId: string, origem: 'venda' | 'os', origemId: string): Promise<number>
  obterSnapshot(empresaId: string, origem: 'venda' | 'os', origemId: string): Promise<SnapshotFiscalEmissao | null>
  salvarCredencial(dados: DadosCredencial): Promise<void>
  obterCredencial(dados: {
    empresaId: string
    lojaId: string
    ambiente: 'homologacao' | 'producao'
    finalidade: 'loja' | 'fixture_homologacao'
  }): Promise<CredencialFiscal | null>
  iniciarEmissao(dados: DadosInicioEmissao): Promise<ResultadoInicioEmissao>
  guardarInvoice(dados: {
    empresaId: string
    lojaId: string
    idempotencyKey: string
    invoiceId: string
  }): Promise<{ id?: string; situacao?: string; invoice_id?: string }>
  marcarEmissao(dados: {
    empresaId: string
    lojaId: string
    idempotencyKey: string
    situacao: 'enviando' | 'erro' | 'conflito'
    mensagem?: string | null
  }): Promise<{ id?: string; situacao?: string; mensagem?: string | null }>
  registrarResultado(dados: DadosResultadoFiscal): Promise<ResultadoFiscal>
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

export class BancoFiscalHttp implements BancoFiscal {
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
    mensagemErroPadrao: string,
    opcoes: { tokenUsuario?: string } = {},
  ): Promise<unknown> {
    const tokenUsuario = opcoes.tokenUsuario?.trim()
    const usandoUsuario = Boolean(tokenUsuario)
    const apiKey = usandoUsuario
      ? tokenUsuario === this.serviceRoleKey
        ? this.serviceRoleKey
        : this.anonKey
      : this.serviceRoleKey
    const authorization = usandoUsuario ? tokenUsuario! : this.serviceRoleKey

    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.url}/rest/v1/rpc/${nome}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          apikey: apiKey,
          Authorization: `Bearer ${authorization}`,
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
        throw new ErroBanco(403, mensagem || 'Sem permissão no servidor.', codigo)
      }
      if (resp.status === 400 || resp.status === 404 || resp.status === 409 || resp.status === 422 || codigo === 'P0001') {
        throw new ErroBanco(400, mensagem || mensagemErroPadrao, codigo)
      }
      throw new ErroBanco(502, mensagemErroPadrao, codigo)
    }
    return dados
  }

  private async chamarRpcObjeto(
    nome: string,
    corpo: Record<string, unknown>,
    mensagemErroPadrao: string,
    opcoes: { tokenUsuario?: string } = {},
  ): Promise<Record<string, unknown>> {
    const dados = await this.chamarRpc(nome, corpo, mensagemErroPadrao, opcoes)
    const obj = comoObjeto(dados)
    if (!obj) throw new ErroBanco(502, 'Resposta inesperada do servidor.')
    return obj
  }

  async contexto(origem: 'venda' | 'os', origemId: string, token: string): Promise<ContextoEmissao> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_emissao_contexto',
      { p_origem: origem, p_origem_id: origemId },
      'Não foi possível consultar o documento para emissão.',
      { tokenUsuario: token },
    )
    return obj as unknown as ContextoEmissao
  }

  async contextoLoja(lojaId: string, token: string): Promise<ContextoLoja> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_emissao_contexto_loja',
      { p_loja: lojaId },
      'Não foi possível consultar a loja para o teste de emissão.',
      { tokenUsuario: token },
    )
    return obj as unknown as ContextoLoja
  }

  async registrarSnapshot(empresaId: string, origem: 'venda' | 'os', origemId: string): Promise<number> {
    const dados = await this.chamarRpc(
      'fiscal_snapshot_registrar',
      { p_empresa: empresaId, p_origem: origem, p_origem_id: origemId, p_regra_versao: null },
      'Não foi possível registrar o snapshot fiscal.',
    )
    const n = typeof dados === 'number' ? dados : Number(dados)
    if (!Number.isFinite(n)) throw new ErroBanco(502, 'Resposta inesperada ao registrar o snapshot fiscal.')
    return n
  }

  async obterSnapshot(empresaId: string, origem: 'venda' | 'os', origemId: string): Promise<SnapshotFiscalEmissao | null> {
    const dados = await this.chamarRpc(
      'fiscal_emissao_snapshot',
      { p_empresa: empresaId, p_origem: origem, p_origem_id: origemId },
      'Não foi possível ler o snapshot fiscal.',
    )
    if (dados === null) return null
    const obj = comoObjeto(dados)
    if (!obj) throw new ErroBanco(502, 'Resposta inesperada ao ler o snapshot fiscal.')
    return obj as unknown as SnapshotFiscalEmissao
  }

  async salvarCredencial(dados: DadosCredencial): Promise<void> {
    await this.chamarRpc(
      'fiscal_credencial_salvar',
      {
        p_empresa: dados.empresaId,
        p_loja: dados.lojaId,
        p_ambiente: dados.ambiente,
        p_finalidade: dados.finalidade,
        p_projeto_externo_id: dados.projetoExternoId ?? null,
        p_api_key: dados.apiKey,
      },
      'Não foi possível guardar a credencial fiscal no servidor.',
    )
  }

  async obterCredencial(dados: {
    empresaId: string
    lojaId: string
    ambiente: 'homologacao' | 'producao'
    finalidade: 'loja' | 'fixture_homologacao'
  }): Promise<CredencialFiscal | null> {
    const resposta = await this.chamarRpc(
      'fiscal_credencial_obter',
      {
        p_empresa: dados.empresaId,
        p_loja: dados.lojaId,
        p_ambiente: dados.ambiente,
        p_finalidade: dados.finalidade,
      },
      'Não foi possível obter a credencial fiscal do servidor.',
    )
    if (resposta === null) return null
    const obj = comoObjeto(resposta)
    const apiKey = obj ? texto(obj.api_key) : null
    if (!obj || !apiKey || !apiKey.startsWith('ntaas_') || apiKey.startsWith('ntaas_org_')) {
      throw new ErroBanco(502, 'Resposta inesperada do cofre fiscal.')
    }
    return {
      empresa_id: texto(obj.empresa_id) ?? undefined,
      loja_id: texto(obj.loja_id) ?? undefined,
      ambiente: texto(obj.ambiente) ?? undefined,
      finalidade: texto(obj.finalidade) ?? undefined,
      projeto_externo_id: texto(obj.projeto_externo_id),
      api_key: apiKey,
    }
  }

  async iniciarEmissao(dados: DadosInicioEmissao): Promise<ResultadoInicioEmissao> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_emissao_iniciar',
      {
        p_empresa: dados.empresaId,
        p_loja: dados.lojaId,
        p_origem: dados.origem,
        p_origem_id: dados.origemId,
        p_idempotency_key: dados.idempotencyKey,
        p_payload_hash: dados.payloadHash,
        p_payload: dados.payload,
        p_ambiente: dados.ambiente,
      },
      'Não foi possível registrar a tentativa de emissão.',
    )
    const acao = texto(obj.acao)
    if (acao !== 'nova' && acao !== 'existente' && acao !== 'conflito' && acao !== 'ja_emitida' && acao !== 'documento_cancelado') {
      throw new ErroBanco(502, 'Resposta inesperada ao registrar a tentativa de emissão.')
    }
    return {
      acao,
      id: texto(obj.id) ?? undefined,
      situacao: texto(obj.situacao) ?? undefined,
      invoice_id: texto(obj.invoice_id),
      chave_acesso: texto(obj.chave_acesso),
      protocolo: texto(obj.protocolo),
      qrcode: texto(obj.qrcode),
      mensagem: texto(obj.mensagem),
      origem: texto(obj.origem) ?? undefined,
      origem_id: texto(obj.origem_id) ?? undefined,
    }
  }

  async guardarInvoice(dados: {
    empresaId: string
    lojaId: string
    idempotencyKey: string
    invoiceId: string
  }): Promise<{ id?: string; situacao?: string; invoice_id?: string }> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_emissao_guardar_invoice',
      {
        p_empresa: dados.empresaId,
        p_loja: dados.lojaId,
        p_idempotency_key: dados.idempotencyKey,
        p_invoice_id: dados.invoiceId,
      },
      'Não foi possível guardar o invoiceId da emissão.',
    )
    return {
      id: texto(obj.id) ?? undefined,
      situacao: texto(obj.situacao) ?? undefined,
      invoice_id: texto(obj.invoice_id) ?? undefined,
    }
  }

  async marcarEmissao(dados: {
    empresaId: string
    lojaId: string
    idempotencyKey: string
    situacao: 'enviando' | 'erro' | 'conflito'
    mensagem?: string | null
  }): Promise<{ id?: string; situacao?: string; mensagem?: string | null }> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_emissao_marcar',
      {
        p_empresa: dados.empresaId,
        p_loja: dados.lojaId,
        p_idempotency_key: dados.idempotencyKey,
        p_situacao: dados.situacao,
        p_mensagem: dados.mensagem ?? null,
      },
      'Não foi possível atualizar a tentativa de emissão.',
    )
    return {
      id: texto(obj.id) ?? undefined,
      situacao: texto(obj.situacao) ?? undefined,
      mensagem: texto(obj.mensagem),
    }
  }

  async registrarResultado(dados: DadosResultadoFiscal): Promise<ResultadoFiscal> {
    const obj = await this.chamarRpcObjeto(
      'fiscal_resultado_registrar',
      {
        p_evento_id: dados.eventoId ?? null,
        p_invoice_id: dados.invoiceId,
        p_status: dados.status,
        p_chave: dados.chave ?? null,
        p_protocolo: dados.protocolo ?? null,
        p_qrcode: dados.qrcode ?? null,
        p_mensagem: dados.mensagem ?? null,
      },
      'Não foi possível registrar o resultado fiscal.',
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
