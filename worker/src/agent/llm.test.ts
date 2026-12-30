import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../env'
import { chamarLLM } from './llm'

const env = {
  LLM_BASE_URL: 'https://llm.example.invalid/v1',
  LLM_API_KEY: 'llm-token-test-only',
  LLM_MODEL: 'fixture-model',
} as Env

afterEach(() => vi.unstubAllGlobals())

describe('cliente LLM', () => {
  it('usa resposta determinística mockada, sem acesso de rede', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify({
      choices: [{ message: { content: 'Resposta fixture', tool_calls: [] } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await chamarLLM(env, [{ role: 'user', content: 'teste' }], [])

    expect(result).toEqual({ content: 'Resposta fixture', toolCalls: [], tokensEntrada: 4, tokensSaida: 2 })
    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(String(url)).toBe('https://llm.example.invalid/v1/chat/completions')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer llm-token-test-only')
  })
})
