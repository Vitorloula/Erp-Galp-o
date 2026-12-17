import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ASAAS_SANDBOX_URL, ClienteAsaasHttp, ErroAsaas } from './asaas.ts'
import {
  BancoWebhookHttp,
  ErroBanco,
  type BancoWebhook,
  type DadosCancelamentoAssinatura,
  type DadosCancelamentoPagamento,
  type DadosConfirmacao,
  type DadosEstorno,
  type EventoNovo,
  type IdsAsaasResolucao,
  type ResultadoAssinatura,
} from './banco.ts'
import { criarHandler } from './handler.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const TOKEN_WEBHOOK = 'token-webhook-golden-com-mais-de-32-caracteres-001'
const SEGREDO_API = 'chave-sandbox-super-secreta-nao-vazar'
const SERVICE_ROLE = 'service-role-golden-nao-vazar'

const EVENTO_RECEBIDO = fixture<Record<string, unknown>>('evento-pagamento-recebido.json')
const EVENTO_CONFIRMADO = fixture<Record<string, unknown>>('evento-pagamento-confirmado.json')
const EVENTO_PENDENTE = fixture<Record<string, unknown>>('evento-pagamento-pendente.json')
const EVENTO_ESTORNADO = fixture<Record<string, unknown>>('evento-pagamento-estornado.json')
const EVENTO_EXCLUIDO = fixture<Record<string, unknown>>('evento-pagamento-excluido.json')
const EVENTO_ASSINATURA = fixture<Record<string, unknown>>('evento-assinatura-cancelada.json')
const EVENTO_IGNORADO = fixture<Record<string, unknown>>('evento-ignorado.json')

const ASAAS_PAG_RECEBIDO = fixture<Record<string, unknown>>('asaas-pagamento-recebido.json')
const ASAAS_PAG_CONFIRMADO = fixture<Record<string, unknown>>('asaas-pagamento-confirmado.json')
const ASAAS_PAG_PENDENTE = fixture<Record<string, unknown>>('asaas-pagamento-pendente.json')
const ASAAS_PAG_ESTORNADO = fixture<Record<string, unknown>>('asaas-pagamento-estornado.json')
const ASAAS_PAG_EXCLUIDO = fixture<Record<string, unknown>>('asaas-pagamento-excluido.json')
const ASAAS_ASSINATURA_INATIVA = fixture<Record<string, unknown>>('asaas-assinatura-inativa.json')
const ASAAS_ERRO_404 = fixture<unknown>('asaas-erro-404.json')
const ASAAS_ERRO_500 = fixture<unknown>('asaas-erro-500.json')
const POSTGREST_PERMISSAO = fixture<unknown>('postgrest-erro-permissao.json')

const GOLDEN_FALSIFICADO = fixture<Record<string, unknown>>('golden-falsificado.json')
const GOLDEN_DUPLICADO = fixture<Record<string, unknown>>('golden-duplicado.json')
const GOLDEN_CONFIRMADO = fixture<Record<string, unknown>>('golden-confirmado.json')
const GOLDEN_ESTORNO = fixture<Record<string, unknown>>('golden-estorno.json')
const GOLDEN_API_FORA = fixture<Record<string, unknown>>('golden-api-fora.json')

const RESULTADO_CONFIRMADO: ResultadoAssinatura = {
  resultado: 'prorrogado',
  empresa_id: EMPRESA_ID,
  alterado: true,
  status_anterior: 'trial',
  status: 'ativa',
  pago_ate_anterior: null,
  pago_ate: '2027-01-16T12:00:00.000Z',
  asaas_pagamento_id: 'pay_webhook_001',
}

const RESULTADO_JA_APLICADO: ResultadoAssinatura = {
  resultado: 'ja_aplicado',
  empresa_id: EMPRESA_ID,
  alterado: false,
  status_anterior: 'ativa',
  status: 'ativa',
  pago_ate_anterior: '2027-01-16T12:00:00.000Z',
  pago_ate: '2027-01-16T12:00:00.000Z',
  asaas_pagamento_id: 'pay_webhook_001',
}

const RESULTADO_ESTORNO: ResultadoAssinatura = {
  resultado: 'estorno_aplicado',
  empresa_id: EMPRESA_ID,
  alterado: true,
  status_anterior: 'ativa',
  status: 'cancelada',
  pago_ate_anterior: '2027-01-16T12:00:00.000Z',
  pago_ate: null,
  asaas_pagamento_id: 'pay_webhook_estorno_001',
}

const RESULTADO_CANCELADO: ResultadoAssinatura = {
  resultado: 'cobranca_cancelada',
  empresa_id: EMPRESA_ID,
  alterado: false,
  status_anterior: 'ativa',
  status: 'ativa',
  pago_ate_anterior: '2027-01-16T12:00:00.000Z',
  pago_ate: '2027-01-16T12:00:00.000Z',
  asaas_pagamento_id: 'pay_webhook_excluido_001',
}

