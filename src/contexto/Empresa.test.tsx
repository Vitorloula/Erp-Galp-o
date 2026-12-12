// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmpresaProvider, useAtiva, useEmpresa } from './Empresa'

const h = vi.hoisted(() => ({
  usuario: { id: 'u1', nome: 'Ana', email: 'ana@teste.com' },
  empresasSalvas: vi.fn(),
  minhasEmpresas: vi.fn(),
  listarLojas: vi.fn(),
  ler: vi.fn(),
  gravar: vi.fn(),
  apagar: vi.fn(),
}))

vi.mock('./Auth', () => ({ useAuth: () => ({ usuario: h.usuario }) }))
vi.mock('../lib/dados', () => ({
  empresas: {
    empresasSalvas: h.empresasSalvas,
    minhasEmpresas: h.minhasEmpresas,
    listarLojas: h.listarLojas,
  },
}))
vi.mock('../lib/dados/cliente', () => ({
  memoria: { ler: h.ler, gravar: h.gravar, apagar: h.apagar },
}))

const vinculo = (extra: Record<string, unknown> = {}) => ({
  empresa_id: 'e1',
  nome: 'Loja A',
  segmento: 'mercado',
  config: {},
  fuso: 'America/Sao_Paulo',
  papel: 'dono',
  lojas: ['l1'],
  estado: 'ativa',
  plano_id: null,
  plano_nome: null,
  status: 'ativa',
  trial_ate: null,
  ...extra,
})

const loja = (id: string, nome: string, ativo = true) => ({
  id,
  nome,
  cnpj: null,
  ie: null,
  endereco: null,
  cod_municipio_ibge: null,
  uf: null,
  ativo,
})

function Sonda() {
  const e = useEmpresa()
  return (
    <>
      <span data-testid="vinculos">{e.vinculos ? e.vinculos.length : 'null'}</span>
      <span data-testid="empresa">{e.empresa?.nome ?? 'sem'}</span>
      <span data-testid="loja">{e.loja?.nome ?? 'sem'}</span>
      <span data-testid="erro">{e.erro ?? ''}</span>
      <span data-testid="pode">{String(e.pode.vender)}</span>
      <button type="button" onClick={() => void e.recarregar('e2')}>Recarregar e2</button>
      <button type="button" onClick={() => e.trocarEmpresa('e2')}>Trocar empresa</button>
      <button type="button" onClick={() => e.trocarLoja('l2')}>Trocar loja</button>
    </>
  )
}

function Ativa() {
  const e = useAtiva()
  return <span>{e.empresa.nome}:{e.loja.nome}</span>
}

function AtivaDepois() {
  const e = useEmpresa()
  return e.empresa && e.loja ? <Ativa /> : <span>carregando</span>
}

