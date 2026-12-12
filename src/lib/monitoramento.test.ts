import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ from: vi.fn() }))
vi.mock('./dados/cliente', () => ({ sb: { from: mocks.from } }))

type Monitoramento = typeof import('./monitoramento')

describe('monitoramento local e diagnóstico', () => {
  let monitoramento: Monitoramento
  let valores: Map<string, string>
  let ouvintes: Map<string, (evento: unknown) => void>
  let setItemMock: ReturnType<typeof vi.fn>
  let janela: {
    location: { href: string; origin: string }
    screen: { width: number; height: number }
    addEventListener: (tipo: string, ouvinte: (evento: unknown) => void) => void
  }

  beforeEach(async () => {
    vi.resetModules()
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'))
    mocks.from.mockReset()
    valores = new Map()
    ouvintes = new Map()
    setItemMock = vi.fn((chave: string, valor: string) => valores.set(chave, valor))

    vi.stubGlobal('localStorage', {
      getItem: vi.fn((chave: string) => valores.get(chave) ?? null),
      setItem: setItemMock,
      removeItem: vi.fn((chave: string) => valores.delete(chave)),
    } as unknown as Storage)

    janela = {
      location: { href: 'https://erp.example/painel?token=secreto#convite', origin: 'https://erp.example' },
      screen: { width: 1280, height: 720 },
      addEventListener: (tipo, ouvinte) => ouvintes.set(tipo, ouvinte),
    }
    vi.stubGlobal('window', janela as unknown as Window)
    vi.stubGlobal('navigator', { userAgent: 'Vitest ERP', onLine: true } as Navigator)
    monitoramento = await import('./monitoramento')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  const errosSalvos = () => JSON.parse(valores.get('galpao-erros-recentes') ?? '[]') as { mensagem: string; url: string; stack?: string }[]

  it('ignora mensagens vazias e falhas esperadas de rede/observador', () => {
    for (const mensagem of [
      '',
      'Failed to fetch',
      'Load failed',
      'Script error.',
      'ResizeObserver loop limit exceeded',
      'ResizeObserver loop completed with undelivered notifications',
    ]) monitoramento.registrarErro(mensagem)

    expect(errosSalvos()).toEqual([])
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('salva localmente, remove token da URL, limita campos e envia contexto quando há usuário', () => {
    const insert = vi.fn().mockResolvedValue({})
    mocks.from.mockReturnValue({ insert })
    monitoramento.configurarMonitoramento({ empresaId: 'empresa-1', lojaId: 'loja-2', usuarioId: 'usuario-3' })
    monitoramento.registrarErro('x'.repeat(2100), 's'.repeat(8100))

    const [erro] = errosSalvos()
    expect(erro.mensagem).toHaveLength(2000)
    expect(erro.stack).toHaveLength(8000)
    expect(erro.url).toBe('https://erp.example/painel')
    expect(insert).toHaveBeenCalledWith({
      empresa_id: 'empresa-1',
      loja_id: 'loja-2',
      usuario_id: 'usuario-3',
      mensagem: 'x'.repeat(2000),
      stack: 's'.repeat(8000),
      url: 'https://erp.example/painel',
      user_agent: 'Vitest ERP',
    })
  })

  it('mantém o erro local quando não há usuário e deduplica por cinco segundos', () => {
    monitoramento.registrarErro('Falha local')
    monitoramento.registrarErro('Falha local')
    expect(errosSalvos()).toHaveLength(1)
    expect(mocks.from).not.toHaveBeenCalled()

    vi.advanceTimersByTime(5001)
    monitoramento.registrarErro('Falha local')
    expect(errosSalvos()).toHaveLength(2)
  })

  it('limita o histórico local às vinte mensagens mais recentes', () => {
    for (let i = 0; i < 21; i++) monitoramento.registrarErro(`Erro ${i}`)
    expect(errosSalvos()).toHaveLength(20)
    expect(errosSalvos()[0].mensagem).toBe('Erro 20')
    expect(errosSalvos()[19].mensagem).toBe('Erro 1')
  })

  it('tolera armazenamento corrompido, limpa o histórico e usa a origem como fallback de URL', () => {
    valores.set('galpao-erros-recentes', '{json inválido')
    expect(monitoramento.lerErrosRecentes()).toEqual([])

    janela.location.href = 'não é uma URL'
    monitoramento.registrarErro('Sem URL válida')
    expect(errosSalvos()[0].url).toBe('https://erp.example')
    monitoramento.limparErrosRecentes()
    expect(monitoramento.lerErrosRecentes()).toEqual([])
  })

  it('não deixa armazenamento indisponível impedir o envio ao servidor', () => {
    const insert = vi.fn().mockResolvedValue({})
    mocks.from.mockReturnValue({ insert })
    setItemMock.mockImplementation(() => {
      throw new Error('armazenamento bloqueado')
    })
    monitoramento.configurarMonitoramento({ usuarioId: 'usuario-1' })

    expect(() => monitoramento.registrarErro('Erro com storage bloqueado')).not.toThrow()
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ usuario_id: 'usuario-1' }))
  })

  it('instala listeners uma vez e registra erros e rejeições em formatos diferentes', () => {
    monitoramento.instalarMonitoramento()
    monitoramento.instalarMonitoramento()

    expect(ouvintes.size).toBe(2)
    ouvintes.get('error')?.({ error: new Error('Erro global'), message: 'fallback' })
    ouvintes.get('error')?.({ message: 'Erro sem objeto' })
    const rejeicao = ouvintes.get('unhandledrejection')
    rejeicao?.({ reason: new Error('Rejeição Error') })
    rejeicao?.({ reason: 'Rejeição texto' })
    rejeicao?.({ reason: { code: 10 } })

    expect(errosSalvos().map(erro => erro.mensagem)).toEqual([
      'Promise rejeitada sem mensagem',
      'Rejeição texto',
      'Rejeição Error',
      'Erro sem objeto',
      'Erro global',
    ])
  })

  it('monta diagnóstico seguro com estado da tela, extras e últimos erros', () => {
    vi.stubEnv('VITE_NOME_SISTEMA', undefined)
    monitoramento.registrarErro('Falha anterior')
    const diagnostico = monitoramento.diagnosticoParaSuporte({ Tentativas: 2, Online: true })

    expect(diagnostico).toContain('Sistema: Ponto')
    expect(diagnostico).toContain('URL: https://erp.example/painel')
    expect(diagnostico).toContain('Online: sim')
    expect(diagnostico).toContain('Tela: 1280x720')
    expect(diagnostico).toContain('Navegador: Vitest ERP')
    expect(diagnostico).toContain('Tentativas: 2')
    expect(diagnostico).toContain('- 2026-12-11T12:00:00.000Z Falha anterior')
  })
})
