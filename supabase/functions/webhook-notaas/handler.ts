/**
 * Handler HTTP da Edge Function webhook-notaas (T-048 / P4).
 *
 * Endpoint público (deploy com --no-verify-jwt): a autenticação é o HMAC
 * X-Notaas-Signature calculado sobre o corpo BRUTO com o segredo do
 * endpoint (NOTAAS_WEBHOOK_SECRET_DEV). Assinatura ausente/falsificada
 * devolve 401 ANTES de qualquer acesso ao banco.
 *
 * Depois de validar: dedup pelo id de entrega (X-Notaas-Delivery /
 * deliveryId) em fiscal_eventos; só eventos conhecidos de NFC-e são
 * aplicados via RPC SECURITY DEFINER fiscal_resultado_registrar, que
 * grava chave/QR/protocolo/erro na venda e na tentativa de emissão.
 * Nenhum segredo aparece em resposta, erro ou log.
 */
import type { BancoWebhookFiscal } from './banco.ts'
import { ErroBanco } from './banco.ts'

const CABECALHOS_JSON: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
}

const EVENTOS_SUPORTADOS = new Set(['nfce.issued', 'nfce.error', 'nfce.cancelled'])

export interface DependenciasWebhookNotaas {
  banco: BancoWebhookFiscal | null
  webhookSecret: string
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

function hexParaBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return bytes
}

/** Compara duas assinaturas em tempo constante (tamanho fixo de 32 bytes). */
export function assinaturasIguaisTempoConstante(a: string, b: string): boolean {
  const x = hexParaBytes(a)
  const y = hexParaBytes(b)
  if (!x || !y) return false
  const max = Math.max(x.length, y.length)
  let diferenca = x.length ^ y.length
  for (let i = 0; i < max; i++) diferenca |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diferenca === 0
}

