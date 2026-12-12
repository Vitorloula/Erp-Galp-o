// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemVendaResumo, Venda } from '../lib/dados/vendas'
import { hojeISO } from '../lib/formato'
import { permissoes, type Permissoes } from '../lib/permissoes'
import type { ItemOS, Lote, Movimentacao, OS, PagamentoOS, Produto } from '../lib/tipos'
import { Painel } from './Painel'
import { Relatorios } from './Relatorios'

const h = vi.hoisted(() => {
  const listarOrdens = vi.fn()
  return {
    auth: {
      usuario: { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' } as { id: string; nome: string; email: string } | null,
    },
    ativa: {
      empresa: { empresa_id: 'e1', nome: 'Empresa Teste', config: { dias_alerta: 30 } },
      loja: { id: 'l1', nome: 'Loja Centro' },
      lojas: [{ id: 'l1', nome: 'Loja Centro' }],
      pode: {} as Permissoes,
    },
    dados: {
      produtos: [] as Produto[],
      lotes: [] as Lote[],
      carregando: false,
      versao: 0,
      produtoPorId: new Map<string, Produto>(),
      lotePorId: new Map<string, Lote>(),
      nomeCategoria: (_id: string | null): string => 'Sem categoria',
    },
    movimentos: { listarMovimentacoes: vi.fn() },
    vendas: { listarVendas: vi.fn(), itensDasVendas: vi.fn() },
    os: { listarOrdens },
    osListar: listarOrdens,
    pagamentosDasOrdens: vi.fn(),
    itensDasOrdens: vi.fn(),
    toast: { sucesso: vi.fn(), erro: vi.fn() },
    excel: { gerarExcel: vi.fn() },
    pdf: { gerarPdf: vi.fn() },
  }
})

vi.mock('../contexto/Auth', () => ({ useAuth: () => h.auth }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa }))
vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ movimentos: h.movimentos, vendas: h.vendas, os: h.os }))
vi.mock('../lib/dados/os', () => ({
  listarOrdens: h.osListar,
  pagamentosDasOrdens: h.pagamentosDasOrdens,
  itensDasOrdens: h.itensDasOrdens,
}))
// O cartão de conferência fiscal está desligado no produto; ligamos só neste teste para cobrir a UI.
vi.mock('../lib/recursos', () => ({ FISCAL_ATIVO: true }))
vi.mock('../lib/exportar/excel', () => ({ gerarExcel: h.excel.gerarExcel }))
vi.mock('../lib/exportar/pdf', () => ({ gerarPdf: h.pdf.gerarPdf }))

afterEach(cleanup)
afterEach(() => vi.restoreAllMocks())

// ───────────────────────────── Dados de exemplo ─────────────────────────────

const produto = (extra: Partial<Produto>): Produto => ({
  id: 'p1',
  codigo_interno: 'P1',
  nome: 'Produto',
  categoria_id: null,
  unidade: 'un',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: null,
  custo_ultimo: null,
  ncm: null,
  cfop: null,
  cst_csosn: null,
  origem: null,
  unidade_tributavel: null,
  cest: null,
  ibs_aliquota: null,
  cbs_aliquota: null,
  rastreio: 'nenhum',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  garantia_meses: null,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '2026-01-01T00:00:00',
  codigos: [],
  ...extra,
})

const lote = (extra: Partial<Lote>): Lote => ({
  lote_id: 'l1',
  produto_id: 'p1',
  lote: 'LOTE-1',
  validade: null,
  saldo: 0,
  ultima_movimentacao: null,
  ...extra,
})

const movimentacao = (extra: Partial<Movimentacao>): Movimentacao => ({
  id: 1,
  ocorrido_em: new Date().toISOString(),
  registrado_em: new Date().toISOString(),
  tipo: 'ENTRADA',
  loja_id: 'l1',
  lote_id: 'l1',
  produto_id: 'p1',
  quantidade: 1,
  delta: 1,
  documento: null,
  observacao: null,
  referencia_id: null,
  origem: 'manual',
  usuario_id: null,
  usuario_nome: null,
  ...extra,
})

const venda = (extra: Partial<Venda>): Venda => ({
  id: 'v1',
  caixa_id: 'c1',
  numero: 1,
  ocorrido_em: new Date().toISOString(),
  operador_nome: 'Ana',
  subtotal: 100,
  desconto: 0,
  total: 100,
  troco: 0,
  status: 'concluida',
  cancelada_em: null,
  cancelada_por_nome: null,
  motivo_cancelamento: null,
  relogio_suspeito: false,
  nfce_status: 'pendente',
  nfce_chave: null,
  nfce_qrcode: null,
  nfce_erro: null,
  nfce_resolucao: null,
  nfce_decisao: null,
  nfce_motivo: null,
  nfce_decidido_em: null,
  cliente_cpf: null,
  ...extra,
})

const itemVenda = (extra: Partial<ItemVendaResumo>): ItemVendaResumo => ({
  venda_id: 'v1',
  produto_id: 'p1',
  descricao: 'Produto',
  quantidade: 1,
  unidade: 'un',
  preco_unitario: 10,
  total: 10,
  custo_unitario: 5,
  ...extra,
})

const ordem = (extra: Partial<OS>): OS => ({
  id: 'o1',
  loja_id: 'l1',
  numero: 1,
  status: 'aberta',
  cliente_nome: 'Cliente',
  cliente_telefone: null,
  cliente_documento: null,
  aparelho_tipo: null,
  aparelho_marca_modelo: null,
  aparelho_serie_imei: null,
  aparelho_cor: null,
  aparelho_senha: null,
  aparelho_acessorios: null,
  aparelho_estado: null,
  defeito_relatado: null,
  diagnostico: null,
  prazo_prometido: null,
  valor_mao_de_obra: 0,
  desconto: 0,
  garantia_dias: null,
  tecnico_id: null,
  tecnico_nome: null,
  criado_em: new Date().toISOString(),
  criado_por_nome: 'Ana',
  orcado_em: null,
  aprovada_em: null,
  aprovada_por_nome: null,
  pronta_em: null,
  entregue_em: null,
  entregue_por_nome: null,
  cancelada_em: null,
  cancelada_por_nome: null,
  motivo_cancelamento: null,
  ...extra,
})

const itemOS = (extra: Partial<ItemOS>): ItemOS => ({
  id: 'io1',
  os_id: 'o1',
  ordem: 1,
  origem: 'estoque',
  produto_id: 'p1',
  descricao: 'Peça',
  quantidade: 1,
  preco_unitario: 50,
  total: 50,
  baixado_em: null,
  garantia_meses: null,
  ...extra,
})

const pagamentoOS = (extra: Partial<PagamentoOS & { os_id: string }>): PagamentoOS & { os_id: string } => ({
  id: 'pg1',
  os_id: 'o1',
  forma: 'dinheiro',
  valor: 150,
  registrado_em: new Date().toISOString(),
  registrado_por_nome: 'Ana',
  ...extra,
})

