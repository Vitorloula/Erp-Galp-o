/**
 * Handler HTTP da Edge Function webhook-cobranca (T-034 — passo A2).
 *
 * Fluxo obrigatório (critério da Frente H da auditoria):
 *   1. sem ASAAS_API_KEY/config responde "nao_configurado" sem tocar em nada;
 *   2. valida o header asaas-access-token contra ASAAS_WEBHOOK_TOKEN
 *      (rejeita webhook falsificado com 401 sem tocar no banco);
 *   3. registra o evento com dedup por evento_id via cobranca_evento_registrar
 *      (evento repetido devolve false e não processa de novo);
 *   4. RECONSULTA o pagamento/assinatura na API do Asaas (nunca confia só
 *      no payload do webhook);
 *   5. só com a revalidação confirmando chama a RPC SECURITY DEFINER de
 *      prorrogação idempotente / estorno / cancelamento (service role);
 *   6. se a API do Asaas estiver fora (ou o status for inconclusivo), deixa
 *      o evento como pendente de conciliação (processado_em nulo) para o A4,
 *      sem prorrogar nada.
 *
 * Nenhuma chave vai para resposta, log ou código; os segredos existem só no
 * runtime do servidor (index.ts).
 */
import { ErroAsaas, type AssinaturaAsaas, type ClienteAsaas, type PagamentoAsaas } from './asaas.ts'
import { ErroBanco, type BancoWebhook, type ResultadoAssinatura } from './banco.ts'

const CABECALHOS_JSON: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
}

const EVENTOS_CONFIRMACAO = new Set(['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'])
const EVENTOS_ESTORNO = new Set(['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE'])
const EVENTOS_CANCELAMENTO_PAGAMENTO = new Set(['PAYMENT_DELETED'])
const EVENTOS_CANCELAMENTO_ASSINATURA = new Set(['SUBSCRIPTION_INACTIVATED', 'SUBSCRIPTION_DELETED'])

/** Status de pagamento no Asaas que confirmam o recebimento. */
const STATUS_PAGO = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH'])
/** Status de pagamento no Asaas que confirmam estorno/chargeback. */
const STATUS_ESTORNADO = new Set(['REFUNDED', 'CHARGEBACK_REQUESTED', 'CHARGEBACK_DISPUTE', 'AWAITING_CHARGEBACK_REVERSAL'])
/** Status de pagamento no Asaas que confirmam cobrança removida. */
const STATUS_CANCELADO = new Set(['DELETED', 'CANCELED', 'CANCELLED'])
/** Status de assinatura no Asaas que confirmam inativação/remoção. */
const STATUS_ASSINATURA_INATIVA = new Set(['INACTIVE', 'EXPIRED'])

const RESULTADO_PENDENTE = 'pendente_conciliacao'
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/

export interface DependenciasWebhook {
  asaas: ClienteAsaas | null
  banco: BancoWebhook | null
  webhookToken: string
}

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: CABECALHOS_JSON })
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Record<string, unknown>) : null
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor.trim() : null
}

function dataIso(valor: string | null): string | null {
  return valor && DATA_ISO.test(valor) ? valor : null
}

/**
 * Compara o token recebido com o esperado sem vazar tempo nem tamanho:
 * os dois viram resumo SHA-256 (32 bytes) e a comparação percorre sempre
 * os 32 bytes.
 */