const RESULTADO_ASSINATURA_CANCELADA: ResultadoAssinatura = {
  resultado: 'assinatura_cancelada',
  empresa_id: EMPRESA_ID,
  alterado: true,
  status_anterior: 'ativa',
  status: 'cancelada',
  pago_ate_anterior: '2027-01-16T12:00:00.000Z',
  pago_ate: '2027-01-16T12:00:00.000Z',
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

function fetchFora() {
  let chamadas = 0
  const fetchFn = (async () => {
    chamadas++
    throw new TypeError('fetch failed')
  }) as typeof fetch
  return { fetch: fetchFn, chamadas: () => chamadas }
}

interface EstadoBancoFalso {
  eventoNovo?: boolean
  empresaId?: string | null
  erroRegistrar?: unknown
  erroResolver?: unknown
  erroConfirmar?: unknown
  erroEstornar?: unknown
  erroCancelar?: unknown
  erroCancelarAssinatura?: unknown
  resultadoConfirmar?: ResultadoAssinatura
  resultadoEstornar?: ResultadoAssinatura
  resultadoCancelar?: ResultadoAssinatura
  resultadoCancelarAssinatura?: ResultadoAssinatura
}

function bancoFalso(estado: EstadoBancoFalso = {}) {
  const chamadas = {
    registrar: [] as EventoNovo[],
    resolver: [] as IdsAsaasResolucao[],
    marcar: [] as Array<{ eventoId: string; resultado: string; empresaId: string | null; processado: boolean }>,
    confirmar: [] as DadosConfirmacao[],
    estornar: [] as DadosEstorno[],
    cancelar: [] as DadosCancelamentoPagamento[],
    cancelarAssinatura: [] as DadosCancelamentoAssinatura[],
  }
  const banco: BancoWebhook = {
    async registrarEvento(evento) {
      chamadas.registrar.push(evento)
      if (estado.erroRegistrar) throw estado.erroRegistrar
      return estado.eventoNovo ?? true
    },
    async resolverEmpresa(ids) {
      chamadas.resolver.push(ids)
      if (estado.erroResolver) throw estado.erroResolver
      return estado.empresaId === undefined ? EMPRESA_ID : estado.empresaId
    },
    async marcarEvento(eventoId, resultado, empresaId = null, processado = false) {
      chamadas.marcar.push({ eventoId, resultado, empresaId, processado })
      return true
    },
    async confirmarPagamento(dados) {
      chamadas.confirmar.push(dados)
      if (estado.erroConfirmar) throw estado.erroConfirmar
      return structuredClone(estado.resultadoConfirmar ?? RESULTADO_CONFIRMADO)
    },
    async estornarPagamento(dados) {
      chamadas.estornar.push(dados)
      if (estado.erroEstornar) throw estado.erroEstornar
      return structuredClone(estado.resultadoEstornar ?? RESULTADO_ESTORNO)
    },
    async cancelarPagamento(dados) {
      chamadas.cancelar.push(dados)
      if (estado.erroCancelar) throw estado.erroCancelar
      return structuredClone(estado.resultadoCancelar ?? RESULTADO_CANCELADO)
    },
    async cancelarAssinatura(dados) {
      chamadas.cancelarAssinatura.push(dados)
      if (estado.erroCancelarAssinatura) throw estado.erroCancelarAssinatura
      return structuredClone(estado.resultadoCancelarAssinatura ?? RESULTADO_ASSINATURA_CANCELADA)
    },
  }
  const totalChamadas = () => Object.values(chamadas).reduce((soma, lista) => soma + lista.length, 0)
  return { banco, chamadas, totalChamadas }
}

function requisicaoWebhook(
  corpo: unknown,
  opcoes: { token?: string | null; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opcoes.headers ?? {}) }
  const token = opcoes.token === undefined ? TOKEN_WEBHOOK : opcoes.token
  if (token !== null) headers['asaas-access-token'] = token
  return new Request('https://projeto.supabase.co/functions/v1/webhook-cobranca', {
    method: 'POST',
    headers,
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  })
}

function clienteAsaas(fetchFn: typeof fetch, apiKey = SEGREDO_API): ClienteAsaasHttp {
  return new ClienteAsaasHttp({ apiKey, fetch: fetchFn })
}

function handlerCom(b: ReturnType<typeof bancoFalso>, fetchFn: typeof fetch, webhookToken = TOKEN_WEBHOOK) {
  return criarHandler({ asaas: clienteAsaas(fetchFn), banco: b.banco, webhookToken })
}

async function json(resp: Response): Promise<Record<string, unknown>> {
  return (await resp.json()) as Record<string, unknown>
}

describe('webhook-cobranca — autenticação e modo seguro', () => {
  it('rejeita webhook falsificado com 401 sem tocar no banco nem no Asaas (golden file)', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([])
    const handler = handlerCom(b, roteiro.fetch)

    const tentativas: Array<{ nome: string; req: Request }> = [
      { nome: 'token errado', req: requisicaoWebhook(EVENTO_RECEBIDO, { token: 'token-falso' }) },
      { nome: 'token parecido (prefixo)', req: requisicaoWebhook(EVENTO_RECEBIDO, { token: TOKEN_WEBHOOK.slice(0, -1) }) },
      { nome: 'sem header asaas-access-token', req: requisicaoWebhook(EVENTO_RECEBIDO, { token: null }) },
      { nome: 'token vazio', req: requisicaoWebhook(EVENTO_RECEBIDO, { token: '' }) },
      {
        nome: 'token no header errado (Authorization)',
        req: requisicaoWebhook(EVENTO_RECEBIDO, { token: null, headers: { Authorization: `Bearer ${TOKEN_WEBHOOK}` } }),
      },
      { nome: 'API key usada como token do webhook', req: requisicaoWebhook(EVENTO_RECEBIDO, { token: SEGREDO_API }) },
    ]

    for (const { nome, req } of tentativas) {
      const resp = await handler(req)
      const corpo = await json(resp)
      expect(resp.status, nome).toBe(401)
      expect(corpo, nome).toEqual(GOLDEN_FALSIFICADO)
      expect(JSON.stringify(corpo), nome).not.toContain(SEGREDO_API)
      expect(JSON.stringify(corpo), nome).not.toContain(TOKEN_WEBHOOK)
    }

    expect(roteiro.pedidos).toEqual([])
    expect(b.totalChamadas()).toBe(0)
  })

  it('sem ASAAS_API_KEY (ou sem token/banco) responde nao_configurado sem tocar em nada', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([])

    const semChave = criarHandler({ asaas: null, banco: b.banco, webhookToken: TOKEN_WEBHOOK })
    const resp1 = await semChave(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(resp1.status).toBe(200)
    expect(await json(resp1)).toEqual({
      status: 'nao_configurado',
      mensagem: 'Webhook não configurado no servidor.',
    })

    const semToken = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: b.banco, webhookToken: '' })
    const resp2 = await semToken(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(resp2.status).toBe(200)
    expect(await json(resp2)).toEqual({
      status: 'nao_configurado',
      mensagem: 'Webhook não configurado no servidor.',
    })

    const semBanco = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: null, webhookToken: TOKEN_WEBHOOK })
    const resp3 = await semBanco(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(resp3.status).toBe(200)
    expect(await json(resp3)).toEqual({
      status: 'nao_configurado',
      mensagem: 'Webhook não configurado no servidor.',
    })

    expect(roteiro.pedidos).toEqual([])
    expect(b.totalChamadas()).toBe(0)
  })

  it('valida método, JSON e formato do evento antes de registrar', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([])
    const handler = handlerCom(b, roteiro.fetch)

    const opcoes = await handler(new Request('https://projeto.supabase.co/functions/v1/webhook-cobranca', { method: 'OPTIONS' }))
    expect(opcoes.status).toBe(204)
    const get = await handler(new Request('https://projeto.supabase.co/functions/v1/webhook-cobranca', { method: 'GET' }))
    expect(get.status).toBe(405)

    const jsonRuim = await handler(requisicaoWebhook('{quebrado'))
    expect(jsonRuim.status).toBe(400)
    const lista = await handler(requisicaoWebhook([EVENTO_RECEBIDO]))
    expect(lista.status).toBe(400)
    const semTipo = await handler(requisicaoWebhook({ id: 'evt_x' }))
    expect(semTipo.status).toBe(400)
    expect(await json(semTipo)).toEqual({ erro: 'Evento sem id ou tipo.' })
    const semEvento = await handler(requisicaoWebhook({ event: 'PAYMENT_RECEIVED', payment: { id: 'pay_x' } }))
    expect(semEvento.status).toBe(400)
    const pagamentoSemId = await handler(requisicaoWebhook({ id: 'evt_x', event: 'PAYMENT_RECEIVED', payment: {} }))
    expect(pagamentoSemId.status).toBe(400)
    expect(await json(pagamentoSemId)).toEqual({ erro: 'Evento de pagamento sem o id da cobrança.' })
    const assinaturaSemId = await handler(requisicaoWebhook({ id: 'evt_x', event: 'SUBSCRIPTION_DELETED', subscription: {} }))
    expect(assinaturaSemId.status).toBe(400)
    expect(await json(assinaturaSemId)).toEqual({ erro: 'Evento de assinatura sem o id da assinatura.' })

    expect(b.totalChamadas()).toBe(0)
    expect(roteiro.pedidos).toEqual([])
  })
})

