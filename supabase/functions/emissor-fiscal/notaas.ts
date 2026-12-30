/**
 * Cliente HTTP da NotaaS isolado por interface (T-048 / P3+P4).
 *
 * O segredo (token de organização ou chave de projeto) só existe no runtime
 * server-side da Edge Function (Deno.env). Nunca é logado, devolvido em
 * resposta/erro nem incluído em fixtures/testes: os testes usam respostas
 * gravadas em `fixtures/`.
 *
 * Rotas oficiais usadas (prefixo https://platform.notaas.com.br/api/v1):
 *   POST /org/projects                       (token de organização)
 *   POST /org/projects/{id}/api-keys        (token de organização)
 *   GET  /org/projects[/{id}]               (token de organização)
 *   POST /nfe/emitir                        (chave do projeto; NFC-e modelo 65)
 *   GET  /nfe/invoices/{id}/status          (chave do projeto)
 *   POST /nfe/cancelar                      (chave do projeto)
 */

export const NOTAAS_BASE_URL = 'https://platform.notaas.com.br/api/v1'

export interface DadosProjetoNotaas {
  name: string
  cnpj: string
  razaoSocial: string
  nomeFantasia?: string
  inscricaoEstadual?: string
  inscricaoMunicipal?: string
  regimeTributario?: '1' | '2' | '3' | '3e'
  codigoMunicipio?: string
  endereco?: {
    logradouro?: string
    numero?: string
    complemento?: string
    bairro?: string
    cidade?: string
    uf?: string
    cep?: string
  }
  ambiente: 2
}

export interface ProjetoNotaas {
  id: string
  name?: string
  cnpj?: string
  ambiente?: number
  ativo?: boolean
}

export interface ApiKeyProjetoNotaas {
  id: string
  key: string
}

export interface RespostaEmissaoNotaas {
  tipo: 'enfileirada' | 'dry_run' | 'replay' | 'rejeitada' | 'conflito' | 'tempo_esgotado' | 'erro_credencial' | 'limite' | 'rede'
  httpStatus: number
  invoiceId?: string | null
  status?: string | null
  idempotentReplay?: boolean
  mensagem?: string | null
  dryRun?: boolean
  readyToEmit?: boolean | null
  certificateConfigured?: boolean | null
  cscConfigured?: boolean | null
  warnings?: string[]
}

export interface RespostaStatusNotaas {
  tipo: 'status' | 'nao_encontrada' | 'erro_credencial' | 'falha'
  httpStatus: number
  invoiceId?: string | null
  status?: string | null
  chaveAcesso?: string | null
  nProt?: string | null
  qrcode?: string | null
  cStat?: number | null
  xMotivo?: string | null
  mensagem?: string | null
}

export interface RespostaCancelamentoNotaas {
  tipo: 'enfileirado' | 'nao_encontrada' | 'rejeitada' | 'conflito' | 'erro_credencial' | 'falha'
  httpStatus: number
  invoiceId?: string | null
  status?: string | null
  mensagem?: string | null
}

export interface ClienteNotaas {
  readonly modoOrg: boolean
  readonly chaveProjetoDireta: string | null
  listarProjetos(): Promise<ProjetoNotaas[]>
  obterProjeto(projetoId: string): Promise<ProjetoNotaas>
  criarProjeto(dados: DadosProjetoNotaas): Promise<ProjetoNotaas>
  criarApiKeyProjeto(projetoId: string, nome: string): Promise<ApiKeyProjetoNotaas>
  emitirNFe(dados: {
    payload: Record<string, unknown>
    idempotencyKey?: string | null
    apiKey: string
    dryRun?: boolean
  }): Promise<RespostaEmissaoNotaas>
  consultarStatusNFe(invoiceId: string, apiKey: string): Promise<RespostaStatusNotaas>
  cancelarNFe(dados: { invoiceId: string; motivo: string; apiKey: string }): Promise<RespostaCancelamentoNotaas>
}

