import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ErroBanco, type BancoWebhookFiscal, type DadosResultadoWebhook, type EventoFiscalNovo, type RegistroEventoFiscal, type ResultadoWebhook } from './banco.ts'
import { assinaturasIguaisTempoConstante, calcularAssinaturaNotaas, criarHandler } from './handler.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const EMPRESA_ID = '11111111-1111-4111-8111-111111111111'
const SECRET = 'segredo-webhook-notaas-golden-com-mais-de-32-caracteres-001'
const ISSUED = fixture<Record<string, unknown>>('nfce-issued.json')
const ERROR = fixture<Record<string, unknown>>('nfce-error.json')
const CANCELLED = fixture<Record<string, unknown>>('nfce-cancelled.json')
const GOLDEN_PROCESSADO = fixture<Record<string, unknown>>('golden-webhook-processado.json')
const GOLDEN_DUPLICADO = fixture<Record<string, unknown>>('golden-webhook-duplicado.json')
const GOLDEN_FALSIFICADO = fixture<Record<string, unknown>>('golden-webhook-falsificado.json')
const GOLDEN_NAO_CONFIGURADO = fixture<Record<string, unknown>>('golden-webhook-nao-configurado.json')

function assinar(corpo: string, segredo = SECRET): string {
  const hex = createHmac('sha256', segredo).update(corpo, 'utf8').digest('hex')
  return `sha256=${hex}`
}

interface EstadoBancoWebhook {
  evento?: Partial<RegistroEventoFiscal> | Error
  resultado?: Partial<ResultadoWebhook> | Error
}

function bancoFalso(estado: EstadoBancoWebhook = {}) {
  const eventos = new Map<string, { processado: boolean; resultado: string | null; invoiceId: string }>()
  const chamadas = {
    registrarEvento: [] as EventoFiscalNovo[],
    registrarResultado: [] as DadosResultadoWebhook[],
  }
  const banco: BancoWebhookFiscal = {
    async registrarEvento(evento) {
      chamadas.registrarEvento.push(evento)
      if (estado.evento instanceof Error) throw estado.evento
      if (estado.evento !== undefined) {
        return {
          novo: estado.evento.novo ?? true,
          processado: estado.evento.processado ?? false,
          resultado: estado.evento.resultado ?? null,
        }
      }
      const existente = eventos.get(evento.eventoId)
      if (existente) {
        return { novo: false, processado: existente.processado, resultado: existente.resultado }
      }
      eventos.set(evento.eventoId, { processado: false, resultado: null, invoiceId: evento.invoiceId })
      return { novo: true, processado: false, resultado: null }
    },
    async registrarResultado(dados) {
      chamadas.registrarResultado.push(dados)
      if (estado.resultado instanceof Error) throw estado.resultado
      const padrao: ResultadoWebhook = {
        resultado: dados.status === 'erro' ? 'erro' : dados.status === 'cancelada' ? 'cancelada' : 'emitida',
        evento_id: dados.eventoId,
        invoice_id: dados.invoiceId,
        empresa_id: EMPRESA_ID,
        loja_id: '22222222-2222-4222-8222-222222222222',
        origem: 'venda',
        origem_id: '33333333-3333-4333-8333-333333333333',
      }
      const retorno = { ...padrao, ...(estado.resultado ?? {}) } as ResultadoWebhook
      if (estado.resultado === undefined) {
        const ev = eventos.get(dados.eventoId)
        if (ev) {
          ev.processado = true
          ev.resultado = retorno.resultado
        }
      }
      return retorno
    },
  }
  return { banco, chamadas, eventos }
}

function requisicao(
  corpo: unknown,
  opcoes: { assinatura?: string | null; evento?: string; delivery?: string; segredo?: string } = {},
): Request {
  const texto = typeof corpo === 'string' ? corpo : JSON.stringify(corpo)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (opcoes.assinatura !== null) headers['X-Notaas-Signature'] = opcoes.assinatura ?? assinar(texto, opcoes.segredo ?? SECRET)
  if (opcoes.evento) headers['X-Notaas-Event'] = opcoes.evento
  if (opcoes.delivery) headers['X-Notaas-Delivery'] = opcoes.delivery
  return new Request('https://projeto.supabase.co/functions/v1/webhook-notaas', {
    method: 'POST',
    headers,
    body: texto,
  })
}