describe('webhook-cobranca — pagamento confirmado após revalidação (golden files)', () => {
  it('reconsulta o pagamento no Asaas e só então prorroga (PAYMENT_RECEIVED)', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }])
    const handler = handlerCom(b, roteiro.fetch)

    const resp = await handler(requisicaoWebhook(EVENTO_RECEBIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual(GOLDEN_CONFIRMADO)
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO_API)
    expect(JSON.stringify(corpo)).not.toContain(TOKEN_WEBHOOK)

    // Revalidação na API do Asaas: GET /payments/{id} no sandbox com a API key só no header.
    expect(roteiro.pedidos).toHaveLength(1)
    expect(roteiro.pedidos[0].url).toBe(`${ASAAS_SANDBOX_URL}/payments/pay_webhook_001`)
    expect(roteiro.pedidos[0].metodo).toBe('GET')
    expect(roteiro.pedidos[0].headers.get('access_token')).toBe(SEGREDO_API)
    expect(roteiro.pedidos[0].headers.get('User-Agent')).toBe('ERP-Galpao/1.0')
    expect(roteiro.pedidos[0].corpo).toBeNull()

    expect(b.chamadas.registrar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      tipo: 'PAYMENT_RECEIVED',
      empresaId: null,
      pagamentoId: 'pay_webhook_001',
      assinaturaId: 'sub_golden_001',
      payload: EVENTO_RECEBIDO,
    }])
    expect(b.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: EMPRESA_ID,
    }])
    expect(b.chamadas.confirmar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_webhook_001',
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      valor: 79.9,
      pagoEm: '2026-12-16',
    }])
    expect(b.chamadas.marcar).toEqual([])
    expect(b.chamadas.estornar).toEqual([])
    expect(b.chamadas.cancelar).toEqual([])
    expect(b.chamadas.cancelarAssinatura).toEqual([])
  })

  it('PAYMENT_CONFIRMED do mesmo pagamento é processado como ja_aplicado (não prorroga 2x)', async () => {
    const b = bancoFalso({ resultadoConfirmar: RESULTADO_JA_APLICADO })
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_CONFIRMADO }])
    const handler = handlerCom(b, roteiro.fetch)

    const resp = await handler(requisicaoWebhook(EVENTO_CONFIRMADO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual({
      status: 'processado',
      evento_id: 'evt_webhook_confirmado_001',
      resultado: 'ja_aplicado',
      empresa_id: EMPRESA_ID,
      assinatura: {
        status: 'ativa',
        status_anterior: 'ativa',
        pago_ate: '2027-01-16T12:00:00.000Z',
        pago_ate_anterior: '2027-01-16T12:00:00.000Z',
        alterado: false,
      },
    })
    expect(b.chamadas.confirmar).toHaveLength(1)
    expect(b.chamadas.confirmar[0]).toMatchObject({
      eventoId: 'evt_webhook_confirmado_001',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_webhook_001',
      assinaturaId: 'sub_golden_001',
    })
    expect(roteiro.pedidos).toHaveLength(1)
    expect(roteiro.pedidos[0].url).toBe(`${ASAAS_SANDBOX_URL}/payments/pay_webhook_001`)
  })

  it('não prorroga quando o Asaas não confirma o pagamento (payload sozinho não vale)', async () => {
    // Payload diz RECEIVED, mas a API diz PENDING: fica pendente de conciliação.
    const pendente = bancoFalso()
    const roteiroPendente = fetchGravado([{ corpo: ASAAS_PAG_PENDENTE }])
    const resp1 = await handlerCom(pendente, roteiroPendente.fetch)(requisicaoWebhook(EVENTO_PENDENTE))
    expect(resp1.status).toBe(200)
    expect(await json(resp1)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_pendente_001',
      motivo: 'status_nao_confirmado',
    })
    expect(pendente.chamadas.registrar).toHaveLength(1)
    expect(pendente.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_pendente_001',
      resultado: 'pendente_conciliacao',
      empresaId: null,
      processado: false,
    }])
    expect(pendente.chamadas.resolver).toEqual([])
    expect(pendente.chamadas.confirmar).toEqual([])

    // Payload diz RECEIVED, mas a API diz REFUNDED: também não prorroga.
    const estornado = bancoFalso()
    const roteiroEstornado = fetchGravado([{ corpo: { ...ASAAS_PAG_PENDENTE, status: 'REFUNDED' } }])
    const resp2 = await handlerCom(estornado, roteiroEstornado.fetch)(requisicaoWebhook(EVENTO_PENDENTE))
    expect(await json(resp2)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_pendente_001',
      motivo: 'status_nao_confirmado',
    })
    expect(estornado.chamadas.confirmar).toEqual([])

    // Resposta da API com outro id de pagamento: dados divergentes, não prorroga.
    const divergente = bancoFalso()
    const roteiroDivergente = fetchGravado([{ corpo: { ...ASAAS_PAG_RECEBIDO, id: 'pay_outro' } }])
    const resp3 = await handlerCom(divergente, roteiroDivergente.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(await json(resp3)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_recebido_001',
      motivo: 'dados_divergentes',
    })
    expect(divergente.chamadas.confirmar).toEqual([])

    // Payload aponta assinatura diferente da revalidada na API: dados divergentes.
    const eventoDivergente = structuredClone(EVENTO_RECEBIDO) as { payment: Record<string, unknown> }
    eventoDivergente.payment.subscription = 'sub_outra'
    const divergenteSub = bancoFalso()
    const roteiroSub = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }])
    const resp4 = await handlerCom(divergenteSub, roteiroSub.fetch)(requisicaoWebhook(eventoDivergente))
    expect(await json(resp4)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_recebido_001',
      motivo: 'dados_divergentes',
    })
    expect(divergenteSub.chamadas.confirmar).toEqual([])
  })

  it('empresa não identificada fica pendente para conciliação sem prorrogar', async () => {
    const b = bancoFalso({ empresaId: null })
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_recebido_001',
      motivo: 'empresa_nao_encontrada',
    })
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      resultado: 'pendente_conciliacao',
      empresaId: null,
      processado: false,
    }])
    expect(b.chamadas.confirmar).toEqual([])
  })
})