/** Erro normalizado da NotaaS; nunca carrega a chave. */
export class ErroNotaas extends Error {
  readonly tipo: 'tempo_esgotado' | 'rede' | 'http' | 'credencial' | 'limite'
  readonly status: number

  constructor(tipo: ErroNotaas['tipo'], mensagem: string, status = 0) {
    super(mensagem)
    this.name = 'ErroNotaas'
    this.tipo = tipo
    this.status = status
  }
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

function booleanoOuNulo(valor: unknown): boolean | null {
  return typeof valor === 'boolean' ? valor : null
}

function listaTextos(valor: unknown): string[] {
  if (!Array.isArray(valor)) return []
  const saida: string[] = []
  for (const item of valor) {
    if (typeof item === 'string' && item.trim()) saida.push(item.trim())
    else {
      const obj = objeto(item)
      const msg = obj ? texto(obj.message) ?? texto(obj.aviso) ?? texto(obj.warning) : null
      if (msg) saida.push(msg)
    }
  }
  return saida
}

/**
 * Remove qualquer ocorrência literal das chaves conhecidas de um texto que
 * possa ir para resposta/log. Defesa em profundidade: nada de segredo vaza.
 */
function limparSegredos(valor: string, segredos: string[]): string {
  let saida = valor
  for (const segredo of segredos) {
    if (segredo && segredo.length >= 8) saida = saida.split(segredo).join('[credencial]')
  }
  return saida
}

function extrairMensagemErro(dados: Record<string, unknown> | null): string | null {
  if (!dados) return null
  const diretos = ['message', 'errorMessage', 'xMotivo', 'motivo', 'detail', 'title', 'error_description']
  for (const chave of diretos) {
    const valor = texto(dados[chave])
    if (valor) return valor
  }
  const erro = dados.error
  if (typeof erro === 'string' && erro.trim()) return erro.trim()
  const erroObj = objeto(erro)
  if (erroObj) {
    for (const chave of ['message', 'descricao', 'description', 'detail', 'motivo']) {
      const valor = texto(erroObj[chave])
      if (valor) return valor
    }
  }
  if (Array.isArray(dados.errors)) {
    for (const item of dados.errors) {
      const obj = objeto(item)
      const msg = obj ? texto(obj.message) ?? texto(obj.description) ?? texto(obj.descricao) : texto(item)
      if (msg) return msg
    }
  }
  return null
}

function mensagemPadrao(status: number): string {
  if (status === 400) return 'A NotaaS recusou os dados da emissão.'
  if (status === 401 || status === 403) return 'A NotaaS recusou a credencial do servidor.'
  if (status === 404) return 'Nota não encontrada na NotaaS.'
  if (status === 409) return 'A NotaaS recusou a chave de idempotência: ela já foi usada com outro conteúdo.'
  if (status === 429) return 'Muitas requisições à NotaaS. Aguarde um pouco e tente novamente.'
  if (status === 422) return 'A NotaaS rejeitou a emissão.'
  return 'A NotaaS está indisponível agora. Tente novamente.'
}

function mapearStatus(status: string | null): string | null {
  if (!status) return null
  const s = status.trim().toLowerCase()
  if (s === 'issued' || s === 'authorized' || s === 'autorizada') return 'issued'
  if (s === 'error' || s === 'rejected' || s === 'erro') return 'error'
  if (s === 'cancelled' || s === 'canceled' || s === 'cancelada') return 'cancelled'
  if (s === 'queued' || s === 'processing' || s === 'cancelling') return s
  if (s === 'pendente') return 'queued'
  return s
}

export interface OpcoesNotaasHttp {
  apiKey: string
  baseUrl?: string
  timeoutMs?: number
  fetch?: typeof fetch
}

export class ClienteNotaasHttp implements ClienteNotaas {
  private readonly segredo: string
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch

