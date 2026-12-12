// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { ConvitePendente, conviteGuardado, descartarConvite, guardarConvite, guardarConviteDaUrl, useConvitePendente, useInfoConvite } from './Convite'
import { ErroApp } from './ErroApp'
import { LinhaTempoOS } from './LinhaTempoOS'
import { TelaCheia } from './TelaCheia'

const h = vi.hoisted(() => ({
  empresa: {
    vinculos: [] as { empresa_id: string }[] | null,
    recarregar: vi.fn(),
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  navegar: vi.fn(),
  empresas: {
    tokenDoConvite: vi.fn(),
    verConvite: vi.fn(),
    aceitarConvite: vi.fn(),
  },
  memoria: { ler: vi.fn(), gravar: vi.fn(), apagar: vi.fn() },
  monitoramento: { registrarErro: vi.fn(), diagnosticoParaSuporte: vi.fn(() => 'DIAGNOSTICO') },
  marcos: [] as unknown[],
  reload: vi.fn(),
  print: vi.fn(),
}))

vi.mock('../contexto/Empresa', () => ({ useEmpresa: () => h.empresa, useAtiva: () => h.empresa }))
vi.mock('./Toast', () => ({ useToast: () => h.toast }))
vi.mock('react-router', () => ({ useNavigate: () => h.navegar }))
vi.mock('../lib/dados', () => ({ empresas: h.empresas }))
vi.mock('../lib/dados/cliente', () => ({ memoria: h.memoria }))
vi.mock('../lib/monitoramento', () => h.monitoramento)
vi.mock('../lib/servicos', () => ({ marcosDaOS: () => h.marcos }))
vi.mock('./Layout', () => ({
  Marca: ({ titulo = 'ponto' }: { titulo?: string }) => <div>Marca {titulo}</div>,
}))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

beforeEach(() => {
  h.empresa.vinculos = []
  h.empresa.recarregar.mockReset()
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.navegar.mockReset()
  h.empresas.tokenDoConvite.mockReset()
  h.empresas.verConvite.mockReset()
  h.empresas.aceitarConvite.mockReset()
  h.memoria.ler.mockReset()
  h.memoria.gravar.mockReset()
  h.memoria.apagar.mockReset()
  h.monitoramento.registrarErro.mockReset()
  h.monitoramento.diagnosticoParaSuporte.mockClear()
  h.marcos = []
})

describe('TelaCheia', () => {
  it('centraliza a marca e o conteúdo, com largura customizada', () => {
    render(<TelaCheia largura="max-w-xl"><p>Conteúdo</p></TelaCheia>)
    expect(screen.getByText('Marca ponto')).toBeTruthy()
    expect(screen.getByText('Conteúdo')).toBeTruthy()
    expect(document.querySelector('.max-w-xl')).toBeTruthy()
  })
})

describe('Convite', () => {
  it('guarda o token da URL só na rota de convite e limpa a URL', () => {
    window.history.replaceState(null, '', '/convite#abc')
    h.empresas.tokenDoConvite.mockReturnValue('token')
    guardarConviteDaUrl()
    expect(h.empresas.tokenDoConvite).toHaveBeenCalledWith('#abc')
    expect(h.memoria.gravar).toHaveBeenCalledWith('galpao-convite', 'token')
    expect(window.location.pathname).toBe('/')

    h.memoria.gravar.mockClear()
    window.history.replaceState(null, '', '/painel')
    guardarConviteDaUrl()
    expect(h.memoria.gravar).not.toHaveBeenCalled()
  })

  it('expõe leitura, gravação e descarte do convite guardado', () => {
    h.memoria.ler.mockReturnValue('abc')
    expect(conviteGuardado()).toBe('abc')
    guardarConvite('novo')
    descartarConvite()
    expect(h.memoria.gravar).toHaveBeenCalledWith('galpao-convite', 'novo')
    expect(h.memoria.apagar).toHaveBeenCalledWith('galpao-convite')
  })

  function Info({ token }: { token: string | null }) {
    const info = useInfoConvite(token)
    return <p>{info ? `${info.empresa}:${info.situacao}` : 'sem info'}</p>
  }

  it('carrega informações do convite e limpa ao remover o token', async () => {
    h.empresas.verConvite.mockResolvedValue({ empresa: 'Loja', papel: 'caixa', situacao: 'valido' })
    const { rerender } = render(<Info token="abc" />)
    expect(await screen.findByText('Loja:valido')).toBeTruthy()
    rerender(<Info token={null} />)
    expect(screen.getByText('sem info')).toBeTruthy()
  })

  it('ignora token ausente e falha ao consultar convite', async () => {
    const { rerender } = render(<Info token={null} />)
    expect(h.empresas.verConvite).not.toHaveBeenCalled()
    h.empresas.verConvite.mockRejectedValue(new Error('sumiu'))
    rerender(<Info token="x" />)
    await waitFor(() => expect(h.empresas.verConvite).toHaveBeenCalledWith('x'))
    expect(screen.getByText('sem info')).toBeTruthy()
  })

  function Pendente() {
    const { token, limpar } = useConvitePendente()
    return (
      <>
        <p>{token ?? 'sem token'}</p>
        <button type="button" onClick={limpar}>Limpar</button>
      </>
    )
  }

  it('lê o convite pendente do aparelho e limpa ao pedir', () => {
    h.memoria.ler.mockReturnValue('guardado')
    render(<Pendente />)
    expect(screen.getByText('guardado')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(h.memoria.apagar).toHaveBeenCalled()
    expect(screen.getByText('sem token')).toBeTruthy()
  })

  it('mostra convite válido e aceita entrando na empresa', async () => {
    h.empresas.verConvite.mockResolvedValue({ empresa: 'Loja', papel: 'caixa', situacao: 'valido' })
    h.empresas.aceitarConvite.mockResolvedValue('e9')
    h.empresa.recarregar.mockResolvedValue(undefined)
    const limpar = vi.fn()
    render(<ConvitePendente token="abc" limpar={limpar} />)

    expect(await screen.findByText(/Você foi convidado para trabalhar em/)).toBeTruthy()
    expect(screen.getByText('Caixa')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Aceitar convite/ }))
    await waitFor(() => expect(h.empresas.aceitarConvite).toHaveBeenCalledWith('abc'))
    expect(h.empresa.recarregar).toHaveBeenCalledWith('e9')
    expect(limpar).toHaveBeenCalled()
    expect(h.toast.sucesso).toHaveBeenCalledWith('Você entrou na equipe de Loja.')
    expect(h.navegar).toHaveBeenCalledWith('/painel', { replace: true })
  })

  it('avisa convite expirado ou já usado e não oferece aceitar', async () => {
    h.empresas.verConvite.mockResolvedValueOnce({ empresa: 'Loja', papel: 'dono', situacao: 'expirado' })
    const { rerender } = render(<ConvitePendente token="abc" limpar={() => {}} />)
    expect(await screen.findByText(/expirou/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Aceitar convite/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeTruthy()

    h.empresas.verConvite.mockResolvedValueOnce({ empresa: 'Loja', papel: 'caixa', situacao: 'usado' })
    rerender(<ConvitePendente token="def" limpar={() => {}} />)
    expect(await screen.findByText(/já foi usado/)).toBeTruthy()
  })

  it('mostra convite não encontrado após a espera e botão Agora não para quem já tem vínculo', async () => {
    vi.useFakeTimers()
    h.empresas.verConvite.mockResolvedValue(null)
    h.empresa.vinculos = [{ empresa_id: 'e1' }]
    render(<ConvitePendente token="abc" limpar={() => {}} />)
    expect(document.querySelector('.animate-spin')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1500))
    await act(async () => { await Promise.resolve() })
    expect(screen.getByText(/Convite não encontrado/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Agora não' })).toBeTruthy()
  })

  it('mostra erro ao aceitar e reabilita o botão', async () => {
    h.empresas.verConvite.mockResolvedValue({ empresa: 'Loja', papel: 'caixa', situacao: 'valido' })
    h.empresas.aceitarConvite.mockRejectedValue(new Error('Convite venceu'))
    render(<ConvitePendente token="abc" limpar={() => {}} />)
    const aceitar = await screen.findByRole('button', { name: /Aceitar convite/ })
    fireEvent.click(aceitar)
    expect(await screen.findByText('Convite venceu')).toBeTruthy()
    await waitFor(() => expect((screen.getByRole('button', { name: /Aceitar convite/ }) as HTMLButtonElement).disabled).toBe(false))
    expect(h.toast.sucesso).not.toHaveBeenCalled()
  })
})

describe('ErroApp', () => {
  function Bomb({ explodir }: { explodir: boolean }) {
    if (explodir) throw new Error('Tela quebrada')
    return <p>Tudo certo</p>
  }

  let consoleError: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => consoleError.mockRestore())

  it('renderiza os filhos quando não há erro', () => {
    render(<ErroApp><Bomb explodir={false} /></ErroApp>)
    expect(screen.getByText('Tudo certo')).toBeTruthy()
  })

  it('captura a falha, registra e copia o diagnóstico pelo clipboard', async () => {
    const escrever = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: escrever } })
    render(<ErroApp><Bomb explodir /></ErroApp>)
    expect(screen.getByText('A tela encontrou um erro')).toBeTruthy()
    expect(screen.getByText('Tela quebrada')).toBeTruthy()
    expect(h.monitoramento.registrarErro).toHaveBeenCalledWith('Tela quebrada', expect.stringContaining('Tela quebrada'))

    vi.useFakeTimers()
    fireEvent.click(screen.getByRole('button', { name: /Copiar diagnóstico/ }))
    await act(async () => { await Promise.resolve() })
    expect(escrever).toHaveBeenCalledWith('DIAGNOSTICO')
    expect(screen.getByRole('button', { name: /Diagnóstico copiado/ })).toBeTruthy()
    act(() => vi.advanceTimersByTime(2500))
    expect(screen.getByRole('button', { name: /Copiar diagnóstico/ })).toBeTruthy()
  })

  it('copia pelo textarea quando não há clipboard e volta ao normal se falhar', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    const executar = vi.fn(() => true)
    Object.defineProperty(document, 'execCommand', { configurable: true, value: executar })
    render(<ErroApp><Bomb explodir /></ErroApp>)
    fireEvent.click(screen.getByRole('button', { name: /Copiar diagnóstico/ }))
    await waitFor(() => expect(executar).toHaveBeenCalledWith('copy'))
    expect(screen.getByRole('button', { name: /Diagnóstico copiado/ })).toBeTruthy()

    cleanup()
    const falhar = vi.fn().mockRejectedValue(new Error('negado'))
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: falhar } })
    render(<ErroApp><Bomb explodir /></ErroApp>)
    fireEvent.click(screen.getByRole('button', { name: /Copiar diagnóstico/ }))
    await waitFor(() => expect(falhar).toHaveBeenCalled())
    expect(screen.getByRole('button', { name: /Copiar diagnóstico/ })).toBeTruthy()
  })

  it('oferece o botão de recarregar sem perder o diagnóstico', () => {
    render(<ErroApp><Bomb explodir /></ErroApp>)
    expect(screen.getByRole('button', { name: /Recarregar/ })).toBeTruthy()
  })
})

