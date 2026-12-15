// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Login } from './Login'

const h = vi.hoisted(() => ({
  auth: { entrar: vi.fn() },
  sessao: { enviarLinkNovaSenha: vi.fn(), criarConta: vi.fn() },
  captcha: { resetar: vi.fn() },
}))

vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../lib/dados', () => ({ sessao: h.sessao }))
vi.mock('../components/TelaCheia', () => ({
  TelaCheia: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('../components/Convite', () => ({
  conviteGuardado: () => null,
  useInfoConvite: () => null,
}))
vi.mock('../components/Toast', () => ({ useToast: () => ({ sucesso: vi.fn(), erro: vi.fn() }) }))
vi.mock('../components/Turnstile', async () => {
  const { useImperativeHandle } = await import('react')
  return {
    TURNSTILE_ATIVO: true,
    TURNSTILE_SITE_KEY: 'chave-de-teste',
    Turnstile: ({ aoMudarToken, ref }: { aoMudarToken: (token: string | null) => void; ref?: React.Ref<{ resetar(): void }> }) => {
      useImperativeHandle(ref, () => ({ resetar: h.captcha.resetar }))
      return (
        <div>
          <button type="button" onClick={() => aoMudarToken('token-1')}>Resolver captcha</button>
          <button type="button" onClick={() => aoMudarToken(null)}>Invalidar captcha</button>
        </div>
      )
    },
  }
})

afterEach(cleanup)

beforeEach(() => {
  h.auth.entrar.mockReset().mockResolvedValue(undefined)
  h.sessao.enviarLinkNovaSenha.mockReset().mockResolvedValue(undefined)
  h.sessao.criarConta.mockReset().mockResolvedValue({ confirmarEmail: true })
  h.captcha.resetar.mockReset()
})

const AVISO_TOKEN = 'Complete a verificação de segurança para continuar.'

function botaoEnviar(nome: string) {
  return screen.getAllByRole('button', { name: nome }).at(-1) as HTMLButtonElement
}

function preencher(campos: Record<string, string>) {
  for (const [rotulo, valor] of Object.entries(campos)) fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } })
}

describe('Login com captcha ativo', () => {
  it('mantém o botão desabilitado até resolver o captcha e envia o token ao entrar', async () => {
    const { container } = render(<Login />)
    expect(botaoEnviar('Entrar').disabled).toBe(true)
    expect(screen.getByText(AVISO_TOKEN).getAttribute('aria-live')).toBe('polite')

    preencher({ 'E-mail': 'ana@teste', Senha: 'segredo' })
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    expect(h.auth.entrar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    expect(botaoEnviar('Entrar').disabled).toBe(false)
    expect(screen.queryByText(AVISO_TOKEN)).toBeNull()

    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    await waitFor(() => expect(h.auth.entrar).toHaveBeenCalledWith('ana@teste', 'segredo', 'token-1'))

    // O widget fica dentro da região acessível do formulário, sem perder os campos editáveis
    expect(container.querySelector('form')).toBeTruthy()
    expect((screen.getByLabelText('Senha') as HTMLInputElement).disabled).toBe(false)
  })

  it('em qualquer falha de envio limpa o token, chama resetar e mostra a mensagem traduzida', async () => {
    h.auth.entrar.mockRejectedValueOnce(new Error('Falha na verificação de segurança. Tente novamente.'))
    render(<Login />)
    preencher({ 'E-mail': 'ana@teste', Senha: 'errada' })
    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)

    expect(await screen.findByText('Falha na verificação de segurança. Tente novamente.')).toBeTruthy()
    expect(h.captcha.resetar).toHaveBeenCalledTimes(1)
    expect(botaoEnviar('Entrar').disabled).toBe(true)
    expect(screen.getByText(AVISO_TOKEN)).toBeTruthy()
    expect((screen.getByLabelText('Senha') as HTMLInputElement).disabled).toBe(false)
  })

  it('mantém o token ao trocar de modo e o usa em recuperar senha; ao voltar, o formulário novo nasce sem token', async () => {
    h.sessao.enviarLinkNovaSenha.mockResolvedValueOnce(undefined)
    render(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(botaoEnviar('Criar conta').disabled).toBe(false)
    expect(h.captcha.resetar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }))
    expect(botaoEnviar('Enviar link').disabled).toBe(false)
    preencher({ 'E-mail': 'ana@teste' })
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    await waitFor(() => expect(h.sessao.enviarLinkNovaSenha).toHaveBeenCalledWith('ana@teste', 'token-1'))
    expect(await screen.findByText('Verifique seu e-mail')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar para entrar' }))
    expect(botaoEnviar('Entrar').disabled).toBe(true)
    expect(screen.getByText(AVISO_TOKEN)).toBeTruthy()
  })

  it('criar conta envia o token e mostra confirmação; sem confirmação não repete entrar com o token já usado', async () => {
    render(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    preencher({ 'Seu nome': 'Ana', 'E-mail': 'ana@teste', Senha: 'segredo' })

    h.sessao.criarConta.mockResolvedValueOnce({ confirmarEmail: true })
    fireEvent.click(botaoEnviar('Criar conta'))
    await waitFor(() => expect(h.sessao.criarConta).toHaveBeenCalledWith('Ana', 'ana@teste', 'segredo', 'token-1'))
    expect(await screen.findByText('Confirme seu e-mail')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Voltar para entrar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    h.sessao.criarConta.mockResolvedValueOnce({ confirmarEmail: false })
    fireEvent.click(botaoEnviar('Criar conta'))
    await waitFor(() => expect(h.sessao.criarConta).toHaveBeenLastCalledWith('Ana', 'ana@teste', 'segredo', 'token-1'))
    expect(h.auth.entrar).not.toHaveBeenCalled()
    expect(botaoEnviar('Criar conta').disabled).toBe(true)
  })

  it('valida o nome antes de gastar o token e token invalidado desabilita o envio', async () => {
    render(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    fireEvent.click(screen.getByRole('button', { name: 'Resolver captcha' }))
    fireEvent.submit(screen.getByLabelText('Seu nome').closest('form')!)
    expect(screen.getByText('Informe seu nome.')).toBeTruthy()
    expect(h.captcha.resetar).not.toHaveBeenCalled()
    expect(botaoEnviar('Criar conta').disabled).toBe(false)

    // Token pode ser invalidado pelo widget (ex.: expiração): botão volta a ficar desabilitado
    fireEvent.click(screen.getByRole('button', { name: 'Invalidar captcha' }))
    expect(botaoEnviar('Criar conta').disabled).toBe(true)
  })
})