  constructor(opcoes: OpcoesNotaasHttp) {
    const apiKey = opcoes.apiKey?.trim() ?? ''
    if (!apiKey) throw new Error('Credencial NotaaS ausente no servidor.')
    this.segredo = apiKey
    const baseUrl = (opcoes.baseUrl?.trim() || NOTAAS_BASE_URL).replace(/\/+$/, '')
    if (!/^https:\/\//i.test(baseUrl)) throw new Error('A URL da NotaaS precisa usar HTTPS.')
    this.baseUrl = baseUrl
    this.timeoutMs = opcoes.timeoutMs && opcoes.timeoutMs > 0 ? opcoes.timeoutMs : 15_000
    this.fetchImpl = opcoes.fetch ?? fetch
  }

  get modoOrg(): boolean {
    return this.segredo.startsWith('ntaas_org_')
  }

  get chaveProjetoDireta(): string | null {
    return this.modoOrg ? null : this.segredo
  }

  private headear(apiKey: string, extra?: Record<string, string>): Record<string, string> {
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      ...extra,
    }
  }

  private async requisitar(
    caminho: string,
    opcoes: { method: string; apiKey: string; body?: Record<string, unknown>; headers?: Record<string, string> },
  ): Promise<{ resp: Response; dados: Record<string, unknown> | null }> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    let resp: Response
    try {
      resp = await this.fetchImpl(`${this.baseUrl}${caminho}`, {
        method: opcoes.method,
        headers: this.headear(opcoes.apiKey, opcoes.headers),
        body: opcoes.body === undefined ? undefined : JSON.stringify(opcoes.body),
        signal: controller.signal,
      })
    } catch (erro) {
      const nome = erro && typeof erro === 'object' && 'name' in erro ? String((erro as { name?: unknown }).name) : ''
      if (controller.signal.aborted || nome === 'AbortError' || nome === 'TimeoutError') {
        throw new ErroNotaas('tempo_esgotado', 'Tempo esgotado ao falar com a NotaaS.')
      }
      throw new ErroNotaas('rede', 'Não foi possível conectar à NotaaS agora.')
    } finally {
      clearTimeout(timer)
    }

    let dados: Record<string, unknown> | null = null
    try {
      const bruto = await resp.text()
      if (bruto.trim()) {
        try {
          dados = objeto(JSON.parse(bruto))
        } catch {
          dados = null
        }
      }
    } catch {
      dados = null
    }
    return { resp, dados }
  }

  private mensagem(resp: Response, dados: Record<string, unknown> | null, apiKey: string): string {
    const bruta = extrairMensagemErro(dados) ?? mensagemPadrao(resp.status)
    return limparSegredos(bruta, [this.segredo, apiKey])
  }

  async listarProjetos(): Promise<ProjetoNotaas[]> {
    const { resp, dados } = await this.requisitar('/org/projects?limit=100', { method: 'GET', apiKey: this.segredo })
    if (!resp.ok) {
      const msg = this.mensagem(resp, dados, '')
      throw new ErroNotaas(resp.status === 401 || resp.status === 403 ? 'credencial' : resp.status === 429 ? 'limite' : 'http', msg, resp.status)
    }
    const lista = Array.isArray(dados?.data) ? (dados.data as unknown[]) : []
    const saida: ProjetoNotaas[] = []
    for (const item of lista) {
      const obj = objeto(item)
      const id = obj ? texto(obj.id) : null
      if (!obj || !id) continue
      const ambiente = typeof obj.ambiente === 'number' ? obj.ambiente : undefined
      saida.push({
        id,
        name: texto(obj.name) ?? undefined,
        cnpj: texto(obj.cnpj) ?? undefined,
        ambiente,
        ativo: typeof obj.active === 'boolean' ? obj.active : typeof obj.ativo === 'boolean' ? obj.ativo : undefined,
      })
    }
    return saida
  }