function adiar<T>() {
  let resolver!: (valor: T) => void
  let rejeitar!: (erro: unknown) => void
  const promessa = new Promise<T>((res, rej) => {
    resolver = res
    rejeitar = rej
  })
  return { promessa, resolver, rejeitar }
}

function diasAtras(dias: number): string {
  const data = new Date()
  data.setDate(data.getDate() - dias)
  return data.toISOString()
}

function emDias(dias: number): string {
  const data = new Date()
  data.setDate(data.getDate() + dias)
  return hojeISO(data)
}

function inicioDoDia(iso: string): number {
  const [ano, mes, dia] = iso.split('-').map(Number)
  return new Date(ano, mes - 1, dia).getTime()
}

function usarDados(produtos: Produto[], lotes: Lote[]) {
  h.dados.produtos = produtos
  h.dados.lotes = lotes
  h.dados.produtoPorId = new Map(produtos.map(p => [p.id, p]))
  h.dados.lotePorId = new Map(lotes.map(l => [l.lote_id, l]))
}

function RotaAtual() {
  const local = useLocation()
  return <p data-testid="rota">{local.pathname + local.search}</p>
}

const renderPainel = () =>
  render(
    <MemoryRouter initialEntries={['/painel']}>
      <Routes>
        <Route path="/painel" element={<Painel />} />
        <Route path="*" element={<RotaAtual />} />
      </Routes>
    </MemoryRouter>,
  )

const renderRelatorios = (entrada = '/relatorios') =>
  render(
    <MemoryRouter initialEntries={[entrada]}>
      <Relatorios />
      <RotaAtual />
    </MemoryRouter>,
  )

const kpi = (titulo: string) => screen.getByText(titulo, { selector: 'span' }).closest('.cartao') as HTMLElement

const ultimaDescida = () => h.movimentos.listarMovimentacoes.mock.calls.at(-1)![2] as { desde?: string }

beforeEach(() => {
  h.auth.usuario = { id: 'u1', nome: 'Ana Vitor', email: 'ana@teste' }
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa Teste', config: { dias_alerta: 30 } }
  h.ativa.loja = { id: 'l1', nome: 'Loja Centro' }
  h.ativa.lojas = [{ id: 'l1', nome: 'Loja Centro' }]
  h.ativa.pode = permissoes('dono', 'ativa')
  h.dados.produtos = []
  h.dados.lotes = []
  h.dados.carregando = false
  h.dados.versao = 0
  h.dados.produtoPorId = new Map()
  h.dados.lotePorId = new Map()
  h.dados.nomeCategoria = (id: string | null) => ({ cat1: 'Defensivos', cat2: 'Sementes' })[id ?? ''] ?? 'Sem categoria'
  h.movimentos.listarMovimentacoes.mockReset()
  h.movimentos.listarMovimentacoes.mockResolvedValue([])
  h.vendas.listarVendas.mockReset()
  h.vendas.listarVendas.mockResolvedValue([])
  h.vendas.itensDasVendas.mockReset()
  h.vendas.itensDasVendas.mockResolvedValue([])
  h.osListar.mockReset()
  h.osListar.mockResolvedValue([])
  h.pagamentosDasOrdens.mockReset()
  h.pagamentosDasOrdens.mockResolvedValue([])
  h.itensDasOrdens.mockReset()
  h.itensDasOrdens.mockResolvedValue([])
  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()
  h.excel.gerarExcel.mockReset()
  h.excel.gerarExcel.mockResolvedValue(new Blob(['xlsx']))
  h.pdf.gerarPdf.mockReset()
  h.pdf.gerarPdf.mockResolvedValue(new Blob(['pdf']))
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:relatorio') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  // O download cria um <a> e chama click(); no jsdom isso tentaria navegar.
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})

// ───────────────────────────── Painel ─────────────────────────────

function configurarPainelRico() {
  const produtos = [
    produto({ id: 'p1', codigo_interno: 'GLI-001', nome: 'Glifosato 480', categoria_id: 'cat1', unidade: 'L' }),
    produto({ id: 'p2', codigo_interno: 'SM-002', nome: 'Semente de Milho', categoria_id: 'cat2', unidade: 'sc', estoque_minimo: null }),
    produto({ id: 'p3', codigo_interno: 'NPK-003', nome: 'Adubo NPK', categoria_id: 'cat1', unidade: 'kg', estoque_minimo: 10 }),
    produto({ id: 'p4', codigo_interno: 'OLE-004', nome: 'Óleo Hidráulico', unidade: 'L' }),
    produto({ id: 'p5', codigo_interno: 'SRV-005', nome: 'Pulverização', unidade: 'un', controla_estoque: false }),
    produto({ id: 'p6', codigo_interno: 'RAC-006', nome: 'Ração Antiga', unidade: 'sc', ativo: false }),
    produto({ id: 'p7', codigo_interno: 'SOJ-007', nome: 'Semente de Soja', categoria_id: 'cat2', unidade: 'sc', estoque_minimo: 2 }),
    produto({ id: 'p8', codigo_interno: 'INS-008', nome: 'Insumo Descontinuado', unidade: 'un', estoque_minimo: 8, ativo: false }),
  ]
  const lotes = [
    lote({ lote_id: 'l1', produto_id: 'p1', lote: 'GLI-A', validade: emDias(400), saldo: 20 }),
    lote({ lote_id: 'l2', produto_id: 'p2', lote: 'MILHO-1', validade: emDias(-1), saldo: 2 }),
    lote({ lote_id: 'l3', produto_id: 'p3', lote: 'NPK-1', validade: emDias(10), saldo: 1 }),
    lote({ lote_id: 'l4', produto_id: 'p7', lote: 'SOJA-1', validade: null, saldo: 10 }),
    lote({ lote_id: 'l5', produto_id: 'p8', lote: 'INS-1', validade: emDias(200), saldo: 4 }),
  ]
  usarDados(produtos, lotes)

  const vendas = [
    venda({ id: 'v1', total: 150.5, nfce_status: 'pendente', nfce_decisao: null }),
    venda({ id: 'v2', total: 100, nfce_status: 'emitida', nfce_decisao: 'emitir' }),
    venda({ id: 'v3', total: 49.5, nfce_status: 'resolvida', nfce_decisao: 'sem_nota' }),
    venda({ id: 'v4', total: 80, ocorrido_em: diasAtras(1), nfce_status: 'emitida', nfce_decisao: 'emitir' }),
  ]
  h.vendas.listarVendas.mockResolvedValue(vendas)
  h.vendas.itensDasVendas.mockResolvedValue([
    itemVenda({ venda_id: 'v1', produto_id: 'p1', quantidade: 2, total: 120, custo_unitario: 20 }),
    itemVenda({ venda_id: 'v2', produto_id: 'p2', quantidade: 1, total: 100, custo_unitario: 10 }),
    itemVenda({ venda_id: 'v3', produto_id: 'p3', quantidade: 1, total: 49.5, custo_unitario: null }),
  ])

  // Status "sujos" como podem vir do banco: normalizarStatus precisa limpar caixa/acentos/espaços.
  h.osListar.mockResolvedValue([
    ordem({ id: 'o1', numero: 1, status: ' Aberta ' as OS['status'], cliente_nome: 'João', prazo_prometido: emDias(1) }),
    ordem({ id: 'o2', numero: 2, status: 'EM EXECUÇÃO' as OS['status'], cliente_nome: 'Maria' }),
    ordem({ id: 'o3', numero: 3, status: 'aguardando' as OS['status'], cliente_nome: 'Pedro' }),
    ordem({ id: 'o4', numero: 4, status: 'Concluído' as OS['status'], cliente_nome: 'Ana' }),
    ordem({ id: 'o5', numero: 5, status: 'Cancelado' as OS['status'], cliente_nome: 'Carla' }),
    ordem({ id: 'o6', numero: 6, status: 'aberta', cliente_nome: 'Atrasado', prazo_prometido: emDias(-3) }),
    ordem({ id: 'o7', numero: 7, status: 'Aprovada' as OS['status'], cliente_nome: 'Aprovada' }),
  ])

  h.movimentos.listarMovimentacoes.mockResolvedValue([
    movimentacao({ id: 1, produto_id: 'p1', lote_id: 'l1', tipo: 'ENTRADA', delta: 10, usuario_nome: 'Ana', documento: 'NF 1' }),
    movimentacao({ id: 2, produto_id: 'p2', lote_id: 'l2', tipo: 'SAIDA', delta: -2 }),
    movimentacao({ id: 3, produto_id: 'p3', lote_id: 'l3', tipo: 'VENDA', delta: -1, ocorrido_em: diasAtras(2), usuario_nome: 'Bia' }),
    movimentacao({ id: 4, produto_id: 'p1', lote_id: 'l1', tipo: 'ENTRADA', delta: 5, ocorrido_em: diasAtras(3) }),
  ])
}

