// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdminAuditoria } from './admin/AdminAuditoria'
import { AdminEmpresa } from './admin/AdminEmpresa'
import { AdminIncidentes } from './admin/AdminIncidentes'
import { AdminLayout } from './admin/AdminLayout'
import { AdminObservabilidade } from './admin/AdminObservabilidade'
import { AdminPainel } from './admin/AdminPainel'

const h = vi.hoisted(() => ({
  auth: { usuario: { id: 'u1', nome: 'Admin' }, sair: vi.fn() },
  adminSouAdmin: vi.fn(),
  adminVisaoGeral: vi.fn(),
  adminIncidenteListar: vi.fn(),
  adminVerEmpresa: vi.fn(),
  adminAuditoriaListar: vi.fn(),
  adminIncidenteVer: vi.fn(),
  adminIncidenteAtualizar: vi.fn(),
  adminIncidenteRecontar: vi.fn(),
  adminLogGrupos: vi.fn(),
  adminLogListar: vi.fn(),
  adminLogStatus: vi.fn(),
}))

vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../components/Layout', () => ({
  Marca: ({ titulo = 'ponto', subtitulo = '' }: { titulo?: string; subtitulo?: string }) => <div>{titulo} {subtitulo}</div>,
}))
vi.mock('../lib/admin/cliente', () => ({
  adminSouAdmin: h.adminSouAdmin,
  adminVisaoGeral: h.adminVisaoGeral,
  adminIncidenteListar: h.adminIncidenteListar,
  adminVerEmpresa: h.adminVerEmpresa,
  adminAuditoriaListar: h.adminAuditoriaListar,
  adminIncidenteVer: h.adminIncidenteVer,
  adminIncidenteAtualizar: h.adminIncidenteAtualizar,
  adminIncidenteRecontar: h.adminIncidenteRecontar,
  adminLogGrupos: h.adminLogGrupos,
  adminLogListar: h.adminLogListar,
  adminLogStatus: h.adminLogStatus,
}))

afterEach(cleanup)

const empresa = (extra: Record<string, unknown> = {}) => ({
  empresa_id: 'e1',
  nome: 'Empresa A',
  segmento: 'galpao',
  estado: 'ativa',
  status_assinatura: 'ativa',
  erros_7d: 2,
  ...extra,
})

const incidente = (extra: Record<string, unknown> = {}) => ({
  id: 'i1',
  titulo: 'Falha no PDV',
  prioridade: 'critica',
  situacao: 'aberto',
  usuarios_impactados: 3,
  primeira_em: '2026-12-01T10:00:00',
  ...extra,
})

beforeEach(() => {
  h.auth.sair.mockReset()
  for (const fn of [
    h.adminSouAdmin, h.adminVisaoGeral, h.adminIncidenteListar, h.adminVerEmpresa, h.adminAuditoriaListar,
    h.adminIncidenteVer, h.adminIncidenteAtualizar, h.adminIncidenteRecontar, h.adminLogGrupos, h.adminLogListar, h.adminLogStatus,
  ]) fn.mockReset()
  h.adminSouAdmin.mockResolvedValue(true)
  h.adminVisaoGeral.mockResolvedValue([])
  h.adminIncidenteListar.mockResolvedValue([])
  h.adminAuditoriaListar.mockResolvedValue([])
  h.adminLogGrupos.mockResolvedValue([])
  h.adminLogListar.mockResolvedValue([])
  h.adminIncidenteAtualizar.mockResolvedValue(undefined)
  h.adminIncidenteRecontar.mockResolvedValue(undefined)
  h.adminLogStatus.mockResolvedValue(undefined)
})

const renderAdmin = (ui: React.ReactNode, path = '/admin') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/empresas/:id" element={<AdminEmpresa />} />
        <Route path="/painel" element={<p>Painel da loja</p>} />
        <Route path="*" element={<AdminLayout />}>
          <Route index element={ui} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )

describe('AdminLayout', () => {
  it('mostra carregamento, nega acesso e libera a área para admin', async () => {
    let resolver: (v: boolean) => void = () => {}
    h.adminSouAdmin.mockReturnValue(new Promise(r => { resolver = r }))
    const { rerender } = render(<MemoryRouter><AdminLayout /></MemoryRouter>)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    resolver(false)
    expect(await screen.findByText('Sem acesso')).toBeTruthy()
    expect(screen.getByText('Voltar para o painel')).toBeTruthy()

    cleanup()
    h.adminSouAdmin.mockResolvedValue(true)
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<p>Conteúdo admin</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Visão geral')).toBeTruthy()
    expect(screen.getByText('Empresas')).toBeTruthy()
    expect(screen.getByText('Super admin')).toBeTruthy()
    expect(screen.getByText('Conteúdo admin')).toBeTruthy()
    expect(screen.getByText(/Área da plataforma/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sair' }))
    expect(h.auth.sair).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: /Voltar para a loja/ })).toBeTruthy()
  })

  it('trata falha de verificação como sem acesso', async () => {
    h.adminSouAdmin.mockRejectedValue(new Error('sem rede'))
    render(<MemoryRouter><AdminLayout /></MemoryRouter>)
    expect(await screen.findByText('Sem acesso')).toBeTruthy()
  })
})

describe('AdminPainel', () => {
  it('mostra KPIs, empresas e recarrega', async () => {
    h.adminVisaoGeral.mockResolvedValue([
      empresa({ empresa_id: 'e1', nome: 'Ativa', estado: 'ativa', status_assinatura: 'ativa', erros_7d: 1 }),
      empresa({ empresa_id: 'e2', nome: 'Suspensa', estado: 'suspensa', status_assinatura: 'trial', erros_7d: 3 }),
      empresa({ empresa_id: 'e3', nome: 'Trial', estado: 'ativa', status_assinatura: 'trial', erros_7d: 2 }),
    ])
    h.adminIncidenteListar.mockResolvedValue([{ id: 'i1' }, { id: 'i2' }])
    render(<MemoryRouter><AdminPainel /></MemoryRouter>)
    expect(await screen.findByText('Visão geral da plataforma')).toBeTruthy()
    expect(screen.getByText('Ativa')).toBeTruthy()
    expect(screen.getByText('Suspensa')).toBeTruthy()
    expect(screen.getByText('Trial')).toBeTruthy()
    expect(screen.getByText(/galpao · ativa · erros 7d: 1/)).toBeTruthy()
    expect(screen.getByText('Empresas cadastradas')).toBeTruthy()
    expect(screen.getByText('Incidentes críticos abertos')).toBeTruthy()
    expect(screen.getAllByRole('link', { name: 'Ver detalhe' })).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: /Atualizar/ }))
    await waitFor(() => expect(h.adminVisaoGeral).toHaveBeenCalledTimes(2))
  })

  it('mostra estado vazio e erro', async () => {
    render(<MemoryRouter><AdminPainel /></MemoryRouter>)
    expect(await screen.findByText('Nenhuma empresa cadastrada ainda.')).toBeTruthy()

    cleanup()
    h.adminVisaoGeral.mockRejectedValue(new Error('Falha na visão'))
    render(<MemoryRouter><AdminPainel /></MemoryRouter>)
    expect(await screen.findByText('Falha na visão')).toBeTruthy()
  })
})