async function ler(resp: Response): Promise<Record<string, unknown>> {
  return (await resp.json()) as Record<string, unknown>
}

describe('webhook-notaas — configuração, método e assinatura HMAC', () => {
  it('OPTIONS 204, não-POST 405 e sem segredo/banco responde nao_configurado sem tocar no banco', async () => {
    const { banco, chamadas } = bancoFalso()
    const handler = criarHandler({ banco, webhookSecret: '' })
    const opt = await handler(new Request('https://projeto.supabase.co/functions/v1/webhook-notaas', { method: 'OPTIONS' }))
    expect(opt.status).toBe(204)
    const get = await handler(new Request('https://projeto.supabase.co/functions/v1/webhook-notaas', { method: 'GET' }))
    expect(get.status).toBe(405)
    const r = await handler(requisicao(ISSUED))
    expect(r.status).toBe(200)
    expect(await ler(r)).toEqual(GOLDEN_NAO_CONFIGURADO)
    expect(chamadas.registrarEvento).toHaveLength(0)

    const semBanco = criarHandler({ banco: null, webhookSecret: SECRET })
    expect(await ler(await semBanco(requisicao(ISSUED)))).toEqual(GOLDEN_NAO_CONFIGURADO)
  })

  it('rejeita assinatura ausente, errada, malformada ou de corpo adulterado com 401 ANTES do banco', async () => {
    const { banco, chamadas } = bancoFalso()
    const handler = criarHandler({ banco, webhookSecret: SECRET })
    const casos = [
      requisicao(ISSUED, { assinatura: null }),
      requisicao(ISSUED, { assinatura: 'sha256=' + '0'.repeat(64) }),
      requisicao(ISSUED, { assinatura: 'sha1=abc' }),
      requisicao(ISSUED, { segredo: 'outro-segredo' }),
      requisicao('{"event":"nfce.issued","deliveryId":"adulterado"}', { assinatura: assinar(JSON.stringify(ISSUED)) }),
    ]
    for (const req of casos) {
      const r = await handler(req)
      expect(r.status).toBe(401)
      expect(await ler(r)).toEqual(GOLDEN_FALSIFICADO)
    }
    expect(chamadas.registrarEvento).toHaveLength(0)
    expect(chamadas.registrarResultado).toHaveLength(0)
  })

  it('HMAC via Web Crypto é compatível com Node e a comparação é segura', async () => {
    const corpo = JSON.stringify(ISSUED)
    expect(await calcularAssinaturaNotaas(SECRET, corpo)).toBe(assinar(corpo))
    expect(assinaturasIguaisTempoConstante('aabbcc', 'aabbcc')).toBe(true)
    expect(assinaturasIguaisTempoConstante('aabbcc', 'aabbcd')).toBe(false)
    expect(assinaturasIguaisTempoConstante('aabbcc', 'aabbccdd')).toBe(false)
    expect(assinaturasIguaisTempoConstante('zz', 'zz')).toBe(false)
    expect(assinaturasIguaisTempoConstante('', '')).toBe(false)
  })
})

