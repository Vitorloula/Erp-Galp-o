// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { Outlet } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'

const h = vi.hoisted(() => ({
  configurado: true,
  fiscal: false,
  whatsapp: false,
  guardarUrl: vi.fn(),
  convite: { token: null as string | null, limpar: vi.fn() },
  auth: { usuario: null as null | { id: string; nome: string }, pronto: true, definindoSenha: false },
  empresa: {
    vinculos: null as unknown[] | null,
    empresa: null as null | { empresa_id: string; nome: string },
    lojas: null as unknown[] | null,
    loja: null as null | { id: string; nome: string },
    erro: null as string | null,
  },
  adminSouAdmin: vi.fn(),
}))

vi.mock('./components/Convite', () => ({
  guardarConviteDaUrl: h.guardarUrl,
  useConvitePendente: () => h.convite,
  ConvitePendente: () => <p>Convite pendente</p>,
}))
vi.mock('./components/Layout', () => ({ Layout: () => <Outlet /> }))
vi.mock('./components/Toast', () => ({
  ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useToast: () => ({ sucesso: vi.fn(), erro: vi.fn() }),
}))
vi.mock('./components/TelaCheia', () => ({
  TelaCheia: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('./contexto/Auth', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => h.auth,
}))
vi.mock('./contexto/Empresa', () => ({
  EmpresaProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useEmpresa: () => h.empresa,
}))
vi.mock('./contexto/Dados', () => ({
  DadosProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('./lib/dados', () => ({ get configurado() { return h.configurado } }))
vi.mock('./lib/recursos', () => ({
  get FISCAL_ATIVO() { return h.fiscal },
  get WHATSAPP_ATIVO() { return h.whatsapp },
}))
vi.mock('./lib/admin/cliente', () => ({ adminSouAdmin: h.adminSouAdmin }))

vi.mock('./pages/BoasVindas', () => ({ BoasVindas: () => <p>BoasVindas</p> }))
vi.mock('./pages/EmpresaConfig', () => ({ EmpresaConfig: () => <p>EmpresaConfig</p> }))
vi.mock('./pages/Divergencias', () => ({ Divergencias: () => <p>Divergencias</p> }))
vi.mock('./pages/Equipe', () => ({ Equipe: () => <p>Equipe</p> }))
vi.mock('./pages/Estoque', () => ({ Estoque: () => <p>Estoque</p> }))
vi.mock('./pages/Fiscal', () => ({ Fiscal: () => <p>Fiscal</p> }))
vi.mock('./pages/WhatsappConectar', () => ({ WhatsappConectar: () => <p>WhatsappConectar</p> }))
vi.mock('./pages/WhatsappConversas', () => ({ WhatsappConversas: () => <p>WhatsappConversas</p> }))
vi.mock('./pages/WhatsappUso', () => ({ WhatsappUso: () => <p>WhatsappUso</p> }))
vi.mock('./pages/Historico', () => ({ Historico: () => <p>Historico</p> }))
vi.mock('./pages/Inventario', () => ({ Inventario: () => <p>Inventario</p> }))
vi.mock('./pages/Login', () => ({ Login: () => <p>Login</p>, NovaSenha: () => <p>NovaSenha</p> }))
vi.mock('./pages/Mais', () => ({ Mais: () => <p>Mais</p> }))
vi.mock('./pages/Movimentar', () => ({ Movimentar: () => <p>Movimentar</p> }))
vi.mock('./pages/Painel', () => ({ Painel: () => <p>Painel</p> }))
vi.mock('./pages/ProdutoDetalhe', () => ({ ProdutoDetalhe: () => <p>ProdutoDetalhe</p> }))
vi.mock('./pages/Produtos', () => ({ Produtos: () => <p>Produtos</p> }))
vi.mock('./pages/pdv/Pdv', () => ({ Pdv: () => <p>Pdv</p> }))
vi.mock('./pages/Servicos', () => ({ Servicos: () => <p>Servicos</p> }))
vi.mock('./pages/ServicosAgenda', () => ({ ServicosAgenda: () => <p>ServicosAgenda</p> }))
vi.mock('./pages/ServicosRecebimento', () => ({ ServicosRecebimento: () => <p>ServicosRecebimento</p> }))
vi.mock('./pages/ServicosDetalhe', () => ({ ServicosDetalhe: () => <p>ServicosDetalhe</p> }))
vi.mock('./pages/Relatorios', () => ({ Relatorios: () => <p>Relatorios</p> }))
vi.mock('./pages/Vendas', () => ({ Vendas: () => <p>Vendas</p> }))
vi.mock('./pages/admin/AdminLayout', () => ({ AdminLayout: () => <><p>AdminLayout</p><Outlet /></> }))
vi.mock('./pages/admin/AdminPainel', () => ({ AdminPainel: () => <p>AdminPainel</p> }))
vi.mock('./pages/admin/AdminEmpresa', () => ({ AdminEmpresa: () => <p>AdminEmpresa</p> }))
vi.mock('./pages/admin/AdminObservabilidade', () => ({ AdminObservabilidade: () => <p>AdminObservabilidade</p> }))
vi.mock('./pages/admin/AdminIncidentes', () => ({ AdminIncidentes: () => <p>AdminIncidentes</p> }))
vi.mock('./pages/admin/AdminAuditoria', () => ({ AdminAuditoria: () => <p>AdminAuditoria</p> }))

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
})

beforeEach(() => {
  h.configurado = true
  h.fiscal = false
  h.whatsapp = false
  h.guardarUrl.mockReset()
  h.convite = { token: null, limpar: vi.fn() }
  h.auth = { usuario: null, pronto: true, definindoSenha: false }
  h.empresa = { vinculos: null, empresa: null, lojas: null, loja: null, erro: null }
  h.adminSouAdmin.mockReset()
  h.adminSouAdmin.mockResolvedValue(false)
})

const renderApp = (path = '/') => {
  window.history.replaceState(null, '', path)
  return render(<App />)
}

describe('App', () => {
  it('avisa quando o Supabase não está configurado', () => {
    h.configurado = false
    renderApp()
    expect(screen.getByText(/Sistema sem configuração/)).toBeTruthy()
  })

  it('aguarda o auth e mostra login ou nova senha', async () => {
    h.auth.pronto = false
    const { unmount } = renderApp()
    expect(screen.getByText('Abrindo o sistema...')).toBeTruthy()
    unmount()

    h.auth.pronto = true
    renderApp()
    expect(await screen.findByText('Login')).toBeTruthy()
    cleanup()

    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.auth.definindoSenha = true
    renderApp()
    expect(await screen.findByText('NovaSenha')).toBeTruthy()
  })

  it('mostra convite pendente, carregamentos e boas-vindas', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.convite = { token: 'abc', limpar: vi.fn() }
    const { unmount } = renderApp()
    expect(await screen.findByText('Convite pendente')).toBeTruthy()
    unmount()

    h.convite = { token: null, limpar: vi.fn() }
    h.empresa = { ...h.empresa, vinculos: null }
    renderApp()
    expect(await screen.findByText('Abrindo a empresa...')).toBeTruthy()
    cleanup()

    h.empresa = { ...h.empresa, vinculos: [], empresa: null }
    renderApp()
    expect(await screen.findByText('BoasVindas')).toBeTruthy()
    cleanup()

    h.empresa = { ...h.empresa, vinculos: [{}], empresa: { empresa_id: 'e1', nome: 'E' }, lojas: null }
    renderApp()
    expect(await screen.findByText('Abrindo a loja...')).toBeTruthy()
  })

  it('avisa quando não há loja ativa, com e sem mensagem de erro', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.empresa = { ...h.empresa, vinculos: [{}], empresa: { empresa_id: 'e1', nome: 'E' }, lojas: [], loja: null, erro: null }
    renderApp()
    expect(await screen.findByText(/Você não tem acesso a nenhuma loja ativa/)).toBeTruthy()
    cleanup()

    h.empresa = { ...h.empresa, erro: 'Erro da empresa' }
    renderApp()
    expect(await screen.findByText('Erro da empresa')).toBeTruthy()
  })

  it('roteia o caixa e a retaguarda com empresa e loja ativas', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.empresa = {
      vinculos: [{}],
      empresa: { empresa_id: 'e1', nome: 'E' },
      lojas: [{ id: 'l1' }],
      loja: { id: 'l1', nome: 'Loja' },
      erro: null,
    }
    const { unmount } = renderApp('/pdv')
    expect(await screen.findByText('Pdv')).toBeTruthy()
    unmount()

    renderApp('/painel')
    expect(await screen.findByText('Painel')).toBeTruthy()
    cleanup()

    renderApp('/produtos/abc')
    expect(await screen.findByText('ProdutoDetalhe')).toBeTruthy()
    cleanup()

    renderApp('/rota-inexistente')
    expect(await screen.findByText('Painel')).toBeTruthy()
    expect(window.location.pathname).toBe('/painel')
  })

  it('liga e desliga as rotas de fiscal e WhatsApp', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.empresa = {
      vinculos: [{}],
      empresa: { empresa_id: 'e1', nome: 'E' },
      lojas: [{ id: 'l1' }],
      loja: { id: 'l1', nome: 'Loja' },
      erro: null,
    }
    h.fiscal = true
    h.whatsapp = true
    const { unmount } = renderApp('/fiscal')
    expect(await screen.findByText('Fiscal')).toBeTruthy()
    unmount()

    renderApp('/whatsapp')
    expect(await screen.findByText('WhatsappConversas')).toBeTruthy()
    cleanup()

    h.fiscal = false
    h.whatsapp = false
    renderApp('/fiscal')
    expect(await screen.findByText('Painel')).toBeTruthy()
    cleanup()

    renderApp('/whatsapp')
    expect(await screen.findByText('Painel')).toBeTruthy()
  })

  it('leva super admin para /admin e espera a verificação', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.adminSouAdmin.mockReturnValue(new Promise(() => {}))
    renderApp('/painel')
    expect(screen.getByText('Abrindo o sistema...')).toBeTruthy()
    cleanup()

    h.adminSouAdmin.mockResolvedValue(true)
    renderApp('/admin')
    expect(await screen.findByText('AdminPainel')).toBeTruthy()
    expect(screen.getByText('AdminLayout')).toBeTruthy()
  })

  it('redireciona super admin que está fora de /admin', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.adminSouAdmin.mockResolvedValue(true)
    renderApp('/painel')
    await waitFor(() => expect(window.location.pathname).toBe('/admin'), { timeout: 2000 })
  })

  it('mantém rotas de admin para quem não é super admin e trata falha da verificação', async () => {
    h.auth.usuario = { id: 'u1', nome: 'Ana' }
    h.adminSouAdmin.mockRejectedValue(new Error('sem rede'))
    const { unmount } = renderApp('/admin')
    expect(await screen.findByText('AdminLayout')).toBeTruthy()
    unmount()

    h.adminSouAdmin.mockResolvedValue(false)
    renderApp('/admin/empresas/e1')
    expect(await screen.findByText('AdminEmpresa')).toBeTruthy()
    cleanup()

    renderApp('/admin')
    expect(await screen.findByText('AdminPainel')).toBeTruthy()
    cleanup()

    renderApp('/admin/logs')
    expect(await screen.findByText('AdminObservabilidade')).toBeTruthy()
    cleanup()

    renderApp('/admin/incidentes')
    expect(await screen.findByText('AdminIncidentes')).toBeTruthy()
    cleanup()

    renderApp('/admin/auditoria')
    expect(await screen.findByText('AdminAuditoria')).toBeTruthy()
  })
})