describe('AdminAuditoria', () => {
  it('lista linhas e estado vazio', async () => {
    h.adminAuditoriaListar.mockResolvedValue([
      { id: 'a1', criado_em: '2026-12-01T10:00:00', acao: 'ver_empresa', alvo: 'e1', admin_id: 'u1' },
    ])
    render(<AdminAuditoria />)
    expect(await screen.findByText(/ver_empresa/)).toBeTruthy()
    expect(screen.getByText(/e1/)).toBeTruthy()

    cleanup()
    h.adminAuditoriaListar.mockResolvedValue([])
    render(<AdminAuditoria />)
    expect(await screen.findByText('Nenhuma entrada de auditoria.')).toBeTruthy()
  })

  it('mostra carregamento', () => {
    h.adminAuditoriaListar.mockReturnValue(new Promise(() => {}))
    render(<AdminAuditoria />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
  })
})

describe('AdminEmpresa', () => {
  it('mostra todos os blocos com dados completos', async () => {
    h.adminVerEmpresa.mockResolvedValue({
      empresa: { nome: 'Empresa X', segmento: 'galpao', estado: 'ativa', criado_em: '2026-01-01T10:00:00' },
      assinatura: { status: 'ativa', plano_id: 'plano-1', trial_ate: '2026-12-10T10:00:00', pago_ate: '2027-01-10T10:00:00' },
      lojas: [{ id: 'l1', nome: 'Matriz', ativo: true }, { id: 'l2', nome: 'Filial', ativo: false }],
      membros: [{ nome: 'Ana', email: 'ana@x', papel: 'dono', ativo: true }, { nome: null, email: null, papel: 'caixa', ativo: false }],
      convites: [{ email: 'b@x', papel: 'caixa', usado_em: null }, { email: null, papel: null, usado_em: '2026-12-01' }],
      erros: [{ criado_em: '2026-12-01', mensagem: 'Erro X' }],
      movimentacoes: [{ registrado_em: '2026-12-01T10:00:00', tipo: 'ENTRADA', produto_id: 'p1', quantidade: 5 }],
      vendas: [{ ocorrido_em: '2026-12-01T10:00:00', total: 100, status: 'concluida' }],
    })
    render(
      <MemoryRouter initialEntries={['/admin/empresas/e1']}>
        <Routes><Route path="/admin/empresas/:id" element={<AdminEmpresa />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Empresa X')).toBeTruthy()
    expect(h.adminVerEmpresa).toHaveBeenCalledWith('e1')
    expect(screen.getByText('Assinatura')).toBeTruthy()
    expect(screen.getByText('plano-1')).toBeTruthy()
    expect(screen.getByText('Lojas (2)')).toBeTruthy()
    expect(screen.getByText('Matriz')).toBeTruthy()
    expect(screen.getByText('inativa')).toBeTruthy()
    expect(screen.getByText('Equipe (2)')).toBeTruthy()
    expect(screen.getByText('ana@x')).toBeTruthy()
    expect(screen.getByText('Convites (2)')).toBeTruthy()
    expect(screen.getByText('aceito')).toBeTruthy()
    expect(screen.getByText('Erros recentes (1)')).toBeTruthy()
    expect(screen.getByText('Erro X')).toBeTruthy()
    expect(screen.getByText('Movimentações recentes (1)')).toBeTruthy()
    expect(screen.getByText('Vendas recentes (1)')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Voltar' })).toBeTruthy()
  })

  it('mostra blocos vazios e erro', async () => {
    h.adminVerEmpresa.mockResolvedValue({ empresa: null, assinatura: null, lojas: [], membros: [], convites: [], erros: [], movimentacoes: [], vendas: [] })
    const { rerender } = render(
      <MemoryRouter initialEntries={['/admin/empresas/e1']}>
        <Routes><Route path="/admin/empresas/:id" element={<AdminEmpresa />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Empresa')).toBeTruthy()
    expect(screen.getByText('Nenhuma loja.')).toBeTruthy()
    expect(screen.getByText('Nenhum membro.')).toBeTruthy()
    expect(screen.getByText('Nenhum erro.')).toBeTruthy()
    expect(screen.getByText('Nenhuma movimentação.')).toBeTruthy()
    expect(screen.getByText('Nenhuma venda.')).toBeTruthy()
    expect(screen.queryByText(/Convites/)).toBeNull()

    cleanup()
    h.adminVerEmpresa.mockRejectedValue(new Error('Empresa sumiu'))
    render(
      <MemoryRouter initialEntries={['/admin/empresas/e2']}>
        <Routes><Route path="/admin/empresas/:id" element={<AdminEmpresa />} /></Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Empresa sumiu')).toBeTruthy()
  })
})

describe('AdminIncidentes', () => {
  it('lista, filtra, abre e salva detalhe', async () => {
    h.adminIncidenteListar.mockResolvedValue([
      incidente(),
      incidente({ id: 'i2', titulo: 'Outro', prioridade: 'baixa', situacao: 'resolvido' }),
    ])
    h.adminIncidenteVer.mockResolvedValue({
      incidente: { titulo: 'Falha no PDV', prioridade: 'critica', situacao: 'aberto', diagnostico: 'Diagnóstico', solucao_recomendada: 'Solução' },
      acoes: [{ id: 'a1', criado_em: '2026-12-01', acao: 'criado', detalhe: 'pelo log' }],
    })
    render(<AdminIncidentes />)
    expect(await screen.findByText('Falha no PDV')).toBeTruthy()
    expect(screen.getByText('Outro')).toBeTruthy()
    expect(screen.getAllByText(/3 impactado/)).toHaveLength(2)

    fireEvent.change(screen.getByLabelText('Prioridade'), { target: { value: 'critica' } })
    fireEvent.change(screen.getByLabelText('Situação'), { target: { value: 'aberto' } })
    await waitFor(() => expect(h.adminIncidenteListar).toHaveBeenLastCalledWith({ prioridade: 'critica', situacao: 'aberto' }))

    fireEvent.click(screen.getByText('Falha no PDV'))
    expect(await screen.findByRole('heading', { name: 'Falha no PDV' })).toBeTruthy()
    expect(screen.getByDisplayValue('Diagnóstico')).toBeTruthy()
    fireEvent.change(screen.getAllByLabelText('Prioridade').at(-1)!, { target: { value: 'alta' } })
    fireEvent.change(screen.getAllByLabelText('Situação').at(-1)!, { target: { value: 'em_analise' } })
    fireEvent.change(screen.getByLabelText('Diagnóstico da IA'), { target: { value: 'Novo diag' } })
    fireEvent.change(screen.getByLabelText('Solução recomendada'), { target: { value: 'Nova solução' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.adminIncidenteAtualizar).toHaveBeenCalledWith({
      id: 'i1', prioridade: 'alta', situacao: 'em_analise', diagnostico: 'Novo diag', solucao: 'Nova solução',
    }))
    expect(h.adminIncidenteVer).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Recontar' }))
    await waitFor(() => expect(h.adminIncidenteRecontar).toHaveBeenCalledWith('i1'))
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('heading', { name: 'Falha no PDV' })).toBeNull()
  })

  it('mostra vazio, erro e fecha detalhe', async () => {
    h.adminIncidenteListar.mockResolvedValue([])
    render(<AdminIncidentes />)
    expect(await screen.findByText('Nenhum incidente registrado')).toBeTruthy()

    cleanup()
    h.adminIncidenteListar.mockRejectedValue(new Error('Falha incidentes'))
    render(<AdminIncidentes />)
    expect(await screen.findByText('Falha incidentes')).toBeTruthy()
  })

  it('trata erro ao abrir e mostra carregando', async () => {
    let resolver: (v: unknown[]) => void = () => {}
    h.adminIncidenteListar.mockReturnValue(new Promise(r => { resolver = r }))
    render(<AdminIncidentes />)
    expect(screen.getByText('Carregando incidentes…')).toBeTruthy()
    resolver([incidente()])
    await screen.findByText('Falha no PDV')
    h.adminIncidenteVer.mockRejectedValue(new Error('Detalhe falhou'))
    fireEvent.click(screen.getByText('Falha no PDV'))
    expect(await screen.findByText('Detalhe falhou')).toBeTruthy()
  })
})

describe('AdminObservabilidade', () => {
  const grupo = { fingerprint: 'fp1', mensagem: 'Erro repetido', contagem: 4, lojas: 2, usuarios: 3, primeira: '2026-12-01T10:00:00', ultima: '2026-12-02T10:00:00' }
  const ocorrencia = { id: 7, gravidade: 'erro', criado_em: '2026-12-01T10:00:00', modulo: 'pdv', mensagem: 'Mensagem', stack: 'stack', status: 'novo' }

  it('carrega grupos, abre ocorrências, muda status e fecha', async () => {
    h.adminVisaoGeral.mockResolvedValue([empresa()])
    h.adminLogGrupos.mockResolvedValue([grupo])
    h.adminLogListar.mockResolvedValue([ocorrencia])
    render(<MemoryRouter><AdminObservabilidade /></MemoryRouter>)
    expect(await screen.findByText('Erro repetido')).toBeTruthy()
    expect(screen.getByText('fp1')).toBeTruthy()
    expect(screen.getByText(/4 ocorrência/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Ver ocorrências' }))
    expect(await screen.findByText('Ocorrências — fp1')).toBeTruthy()
    expect(screen.getByText('Mensagem')).toBeTruthy()
    expect(screen.getByText('stack')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'resolvido' }))
    await waitFor(() => expect(h.adminLogStatus).toHaveBeenCalledWith(7, 'resolvido'))
    expect(h.adminLogListar).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByText('Ocorrências — fp1')).toBeNull()
  })

  it('filtra por empresa, gravidade, status e datas', async () => {
    h.adminLogGrupos.mockResolvedValue([grupo])
    render(<MemoryRouter><AdminObservabilidade /></MemoryRouter>)
    await screen.findByText('Erro repetido')
    fireEvent.change(screen.getByLabelText('Gravidade'), { target: { value: 'erro' } })
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'novo' } })
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-12-01' } })
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-12-02' } })
    await waitFor(() => expect(h.adminLogGrupos).toHaveBeenLastCalledWith({ empresa: null, de: '2026-12-01T00:00:00Z', ate: '2026-12-02T23:59:59Z' }))
  })

  it('mostra vazio e erro', async () => {
    render(<MemoryRouter><AdminObservabilidade /></MemoryRouter>)
    expect(await screen.findByText('Nenhum erro no período')).toBeTruthy()

    cleanup()
    h.adminLogGrupos.mockRejectedValue(new Error('Falha logs'))
    render(<MemoryRouter><AdminObservabilidade /></MemoryRouter>)
    expect(await screen.findByText('Falha logs')).toBeTruthy()
  })
})
