// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Divergencia } from '../lib/dados/vendas'
import { Ajuda } from './Ajuda'
import { BoasVindas } from './BoasVindas'
import { Divergencias } from './Divergencias'
import { Login, NovaSenha } from './Login'
import { Mais } from './Mais'

const h = vi.hoisted(() => ({
  auth: {
    usuario: { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' } as { id: string; nome: string; email: string } | null,
    entrar: vi.fn(),
    sair: vi.fn(),
    atualizarUsuario: vi.fn(),
    senhaDefinida: vi.fn(),
  },
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa', papel: 'dono' },
    loja: { id: 'l1', nome: 'Loja' },
    pode: { vender: true, movimentar: true, verDivergencias: true, convidar: true, gerenciarEquipe: true },
    recarregar: vi.fn(),
  },
  dados: { produtoPorId: new Map(), versao: 0 },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  sessao: { enviarLinkNovaSenha: vi.fn(), criarConta: vi.fn(), definirSenha: vi.fn(), alterarNome: vi.fn() },
  empresas: { criarEmpresa: vi.fn(), criarEmpresaExemplo: vi.fn(), tokenDoConvite: vi.fn() },
  vendas: { listarDivergencias: vi.fn(), resolverDivergencia: vi.fn() },
  convite: { guardado: null as string | null, info: null as null | { empresa: string; papel: string; situacao: string }, guardar: vi.fn() },
  suporte: { whatsapp: '', email: '' },
}))

vi.mock('../lib/contato', () => ({ SUPORTE: h.suporte }))
vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../components/TelaCheia', () => ({
  TelaCheia: ({ children, largura = 'max-w-sm' }: { children: React.ReactNode; largura?: string }) => <div className={largura}>{children}</div>,
}))
vi.mock('../components/Convite', () => ({
  conviteGuardado: () => h.convite.guardado,
  useInfoConvite: () => h.convite.info,
  guardarConvite: h.convite.guardar,
}))
vi.mock('../lib/dados', () => ({ sessao: h.sessao, empresas: h.empresas, vendas: h.vendas }))

afterEach(cleanup)

const divergencia = (extra: Partial<Divergencia> = {}): Divergencia => ({
  id: 'd1',
  tipo: 'saldo_negativo',
  descricao: 'Estoque ficou negativo',
  venda_id: 'v1',
  produto_id: 'p1',
  criado_em: '2026-12-01T10:00:00',
  resolvida_em: null,
  resolvida_por_nome: null,
  resolucao: null,
  ...extra,
})

const renderComRota = (ui: React.ReactNode, path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/painel" element={<p>Painel inicial</p>} />
        <Route path="*" element={ui} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  h.auth.usuario = { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' }
  h.auth.entrar.mockReset()
  h.auth.entrar.mockResolvedValue(undefined)
  h.auth.sair.mockReset()
  h.auth.atualizarUsuario.mockReset()
  h.auth.senhaDefinida.mockReset()
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa', papel: 'dono' }
  h.ativa.loja = { id: 'l1', nome: 'Loja' }
  h.ativa.pode = { vender: true, movimentar: true, verDivergencias: true, convidar: true, gerenciarEquipe: true }
  h.ativa.recarregar.mockReset()
  h.ativa.recarregar.mockResolvedValue(undefined)
  h.dados.produtoPorId = new Map()
  h.dados.versao = 0
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.sessao.enviarLinkNovaSenha.mockReset()
  h.sessao.criarConta.mockReset()
  h.sessao.definirSenha.mockReset()
  h.sessao.alterarNome.mockReset()
  h.empresas.criarEmpresa.mockReset()
  h.empresas.criarEmpresaExemplo.mockReset()
  h.empresas.tokenDoConvite.mockReset()
  h.vendas.listarDivergencias.mockReset()
  h.vendas.listarDivergencias.mockResolvedValue([])
  h.vendas.resolverDivergencia.mockReset()
  h.convite.guardado = null
  h.convite.info = null
  h.convite.guardar.mockReset()
  h.suporte.whatsapp = ''
  h.suporte.email = ''
})

