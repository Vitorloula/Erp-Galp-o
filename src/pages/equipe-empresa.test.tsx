// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Convite, DadosEmpresa, Loja, Membro } from '../lib/tipos'
import { EmpresaConfig } from './EmpresaConfig'
import { Equipe } from './Equipe'

const h = vi.hoisted(() => ({
  auth: { usuario: { id: 'u1', nome: 'Ana', email: 'ana@x' } },
  ativa: {
    empresa: {
      empresa_id: 'e1',
      nome: 'Empresa',
      segmento: 'galpao',
      papel: 'dono',
      estado: 'ativa',
      status: 'ativa',
      plano_nome: 'Plano Pro',
      trial_ate: null as string | null,
      pago_ate: '2027-01-01T00:00:00' as string | null,
      config: {} as Record<string, unknown>,
    },
    loja: { id: 'l1', nome: 'Loja' },
    lojas: [{ id: 'l1', nome: 'Loja' }] as { id: string; nome: string }[],
    pode: {
      convidar: true,
      gerenciarEquipe: true,
      convidarGerente: true,
      gerenciarEmpresa: true,
      gravavel: true,
      gerenciarCaixas: true,
      decidirFiscal: true,
    },
    recarregar: vi.fn(),
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  empresas: {
    listarEquipe: vi.fn(),
    listarConvites: vi.fn(),
    alterarMembro: vi.fn(),
    removerMembro: vi.fn(),
    cancelarConvite: vi.fn(),
    criarConvite: vi.fn(),
    dadosEmpresa: vi.fn(),
    listarLojas: vi.fn(),
    salvarEmpresa: vi.fn(),
    salvarLoja: vi.fn(),
  },
  fiscal: { salvarConfigFiscal: vi.fn() },
  lgpd: { exportarDadosEmpresa: vi.fn() },
  vendas: { listarCaixas: vi.fn(), salvarCaixa: vi.fn() },
  baixar: vi.fn(),
  clipboard: vi.fn(),
}))

vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ empresas: h.empresas, fiscal: h.fiscal, lgpd: h.lgpd, vendas: h.vendas }))
vi.mock('../lib/relatorio', () => ({ baixarArquivo: h.baixar }))
vi.mock('../lib/recursos', () => ({ FISCAL_ATIVO: true, WHATSAPP_ATIVO: false }))
vi.mock('../lib/atualizacao', () => ({
  useAtualizacao: () => ({ disponivel: false, atualizar: vi.fn() }),
  registrarAplicativo: vi.fn(),
}))

afterEach(cleanup)

const membro = (extra: Partial<Membro> = {}): Membro => ({
  usuario_id: 'u1',
  nome: 'Ana',
  email: 'ana@x',
  papel: 'dono',
  lojas: null,
  ativo: true,
  criado_em: '2026-01-01T10:00:00',
  ...extra,
})

const convite = (extra: Partial<Convite> = {}): Convite => ({
  id: 'c1',
  email: 'novo@x',
  papel: 'caixa',
  lojas: ['l1'],
  expira_em: '2027-01-01T10:00:00',
  aceito_em: null,
  cancelado_em: null,
  criado_em: '2026-12-01T10:00:00',
  ...extra,
})

const loja = (extra: Partial<Loja> = {}): Loja => ({
  id: 'l1',
  nome: 'Matriz',
  cnpj: '123',
  ie: 'IE1',
  endereco: 'Rua 1',
  cod_municipio_ibge: null,
  uf: 'SP',
  ativo: true,
  ...extra,
})

const dadosEmpresa = (extra: Partial<DadosEmpresa> = {}): DadosEmpresa => ({
  id: 'e1',
  nome: 'Empresa',
  razao_social: 'Empresa LTDA',
  documento: '123',
  config: { dias_alerta: 30, venda_sem_estoque: 'avisar' },
  ...extra,
})

