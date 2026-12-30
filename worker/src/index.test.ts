import { describe, expect, it, vi } from 'vitest'
import type { Env } from './env'
import worker from './index'

function ambiente(ENV: string, SIMULADOR_ATIVO?: string): Env {
  return {
    ENV,
    SIMULADOR_ATIVO,
    FILA: { send: vi.fn() },
  } as unknown as Env
}

async function chamada(path: string, method: string, env: Env): Promise<Response> {
  const request = new Request(`https://worker.example.invalid${path}`, {
    method,
    ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phoneNumberId: 'phone-test-1', de: '5511999999999', texto: 'teste' }) } : {}),
  })
  return worker.fetch(request, env, {} as ExecutionContext)
}

describe('simulador local-only', () => {
  it.each([
    ['produção mesmo com a flag ligada', 'production', 'true'],
    ['dev com a flag desligada', 'dev', 'false'],
    ['dev sem a flag', 'dev', undefined],
  ])('responde 403 no POST quando %s', async (_label, envName, flag) => {
    const env = ambiente(envName, flag)

    const response = await chamada('/dev/simular', 'POST', env)

    expect(response.status).toBe(403)
    expect(env.FILA.send).not.toHaveBeenCalled()
  })

  it('responde 403 no GET fora do modo local', async () => {
    const response = await chamada('/dev/simular', 'GET', ambiente('production', 'true'))

    expect(response.status).toBe(403)
  })

  it('só enfileira no ambiente dev com a flag explicitamente ligada', async () => {
    const env = ambiente('dev', 'true')

    const response = await chamada('/dev/simular', 'POST', env)

    expect(response.status).toBe(200)
    expect(env.FILA.send).toHaveBeenCalledOnce()
    expect(env.FILA.send).toHaveBeenCalledWith(expect.objectContaining({
      phoneNumberId: 'phone-test-1',
      de: '5511999999999',
      texto: 'teste',
    }))
  })
})