describe('Painel', () => {
  it('mostra o carregamento da página', () => {
    h.dados.carregando = true
    renderPainel()
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(screen.queryByText('Resumo de hoje')).toBeNull()
  })

  it('renderiza resumo, fiscal, ordens, estoque, gráfico e movimentações', async () => {
    configurarPainelRico()
    renderPainel()

    expect(await screen.findByText('Resumo de hoje')).toBeTruthy()
    expect((await screen.findAllByText('R$ 300,00')).length).toBeGreaterThan(0)

    // Saudação e data
    expect(screen.getByText(/Bom dia, Ana|Boa tarde, Ana|Boa noite, Ana/)).toBeTruthy()
    expect(screen.getByText(/de 6 cadastrados/)).toBeTruthy()

    // Resumo de hoje: 3 vendas concluídas hoje (R$ 300,00), ticket R$ 100,00.
    expect(screen.getByText('3 vendas finalizadas')).toBeTruthy()
    expect(screen.getByText('3 vendas finalizadas hoje')).toBeTruthy()
    expect(screen.getByText('R$ 100,00')).toBeTruthy()
    expect(screen.getByText('R$ 250,00')).toBeTruthy()
    expect(screen.getByText('83,3%')).toBeTruthy()

    // Últimos 7 dias incluem a venda de ontem.
    expect(screen.getByText('R$ 380,00')).toBeTruthy()

    // Conferência fiscal
    expect(screen.getByText(/1 venda\(s\) de hoje ainda esperam a sua decisão/)).toBeTruthy()
    expect(screen.getByText('1 a decidir')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Conferência fiscal/ })).toBeTruthy()

    // Contadores do estoque e de reposição
    expect(screen.getByRole('button', { name: /Para repor\s*2/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Estoque zerado\s*1/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Vencem em 30 dias\s*1/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Vencidos\s*1/ })).toBeTruthy()

    // Ordens de serviço: 5 ativas, 1 filtro por status de cada tipo.
    expect(screen.getByRole('button', { name: /Em andamento\s*3/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Aguardando aprovação\s*1/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Prontas\s*0/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Atrasadas\s*1/ })).toBeTruthy()
    expect(screen.getByText('OS 000001')).toBeTruthy()
    expect(screen.getAllByText('Aprovada')).toHaveLength(2)
    expect(screen.getByText('Prazo ' + emDias(1))).toBeTruthy()
    expect(screen.getAllByText('Sem prazo').length).toBeGreaterThan(0)
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(5)

    // "Atenção na loja": vencido, zerado, reposição e vencendo (5 itens no limite).
    const atencao = Array.from(document.querySelectorAll('[data-atencao]'))
    expect(atencao).toHaveLength(5)
    // Vencendo e reposição empatam em prioridade; a validade do lote decide antes do nome.
    expect(atencao.map(el => el.getAttribute('data-situacao'))).toEqual(['vencido', 'zerado', 'vencendo', 'abaixo', 'abaixo'])
    expect(screen.getByText('Vencido')).toBeTruthy()
    expect(screen.getByText('Sem estoque')).toBeTruthy()
    expect(screen.getByText('Vencendo')).toBeTruthy()
    expect(screen.getAllByText('Repor')).toHaveLength(2)

    // Movimentações: 4 carregadas, 2 de hoje.
    expect(screen.getByText('2 hoje')).toBeTruthy()
    expect(document.querySelectorAll('[data-mov]')).toHaveLength(4)

    // Filtro por status da OS
    fireEvent.click(screen.getByRole('button', { name: /Em andamento\s*3/ }))
    expect(screen.getByText(/Filtrando:/)).toBeTruthy()
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(3)
    fireEvent.click(screen.getByRole('button', { name: /Em andamento\s*3/ }))
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(5)

    fireEvent.click(screen.getByRole('button', { name: /Aguardando aprovação\s*1/ }))
    expect(screen.getByText('Pedro')).toBeTruthy()
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: /Aguardando aprovação\s*1/ }))

    fireEvent.click(screen.getByRole('button', { name: /Atrasadas\s*1/ }))
    expect(screen.getByText('Atrasado')).toBeTruthy()
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(1)
    fireEvent.click(screen.getAllByRole('button', { name: 'Limpar filtro' })[0])

    // Filtro sem resultados
    fireEvent.click(screen.getByRole('button', { name: /Prontas\s*0/ }))
    expect(screen.getByText('Nenhuma OS neste status')).toBeTruthy()
    expect(screen.getByText('Tente outro filtro ou limpe a seleção.')).toBeTruthy()
    expect(screen.getByRole('link', { name: /\+ Nova OS/ })).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Limpar filtro' })[1])
    expect(document.querySelectorAll('section[aria-label="Ordens de serviço"] ul li').length).toBe(5)

    // Alterna Lista/Agenda
    fireEvent.click(screen.getByRole('button', { name: 'Agenda' }))
    expect(screen.getByRole('link', { name: /Abrir agenda/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lista' }))
    expect(screen.getByRole('link', { name: /Nova OS/ })).toBeTruthy()

    // Clica numa barra do gráfico e o dia selecionado vira o resumo da direita.
    const barras = screen.getAllByRole('button', { name: /: R\$/ })
    expect(barras).toHaveLength(7)
    const [rotulo, valor] = barras[0].getAttribute('aria-label')!.split(': ')
    fireEvent.click(barras[0])
    expect(screen.getByText(`${valor} (${rotulo.toLowerCase()})`)).toBeTruthy()
  }, 20000)

  it('mostra os estados vazios de painel sem dados', async () => {
    renderPainel()

    expect(await screen.findByText('Tudo em dia')).toBeTruthy()
    expect(await screen.findByText('Nenhuma movimentação ainda')).toBeTruthy()
    expect(screen.getByText('Nenhuma ordem de serviço ainda.')).toBeTruthy()
    expect(screen.getByText('Toque em Nova OS para receber o primeiro aparelho.')).toBeTruthy()
    expect(screen.getByText(/de 0 cadastrados/)).toBeTruthy()
    expect(screen.getByText('Sem vendas concluídas hoje')).toBeTruthy()
    expect(screen.getByText('Nenhuma venda concluída hoje para conferir.')).toBeTruthy()
    expect(screen.getByText('Dia conferido')).toBeTruthy()
    expect(screen.getByText('0 vendas finalizadas')).toBeTruthy()
    expect(screen.getAllByText('R$ 0,00').length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: /: R\$ 0,00/ })).toHaveLength(7)
  })

  it('mantém a tela de pé quando as três consultas falham', async () => {
    h.movimentos.listarMovimentacoes.mockRejectedValue(new Error('Falha movimentações'))
    h.vendas.listarVendas.mockRejectedValue(new Error('Falha vendas'))
    h.osListar.mockRejectedValue(new Error('Falha ordens'))
    renderPainel()

    expect(await screen.findByText('Não foi possível atualizar')).toBeTruthy()
    expect(await screen.findByText('Nenhuma movimentação ainda')).toBeTruthy()
    expect(await screen.findByText('Nenhuma ordem de serviço ainda.')).toBeTruthy()
    expect(screen.getByText('Nenhuma venda concluída hoje para conferir.')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)
  })

  it('mostra vendas e falha só no cálculo do resultado', async () => {
    h.vendas.listarVendas.mockResolvedValue([venda({ id: 'v1', total: 50 })])
    h.vendas.itensDasVendas.mockRejectedValue(new Error('Falha itens'))
    renderPainel()

    expect(await screen.findByText('Não foi possível atualizar')).toBeTruthy()
    expect(screen.getAllByText('R$ 50,00').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('1 vendas finalizadas')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2)
  })

  it('aguarda vendas e mostra "Atualizando" até resolver', async () => {
    const pendente = adiar<Venda[]>()
    h.vendas.listarVendas.mockReturnValue(pendente.promessa)
    renderPainel()

    expect(await screen.findByText('Atualizando…')).toBeTruthy()
    expect(await screen.findByText('Nenhuma movimentação ainda')).toBeTruthy()
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(4)

    pendente.resolver([])
    expect(await screen.findByText('Sem vendas concluídas hoje')).toBeTruthy()
  })

  it('mostra o dia conferido quando todas as vendas de hoje já têm decisão', async () => {
    h.vendas.listarVendas.mockResolvedValue([
      venda({ id: 'v1', total: 100, nfce_status: 'emitida', nfce_decisao: 'emitir' }),
      venda({ id: 'v2', total: 50, nfce_status: 'resolvida', nfce_decisao: 'sem_nota' }),
    ])
    h.vendas.itensDasVendas.mockResolvedValue([])
    renderPainel()

    expect(await screen.findByText('Tudo conferido hoje: 1 emitida(s) e 1 sem nota.')).toBeTruthy()
    expect(screen.getByText('Dia conferido')).toBeTruthy()
    expect(screen.queryByText(/a decidir/)).toBeNull()
  })

  it('esconde ações sem permissão', async () => {
    h.ativa.pode = permissoes('caixa', 'suspensa')
    renderPainel()

    expect(await screen.findByText('Resumo de hoje')).toBeTruthy()
    expect(screen.queryByRole('link', { name: /Abrir caixa/ })).toBeNull()
    expect(screen.queryByText('Iniciar uma venda')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Entrada' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Saída' })).toBeNull()
    expect(screen.queryByText('Escanear baixa')).toBeNull()
    expect(screen.queryByRole('link', { name: /Nova OS/ })).toBeNull()
  })

  it('mostra o carregamento da lista de movimentações enquanto a consulta não volta', async () => {
    const pendente = adiar<Movimentacao[]>()
    h.movimentos.listarMovimentacoes.mockReturnValue(pendente.promessa)
    renderPainel()

    expect(await screen.findByText('Tudo em dia')).toBeTruthy()
    expect(screen.getByText('Carregando...')).toBeTruthy()

    pendente.resolver([])
    expect(await screen.findByText('Nenhuma movimentação ainda')).toBeTruthy()
  })

  it('não lista OS quando todas estão entregues ou canceladas', async () => {
    h.osListar.mockResolvedValue([
      ordem({ id: 'o1', numero: 1, status: 'entregue', cliente_nome: 'Ana' }),
      ordem({ id: 'o2', numero: 2, status: 'cancelada', cliente_nome: 'Bia' }),
    ])
    renderPainel()

    expect(await screen.findByText('Nenhuma ordem de serviço ativa')).toBeTruthy()
    expect(screen.getByText('Receba o primeiro aparelho para começar.')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Em andamento\s*0/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Em andamento\s*0/ }))
    expect(screen.getByText('Nenhuma ordem de serviço ativa')).toBeTruthy()
  })

  it('navega dos cartões de estoque para o filtro correspondente', async () => {
    configurarPainelRico()
    const destinos: [RegExp, string][] = [
      [/Para repor\s*2/, '/estoque?filtro=abaixo'],
      [/Estoque zerado\s*1/, '/estoque?filtro=zerado'],
      [/Vencem em 30 dias\s*1/, '/estoque?filtro=vencendo'],
      [/Vencidos\s*1/, '/estoque?filtro=vencido'],
    ]
    for (const [nome, destino] of destinos) {
      const { unmount } = renderPainel()
      await screen.findByText('Resumo de hoje')
      fireEvent.click(screen.getByRole('button', { name: nome }))
      expect(screen.getByTestId('rota').textContent).toBe(destino)
      unmount()
    }
  })

  it.each([
    [8, 'Bom dia'],
    [14, 'Boa tarde'],
    [20, 'Boa noite'],
  ]) ('cumprimenta às %i horas com "%s"', async (hora, saudacao) => {
    vi.spyOn(Date.prototype, 'getHours').mockReturnValue(hora)
    renderPainel()
    expect(await screen.findByText(new RegExp(`${saudacao}, Ana`))).toBeTruthy()
  })

  it('cumprimenta sem nome quando não há usuário', async () => {
    h.auth.usuario = null
    renderPainel()
    const titulo = await screen.findByRole('heading', { level: 1 })
    expect(titulo.textContent).toMatch(/^(Bom dia|Boa tarde|Boa noite)\.$/)
  })
})