const renderEquipe = () =>
  render(
    <MemoryRouter initialEntries={['/equipe']}>
      <Routes>
        <Route path="/painel" element={<p>Painel</p>} />
        <Route path="*" element={<Equipe />} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  h.auth.usuario = { id: 'u1', nome: 'Ana', email: 'ana@x' }
  h.ativa.empresa = {
    empresa_id: 'e1', nome: 'Empresa', segmento: 'galpao', papel: 'dono', estado: 'ativa', status: 'ativa',
    plano_nome: 'Plano Pro', trial_ate: null, pago_ate: '2027-01-01T00:00:00', config: {},
  }
  h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }]
  h.ativa.pode = { convidar: true, gerenciarEquipe: true, convidarGerente: true, gerenciarEmpresa: true, gravavel: true, gerenciarCaixas: true, decidirFiscal: true }
  h.ativa.recarregar.mockReset()
  h.ativa.recarregar.mockResolvedValue(undefined)
  for (const fn of Object.values(h.empresas)) fn.mockReset()
  h.fiscal.salvarConfigFiscal.mockReset()
  h.lgpd.exportarDadosEmpresa.mockReset()
  h.vendas.listarCaixas.mockReset()
  h.vendas.salvarCaixa.mockReset()
  h.baixar.mockReset()
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.empresas.listarEquipe.mockResolvedValue([membro()])
  h.empresas.listarConvites.mockResolvedValue([])
  h.empresas.alterarMembro.mockResolvedValue(undefined)
  h.empresas.removerMembro.mockResolvedValue(undefined)
  h.empresas.cancelarConvite.mockResolvedValue(undefined)
  h.empresas.criarConvite.mockResolvedValue('https://convite')
  h.empresas.dadosEmpresa.mockResolvedValue(dadosEmpresa())
  h.empresas.listarLojas.mockResolvedValue([loja()])
  h.empresas.salvarEmpresa.mockResolvedValue(undefined)
  h.empresas.salvarLoja.mockResolvedValue(undefined)
  h.fiscal.salvarConfigFiscal.mockResolvedValue(undefined)
  h.lgpd.exportarDadosEmpresa.mockResolvedValue({ empresa: 'x' })
  h.vendas.listarCaixas.mockResolvedValue([])
  h.vendas.salvarCaixa.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: h.clipboard } })
  h.clipboard.mockResolvedValue(undefined)
})

