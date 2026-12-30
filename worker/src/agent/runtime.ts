import type { Env } from '../env'
import * as sb from '../supabase'
import { TOOLS, executarTool } from './tools'
import { montarPromptSistema } from './prompt'
import { chamarLLM, type MensagemLLM } from './llm'
import { enviarTexto, enviarBotoes } from '../meta/client'

export interface ContextoMensagem { env: Env; canal: Awaited<ReturnType<typeof sb.buscarCanal>>; telefone: string; nomePerfil: string | null; texto: string; providerId: string }

export async function processarMensagem(ctx: ContextoMensagem): Promise<void> {
  const { env, canal, telefone, nomePerfil, texto, providerId } = ctx
  if (!canal) return
  const tokenMeta = canal.token?.trim()
  if (!tokenMeta) {
    console.warn('envio desligado (sem token Meta)')
    return
  }
  if (!destinatarioPermitidoNoTeste(canal.escopo_piloto, telefone)) {
    console.warn('envio desligado (destinatário fora do escopo de teste)')
    return
  }

  const contatoId = await sb.buscarOuCriarContato(env, canal.id, canal.empresa_id, telefone, nomePerfil)
  let conversaId = await sb.buscarConversaAtiva(env, canal.id, contatoId)
  if (!conversaId) conversaId = await sb.criarConversa(env, canal.id, canal.empresa_id, contatoId)

  await sb.gravarMensagem(env, conversaId, canal.empresa_id, 'in', 'text', texto, providerId)

  // Histórico curto (últimas 10 mensagens)
  const hist = (await sb.buscarHistorico(env, conversaId)).map(r => ({
    role: r.direcao === 'in' ? 'user' as const : 'assistant' as const,
    content: r.texto ?? '',
  }))

  const mensagens: MensagemLLM[] = [
    { role: 'system', content: montarPromptSistema(canal.politica, canal.escopo_piloto) },
    ...hist,
    { role: 'user', content: texto },
  ]

  let resposta = await chamarLLM(env, mensagens, TOOLS as unknown)
  let tokensEntrada = resposta.tokensEntrada
  let tokensSaida = resposta.tokensSaida

  // Loop de tool calls (máx 3 iterações)
  let iter = 0
  while (resposta.toolCalls.length > 0 && iter < 3) {
    iter++
    mensagens.push({ role: 'assistant', content: resposta.content, tool_calls: resposta.toolCalls.map(tc => ({ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } })) })
    for (const tc of resposta.toolCalls) {
      const r = await executarTool(env, canal.empresa_id, canal.loja_id, tc.name, tc.arguments, { contatoId, conversaId })
      await sb.gravarAcao(env, conversaId, canal.empresa_id, null, tc.name, tc.arguments, r, r.ok ? 'executada' : 'falhou')
      mensagens.push({ role: 'tool', tool_call_id: tc.id, name: tc.name, content: JSON.stringify(r) })
    }
    resposta = await chamarLLM(env, mensagens, TOOLS as unknown)
    tokensEntrada += resposta.tokensEntrada
    tokensSaida += resposta.tokensSaida
  }

  const textoFinal = (resposta.content ?? '').trim() || 'Não consegui responder agora. Posso chamar um atendente?'
  const providerMsgId = await enviarTexto(env, tokenMeta, canal.phone_number_id, telefone, textoFinal)
  if (!providerMsgId) {
    console.error('falha no envio Meta; mensagem de saída não registrada como entregue')
    return
  }
  await sb.gravarMensagem(env, conversaId, canal.empresa_id, 'out', 'text', textoFinal, providerMsgId, tokensEntrada, tokensSaida, undefined)

  // handoff
  if (textoFinal.toLowerCase().includes('atendente') || resposta.toolCalls.some(tc => tc.name === 'falar_com_humano')) {
    await sb.pausarConversa(env, conversaId, canal.empresa_id)
  }
}

export function destinatarioPermitidoNoTeste(escopo: Record<string, unknown>, telefone: string): boolean {
  if (escopo.modo_teste !== true || !Array.isArray(escopo.permitidos)) return false
  const alvo = normalizarTelefone(telefone)
  if (!alvo) return false
  return escopo.permitidos.some((valor) => normalizarTelefone(valor) === alvo)
}

function normalizarTelefone(valor: unknown): string {
  if (typeof valor !== 'string' && typeof valor !== 'number') return ''
  return String(valor).replace(/\D/g, '')
}