describe('webhook-cobranca — evento duplicado (dedup, não prorroga 2x)', () => {
  it('evento repetido devolve duplicado e não reconsulta nem prorroga (golden file)', async () => {
    const b = bancoFalso({ eventoNovo: false })
    const roteiro = fetchGravado([])
    const handler = handlerCom(b, roteiro.fetch)

    const resp = await handler(requisicaoWebhook(EVENTO_RECEBIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual(GOLDEN_DUPLICADO)
    expect(roteiro.pedidos).toEqual([])
    expect(b.chamadas.registrar).toHaveLength(1)
    expect(b.chamadas.resolver).toEqual([])
    expect(b.chamadas.confirmar).toEqual([])
    expect(b.chamadas.estornar).toEqual([])
    expect(b.chamadas.marcar).toEqual([])
  })

  it('duas entregas do mesmo evento: a primeira processa, a segunda só deduplica', async () => {
    const b = bancoFalso()
    const vistos = new Set<string>()
    const bancoComDedup: BancoWebhook = {
      registrarEvento: async (evento) => {
        if (vistos.has(evento.eventoId)) {
          b.chamadas.registrar.push(evento)
          return false
        }
        vistos.add(evento.eventoId)
        return b.banco.registrarEvento(evento)
      },
      resolverEmpresa: ids => b.banco.resolverEmpresa(ids),
      marcarEvento: (eventoId, resultado, empresaId, processado) => b.banco.marcarEvento(eventoId, resultado, empresaId, processado),
      confirmarPagamento: dados => b.banco.confirmarPagamento(dados),
      estornarPagamento: dados => b.banco.estornarPagamento(dados),
      cancelarPagamento: dados => b.banco.cancelarPagamento(dados),
      cancelarAssinatura: dados => b.banco.cancelarAssinatura(dados),
    }
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }])
    const handler = criarHandler({ asaas: clienteAsaas(roteiro.fetch), banco: bancoComDedup, webhookToken: TOKEN_WEBHOOK })

    const primeira = await handler(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(primeira.status).toBe(200)
    expect(await json(primeira)).toEqual(GOLDEN_CONFIRMADO)

    const segunda = await handler(requisicaoWebhook(EVENTO_RECEBIDO))
    expect(segunda.status).toBe(200)
    expect(await json(segunda)).toEqual(GOLDEN_DUPLICADO)

    expect(b.chamadas.registrar).toHaveLength(2)
    expect(b.chamadas.confirmar).toHaveLength(1)
    expect(roteiro.pedidos).toHaveLength(1)
  })
})

