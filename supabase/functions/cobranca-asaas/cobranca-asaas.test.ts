import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ASAAS_SANDBOX_URL, ClienteAsaasHttp, ErroAsaas } from './asaas.ts'
import { BancoCobrancaHttp, ErroBanco, type BancoCobranca, type ContextoCobranca, type IdsAsaas } from './banco.ts'
import { criarHandler, dataEmSaoPaulo } from './handler.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const SEGREDO = 'chave-sandbox-super-secreta-nao-vazar'
const CONTEXTO = fixture<ContextoCobranca>('cobranca-contexto.json')
const CLIENTE_REQ = fixture<Record<string, unknown>>('asaas-customer-request.json')
const CLIENTE_RES = fixture<Record<string, unknown>>('asaas-customer-response.json')
const ASSINATURA_REQ = fixture<Record<string, unknown>>('asaas-subscription-request.json')
const ASSINATURA_RES = fixture<Record<string, unknown>>('asaas-subscription-response.json')
const ASAAS_ERRO_401 = fixture<unknown>('asaas-erro-401.json')
const ASAAS_ERRO_400 = fixture<unknown>('asaas-erro-400.json')
const POSTGREST_PERMISSAO = fixture<unknown>('postgrest-erro-permissao.json')

function contexto(alterar?: (ctx: ContextoCobranca) => void): ContextoCobranca {
  const ctx = structuredClone(CONTEXTO)
  alterar?.(ctx)
  return ctx
}

function bancoFalso(estado: { contexto?: ContextoCobranca; erro?: unknown } = {}) {
  const contextos: Array<{ empresaId: string; planoId: string; token: string }> = []
  const salvos: Array<{ empresaId: string; customerId: string | null; subscriptionId: string | null }> = []
  const banco: BancoCobranca = {
    async contexto(empresaId, planoId, token) {
      contextos.push({ empresaId, planoId, token })
      if (estado.erro) throw estado.erro
      return structuredClone(estado.contexto ?? CONTEXTO)
    },
    async salvarIds(empresaId: string, ids: IdsAsaas) {
      salvos.push({
        empresaId,
        customerId: ids.customerId ?? null,
        subscriptionId: ids.subscriptionId ?? null,
      })
    },
  }
  return { banco, contextos, salvos }
}

type RespostaRoteiro = { status?: number; corpo?: unknown }

