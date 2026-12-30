import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ClienteNotaasHttp, ErroNotaas, NOTAAS_BASE_URL, type DadosProjetoNotaas } from './notaas.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const ORG_KEY = 'ntaas_org_segredo_golden_nao_vazar_0001'
const PROJECT_KEY = 'ntaas_projeto_golden_nao_vazar_0001'
const CHAVE_ACESSO = '35261219131243000197650010000000011000000010'

const EMITIR_202 = fixture<Record<string, unknown>>('notaas-emitir-202.json')
const EMITIR_REPLAY = fixture<Record<string, unknown>>('notaas-emitir-202-replay.json')
const EMITIR_REJEITADA = fixture<Record<string, unknown>>('notaas-emitir-422-rejeitada.json')
const EMITIR_CONFLITO = fixture<Record<string, unknown>>('notaas-emitir-409-conflito.json')
const STATUS_EMITIDA = fixture<Record<string, unknown>>('notaas-status-200-emitida.json')
const STATUS_ERRO = fixture<Record<string, unknown>>('notaas-status-200-erro.json')
const DRYRUN_200 = fixture<Record<string, unknown>>('notaas-dryrun-200.json')
const CANCELAR_202 = fixture<Record<string, unknown>>('notaas-cancelar-202.json')
const PROJETOS = fixture<Record<string, unknown>>('notaas-org-projetos.json')
const PROJETO = fixture<Record<string, unknown>>('notaas-org-projeto.json')
const APIKEY = fixture<Record<string, unknown>>('notaas-org-apikey.json')
const PROJETO_COM_ENDERECO = fixture<DadosProjetoNotaas>('golden-projeto-notaas-com-endereco.json')
const PROJETO_SEM_ENDERECO = fixture<DadosProjetoNotaas>('golden-projeto-notaas-sem-endereco.json')

type RespostaRoteiro = { status?: number; corpo?: unknown }

function fetchGravado(respostas: RespostaRoteiro[]) {
  const pedidos: Array<{
    url: string
    metodo: string
    headers: Headers
    corpo: Record<string, unknown> | null
  }> = []
  const fetchFn = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url = String(entrada)
    const corpoTexto = typeof init?.body === 'string' ? init.body : null
    pedidos.push({
      url,
      metodo: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      corpo: corpoTexto ? (JSON.parse(corpoTexto) as Record<string, unknown>) : null,
    })
    const r = respostas.shift()
    if (!r) throw new Error('fetch inesperado no roteiro')
    const status = r.status ?? (r.corpo === undefined ? 204 : 200)
    const body = r.corpo === undefined ? null : JSON.stringify(r.corpo)
    return new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return { pedidos, fetch: fetchFn }
}

function cliente(fetchFn: typeof fetch, apiKey = ORG_KEY, timeoutMs?: number) {
  return new ClienteNotaasHttp({ apiKey, fetch: fetchFn, timeoutMs })
}

const PAYLOAD = { modelo: 65, serie: 1, items: [{ codigo: 'P1' }] }