describe('webhook-cobranca — estorno e cancelamento com estado claro', () => {
  it('PAYMENT_REFUNDED revalida no Asaas e estorna revertendo a assinatura (golden file)', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_ESTORNADO }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_ESTORNADO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual(GOLDEN_ESTORNO)
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO_API)
    expect(JSON.stringify(corpo)).not.toContain(TOKEN_WEBHOOK)

    expect(roteiro.pedidos).toHaveLength(1)
    expect(roteiro.pedidos[0].url).toBe(`${ASAAS_SANDBOX_URL}/payments/pay_webhook_estorno_001`)
    expect(roteiro.pedidos[0].metodo).toBe('GET')
    expect(b.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: EMPRESA_ID,
    }])
    expect(b.chamadas.estornar).toEqual([{
      eventoId: 'evt_webhook_estorno_001',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_webhook_estorno_001',
      assinaturaId: 'sub_golden_001',
      motivo: 'asaas:refunded',
    }])
    expect(b.chamadas.confirmar).toEqual([])
    expect(b.chamadas.marcar).toEqual([])
  })

  it('não estorna quando a revalidação no Asaas não confirma o estorno', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([{ corpo: { ...ASAAS_PAG_ESTORNADO, status: 'RECEIVED' } }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_ESTORNADO))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_estorno_001',
      motivo: 'status_nao_estornado',
    })
    expect(b.chamadas.estornar).toEqual([])
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_estorno_001',
      resultado: 'pendente_conciliacao',
      empresaId: null,
      processado: false,
    }])
  })

  it('PAYMENT_DELETED confirmado (404 ou deleted=true) cancela a cobrança sem tocar na assinatura', async () => {
    // 404 no Asaas confirma que a cobrança removida não existe mais; empresa resolvida pelos ids do payload.
    const b404 = bancoFalso()
    const roteiro404 = fetchGravado([{ status: 404, corpo: ASAAS_ERRO_404 }])
    const resp404 = await handlerCom(b404, roteiro404.fetch)(requisicaoWebhook(EVENTO_EXCLUIDO))
    expect(resp404.status).toBe(200)
    expect(await json(resp404)).toEqual({
      status: 'processado',
      evento_id: 'evt_webhook_excluido_001',
      resultado: 'cobranca_cancelada',
      empresa_id: EMPRESA_ID,
      assinatura: {
        status: 'ativa',
        status_anterior: 'ativa',
        pago_ate: '2027-01-16T12:00:00.000Z',
        pago_ate_anterior: '2027-01-16T12:00:00.000Z',
        alterado: false,
      },
    })
    expect(b404.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: null,
    }])
    expect(b404.chamadas.cancelar).toEqual([{
      eventoId: 'evt_webhook_excluido_001',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_webhook_excluido_001',
      assinaturaId: 'sub_golden_001',
    }])
    expect(b404.chamadas.confirmar).toEqual([])

    // 200 com deleted=true também confirma o cancelamento da cobrança.
    const bDeletado = bancoFalso()
    const roteiroDeletado = fetchGravado([{ corpo: ASAAS_PAG_EXCLUIDO }])
    const respDeletado = await handlerCom(bDeletado, roteiroDeletado.fetch)(requisicaoWebhook(EVENTO_EXCLUIDO))
    expect(respDeletado.status).toBe(200)
    expect(await json(respDeletado)).toMatchObject({ status: 'processado', resultado: 'cobranca_cancelada' })
    expect(bDeletado.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: EMPRESA_ID,
    }])
    expect(bDeletado.chamadas.cancelar).toHaveLength(1)

    // Se o Asaas ainda devolve a cobrança viva (não removida), não cancela: fica pendente.
    const bViva = bancoFalso()
    const roteiroViva = fetchGravado([{ corpo: { ...ASAAS_PAG_RECEBIDO, id: 'pay_webhook_excluido_001', deleted: false, status: 'RECEIVED' } }])
    const respViva = await handlerCom(bViva, roteiroViva.fetch)(requisicaoWebhook(EVENTO_EXCLUIDO))
    expect(await json(respViva)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_excluido_001',
      motivo: 'status_nao_cancelado',
    })
    expect(bViva.chamadas.cancelar).toEqual([])
  })

  it('SUBSCRIPTION_DELETED/INACTIVATED revalida a assinatura e cancela com status claro', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([{ corpo: ASAAS_ASSINATURA_INATIVA }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_ASSINATURA))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual({
      status: 'processado',
      evento_id: 'evt_webhook_assinatura_001',
      resultado: 'assinatura_cancelada',
      empresa_id: EMPRESA_ID,
      assinatura: {
        status: 'cancelada',
        status_anterior: 'ativa',
        pago_ate: '2027-01-16T12:00:00.000Z',
        pago_ate_anterior: '2027-01-16T12:00:00.000Z',
        alterado: true,
      },
    })
    expect(roteiro.pedidos).toHaveLength(1)
    expect(roteiro.pedidos[0].url).toBe(`${ASAAS_SANDBOX_URL}/subscriptions/sub_golden_001`)
    expect(roteiro.pedidos[0].metodo).toBe('GET')
    expect(b.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: EMPRESA_ID,
    }])
    expect(b.chamadas.cancelarAssinatura).toEqual([{
      eventoId: 'evt_webhook_assinatura_001',
      empresaId: EMPRESA_ID,
      assinaturaId: 'sub_golden_001',
      motivo: 'subscription_deleted',
    }])
    expect(b.chamadas.confirmar).toEqual([])
    expect(b.chamadas.estornar).toEqual([])

    // 404 no Asaas confirma assinatura removida; empresa resolvida pelo id da assinatura do payload.
    const b404 = bancoFalso()
    const roteiro404 = fetchGravado([{ status: 404, corpo: ASAAS_ERRO_404 }])
    const resp404 = await handlerCom(b404, roteiro404.fetch)(requisicaoWebhook(EVENTO_ASSINATURA))
    expect(await json(resp404)).toMatchObject({ status: 'processado', resultado: 'assinatura_cancelada' })
    expect(b404.chamadas.resolver).toEqual([{
      assinaturaId: 'sub_golden_001',
      customerId: 'cus_golden_001',
      externalReference: null,
    }])
    expect(b404.chamadas.cancelarAssinatura).toHaveLength(1)

    // Se a assinatura revalidada continua ACTIVE, não cancela: fica pendente.
    const bAtiva = bancoFalso()
    const roteiroAtiva = fetchGravado([{ corpo: { ...ASAAS_ASSINATURA_INATIVA, status: 'ACTIVE' } }])
    const respAtiva = await handlerCom(bAtiva, roteiroAtiva.fetch)(requisicaoWebhook(EVENTO_ASSINATURA))
    expect(await json(respAtiva)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_assinatura_001',
      motivo: 'status_inconclusivo',
    })
    expect(bAtiva.chamadas.cancelarAssinatura).toEqual([])
  })
})