  async obterProjeto(projetoId: string): Promise<ProjetoNotaas> {
    const id = projetoId.trim()
    if (!id) throw new Error('Informe o projeto NotaaS.')
    const { resp, dados } = await this.requisitar(`/org/projects/${encodeURIComponent(id)}`, {
      method: 'GET',
      apiKey: this.segredo,
    })
    if (!resp.ok) {
      const msg = this.mensagem(resp, dados, '')
      throw new ErroNotaas(resp.status === 401 || resp.status === 403 ? 'credencial' : resp.status === 429 ? 'limite' : 'http', msg, resp.status)
    }
    const projeto = objeto(dados)
    const projetoIdLido = projeto ? texto(projeto.id) : null
    if (!projeto || projetoIdLido !== id) throw new ErroNotaas('http', 'Resposta inesperada da NotaaS ao consultar o projeto.', 502)
    const ambiente = typeof projeto.ambiente === 'number' ? projeto.ambiente : undefined
    return {
      id: projetoIdLido,
      name: texto(projeto.name) ?? undefined,
      cnpj: texto(projeto.cnpj) ?? undefined,
      ambiente,
      ativo: typeof projeto.active === 'boolean' ? projeto.active : undefined,
    }
  }

  async criarProjeto(dados: DadosProjetoNotaas): Promise<ProjetoNotaas> {
    const { resp, dados: resposta } = await this.requisitar('/org/projects', {
      method: 'POST',
      apiKey: this.segredo,
      body: dados as unknown as Record<string, unknown>,
    })
    if (resp.status === 409) {
      const existenteId = texto(resposta?.existingProjectId) ?? texto(objeto(resposta?.error)?.existingProjectId)
      if (existenteId) {
        return { id: existenteId, cnpj: dados.cnpj, name: dados.name, ambiente: undefined, ativo: true }
      }
      const msg = this.mensagem(resp, resposta, '')
      throw new ErroNotaas('http', msg, 409)
    }
    if (!resp.ok) {
      const msg = this.mensagem(resp, resposta, '')
      throw new ErroNotaas(resp.status === 401 || resp.status === 403 ? 'credencial' : resp.status === 429 ? 'limite' : 'http', msg, resp.status)
    }
    const projeto = objeto(resposta)
    const id = projeto ? texto(projeto.id) : null
    if (!projeto || !id) throw new ErroNotaas('http', 'A NotaaS respondeu sem o id do projeto.', 502)
    const ambiente = typeof projeto.ambiente === 'number' ? projeto.ambiente : undefined
    return {
      id,
      name: texto(projeto.name) ?? dados.name,
      cnpj: texto(projeto.cnpj) ?? dados.cnpj,
      ambiente,
      ativo: typeof projeto.active === 'boolean' ? projeto.active : true,
    }
  }

  async criarApiKeyProjeto(projetoId: string, nome: string): Promise<ApiKeyProjetoNotaas> {
    const id = projetoId.trim()
    if (!id) throw new Error('Informe o projeto NotaaS.')
    const { resp, dados } = await this.requisitar(`/org/projects/${encodeURIComponent(id)}/api-keys`, {
      method: 'POST',
      apiKey: this.segredo,
      body: { name: nome.trim() || 'ERP Galpao - emissor-fiscal' },
    })
    if (!resp.ok) {
      const msg = this.mensagem(resp, dados, '')
      throw new ErroNotaas(resp.status === 401 || resp.status === 403 ? 'credencial' : resp.status === 429 ? 'limite' : 'http', msg, resp.status)
    }
    const chave = texto(dados?.key)
    const keyId = texto(dados?.id) ?? ''
    if (!chave || !chave.startsWith('ntaas_') || chave.startsWith('ntaas_org_')) {
      throw new ErroNotaas('http', 'A NotaaS não devolveu uma API key de projeto válida.', 502)
    }
    return { id: keyId, key: chave }
  }

