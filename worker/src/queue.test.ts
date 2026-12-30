import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from './env'
import type { FilaMensagem } from './queue'
import * as sb from './supabase'
import { processarMensagem } from './agent/runtime'
import { consumirFila } from './queue'

vi.mock('./supabase', () => ({
  mensagemJaProcessada: vi.fn(),
  buscarCanal: vi.fn(),
}))
vi.mock('./agent/runtime', () => ({ processarMensagem: vi.fn() }))

const env = { SUPABASE_URL: 'https://supabase.example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test' } as Env
const canal = {
  id: 'canal-1',
  empresa_id: 'empresa-1',
  loja_id: 'loja-1',
  phone_number_id: 'phone-test-1',
  token: 'meta-token-test-only',
  politica: {},
  escopo_piloto: { modo_teste: true, permitidos: ['5511999999999'] },
}

function lote(providerId: string): { batch: MessageBatch<FilaMensagem>; ack: ReturnType<typeof vi.fn>; retry: ReturnType<typeof vi.fn> } {
  const ack = vi.fn()
  const retry = vi.fn()
  const message = {
    body: { phoneNumberId: 'phone-test-1', de: '5511999999999', nomePerfil: null, texto: 'Olá', providerId, timestamp: '1' },
    ack,
    retry,
  }
  return { batch: { messages: [message] } as unknown as MessageBatch<FilaMensagem>, ack, retry }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(sb.mensagemJaProcessada).mockImplementation(async (_env, providerId) => providerId === 'seen')
  vi.mocked(sb.buscarCanal).mockResolvedValue(canal)
})

describe('deduplicação da fila', () => {
  it('ack sem reprocessar provider_id já visto', async () => {
    const { batch, ack, retry } = lote('seen')

    await consumirFila(batch, env)

    expect(sb.buscarCanal).not.toHaveBeenCalled()
    expect(processarMensagem).not.toHaveBeenCalled()
    expect(ack).toHaveBeenCalledOnce()
    expect(retry).not.toHaveBeenCalled()
  })

  it('processa e confirma mensagem ainda não vista', async () => {
    const { batch, ack, retry } = lote('new')

    await consumirFila(batch, env)

    expect(sb.buscarCanal).toHaveBeenCalledWith(env, 'phone-test-1')
    expect(processarMensagem).toHaveBeenCalledOnce()
    expect(ack).toHaveBeenCalledOnce()
    expect(retry).not.toHaveBeenCalled()
  })

  it('reagenda a mensagem se a verificação de duplicidade falhar', async () => {
    vi.mocked(sb.mensagemJaProcessada).mockRejectedValue(new Error('Supabase indisponível'))
    const { batch, ack, retry } = lote('unknown')

    await consumirFila(batch, env)

    expect(sb.buscarCanal).not.toHaveBeenCalled()
    expect(processarMensagem).not.toHaveBeenCalled()
    expect(ack).not.toHaveBeenCalled()
    expect(retry).toHaveBeenCalledOnce()
  })
})