describe('Login', () => {
  it('entra com e-mail e senha e mostra convite válido', async () => {
    h.convite.info = { empresa: 'Loja', papel: 'caixa', situacao: 'valido' }
    renderComRota(<Login />)
    expect(screen.getByText(/Você foi convidado para/)).toBeTruthy()
    expect(screen.getByText(/como Caixa/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo' } })
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    await waitFor(() => expect(h.auth.entrar).toHaveBeenCalledWith('ana@teste', 'segredo'))
  })

  it('cria conta, exige nome e mostra confirmação de e-mail', async () => {
    h.sessao.criarConta.mockResolvedValue({ confirmarEmail: true })
    renderComRota(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    expect(screen.getByLabelText('Seu nome')).toBeTruthy()
    fireEvent.submit(screen.getByLabelText('Seu nome').closest('form')!)
    expect(screen.getByText('Informe seu nome.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Seu nome'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo' } })
    fireEvent.submit(screen.getByLabelText('Seu nome').closest('form')!)
    expect(await screen.findByText('Confirme seu e-mail')).toBeTruthy()
    expect(screen.getByText('ana@teste')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para entrar' }))
    expect(screen.getByLabelText('E-mail')).toBeTruthy()
  })

  it('cria conta sem confirmação e entra direto', async () => {
    h.sessao.criarConta.mockResolvedValue({ confirmarEmail: false })
    renderComRota(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Criar conta' }))
    fireEvent.change(screen.getByLabelText('Seu nome'), { target: { value: 'Ana' } })
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'segredo' } })
    fireEvent.submit(screen.getByLabelText('Seu nome').closest('form')!)
    await waitFor(() => expect(h.auth.entrar).toHaveBeenCalledWith('ana@teste', 'segredo'))
  })

  it('pede link de recuperação e volta ao login', async () => {
    h.sessao.enviarLinkNovaSenha.mockResolvedValue(undefined)
    renderComRota(<Login />)
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }))
    expect(screen.getByText('Esqueci minha senha')).toBeTruthy()
    expect(screen.queryByLabelText('Senha')).toBeNull()
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste' } })
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    expect(await screen.findByText('Verifique seu e-mail')).toBeTruthy()
    expect(h.sessao.enviarLinkNovaSenha).toHaveBeenCalledWith('ana@teste')
    fireEvent.click(screen.getByRole('button', { name: 'Voltar para entrar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Esqueci minha senha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getAllByRole('button', { name: 'Entrar' }).length).toBeGreaterThanOrEqual(2)
  })

  it('mostra erro de credenciais e estado de envio', async () => {
    let resolver: () => void = () => {}
    h.auth.entrar.mockReturnValue(new Promise<void>(r => { resolver = r }))
    renderComRota(<Login />)
    fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: 'ana@teste' } })
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'x' } })
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    expect(screen.getByRole('button', { name: 'Entrando...' })).toBeTruthy()
    resolver()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Entrar' })).toBeTruthy())

    h.auth.entrar.mockRejectedValue(new Error('Senha inválida'))
    fireEvent.submit(screen.getByLabelText('E-mail').closest('form')!)
    expect(await screen.findByText('Senha inválida')).toBeTruthy()
  })

  it('NovaSenha valida confirmação, salva e permite sair', async () => {
    h.sessao.definirSenha.mockResolvedValue(undefined)
    const { rerender } = renderComRota(<NovaSenha />)
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'abcdef' } })
    fireEvent.change(screen.getByLabelText('Repita a nova senha'), { target: { value: 'xxxxxx' } })
    fireEvent.submit(screen.getByLabelText('Nova senha').closest('form')!)
    expect(screen.getByText('As senhas não conferem.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Repita a nova senha'), { target: { value: 'abcdef' } })
    fireEvent.submit(screen.getByLabelText('Nova senha').closest('form')!)
    await waitFor(() => expect(h.sessao.definirSenha).toHaveBeenCalledWith('abcdef'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Senha alterada.')
    expect(h.auth.senhaDefinida).toHaveBeenCalled()

    h.sessao.definirSenha.mockRejectedValue(new Error('Senha fraca'))
    rerender(
      <MemoryRouter>
        <NovaSenha />
      </MemoryRouter>,
    )
    fireEvent.change(screen.getByLabelText('Nova senha'), { target: { value: 'abcdef' } })
    fireEvent.change(screen.getByLabelText('Repita a nova senha'), { target: { value: 'abcdef' } })
    fireEvent.submit(screen.getByLabelText('Nova senha').closest('form')!)
    expect(await screen.findByText('Senha fraca')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e sair' }))
    expect(h.auth.sair).toHaveBeenCalled()
  })
})

