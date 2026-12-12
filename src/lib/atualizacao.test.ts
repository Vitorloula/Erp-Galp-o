import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  registerSW: vi.fn(),
  useEffect: vi.fn(),
  useState: vi.fn(),
}))

vi.mock('react', () => ({ useEffect: mocks.useEffect, useState: mocks.useState }))
vi.mock('virtual:pwa-register', () => ({ registerSW: mocks.registerSW }))

type Atualizacao = typeof import('./atualizacao')

describe('registro e aviso de atualização', () => {
  let atualizacao: Atualizacao
  let aplicar: ReturnType<typeof vi.fn>
  let limparEfeito: (() => void) | undefined
  let setDisponivel: ReturnType<typeof vi.fn>

  beforeEach(async () => {
    vi.resetModules()
    mocks.registerSW.mockReset()
    mocks.useEffect.mockReset()
    mocks.useState.mockReset()
    aplicar = vi.fn().mockResolvedValue(undefined)
    limparEfeito = undefined
    setDisponivel = vi.fn()
    mocks.registerSW.mockReturnValue(aplicar)
    mocks.useState.mockImplementation((inicial: boolean) => [inicial, setDisponivel])
    mocks.useEffect.mockImplementation((efeito: () => void | (() => void)) => {
      limparEfeito = efeito() || undefined
    })
    atualizacao = await import('./atualizacao')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('não registra service worker fora de produção ou sem suporte do navegador', () => {
    vi.stubEnv('PROD', false)
    vi.stubGlobal('navigator', { serviceWorker: {} } as Navigator)
    atualizacao.registrarAplicativo()
    expect(mocks.registerSW).not.toHaveBeenCalled()

    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', {} as Navigator)
    atualizacao.registrarAplicativo()
    expect(mocks.registerSW).not.toHaveBeenCalled()
  })

  it('avisa o assinante quando há nova versão e aplica a atualização sob comando', async () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { serviceWorker: {} } as Navigator)
    const estado = atualizacao.useAtualizacao()
    expect(estado.disponivel).toBe(false)

    atualizacao.registrarAplicativo()
    const opcoes = mocks.registerSW.mock.calls[0][0] as { onNeedRefresh: () => void }
    opcoes.onNeedRefresh()
    expect(setDisponivel).toHaveBeenCalledWith(true)
    expect(atualizacao.useAtualizacao().disponivel).toBe(true)

    await estado.atualizar()
    expect(aplicar).toHaveBeenCalledWith(true)
    expect(limparEfeito).toBeTypeOf('function')
  })

  it('remove o assinante no cleanup do hook', () => {
    vi.stubEnv('PROD', true)
    vi.stubGlobal('navigator', { serviceWorker: {} } as Navigator)
    atualizacao.useAtualizacao()
    limparEfeito?.()
    atualizacao.registrarAplicativo()
    const opcoes = mocks.registerSW.mock.calls[0][0] as { onNeedRefresh: () => void }
    opcoes.onNeedRefresh()

    expect(setDisponivel).not.toHaveBeenCalled()
  })
})