describe('EmpresaProvider', () => {
  beforeEach(() => {
    cleanup()
    h.empresasSalvas.mockReset()
    h.minhasEmpresas.mockReset()
    h.listarLojas.mockReset()
    h.ler.mockReset()
    h.gravar.mockReset()
    h.apagar.mockReset()
    h.empresasSalvas.mockReturnValue(null)
    h.minhasEmpresas.mockResolvedValue([vinculo()])
    h.listarLojas.mockResolvedValue([loja('l1', 'Matriz'), loja('l2', 'Filial'), loja('l3', 'Inativa', false)])
    h.ler.mockReturnValue(null)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('carrega vínculos e filtra as lojas permitidas e ativas', async () => {
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('vinculos').textContent).toBe('1'))
    await waitFor(() => expect(screen.getByTestId('loja').textContent).toBe('Matriz'))
    expect(h.minhasEmpresas).toHaveBeenCalledWith('u1')
    expect(h.listarLojas).toHaveBeenCalledWith('e1')
    expect(h.gravar).toHaveBeenCalledWith('galpao-lojas-e1', expect.any(Array))
    expect(screen.getByTestId('empresa').textContent).toBe('Loja A')
    expect(screen.getByTestId('pode').textContent).toBe('true')
  })

  it('usa vínculos e loja salvos no aparelho e respeita a escolha', async () => {
    h.empresasSalvas.mockReturnValue([vinculo({ lojas: null })])
    h.ler.mockImplementation((chave: string) => {
      if (chave === 'galpao-empresa-ativa-u1') return 'e1'
      if (chave === 'galpao-lojas-e1') return [loja('l1', 'Matriz'), loja('l2', 'Filial')]
      if (chave === 'galpao-loja-e1') return 'l2'
      return null
    })
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('loja').textContent).toBe('Filial'))
    expect(screen.getByTestId('vinculos').textContent).toBe('1')
  })

  it('mostra erro e mantém a lista vazia quando o servidor falha', async () => {
    h.minhasEmpresas.mockRejectedValue(new Error('Sem conexão'))
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('erro').textContent).toBe('Sem conexão'))
    expect(screen.getByTestId('vinculos').textContent).toBe('0')
    expect(screen.getByTestId('empresa').textContent).toBe('sem')
  })

  it('mantém as lojas salvas quando a atualização falha', async () => {
    h.ler.mockImplementation((chave: string) => chave === 'galpao-lojas-e1' ? [loja('l1', 'Matriz')] : null)
    h.listarLojas.mockRejectedValue(new Error('Offline'))
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('loja').textContent).toBe('Matriz'))
    expect(screen.getByTestId('erro').textContent).toBe('')
  })

  it('mostra erro e lista vazia de lojas quando não há cópia local', async () => {
    h.listarLojas.mockRejectedValue(new Error('Offline'))
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('erro').textContent).toBe('Offline'))
    expect(screen.getByTestId('loja').textContent).toBe('sem')
  })

  it('recarrega e ativa outra empresa, gravando a escolha', async () => {
    h.minhasEmpresas.mockResolvedValue([vinculo(), vinculo({ empresa_id: 'e2', nome: 'Loja B', lojas: ['l2'] })])
    h.listarLojas.mockImplementation((id: string) => Promise.resolve(id === 'e2' ? [loja('l2', 'Filial B')] : [loja('l1', 'Matriz')]))
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('empresa').textContent).toBe('Loja A'))

    fireEvent.click(screen.getByRole('button', { name: 'Recarregar e2' }))
    await waitFor(() => expect(screen.getByTestId('empresa').textContent).toBe('Loja B'))
    expect(h.gravar).toHaveBeenCalledWith('galpao-empresa-ativa-u1', 'e2')
    await waitFor(() => expect(screen.getByTestId('loja').textContent).toBe('Filial B'))
  })

  it('troca empresa e loja pelos controles', async () => {
    h.minhasEmpresas.mockResolvedValue([vinculo(), vinculo({ empresa_id: 'e2', nome: 'Loja B', lojas: null })])
    h.listarLojas.mockResolvedValue([loja('l1', 'Matriz'), loja('l2', 'Filial')])
    render(<EmpresaProvider><Sonda /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByTestId('empresa').textContent).toBe('Loja A'))

    fireEvent.click(screen.getByRole('button', { name: 'Trocar empresa' }))
    await waitFor(() => expect(screen.getByTestId('empresa').textContent).toBe('Loja B'))
    expect(h.gravar).toHaveBeenCalledWith('galpao-empresa-ativa-u1', 'e2')

    fireEvent.click(screen.getByRole('button', { name: 'Trocar loja' }))
    await waitFor(() => expect(screen.getByTestId('loja').textContent).toBe('Filial'))
    expect(h.gravar).toHaveBeenCalledWith('galpao-loja-e2', 'l2')
  })

  it('useAtiva entrega empresa e loja quando existem', async () => {
    render(<EmpresaProvider><AtivaDepois /></EmpresaProvider>)
    await waitFor(() => expect(screen.getByText('Loja A:Matriz')).toBeTruthy())
  })

  it('useAtiva falha sem empresa ou loja ativa', async () => {
    h.minhasEmpresas.mockResolvedValue([])
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<EmpresaProvider><Ativa /></EmpresaProvider>)).toThrow('useAtiva sem empresa/loja ativa')
    erro.mockRestore()
  })

  it('useEmpresa exige o provedor', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Sonda />)).toThrow('useEmpresa fora do EmpresaProvider')
    erro.mockRestore()
  })
})