describe('BoasVindas', () => {
  it('cria empresa, recarrega, avisa e navega', async () => {
    h.empresas.criarEmpresa.mockResolvedValue('e9')
    renderComRota(<BoasVindas />)
    expect(screen.getByText(/Bem-vindo, Ana!/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Nome da empresa *'), { target: { value: 'Agro' } })
    fireEvent.click(screen.getByText('Galpão / distribuidora'))
    fireEvent.change(screen.getByLabelText('Nome da loja'), { target: { value: 'Matriz' } })
    fireEvent.click(screen.getByRole('button', { name: /Criar empresa \(14 dias grátis\)/ }))
    await waitFor(() => expect(h.empresas.criarEmpresa).toHaveBeenCalledWith('Agro', 'galpao', 'Matriz'))
    expect(h.ativa.recarregar).toHaveBeenCalledWith('e9')
    expect(h.toast.sucesso).toHaveBeenCalledWith('Empresa Agro criada.')
    expect(await screen.findByText('Painel inicial')).toBeTruthy()
  })

  it('mostra erro ao criar empresa e libera o botão', async () => {
    h.empresas.criarEmpresa.mockRejectedValue(new Error('Limite de empresas'))
    renderComRota(<BoasVindas />)
    fireEvent.change(screen.getByLabelText('Nome da empresa *'), { target: { value: 'Agro' } })
    fireEvent.submit(screen.getByLabelText('Nome da empresa *').closest('form')!)
    expect(await screen.findByText('Limite de empresas')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Criar empresa/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('cria empresa de exemplo, variante dentro do sistema e sair', async () => {
    h.empresas.criarEmpresaExemplo.mockResolvedValue('ex1')
    const { rerender } = renderComRota(<BoasVindas />)
    fireEvent.click(screen.getByRole('button', { name: /Conhecer com dados de exemplo/ }))
    await waitFor(() => expect(h.empresas.criarEmpresaExemplo).toHaveBeenCalled())
    expect(h.toast.sucesso).toHaveBeenCalledWith('Empresa de exemplo criada. Os dados são fictícios, pode mexer.')

    rerender(
      <MemoryRouter>
        <BoasVindas dentroDoSistema />
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Nova empresa' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Sair/ })).toBeNull()
  })

  it('valida link de convite e guarda o token', () => {
    h.empresas.tokenDoConvite.mockReturnValueOnce(null).mockReturnValueOnce('token')
    renderComRota(<BoasVindas />)
    fireEvent.change(screen.getByLabelText(/Recebi um convite/), { target: { value: 'http://x' } })
    fireEvent.submit(screen.getByLabelText(/Recebi um convite/).closest('form')!)
    expect(screen.getByText(/Convite não reconhecido. Copie o link inteiro/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Recebi um convite/), { target: { value: 'codigo' } })
    fireEvent.submit(screen.getByLabelText(/Recebi um convite/).closest('form')!)
    expect(h.convite.guardar).toHaveBeenCalledWith('token')
  })

  it('sai na tela inicial', () => {
    renderComRota(<BoasVindas />)
    const ajuda = screen.getByRole('link', { name: 'Precisa de ajuda? Ver a central de ajuda' })
    expect(ajuda.getAttribute('href')).toBe('/ajuda.html')
    expect(ajuda.getAttribute('target')).toBe('_blank')
    fireEvent.click(screen.getByRole('button', { name: /Sair/ }))
    expect(h.auth.sair).toHaveBeenCalled()
  })
})

describe('Ajuda/SAC', () => {
  it('mostra as 7 perguntas em details, o aviso de suporte pendente e nenhum link inventado', () => {
    renderComRota(<Ajuda />, '/ajuda')
    expect(screen.getByRole('heading', { name: 'Ajuda' })).toBeTruthy()
    expect(document.querySelectorAll('details')).toHaveLength(7)
    expect(document.querySelectorAll('summary')).toHaveLength(7)
    expect(screen.getByText('Problemas comuns')).toBeTruthy()
    expect(screen.getByText('Aparelhos mostrando coisas diferentes (sincronização)')).toBeTruthy()
    expect(screen.getByText('O contato do suporte do piloto ainda não foi cadastrado pelo dono. Enquanto isso, use o canal de suporte descrito na Política de Privacidade.')).toBeTruthy()
    expect(document.querySelectorAll('a[href*="wa.me"], a[href^="mailto:"]')).toHaveLength(0)
    const linkPublico = screen.getByRole('link', { name: 'Central de ajuda (para mandar para a equipe)' })
    expect(linkPublico.getAttribute('href')).toBe('/ajuda.html')
  })

  it('com os dados de contato preenchidos mostra WhatsApp e e-mail com os valores visíveis', () => {
    h.suporte.whatsapp = '(71) 99999-9999'
    h.suporte.email = 'suporte@exemplo.test'
    renderComRota(<Ajuda />, '/ajuda')
    const zap = screen.getByRole('link', { name: /Falar no WhatsApp/ })
    expect(zap.getAttribute('href')).toBe('https://wa.me/71999999999?text=Preciso%20de%20ajuda%20com%20o%20ERP%20Galp%C3%A3o')
    expect(zap.getAttribute('target')).toBe('_blank')
    expect(zap.textContent).toContain('(71) 99999-9999')
    const email = screen.getByRole('link', { name: /Enviar e-mail/ })
    expect(email.getAttribute('href')).toBe('mailto:suporte@exemplo.test')
    expect(email.textContent).toContain('suporte@exemplo.test')
    expect(screen.queryByText(/ainda não foi cadastrado pelo dono/)).toBeNull()
  })
})

describe('Mais', () => {
  it('mostra todos os atalhos, dados da pessoa e abre o PDV', () => {
    renderComRota(<Mais />)
    expect(screen.getByText('Mais')).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Tema da interface' })).toBeTruthy()
    expect(screen.getByText('Ana Vitor')).toBeTruthy()
    expect(screen.getByText(/Dono em Empresa · ana@teste/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Abrir o caixa \(PDV\)/ })).toBeTruthy()
    for (const titulo of ['Vendas', 'Serviços', 'Divergências', 'Produtos', 'Relatórios', 'Inventário', 'Equipe', 'Ajuda', 'Empresa']) {
      expect(screen.getAllByText(titulo).length).toBeGreaterThan(0)
    }
    const ajuda = screen.getByRole('link', { name: /^Ajuda/ })
    expect(ajuda.getAttribute('href')).toBe('/ajuda')
    expect(ajuda.textContent).toContain('Problemas comuns resolvidos passo a passo e contato do suporte')
  })

  it('troca o tema em Aparência, aplica na hora e guarda a preferência', () => {
    localStorage.clear()
    renderComRota(<Mais />)
    const grupo = screen.getByRole('group', { name: 'Tema da interface' })
    fireEvent.click(within(grupo).getByRole('button', { name: 'Escuro' }))
    expect(document.documentElement.dataset.tema).toBe('escuro')
    expect(localStorage.getItem('ponto-tema')).toBe('"escuro"')
    expect(within(grupo).getByRole('button', { name: 'Escuro' }).getAttribute('aria-current')).toBe('true')
    fireEvent.click(within(grupo).getByRole('button', { name: 'Claro' }))
    expect(document.documentElement.dataset.tema).toBe('claro')
    expect(localStorage.getItem('ponto-tema')).toBe('"claro"')
    fireEvent.click(within(grupo).getByRole('button', { name: 'Automático' }))
    expect(localStorage.getItem('ponto-tema')).toBe('"auto"')
    localStorage.clear()
    delete document.documentElement.dataset.tema
  })

  it('não altera o nome quando a pessoa não está logada', () => {
    h.auth.usuario = null
    renderComRota(<Mais />)
    fireEvent.click(screen.getByRole('button', { name: 'Alterar meu nome' }))
    fireEvent.submit(screen.getByLabelText(/Como seu nome aparece/).closest('form')!)
    expect(h.sessao.alterarNome).not.toHaveBeenCalled()
  })

  it('esconde atalhos sem permissão', () => {
    h.ativa.pode = { vender: false, movimentar: false, verDivergencias: false, convidar: false, gerenciarEquipe: false }
    h.auth.usuario = { id: 'u1', nome: 'Ana', email: '' }
    renderComRota(<Mais />)
    expect(screen.queryByRole('link', { name: /Abrir o caixa/ })).toBeNull()
    expect(screen.queryByText('Divergências')).toBeNull()
    expect(screen.queryByText('Inventário')).toBeNull()
    expect(screen.queryByText('Equipe')).toBeNull()
    expect(screen.queryByText(/ana@teste/)).toBeNull()
  })

  it('edita o nome pelo modal e trata erro', async () => {
    h.sessao.alterarNome.mockResolvedValue({ id: 'u1', nome: 'Ana Nova', email: 'ana@teste' })
    renderComRota(<Mais />)
    fireEvent.click(screen.getByRole('button', { name: 'Alterar meu nome' }))
    const campo = screen.getByLabelText(/Como seu nome aparece/)
    fireEvent.change(campo, { target: { value: 'Ana Nova' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.sessao.alterarNome).toHaveBeenCalledWith('u1', 'Ana Nova'))
    expect(h.auth.atualizarUsuario).toHaveBeenCalled()
    expect(h.toast.sucesso).toHaveBeenCalledWith('Nome atualizado.')

    h.sessao.alterarNome.mockRejectedValue(new Error('Falhou'))
    fireEvent.click(screen.getByRole('button', { name: 'Alterar meu nome' }))
    fireEvent.change(screen.getByLabelText(/Como seu nome aparece/), { target: { value: 'Outra' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Falhou')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('desabilita salvar com nome vazio e sai', () => {
    renderComRota(<Mais />)
    fireEvent.click(screen.getByRole('button', { name: 'Alterar meu nome' }))
    fireEvent.change(screen.getByLabelText(/Como seu nome aparece/), { target: { value: '   ' } })
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Sair deste aparelho/ }))
    expect(h.auth.sair).toHaveBeenCalled()
  })
})

describe('Divergencias', () => {
  it('redireciona sem permissão', async () => {
    h.ativa.pode = { vender: false, movimentar: false, verDivergencias: false, convidar: false, gerenciarEquipe: false }
    renderComRota(<Divergencias />, '/divergencias')
    expect(await screen.findByText('Painel inicial')).toBeTruthy()
  })

  it('lista abertas, resolve e ajusta estoque', async () => {
    h.dados.produtoPorId = new Map([['p1', { id: 'p1', nome: 'Glifosato' }]])
    h.vendas.listarDivergencias.mockResolvedValue([
      divergencia(),
      divergencia({ id: 'd2', tipo: 'numero_repetido', produto_id: null, descricao: 'Número repetido' }),
      divergencia({ id: 'd3', tipo: 'tipo_novo', produto_id: null, descricao: 'Tipo desconhecido' }),
    ])
    h.vendas.resolverDivergencia.mockResolvedValue(undefined)
    renderComRota(<Divergencias />, '/divergencias')
    expect(await screen.findByText(/Estoque negativo/)).toBeTruthy()
    expect(screen.getAllByText(/Glifosato/).length).toBeGreaterThan(0)
    expect(screen.getByText('Número de venda repetido')).toBeTruthy()
    expect(screen.getByText('tipo_novo')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Ajustar estoque/ })).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: /Resolver/ })[0])
    const confirmar = screen.getByRole('button', { name: 'Marcar como resolvida' }) as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('O que foi feito *'), { target: { value: 'Ajuste feito' } })
    expect((screen.getByRole('button', { name: 'Marcar como resolvida' }) as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como resolvida' }))
    await waitFor(() => expect(h.vendas.resolverDivergencia).toHaveBeenCalledWith('d1', 'Ajuste feito'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Divergência resolvida.')
    expect(h.vendas.listarDivergencias).toHaveBeenCalledTimes(2)
  })

  it('mostra erro ao resolver e não mostra ajuste sem movimentar', async () => {
    h.ativa.pode = { ...h.ativa.pode, movimentar: false }
    h.vendas.listarDivergencias.mockResolvedValue([divergencia()])
    h.vendas.resolverDivergencia.mockRejectedValue(new Error('Falha ao resolver'))
    renderComRota(<Divergencias />, '/divergencias')
    await screen.findByText(/Estoque negativo/)
    expect(screen.queryByRole('link', { name: /Ajustar estoque/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Resolver/ }))
    fireEvent.change(screen.getByLabelText('O que foi feito *'), { target: { value: 'Tentei' } })
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como resolvida' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha ao resolver'))
  })

  it('alterna para resolvidas, mostra resolução e estado vazio', async () => {
    h.vendas.listarDivergencias.mockResolvedValueOnce([divergencia()])
    const { } = renderComRota(<Divergencias />, '/divergencias')
    await screen.findByText(/Estoque negativo/)
    h.vendas.listarDivergencias.mockResolvedValueOnce([
      divergencia({ resolvida_em: '2026-12-02T10:00:00', resolvida_por_nome: 'Bia', resolucao: 'Contagem corrigida' }),
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Resolvidas' }))
    expect(await screen.findByText(/Contagem corrigida/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Resolver/ })).toBeNull()

    h.vendas.listarDivergencias.mockResolvedValueOnce([])
    fireEvent.click(screen.getByRole('button', { name: 'Abertas' }))
    expect(await screen.findByText('Nada para conferir')).toBeTruthy()

    h.vendas.listarDivergencias.mockResolvedValueOnce([])
    fireEvent.click(screen.getByRole('button', { name: 'Resolvidas' }))
    expect(await screen.findByText('Nenhuma divergência resolvida')).toBeTruthy()
  })

  it('mostra erro de recarga mantendo a última lista carregada', async () => {
    h.vendas.listarDivergencias.mockResolvedValueOnce([divergencia()])
    const { rerender } = renderComRota(<Divergencias />, '/divergencias')
    await screen.findByText(/Estoque negativo/)
    h.vendas.listarDivergencias.mockRejectedValueOnce(new Error('Sem conexão'))
    h.dados.versao = 1
    rerender(
      <MemoryRouter initialEntries={['/divergencias']}>
        <Routes>
          <Route path="*" element={<Divergencias />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Sem conexão')).toBeTruthy()
  })
})