describe('webhook-cobranca — API fora (fila para conciliação futura)', () => {
  it('API do Asaas fora deixa o evento pendente de conciliação e não prorroga (golden file)', async () => {
    const b = bancoFalso()
    const fora = fetchFora()
    const resp = await handlerCom(b, fora.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))
    const corpo = await json(resp)

    expect(resp.status).toBe(200)
    expect(corpo).toEqual(GOLDEN_API_FORA)
    expect(JSON.stringify(corpo)).not.toContain(SEGREDO_API)

    expect(fora.chamadas()).toBe(1)
    expect(b.chamadas.registrar).toHaveLength(1)
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      resultado: 'pendente_conciliacao',
      empresaId: null,
      processado: false,
    }])
    expect(b.chamadas.resolver).toEqual([])
    expect(b.chamadas.confirmar).toEqual([])
  })

  it('Asaas respondendo 503 também vira pendente de conciliação (sem prorrogar)', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([{ status: 503, corpo: ASAAS_ERRO_500 }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual(GOLDEN_API_FORA)
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      resultado: 'pendente_conciliacao',
      empresaId: null,
      processado: false,
    }])
    expect(b.chamadas.confirmar).toEqual([])
  })

  it('falha ao registrar o evento devolve 503 para o Asaas reenviar, sem chamar o Asaas', async () => {
    const b = bancoFalso({ erroRegistrar: new ErroBanco(502, 'Não foi possível registrar o evento agora.') })
    const roteiro = fetchGravado([])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))

    expect(resp.status).toBe(503)
    expect(await json(resp)).toEqual({ erro: 'Não foi possível registrar o evento agora.' })
    expect(roteiro.pedidos).toEqual([])
    expect(b.chamadas.registrar).toHaveLength(1)
    expect(b.chamadas.confirmar).toEqual([])
    expect(b.chamadas.marcar).toEqual([])
  })

  it('falha na RPC de processamento deixa o evento na fila como pendente de conciliação', async () => {
    const b = bancoFalso({ erroConfirmar: new ErroBanco(502, 'Não foi possível confirmar o pagamento agora.') })
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_RECEBIDO))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual({
      status: 'pendente_conciliacao',
      evento_id: 'evt_webhook_recebido_001',
      motivo: 'erro_banco',
    })
    expect(b.chamadas.confirmar).toHaveLength(1)
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_recebido_001',
      resultado: 'pendente_conciliacao',
      empresaId: EMPRESA_ID,
      processado: false,
    }])
  })
})

describe('webhook-cobranca — eventos fora do escopo', () => {
  it('evento não tratado é registrado e marcado como ignorado sem chamar o Asaas', async () => {
    const b = bancoFalso()
    const roteiro = fetchGravado([])
    const resp = await handlerCom(b, roteiro.fetch)(requisicaoWebhook(EVENTO_IGNORADO))

    expect(resp.status).toBe(200)
    expect(await json(resp)).toEqual({
      status: 'ignorado',
      evento_id: 'evt_webhook_ignorado_001',
      evento: 'PAYMENT_CREATED',
    })
    expect(roteiro.pedidos).toEqual([])
    expect(b.chamadas.registrar).toEqual([{
      eventoId: 'evt_webhook_ignorado_001',
      tipo: 'PAYMENT_CREATED',
      empresaId: null,
      pagamentoId: 'pay_webhook_criado_001',
      assinaturaId: 'sub_golden_001',
      payload: EVENTO_IGNORADO,
    }])
    expect(b.chamadas.marcar).toEqual([{
      eventoId: 'evt_webhook_ignorado_001',
      resultado: 'ignorado',
      empresaId: null,
      processado: true,
    }])
    expect(b.chamadas.resolver).toEqual([])
    expect(b.chamadas.confirmar).toEqual([])
  })
})

