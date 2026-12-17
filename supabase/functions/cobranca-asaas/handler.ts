/**
 * Handler HTTP da Edge Function cobranca-asaas (T-034 — passo A1).
 *
 * Ação desta etapa: "criar" — cria customer + subscription no Asaas SANDBOX
 * e grava os ids no banco via RPC SECURITY DEFINER (service role).
 *
 * Sem ASAAS_API_KEY (ou sem config do Supabase) responde "nao_configurado"
 * sem tocar no Asaas: é o modo seguro para desenvolvimento/QA sem chave.
 * Nenhuma chave vai para resposta, log ou código; a API key só existe no
 * segredo server-side lido em index.ts.
 */
import { ErroAsaas, type ClienteAsaas, type FormaPagamento } from './asaas.ts'
import { ErroBanco, type BancoCobranca, type ContextoCobranca } from './banco.ts'

const CABECALHOS_JSON: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface DependenciasCobranca {
  asaas: ClienteAsaas | null
  banco: BancoCobranca | null
  agora?: () => Date
}

function json(status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status, headers: CABECALHOS_JSON })
}

function normalizarForma(valor: unknown): FormaPagamento | 'cartao' | null {
  if (typeof valor !== 'string') return null
  const v = valor.trim().toLowerCase()
  if (v === 'pix' || v === 'boleto' || v === 'cartao') return v
  return null
}

/** Data de hoje no fuso da empresa (America/Sao_Paulo), formato AAAA-MM-DD. */
export function dataEmSaoPaulo(data: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(data)
  const pegar = (tipo: string) => partes.find(p => p.type === tipo)?.value ?? ''
  return `${pegar('year')}-${pegar('month')}-${pegar('day')}`
}

function responderErroBanco(erro: unknown): Response {
  if (erro instanceof ErroBanco) {
    if (erro.status === 401 || erro.status === 403 || erro.status === 400) {
      return json(erro.status, { erro: erro.message })
    }
    return json(502, { erro: erro.message })
  }
  return json(502, { erro: 'Não foi possível consultar a assinatura agora. Tente novamente.' })
}

function responderErroAsaas(erro: unknown): Response {
  if (!(erro instanceof ErroAsaas)) {
    return json(502, { erro: 'Não foi possível gerar a cobrança agora. Tente novamente.' })
  }
  if (erro.status === 400 || erro.status === 422) {
    return json(400, { erro: `O Asaas recusou a cobrança: ${erro.message}` })
  }
  if (erro.status === 401 || erro.status === 403) {
    return json(502, { erro: 'O Asaas recusou a credencial de cobrança. Fale com o suporte.' })
  }
  if (erro.status === 429) {
    return json(503, { erro: 'Muitas tentativas no Asaas. Aguarde um pouco e tente novamente.' })
  }
  if (erro.status === 0) {
    return json(502, { erro: 'Não foi possível falar com o Asaas agora. Tente novamente.' })
  }
  return json(502, { erro: erro.message || 'Não foi possível gerar a cobrança agora. Tente novamente.' })
}

function validarContexto(ctx: ContextoCobranca): { nome: string; documento: string; valor: number } | { erro: string } {
  if (ctx.empresa.id && ctx.assinatura.status === 'cortesia') {
    return { erro: 'Conta cortesia não tem cobrança.' }
  }
  const nome = (ctx.empresa.razao_social ?? '').trim() || ctx.empresa.nome.trim()
  if (!nome) return { erro: 'Cadastre o nome da empresa antes de assinar.' }
  const documento = (ctx.empresa.documento ?? '').replace(/\D/g, '')
  if (documento.length !== 11 && documento.length !== 14) {
    return { erro: 'Cadastre o CNPJ ou CPF da empresa antes de assinar.' }
  }
  const valor = Number(ctx.plano.preco_mensal)
  if (!Number.isFinite(valor) || valor <= 0) {
    return { erro: 'Plano sem valor para cobrança.' }
  }
  return { nome, documento, valor: Math.round(valor * 100) / 100 }
}

