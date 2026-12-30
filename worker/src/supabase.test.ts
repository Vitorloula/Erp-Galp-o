import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from './env'
import { buscarCanal, buscarHistorico, mensagemJaProcessada } from './supabase'

const env = {
  SUPABASE_URL: 'https://supabase.example.invalid',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-only',
  META_ACCESS_TOKEN: 'meta-token-test-only',
} as Env

afterEach(() => vi.unstubAllGlobals())

describe('helpers do Supabase', () => {
  it('mantém a service role no Supabase e devolve o token Meta separado', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify([{
      id: 'canal-1',
      empresa_id: 'empresa-1',
      loja_id: 'loja-1',
      phone_number_id: 'phone-test-1',
      politica: {},
      escopo_piloto: { modo_teste: true, permitidos: ['5511999999999'] },
    }]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const canal = await buscarCanal(env, 'phone-test-1')

    expect(canal?.token).toBe('meta-token-test-only')
    expect(fetchMock).toHaveBeenCalledOnce()
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    const headers = new Headers(init.headers)
    expect(headers.get('authorization')).toBe('Bearer service-role-test-only')
    expect(headers.get('authorization')).not.toBe(`Bearer ${canal?.token}`)
  })

  it('falha fechado quando META_ACCESS_TOKEN está ausente', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify([{
      id: 'canal-1',
      empresa_id: 'empresa-1',
      loja_id: 'loja-1',
      phone_number_id: 'phone-test-1',
      politica: {},
      escopo_piloto: {},
    }]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const canal = await buscarCanal({ ...env, META_ACCESS_TOKEN: undefined }, 'phone-test-1')

    expect(canal?.token).toBeNull()
  })

  it('identifica provider_id já gravado e monta a consulta codificada', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify([{ id: 'mensagem-1' }]), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(mensagemJaProcessada(env, 'wamid/test')).resolves.toBe(true)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('provider_id=eq.wamid%2Ftest')
  })

  it('não presume que a mensagem é nova quando a consulta de dedupe falha', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('indisponível', { status: 503 })))

    await expect(mensagemJaProcessada(env, 'wamid-1')).rejects.toThrow('Falha ao verificar duplicidade')
  })

  it('retorna histórico vazio quando a consulta não está disponível', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('indisponível', { status: 503 })))

    await expect(buscarHistorico(env, 'conversa-1')).resolves.toEqual([])
  })
})
