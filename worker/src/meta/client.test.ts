import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env'
import { enviarTexto } from './client'

const env = { META_GRAPH_VERSION: 'v21.0' } as Env

afterEach(() => vi.unstubAllGlobals())

describe('cliente Meta', () => {
  it('envia usando somente o token recebido para a Meta', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({ messages: [{ id: 'wamid-out-1' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(enviarTexto(env, 'meta-token-test-only', 'phone-test-1', '5511999999999', 'Olá'))
      .resolves.toBe('wamid-out-1')

    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(String(url)).toBe('https://graph.facebook.com/v21.0/phone-test-1/messages')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer meta-token-test-only')
    expect(new Headers(init?.headers).get('authorization')).not.toContain('service-role')
  })

  it('trata resposta não aceita como falha, sem gerar id de mensagem', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('não autorizado', { status: 401 })))

    await expect(enviarTexto(env, 'token-invalido-de-teste', 'phone-test-1', '5511999999999', 'Olá'))
      .resolves.toBeNull()
  })
})
