// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DadosProvider, useDados } from './Dados'

const h = vi.hoisted(() => ({
  listarProdutos: vi.fn(),
  listarCategorias: vi.fn(),
  listarSaldos: vi.fn(),
  escutar: vi.fn(),
  parar: vi.fn(),
}))

vi.mock('./Empresa', () => ({
  useAtiva: () => ({ empresa: { empresa_id: 'e1' }, loja: { id: 'l1' } }),
}))
vi.mock('../lib/dados', () => ({
  catalogo: { listarProdutos: h.listarProdutos, listarCategorias: h.listarCategorias },
  movimentos: { listarSaldos: h.listarSaldos },
  escutarEmpresa: h.escutar,
}))

const produto = (id: string, nome: string) => ({
  id,
  codigo_interno: id,
  nome,
  categoria_id: 'c1',
  unidade: 'un',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: null,
  custo_ultimo: null,
  rastreio: 'lote',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '',
  codigos: [],
})

const lote = (id: string, produtoId: string) => ({
  lote_id: id,
  produto_id: produtoId,
  lote: id,
  validade: null,
  saldo: 1,
  ultima_movimentacao: null,
})

function Sonda() {
  const d = useDados()
  return (
    <>
      <span data-testid="carregando">{String(d.carregando)}</span>
      <span data-testid="erro">{d.erro ?? ''}</span>
      <span data-testid="produtos">{d.produtos.map(p => p.nome).join(',')}</span>
      <span data-testid="categorias">{d.categorias.map(c => c.nome).join(',')}</span>
      <span data-testid="lotes">{d.lotes.length}</span>
      <span data-testid="cat">{d.nomeCategoria('c1')}|{d.nomeCategoria(null)}|{d.nomeCategoria('x')}</span>
      <span data-testid="mapas">{d.produtoPorId.size}|{d.lotePorId.size}|{d.lotesPorProduto.size}</span>
      <span data-testid="versao">{d.versao}</span>
      <button type="button" onClick={() => void d.recarregar('catalogo')}>Catálogo</button>
      <button type="button" onClick={() => void d.recarregar('estoque')}>Estoque</button>
      <button type="button" onClick={() => void d.recarregar()}>Tudo</button>
    </>
  )
}

