import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env'
import * as sb from '../supabase'
import { enviarTexto } from '../meta/client'
import { chamarLLM } from './llm'
import type { ContextoMensagem } from './runtime'
import { destinatarioPermitidoNoTeste, processarMensagem } from './runtime'

vi.mock('../supabase', () => ({
  buscarOuCriarContato: vi.fn(),
  buscarConversaAtiva: vi.fn(),
  criarConversa: vi.fn(),
  gravarMensagem: vi.fn(),
  buscarHistorico: vi.fn(),
  gravarAcao: vi.fn(),
  pausarConversa: vi.fn(),
  catalogoPublico: vi.fn(),
  criarPedido: vi.fn(),
  consultarPedido: vi.fn(),
}))
vi.mock('../meta/client', () => ({
  enviarTexto: vi.fn(),
  enviarBotoes: vi.fn(),
}))
vi.mock('./llm', () => ({ chamarLLM: vi.fn() }))
vi.mock('./tools', () => ({ TOOLS: [], executarTool: vi.fn() }))

const env = {
  ENV: 'dev',
  FILA: { send: vi.fn() },
  SUPABASE_URL: 'https://supabase.example.invalid',
  META_ACCESS_TOKEN: 'meta-token-test-only',
  META_APP_SECRET: '',
  META_VERIFY_TOKEN: '',
  META_GRAPH_VERSION: 'v21.0',
  LLM_API_KEY: 'llm-token-test-only',
  LLM_BASE_URL: 'https://llm.example.invalid/v1',
  LLM_MODEL: 'test-model',
} as unknown as Env

const canalBase = {
  id: 'canal-1',
  empresa_id: 'empresa-1',
  loja_id: 'loja-1',
  phone_number_id: 'phone-test-1',
  token: 'meta-token-test-only',
  politica: {},
  escopo_piloto: { modo_teste: true, permitidos: ['+55 (11) 99999-9999'] },
}

function contexto(overrides: Partial<ContextoMensagem> = {}): ContextoMensagem {
  return {
    env,
    canal: canalBase,
    telefone: '5511999999999',
    nomePerfil: 'Teste',
    texto: 'Olá',
    providerId: 'wamid-in-1',
    ...overrides,
  }
}

afterEach(() => vi.restoreAllMocks())

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(sb.buscarOuCriarContato).mockResolvedValue('contato-1')
  vi.mocked(sb.buscarConversaAtiva).mockResolvedValue('conversa-1')
  vi.mocked(sb.criarConversa).mockResolvedValue('conversa-1')
  vi.mocked(sb.gravarMensagem).mockResolvedValue('mensagem-1')
  vi.mocked(sb.buscarHistorico).mockResolvedValue([])
  vi.mocked(chamarLLM).mockResolvedValue({
    content: 'Resposta de teste',
    toolCalls: [],
    tokensEntrada: 3,
    tokensSaida: 2,
  })
  vi.mocked(enviarTexto).mockResolvedValue('wamid-out-1')
})

describe('escopo de teste do runtime', () => {
  it('permite apenas modo_teste e telefones explicitamente allowlisted', () => {
    expect(destinatarioPermitidoNoTeste(canalBase.escopo_piloto, '5511999999999')).toBe(true)
    expect(destinatarioPermitidoNoTeste({ modo_teste: false, permitidos: ['5511999999999'] }, '5511999999999')).toBe(false)
    expect(destinatarioPermitidoNoTeste({ modo_teste: true, permitidos: ['5511888888888'] }, '5511999999999')).toBe(false)
    expect(destinatarioPermitidoNoTeste({ modo_teste: true }, '5511999999999')).toBe(false)
  })

  it('não inicia processamento quando falta token Meta', async () => {
    await processarMensagem(contexto({ canal: { ...canalBase, token: null } }))

    expect(sb.buscarOuCriarContato).not.toHaveBeenCalled()
    expect(chamarLLM).not.toHaveBeenCalled()
    expect(enviarTexto).not.toHaveBeenCalled()
    expect(sb.gravarMensagem).not.toHaveBeenCalled()
  })

  it('não inicia processamento para destinatário fora da allowlist', async () => {
    await processarMensagem(contexto({ telefone: '5511888888888' }))

    expect(sb.buscarOuCriarContato).not.toHaveBeenCalled()
    expect(chamarLLM).not.toHaveBeenCalled()
    expect(enviarTexto).not.toHaveBeenCalled()
    expect(sb.gravarMensagem).not.toHaveBeenCalled()
  })

  it('registra saída somente depois de receber id de sucesso da Meta', async () => {
    await processarMensagem(contexto())

    expect(enviarTexto).toHaveBeenCalledWith(env, 'meta-token-test-only', 'phone-test-1', '5511999999999', 'Resposta de teste')
    expect(sb.gravarMensagem).toHaveBeenCalledTimes(2)
    expect(sb.gravarMensagem).toHaveBeenLastCalledWith(
      env, 'conversa-1', 'empresa-1', 'out', 'text', 'Resposta de teste',
      'wamid-out-1', 3, 2, undefined,
    )
  })

  it('não grava saída falsa quando o envio Meta falha', async () => {
    vi.mocked(enviarTexto).mockResolvedValue(null)

    await processarMensagem(contexto())

    expect(sb.gravarMensagem).toHaveBeenCalledTimes(1)
    expect(sb.gravarMensagem).toHaveBeenCalledWith(
      env, 'conversa-1', 'empresa-1', 'in', 'text', 'Olá', 'wamid-in-1',
    )
  })
})