describe('Equipe', () => {
  it('redireciona sem permissão', async () => {
    h.ativa.pode = { ...h.ativa.pode, convidar: false, gerenciarEquipe: false }
    renderEquipe()
    expect(await screen.findByText('Painel')).toBeTruthy()
  })

  it('lista membros, papéis, convites pendentes e descrições', async () => {
    h.empresas.listarEquipe.mockResolvedValue([
      membro(),
      membro({ usuario_id: 'u2', nome: 'Bia', email: 'bia@x', papel: 'caixa', lojas: ['l1', 'l2'], criado_em: '2026-02-01' }),
      membro({ usuario_id: 'u3', nome: 'Dono', email: null, papel: 'dono' }),
    ])
    h.empresas.listarConvites.mockResolvedValue([
      convite(),
      convite({ id: 'c2', email: null, papel: 'gerente' }),
      convite({ id: 'c3', aceito_em: '2026-12-01' }),
      convite({ id: 'c4', cancelado_em: '2026-12-01' }),
      convite({ id: 'c5', expira_em: '2020-01-01' }),
    ])
    renderEquipe()
    expect(await screen.findByText('Equipe')).toBeTruthy()
    expect(screen.getByText('Bia')).toBeTruthy()
    expect(screen.getByText(/desde 01\/02\/2026/)).toBeTruthy()
    expect(screen.getByText(/só Loja, loja/)).toBeTruthy()
    expect(screen.getByText('(você)')).toBeTruthy()
    expect(screen.getByText('Convites aguardando')).toBeTruthy()
    expect(screen.getByText(/qualquer pessoa com o link/)).toBeTruthy()
    expect(screen.getAllByText('Cancelar')).toHaveLength(2)
    expect(ScreenText('Caixa:')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Papel de Bia'), { target: { value: 'gerente' } })
    await waitFor(() => expect(h.empresas.alterarMembro).toHaveBeenCalledWith('e1', 'u2', { papel: 'gerente' }))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Bia: Gerente.')
  })

  it('remove membro pelo modal e trata erro de ação', async () => {
    h.empresas.listarEquipe.mockResolvedValue([membro(), membro({ usuario_id: 'u2', nome: 'Bia', email: 'bia@x', papel: 'caixa' })])
    renderEquipe()
    await screen.findByText('Bia')
    fireEvent.click(screen.getByRole('button', { name: 'Remover Bia' }))
    expect(screen.getByText(/perde o acesso a Empresa imediatamente/)).toBeTruthy()
    h.empresas.removerMembro.mockRejectedValueOnce(new Error('Não pode remover'))
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Não pode remover'))

    h.empresas.alterarMembro.mockRejectedValueOnce(new Error('Falha papel'))
    fireEvent.change(screen.getByLabelText('Papel de Bia'), { target: { value: 'estoquista' } })
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha papel'))
  })

  it('cancela convite e mostra estado vazio/erro', async () => {
    h.empresas.listarConvites.mockResolvedValue([convite()])
    renderEquipe()
    await screen.findByText('Convites aguardando')
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(h.empresas.cancelarConvite).toHaveBeenCalledWith('c1'))

    cleanup()
    h.empresas.listarEquipe.mockResolvedValue([])
    h.empresas.listarConvites.mockResolvedValue([])
    renderEquipe()
    expect(await screen.findByText('Ninguém na equipe')).toBeTruthy()

    cleanup()
    h.empresas.listarEquipe.mockRejectedValue(new Error('Falha equipe'))
    renderEquipe()
    expect(await screen.findByText('Falha equipe')).toBeTruthy()
  })

  it('cria convite, copia link e conclui', async () => {
    h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }, { id: 'l2', nome: 'Loja 2' }]
    h.ativa.pode = { ...h.ativa.pode, convidarGerente: false }
    renderEquipe()
    await screen.findByText('Ana')
    fireEvent.click(screen.getByRole('button', { name: /Convidar pessoa/ }))
    expect(screen.getByRole('heading', { name: 'Convidar pessoa' })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Gerente/ })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Caixa/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Loja 2' }))
    fireEvent.change(screen.getByLabelText('E-mail da pessoa (opcional)'), { target: { value: 'novo@x' } })
    fireEvent.click(screen.getByRole('button', { name: /Criar link de convite/ }))
    await waitFor(() => expect(h.empresas.criarConvite).toHaveBeenCalledWith('e1', 'caixa', 'novo@x', ['l2']))
    expect(await screen.findByLabelText('Link do convite')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Copiar link/ }))
    await waitFor(() => expect(h.clipboard).toHaveBeenCalledWith('https://convite'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Link copiado.')
    expect(screen.getByRole('link', { name: /WhatsApp/ }).getAttribute('href')).toContain('https://wa.me/')
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }))
    expect(screen.queryByLabelText('Link do convite')).toBeNull()
  })

  it('trata erro ao criar convite e ao copiar', async () => {
    h.empresas.criarConvite.mockRejectedValueOnce(new Error('Falha convite'))
    renderEquipe()
    await screen.findByText('Ana')
    fireEvent.click(screen.getByRole('button', { name: /Convidar pessoa/ }))
    fireEvent.click(screen.getByRole('button', { name: /Criar link de convite/ }))
    expect(await screen.findByText('Falha convite')).toBeTruthy()

    h.empresas.criarConvite.mockResolvedValue('https://convite')
    h.clipboard.mockRejectedValueOnce(new Error('sem clipboard'))
    fireEvent.click(screen.getByRole('button', { name: /Criar link de convite/ }))
    await screen.findByLabelText('Link do convite')
    fireEvent.click(screen.getByRole('button', { name: /Copiar link/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Não foi possível copiar: selecione o link e copie.'))
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }))
  })
})

function ScreenText(text: string) {
  return screen.getAllByText(new RegExp(text)).length > 0
}

const renderEmpresa = () => render(<MemoryRouter><EmpresaConfig /></MemoryRouter>)