describe('webhook-cobranca — gateway Supabase (PostgREST) e cliente Asaas com golden files', () => {
  it('BancoWebhookHttp chama as RPCs com a service role e mapeia os parâmetros', async () => {
    const roteiro = fetchGravado([
      { corpo: true },
      { corpo: false },
      { corpo: EMPRESA_ID },
      { corpo: null },
      { corpo: true },
      { corpo: RESULTADO_CONFIRMADO },
      { corpo: RESULTADO_ESTORNO },
      { corpo: RESULTADO_CANCELADO },
      { corpo: RESULTADO_ASSINATURA_CANCELADA },
    ])
    const banco = new BancoWebhookHttp({
      url: 'https://projeto.supabase.co/',
      serviceRoleKey: SERVICE_ROLE,
      fetch: roteiro.fetch,
    })

    await expect(banco.registrarEvento({
      eventoId: 'evt_1',
      tipo: 'PAYMENT_RECEIVED',
      pagamentoId: 'pay_1',
      assinaturaId: 'sub_1',
      payload: EVENTO_RECEBIDO,
    })).resolves.toBe(true)
    expect(roteiro.pedidos[0]).toMatchObject({
      url: 'https://projeto.supabase.co/rest/v1/rpc/cobranca_evento_registrar',
      metodo: 'POST',
      corpo: {
        p_evento_id: 'evt_1',
        p_tipo: 'PAYMENT_RECEIVED',
        p_empresa: null,
        p_asaas_pagamento_id: 'pay_1',
        p_asaas_assinatura_id: 'sub_1',
        p_payload: EVENTO_RECEBIDO,
      },
    })
    expect(roteiro.pedidos[0].headers.get('apikey')).toBe(SERVICE_ROLE)
    expect(roteiro.pedidos[0].headers.get('authorization')).toBe(`Bearer ${SERVICE_ROLE}`)

    // Evento repetido: a RPC devolve false (dedup no banco).
    await expect(banco.registrarEvento({ eventoId: 'evt_1', tipo: 'PAYMENT_RECEIVED', payload: {} })).resolves.toBe(false)
    expect(roteiro.pedidos[1].corpo).toMatchObject({ p_evento_id: 'evt_1', p_asaas_pagamento_id: null, p_asaas_assinatura_id: null })

    await expect(banco.resolverEmpresa({
      assinaturaId: 'sub_1',
      customerId: 'cus_1',
      externalReference: EMPRESA_ID,
    })).resolves.toBe(EMPRESA_ID)
    expect(roteiro.pedidos[2].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_empresa_por_asaas')
    expect(roteiro.pedidos[2].corpo).toEqual({
      p_assinatura_id: 'sub_1',
      p_customer_id: 'cus_1',
      p_external_reference: EMPRESA_ID,
    })

    await expect(banco.resolverEmpresa({})).resolves.toBeNull()
    expect(roteiro.pedidos[3].corpo).toEqual({ p_assinatura_id: null, p_customer_id: null, p_external_reference: null })

    await expect(banco.marcarEvento('evt_1', 'pendente_conciliacao', EMPRESA_ID, false)).resolves.toBe(true)
    expect(roteiro.pedidos[4].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_evento_marcar')
    expect(roteiro.pedidos[4].corpo).toEqual({
      p_evento_id: 'evt_1',
      p_resultado: 'pendente_conciliacao',
      p_empresa: EMPRESA_ID,
      p_processado: false,
    })

    await expect(banco.confirmarPagamento({
      eventoId: 'evt_1',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_1',
      assinaturaId: 'sub_1',
      customerId: 'cus_1',
      valor: 79.9,
      pagoEm: '2026-12-16',
    })).resolves.toEqual(RESULTADO_CONFIRMADO)
    expect(roteiro.pedidos[5].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_pagamento_confirmar')
    expect(roteiro.pedidos[5].corpo).toEqual({
      p_evento_id: 'evt_1',
      p_empresa: EMPRESA_ID,
      p_asaas_pagamento_id: 'pay_1',
      p_asaas_assinatura_id: 'sub_1',
      p_asaas_customer_id: 'cus_1',
      p_valor: 79.9,
      p_pago_em: '2026-12-16',
    })

    await expect(banco.estornarPagamento({
      eventoId: 'evt_2',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_2',
      assinaturaId: 'sub_1',
      motivo: 'asaas:refunded',
    })).resolves.toEqual(RESULTADO_ESTORNO)
    expect(roteiro.pedidos[6].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_pagamento_estornar')
    expect(roteiro.pedidos[6].corpo).toEqual({
      p_evento_id: 'evt_2',
      p_empresa: EMPRESA_ID,
      p_asaas_pagamento_id: 'pay_2',
      p_asaas_assinatura_id: 'sub_1',
      p_motivo: 'asaas:refunded',
    })

    await expect(banco.cancelarPagamento({
      eventoId: 'evt_3',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_3',
      assinaturaId: 'sub_1',
    })).resolves.toEqual(RESULTADO_CANCELADO)
    expect(roteiro.pedidos[7].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_pagamento_cancelar')
    expect(roteiro.pedidos[7].corpo).toEqual({
      p_evento_id: 'evt_3',
      p_empresa: EMPRESA_ID,
      p_asaas_pagamento_id: 'pay_3',
      p_asaas_assinatura_id: 'sub_1',
    })

    await expect(banco.cancelarAssinatura({
      eventoId: 'evt_4',
      empresaId: EMPRESA_ID,
      assinaturaId: 'sub_1',
      motivo: 'subscription_deleted',
    })).resolves.toEqual(RESULTADO_ASSINATURA_CANCELADA)
    expect(roteiro.pedidos[8].url).toBe('https://projeto.supabase.co/rest/v1/rpc/cobranca_assinatura_cancelar')
    expect(roteiro.pedidos[8].corpo).toEqual({
      p_evento_id: 'evt_4',
      p_empresa: EMPRESA_ID,
      p_asaas_assinatura_id: 'sub_1',
      p_motivo: 'subscription_deleted',
    })
  })

  it('BancoWebhookHttp mapeia erros sem vazar a service role e recusa respostas malformadas', async () => {
    const bancoCom = (resposta: RespostaRoteiro | 'rede') => new BancoWebhookHttp({
      url: 'https://projeto.supabase.co',
      serviceRoleKey: SERVICE_ROLE,
      fetch: resposta === 'rede'
        ? fetchFora().fetch
        : fetchGravado([resposta]).fetch,
    })

    const negado = bancoCom({ status: 403, corpo: POSTGREST_PERMISSAO })
    let capturado: unknown
    try {
      await negado.registrarEvento({ eventoId: 'evt_1', tipo: 'PAYMENT_RECEIVED', payload: {} })
    } catch (erro) {
      capturado = erro
    }
    expect(capturado).toBeInstanceOf(ErroBanco)
    expect(capturado).toMatchObject({ status: 403 })
    expect(String((capturado as Error).message)).not.toContain(SERVICE_ROLE)

    const interno = bancoCom({ status: 500, corpo: { message: `detalhe interno ${SERVICE_ROLE}` } })
    let erroInterno: unknown
    try {
      await interno.registrarEvento({ eventoId: 'evt_1', tipo: 'PAYMENT_RECEIVED', payload: {} })
    } catch (erro) {
      erroInterno = erro
    }
    expect(erroInterno).toMatchObject({ status: 502, message: 'Não foi possível registrar o evento agora.' })
    expect(String((erroInterno as Error).message)).not.toContain(SERVICE_ROLE)

    await expect(bancoCom('rede').confirmarPagamento({
      eventoId: 'evt_1',
      empresaId: EMPRESA_ID,
      pagamentoId: 'pay_1',
    })).rejects.toMatchObject({ status: 502, message: 'Não foi possível confirmar o pagamento agora.' })

    await expect(bancoCom({ corpo: 'sim' }).registrarEvento({ eventoId: 'evt_1', tipo: 'X', payload: {} }))
      .rejects.toMatchObject({ status: 502, message: 'Resposta inesperada do servidor.' })
    await expect(bancoCom({ corpo: 123 }).resolverEmpresa({ assinaturaId: 'sub_1' }))
      .rejects.toMatchObject({ status: 502, message: 'Resposta inesperada do servidor.' })
    await expect(bancoCom({ corpo: {} }).confirmarPagamento({ eventoId: 'evt_1', empresaId: EMPRESA_ID, pagamentoId: 'pay_1' }))
      .rejects.toMatchObject({ status: 502, message: 'Resposta inesperada do servidor.' })

    expect(() => new BancoWebhookHttp({ url: 'http://local', serviceRoleKey: SERVICE_ROLE })).toThrow('HTTPS')
    expect(() => new BancoWebhookHttp({ url: 'https://projeto.supabase.co', serviceRoleKey: '  ' })).toThrow('Chave do Supabase ausente')
  })

  it('ClienteAsaasHttp consulta pagamento/assinatura por GET no sandbox com a API key só no header', async () => {
    const roteiro = fetchGravado([{ corpo: ASAAS_PAG_RECEBIDO }, { corpo: ASAAS_ASSINATURA_INATIVA }])
    const cliente = new ClienteAsaasHttp({ apiKey: SEGREDO_API, fetch: roteiro.fetch })

    await expect(cliente.consultarPagamento('pay_webhook_001')).resolves.toEqual({
      id: 'pay_webhook_001',
      status: 'RECEIVED',
      subscription: 'sub_golden_001',
      customer: 'cus_golden_001',
      externalReference: EMPRESA_ID,
      value: 79.9,
      paymentDate: '2026-12-16',
      confirmedDate: '2026-12-16',
      dueDate: '2026-12-16',
      deleted: false,
    })
    expect(roteiro.pedidos[0]).toMatchObject({
      url: `${ASAAS_SANDBOX_URL}/payments/pay_webhook_001`,
      metodo: 'GET',
      corpo: null,
    })
    expect(roteiro.pedidos[0].headers.get('access_token')).toBe(SEGREDO_API)
    expect(roteiro.pedidos[0].headers.get('User-Agent')).toBe('ERP-Galpao/1.0')

    await expect(cliente.consultarAssinatura('sub_golden_001')).resolves.toEqual({
      id: 'sub_golden_001',
      status: 'INACTIVE',
      deleted: false,
      customer: 'cus_golden_001',
      externalReference: EMPRESA_ID,
    })
    expect(roteiro.pedidos[1]).toMatchObject({
      url: `${ASAAS_SANDBOX_URL}/subscriptions/sub_golden_001`,
      metodo: 'GET',
      corpo: null,
    })
    expect(roteiro.pedidos[1].headers.get('access_token')).toBe(SEGREDO_API)
  })

  it('ClienteAsaasHttp normaliza 404, 503, rede e resposta inválida sem carregar a API key', async () => {
    const clienteCom = (resposta: RespostaRoteiro | 'rede') => new ClienteAsaasHttp({
      apiKey: SEGREDO_API,
      fetch: resposta === 'rede'
        ? fetchFora().fetch
        : fetchGravado([resposta]).fetch,
    })

    let erro404: unknown
    try {
      await clienteCom({ status: 404, corpo: ASAAS_ERRO_404 }).consultarPagamento('pay_x')
    } catch (erro) {
      erro404 = erro
    }
    expect(erro404).toBeInstanceOf(ErroAsaas)
    expect(erro404).toMatchObject({ status: 404, codigo: 'not_found', message: 'Cobrança não encontrada.' })
    expect(String((erro404 as Error).message)).not.toContain(SEGREDO_API)

    await expect(clienteCom({ status: 503, corpo: ASAAS_ERRO_500 }).consultarPagamento('pay_x'))
      .rejects.toMatchObject({ status: 503, codigo: 'internal_error' })
    await expect(clienteCom('rede').consultarPagamento('pay_x'))
      .rejects.toMatchObject({ status: 0, codigo: 'rede' })
    await expect(clienteCom({ corpo: { id: 'pay_x' } }).consultarPagamento('pay_x'))
      .rejects.toMatchObject({ status: 502, codigo: 'resposta_invalida' })
    await expect(clienteCom({ corpo: { status: 'INACTIVE' } }).consultarAssinatura('sub_x'))
      .rejects.toMatchObject({ status: 502, codigo: 'resposta_invalida' })

    expect(() => new ClienteAsaasHttp({ apiKey: '   ' })).toThrow('API key do Asaas ausente.')
    expect(() => new ClienteAsaasHttp({ apiKey: 'x', baseUrl: 'http://asaas.local/v3' })).toThrow('HTTPS')
  })

  it('fontes e golden files não têm VITE_, .env, chave/token embutidos nem segredo vazado', () => {
    const pasta = new URL('./', import.meta.url)
    const fontes = ['index.ts', 'asaas.ts', 'banco.ts', 'handler.ts']
    for (const arquivo of fontes) {
      const texto = readFileSync(new URL(arquivo, pasta), 'utf8')
      expect(texto, `${arquivo} não pode ler VITE_*`).not.toMatch(/VITE_/)
    }
    const textos = fontes.map(a => readFileSync(new URL(a, pasta), 'utf8')).join('\n')
    expect(textos).toContain('ASAAS_API_KEY')
    expect(textos).toContain('ASAAS_WEBHOOK_TOKEN')
    expect(textos).toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(textos).not.toContain(SEGREDO_API)
    expect(textos).not.toContain(TOKEN_WEBHOOK)

    const arquivos = readdirSync(pasta)
    expect(arquivos.filter(a => /^\.env|\.dev\.vars$/i.test(a))).toEqual([])

    const pastaFixtures = new URL('./fixtures/', import.meta.url)
    for (const nome of readdirSync(pastaFixtures)) {
      const conteudo = readFileSync(new URL(nome, pastaFixtures), 'utf8')
      expect(conteudo, `${nome} não pode conter segredo`).not.toContain(SEGREDO_API)
      expect(conteudo, `${nome} não pode conter o token do webhook`).not.toContain(TOKEN_WEBHOOK)
    }
  })
})