function fetchGravado(respostas: RespostaRoteiro[]) {
  const pedidos: Array<{ url: string; metodo: string; headers: Headers; corpo: Record<string, unknown> | null }> = []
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

function requisicaoPost(corpo: unknown, token: string | null = 'jwt-do-dono', caminho = '/cobranca-asaas'): Request {
  return new Request(`https://projeto.supabase.co/functions/v1${caminho}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  })
}

const CORPO_VALIDO = {
  acao: 'criar',
  empresa_id: EMPRESA_ID,
  plano_id: 'essencial',
  forma_pagamento: 'pix',
}

const AGORA = () => new Date('2026-12-16T12:00:00Z')

async function json(resp: Response): Promise<Record<string, unknown>> {
  return (await resp.json()) as Record<string, unknown>
}

function clienteAsaas(fetchFn: typeof fetch, apiKey = SEGREDO): ClienteAsaasHttp {
  return new ClienteAsaasHttp({ apiKey, fetch: fetchFn })
}

describe('cobranca-asaas — cliente Asaas com golden files', () => {
  it('cria customer + subscription no sandbox com as respostas gravadas e grava os ids via banco', async () => {
    const roteiro = fetchGravado([{ corpo: CLIENTE_RES }, { corpo: ASSINATURA_RES }])
    const b = bancoFalso()
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual({
      status: 'criada',
      empresa_id: EMPRESA_ID,
      plano_id: 'essencial',
      plano_nome: 'Essencial',
      valor: 79.9,
      forma_pagamento: 'pix',
      proximo_vencimento: '2026-12-16',
      asaas_customer_id: 'cus_000005401844',
      asaas_subscription_id: 'sub_VXJBYgP2u0eO',
    })
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO)

    expect(roteiro.pedidos).toHaveLength(2)
    expect(roteiro.pedidos[0]).toMatchObject({ url: `${ASAAS_SANDBOX_URL}/customers`, metodo: 'POST', corpo: CLIENTE_REQ })
    expect(roteiro.pedidos[0].headers.get('access_token')).toBe(SEGREDO)
    expect(roteiro.pedidos[0].headers.get('User-Agent')).toBe('ERP-Galpao/1.0')
    expect(roteiro.pedidos[1]).toMatchObject({ url: `${ASAAS_SANDBOX_URL}/subscriptions`, metodo: 'POST', corpo: ASSINATURA_REQ })
    expect(roteiro.pedidos[1].headers.get('access_token')).toBe(SEGREDO)

    expect(b.contextos).toEqual([{ empresaId: EMPRESA_ID, planoId: 'essencial', token: 'jwt-do-dono' }])
    expect(b.salvos).toEqual([
      { empresaId: EMPRESA_ID, customerId: 'cus_000005401844', subscriptionId: null },
      { empresaId: EMPRESA_ID, customerId: 'cus_000005401844', subscriptionId: 'sub_VXJBYgP2u0eO' },
    ])
  })

  it('usa preço e nome do plano vindos do banco (não constante no código)', async () => {
    const ctx = contexto(c => {
      c.plano = { id: 'profissional', nome: 'Profissional', preco_mensal: 149.9 }
    })
    const assinaturaPro = { ...ASSINATURA_RES, id: 'sub_profissional_golden', billingType: 'BOLETO', value: 149.9 }
    const roteiro = fetchGravado([{ corpo: CLIENTE_RES }, { corpo: assinaturaPro }])
    const b = bancoFalso({ contexto: ctx })
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost({ ...CORPO_VALIDO, plano_id: 'profissional', forma_pagamento: 'boleto' }))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toMatchObject({
      status: 'criada',
      plano_id: 'profissional',
      plano_nome: 'Profissional',
      valor: 149.9,
      forma_pagamento: 'boleto',
      asaas_subscription_id: 'sub_profissional_golden',
    })
    expect(roteiro.pedidos[1].corpo).toMatchObject({
      customer: 'cus_000005401844',
      billingType: 'BOLETO',
      value: 149.9,
      nextDueDate: '2026-12-16',
      cycle: 'MONTHLY',
      description: 'Assinatura Profissional',
      externalReference: EMPRESA_ID,
    })
  })

  it('reutiliza o customer existente sem chamar /customers de novo', async () => {
    const ctx = contexto(c => {
      c.assinatura.asaas_customer_id = 'cus_existente_001'
    })
    const roteiro = fetchGravado([{ corpo: { ...ASSINATURA_RES, customer: 'cus_existente_001' } }])
    const b = bancoFalso({ contexto: ctx })
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(roteiro.pedidos).toHaveLength(1)
    expect(roteiro.pedidos[0].url).toBe(`${ASAAS_SANDBOX_URL}/subscriptions`)
    expect(roteiro.pedidos[0].corpo).toMatchObject({ customer: 'cus_existente_001' })
    expect(corpo.asaas_customer_id).toBe('cus_existente_001')
    expect(b.salvos).toEqual([
      { empresaId: EMPRESA_ID, customerId: 'cus_existente_001', subscriptionId: 'sub_VXJBYgP2u0eO' },
    ])
  })

  it('não duplica assinatura quando a empresa já tem asaas_subscription_id', async () => {
    const ctx = contexto(c => {
      c.assinatura.asaas_customer_id = 'cus_existente_001'
      c.assinatura.asaas_subscription_id = 'sub_existente_001'
    })
    const roteiro = fetchGravado([])
    const b = bancoFalso({ contexto: ctx })
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual({
      status: 'ja_existente',
      empresa_id: EMPRESA_ID,
      plano_id: 'teste',
      asaas_customer_id: 'cus_existente_001',
      asaas_subscription_id: 'sub_existente_001',
    })
    expect(roteiro.pedidos).toEqual([])
    expect(b.salvos).toEqual([])
  })

  it('guarda o customer criado mesmo se a assinatura falhar e devolve o erro do Asaas', async () => {
    const roteiro = fetchGravado([{ corpo: CLIENTE_RES }, { status: 400, corpo: ASAAS_ERRO_400 }])
    const b = bancoFalso()
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(400)
    expect(String(corpo.erro)).toContain('Cliente inválido ou não encontrado')
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO)
    expect(b.salvos).toEqual([
      { empresaId: EMPRESA_ID, customerId: 'cus_000005401844', subscriptionId: null },
    ])
  })

  it('credencial recusada pelo Asaas vira 502 sem vazar a API key', async () => {
    const roteiro = fetchGravado([{ status: 401, corpo: ASAAS_ERRO_401 }])
    const b = bancoFalso()
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(502)
    expect(corpo).toEqual({ erro: 'O Asaas recusou a credencial de cobrança. Fale com o suporte.' })
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO)
    expect(b.salvos).toEqual([])
  })

  it('erro de rede no Asaas vira 502 amigável', async () => {
    const fetchFalha = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const b = bancoFalso()
    const handler = criarHandler({ asaas: clienteAsaas(fetchFalha), banco: b.banco, agora: AGORA })

    const resp = await handler(requisicaoPost(CORPO_VALIDO))
    expect(resp.status).toBe(502)
    expect(await json(resp)).toEqual({ erro: 'Não foi possível falar com o Asaas agora. Tente novamente.' })
    expect(b.salvos).toEqual([])
  })

  it('sem chave/config responde nao_configurado sem chamar o Asaas nem o banco', async () => {
    const roteiro = fetchGravado([])
    const b = bancoFalso()
    const semChave = criarHandler({ asaas: null, banco: b.banco, agora: AGORA })
    const resp1 = await semChave(requisicaoPost(CORPO_VALIDO, null))
    expect(resp1.status).toBe(200)
    expect(await json(resp1)).toEqual({
      status: 'nao_configurado',
      mensagem: 'Cobrança não configurada no servidor.',
    })
    expect(b.contextos).toEqual([])

    const semBanco = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: null, agora: AGORA })
    const resp2 = await semBanco(requisicaoPost(CORPO_VALIDO))
    expect(resp2.status).toBe(200)
    expect(await json(resp2)).toEqual({
      status: 'nao_configurado',
      mensagem: 'Cobrança não configurada no servidor.',
    })
    expect(roteiro.pedidos).toEqual([])
  })
})

describe('cobranca-asaas — validação e segurança do handler', () => {
  function handlerCom(estado?: { contexto?: ContextoCobranca; erro?: unknown }) {
    const roteiro = fetchGravado([])
    const b = bancoFalso(estado)
    return {
      b,
      roteiro,
      handler: criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, agora: AGORA }),
    }
  }

  it('valida método, JSON, ação, empresa/plano, token e forma de pagamento antes de cobrar', async () => {
    const { handler, roteiro, b } = handlerCom()

    const opcoes = await handler(new Request('https://projeto.supabase.co/functions/v1/cobranca-asaas', { method: 'OPTIONS' }))
    expect(opcoes.status).toBe(204)

    const get = await handler(new Request('https://projeto.supabase.co/functions/v1/cobranca-asaas', { method: 'GET' }))
    expect(get.status).toBe(405)

    const semToken = await handler(requisicaoPost(CORPO_VALIDO, null))
    expect(semToken.status).toBe(401)

    const jsonRuim = await handler(requisicaoPost('{quebrado'))
    expect(jsonRuim.status).toBe(400)

    const acaoErrada = await handler(requisicaoPost({ ...CORPO_VALIDO, acao: 'cancelar' }))
    expect(acaoErrada.status).toBe(400)

    const semPlano = await handler(requisicaoPost({ ...CORPO_VALIDO, plano_id: ' ' }))
    expect(semPlano.status).toBe(400)

    const uuidRuim = await handler(requisicaoPost({ ...CORPO_VALIDO, empresa_id: 'nao-e-uuid' }))
    expect(uuidRuim.status).toBe(400)

    const cartao = await handler(requisicaoPost({ ...CORPO_VALIDO, forma_pagamento: 'cartao' }))
    const corpoCartao = await json(cartao)
    expect(cartao.status).toBe(400)
    expect(String(corpoCartao.erro)).toMatch(/cartão.*próxima etapa/i)
    expect(String(corpoCartao.erro)).toMatch(/Pix ou boleto/)

    const formaRuim = await handler(requisicaoPost({ ...CORPO_VALIDO, forma_pagamento: 'dinheiro' }))
    expect(formaRuim.status).toBe(400)

    expect(b.contextos).toEqual([])
    expect(roteiro.pedidos).toEqual([])
    expect(b.salvos).toEqual([])
  })

  it('repassa erro do contexto (não-dono 403, sessão 401) sem chamar o Asaas', async () => {
    const negado = handlerCom({ erro: new ErroBanco(403, 'Somente o dono gerencia a assinatura.') })
    const resp403 = await negado.handler(requisicaoPost(CORPO_VALIDO))
    expect(resp403.status).toBe(403)
    expect(await json(resp403)).toEqual({ erro: 'Somente o dono gerencia a assinatura.' })
    expect(negado.roteiro.pedidos).toEqual([])

    const sessao = handlerCom({ erro: new ErroBanco(401, 'Sessão inválida. Entre novamente.') })
    const resp401 = await sessao.handler(requisicaoPost(CORPO_VALIDO))
    expect(resp401.status).toBe(401)
    expect(await json(resp401)).toEqual({ erro: 'Sessão inválida. Entre novamente.' })
    expect(sessao.roteiro.pedidos).toEqual([])
  })

  it('recusa empresa sem CNPJ/CPF ou plano sem valor antes de chamar o Asaas', async () => {
    const semDoc = handlerCom({ contexto: contexto(c => { c.empresa.documento = null }) })
    const r1 = await semDoc.handler(requisicaoPost(CORPO_VALIDO))
    expect(r1.status).toBe(400)
    expect(await json(r1)).toEqual({ erro: 'Cadastre o CNPJ ou CPF da empresa antes de assinar.' })
    expect(semDoc.roteiro.pedidos).toEqual([])
    expect(semDoc.b.salvos).toEqual([])

    const docCurto = handlerCom({ contexto: contexto(c => { c.empresa.documento = '123' }) })
    const r2 = await docCurto.handler(requisicaoPost(CORPO_VALIDO))
    expect(r2.status).toBe(400)

    const semValor = handlerCom({ contexto: contexto(c => { c.plano.preco_mensal = 0 }) })
    const r3 = await semValor.handler(requisicaoPost(CORPO_VALIDO))
    expect(r3.status).toBe(400)
    expect(await json(r3)).toEqual({ erro: 'Plano sem valor para cobrança.' })
    expect(semValor.roteiro.pedidos).toEqual([])
  })

  it('calcula o vencimento no fuso de São Paulo (AAAA-MM-DD)', () => {
    expect(dataEmSaoPaulo(new Date('2026-12-17T01:30:00Z'))).toBe('2026-12-16')
    expect(dataEmSaoPaulo(new Date('2026-12-16T12:00:00Z'))).toBe('2026-12-16')
  })

  it('código da função não tem chave VITE_, .env nem valor de segredo embutido', () => {
    const pasta = new URL('./', import.meta.url)
    const fontes = ['index.ts', 'asaas.ts', 'banco.ts', 'handler.ts']
    for (const arquivo of fontes) {
      const texto = readFileSync(new URL(arquivo, pasta), 'utf8')
      expect(texto, `${arquivo} não pode ler VITE_*`).not.toMatch(/VITE_/)
    }
    const textos = fontes.map(a => readFileSync(new URL(a, pasta), 'utf8')).join('\n')
    expect(textos).toContain('ASAAS_API_KEY')
    expect(textos).toContain('SUPABASE_SERVICE_ROLE_KEY')
    const arquivos = readdirSync(pasta)
    expect(arquivos.filter(a => /^\.env|\.dev\.vars$/i.test(a))).toEqual([])
  })
})

describe('cobranca-asaas — gateway Supabase (PostgREST) com golden files', () => {
  it('lê o contexto com o JWT do usuário + chave anon e salva ids com a service role', async () => {
    const roteiro = fetchGravado([{ corpo: CONTEXTO }, { status: 204 }, { status: 204 }])
    const banco = new BancoCobrancaHttp({
      url: 'https://projeto.supabase.co/',
      anonKey: 'anon-golden',
      serviceRoleKey: 'service-golden',
      fetch: roteiro.fetch,
    })

    await expect(banco.contexto(EMPRESA_ID, 'essencial', 'jwt-do-dono')).resolves.toEqual(CONTEXTO)
    expect(roteiro.pedidos[0]).toMatchObject({
      url: 'https://projeto.supabase.co/rest/v1/rpc/cobranca_contexto',
      metodo: 'POST',
      corpo: { p_empresa: EMPRESA_ID, p_plano_id: 'essencial' },
    })
    expect(roteiro.pedidos[0].headers.get('apikey')).toBe('anon-golden')
    expect(roteiro.pedidos[0].headers.get('authorization')).toBe('Bearer jwt-do-dono')

    await expect(banco.salvarIds(EMPRESA_ID, { customerId: 'cus_1', subscriptionId: 'sub_2' })).resolves.toBeUndefined()
    expect(roteiro.pedidos[1]).toMatchObject({
      url: 'https://projeto.supabase.co/rest/v1/rpc/cobranca_salvar_ids_asaas',
      metodo: 'POST',
      corpo: { p_empresa: EMPRESA_ID, p_customer_id: 'cus_1', p_subscription_id: 'sub_2' },
    })
    expect(roteiro.pedidos[1].headers.get('apikey')).toBe('service-golden')
    expect(roteiro.pedidos[1].headers.get('authorization')).toBe('Bearer service-golden')

    await banco.salvarIds(EMPRESA_ID, { customerId: 'cus_1' })
    expect(roteiro.pedidos[2].corpo).toEqual({ p_empresa: EMPRESA_ID, p_customer_id: 'cus_1', p_subscription_id: null })
  })

  it('mapeia erro de permissão do PostgREST para 403 sem vazar a service role', async () => {
    const roteiro = fetchGravado([{ status: 403, corpo: POSTGREST_PERMISSAO }])
    const banco = new BancoCobrancaHttp({
      url: 'https://projeto.supabase.co',
      anonKey: 'anon-golden',
      serviceRoleKey: 'service-golden',
      fetch: roteiro.fetch,
    })

    let capturado: unknown
    try {
      await banco.contexto(EMPRESA_ID, 'essencial', 'jwt-do-dono')
    } catch (erro) {
      capturado = erro
    }
    expect(capturado).toBeInstanceOf(ErroBanco)
    expect(capturado).toMatchObject({ status: 403, message: 'Somente o dono gerencia a assinatura.' })
    expect(String((capturado as Error).message)).not.toContain('service-golden')
  })

  it('traduz 401, 400 e 500 do banco sem expor corpo sensível', async () => {
    const bancoCom = (resposta: RespostaRoteiro) => new BancoCobrancaHttp({
      url: 'https://projeto.supabase.co',
      anonKey: 'anon-golden',
      serviceRoleKey: 'service-golden',
      fetch: fetchGravado([resposta]).fetch,
    })

    await expect(bancoCom({ status: 401, corpo: { message: 'JWT expired' } }).contexto(EMPRESA_ID, 'essencial', 'jwt'))
      .rejects.toMatchObject({ status: 401, message: 'Sessão inválida. Entre novamente.' })
    await expect(bancoCom({ status: 400, corpo: { message: 'Plano não disponível para assinatura.' } }).contexto(EMPRESA_ID, 'teste', 'jwt'))
      .rejects.toMatchObject({ status: 400, message: 'Plano não disponível para assinatura.' })
    await expect(bancoCom({ status: 500, corpo: { message: 'detalhe interno service-golden' } }).contexto(EMPRESA_ID, 'essencial', 'jwt'))
      .rejects.toMatchObject({ status: 502, message: 'Não foi possível consultar a assinatura agora. Tente novamente.' })
  })

  it('resposta malformada do contexto vira 502', async () => {
    const roteiro = fetchGravado([{ corpo: { foo: 'bar' } }])
    const banco = new BancoCobrancaHttp({
      url: 'https://projeto.supabase.co',
      anonKey: 'anon-golden',
      serviceRoleKey: 'service-golden',
      fetch: roteiro.fetch,
    })
    await expect(banco.contexto(EMPRESA_ID, 'essencial', 'jwt')).rejects.toMatchObject({
      status: 502,
      message: 'Resposta inesperada do servidor.',
    })
  })

  it('cliente Asaas exige chave, HTTPS e id na resposta', async () => {
    expect(() => new ClienteAsaasHttp({ apiKey: '   ' })).toThrow('API key do Asaas ausente.')
    expect(() => new ClienteAsaasHttp({ apiKey: 'x', baseUrl: 'http://asaas.local/v3' })).toThrow('HTTPS')

    const semId = new ClienteAsaasHttp({
      apiKey: SEGREDO,
      fetch: fetchGravado([{ corpo: { object: 'customer' } }]).fetch,
    })
    await expect(semId.criarCliente({
      nome: 'X',
      cpfCnpj: '12345678000199',
      referenciaExterna: EMPRESA_ID,
    })).rejects.toMatchObject({ status: 502, codigo: 'resposta_invalida' })

    const semAssinatura = new ClienteAsaasHttp({
      apiKey: SEGREDO,
      fetch: fetchGravado([{ corpo: { object: 'subscription' } }]).fetch,
    })
    await expect(semAssinatura.criarAssinatura({
      customerId: 'cus_1',
      valor: 79.9,
      formaPagamento: 'pix',
      proximoVencimento: '2026-12-16',
      descricao: 'Assinatura Essencial',
      referenciaExterna: EMPRESA_ID,
    })).rejects.toBeInstanceOf(ErroAsaas)
  })
})