describe('EmpresaConfig', () => {
  it('mostra assinatura, dados, regras, lojas, caixas e fiscal', async () => {
    h.ativa.empresa = { ...h.ativa.empresa, plano_nome: 'Pro', status: 'trial', trial_ate: '2027-02-01T00:00:00', estado: 'atrasada' }
    h.vendas.listarCaixas.mockResolvedValue([
      { id: 'cx1', loja_id: 'l1', numero: 1, nome: 'Caixa 01', ativo: true, dispositivo_em: null },
      { id: 'cx2', loja_id: 'l1', numero: 2, nome: 'Caixa 02', ativo: false, dispositivo_em: null },
    ])
    renderEmpresa()
    expect(await screen.findByRole('heading', { name: 'Empresa' })).toBeTruthy()
    expect(screen.getByText('Pro')).toBeTruthy()
    expect(screen.getByText('Em atraso (carência)')).toBeTruthy()
    expect(screen.getByText(/Teste grátis até/)).toBeTruthy()
    expect(screen.getByText('Dados da empresa')).toBeTruthy()
    expect(screen.getByText('Regras de operação e balança')).toBeTruthy()
    expect(await screen.findByText('Matriz')).toBeTruthy()
    expect(await screen.findByText('Caixa 01')).toBeTruthy()
    expect(screen.getByText('Caixa 02')).toBeTruthy()
    expect(screen.getByText('Conferência fiscal')).toBeTruthy()
    expect(screen.getByText(/Hoje:/)).toBeTruthy()
    expect(h.empresas.dadosEmpresa).toHaveBeenCalledWith('e1')
    expect(h.empresas.listarLojas).toHaveBeenCalledWith('e1')
    expect(h.vendas.listarCaixas).toHaveBeenCalledWith('e1')
  })

  it('salva dados da empresa e regras de operação', async () => {
    renderEmpresa()
    await screen.findByText('Dados da empresa')
    fireEvent.change(screen.getByLabelText('Nome *'), { target: { value: 'Nova Empresa' } })
    fireEvent.change(screen.getByLabelText('Razão social'), { target: { value: 'Nova LTDA' } })
    fireEvent.change(screen.getByLabelText('CNPJ ou CPF'), { target: { value: '999' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }))
    await waitFor(() => expect(h.empresas.salvarEmpresa).toHaveBeenCalledWith('e1', expect.objectContaining({
      nome: 'Nova Empresa', razao_social: 'Nova LTDA', documento: '999',
    })))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Dados da empresa salvos.')
  })

  it('salva regras de operação com balança e limites', async () => {
    renderEmpresa()
    await screen.findByText('Regras de operação e balança')
    await waitFor(() => expect((screen.getByLabelText('Venda sem saldo no caixa (PDV)') as HTMLSelectElement).value).toBe('avisar'))
    await waitFor(() => expect((screen.getByLabelText('Alerta de vencimento (dias)') as HTMLInputElement).value).toBe('30'))
    fireEvent.change(screen.getByLabelText('Venda sem saldo no caixa (PDV)'), { target: { value: 'bloquear' } })
    fireEvent.change(screen.getByLabelText('Alerta de vencimento (dias)'), { target: { value: '365' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Etiqueta de balança no caixa/ }))
    fireEvent.change(screen.getByLabelText('Dígito inicial'), { target: { value: 'X9' } })
    fireEvent.change(screen.getByLabelText('Dígitos do PLU'), { target: { value: '6' } })
    fireEvent.change(screen.getByLabelText('Valor na etiqueta'), { target: { value: 'peso' } })
    fireEvent.submit(screen.getByLabelText('Alerta de vencimento (dias)').closest('form')!)
    await waitFor(() => expect(h.empresas.salvarEmpresa).toHaveBeenCalledWith('e1', expect.objectContaining({
      config: expect.objectContaining({
        venda_sem_estoque: 'bloquear', dias_alerta: 365, balanca: { prefixo: '9', digitos_codigo: 6, tipo: 'peso' },
      }),
    })))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Configurações de operação salvas.')
  })

  it('exporta os dados e trata erros de salvar/exportar', async () => {
    renderEmpresa()
    await screen.findByText('Privacidade e seus dados')
    fireEvent.click(screen.getByRole('button', { name: /Baixar dados \(JSON\)/ }))
    await waitFor(() => expect(h.lgpd.exportarDadosEmpresa).toHaveBeenCalledWith('e1'))
    expect(h.baixar).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^dados-empresa-\d{4}-\d{2}-\d{2}\.json$/))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Exportação de dados gerada.')

    h.lgpd.exportarDadosEmpresa.mockRejectedValueOnce(new Error('Falha exportar'))
    fireEvent.click(screen.getByRole('button', { name: /Baixar dados \(JSON\)/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha exportar'))

    h.empresas.salvarEmpresa.mockRejectedValueOnce(new Error('Falha salvar'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar dados' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Falha salvar'))
  })

  it('cria e edita loja, com erro e cancelamento', async () => {
    renderEmpresa()
    await screen.findByText('Matriz')
    fireEvent.click(screen.getByRole('button', { name: /Nova loja/ }))
    expect(screen.getByRole('heading', { name: 'Nova loja' })).toBeTruthy()
    expect(screen.queryByRole('checkbox', { name: /Loja ativa/ })).toBeNull()
    fireEvent.change(screen.getByLabelText('Nome da loja *'), { target: { value: 'Filial' } })
    fireEvent.change(screen.getByLabelText('CNPJ da loja'), { target: { value: '456' } })
    fireEvent.change(screen.getByLabelText('Inscrição Estadual (IE)'), { target: { value: 'IE2' } })
    fireEvent.change(screen.getByLabelText('Endereço'), { target: { value: 'Rua 2' } })
    fireEvent.change(screen.getByLabelText('UF'), { target: { value: 'RJ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.empresas.salvarLoja).toHaveBeenCalledWith('e1', {
      nome: 'Filial', cnpj: '456', ie: 'IE2', endereco: 'Rua 2', uf: 'RJ', ativo: true,
    }, undefined))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Loja Filial criada.')

    fireEvent.click(screen.getByRole('button', { name: 'Editar Matriz' }))
    expect(screen.getByRole('heading', { name: 'Editar loja' })).toBeTruthy()
    expect((screen.getByLabelText('Nome da loja *') as HTMLInputElement).value).toBe('Matriz')
    expect(screen.getByRole('checkbox', { name: /Loja ativa/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Loja ativa/ }))
    h.empresas.salvarLoja.mockRejectedValueOnce(new Error('Falha loja'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Falha loja')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('heading', { name: 'Editar loja' })).toBeNull()
  })

  it('edita e cria caixa, com erro', async () => {
    h.vendas.listarCaixas.mockResolvedValue([{ id: 'cx1', loja_id: 'l1', numero: 1, nome: 'Caixa 01', ativo: true, dispositivo_em: null }])
    renderEmpresa()
    await screen.findByText('Caixa 01')
    fireEvent.click(screen.getByRole('button', { name: 'Editar Caixa 01' }))
    expect(screen.getByRole('heading', { name: 'Editar caixa' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Nome do caixa *'), { target: { value: 'Caixa Novo' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Caixa ativo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.vendas.salvarCaixa).toHaveBeenCalledWith('e1', 'l1', { nome: 'Caixa Novo', ativo: false }, 'cx1'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Caixa atualizado.')

    fireEvent.click(screen.getByRole('button', { name: /Novo caixa/ }))
    expect(screen.getByRole('heading', { name: 'Novo caixa' })).toBeTruthy()
    h.vendas.salvarCaixa.mockRejectedValueOnce(new Error('Falha caixa'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Falha caixa')).toBeTruthy()
  })

  it('configura a parte fiscal, troca de loja e trata erro', async () => {
    h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }, { id: 'l2', nome: 'Loja 2' }]
    h.empresas.listarLojas.mockResolvedValue([
      loja({ id: 'l1', nome: 'Matriz', crt: 1, politica_emissao: 'assistida', ambiente_fiscal: 'producao' }),
      loja({ id: 'l2', nome: 'Filial', crt: 2, politica_emissao: 'automatica', politica_vigencia: '2027-01-01', modo_conferencia: false }),
      loja({ id: 'l3', nome: 'Inativa', ativo: false }),
    ])
    renderEmpresa()
    await screen.findByText('Conferência fiscal')
    expect(screen.getByLabelText('Loja')).toBeTruthy()
    await waitFor(() => expect((screen.getByLabelText('Regime tributário (como paga imposto)') as HTMLSelectElement).value).toBe('1'))
    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: 'l2' } })
    await waitFor(() => expect((screen.getByLabelText('Regime tributário (como paga imposto)') as HTMLSelectElement).value).toBe('2'))
    expect(screen.getByText(/emissão automática/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Ambiente da nota'), { target: { value: 'homologacao' } })
    fireEvent.change(screen.getByLabelText('Quem decide emitir'), { target: { value: 'assistida' } })
    fireEvent.change(screen.getByLabelText('A partir de quando'), { target: { value: '2027-02-01' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Conferir a nota de cada venda/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar configuração fiscal' }))
    await waitFor(() => expect(h.fiscal.salvarConfigFiscal).toHaveBeenCalledWith('l2', expect.objectContaining({
      crt: 2, politica_emissao: 'assistida', politica_vigencia: '2027-02-01', modo_conferencia: true, ambiente_fiscal: 'homologacao',
    })))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Configuração fiscal salva.')

    h.fiscal.salvarConfigFiscal.mockRejectedValueOnce(new Error('Falha fiscal'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar configuração fiscal' }))
    expect(await screen.findByText('Falha fiscal')).toBeTruthy()
  })

  it('avisa quando não há loja ativa para o fiscal', async () => {
    h.empresas.listarLojas.mockResolvedValue([loja({ ativo: false })])
    h.vendas.listarCaixas.mockResolvedValue([])
    renderEmpresa()
    expect(await screen.findByText('Cadastre uma loja ativa para configurar a parte fiscal.')).toBeTruthy()
  })
})