// ───────────────────────────── Relatórios ─────────────────────────────

function configurarRelatoriosRico() {
  const produtos = [
    produto({ id: 'p1', codigo_interno: 'GLI-001', nome: 'Glifosato 480', categoria_id: 'cat1', unidade: 'L', estoque_minimo: 5, conteudo_embalagem: 10 }),
    produto({ id: 'p2', codigo_interno: 'SM-002', nome: 'Semente de Milho', categoria_id: 'cat2', unidade: 'sc', estoque_minimo: 20 }),
    produto({ id: 'p3', codigo_interno: 'NPK-003', nome: 'Adubo NPK', categoria_id: 'cat1', unidade: 'kg' }),
    produto({ id: 'p4', codigo_interno: 'SRV-004', nome: 'Pulverização', categoria_id: 'cat1', unidade: 'un', controla_estoque: false }),
    produto({ id: 'p5', codigo_interno: 'RAC-005', nome: 'Ração Antiga', unidade: 'sc', ativo: false }),
    produto({ id: 'p6', codigo_interno: 'COR-006', nome: 'Corretivo', categoria_id: 'cat2', unidade: 'kg', estoque_minimo: 5 }),
    produto({ id: 'p7', codigo_interno: 'INS-007', nome: 'Insumo sem lote', categoria_id: 'cat2', unidade: 'un' }),
  ]
  const lotes = [
    lote({ lote_id: 'l1', produto_id: 'p1', lote: 'GLI-A', validade: emDias(-2), saldo: 2 }),
    lote({ lote_id: 'l2', produto_id: 'p1', lote: 'GLI-B', validade: emDias(5), saldo: 1 }),
    lote({ lote_id: 'l3', produto_id: 'p2', lote: 'MILHO-1', validade: emDias(365), saldo: 30 }),
    lote({ lote_id: 'l4', produto_id: 'p3', lote: 'NPK-1', validade: null, saldo: 0 }),
    lote({ lote_id: 'l5', produto_id: 'p6', lote: 'COR-1', validade: null, saldo: 5 }),
  ]
  usarDados(produtos, lotes)

  h.movimentos.listarMovimentacoes.mockResolvedValue([
    movimentacao({ id: 1, produto_id: 'p1', lote_id: 'l1', tipo: 'ENTRADA', delta: 10, usuario_nome: 'Ana', documento: 'NF-1' }),
    movimentacao({ id: 2, produto_id: 'p1', lote_id: 'l2', tipo: 'SAIDA', delta: -2, ocorrido_em: diasAtras(1) }),
    movimentacao({ id: 3, produto_id: 'p2', lote_id: 'l3', tipo: 'AJUSTE', delta: -1, ocorrido_em: diasAtras(3), usuario_nome: 'Bia', documento: 'INV-1' }),
    movimentacao({ id: 4, produto_id: 'p6', lote_id: 'l5', tipo: 'VENDA', delta: -3, ocorrido_em: diasAtras(2), usuario_nome: 'Caixa' }),
    movimentacao({ id: 5, produto_id: 'p3', lote_id: 'l4', tipo: 'CORRECAO', delta: 1 }),
  ])

  h.vendas.listarVendas.mockResolvedValue([
    venda({ id: 'v1', total: 200 }),
    venda({ id: 'v2', total: 60, ocorrido_em: diasAtras(2) }),
    venda({ id: 'v3', total: 999, status: 'cancelada', ocorrido_em: diasAtras(1) }),
  ])
  h.vendas.itensDasVendas.mockResolvedValue([
    itemVenda({ venda_id: 'v1', produto_id: 'p1', descricao: 'Glifosato 480', quantidade: 2, total: 120, custo_unitario: 20 }),
    itemVenda({ venda_id: 'v1', produto_id: 'p2', descricao: 'Semente de Milho', quantidade: 1, total: 80, custo_unitario: 10 }),
    itemVenda({ venda_id: 'v2', produto_id: 'p6', descricao: 'Corretivo', quantidade: 1, total: 10, custo_unitario: 100 }),
    itemVenda({ venda_id: 'v2', produto_id: 'p3', descricao: 'Adubo NPK', quantidade: 1, total: 40, custo_unitario: null }),
    itemVenda({ venda_id: 'v2', produto_id: null, descricao: 'Frete', quantidade: 1, total: 10, custo_unitario: null }),
  ])

  h.osListar.mockResolvedValue([
    ordem({ id: 'o1', numero: 1, status: 'entregue', cliente_nome: 'João', tecnico_nome: 'Bia', criado_em: diasAtras(2), valor_mao_de_obra: 100 }),
    ordem({ id: 'o2', numero: 2, status: 'aberta', cliente_nome: 'Maria', criado_em: diasAtras(1), prazo_prometido: emDias(2) }),
    ordem({ id: 'o3', numero: 3, status: 'cancelada', cliente_nome: 'Pedro', tecnico_nome: 'Bia', criado_em: diasAtras(3) }),
    ordem({ id: 'o4', numero: 4, status: 'entregue', cliente_nome: 'Fora do período', criado_em: diasAtras(20) }),
  ])
  h.pagamentosDasOrdens.mockResolvedValue([pagamentoOS({ os_id: 'o1' })])
  h.itensDasOrdens.mockResolvedValue([itemOS({ os_id: 'o1' })])
}