export function criarHandler(deps: DependenciasCobranca) {
  return async function handler(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CABECALHOS_JSON })
    }
    if (req.method !== 'POST') {
      return json(405, { erro: 'Método não permitido.' })
    }

    // Sem segredo/config server-side: modo seguro, nada é criado nem cobrado.
    if (!deps.asaas || !deps.banco) {
      return json(200, { status: 'nao_configurado', mensagem: 'Cobrança não configurada no servidor.' })
    }

    const auth = req.headers.get('Authorization') ?? ''
    const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
    if (!token) return json(401, { erro: 'Sessão inválida. Entre novamente.' })

    let corpo: Record<string, unknown>
    try {
      const jsonCorpo: unknown = await req.json()
      if (!jsonCorpo || typeof jsonCorpo !== 'object' || Array.isArray(jsonCorpo)) throw new Error('corpo inválido')
      corpo = jsonCorpo as Record<string, unknown>
    } catch {
      return json(400, { erro: 'Envie os dados da cobrança em JSON.' })
    }

    if (corpo.acao !== 'criar') {
      return json(400, { erro: 'Ação não disponível nesta etapa.' })
    }

    const empresaId = typeof corpo.empresa_id === 'string' ? corpo.empresa_id.trim() : ''
    const planoId = typeof corpo.plano_id === 'string' ? corpo.plano_id.trim() : ''
    if (!UUID.test(empresaId) || !planoId) {
      return json(400, { erro: 'Informe a empresa e o plano.' })
    }

    const forma = normalizarForma(corpo.forma_pagamento)
    if (forma === 'cartao') {
      return json(400, {
        erro: 'Pagamento com cartão será ligado ao link seguro do Asaas na próxima etapa. Por enquanto, escolha Pix ou boleto.',
      })
    }
    if (!forma) return json(400, { erro: 'Forma de pagamento inválida. Use Pix ou boleto.' })

    let ctx: ContextoCobranca
    try {
      ctx = await deps.banco.contexto(empresaId, planoId, token)
    } catch (erro) {
      return responderErroBanco(erro)
    }

    const validado = validarContexto(ctx)
    if ('erro' in validado) return json(400, { erro: validado.erro })

    // Idempotência: assinatura já criada no Asaas não gera outra cobrança.
    if (ctx.assinatura.asaas_subscription_id) {
      return json(200, {
        status: 'ja_existente',
        empresa_id: empresaId,
        plano_id: ctx.assinatura.plano_id,
        asaas_customer_id: ctx.assinatura.asaas_customer_id,
        asaas_subscription_id: ctx.assinatura.asaas_subscription_id,
      })
    }

    let customerId = ctx.assinatura.asaas_customer_id?.trim() || null
    if (!customerId) {
      try {
        const cliente = await deps.asaas.criarCliente({
          nome: validado.nome,
          cpfCnpj: validado.documento,
          email: ctx.contato_email,
          referenciaExterna: empresaId,
        })
        customerId = cliente.id
      } catch (erro) {
        return responderErroAsaas(erro)
      }
      // Guarda o cliente já criado: se a assinatura falhar, o retry reutiliza-o.
      try {
        await deps.banco.salvarIds(empresaId, { customerId, subscriptionId: null })
      } catch (erro) {
        return responderErroBanco(erro)
      }
    }

    const proximoVencimento = dataEmSaoPaulo((deps.agora ?? (() => new Date()))())
    let assinaturaId: string
    try {
      const assinatura = await deps.asaas.criarAssinatura({
        customerId,
        valor: validado.valor,
        formaPagamento: forma,
        proximoVencimento,
        descricao: `Assinatura ${ctx.plano.nome}`,
        referenciaExterna: empresaId,
      })
      assinaturaId = assinatura.id
    } catch (erro) {
      return responderErroAsaas(erro)
    }

    try {
      await deps.banco.salvarIds(empresaId, { customerId, subscriptionId: assinaturaId })
    } catch (erro) {
      return responderErroBanco(erro)
    }

    return json(200, {
      status: 'criada',
      empresa_id: empresaId,
      plano_id: ctx.plano.id,
      plano_nome: ctx.plano.nome,
      valor: validado.valor,
      forma_pagamento: forma,
      proximo_vencimento: proximoVencimento,
      asaas_customer_id: customerId,
      asaas_subscription_id: assinaturaId,
    })
  }
}