describe('webhook-notaas — eventos NFC-e e dedup', () => {
  it('nfce.issued válido aplica chave/QR/protocolo via RPC e devolve o golden processado', async () => {
    const { banco, chamadas } = bancoFalso()
    const r = await criarHandler({ banco, webhookSecret: SECRET })(requisicao(ISSUED))
    expect(r.status).toBe(200)
    const body = await ler(r)
    expect(body).toEqual(GOLDEN_PROCESSADO)
    expect(JSON.stringify(body)).not.toContain(SECRET)
    expect(chamadas.registrarEvento).toHaveLength(1)
    expect(chamadas.registrarEvento[0]).toMatchObject({
      eventoId: 'delivery-fixture-001',
      tipo: 'nfce.issued',
      invoiceId: 'inv_fixture_0001',
      payload: ISSUED,
    })
    expect(chamadas.registrarResultado[0]).toEqual({
      eventoId: 'delivery-fixture-001',
      invoiceId: 'inv_fixture_0001',
      status: 'emitida',
      chave: '35261219131243000197650010000000011000000010',
      protocolo: '135260000000001',
      qrcode: 'https://www.nfce.fazenda.sp.gov.br/qrcode?p=fixture',
      mensagem: null,
    })
  })

  it('evento duplicado não chama o resultado de novo', async () => {
    const { banco, chamadas } = bancoFalso()
    const handler = criarHandler({ banco, webhookSecret: SECRET })
    const r1 = await handler(requisicao(ISSUED))
    expect(r1.status).toBe(200)
    expect((await ler(r1)).status).toBe('processado')
    const r2 = await handler(requisicao(ISSUED))
    expect(r2.status).toBe(200)
    expect(await ler(r2)).toEqual(GOLDEN_DUPLICADO)
    expect(chamadas.registrarEvento).toHaveLength(2)
    expect(chamadas.registrarResultado).toHaveLength(1)
  })

  it('aceita tipo e id de entrega pelos cabeçalhos X-Notaas-Event / X-Notaas-Delivery quando ausentes no corpo', async () => {
    const corpoSemEvento = { data: (ISSUED as { data: unknown }).data }
    const texto = JSON.stringify(corpoSemEvento)
    const { banco, chamadas } = bancoFalso()
    const r = await criarHandler({ banco, webhookSecret: SECRET })(
      requisicao(texto, { evento: 'nfce.issued', delivery: 'delivery-header-001' }),
    )
    expect(r.status).toBe(200)
    expect(await ler(r)).toMatchObject({ status: 'processado', evento_id: 'delivery-header-001', resultado: 'emitida' })
    expect(chamadas.registrarEvento[0]).toMatchObject({ eventoId: 'delivery-header-001', tipo: 'nfce.issued' })
  })

  it('nfce.error aplica status erro com motivo e devolve processado', async () => {
    const { banco, chamadas } = bancoFalso()
    const r = await criarHandler({ banco, webhookSecret: SECRET })(requisicao(ERROR))
    expect(r.status).toBe(200)
    expect(await ler(r)).toMatchObject({
      status: 'processado',
      evento_id: 'delivery-fixture-002',
      invoice_id: 'inv_fixture_0002',
      resultado: 'erro',
    })
    expect(chamadas.registrarResultado[0]).toMatchObject({
      status: 'erro',
      mensagem: 'Rejeição 539: Duplicidade de NF-e',
      chave: '35261219131243000197650010000000011000000010',
    })
  })

  it('nfce.cancelled aplica status cancelada com protocolo de cancelamento e justificativa', async () => {
    const { banco, chamadas } = bancoFalso()
    const r = await criarHandler({ banco, webhookSecret: SECRET })(requisicao(CANCELLED))
    expect(r.status).toBe(200)
    expect(await ler(r)).toMatchObject({ status: 'processado', resultado: 'cancelada' })
    expect(chamadas.registrarResultado[0]).toMatchObject({
      status: 'cancelada',
      protocolo: '135260000000002',
      mensagem: 'Cancelamento de teste em homologacao',
      chave: '35261219131243000197650010000000011000000010',
    })
  })

  it('invoice desconhecido e estado ignorado respondem 200 ignorado sem vazar detalhes', async () => {
    const b1 = bancoFalso({ resultado: { resultado: 'invoice_nao_encontrada', empresa_id: null } })
    const r1 = await criarHandler({ banco: b1.banco, webhookSecret: SECRET })(requisicao(ISSUED))
    expect(r1.status).toBe(200)
    expect(await ler(r1)).toMatchObject({ status: 'ignorado', resultado: 'invoice_nao_encontrada' })

    const b2 = bancoFalso({ resultado: { resultado: 'ignorado_estado' } })
    const r2 = await criarHandler({ banco: b2.banco, webhookSecret: SECRET })(requisicao(ISSUED))
    expect(r2.status).toBe(200)
    expect(await ler(r2)).toMatchObject({ status: 'ignorado', resultado: 'ignorado_estado' })

    const b3 = bancoFalso({ resultado: { resultado: 'evento_ja_processado' } })
    const r3 = await criarHandler({ banco: b3.banco, webhookSecret: SECRET })(requisicao(ISSUED))
    expect(r3.status).toBe(200)
    expect(await ler(r3)).toMatchObject({ status: 'duplicado', resultado: 'evento_ja_processado' })
  })

  it('evento desconhecido é ignorado sem tocar no banco', async () => {
    const { banco, chamadas } = bancoFalso()
    const r = await criarHandler({ banco, webhookSecret: SECRET })(
      requisicao({ event: 'nfse.issued', deliveryId: 'delivery-nfse-001', data: { invoiceId: 'inv_x' } }),
    )
    expect(r.status).toBe(200)
    expect(await ler(r)).toEqual({ status: 'ignorado', evento_id: 'delivery-nfse-001', evento: 'nfse.issued' })
    expect(chamadas.registrarEvento).toHaveLength(0)
  })
})