  async emitirNFe(dados: {
    payload: Record<string, unknown>
    idempotencyKey?: string | null
    apiKey: string
    dryRun?: boolean
  }): Promise<RespostaEmissaoNotaas> {
    const corpo: Record<string, unknown> = { ...dados.payload }
    if (dados.dryRun) corpo.dryRun = true
    const headers: Record<string, string> = {}
    if (!dados.dryRun && dados.idempotencyKey) headers['Idempotency-Key'] = dados.idempotencyKey

    let resp: Response
    let resposta: Record<string, unknown> | null
    try {
      const r = await this.requisitar('/nfe/emitir', {
        method: 'POST',
        apiKey: dados.apiKey,
        body: corpo,
        headers,
      })
      resp = r.resp
      resposta = r.dados
    } catch (erro) {
      if (erro instanceof ErroNotaas) {
        return {
          tipo: erro.tipo === 'tempo_esgotado' ? 'tempo_esgotado' : 'rede',
          httpStatus: 0,
          mensagem: limparSegredos(erro.message, [this.segredo, dados.apiKey]),
        }
      }
      return { tipo: 'rede', httpStatus: 0, mensagem: 'Não foi possível conectar à NotaaS agora.' }
    }

    if (resp.ok) {
      if (dados.dryRun) {
        return {
          tipo: 'dry_run',
          httpStatus: resp.status,
          dryRun: true,
          invoiceId: texto(resposta?.invoiceId ?? resposta?.invoice_id) ?? null,
          readyToEmit: booleanoOuNulo(resposta?.readyToEmit ?? resposta?.ready ?? resposta?.ok),
          certificateConfigured: booleanoOuNulo(resposta?.certificateConfigured),
          cscConfigured: booleanoOuNulo(resposta?.cscConfigured),
          warnings: listaTextos(resposta?.warnings ?? resposta?.avisos),
          mensagem: texto(resposta?.message) ? limparSegredos(texto(resposta?.message)!, [this.segredo, dados.apiKey]) : null,
        }
      }
      const invoiceId = texto(resposta?.invoiceId ?? resposta?.invoice_id ?? resposta?.id)
      const status = mapearStatus(texto(resposta?.status))
      const erro = extrairMensagemErro(resposta)
      if (resposta?.queued === false) {
        return {
          tipo: 'replay',
          httpStatus: resp.status,
          invoiceId,
          status,
          idempotentReplay: true,
          mensagem: erro ? limparSegredos(erro, [this.segredo, dados.apiKey]) : null,
        }
      }
      if (invoiceId) {
        return {
          tipo: 'enfileirada',
          httpStatus: resp.status,
          invoiceId,
          status: status ?? 'queued',
          idempotentReplay: resposta?.idempotentReplay === true,
          mensagem: null,
        }
      }
      return {
        tipo: 'rede',
        httpStatus: resp.status,
        mensagem: 'A NotaaS respondeu sem invoiceId.',
      }
    }

    const msg = this.mensagem(resp, resposta, dados.apiKey)
    if (resp.status === 409) return { tipo: 'conflito', httpStatus: 409, mensagem: msg }
    if (resp.status === 400 || resp.status === 422) return { tipo: 'rejeitada', httpStatus: resp.status, mensagem: msg }
    if (resp.status === 401 || resp.status === 403) return { tipo: 'erro_credencial', httpStatus: resp.status, mensagem: msg }
    if (resp.status === 429) return { tipo: 'limite', httpStatus: 429, mensagem: msg }
    return { tipo: 'rede', httpStatus: resp.status || 502, mensagem: msg }
  }