/** Calcula `sha256=<hex>` do HMAC-SHA256(segredo, corpoBruto) via Web Crypto. */
export async function calcularAssinaturaNotaas(segredo: string, corpoBruto: string): Promise<string> {
  const encoder = new TextEncoder()
  const chave = await crypto.subtle.importKey(
    'raw',
    encoder.encode(segredo),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const assinatura = await crypto.subtle.sign('HMAC', chave, encoder.encode(corpoBruto))
  const hex = [...new Uint8Array(assinatura)].map(b => b.toString(16).padStart(2, '0')).join('')
  return `sha256=${hex}`
}

async function assinaturaValida(cabecalho: string, segredo: string, corpoBruto: string): Promise<boolean> {
  const recebida = cabecalho.trim().toLowerCase()
  if (!/^sha256=[0-9a-f]{64}$/.test(recebida)) return false
  const esperada = await calcularAssinaturaNotaas(segredo, corpoBruto)
  return assinaturasIguaisTempoConstante(recebida.slice(7), esperada.slice(7))
}

export function criarHandler(deps: DependenciasWebhookNotaas) {
  return async function handler(req: Request): Promise<Response> {
    if (req.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CABECALHOS_JSON })
    }
    if (req.method !== 'POST') {
      return json(405, { erro: 'Método não permitido.' })
    }

    const segredo = (deps.webhookSecret ?? '').trim()
    const banco = deps.banco
    if (!banco || !segredo) {
      return json(200, { status: 'nao_configurado', mensagem: 'Webhook fiscal não configurado no servidor.' })
    }

    let corpoBruto: string
    try {
      corpoBruto = await req.text()
    } catch {
      return json(400, { erro: 'Não foi possível ler o corpo do webhook.' })
    }

    // Autenticidade primeiro: nada de parse/DB antes de validar o HMAC.
    const cabecalhoAssinatura = req.headers.get('x-notaas-signature') ?? ''
    if (!(await assinaturaValida(cabecalhoAssinatura, segredo, corpoBruto))) {
      return json(401, { erro: 'Assinatura do webhook inválida.' })
    }

    let corpo: Record<string, unknown>
    try {
      const lido: unknown = JSON.parse(corpoBruto)
      const obj = objeto(lido)
      if (!obj) throw new Error('corpo inválido')
      corpo = obj
    } catch {
      return json(400, { erro: 'Envie o evento fiscal em JSON.' })
    }

    const eventoHeader = texto(req.headers.get('x-notaas-event'))?.toLowerCase() ?? null
    const eventoCorpo = texto(corpo.event)?.toLowerCase() ?? null
    if (eventoHeader && eventoCorpo && eventoHeader !== eventoCorpo) {
      return json(400, { erro: 'Evento do webhook divergente entre cabeçalho e corpo.' })
    }
    const tipo = eventoCorpo ?? eventoHeader
    const delivery = texto(req.headers.get('x-notaas-delivery')) ?? texto(corpo.deliveryId)
    if (!tipo || !delivery) {
      return json(400, { erro: 'Evento sem tipo ou identificação de entrega.' })
    }

    if (!EVENTOS_SUPORTADOS.has(tipo)) {
      return json(200, { status: 'ignorado', evento_id: delivery, evento: tipo })
    }

    const data = objeto(corpo.data)
    if (!data) return json(400, { erro: 'Evento sem dados.' })
    const invoiceId = texto(data.invoiceId)
    if (!invoiceId) return json(400, { erro: 'Evento sem invoiceId.' })

    let status: 'emitida' | 'erro' | 'cancelada'
    let chave: string | null = null
    let protocolo: string | null = null
    let qrcode: string | null = null
    let mensagem: string | null = null

    if (tipo === 'nfce.issued') {
      const chaveAcesso = texto(data.chaveAcesso)
      if (!chaveAcesso || !/^\d{44}$/.test(chaveAcesso)) {
        return json(400, { erro: 'Evento nfce.issued sem chave de acesso válida (44 dígitos).' })
      }
      const nProt = texto(data.nProt)
      if (!nProt) return json(400, { erro: 'Evento nfce.issued sem protocolo.' })
      const qr = texto(data.qrCode) ?? texto(data.qrcode) ?? texto(data.qr_code)
      if (!qr) return json(400, { erro: 'Evento nfce.issued sem QR Code.' })
      status = 'emitida'
      chave = chaveAcesso
      protocolo = nProt
      qrcode = qr
    } else if (tipo === 'nfce.error') {
      const motivo = texto(data.xMotivo) ?? texto(data.errorMessage) ?? texto(data.message) ?? texto(data.motivo)
      if (!motivo) return json(400, { erro: 'Evento nfce.error sem motivo.' })
      status = 'erro'
      chave = texto(data.chaveAcesso)
      mensagem = motivo
    } else {
      status = 'cancelada'
      chave = texto(data.chaveAcesso)
      protocolo = texto(data.cancelProt) ?? texto(data.nProt)
      mensagem = texto(data.justificativa) ?? texto(data.xMotivo)
    }

    try {
      const registro = await banco.registrarEvento({
        eventoId: delivery,
        tipo,
        invoiceId,
        payload: corpo,
      })
      if (!registro.novo && registro.processado) {
        return json(200, { status: 'duplicado', evento_id: delivery, resultado: registro.resultado })
      }

      const aplicado = await banco.registrarResultado({
        eventoId: delivery,
        invoiceId,
        status,
        chave,
        protocolo,
        qrcode,
        mensagem,
      })

      if (aplicado.resultado === 'invoice_nao_encontrada') {
        return json(200, { status: 'ignorado', evento_id: delivery, invoice_id: invoiceId, resultado: aplicado.resultado })
      }
      if (aplicado.resultado === 'evento_ja_processado') {
        return json(200, { status: 'duplicado', evento_id: delivery, resultado: aplicado.resultado })
      }
      if (aplicado.resultado === 'ignorado_estado') {
        return json(200, { status: 'ignorado', evento_id: delivery, invoice_id: invoiceId, resultado: aplicado.resultado })
      }
      return json(200, {
        status: 'processado',
        evento_id: delivery,
        invoice_id: invoiceId,
        resultado: aplicado.resultado,
        empresa_id: aplicado.empresa_id ?? null,
      })
    } catch (erro) {
      if (erro instanceof ErroBanco) {
        if (erro.status === 403) return json(403, { erro: erro.message })
        if (erro.status === 400) return json(422, { erro: erro.message })
        return json(503, { erro: 'Não foi possível processar o evento fiscal agora.' })
      }
      return json(503, { erro: 'Não foi possível processar o evento fiscal agora.' })
    }
  }
}