describe('ClienteNotaasHttp — contrato de emissão NFC-e', () => {
  it('valida a credencial e a URL sem expor o segredo', () => {
    expect(() => new ClienteNotaasHttp({ apiKey: '   ' })).toThrow('Credencial NotaaS ausente no servidor.')
    expect(() => new ClienteNotaasHttp({ apiKey: ORG_KEY, baseUrl: 'http://inseguro.test' })).toThrow('HTTPS')
    expect(cliente(fetchGravado([]).fetch).modoOrg).toBe(true)
    expect(cliente(fetchGravado([]).fetch).chaveProjetoDireta).toBeNull()
    const direto = cliente(fetchGravado([]).fetch, PROJECT_KEY)
    expect(direto.modoOrg).toBe(false)
    expect(direto.chaveProjetoDireta).toBe(PROJECT_KEY)
  })

  it('POST /nfe/emitir 202 devolve invoiceId e envia x-api-key + Idempotency-Key', async () => {
    const roteiro = fetchGravado([{ status: 202, corpo: EMITIR_202 }])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r).toMatchObject({
      tipo: 'enfileirada',
      httpStatus: 202,
      invoiceId: 'inv_fixture_0001',
      status: 'queued',
      idempotentReplay: false,
    })
    expect(roteiro.pedidos[0].url).toBe(`${NOTAAS_BASE_URL}/nfe/emitir`)
    expect(roteiro.pedidos[0].metodo).toBe('POST')
    expect(roteiro.pedidos[0].headers.get('x-api-key')).toBe(PROJECT_KEY)
    expect(roteiro.pedidos[0].headers.get('Idempotency-Key')).toBe('erp:venda:abc:1')
    expect(roteiro.pedidos[0].corpo).toEqual(PAYLOAD)
    expect(JSON.stringify(r)).not.toContain(PROJECT_KEY)
  })

  it('replay idempotente (202 com idempotentReplay) não perde o invoiceId', async () => {
    const roteiro = fetchGravado([{ status: 202, corpo: EMITIR_REPLAY }])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r).toMatchObject({
      tipo: 'enfileirada',
      httpStatus: 202,
      invoiceId: 'inv_fixture_0001',
      idempotentReplay: true,
    })
  })

  it('replay 200 com queued=false devolve tipo replay com status atual', async () => {
    const roteiro = fetchGravado([
      { status: 200, corpo: { queued: false, invoiceId: 'inv_fixture_0001', status: 'error', errorMessage: 'Rejeitada' } },
    ])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r).toMatchObject({ tipo: 'replay', httpStatus: 200, invoiceId: 'inv_fixture_0001', status: 'error', mensagem: 'Rejeitada' })
  })

  it('422 de rejeição preserva o motivo em pt-BR', async () => {
    const roteiro = fetchGravado([{ status: 422, corpo: EMITIR_REJEITADA }])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r).toMatchObject({ tipo: 'rejeitada', httpStatus: 422, mensagem: 'Rejeição 539: Duplicidade de NF-e' })
  })

  it('409 de payload divergente vira conflito explícito', async () => {
    const roteiro = fetchGravado([{ status: 409, corpo: EMITIR_CONFLITO }])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r).toMatchObject({ tipo: 'conflito', httpStatus: 409 })
    expect(r.mensagem).toContain('Idempotency-Key')
  })

  it('401/429/500 viram erros normalizados e nunca ecoam a chave', async () => {
    for (const [status, tipo] of [[401, 'erro_credencial'], [429, 'limite'], [500, 'rede']] as const) {
      const roteiro = fetchGravado([
        { status, corpo: { message: `falha com ${PROJECT_KEY} e ${ORG_KEY}` } },
      ])
      const r = await cliente(roteiro.fetch).emitirNFe({
        payload: PAYLOAD,
        idempotencyKey: 'erp:venda:abc:1',
        apiKey: PROJECT_KEY,
      })
      expect(r.tipo).toBe(tipo)
      expect(String(r.mensagem)).toContain('[credencial]')
      expect(String(r.mensagem)).not.toContain(PROJECT_KEY)
      expect(String(r.mensagem)).not.toContain(ORG_KEY)
    }
  })

  it('timeout aborta a requisição e devolve tempo_esgotado', async () => {
    const fetchLento = ((_entrada: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
      })) as typeof fetch
    const r = await cliente(fetchLento, PROJECT_KEY, 10).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r.tipo).toBe('tempo_esgotado')
    expect(r).toMatchObject({ httpStatus: 0 })
  })

  it('falha de rede devolve tipo rede sem lançar', async () => {
    const fetchFalho = (async () => {
      throw new Error('connect ECONNREFUSED')
    }) as typeof fetch
    const r = await cliente(fetchFalho).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'erp:venda:abc:1',
      apiKey: PROJECT_KEY,
    })
    expect(r.tipo).toBe('rede')
    expect(r.mensagem).toContain('conectar à NotaaS')
  })

  it('dryRun vai em POST /nfe/emitir com dryRun:true, sem Idempotency-Key, e devolve prontidão', async () => {
    const roteiro = fetchGravado([{ status: 200, corpo: DRYRUN_200 }])
    const r = await cliente(roteiro.fetch).emitirNFe({
      payload: PAYLOAD,
      idempotencyKey: 'nao-deve-ir-em-dryrun',
      apiKey: PROJECT_KEY,
      dryRun: true,
    })
    expect(r).toMatchObject({
      tipo: 'dry_run',
      httpStatus: 200,
      dryRun: true,
      readyToEmit: true,
      certificateConfigured: false,
      cscConfigured: true,
    })
    expect(r.warnings).toHaveLength(1)
    expect(roteiro.pedidos[0].corpo).toEqual({ ...PAYLOAD, dryRun: true })
    expect(roteiro.pedidos[0].headers.get('Idempotency-Key')).toBeNull()
  })

  it('consulta status em GET /nfe/invoices/{id}/status (emitida, erro, 404 e credencial)', async () => {
    const roteiro = fetchGravado([
      { status: 200, corpo: STATUS_EMITIDA },
      { status: 200, corpo: STATUS_ERRO },
      { status: 404, corpo: { error: 'not found' } },
      { status: 401, corpo: { message: `bad key ${PROJECT_KEY}` } },
    ])
    const c = cliente(roteiro.fetch)
    const emitida = await c.consultarStatusNFe('inv_fixture_0001', PROJECT_KEY)
    expect(emitida).toMatchObject({
      tipo: 'status',
      status: 'issued',
      chaveAcesso: CHAVE_ACESSO,
      nProt: '135260000000001',
      qrcode: 'https://www.nfce.fazenda.sp.gov.br/qrcode?p=fixture',
      cStat: 100,
    })
    expect(roteiro.pedidos[0].url).toBe(`${NOTAAS_BASE_URL}/nfe/invoices/inv_fixture_0001/status`)
    expect(roteiro.pedidos[0].metodo).toBe('GET')
    const erro = await c.consultarStatusNFe('inv_fixture_0002', PROJECT_KEY)
    expect(erro).toMatchObject({ tipo: 'status', status: 'error', mensagem: 'Rejeição 539: Duplicidade de NF-e' })
    const naoAchada = await c.consultarStatusNFe('inv_inexistente', PROJECT_KEY)
    expect(naoAchada.tipo).toBe('nao_encontrada')
    const credencial = await c.consultarStatusNFe('inv_fixture_0001', PROJECT_KEY)
    expect(credencial.tipo).toBe('erro_credencial')
    expect(credencial.mensagem).not.toContain(PROJECT_KEY)
  })

  it('cancelamento 202/422/404 e validação local do motivo', async () => {
    const roteiro = fetchGravado([
      { status: 202, corpo: CANCELAR_202 },
      { status: 422, corpo: { error: 'Fora do prazo de cancelamento' } },
      { status: 404, corpo: {} },
    ])
    const c = cliente(roteiro.fetch)
    const curto = await c.cancelarNFe({ invoiceId: 'inv_fixture_0001', motivo: 'curto', apiKey: PROJECT_KEY })
    expect(curto.tipo).toBe('rejeitada')
    expect(roteiro.pedidos).toHaveLength(0)

    const enfileirado = await c.cancelarNFe({
      invoiceId: 'inv_fixture_0001',
      motivo: 'Cancelamento de teste em homologacao',
      apiKey: PROJECT_KEY,
    })
    expect(enfileirado).toMatchObject({ tipo: 'enfileirado', httpStatus: 202, status: 'cancelling' })
    expect(roteiro.pedidos[0].url).toBe(`${NOTAAS_BASE_URL}/nfe/cancelar`)
    expect(roteiro.pedidos[0].corpo).toEqual({
      invoiceId: 'inv_fixture_0001',
      motivo: 'Cancelamento de teste em homologacao',
    })

    const rejeitado = await c.cancelarNFe({
      invoiceId: 'inv_fixture_0001',
      motivo: 'Cancelamento fora do prazo permitido',
      apiKey: PROJECT_KEY,
    })
    expect(rejeitado).toMatchObject({ tipo: 'rejeitada', mensagem: 'Fora do prazo de cancelamento' })
    const naoAchado = await c.cancelarNFe({
      invoiceId: 'inv_inexistente',
      motivo: 'Cancelamento de nota inexistente',
      apiKey: PROJECT_KEY,
    })
    expect(naoAchado.tipo).toBe('nao_encontrada')
  })
})