describe('DadosProvider', () => {
  beforeEach(() => {
    cleanup()
    h.listarProdutos.mockReset()
    h.listarCategorias.mockReset()
    h.listarSaldos.mockReset()
    h.escutar.mockReset()
    h.parar.mockReset()
    h.listarProdutos.mockResolvedValue([produto('p1', 'Produto A'), produto('p2', 'Produto B')])
    h.listarCategorias.mockResolvedValue([{ id: 'c1', nome: 'Bebidas' }])
    h.listarSaldos.mockResolvedValue([lote('l1', 'p1'), lote('l2', 'p1')])
    h.escutar.mockReturnValue(h.parar)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('carrega catálogo e estoque, monta mapas e nomes de categoria', async () => {
    render(<DadosProvider><Sonda /></DadosProvider>)
    expect(screen.getByTestId('carregando').textContent).toBe('true')
    await waitFor(() => expect(screen.getByTestId('carregando').textContent).toBe('false'))

    expect(screen.getByTestId('produtos').textContent).toBe('Produto A,Produto B')
    expect(screen.getByTestId('categorias').textContent).toBe('Bebidas')
    expect(screen.getByTestId('lotes').textContent).toBe('2')
    expect(screen.getByTestId('cat').textContent).toBe('Bebidas|Sem categoria|Sem categoria')
    expect(screen.getByTestId('mapas').textContent).toBe('2|2|1')
    expect(screen.getByTestId('versao').textContent).toBe('1')
    expect(h.escutar).toHaveBeenCalledWith('e1', expect.any(Function))
  })

  it('recarrega só o catálogo, só o estoque ou tudo', async () => {
    render(<DadosProvider><Sonda /></DadosProvider>)
    await waitFor(() => expect(screen.getByTestId('carregando').textContent).toBe('false'))
    const produtosIniciais = h.listarProdutos.mock.calls.length
    const saldosIniciais = h.listarSaldos.mock.calls.length

    fireEvent.click(screen.getByRole('button', { name: 'Catálogo' }))
    await waitFor(() => expect(h.listarProdutos).toHaveBeenCalledTimes(produtosIniciais + 1))
    expect(h.listarSaldos).toHaveBeenCalledTimes(saldosIniciais)

    fireEvent.click(screen.getByRole('button', { name: 'Estoque' }))
    await waitFor(() => expect(h.listarSaldos).toHaveBeenCalledTimes(saldosIniciais + 1))
    expect(h.listarProdutos).toHaveBeenCalledTimes(produtosIniciais + 1)

    fireEvent.click(screen.getByRole('button', { name: 'Tudo' }))
    await waitFor(() => expect(h.listarProdutos).toHaveBeenCalledTimes(produtosIniciais + 2))
    expect(h.listarSaldos).toHaveBeenCalledTimes(saldosIniciais + 2)
    expect(screen.getByTestId('versao').textContent).toBe('4')
  })

  it('expõe erro de catálogo e encerra o carregamento', async () => {
    h.listarProdutos.mockRejectedValue(new Error('Falha do catálogo'))
    render(<DadosProvider><Sonda /></DadosProvider>)
    await waitFor(() => expect(screen.getByTestId('erro').textContent).toBe('Falha do catálogo'))
    expect(screen.getByTestId('carregando').textContent).toBe('false')
  })

  it('descarta resposta antiga quando uma recarga mais nova já começou', async () => {
    const { promise: antiga, resolve: resolverAntiga } = Promise.withResolvers<ReturnType<typeof produto>[]>()
    const { promise: nova, resolve: resolverNova } = Promise.withResolvers<ReturnType<typeof produto>[]>()
    h.listarProdutos.mockReturnValueOnce(antiga).mockReturnValueOnce(nova)
    h.listarSaldos.mockResolvedValue([])

    render(<DadosProvider><Sonda /></DadosProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Catálogo' }))
    await act(async () => { resolverAntiga([produto('old', 'Antigo')]); await Promise.resolve() })
    await act(async () => { resolverNova([produto('new', 'Novo')]); await Promise.resolve() })
    await waitFor(() => expect(screen.getByTestId('produtos').textContent).toBe('Novo'))
  })

  it('agrupa alterações em uma recarga e escuta voltar ao app e reconectar', async () => {
    render(<DadosProvider><Sonda /></DadosProvider>)
    await waitFor(() => expect(screen.getByTestId('carregando').textContent).toBe('false'))
    vi.useFakeTimers()
    const agendar = h.escutar.mock.calls[0][1] as (oque?: string) => void
    const produtosAntes = h.listarProdutos.mock.calls.length
    const saldosAntes = h.listarSaldos.mock.calls.length

    act(() => { agendar('catalogo'); agendar('catalogo') })
    act(() => vi.advanceTimersByTime(250))
    await act(async () => { await Promise.resolve() })
    expect(h.listarProdutos).toHaveBeenCalledTimes(produtosAntes + 1)
    expect(h.listarSaldos).toHaveBeenCalledTimes(saldosAntes)

    act(() => agendar())
    act(() => vi.advanceTimersByTime(250))
    await act(async () => { await Promise.resolve() })
    expect(h.listarProdutos).toHaveBeenCalledTimes(produtosAntes + 2)
    expect(h.listarSaldos).toHaveBeenCalledTimes(saldosAntes + 1)

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    act(() => vi.advanceTimersByTime(250))
    await act(async () => { await Promise.resolve() })
    expect(h.listarProdutos).toHaveBeenCalledTimes(produtosAntes + 3)

    act(() => window.dispatchEvent(new Event('online')))
    act(() => vi.advanceTimersByTime(250))
    await act(async () => { await Promise.resolve() })
    expect(h.listarSaldos).toHaveBeenCalledTimes(saldosAntes + 3)
  })

  it('remove o listener e cancela o timer ao desmontar', async () => {
    const { unmount } = render(<DadosProvider><Sonda /></DadosProvider>)
    await waitFor(() => expect(screen.getByTestId('carregando').textContent).toBe('false'))
    vi.useFakeTimers()
    const agendar = h.escutar.mock.calls[0][1] as (oque?: string) => void
    const antes = h.listarProdutos.mock.calls.length
    act(() => agendar('catalogo'))
    unmount()
    act(() => vi.advanceTimersByTime(250))
    expect(h.parar).toHaveBeenCalled()
    expect(h.listarProdutos).toHaveBeenCalledTimes(antes)
  })

  it('useDados exige o provedor', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Sonda />)).toThrow('useDados fora do DadosProvider')
    erro.mockRestore()
  })
})