async function tokensIguais(recebido: string, esperado: string): Promise<boolean> {
  const codificador = new TextEncoder()
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', codificador.encode(recebido)),
    crypto.subtle.digest('SHA-256', codificador.encode(esperado)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diferenca = 0
  for (let i = 0; i < x.length; i++) diferenca |= x[i] ^ y[i]
  return diferenca === 0
}

export function criarHandler(deps: DependenciasWebhook) {
  return async function handler(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CABECALHOS_JSON })
    }
    if (req.method !== 'POST') {
      return json(405, { erro: 'Método não permitido.' })
    }

    const tokenEsperado = (deps.webhookToken ?? '').trim()
    const asaas = deps.asaas
    const banco = deps.banco

    // Sem segredo/config server-side: modo seguro, nada é lido nem gravado.
    if (!asaas || !banco || !tokenEsperado) {
      return json(200, { status: 'nao_configurado', mensagem: 'Webhook não configurado no servidor.' })
    }

    // Autenticidade do webhook: header asaas-access-token (authToken do webhook
    // no Asaas). Token ausente/errado sai com 401 antes de qualquer acesso ao banco.
    const recebido = (req.headers.get('asaas-access-token') ?? '').trim()
    if (!recebido || !(await tokensIguais(recebido, tokenEsperado))) {
      return json(401, { erro: 'Token do webhook inválido.' })
    }

    let corpo: Record<string, unknown>
    try {
      const lido: unknown = await req.json()
      const obj = objeto(lido)
      if (!obj) throw new Error('corpo inválido')
      corpo = obj
    } catch {
      return json(400, { erro: 'Envie o evento do Asaas em JSON.' })
    }

    const eventoId = texto(corpo.id)
    const tipo = texto(corpo.event)
    if (!eventoId || !tipo) {
      return json(400, { erro: 'Evento sem id ou tipo.' })
    }

    const pagamentoPayload = objeto(corpo.payment)
    const assinaturaPayload = objeto(corpo.subscription)
    const pagamentoId = texto(pagamentoPayload?.id)
    const assinaturaId = texto(assinaturaPayload?.id)
    const assinaturaDoPagamento = texto(pagamentoPayload?.subscription)

    const ehConfirmacao = EVENTOS_CONFIRMACAO.has(tipo)
    const ehEstorno = EVENTOS_ESTORNO.has(tipo)
    const ehCancelamentoPagamento = EVENTOS_CANCELAMENTO_PAGAMENTO.has(tipo)
    const ehCancelamentoAssinatura = EVENTOS_CANCELAMENTO_ASSINATURA.has(tipo)
    const ehPagamento = ehConfirmacao || ehEstorno || ehCancelamentoPagamento

    if (ehPagamento && !pagamentoId) {
      return json(400, { erro: 'Evento de pagamento sem o id da cobrança.' })
    }
    if (ehCancelamentoAssinatura && !assinaturaId) {
      return json(400, { erro: 'Evento de assinatura sem o id da assinatura.' })
    }

    // Dedup: o primeiro recebimento registra o evento; repetição devolve false e para aqui.
    let novo: boolean
    try {
      novo = await banco.registrarEvento({
        eventoId,
        tipo,
        empresaId: null,
        pagamentoId,
        assinaturaId: assinaturaDoPagamento ?? assinaturaId,
        payload: corpo,
      })
    } catch {
      return json(503, { erro: 'Não foi possível registrar o evento agora.' })
    }
    if (!novo) {
      return json(200, { status: 'duplicado', evento_id: eventoId })
    }

    const pendente = async (motivo: string, empresaId: string | null = null): Promise<Response> => {
      try {
        await banco.marcarEvento(eventoId, RESULTADO_PENDENTE, empresaId, false)
      } catch {
        // O evento já está gravado com processado_em nulo: a conciliação (A4) encontra pela fila.
      }
      return json(200, { status: RESULTADO_PENDENTE, evento_id: eventoId, motivo })
    }

    const falhaProcessamento = async (erro: unknown, empresaId: string | null): Promise<Response> => {
      return pendente(erro instanceof ErroBanco ? 'erro_banco' : 'erro_inesperado', empresaId)
    }

    const processado = (resultado: ResultadoAssinatura, empresaId: string): Response => {
      return json(200, {
        status: 'processado',
        evento_id: eventoId,
        resultado: resultado.resultado,
        empresa_id: texto(resultado.empresa_id) ?? empresaId,
        assinatura: {
          status: resultado.status ?? null,
          status_anterior: resultado.status_anterior ?? null,
          pago_ate: resultado.pago_ate ?? null,
          pago_ate_anterior: resultado.pago_ate_anterior ?? null,
          alterado: resultado.alterado === true,
        },
      })
    }

    // Eventos que não são de pagamento nem de cancelamento de assinatura: registra e ignora.
    if (!ehPagamento && !ehCancelamentoAssinatura) {
      try {
        await banco.marcarEvento(eventoId, 'ignorado', null, true)
      } catch {
        // Fica na fila (processado_em nulo) para a conciliação registrar como ignorado.
      }
      return json(200, { status: 'ignorado', evento_id: eventoId, evento: tipo })
    }

    // ---------------------------------------------- cancelamento da assinatura
    if (ehCancelamentoAssinatura && assinaturaId) {
      let assinaturaAsaas: AssinaturaAsaas | null = null
      try {
        assinaturaAsaas = await asaas.consultarAssinatura(assinaturaId)
      } catch (erro) {
        if (erro instanceof ErroAsaas && erro.status === 404) {
          // Assinatura removida no Asaas: GET devolve 404, o que confirma a remoção.
          assinaturaAsaas = null
        } else {
          return pendente('api_indisponivel')
        }
      }

      if (assinaturaAsaas) {
        if (assinaturaAsaas.id !== assinaturaId) return pendente('dados_divergentes')
        const statusAssinatura = (assinaturaAsaas.status ?? '').toUpperCase()
        const inativa = assinaturaAsaas.deleted === true || STATUS_ASSINATURA_INATIVA.has(statusAssinatura)
        if (!inativa) return pendente('status_inconclusivo')
      }

      let empresaId: string | null
      try {
        empresaId = await banco.resolverEmpresa({
          assinaturaId,
          customerId: assinaturaAsaas?.customer ?? texto(assinaturaPayload?.customer),
          externalReference: assinaturaAsaas?.externalReference ?? null,
        })
      } catch (erro) {
        return falhaProcessamento(erro, null)
      }
      if (!empresaId) return pendente('empresa_nao_encontrada')

      try {
        const r = await banco.cancelarAssinatura({
          eventoId,
          empresaId,
          assinaturaId,
          motivo: tipo.toLowerCase(),
        })
        return processado(r, empresaId)
      } catch (erro) {
        return falhaProcessamento(erro, empresaId)
      }
    }

    // ------------------------------------------------ eventos de pagamento
    // Nunca confia só no payload: reconsulta o pagamento na API do Asaas.
    if (!pagamentoId) return json(400, { erro: 'Evento de pagamento sem o id da cobrança.' })

    let pagamento: PagamentoAsaas | null = null
    let removidoNoAsaas = false
    try {
      pagamento = await asaas.consultarPagamento(pagamentoId)
    } catch (erro) {
      if (erro instanceof ErroAsaas && erro.status === 404) {
        if (ehCancelamentoPagamento) {
          removidoNoAsaas = true
        } else {
          return pendente('pagamento_nao_encontrado')
        }
      } else {
        return pendente('api_indisponivel')
      }
    }

    if (pagamento) {
      if (pagamento.id !== pagamentoId) return pendente('dados_divergentes')
      if (assinaturaDoPagamento && pagamento.subscription && assinaturaDoPagamento !== pagamento.subscription) {
        return pendente('dados_divergentes')
      }
    }

    const statusPagamento = (pagamento?.status ?? '').toUpperCase()

    if (ehConfirmacao) {
      if (!pagamento || !STATUS_PAGO.has(statusPagamento)) return pendente('status_nao_confirmado')
    } else if (ehEstorno) {
      if (!pagamento || !STATUS_ESTORNADO.has(statusPagamento)) return pendente('status_nao_estornado')
    } else if (ehCancelamentoPagamento) {
      const cancelado = removidoNoAsaas
        || (pagamento !== null && (pagamento.deleted === true || STATUS_CANCELADO.has(statusPagamento)))
      if (!cancelado) return pendente('status_nao_cancelado')
    }

    // Empresa resolvida só pelos dados revalidados na API (payload apenas quando o
    // pagamento removido não existe mais no Asaas: 404 em PAYMENT_DELETED).
    let empresaId: string | null
    try {
      empresaId = await banco.resolverEmpresa({
        assinaturaId: pagamento ? pagamento.subscription : assinaturaDoPagamento,
        customerId: pagamento ? pagamento.customer : texto(pagamentoPayload?.customer),
        externalReference: pagamento ? pagamento.externalReference : null,
      })
    } catch (erro) {
      return falhaProcessamento(erro, null)
    }
    if (!empresaId) return pendente('empresa_nao_encontrada')

    try {
      if (ehConfirmacao && pagamento) {
        const r = await banco.confirmarPagamento({
          eventoId,
          empresaId,
          pagamentoId,
          assinaturaId: pagamento.subscription,
          customerId: pagamento.customer,
          valor: pagamento.value,
          pagoEm: dataIso(pagamento.paymentDate) ?? dataIso(pagamento.confirmedDate),
        })
        return processado(r, empresaId)
      }
      if (ehEstorno && pagamento) {
        const r = await banco.estornarPagamento({
          eventoId,
          empresaId,
          pagamentoId,
          assinaturaId: pagamento.subscription,
          motivo: `asaas:${statusPagamento.toLowerCase()}`,
        })
        return processado(r, empresaId)
      }
      const r = await banco.cancelarPagamento({
        eventoId,
        empresaId,
        pagamentoId,
        assinaturaId: pagamento ? pagamento.subscription : assinaturaDoPagamento,
      })
      return processado(r, empresaId)
    } catch (erro) {
      return falhaProcessamento(erro, empresaId)
    }
  }
}
