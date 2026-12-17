// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './Auth'

const h = vi.hoisted(() => ({
  sessaoAtual: vi.fn(),
  aoMudarSessao: vi.fn(),
  entrar: vi.fn(),
  sair: vi.fn(),
  veio: false,
  parar: vi.fn(),
}))

vi.mock('../lib/dados', () => ({
  get veioDaRecuperacaoDeSenha() { return h.veio },
  sessao: {
    sessaoAtual: h.sessaoAtual,
    aoMudarSessao: h.aoMudarSessao,
    entrar: h.entrar,
    sair: h.sair,
  },
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function Sonda() {
  const auth = useAuth()
  return (
    <>
      <span data-testid="status">{auth.pronto ? 'pronto' : 'carregando'}</span>
      <span data-testid="usuario">{auth.usuario?.nome ?? 'sem'}</span>
      <span data-testid="senha">{auth.definindoSenha ? 'definindo' : 'ok'}</span>
      <button type="button" onClick={() => void auth.entrar('ana@teste.com', 'segredo')}>Entrar</button>
      <button type="button" onClick={() => void auth.entrar('bia@teste.com', 'segredo', 'token-captcha')}>Entrar com captcha</button>
      <button type="button" onClick={() => void auth.sair()}>Sair</button>
      <button type="button" onClick={() => auth.senhaDefinida()}>Definiu</button>
      <button type="button" onClick={() => auth.atualizarUsuario({ id: 'u2', nome: 'Bia', email: null })}>Atualizar</button>
    </>
  )
}

describe('AuthProvider', () => {
  beforeEach(() => {
    h.veio = false
    h.sessaoAtual.mockReset()
    h.aoMudarSessao.mockReset()
    h.entrar.mockReset()
    h.sair.mockReset()
    h.parar.mockReset()
    h.aoMudarSessao.mockReturnValue(h.parar)
  })

  it('abre com o usuário da sessão e atualiza pelo listener', async () => {
    h.sessaoAtual.mockResolvedValue({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    let mudar: ((p: unknown) => void) | undefined
    h.aoMudarSessao.mockImplementation((cb: (p: unknown) => void) => {
      mudar = cb
      return h.parar
    })

    render(<AuthProvider><Sonda /></AuthProvider>)
    expect(screen.getByTestId('status').textContent).toBe('carregando')
    await waitFor(() => expect(screen.getByTestId('usuario').textContent).toBe('Ana'))
    expect(screen.getByTestId('status').textContent).toBe('pronto')

    act(() => mudar?.({ id: 'u2', nome: 'Bia', email: null }))
    expect(screen.getByTestId('usuario').textContent).toBe('Bia')
  })

  it('trata falha da sessão inicial como pronto sem usuário', async () => {
    h.sessaoAtual.mockRejectedValue(new Error('sem rede'))
    render(<AuthProvider><Sonda /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('pronto'))
    expect(screen.getByTestId('usuario').textContent).toBe('sem')
  })

  it('entra, sai, define senha e atualiza o usuário', async () => {
    h.sessaoAtual.mockResolvedValue(null)
    h.entrar.mockResolvedValue({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    h.sair.mockResolvedValue(undefined)
    render(<AuthProvider><Sonda /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('pronto'))

    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() => expect(screen.getByTestId('usuario').textContent).toBe('Ana'))
    expect(h.entrar).toHaveBeenCalledWith('ana@teste.com', 'segredo')

    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    await waitFor(() => expect(screen.getByTestId('usuario').textContent).toBe('sem'))
    expect(h.sair).toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }))
    expect(screen.getByTestId('usuario').textContent).toBe('Bia')
    fireEvent.click(screen.getByRole('button', { name: 'Definiu' }))
    expect(screen.getByTestId('senha').textContent).toBe('ok')
  })

  it('repassa o token do captcha ao entrar', async () => {
    h.sessaoAtual.mockResolvedValue(null)
    h.entrar.mockResolvedValue({ id: 'u2', nome: 'Bia', email: 'bia@teste.com' })
    render(<AuthProvider><Sonda /></AuthProvider>)
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('pronto'))

    fireEvent.click(screen.getByRole('button', { name: 'Entrar com captcha' }))
    await waitFor(() => expect(screen.getByTestId('usuario').textContent).toBe('Bia'))
    expect(h.entrar).toHaveBeenCalledWith('bia@teste.com', 'segredo', 'token-captcha')
  })

  it('interrompe a atualização depois de desmontar', async () => {
    let resolver: ((p: unknown) => void) | undefined
    h.sessaoAtual.mockReturnValue(new Promise(resolve => { resolver = resolve }))
    const { unmount } = render(<AuthProvider><Sonda /></AuthProvider>)
    unmount()
    await act(async () => { resolver?.(null) })
    expect(h.parar).toHaveBeenCalled()
  })

  it('exige o provedor para usar o hook', () => {
    const erro = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Sonda />)).toThrow('useAuth fora do AuthProvider')
    erro.mockRestore()
  })
})
