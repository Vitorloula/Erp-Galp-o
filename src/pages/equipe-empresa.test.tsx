// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CadastroFiscalLoja, Convite, DadosEmpresa, FiscalClassificacao, Loja, Membro } from '../lib/tipos'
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
  fiscal: {
    salvarConfigFiscal: vi.fn(),
    cadastroLoja: vi.fn(),
    listarClassificacoes: vi.fn(),
    criarClassificacao: vi.fn(),
    usosClassificacao: vi.fn(),
  },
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

const cadastroFiscal = (extra: Partial<CadastroFiscalLoja> = {}): CadastroFiscalLoja => ({
  empresa_id: 'e1',
  loja_id: 'l1',
  loja_nome: 'Matriz',
  cnpj: null,
  inscricao_estadual: null,
  inscricao_municipal: null,
  ambiente: 'homologacao',
  serie: null,
  certificado_ou_procuracao: null,
  crt: null,
  regime_ibs_cbs: null,
  endereco: null,
  uf: null,
  cod_municipio_ibge: null,
  cep: null,
  pendencias: [
    'Informe o CNPJ da loja.',
    'Informe a inscrição estadual da loja (ou ISENTO).',
    'Informe a inscrição municipal da loja (ou ISENTO).',
    'Informe a série fiscal da loja.',
    'Informe o certificado A1 ou a procuração RFB.',
    'Informe o regime tributário (CRT) da loja.',
    'Informe o regime de IBS/CBS conforme a matriz do contador.',
    'Informe o endereço da loja (rua, número, bairro, cidade).',
    'Informe a UF da loja.',
    'Informe o código IBGE do município da loja.',
    'Informe o CEP da loja.',
  ],
  obrigacoes_ativas: false,
  situacao: 'pendente',
  ...extra,
})

const cadastroCompleto = (extra: Partial<CadastroFiscalLoja> = {}): CadastroFiscalLoja =>
  cadastroFiscal({
    cnpj: '19131243000197',
    inscricao_estadual: 'ISENTO',
    inscricao_municipal: 'ISENTO',
    serie: 5,
    certificado_ou_procuracao: 'certificado_a1',
    crt: 1,
    regime_ibs_cbs: 'simples_das',
    endereco: 'Rua Teste, 100, Centro, Salvador - BA',
    uf: 'BA',
    cod_municipio_ibge: '2918357',
    cep: '44750000',
    pendencias: [],
    obrigacoes_ativas: true,
    situacao: 'completo',
    ...extra,
  })

const classificacao = (extra: Partial<FiscalClassificacao> = {}): FiscalClassificacao => ({
  id: 'c1',
  empresa_id: 'e1',
  codigo: 'FAMILIA-TESTE',
  versao: 1,
  situacao: 'ativa',
  crt: 1,
  regime_ibs_cbs: 'simples_das',
  ncm: '12345678',
  cfop: '5102',
  cst_csosn: '102',
  origem: 0,
  cst_ibs_cbs: 'D001',
  cclass_trib: '123456',
  vigente_de: '2026-01-01',
  vigente_ate: null,
  fonte: 'Matriz fiscal do contador',
  criado_em: '2026-01-01T10:00:00',
  ...extra,
})

const preencherClassificacao = (ambito: ReturnType<typeof within>) => {
  fireEvent.change(ambito.getByLabelText('Código da família'), { target: { value: 'FAMILIA-A' } })
  fireEvent.change(ambito.getByLabelText('CRT da classificação'), { target: { value: '1' } })
  fireEvent.change(ambito.getByLabelText('Regime de IBS/CBS'), { target: { value: 'simples_das' } })
  fireEvent.change(ambito.getByLabelText('NCM'), { target: { value: '12345678' } })
  fireEvent.change(ambito.getByLabelText('CFOP'), { target: { value: '5102' } })
  fireEvent.change(ambito.getByLabelText('CST / CSOSN'), { target: { value: '102' } })
  fireEvent.change(ambito.getByLabelText('Origem da mercadoria'), { target: { value: '0' } })
  fireEvent.change(ambito.getByLabelText('CST de IBS/CBS'), { target: { value: 'D001' } })
  fireEvent.change(ambito.getByLabelText('cClassTrib'), { target: { value: '123456' } })
  fireEvent.change(ambito.getByLabelText('Vigência a partir de'), { target: { value: '2026-01-01' } })
  fireEvent.change(ambito.getByLabelText('Fonte da regra'), { target: { value: 'Matriz fiscal do contador' } })
}