describe('webhook-notaas — validação de payload e erros de banco', () => {
  it('recusa JSON inválido, evento/delivery ausentes, header divergente e payloads incompletos', async () => {
    const { banco, chamadas } = bancoFalso()
    const handler = criarHandler({ banco, webhookSecret: SECRET })
    const casos: Array<{ corpo: unknown; opcoes?: Parameters<typeof requisicao>[1]; status: number }> = [
      { corpo: '{json quebrado', status: 400 },
      { corpo: { event: 'nfce.issued', data: {} }, status: 400 },
      { corpo: { deliveryId: 'd1', data: { invoiceId: 'inv' } }, status: 400 },
      { corpo: { event: 'nfce.issued', deliveryId: 'd2', data: {} }, status: 400 },
      {
        corpo: { ...ISSUED, event: 'nfce.error' },
        opcoes: { evento: 'nfce.issued' },
        status: 400,
      },
      {
        corpo: { ...(ISSUED as Record<string, unknown>), data: { ...(ISSUED.data as Record<string, unknown>), invoiceId: '' } },
        status: 400,
      },
      {
        corpo: { ...(ISSUED as Record<string, unknown>), data: { ...(ISSUED.data as Record<string, unknown>), chaveAcesso: '123' } },
        status: 400,
      },
      {
        corpo: { ...(ISSUED as Record<string, unknown>), data: { ...(ISSUED.data as Record<string, unknown>), qrCode: null } },
        status: 400,
      },
      {
        corpo: { ...(ERROR as Record<string, unknown>), data: { invoiceId: 'inv_1' } },
        status: 400,
      },
    ]
    for (const caso of casos) {
      const r = await handler(requisicao(caso.corpo, caso.opcoes))
      expect(r.status, JSON.stringify(caso.corpo).slice(0, 80)).toBe(caso.status)
    }
    expect(chamadas.registrarEvento).toHaveLength(0)
  })

  it('erros do banco viram 403/422/503 sem detalhes internos', async () => {
    const r503 = await criarHandler({
      banco: bancoFalso({ evento: new ErroBanco(502, 'banco fora') }).banco,
      webhookSecret: SECRET,
    })(requisicao(ISSUED))
    expect(r503.status).toBe(503)
    expect(await ler(r503)).toEqual({ erro: 'Não foi possível processar o evento fiscal agora.' })

    const r422 = await criarHandler({
      banco: bancoFalso({ resultado: new ErroBanco(400, 'Evento de emissão sem QR Code.') }).banco,
      webhookSecret: SECRET,
    })(requisicao(ISSUED))
    expect(r422.status).toBe(422)
    expect(await ler(r422)).toEqual({ erro: 'Evento de emissão sem QR Code.' })

    const r403 = await criarHandler({
      banco: bancoFalso({ evento: new ErroBanco(403, 'Acesso negado no servidor.') }).banco,
      webhookSecret: SECRET,
    })(requisicao(ISSUED))
    expect(r403.status).toBe(403)
    expect(await ler(r403)).toEqual({ erro: 'Acesso negado no servidor.' })
  })
})