  async consultarStatusNFe(invoiceId: string, apiKey: string): Promise<RespostaStatusNotaas> {
    const id = invoiceId.trim()
    if (!id) return { tipo: 'falha', httpStatus: 400, mensagem: 'Informe o invoiceId.' }
    let resp: Response
    let dados: Record<string, unknown> | null
    try {
      const r = await this.requisitar(`/nfe/invoices/${encodeURIComponent(id)}/status`, {
        method: 'GET',
        apiKey,
      })
      resp = r.resp
      dados = r.dados
    } catch (erro) {
      if (erro instanceof ErroNotaas) {
        return { tipo: 'falha', httpStatus: 0, mensagem: limparSegredos(erro.message, [this.segredo, apiKey]) }
      }
      return { tipo: 'falha', httpStatus: 0, mensagem: 'Falha ao consultar o status da nota.' }
    }

    if (resp.status === 404) {
      return { tipo: 'nao_encontrada', httpStatus: 404, invoiceId: id, mensagem: 'Nota não encontrada na NotaaS.' }
    }
    if (resp.status === 401 || resp.status === 403) {
      return { tipo: 'erro_credencial', httpStatus: resp.status, invoiceId: id, mensagem: this.mensagem(resp, dados, apiKey) }
    }
    if (!resp.ok) {
      return { tipo: 'falha', httpStatus: resp.status || 502, invoiceId: id, mensagem: this.mensagem(resp, dados, apiKey) }
    }
    const cStat = typeof dados?.cStat === 'number' ? dados.cStat : typeof dados?.cStat === 'string' && dados.cStat.trim() && Number.isFinite(Number(dados.cStat)) ? Number(dados.cStat) : null
    return {
      tipo: 'status',
      httpStatus: resp.status,
      invoiceId: texto(dados?.invoiceId) ?? id,
      status: mapearStatus(texto(dados?.status)),
      chaveAcesso: texto(dados?.chaveAcesso ?? dados?.chave_acesso),
      nProt: texto(dados?.nProt ?? dados?.protocolo),
      qrcode: texto(dados?.qrCode ?? dados?.qrcode ?? dados?.qr_code),
      cStat,
      xMotivo: texto(dados?.xMotivo ?? dados?.motivo) ? limparSegredos(texto(dados?.xMotivo ?? dados?.motivo)!, [this.segredo, apiKey]) : null,
      mensagem: extrairMensagemErro(dados) ? limparSegredos(extrairMensagemErro(dados)!, [this.segredo, apiKey]) : null,
    }
  }

  async cancelarNFe(dados: { invoiceId: string; motivo: string; apiKey: string }): Promise<RespostaCancelamentoNotaas> {
    const invoiceId = dados.invoiceId.trim()
    const motivo = dados.motivo.trim()
    if (!invoiceId) return { tipo: 'rejeitada', httpStatus: 400, mensagem: 'Informe o invoiceId da nota a cancelar.' }
    if (motivo.length < 15 || motivo.length > 255) {
      return { tipo: 'rejeitada', httpStatus: 400, mensagem: 'O motivo do cancelamento deve ter entre 15 e 255 caracteres.' }
    }
    let resp: Response
    let resposta: Record<string, unknown> | null
    try {
      const r = await this.requisitar('/nfe/cancelar', {
        method: 'POST',
        apiKey: dados.apiKey,
        body: { invoiceId, motivo },
      })
      resp = r.resp
      resposta = r.dados
    } catch (erro) {
      if (erro instanceof ErroNotaas) {
        return {
          tipo: 'falha',
          httpStatus: 0,
          invoiceId,
          mensagem: limparSegredos(erro.message, [this.segredo, dados.apiKey]),
        }
      }
      return { tipo: 'falha', httpStatus: 0, invoiceId, mensagem: 'Falha ao pedir o cancelamento à NotaaS.' }
    }

    if (resp.status === 202) {
      return {
        tipo: 'enfileirado',
        httpStatus: 202,
        invoiceId: texto(resposta?.invoiceId) ?? invoiceId,
        status: mapearStatus(texto(resposta?.status)) ?? 'queued',
        mensagem: null,
      }
    }
    const msg = this.mensagem(resp, resposta, dados.apiKey)
    if (resp.status === 404) return { tipo: 'nao_encontrada', httpStatus: 404, invoiceId, mensagem: msg }
    if (resp.status === 409) return { tipo: 'conflito', httpStatus: 409, invoiceId, mensagem: msg }
    if (resp.status === 401 || resp.status === 403) return { tipo: 'erro_credencial', httpStatus: resp.status, invoiceId, mensagem: msg }
    if (resp.status === 400 || resp.status === 422) return { tipo: 'rejeitada', httpStatus: resp.status, invoiceId, mensagem: msg }
    return { tipo: 'falha', httpStatus: resp.status || 502, invoiceId, mensagem: msg }
  }
}