const preencherCadastroCompleto = () => {
  fireEvent.change(screen.getByLabelText('Endereço da loja'), { target: { value: 'Rua Teste, 100, Centro, Salvador - BA' } })
  fireEvent.change(screen.getByLabelText('UF'), { target: { value: 'BA' } })
  fireEvent.change(screen.getByLabelText('CEP'), { target: { value: '44750000' } })
  fireEvent.change(screen.getByLabelText('Código IBGE do município'), { target: { value: '2918357' } })
  fireEvent.change(screen.getByLabelText('CNPJ da loja'), { target: { value: '19131243000197' } })
  fireEvent.change(screen.getByLabelText('Inscrição Estadual (IE)'), { target: { value: 'ISENTO' } })
  fireEvent.change(screen.getByLabelText('Inscrição Municipal (IM)'), { target: { value: 'ISENTO' } })
  fireEvent.change(screen.getByLabelText('Série fiscal'), { target: { value: '5' } })
  fireEvent.change(screen.getByLabelText('Certificado ou procuração'), { target: { value: 'certificado_a1' } })
  fireEvent.change(screen.getByLabelText('Regime de IBS/CBS'), { target: { value: 'simples_das' } })
  fireEvent.change(screen.getByLabelText('Regime tributário (como paga imposto)'), { target: { value: '1' } })
}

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
  h.fiscal.cadastroLoja.mockReset()
  h.fiscal.listarClassificacoes.mockReset()
  h.fiscal.criarClassificacao.mockReset()
  h.fiscal.usosClassificacao.mockReset()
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
  h.fiscal.cadastroLoja.mockResolvedValue([cadastroFiscal()])
  h.fiscal.listarClassificacoes.mockResolvedValue([])
  h.fiscal.criarClassificacao.mockResolvedValue('class-nova')
  h.fiscal.usosClassificacao.mockResolvedValue([])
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
    expect(screen.getByText('Cadastro fiscal da loja')).toBeTruthy()
    expect(await screen.findByText('Cadastro incompleto (11)')).toBeTruthy()
    expect(screen.getByText('Conferência fiscal')).toBeTruthy()
    expect(screen.getByText(/Hoje:/)).toBeTruthy()
    expect(h.empresas.dadosEmpresa).toHaveBeenCalledWith('e1')
    expect(h.empresas.listarLojas).toHaveBeenCalledWith('e1')
    expect(h.fiscal.cadastroLoja).toHaveBeenCalledWith('e1')
    expect(h.vendas.listarCaixas).toHaveBeenCalledWith('e1')
  })

  it('classificação fiscal: vazio, validação local com foco, criação ativa e recarga', async () => {
    h.fiscal.listarClassificacoes.mockResolvedValueOnce([]).mockResolvedValueOnce([classificacao({ codigo: 'FAMILIA-A' })])
    h.fiscal.criarClassificacao.mockResolvedValue('c-novo')
    renderEmpresa()
    expect(await screen.findByText('Nenhuma classificação cadastrada')).toBeTruthy()
    expect(screen.getByText(/Cadastre com o contador a primeira família de códigos/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nova classificação' }))

    const modal = screen.getByRole('dialog', { name: 'Nova classificação' })
    await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
    const salvar = within(modal).getByRole('button', { name: 'Salvar classificação' }) as HTMLButtonElement
    expect(salvar.disabled).toBe(true)
    expect(salvar.getAttribute('title')).toBe('Marque a confirmação do contador para salvar.')
    expect(salvar.getAttribute('aria-describedby')).toBe('cls-confirmacao-ajuda')

    const escopoModal = within(modal)
    preencherClassificacao(escopoModal)
    const campoNcm = escopoModal.getByLabelText('NCM')
    fireEvent.change(campoNcm, { target: { value: '12345' } })
    fireEvent.click(within(modal).getByRole('checkbox', { name: /Confirmo que esses códigos/ }))
    expect(salvar.disabled).toBe(false)
    fireEvent.click(salvar)
    expect(await within(modal).findByText('NCM deve ter 8 dígitos.')).toBeTruthy()
    expect(document.activeElement).toBe(campoNcm)
    expect(h.fiscal.criarClassificacao).not.toHaveBeenCalled()

    fireEvent.change(campoNcm, { target: { value: '12345678' } })
    fireEvent.click(salvar)
    await waitFor(() => expect(h.fiscal.criarClassificacao).toHaveBeenCalledWith(expect.objectContaining({
      empresa_id: 'e1',
      codigo: 'FAMILIA-A',
      crt: 1,
      regime_ibs_cbs: 'simples_das',
      ncm: '12345678',
      cfop: '5102',
      cst_csosn: '102',
      origem: 0,
      cst_ibs_cbs: 'D001',
      cclass_trib: '123456',
      vigente_de: '2026-01-01',
      vigente_ate: null,
      fonte: 'Matriz fiscal do contador',
    })))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Classificação fiscal criada.')
    expect(await screen.findByText('FAMILIA-A')).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Nova classificação' })).toBeNull()
  })

  it('classificação fiscal: lista família com usos, histórico somente leitura e nova versão travada', async () => {
    h.fiscal.listarClassificacoes.mockResolvedValue([
      classificacao({ id: 'c2', codigo: 'FAM-1', versao: 2, vigente_de: '2026-06-01' }),
      classificacao({ id: 'c1', codigo: 'FAM-1', versao: 1, vigente_de: '2026-01-01', vigente_ate: '2026-05-31' }),
      classificacao({ id: 'cp', codigo: 'FAM-2', versao: 1, situacao: 'pendente', ncm: null, cfop: null, cst_csosn: null }),
    ])
    h.fiscal.usosClassificacao.mockResolvedValue(['c2'])
    renderEmpresa()
    expect(await screen.findByText('FAM-1')).toBeTruthy()
    expect(screen.getByText(/v2 · desde 01\/06\/2026 · 1 produto\(s\)/)).toBeTruthy()
    expect(screen.getByText('Ativa')).toBeTruthy()
    expect(screen.getByTitle('Classificação incompleta criada por teste — não pode ser editada; cadastre a versão completa do contador.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nova classificação' })).toBeTruthy()

    const linhaFam1 = screen.getByText('FAM-1').closest('li')!
    fireEvent.click(within(linhaFam1).getByRole('button', { name: 'Histórico' }))
    const hist = screen.getByRole('dialog', { name: 'Histórico de FAM-1' })
    expect(within(hist).getByText('Versões nunca são alteradas ou apagadas. Para mudar, registre uma nova versão.')).toBeTruthy()
    expect(within(hist).getByText('v1')).toBeTruthy()
    expect(within(hist).getByText('v2')).toBeTruthy()
    fireEvent.click(within(hist).getByRole('button', { name: 'Nova versão' }))
    const modal = screen.getByRole('dialog', { name: 'Nova versão de FAM-1' })
    const codigo = within(modal).getByLabelText('Código da família') as HTMLInputElement
    expect(codigo.value).toBe('FAM-1')
    expect(codigo.readOnly).toBe(true)
    expect(within(modal).getByText('Nova versão da família FAM-1 — será a v3.')).toBeTruthy()
    expect(within(modal).getByRole('button', { name: 'Salvar nova versão' })).toBeTruthy()
  })

  it('classificação fiscal: não-dono só consulta, erro de carga permite tentar de novo', async () => {
    h.ativa.pode = { ...h.ativa.pode, gerenciarEmpresa: false }
    renderEmpresa()
    expect(await screen.findByText('Somente o dono cadastra classificações fiscais.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Nova classificação' })).toBeNull()

    cleanup()
    h.ativa.pode = { ...h.ativa.pode, gerenciarEmpresa: true }
    h.fiscal.listarClassificacoes.mockRejectedValueOnce(new Error('sem rede')).mockResolvedValueOnce([])
    renderEmpresa()
    expect(await screen.findByText('Não foi possível carregar as classificações. Tente novamente.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Nenhuma classificação cadastrada')).toBeTruthy()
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

  it('cria e edita loja pelo modal (sem CNPJ/IE), com erro e cancelamento', async () => {
    renderEmpresa()
    await screen.findByText('Matriz')
    fireEvent.click(screen.getByRole('button', { name: /Nova loja/ }))
    expect(screen.getByRole('heading', { name: 'Nova loja' })).toBeTruthy()
    const nova = screen.getByRole('dialog', { name: 'Nova loja' })
    expect(within(nova).queryByRole('checkbox', { name: /Loja ativa/ })).toBeNull()
    // CNPJ/IE e dados fiscais moram no cadastro fiscal; criar loja pede só o nome.
    expect(within(nova).queryByLabelText('CNPJ da loja')).toBeNull()
    expect(within(nova).queryByLabelText('Inscrição Estadual (IE)')).toBeNull()
    expect(within(nova).queryByLabelText('Endereço')).toBeNull()
    expect(within(nova).queryByLabelText('UF')).toBeNull()
    fireEvent.change(within(nova).getByLabelText('Nome da loja *'), { target: { value: 'Filial' } })
    fireEvent.click(within(nova).getByRole('button', { name: 'Salvar' }))
    await waitFor(() => expect(h.empresas.salvarLoja).toHaveBeenCalledWith('e1', { nome: 'Filial', ativo: true }, undefined))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Loja Filial criada.')

    fireEvent.click(screen.getByRole('button', { name: 'Editar Matriz' }))
    expect(screen.getByRole('heading', { name: 'Editar loja' })).toBeTruthy()
    const editar = screen.getByRole('dialog', { name: 'Editar loja' })
    expect((within(editar).getByLabelText('Nome da loja *') as HTMLInputElement).value).toBe('Matriz')
    expect(within(editar).queryByLabelText('CNPJ da loja')).toBeNull()
    expect(within(editar).queryByLabelText('Endereço')).toBeNull()
    expect(within(editar).queryByLabelText('UF')).toBeNull()
    expect(within(editar).getByRole('checkbox', { name: /Loja ativa/ })).toBeTruthy()
    fireEvent.click(within(editar).getByRole('checkbox', { name: /Loja ativa/ }))
    h.empresas.salvarLoja.mockRejectedValueOnce(new Error('Falha loja'))
    fireEvent.click(within(editar).getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Falha loja')).toBeTruthy()
    expect(h.empresas.salvarLoja).toHaveBeenCalledWith('e1', { nome: 'Matriz', ativo: false }, 'l1')
    fireEvent.click(within(editar).getByRole('button', { name: 'Cancelar' }))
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

  it('configura a política na Conferência, troca de loja e trata erro (CRT/ambiente ficam no cadastro)', async () => {
    h.ativa.lojas = [{ id: 'l1', nome: 'Loja' }, { id: 'l2', nome: 'Loja 2' }]
    h.empresas.listarLojas.mockResolvedValue([
      loja({ id: 'l1', nome: 'Matriz', crt: 1, politica_emissao: 'assistida', ambiente_fiscal: 'producao', regime_confirmado_em: '2026-12-01T00:00:00Z' }),
      loja({ id: 'l2', nome: 'Filial', crt: 2, politica_emissao: 'automatica', politica_vigencia: '2027-01-01', modo_conferencia: false }),
      loja({ id: 'l3', nome: 'Inativa', ativo: false }),
    ])
    h.fiscal.cadastroLoja.mockResolvedValue([
      cadastroFiscal({ loja_id: 'l1', loja_nome: 'Matriz', crt: 1, ambiente: 'producao' }),
      cadastroFiscal({ loja_id: 'l2', loja_nome: 'Filial', crt: 2 }),
    ])
    renderEmpresa()
    await screen.findByText('Conferência fiscal')
    const secaoConferencia = screen.getByText('Conferência fiscal').closest('section')!
    const secaoCadastro = (await screen.findByText('Cadastro fiscal da loja')).closest('section')!

    // Conferência mantém política e a linha "Hoje"; CRT e ambiente moram no cadastro fiscal.
    expect(within(secaoConferencia).queryByLabelText('Regime tributário (como paga imposto)')).toBeNull()
    expect(within(secaoConferencia).queryByLabelText('Ambiente da nota')).toBeNull()
    await waitFor(() => expect((within(secaoCadastro).getByLabelText('Regime tributário (como paga imposto)') as HTMLSelectElement).value).toBe('1'))
    await waitFor(() => expect((within(secaoCadastro).getByLabelText('Ambiente da nota') as HTMLSelectElement).value).toBe('producao'))

    fireEvent.change(within(secaoConferencia).getByLabelText('Loja'), { target: { value: 'l2' } })
    await waitFor(() => expect((within(secaoConferencia).getByLabelText('Quem decide emitir') as HTMLSelectElement).value).toBe('automatica'))
    expect(within(secaoConferencia).getByText(/emissão automática/)).toBeTruthy()

    fireEvent.change(within(secaoConferencia).getByLabelText('Quem decide emitir'), { target: { value: 'assistida' } })
    fireEvent.change(within(secaoConferencia).getByLabelText('A partir de quando'), { target: { value: '2027-02-01' } })
    fireEvent.click(within(secaoConferencia).getByRole('checkbox', { name: /Conferir a nota de cada venda/ }))
    fireEvent.click(within(secaoConferencia).getByRole('button', { name: 'Salvar configuração fiscal' }))
    await waitFor(() => expect(h.fiscal.salvarConfigFiscal).toHaveBeenCalledWith('l2', expect.objectContaining({
      crt: 2, politica_emissao: 'assistida', politica_vigencia: '2027-02-01', modo_conferencia: true, ambiente_fiscal: 'homologacao',
    })))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Configuração fiscal salva.')

    h.fiscal.salvarConfigFiscal.mockRejectedValueOnce(new Error('Falha fiscal'))
    fireEvent.click(within(secaoConferencia).getByRole('button', { name: 'Salvar configuração fiscal' }))
    expect(await screen.findByText('Falha fiscal')).toBeTruthy()
  })

  it('mostra pendências da view, valida CNPJ/série localmente e salva o cadastro fiscal', async () => {
    renderEmpresa()
    expect(await screen.findByText('Cadastro incompleto (11)')).toBeTruthy()
    expect(screen.getByText('Complete o cadastro fiscal.')).toBeTruthy()
    expect(screen.getByText('Informe a inscrição municipal da loja (ou ISENTO).')).toBeTruthy()
    expect(screen.getByText('Informe o endereço da loja (rua, número, bairro, cidade).')).toBeTruthy()

    const campoCnpj = screen.getByLabelText('CNPJ da loja') as HTMLInputElement
    fireEvent.change(campoCnpj, { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro fiscal' }))
    expect(await screen.findByText('CNPJ da loja inválido: informe os 14 dígitos.')).toBeTruthy()
    expect(document.activeElement).toBe(campoCnpj)
    expect(h.empresas.salvarLoja).not.toHaveBeenCalled()

    fireEvent.change(campoCnpj, { target: { value: '19131243000197' } })
    expect(campoCnpj.value).toBe('19.131.243/0001-97')
    const campoSérie = screen.getByLabelText('Série fiscal') as HTMLInputElement
    fireEvent.change(campoSérie, { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro fiscal' }))
    expect(await screen.findByText('Série fiscal inválida: informe um número de 1 a 999.')).toBeTruthy()
    expect(document.activeElement).toBe(campoSérie)
    expect(h.empresas.salvarLoja).not.toHaveBeenCalled()

    fireEvent.change(campoSérie, { target: { value: '5' } })
    const campoCep = screen.getByLabelText('CEP') as HTMLInputElement
    fireEvent.change(campoCep, { target: { value: '12345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro fiscal' }))
    expect(await screen.findByText('CEP da loja inválido: informe os 8 dígitos.')).toBeTruthy()
    expect(document.activeElement).toBe(campoCep)
    expect(h.empresas.salvarLoja).not.toHaveBeenCalled()

    preencherCadastroCompleto()
    expect((screen.getByLabelText('CEP') as HTMLInputElement).value).toBe('44750-000')
    h.fiscal.cadastroLoja.mockResolvedValue([cadastroCompleto()])
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro fiscal' }))
    await waitFor(() => expect(h.empresas.salvarLoja).toHaveBeenCalledWith('e1', expect.objectContaining({
      nome: 'Matriz',
      cnpj: '19.131.243/0001-97',
      ie: 'ISENTO',
      im: 'ISENTO',
      serie_fiscal: 5,
      certificado_ou_procuracao: 'certificado_a1',
      regime_ibs_cbs: 'simples_das',
      crt: 1,
      ambiente_fiscal: 'homologacao',
      regime_confirmado_em: expect.any(String),
      endereco: 'Rua Teste, 100, Centro, Salvador - BA',
      uf: 'BA',
      cod_municipio_ibge: '2918357',
      cep: '44750000',
    }), 'l1'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Cadastro fiscal salvo.')
    expect(await screen.findByText('Cadastro completo')).toBeTruthy()
    expect(screen.queryByText('Informe a inscrição municipal da loja (ou ISENTO).')).toBeNull()
  })

  it('bloqueia produção com pendência na tela e libera quando o formulário fica completo', async () => {
    renderEmpresa()
    await screen.findByText('Cadastro incompleto (11)')
    fireEvent.change(screen.getByLabelText('Ambiente da nota'), { target: { value: 'producao' } })
    expect(await screen.findByText('A produção fica bloqueada até o cadastro ficar completo.')).toBeTruthy()
    const botao = screen.getByRole('button', { name: 'Salvar cadastro fiscal' }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)
    expect(botao.getAttribute('aria-describedby')).toBe('cf-aviso-producao')
    expect(botao.getAttribute('title')).toContain('Complete o cadastro fiscal')
    fireEvent.click(botao)
    expect(h.empresas.salvarLoja).not.toHaveBeenCalled()

    preencherCadastroCompleto()
    h.fiscal.cadastroLoja.mockResolvedValue([cadastroCompleto({ ambiente: 'producao' })])
    await waitFor(() => expect(botao.disabled).toBe(false))
    expect(screen.queryByText('A produção fica bloqueada até o cadastro ficar completo.')).toBeNull()
    fireEvent.click(botao)
    await waitFor(() => expect(h.empresas.salvarLoja).toHaveBeenCalledWith('e1', expect.objectContaining({
      ambiente_fiscal: 'producao', cnpj: '19.131.243/0001-97', serie_fiscal: 5, crt: 1,
    }), 'l1'))
    expect(await screen.findByText('Cadastro completo')).toBeTruthy()
  })

  it('trata erro ao carregar a view (com Tentar de novo) e erro do servidor ao salvar', async () => {
    h.fiscal.cadastroLoja.mockRejectedValueOnce(new Error('sem rede'))
    renderEmpresa()
    expect(await screen.findByText('Não foi possível carregar o cadastro fiscal. Tente novamente.')).toBeTruthy()
    h.fiscal.cadastroLoja.mockResolvedValue([cadastroFiscal()])
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Cadastro incompleto (11)')).toBeTruthy()

    preencherCadastroCompleto()
    h.empresas.salvarLoja.mockRejectedValueOnce(new Error('Ambiente de produção bloqueado: complete o cadastro fiscal da loja.'))
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cadastro fiscal' }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Ambiente de produção bloqueado: complete o cadastro fiscal da loja.'))
    expect(await screen.findByText('Ambiente de produção bloqueado: complete o cadastro fiscal da loja.')).toBeTruthy()
  })

  it('não-dono vê os campos desabilitados e a nota de permissão', async () => {
    h.ativa.pode = { ...h.ativa.pode, gerenciarEmpresa: false }
    renderEmpresa()
    await screen.findByText('Cadastro incompleto (11)')
    expect(screen.getByLabelText('CNPJ da loja').closest('fieldset')?.disabled).toBe(true)
    expect(screen.getByLabelText('Inscrição Municipal (IM)').closest('fieldset')?.disabled).toBe(true)
    expect(screen.getByLabelText('Ambiente da nota').closest('fieldset')?.disabled).toBe(true)
    expect(screen.getByText('Somente o dono preenche o cadastro fiscal da loja.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Salvar cadastro fiscal' })).toBeNull()
  })

  it('avisa quando não há loja ativa para o fiscal', async () => {
    h.empresas.listarLojas.mockResolvedValue([loja({ ativo: false })])
    h.vendas.listarCaixas.mockResolvedValue([])
    renderEmpresa()
    expect(await screen.findByText('Cadastre uma loja ativa para preencher o cadastro fiscal.')).toBeTruthy()
    expect(screen.getByText('Cadastre uma loja ativa para configurar a parte fiscal.')).toBeTruthy()
  })
})
