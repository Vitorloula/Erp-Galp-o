import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Manipulador } from '../../../test/supabase-falso'
import { consultaFalsa } from '../../../test/supabase-falso'

const ambiente = vi.hoisted(() => {
  const valores = new Map<string, string>()
  ;(globalThis as unknown as { window: unknown }).window = {
    location: { origin: 'https://erp.teste', hash: '', href: 'https://erp.teste/painel' },
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (chave: string) => valores.get(chave) ?? null,
    setItem: (chave: string, valor: string) => { valores.set(chave, valor) },
    removeItem: (chave: string) => { valores.delete(chave) },
  }
  return { valores }
})

import * as sessao from './sessao'
import { sb } from './cliente'

describe('sessão do usuário', () => {
  let fromHandler: Manipulador

  beforeEach(() => {
    ambiente.valores.clear()
    fromHandler = () => ({ data: null, error: null })
    vi.spyOn(sb, 'from').mockImplementation((tabela: string) => consultaFalsa(tabela, chamada => fromHandler(chamada)))
    vi.spyOn(sb.auth, 'getSession').mockResolvedValue({ data: { session: null } } as never)
    vi.spyOn(sb.auth, 'signInWithPassword').mockResolvedValue({ data: { user: null }, error: null } as never)
    vi.spyOn(sb.auth, 'signUp').mockResolvedValue({ data: { user: null, session: null }, error: null } as never)
    vi.spyOn(sb.auth, 'resetPasswordForEmail').mockResolvedValue({ data: null, error: null } as never)
    vi.spyOn(sb.auth, 'updateUser').mockResolvedValue({ data: { user: null }, error: null } as never)
    vi.spyOn(sb.auth, 'signOut').mockResolvedValue({ error: null } as never)
    vi.spyOn(sb.auth, 'onAuthStateChange').mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } } as never)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sem sessão não busca perfil', async () => {
    await expect(sessao.sessaoAtual(vi.fn())).resolves.toBeNull()
    expect(sb.from).not.toHaveBeenCalled()
  })

  it('busca o perfil e grava no aparelho quando não há cópia local', async () => {
    vi.mocked(sb.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'ana@teste.com' } } } } as never)
    fromHandler = chamada => chamada.tipo === 'select'
      ? { data: { id: 'u1', nome: 'Ana', email: 'ana@teste.com' }, error: null }
      : { data: null, error: null }

    await expect(sessao.sessaoAtual(vi.fn())).resolves.toEqual({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    expect(ambiente.valores.get('galpao-perfil')).toContain('Ana')
  })

  it('abre com o perfil local e atualiza em segundo plano só quando o nome mudou', async () => {
    ambiente.valores.set('galpao-perfil', JSON.stringify({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' }))
    vi.mocked(sb.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'ana@teste.com' } } } } as never)
    fromHandler = () => ({ data: { id: 'u1', nome: 'Ana Maria', email: 'ana@teste.com' }, error: null })
    const atualizar = vi.fn()

    await expect(sessao.sessaoAtual(atualizar)).resolves.toEqual({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    await vi.waitFor(() => expect(atualizar).toHaveBeenCalledWith({ id: 'u1', nome: 'Ana Maria', email: 'ana@teste.com' }))
  })

  it('mantém o perfil local quando a confirmação falha e não chama o callback', async () => {
    ambiente.valores.set('galpao-perfil', JSON.stringify({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' }))
    vi.mocked(sb.auth.getSession).mockResolvedValue({ data: { session: { user: { id: 'u1', email: 'ana@teste.com' } } } } as never)
    fromHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    const atualizar = vi.fn()

    await expect(sessao.sessaoAtual(atualizar)).resolves.toEqual({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(atualizar).not.toHaveBeenCalled()
  })

  it('entra com e-mail e senha e traduz erro de credencial', async () => {
    vi.mocked(sb.auth.signInWithPassword).mockResolvedValue({
      data: { user: { id: 'u1', email: 'ana@teste.com' } },
      error: null,
    } as never)
    fromHandler = () => ({ data: { id: 'u1', nome: 'Ana', email: 'ana@teste.com' }, error: null })
    await expect(sessao.entrar(' ana@teste.com ', 'segredo')).resolves.toEqual({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' })
    expect(sb.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'ana@teste.com', password: 'segredo' })

    vi.mocked(sb.auth.signInWithPassword).mockResolvedValue({ data: { user: null }, error: { message: 'Invalid login credentials' } } as never)
    await expect(sessao.entrar('ana@teste.com', 'x')).rejects.toThrow('E-mail ou senha incorretos.')
  })

  it('valida senha e cadastro, inclusive e-mail já existente sem identidades', async () => {
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123')).rejects.toThrow('pelo menos 6 caracteres')
    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: { identities: [] }, session: null }, error: null } as never)
    await expect(sessao.criarConta(' Ana ', ' ana@teste.com ', '123456')).rejects.toThrow('já tem cadastro')

    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: { identities: [{}] }, session: { access_token: 'x' } }, error: null } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456')).resolves.toEqual({ confirmarEmail: false })
    expect(sb.auth.signUp).toHaveBeenLastCalledWith({
      email: 'ana@teste.com',
      password: '123456',
      options: { data: { nome: 'Ana' }, emailRedirectTo: 'https://erp.teste' },
    })

    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456')).resolves.toEqual({ confirmarEmail: true })
  })

  it('traduz os erros de cadastro conhecidos', async () => {
    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: null, session: null }, error: { message: 'already registered' } } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456')).rejects.toThrow('Use "Entrar"')
    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: null, session: null }, error: { message: 'signups not allowed' } } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456')).rejects.toThrow('cadastro está desativado')
    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: null, session: null }, error: { message: 'at least 6' } } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456')).rejects.toThrow('pelo menos 6 caracteres')
  })

  it('envia link de nova senha e define senha com validações', async () => {
    await sessao.enviarLinkNovaSenha(' ana@teste.com ')
    expect(sb.auth.resetPasswordForEmail).toHaveBeenCalledWith('ana@teste.com', { redirectTo: 'https://erp.teste' })

    vi.mocked(sb.auth.resetPasswordForEmail).mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } } as never)
    await expect(sessao.enviarLinkNovaSenha('ana@teste.com')).rejects.toThrow('Sem conexão com o servidor.')

    await expect(sessao.definirSenha('123')).rejects.toThrow('pelo menos 6 caracteres')
    vi.mocked(sb.auth.updateUser).mockResolvedValue({ data: { user: null }, error: { message: 'different from the old' } } as never)
    await expect(sessao.definirSenha('123456')).rejects.toThrow('diferente da anterior')
    vi.mocked(sb.auth.updateUser).mockResolvedValue({ data: { user: null }, error: { message: 'Falha' } } as never)
    await expect(sessao.definirSenha('123456')).rejects.toThrow('Falha')
    vi.mocked(sb.auth.updateUser).mockResolvedValue({ data: { user: null }, error: null } as never)
    await expect(sessao.definirSenha('123456')).resolves.toBeUndefined()
  })

  it('altera o nome, salva localmente e trata erro de permissão', async () => {
    fromHandler = chamada => chamada.tipo === 'update'
      ? { data: { id: 'u1', nome: 'Novo Nome', email: 'ana@teste.com' }, error: null }
      : { data: null, error: null }

    await expect(sessao.alterarNome('u1', ' Novo Nome ')).resolves.toEqual({ id: 'u1', nome: 'Novo Nome', email: 'ana@teste.com' })
    expect(ambiente.valores.get('galpao-perfil')).toContain('Novo Nome')

    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(sessao.alterarNome('u1', 'Outro')).rejects.toThrow('Registro não encontrado')
  })

  it('sai apenas do aparelho e apaga o perfil local', async () => {
    ambiente.valores.set('galpao-perfil', JSON.stringify({ id: 'u1' }))
    await sessao.sair()
    expect(sb.auth.signOut).toHaveBeenCalledWith({ scope: 'local' })
    expect(ambiente.valores.has('galpao-perfil')).toBe(false)
  })

  it('escuta a sessão: ignora refresh, entrega nulo ao sair e perfil ao entrar', async () => {
    let callback: ((evento: string, s: unknown) => void) | undefined
    const unsubscribe = vi.fn()
    vi.mocked(sb.auth.onAuthStateChange).mockImplementation((cb: (evento: string, s: unknown) => void) => {
      callback = cb
      return { data: { subscription: { unsubscribe } } } as never
    })
    const receber = vi.fn()
    const cancelar = sessao.aoMudarSessao(receber)
    fromHandler = () => ({ data: { id: 'u1', nome: 'Ana', email: 'ana@teste.com' }, error: null })

    callback?.('TOKEN_REFRESHED', null)
    callback?.('INITIAL_SESSION', null)
    callback?.('USER_UPDATED', null)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(receber).not.toHaveBeenCalled()

    callback?.('SIGNED_OUT', null)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(receber).toHaveBeenCalledWith(null)

    callback?.('SIGNED_IN', { user: { id: 'u1', email: 'ana@teste.com' } })
    await vi.waitFor(() => expect(receber).toHaveBeenCalledWith({ id: 'u1', nome: 'Ana', email: 'ana@teste.com' }))
    cancelar()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('mantém o usuário atual quando a leitura do perfil falha no evento', async () => {
    let callback: ((evento: string, s: unknown) => void) | undefined
    vi.mocked(sb.auth.onAuthStateChange).mockImplementation((cb: (evento: string, s: unknown) => void) => {
      callback = cb
      return { data: { subscription: { unsubscribe: vi.fn() } } } as never
    })
    fromHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    const receber = vi.fn()
    sessao.aoMudarSessao(receber)

    callback?.('SIGNED_IN', { user: { id: 'u1', email: 'ana@teste.com' } })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(receber).not.toHaveBeenCalled()
  })

  it('repassa captchaToken nas três ações e não o envia quando não há token', async () => {
    vi.mocked(sb.auth.signInWithPassword).mockResolvedValue({ data: { user: { id: 'u1', email: 'ana@teste.com' } }, error: null } as never)
    fromHandler = () => ({ data: { id: 'u1', nome: 'Ana', email: 'ana@teste.com' }, error: null })

    await sessao.entrar('ana@teste.com', 'segredo', 'token-login')
    expect(sb.auth.signInWithPassword).toHaveBeenLastCalledWith({
      email: 'ana@teste.com',
      password: 'segredo',
      options: { captchaToken: 'token-login' },
    })

    await sessao.entrar('ana@teste.com', 'segredo')
    expect(sb.auth.signInWithPassword).toHaveBeenLastCalledWith({ email: 'ana@teste.com', password: 'segredo' })

    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: { identities: [{}] }, session: null }, error: null } as never)
    await sessao.criarConta('Ana', 'ana@teste.com', '123456', 'token-cadastro')
    expect(sb.auth.signUp).toHaveBeenLastCalledWith({
      email: 'ana@teste.com',
      password: '123456',
      options: { data: { nome: 'Ana' }, emailRedirectTo: 'https://erp.teste', captchaToken: 'token-cadastro' },
    })

    await sessao.criarConta('Ana', 'ana@teste.com', '123456')
    expect(sb.auth.signUp).toHaveBeenLastCalledWith({
      email: 'ana@teste.com',
      password: '123456',
      options: { data: { nome: 'Ana' }, emailRedirectTo: 'https://erp.teste' },
    })

    await sessao.enviarLinkNovaSenha('ana@teste.com', 'token-recuperar')
    expect(sb.auth.resetPasswordForEmail).toHaveBeenLastCalledWith('ana@teste.com', {
      redirectTo: 'https://erp.teste',
      captchaToken: 'token-recuperar',
    })

    await sessao.enviarLinkNovaSenha('ana@teste.com')
    expect(sb.auth.resetPasswordForEmail).toHaveBeenLastCalledWith('ana@teste.com', { redirectTo: 'https://erp.teste' })
  })

  it('traduz erro de captcha nas três ações para a mensagem clara', async () => {
    const erro = { message: 'captcha protection: request disallowed (invalid-input-response)', code: 'captcha_failed' }

    vi.mocked(sb.auth.signInWithPassword).mockResolvedValue({ data: { user: null }, error: erro } as never)
    await expect(sessao.entrar('ana@teste.com', 'segredo', 'token')).rejects.toThrow('Falha na verificação de segurança. Tente novamente.')

    vi.mocked(sb.auth.signUp).mockResolvedValue({ data: { user: null, session: null }, error: erro } as never)
    await expect(sessao.criarConta('Ana', 'ana@teste.com', '123456', 'token')).rejects.toThrow('Falha na verificação de segurança. Tente novamente.')

    vi.mocked(sb.auth.resetPasswordForEmail).mockResolvedValue({ data: null, error: erro } as never)
    await expect(sessao.enviarLinkNovaSenha('ana@teste.com', 'token')).rejects.toThrow('Falha na verificação de segurança. Tente novamente.')
  })
})