describe('Relatórios', () => {
  it('mostra o carregamento do catálogo', () => {
    h.dados.carregando = true
    renderRelatorios()
    expect(screen.getByText('Carregando...')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Relatórios' })).toBeNull()
  })

  it('renderiza resumo, abas, posição, compras, lucro e serviços', async () => {
    configurarRelatoriosRico()
    renderRelatorios()

    expect(await screen.findByText('Glifosato 480')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Relatórios' })).toBeTruthy()

    // KPIs dos totais de movimentação (1 entrada, 2 saídas, 2 ajustes).
    expect(within(kpi('Entradas')).getByText('1')).toBeTruthy()
    expect(within(kpi('Saídas')).getByText('2')).toBeTruthy()
    expect(within(kpi('Ajustes e correções')).getByText('2')).toBeTruthy()

    // Contagens por seção: resumo 6, movimentações 5, posição 6, compras 2, resultado 5, serviços 3.
    expect(screen.getAllByText('(6)')).toHaveLength(2)
    expect(screen.getAllByText('(5)')).toHaveLength(2)
    expect(screen.getByText('(2)')).toBeTruthy()
    expect(screen.getByText('(3)')).toBeTruthy()
    expect(screen.queryByText(/será\(ão\) incluída/)).toBeNull()

    expect(screen.getByText('Saldo inicial')).toBeTruthy()
    expect(screen.getByText('Saldo final')).toBeTruthy()
    expect(screen.getByText('Pulverização')).toBeTruthy()

    // Aba Movimentações
    fireEvent.click(screen.getByRole('button', { name: 'Movimentações' }))
    expect(screen.getByText('Data/hora')).toBeTruthy()
    expect(screen.getByText('Lote / val.')).toBeTruthy()
    expect(screen.getByText('NF-1')).toBeTruthy()
    expect(screen.getByText('INV-1')).toBeTruthy()
    expect(screen.getByText('Ana')).toBeTruthy()
    expect(screen.getByText('Bia')).toBeTruthy()
    expect(screen.getByText('Caixa')).toBeTruthy()
    expect(screen.getByText('+10 L')).toBeTruthy()
    expect(screen.getByText('−2 L')).toBeTruthy()
    expect(screen.getByText('−3 kg')).toBeTruthy()
    expect(screen.getByText('+1 kg')).toBeTruthy()
    expect(screen.getByText('Entrada')).toBeTruthy()
    expect(screen.getByText('Saída')).toBeTruthy()
    expect(screen.getByText('Ajuste')).toBeTruthy()
    expect(screen.getByText('Venda')).toBeTruthy()
    expect(screen.getByText('Correção')).toBeTruthy()

    // Aba Posição
    fireEvent.click(screen.getByRole('button', { name: 'Posição' }))
    expect(screen.getByText('Validade')).toBeTruthy()
    expect(screen.getAllByText('Glifosato 480')).toHaveLength(2)
    expect(screen.getByText(/Vencido há/)).toBeTruthy()
    expect(screen.getByText(/Vence em/)).toBeTruthy()
    expect(screen.getAllByText('Sem estoque').length).toBe(2)

    // Aba Compras
    fireEvent.click(screen.getByRole('button', { name: 'Compras' }))
    expect(screen.getByText('2 produto(s) para comprar · do mais crítico ao menos crítico')).toBeTruthy()
    expect(screen.getByText('GLI-001')).toBeTruthy()
    expect(screen.getByText('COR-006')).toBeTruthy()
    expect(screen.getByText('1 emb.')).toBeTruthy()
    expect(screen.getByText('0,6×')).toBeTruthy()
    expect(screen.getByText('1×')).toBeTruthy()
    expect(screen.getByText('No mínimo')).toBeTruthy()
    expect(screen.getByText('Repor')).toBeTruthy()

    // Aba Lucro/Resultado
    fireEvent.click(screen.getByRole('button', { name: 'Lucro' }))
    expect(within(kpi('Faturamento bruto')).getByText('R$ 260,00')).toBeTruthy()
    expect(within(kpi('CMV')).getByText('R$ 150,00')).toBeTruthy()
    expect(within(kpi('Lucro')).getByText('R$ 110,00')).toBeTruthy()
    expect(within(kpi('Margem')).getByText('42,3%')).toBeTruthy()
    expect(screen.getByText(/Itens sem custo cadastrado neste período/)).toBeTruthy()
    expect(screen.getByText(/R\$ 50,00/)).toBeTruthy()
    expect(screen.getByText('GLI-001')).toBeTruthy()
    expect(screen.getByText('-R$ 90,00')).toBeTruthy()
    expect(screen.getByText('-900%')).toBeTruthy()
    expect(screen.getByText('Item avulso')).toBeTruthy()

    // Aba Serviços
    fireEvent.click(screen.getByRole('button', { name: 'Serviços' }))
    expect(within(kpi('Recebidas')).getByText('3')).toBeTruthy()
    expect(within(kpi('Entregues')).getByText('1')).toBeTruthy()
    expect(within(kpi('Canceladas')).getByText('1')).toBeTruthy()
    expect(within(kpi('Faturamento de serviços')).getByText('R$ 150,00')).toBeTruthy()
    expect(screen.getByText('Por status')).toBeTruthy()
    expect(screen.getByText('Por técnico')).toBeTruthy()
    expect(screen.getByText('Entregue')).toBeTruthy()
    expect(screen.getByText('Aberta')).toBeTruthy()
    expect(screen.getByText('Cancelada')).toBeTruthy()
    expect(screen.getByText('Sem técnico')).toBeTruthy()
    expect(screen.getAllByText('Bia').length).toBeGreaterThanOrEqual(1)
    expect(within(screen.getByText('Entregue').closest('tr')!).getByText('R$ 150,00')).toBeTruthy()
    expect(within(screen.getByText('Sem técnico').closest('tr')!).getByText('—')).toBeTruthy()

    // Volta ao Resumo
    fireEvent.click(screen.getByRole('button', { name: 'Resumo' }))
    expect(screen.getByText('Saldo inicial')).toBeTruthy()
  }, 20000)

  it('avisa seções vazias, impede exportar sem seção e gera XLSX/PDF vazios', async () => {
    renderRelatorios()

    expect(await screen.findByText(/estão vazias/)).toBeTruthy()
    expect(screen.getAllByText('(0)')).toHaveLength(6)
    expect(screen.getByText(/Resumo por produto, Movimentações, Posição de estoque/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Movimentações' }))
    expect(screen.getByText('Nenhuma movimentação no período.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Compras' }))
    expect(screen.getByText('Nada para comprar')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Resumo' }))

    const secoes = [
      'Movimentações',
      'Posição de estoque (com alertas)',
      'Lista de compras (reposição)',
      'Resultado',
      'Serviços',
    ]
    for (const nome of secoes) fireEvent.click(screen.getByLabelText(nome))
    expect(await screen.findByText(/está vazia/)).toBeTruthy()
    expect(screen.getByText('Resumo por produto', { selector: 'strong' })).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Resumo por produto'))
    expect(screen.queryByText(/está vazia/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Baixar Excel/ }))
    expect(h.toast.erro).toHaveBeenLastCalledWith('Escolha pelo menos uma seção do relatório.')
    expect(h.excel.gerarExcel).not.toHaveBeenCalled()

    fireEvent.click(screen.getByLabelText('Resumo por produto'))
    fireEvent.click(screen.getByRole('button', { name: /Baixar Excel/ }))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('Planilha Excel gerada.'))
    expect(h.toast.erro).toHaveBeenLastCalledWith(expect.stringContaining('está vazia'))
    expect(h.excel.gerarExcel).toHaveBeenCalledWith(
      expect.objectContaining({ intervalo: expect.anything() }),
      'Empresa Teste',
      expect.objectContaining({ resumo: true, movimentacoes: false, posicao: false, compras: false, resultado: false, servicos: false }),
    )

    fireEvent.click(screen.getByRole('button', { name: /Baixar PDF/ }))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('PDF gerado.'))
    expect(h.pdf.gerarPdf).toHaveBeenCalled()
  })

  it('mostra erro ao carregar movimentações e desabilita a exportação', async () => {
    h.movimentos.listarMovimentacoes.mockRejectedValue(new Error('Sem conexão'))
    renderRelatorios()

    expect(await screen.findByText('Sem conexão')).toBeTruthy()
    expect(screen.queryByText('Calculando relatório...')).toBeNull()
    expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Baixar PDF/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('mostra erro no resultado e vazio nos serviços', async () => {
    h.vendas.listarVendas.mockRejectedValue(new Error('Falha vendas'))
    renderRelatorios()

    expect(await screen.findByText('Resumo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lucro' }))
    expect(screen.getByText('Não foi possível carregar o resultado. Tente novamente.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Serviços' }))
    expect(screen.getByText('Sem ordens de serviço no período.')).toBeTruthy()
  })

  it('mostra carregamento de resultado e de serviços antes das consultas', async () => {
    const vendas = adiar<Venda[]>()
    const ordens = adiar<OS[]>()
    h.vendas.listarVendas.mockReturnValue(vendas.promessa)
    h.osListar.mockReturnValue(ordens.promessa)
    renderRelatorios()

    expect(await screen.findByText('Resumo')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lucro' }))
    expect(screen.getByText('Calculando resultado…')).toBeTruthy()

    vendas.resolver([])
    expect(await screen.findByText('Sem resultado no período')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Serviços' }))
    expect(screen.getByText('Carregando ordens de serviço…')).toBeTruthy()
    ordens.resolver([])
    expect(await screen.findByText('Sem ordens de serviço no período.')).toBeTruthy()
  })

  it('esconde lucro/margem sem permissão e exporta sem a seção Resultado', async () => {
    configurarRelatoriosRico()
    h.ativa.pode = permissoes('caixa', 'ativa')
    renderRelatorios()

    expect(await screen.findByText('Glifosato 480')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lucro' }))
    expect(screen.getByText('Faturamento bruto')).toBeTruthy()
    expect(screen.getByText('CMV', { selector: 'span' })).toBeTruthy()
    expect(screen.queryByText('Lucro', { selector: 'span' })).toBeNull()
    expect(screen.queryByText('Margem', { selector: 'span' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Baixar Excel/ }))
    await waitFor(() => expect(h.excel.gerarExcel).toHaveBeenCalled())
    expect(h.excel.gerarExcel).toHaveBeenCalledWith(
      expect.anything(),
      'Empresa Teste',
      expect.objectContaining({ resultado: false }),
    )
  })

  it('muda o período, grava datas na URL e refaz a consulta', async () => {
    renderRelatorios()
    expect(await screen.findByText('Resumo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Últimos 7 dias' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Hoje' }))
    await waitFor(() => expect(ultimaDescida().desde).toBeTruthy())
    const inicioHoje = new Date()
    inicioHoje.setHours(0, 0, 0, 0)
    expect(Date.parse(ultimaDescida().desde!)).toBe(inicioHoje.getTime())
    expect(screen.getByRole('button', { name: 'Hoje' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('rota').textContent).not.toContain('de=')

    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }))
    expect(screen.getByRole('button', { name: 'Personalizado' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByTestId('rota').textContent).toContain('de=')
    expect(screen.getByTestId('rota').textContent).toContain('ate=')

    const de = screen.getByLabelText('De') as HTMLInputElement
    const ate = screen.getByLabelText('Até') as HTMLInputElement
    const novaData = emDias(-4)
    fireEvent.change(de, { target: { value: novaData } })
    expect(de.value).toBe(novaData)
    await waitFor(() => expect(Date.parse(ultimaDescida().desde!)).toBe(inicioDoDia(novaData)))

    const novaDataFim = emDias(-1)
    fireEvent.change(ate, { target: { value: novaDataFim } })
    expect(ate.value).toBe(novaDataFim)
    expect(ate.max).toBe(hojeISO())

    fireEvent.change(de, { target: { value: '' } })
    expect(de.value).toBe(novaData)
  })

  it('lê um período personalizado válido da URL e ignora datas inválidas', async () => {
    const de = emDias(-5)
    const ate = emDias(-2)
    const { unmount } = renderRelatorios(`/relatorios?de=${de}&ate=${ate}`)
    expect(await screen.findByText('Resumo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Personalizado' }).getAttribute('aria-pressed')).toBe('true')
    expect((screen.getByLabelText('De') as HTMLInputElement).value).toBe(de)
    expect((screen.getByLabelText('Até') as HTMLInputElement).value).toBe(ate)
    expect(Date.parse(ultimaDescida().desde!)).toBe(inicioDoDia(de))
    unmount()

    renderRelatorios('/relatorios?de=2026-02-31&ate=2026-03-01')
    expect(await screen.findByText('Resumo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Últimos 7 dias' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Personalizado' }).getAttribute('aria-pressed')).toBe('false')

    cleanup()
    renderRelatorios(`/relatorios?de=${emDias(3)}&ate=${emDias(4)}`)
    expect(await screen.findByText('Resumo')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Últimos 7 dias' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('aplica filtros do Estoque da URL na Posição e limpa tudo', async () => {
    configurarRelatoriosRico()
    renderRelatorios('/relatorios?q=glifo&categoria=cat1&situacao=vencido')

    expect(await screen.findByText(/Filtros do Estoque aplicados/)).toBeTruthy()
    expect(screen.getByText('Defensivos')).toBeTruthy()
    expect(screen.getByText('glifo')).toBeTruthy()
    expect(screen.getByText('Vencidos')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Posição' }))
    expect(screen.getByText('Glifosato 480')).toBeTruthy()
    expect(screen.queryByText('Semente de Milho')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtros do estoque' }))
    expect(await screen.findByText('Semente de Milho')).toBeTruthy()
    expect(screen.queryByText(/Filtros do Estoque aplicados/)).toBeNull()
    const rota = screen.getByTestId('rota').textContent!
    expect(rota).not.toContain('q=')
    expect(rota).not.toContain('categoria=')
    expect(rota).not.toContain('situacao=')
  })

  it('filtra a Posição pela lista de compras quando a situação é "abaixo"', async () => {
    configurarRelatoriosRico()
    renderRelatorios('/relatorios?situacao=abaixo')

    expect(await screen.findByText(/Filtros do Estoque aplicados/)).toBeTruthy()
    expect(screen.getByText('Repor')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Posição' }))
    expect(screen.getAllByText('Glifosato 480').length).toBeGreaterThan(0)
    expect(screen.getByText('Corretivo')).toBeTruthy()
    expect(screen.queryByText('Semente de Milho')).toBeNull()
  })

  it('filtra por produto da URL, limpa e busca no combobox', async () => {
    configurarRelatoriosRico()
    renderRelatorios('/relatorios?produto=p1')

    expect(await screen.findByText(/Relatório e arquivos exportados mostram só/)).toBeTruthy()
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('Glifosato 480')
    expect(screen.queryByText('Semente de Milho')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Limpar filtro de produto' }))
    expect(await screen.findByText('Semente de Milho')).toBeTruthy()
    expect(screen.queryByText(/Relatório e arquivos exportados mostram só/)).toBeNull()
    expect(screen.getByTestId('rota').textContent).not.toContain('produto=')

    const combo = screen.getByRole('combobox') as HTMLInputElement
    fireEvent.change(combo, { target: { value: 'sem' } })
    const lista = await screen.findByRole('listbox', { name: 'Produtos correspondentes' })
    const opcao = within(lista).getByRole('option', { name: /Semente de Milho/ })
    fireEvent.click(within(opcao).getByRole('button'))
    expect(await screen.findByText(/Relatório e arquivos exportados mostram só/)).toBeTruthy()
    expect(screen.getByText('Semente de Milho', { selector: 'strong' })).toBeTruthy()

    // Digitar com produto selecionado limpa a seleção e volta a buscar.
    fireEvent.change(combo, { target: { value: 'xyz' } })
    expect(await screen.findByText(/Nenhum produto correspondente/)).toBeTruthy()
    expect(screen.queryByText(/Relatório e arquivos exportados mostram só/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Limpar produto' }))
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('')
    expect(screen.queryByText(/Nenhum produto correspondente/)).toBeNull()
  })

  it('descarta produto inexistente vindo da URL', async () => {
    configurarRelatoriosRico()
    renderRelatorios('/relatorios?produto=nao-existe')

    await waitFor(() => expect(screen.queryByText(/Relatório e arquivos exportados mostram só/)).toBeNull())
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('')
    expect(screen.getByTestId('rota').textContent).not.toContain('produto=')
    expect(screen.getByText('Semente de Milho')).toBeTruthy()
  })

  it('pagina resumo, movimentações, posição, compras e resultado', async () => {
    const produtos = Array.from({ length: 51 }, (_, i) =>
      produto({ id: `p${i}`, codigo_interno: `COD-${i}`, nome: `Produto ${String(i).padStart(2, '0')}`, estoque_minimo: 10 }),
    )
    usarDados(produtos, [])
    h.movimentos.listarMovimentacoes.mockResolvedValue(
      produtos.map((p, i) => movimentacao({ id: i + 1, produto_id: p.id, lote_id: `lote-${i}`, tipo: 'ENTRADA', delta: 1 })),
    )
    h.vendas.listarVendas.mockResolvedValue(produtos.map((p, i) => venda({ id: `v${i}`, total: 10 })))
    h.vendas.itensDasVendas.mockResolvedValue(
      produtos.map((p, i) =>
        itemVenda({ venda_id: `v${i}`, produto_id: p.id, descricao: p.nome, quantidade: 1, total: 10, custo_unitario: 5 }),
      ),
    )

    renderRelatorios()
    expect(await screen.findByText('1–50 de 51 produtos')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(await screen.findByText('51–51 de 51 produtos')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Movimentações' }))
    expect(await screen.findByText('1–50 de 51 lançamentos')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(await screen.findByText('51–51 de 51 lançamentos')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Posição' }))
    expect(await screen.findByText('1–50 de 51 lotes')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(await screen.findByText('51–51 de 51 lotes')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Compras' }))
    expect(await screen.findByText('1–50 de 51 produtos')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(await screen.findByText('51–51 de 51 produtos')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Lucro' }))
    expect(await screen.findByText('1–50 de 51 produtos')).toBeTruthy()
  }, 20000)

  it('exporta XLSX e PDF com o título da empresa/loja e segura o botão enquanto gera', async () => {
    configurarRelatoriosRico()
    h.ativa.lojas = [
      { id: 'l1', nome: 'Loja Centro' },
      { id: 'l2', nome: 'Loja Sul' },
    ]
    const pendente = adiar<Blob>()
    h.excel.gerarExcel.mockReturnValue(pendente.promessa)

    renderRelatorios()
    expect(await screen.findByText('Glifosato 480')).toBeTruthy()

    const excel = screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement
    fireEvent.click(excel)
    expect(excel.disabled).toBe(true)
    await waitFor(() =>
      expect(h.excel.gerarExcel).toHaveBeenCalledWith(
        expect.anything(),
        'Empresa Teste — Loja Centro',
        expect.objectContaining({ resumo: true, movimentacoes: true, posicao: true, compras: true, resultado: true, servicos: true }),
      ),
    )

    pendente.resolver(new Blob(['xlsx']))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('Planilha Excel gerada.'))
    expect(excel.disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /Baixar PDF/ }))
    await waitFor(() => expect(h.toast.sucesso).toHaveBeenCalledWith('PDF gerado.'))
    expect(h.pdf.gerarPdf).toHaveBeenCalledWith(
      expect.anything(),
      'Empresa Teste — Loja Centro',
      expect.objectContaining({ servicos: true }),
    )
    expect(URL.createObjectURL).toHaveBeenCalled()
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled()
  })

  it('mostra erro quando a geração do arquivo falha', async () => {
    configurarRelatoriosRico()
    h.excel.gerarExcel.mockRejectedValue(new Error('Falha ao gerar'))
    renderRelatorios()

    expect(await screen.findByText('Glifosato 480')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Baixar Excel/ }))
    await waitFor(() => expect(h.toast.erro).toHaveBeenCalledWith('Não foi possível gerar o arquivo: Falha ao gerar'))
    expect(h.toast.sucesso).not.toHaveBeenCalled()
    expect((screen.getByRole('button', { name: /Baixar Excel/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('zera serviços quando pagamentos ou itens das OS falham', async () => {
    configurarRelatoriosRico()
    h.pagamentosDasOrdens.mockRejectedValue(new Error('Falha pagamentos'))
    renderRelatorios()

    expect(await screen.findByText('Glifosato 480')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Serviços' }))
    expect(await screen.findByText('Sem ordens de serviço no período.')).toBeTruthy()
  })
})