describe('LinhaTempoOS', () => {
  const os = { status: 'em_execucao' } as never

  it('mostra marcos, resumo e detalhe expansível', () => {
    h.marcos = [
      { chave: 'recebida', rotulo: 'Recebida', estado: 'concluido', data: '2026-12-01T10:00:00', detalhe: 'Aparelho recebido', por: 'Ana' },
      { chave: 'diagnostico', rotulo: 'Diagnóstico', estado: 'concluido', data: '2026-12-01T11:00:00', detalhe: 'Em análise', por: null },
      { chave: 'entrega', rotulo: 'Entrega', estado: 'atual', data: null, detalhe: 'Aguardando', por: null },
    ]
    const { rerender } = render(<LinhaTempoOS os={os} />)
    expect(screen.getByText('2 de 3 etapas concluídas')).toBeTruthy()
    expect(screen.getByText('Recebida')).toBeTruthy()
    expect(screen.getAllByText('01/12/2026')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: /Recebida/ }))
    expect(screen.getByRole('region', { name: 'Detalhes de Recebida' })).toBeTruthy()
    expect(screen.getByText('Aparelho recebido')).toBeTruthy()
    expect(screen.getByText('por Ana')).toBeTruthy()
    expect(screen.getByText('Concluída')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Recebida/ }))
    expect(screen.queryByRole('region', { name: 'Detalhes de Recebida' })).toBeNull()

    h.marcos = [
      { chave: 'recebida', rotulo: 'Recebida', estado: 'concluido', data: null, detalhe: '', por: null },
      { chave: 'diagnostico', rotulo: 'Diagnóstico', estado: 'atual', data: null, detalhe: '', por: null },
    ]
    rerender(<LinhaTempoOS os={{ status: 'cancelada' } as never} />)
    expect(screen.getByText('1 etapa percorrida')).toBeTruthy()
    expect(screen.queryAllByText('Pendente')).toHaveLength(0)
  })

  it('mostra etapa cancelada e o motivo no detalhe', () => {
    h.marcos = [
      { chave: 'recebida', rotulo: 'Recebida', estado: 'concluido', data: '2026-12-01T10:00:00', detalhe: 'ok', por: null },
      { chave: 'cancelada', rotulo: 'Cancelada', estado: 'cancelada', data: '2026-12-02T10:00:00', detalhe: 'Cliente desistiu', por: 'Bia' },
    ]
    render(<LinhaTempoOS os={{ status: 'cancelada' } as never} />)
    fireEvent.click(screen.getByRole('button', { name: /Cancelada/ }))
    expect(screen.getByRole('region', { name: 'Detalhes de Cancelada' })).toBeTruthy()
    expect(screen.getAllByText('Cancelada').length).toBeGreaterThan(1)
    expect(screen.getByText('Cliente desistiu')).toBeTruthy()
  })

  it('centraliza a etapa atual quando a linha rola no celular', () => {
    h.marcos = [
      { chave: 'recebida', rotulo: 'Recebida', estado: 'concluido', data: null, detalhe: '', por: null },
      { chave: 'diagnostico', rotulo: 'Diagnóstico', estado: 'atual', data: null, detalhe: '', por: null },
    ]
    const largura = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth')
    const cliente = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    const scrollLeft = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollLeft')
    const scrollTo = Element.prototype.scrollTo
    const rolar = vi.fn()
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get: () => 300 })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 100 })
    Object.defineProperty(Element.prototype, 'scrollLeft', { configurable: true, get: () => 20 })
    Element.prototype.scrollTo = rolar
    try {
      render(<LinhaTempoOS os={os} />)
      expect(rolar).toHaveBeenCalledWith({ left: expect.any(Number), behavior: 'smooth' })
    } finally {
      if (largura) Object.defineProperty(HTMLElement.prototype, 'scrollWidth', largura)
      if (cliente) Object.defineProperty(HTMLElement.prototype, 'clientWidth', cliente)
      if (scrollLeft) Object.defineProperty(Element.prototype, 'scrollLeft', scrollLeft)
      Element.prototype.scrollTo = scrollTo
    }
  })
})