describe('ClienteNotaasHttp — Org API (projetos e API keys)', () => {
  it('lista projetos, cria projeto em homologação e valida o ambiente', async () => {
    const roteiro = fetchGravado([
      { status: 200, corpo: PROJETOS },
      { status: 201, corpo: PROJETO },
      { status: 200, corpo: PROJETO },
    ])
    const c = cliente(roteiro.fetch)
    const lista = await c.listarProjetos()
    expect(lista).toEqual([{ id: 'proj_existente_001', name: 'Loja Existente', cnpj: '12345678000195', ambiente: undefined, ativo: true }])
    expect(roteiro.pedidos[0].url).toBe(`${NOTAAS_BASE_URL}/org/projects?limit=100`)
    expect(roteiro.pedidos[0].headers.get('x-api-key')).toBe(ORG_KEY)

    const criado = await c.criarProjeto({
      name: 'FIXTURE HOMOLOGACAO',
      cnpj: '19131243000197',
      razaoSocial: 'FIXTURE HOMOLOGACAO',
      ambiente: 2,
      regimeTributario: '3',
    })
    expect(criado).toMatchObject({ id: 'proj_fixture_001', ambiente: 2 })
    expect(roteiro.pedidos[1].url).toBe(`${NOTAAS_BASE_URL}/org/projects`)
    expect(roteiro.pedidos[1].corpo).toMatchObject({ ambiente: 2, cnpj: '19131243000197' })

    const lido = await c.obterProjeto('proj_fixture_001')
    expect(lido.ambiente).toBe(2)
    expect(roteiro.pedidos[2].url).toBe(`${NOTAAS_BASE_URL}/org/projects/proj_fixture_001`)
  })

  it('POST /org/projects envia o payload de criação com e sem endereço (golden files)', async () => {
    const roteiro = fetchGravado([
      { status: 201, corpo: PROJETO },
      { status: 201, corpo: PROJETO },
    ])
    const c = cliente(roteiro.fetch)
    await c.criarProjeto(PROJETO_COM_ENDERECO)
    await c.criarProjeto(PROJETO_SEM_ENDERECO)
    expect(roteiro.pedidos).toHaveLength(2)
    for (const pedido of roteiro.pedidos) {
      expect(pedido.url).toBe(`${NOTAAS_BASE_URL}/org/projects`)
      expect(pedido.metodo).toBe('POST')
      expect(pedido.headers.get('x-api-key')).toBe(ORG_KEY)
    }
    expect(roteiro.pedidos[0].corpo).toEqual(PROJETO_COM_ENDERECO)
    expect(roteiro.pedidos[0].corpo?.endereco).toEqual({
      logradouro: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
      cep: '01310100',
    })
    expect(roteiro.pedidos[1].corpo).toEqual(PROJETO_SEM_ENDERECO)
    expect('endereco' in (roteiro.pedidos[1].corpo ?? {})).toBe(false)
  })

  it('trata 409 de projeto existente devolvendo o id existente', async () => {
    const roteiro = fetchGravado([
      { status: 409, corpo: { existingProjectId: 'proj_existente_001' } },
    ])
    const criado = await cliente(roteiro.fetch).criarProjeto({
      name: 'Loja',
      cnpj: '12345678000195',
      razaoSocial: 'Loja',
      ambiente: 2,
    })
    expect(criado.id).toBe('proj_existente_001')
  })

  it('cria API key do projeto e recusa resposta sem chave de projeto válida', async () => {
    const roteiro = fetchGravado([
      { status: 201, corpo: APIKEY },
      { status: 201, corpo: { id: 'x', key: 'ntaas_org_nao_pode' } },
    ])
    const c = cliente(roteiro.fetch)
    const chave = await c.criarApiKeyProjeto('proj_fixture_001', 'ERP Galpao - dryRun homologacao')
    expect(chave).toEqual({ id: 'key_fixture_001', key: 'ntaas_chave_projeto_fixture_nao_real_0001' })
    expect(roteiro.pedidos[0].url).toBe(`${NOTAAS_BASE_URL}/org/projects/proj_fixture_001/api-keys`)
    await expect(c.criarApiKeyProjeto('proj_fixture_001', 'x')).rejects.toThrow('API key de projeto válida')
  })

  it('erro de credencial da Org API não vaza o token', async () => {
    const roteiro = fetchGravado([
      { status: 401, corpo: { message: `token inválido: ${ORG_KEY}` } },
    ])
    let capturado: unknown = null
    try {
      await cliente(roteiro.fetch).listarProjetos()
    } catch (erro) {
      capturado = erro
    }
    expect(capturado).toBeInstanceOf(ErroNotaas)
    const msg = (capturado as Error).message
    expect(msg).not.toContain(ORG_KEY)
    expect(msg).toContain('[credencial]')
  })
})
