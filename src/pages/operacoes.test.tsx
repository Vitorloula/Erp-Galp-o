// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Caixa, ItemVenda, PagamentoVenda, Sessao, Venda } from '../lib/dados/vendas'
import type { Lote, Produto } from '../lib/tipos'
import { Inventario } from './Inventario'
import { Movimentar } from './Movimentar'
import { Vendas } from './Vendas'

const h = vi.hoisted(() => ({
  ativa: {
    empresa: { empresa_id: 'e1', nome: 'Empresa', config: { dias_alerta: 30 } },
    loja: { id: 'l1', nome: 'Loja Centro' },
    lojas: [{ id: 'l1', nome: 'Loja Centro' }] as { id: string; nome: string }[],
    pode: {
      movimentar: true,
      gravavel: true,
      cancelarVenda: true,
    } as Record<string, boolean>,
  },
  dados: {
    produtos: [] as Produto[],
    lotesPorProduto: new Map<string, Lote[]>(),
    produtoPorId: new Map<string, Produto>(),
    carregando: false,
    versao: 0,
    recarregar: vi.fn(),
  },
  toast: { sucesso: vi.fn(), erro: vi.fn() },
  movimentos: {
    registrarEntrada: vi.fn(),
    registrarSaida: vi.fn(),
    registrarAjuste: vi.fn(),
    registrarTransferencia: vi.fn(),
  },
  catalogo: { criarLote: vi.fn() },
  vendas: {
    listarCaixas: vi.fn(),
    listarVendas: vi.fn(),
    listarSessoes: vi.fn(),
    pagamentosDasVendas: vi.fn(),
    detalheDaVenda: vi.fn(),
    cancelarVenda: vi.fn(),
  },
  emissao: {
    emitirVendasPendentes: vi.fn(),
    cancelarNFCeDaVenda: vi.fn(),
  },
  nfce: { criarEmissorNFCe: vi.fn() },
  recursos: { fiscalAtivo: false },
}))

vi.mock('../contexto/Dados', () => ({ useDados: () => h.dados }))
vi.mock('../contexto/Empresa', () => ({ useAtiva: () => h.ativa, useEmpresa: () => h.ativa }))
vi.mock('../components/Toast', () => ({ useToast: () => h.toast }))
vi.mock('../lib/dados', () => ({ movimentos: h.movimentos, catalogo: h.catalogo, vendas: h.vendas }))
vi.mock('../components/LeitorCodigo', () => ({ LeitorCodigo: () => null }))
vi.mock('../components/ProdutoForm', () => ({ ProdutoForm: () => null }))
vi.mock('../components/FilaNFCe', () => ({
  FilaNFCe: () => null,
  NFCE_STATUS: {
    pendente: { rotulo: 'Nota pendente', classe: 'bg-amber-100 text-amber-800 ring-amber-200' },
    emitida: { rotulo: 'Nota emitida', classe: 'bg-emerald-100 text-marca-escura ring-emerald-200' },
    cancelada: { rotulo: 'Nota cancelada', classe: 'bg-slate-100 text-slate-600 ring-slate-200' },
    erro: { rotulo: 'Nota com erro', classe: 'bg-red-100 text-red-800 ring-red-200' },
    resolvida: { rotulo: 'Nota resolvida', classe: 'bg-slate-100 text-slate-600 ring-slate-200' },
  },
}))
vi.mock('../lib/emissao', () => ({
  emitirVendasPendentes: (...args: unknown[]) => h.emissao.emitirVendasPendentes(...args),
  cancelarNFCeDaVenda: (...args: unknown[]) => h.emissao.cancelarNFCeDaVenda(...args),
}))
vi.mock('../lib/nfce', () => ({
  criarEmissorNFCe: () => h.nfce.criarEmissorNFCe(),
}))
vi.mock('../lib/recursos', () => ({
  get FISCAL_ATIVO() {
    return h.recursos.fiscalAtivo
  },
  WHATSAPP_ATIVO: false,
}))

afterEach(cleanup)

const produto = (extra: Partial<Produto> = {}): Produto => ({
  id: 'p1',
  codigo_interno: 'P001',
  nome: 'Glifosato',
  categoria_id: null,
  unidade: 'L',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: 10,
  custo_ultimo: null,
  ncm: null,
  cfop: null,
  cst_csosn: null,
  origem: null,
  unidade_tributavel: null,
  cest: null,
  classificacao_fiscal_id: null,
  rastreio: 'lote',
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

const lote = (extra: Partial<Lote> = {}): Lote => ({
  lote_id: 'lt1',
  produto_id: 'p1',
  lote: 'L001',
  validade: '2027-06-10',
  saldo: 10,
  ultima_movimentacao: null,
  ...extra,
})

const caixa = (extra: Partial<Caixa> = {}): Caixa => ({
  id: 'c1',
  loja_id: 'l1',
  numero: 2,
  nome: 'Caixa 2',
  ativo: true,
  dispositivo_em: null,
  ...extra,
})

const venda = (extra: Partial<Venda> = {}): Venda => ({
  id: 'v1',
  caixa_id: 'c1',
  numero: 123,
  ocorrido_em: '2026-12-12T10:00:00',
  operador_nome: 'Ana',
  subtotal: 100.5,
  desconto: 0,
  total: 100.5,
  troco: 2.5,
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

const sessao = (extra: Partial<Sessao> = {}): Sessao => ({
  id: 's1',
  caixa_id: 'c1',
  operador_nome: 'Ana',
  aberta_em: '2026-12-12T08:00:00',
  fechada_em: '2026-12-12T18:00:00',
  valor_abertura: 100,
  fechamento: null,
  ...extra,
})

const itemVenda = (extra: Partial<ItemVenda> = {}): ItemVenda => ({
  id: 'i1',
  ordem: 1,
  descricao: 'Glifosato 1 L',
  quantidade: 2,
  unidade: 'L',
  preco_unitario: 50.25,
  desconto: 0,
  total: 100.5,
  custo_unitario: null,
  ...extra,
})

const pagamentoVenda = (extra: Partial<PagamentoVenda> = {}): PagamentoVenda => ({ forma: '01', valor: 100.5, ...extra })

const renderMovimentar = (rota = '/movimentar') =>
  render(
    <MemoryRouter initialEntries={[rota]}>
      <Routes>
        <Route path="*" element={<Movimentar />} />
      </Routes>
    </MemoryRouter>,
  )

const abrirProduto = async () => {
  await screen.findByRole('button', { name: 'Trocar produto' })
}

beforeEach(() => {
  h.ativa.empresa = { empresa_id: 'e1', nome: 'Empresa', config: { dias_alerta: 30 } }
  h.ativa.loja = { id: 'l1', nome: 'Loja Centro' }
  h.ativa.lojas = [{ id: 'l1', nome: 'Loja Centro' }]
  h.ativa.pode = { movimentar: true, gravavel: true, cancelarVenda: true }

  h.dados.produtos = []
  h.dados.lotesPorProduto = new Map()
  h.dados.produtoPorId = new Map()
  h.dados.carregando = false
  h.dados.versao = 0
  h.dados.recarregar.mockReset()
  h.dados.recarregar.mockResolvedValue(null)

  h.toast.sucesso.mockReset()
  h.toast.erro.mockReset()

  h.movimentos.registrarEntrada.mockReset()
  h.movimentos.registrarEntrada.mockResolvedValue(1)
  h.movimentos.registrarSaida.mockReset()
  h.movimentos.registrarSaida.mockResolvedValue(1)
  h.movimentos.registrarAjuste.mockReset()
  h.movimentos.registrarAjuste.mockResolvedValue(1)
  h.movimentos.registrarTransferencia.mockReset()
  h.movimentos.registrarTransferencia.mockResolvedValue(undefined)

  h.catalogo.criarLote.mockReset()
  h.catalogo.criarLote.mockResolvedValue('lt-novo')

  h.vendas.listarCaixas.mockReset()
  h.vendas.listarCaixas.mockResolvedValue([])
  h.vendas.listarVendas.mockReset()
  h.vendas.listarVendas.mockResolvedValue([])
  h.vendas.listarSessoes.mockReset()
  h.vendas.listarSessoes.mockResolvedValue([])
  h.vendas.pagamentosDasVendas.mockReset()
  h.vendas.pagamentosDasVendas.mockResolvedValue([])
  h.vendas.detalheDaVenda.mockReset()
  h.vendas.detalheDaVenda.mockResolvedValue({ itens: [], pagamentos: [] })
  h.vendas.cancelarVenda.mockReset()
  h.vendas.cancelarVenda.mockResolvedValue(undefined)

  h.emissao.emitirVendasPendentes.mockReset()
  h.emissao.emitirVendasPendentes.mockResolvedValue([])
  h.emissao.cancelarNFCeDaVenda.mockReset()
  h.emissao.cancelarNFCeDaVenda.mockResolvedValue(undefined)

  h.nfce.criarEmissorNFCe.mockReset()
  h.nfce.criarEmissorNFCe.mockReturnValue({ configurado: true })

  h.recursos.fiscalAtivo = false

  localStorage.clear()
  Object.defineProperty(window, 'scrollTo', { configurable: true, writable: true, value: vi.fn() })
})

describe('Movimentar', () => {
  it('bloqueia o lançamento sem permissão e diferencia assinatura vencida', () => {
    h.ativa.pode = { movimentar: false, gravavel: true }
    const { unmount } = renderMovimentar()
    expect(screen.getByRole('heading', { name: 'Movimentar estoque' })).toBeTruthy()
    expect(screen.getByText(/Seu acesso permite consultar o estoque, mas não lançar entradas e saídas/)).toBeTruthy()

    unmount()
    h.ativa.pode = { movimentar: false, gravavel: false }
    renderMovimentar()
    expect(screen.getByText(/A assinatura está vencida: o sistema está somente para consulta/)).toBeTruthy()
  })

  it('lista produtos ativos, busca por nome e seleciona para saída', async () => {
    const p1 = produto()
    const p2 = produto({ id: 'p2', codigo_interno: 'P002', nome: 'Semente', unidade: 'kg' })
    const inativo = produto({ id: 'p3', nome: 'Produto antigo', ativo: false })
    h.dados.produtos = [p1, p2, inativo]
    h.dados.lotesPorProduto = new Map([['p1', [lote()]]])
    renderMovimentar()

    expect(screen.getByRole('heading', { name: 'Movimentar estoque' })).toBeTruthy()
    expect(screen.getByText('Glifosato')).toBeTruthy()
    expect(screen.getByText('Semente')).toBeTruthy()
    expect(screen.queryByText('Produto antigo')).toBeNull()

    const busca = screen.getByLabelText('Buscar produto')
    fireEvent.change(busca, { target: { value: 'nao existe' } })
    expect(screen.getByText('Nenhum produto encontrado.')).toBeTruthy()

    fireEvent.change(busca, { target: { value: 'glifo' } })
    fireEvent.click(screen.getByRole('button', { name: /Glifosato/ }))
    await abrirProduto()

    expect(screen.getByText('Saldo:')).toBeTruthy()
    expect(screen.getAllByText('10 L').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Lote (o que vence primeiro aparece primeiro)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Trocar produto' }))
    expect(screen.getByLabelText('Buscar produto')).toBeTruthy()
  })

  it('respeita ?tipo e ?produto, alterna abas e mostra transferência só com outra loja', async () => {
    h.ativa.lojas = [
      { id: 'l1', nome: 'Loja Centro' },
      { id: 'l2', nome: 'Loja Sul' },
    ]
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote()]]])
    renderMovimentar('/movimentar?tipo=entrada&produto=p1')

    await abrirProduto()
    expect(screen.getByText(/registre a movimentação em Loja Centro/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /Transferir/ })).toBeTruthy()
    expect(screen.getByText('Lote e validade')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Saída' }))
    expect(await screen.findByText('Lote (o que vence primeiro aparece primeiro)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Transferir/ }))
    expect(await screen.findByLabelText('Loja de destino')).toBeTruthy()
    expect(screen.getByText('Loja Sul')).toBeTruthy()
  })

  it('registra entrada em lote existente com custo, documento e observação', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote()]]])
    renderMovimentar('/movimentar?tipo=entrada&produto=p1')
    await abrirProduto()

    expect(screen.getByText('Lote L001')).toBeTruthy()
    expect(screen.getByText('Validade jun./27')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: /Lote L001/ }))
    fireEvent.change(screen.getByLabelText('Quantidade recebida'), { target: { value: '2,5' } })
    fireEvent.change(screen.getByLabelText('Custo unitário (R$)'), { target: { value: '3,20' } })
    fireEvent.change(screen.getByLabelText('Nota fiscal / documento'), { target: { value: 'NF 10' } })
    fireEvent.change(screen.getByLabelText('Observação'), { target: { value: 'Recebido do fornecedor' } })

    fireEvent.click(screen.getByRole('button', { name: /Registrar entrada/ }))
    await waitFor(() => expect(h.movimentos.registrarEntrada).toHaveBeenCalledTimes(1))
    expect(h.movimentos.registrarEntrada).toHaveBeenCalledWith(
      'l1',
      {
        produtoId: 'p1',
        lote: 'L001',
        validade: '2027-06-10',
        quantidade: 2.5,
        custo: 3.2,
        documento: 'NF 10',
        observacao: 'Recebido do fornecedor',
      },
      expect.any(String),
    )

    expect(await screen.findByText(/Entrada registrada: \+2,5 L de Glifosato \(lote L001\)\./)).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalledWith(expect.stringContaining('Entrada registrada'))
    expect(h.dados.recarregar).toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'Ver Glifosato' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('link', { name: 'Ver Glifosato' })).toBeNull()
    expect(screen.getByLabelText('Buscar produto')).toBeTruthy()
  })

  it('valida quantidade e custo e registra entrada em lote novo', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    renderMovimentar('/movimentar?tipo=entrada&produto=p1')
    await abrirProduto()

    const formulario = screen.getByLabelText('Quantidade recebida').closest('form')!
    fireEvent.submit(formulario)
    expect(screen.getByText('Informe a quantidade recebida.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Quantidade recebida'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Custo unitário (R$)'), { target: { value: 'abc' } })
    fireEvent.submit(formulario)
    expect(screen.getByText('Custo unitário inválido.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Custo unitário (R$)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: /Novo lote/ }))
    fireEvent.change(screen.getByLabelText('Número do lote'), { target: { value: ' lote x ' } })
    fireEvent.change(screen.getByLabelText('Validade'), { target: { value: '2027-03-01' } })
    expect(screen.getByText(/Validade:/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Registrar entrada de 3 L/ }))
    await waitFor(() => expect(h.movimentos.registrarEntrada).toHaveBeenCalled())
    expect(h.movimentos.registrarEntrada).toHaveBeenCalledWith(
      'l1',
      {
        produtoId: 'p1',
        lote: 'LOTE X',
        validade: '2027-03-01',
        quantidade: 3,
        custo: null,
        documento: '',
        observacao: '',
      },
      expect.any(String),
    )
    expect(await screen.findByText(/Entrada registrada: \+3 L de Glifosato \(lote LOTE X\)\./)).toBeTruthy()
  })

  it('registra entrada sem controle de lote e devolve erro do servidor', async () => {
    const p1 = produto({ rastreio: 'nenhum', unidade: 'un' })
    h.dados.produtos = [p1]
    h.dados.produtoPorId = new Map([['p1', p1]])
    h.dados.lotesPorProduto = new Map([['p1', [lote({ lote: '', validade: null, saldo: 4 })]]])
    h.movimentos.registrarEntrada.mockRejectedValue(new Error('Fornecedor bloqueado'))
    renderMovimentar('/movimentar?tipo=entrada&produto=p1')
    await abrirProduto()

    expect(screen.getByText(/Este produto não controla lote\/validade/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantidade recebida'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: /Registrar entrada de 4 un/ }))

    expect(await screen.findByText('Fornecedor bloqueado')).toBeTruthy()
    expect(h.movimentos.registrarEntrada).toHaveBeenCalledWith(
      'l1',
      expect.objectContaining({ lote: '', validade: null, quantidade: 4 }),
      expect.any(String),
    )
    expect(h.toast.sucesso).not.toHaveBeenCalled()
  })

  it('avisa produto sem estoque na saída', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote({ saldo: 0 })]]])
    renderMovimentar('/movimentar?tipo=saida&produto=p1')
    await abrirProduto()

    expect(screen.getByText('Produto sem estoque.')).toBeTruthy()
    expect(screen.getByText(/Não há saldo disponível para saída/)).toBeTruthy()
  })

  it('saída prefere lote válido, aceita retirar tudo e registra a baixa', async () => {
    const vencido = lote({ lote_id: 'ltOld', lote: 'L000', validade: '2020-01-01', saldo: 2 })
    const valido = lote({ lote_id: 'ltNew', lote: 'L010', validade: '2027-06-10', saldo: 10 })
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [vencido, valido]]])
    renderMovimentar('/movimentar?tipo=saida&produto=p1')
    await abrirProduto()

    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(radios).toHaveLength(2)
    expect(radios[1].checked).toBe(true)

    fireEvent.click(screen.getByRole('radio', { name: /Lote L000/ }))
    expect(screen.getByText(/Use a saída apenas para descarte\/devolução/)).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: /Lote L010/ }))
    expect(radios[1].checked).toBe(true)

    fireEvent.change(screen.getByLabelText('Quantidade a retirar'), { target: { value: '20' } })
    expect(screen.getByText('Maior que o saldo do lote (10 L).')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Dar baixa de 20 L/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Retirar tudo (10 L)' }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Dar baixa de 10 L/ })).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Uso próprio' }))
    expect((screen.getByLabelText('Observação') as HTMLInputElement).value).toBe('Uso próprio')
    fireEvent.click(screen.getByRole('button', { name: 'Uso próprio' }))
    expect((screen.getByLabelText('Observação') as HTMLInputElement).value).toBe('')

    fireEvent.change(screen.getByLabelText('Observação'), { target: { value: 'Consumo interno' } })
    fireEvent.change(screen.getByLabelText('Pedido / NF / romaneio'), { target: { value: 'Pedido 55' } })
    fireEvent.click(screen.getByRole('button', { name: /Dar baixa de 10 L/ }))

    await waitFor(() => expect(h.movimentos.registrarSaida).toHaveBeenCalled())
    expect(h.movimentos.registrarSaida).toHaveBeenCalledWith(
      'e1',
      'l1',
      { loteId: 'ltNew', quantidade: 10, documento: 'Pedido 55', observacao: 'Consumo interno' },
      expect.any(String),
    )
    expect(await screen.findByText(/Saída registrada: −10 L de Glifosato\. Saldo do lote: 0 L\./)).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalled()
  })

  it('mostra aviso de lote vencido e erro ao registrar saída', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote({ validade: '2020-01-01', saldo: 5 })]]])
    h.movimentos.registrarSaida.mockRejectedValue(new Error('Lote bloqueado pela fiscalização'))
    renderMovimentar('/movimentar?tipo=saida&produto=p1')
    await abrirProduto()

    expect(screen.getByText(/Use a saída apenas para descarte\/devolução/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Quantidade a retirar'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Observação'), { target: { value: 'Descarte' } })
    fireEvent.click(screen.getByRole('button', { name: /Dar baixa de 1 L/ }))

    expect(await screen.findByText('Lote bloqueado pela fiscalização')).toBeTruthy()
    expect(h.movimentos.registrarSaida).toHaveBeenCalledWith(
      'e1',
      'l1',
      expect.objectContaining({ quantidade: 1, observacao: 'Descarte' }),
      expect.any(String),
    )
  })

  it('ajuste valida saldo contado e motivo, calcula a diferença e registra', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote(), lote({ lote_id: 'lt2', lote: 'L002', validade: '2027-07-10', saldo: 5 })]]])
    renderMovimentar('/movimentar?tipo=ajuste&produto=p1')
    await abrirProduto()

    const seletorLote = screen.getByLabelText('Lote') as HTMLSelectElement
    fireEvent.change(seletorLote, { target: { value: 'lt2' } })
    fireEvent.change(seletorLote, { target: { value: 'lt1' } })

    const formulario = screen.getByLabelText('Saldo contado fisicamente').closest('form')!
    fireEvent.submit(formulario)
    expect(screen.getByText('Informe o saldo contado.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Saldo contado fisicamente'), { target: { value: '8' } })
    expect(screen.getByLabelText('Saldo contado fisicamente').closest('form')?.textContent).toMatch(
      /Sistema: 10 L · Contado: 8 L · Ajuste: −2 L/,
    )

    fireEvent.change(screen.getByLabelText('Motivo *'), { target: { value: 'ab' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ajuste' }))
    expect(screen.getByText('Informe o motivo do ajuste.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Motivo *'), { target: { value: 'Inventário mensal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar ajuste' }))

    await waitFor(() => expect(h.movimentos.registrarAjuste).toHaveBeenCalled())
    expect(h.movimentos.registrarAjuste).toHaveBeenCalledWith(
      'e1',
      'l1',
      { loteId: 'lt1', quantidade: -2, observacao: 'Inventário mensal' },
      expect.any(String),
    )
    expect(await screen.findByText(/Ajuste registrado: −2 L em Glifosato\./)).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalledWith('Ajuste registrado: −2 L em Glifosato.')
  })

  it('ajuste bloqueia contagem igual, aceita zero e avisa produto sem lotes', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote()]]])
    const { unmount } = renderMovimentar('/movimentar?tipo=ajuste&produto=p1')
    await abrirProduto()

    fireEvent.change(screen.getByLabelText('Saldo contado fisicamente'), { target: { value: '10' } })
    const botao = screen.getByRole('button', { name: 'Registrar ajuste' }) as HTMLButtonElement
    expect(botao.disabled).toBe(true)
    fireEvent.submit(screen.getByLabelText('Saldo contado fisicamente').closest('form')!)
    expect(screen.getByText('O saldo contado é igual ao do sistema. Nada a ajustar.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Saldo contado fisicamente'), { target: { value: '0' } })
    expect((screen.getByRole('button', { name: 'Registrar ajuste' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByLabelText('Saldo contado fisicamente').closest('form')?.textContent).toMatch(/Ajuste: −10 L/)

    unmount()
    h.dados.lotesPorProduto = new Map()
    renderMovimentar('/movimentar?tipo=ajuste&produto=p1')
    await abrirProduto()
    expect(screen.getByText(/Este produto ainda não tem lotes\. Use/)).toBeTruthy()
  })

  it('transferência valida, calcula e registra entre lojas', async () => {
    h.ativa.lojas = [
      { id: 'l1', nome: 'Loja Centro' },
      { id: 'l2', nome: 'Loja Sul' },
      { id: 'l3', nome: 'Loja Nova' },
    ]
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote(), lote({ lote_id: 'lt2', lote: 'L002', validade: '2027-07-10', saldo: 4 })]]])
    renderMovimentar('/movimentar?tipo=transferencia&produto=p1')
    await abrirProduto()

    fireEvent.click(screen.getByRole('radio', { name: /Lote L002/ }))
    fireEvent.click(screen.getByRole('radio', { name: /Lote L001/ }))

    const formulario = screen.getByLabelText('Quantidade a transferir').closest('form')!
    fireEvent.submit(formulario)
    expect(screen.getByText('Informe a quantidade.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Quantidade a transferir'), { target: { value: '20' } })
    expect(screen.getByText('Maior que o saldo disponível (10 L).')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Transferir entre lojas' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(screen.getByLabelText('Quantidade a transferir'), { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Motivo / documento *'), { target: { value: 'ab' } })
    fireEvent.click(screen.getByRole('button', { name: 'Transferir entre lojas' }))
    expect(screen.getByText('Informe o motivo da transferência.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Loja de destino'), { target: { value: 'l3' } })
    fireEvent.change(screen.getByLabelText('Motivo / documento *'), { target: { value: 'Abastecer a filial' } })
    fireEvent.click(screen.getByRole('button', { name: 'Transferir entre lojas' }))

    await waitFor(() => expect(h.movimentos.registrarTransferencia).toHaveBeenCalled())
    expect(h.movimentos.registrarTransferencia).toHaveBeenCalledWith(
      'e1',
      'l1',
      { destinoLojaId: 'l3', loteId: 'lt1', quantidade: 3, motivo: 'Abastecer a filial' },
      expect.any(String),
    )
    expect(await screen.findByText(/Transferência de −3 L de Glifosato para Loja Nova registrada\./)).toBeTruthy()
  })

  it('transferência avisa quando não há outra loja ou saldo', async () => {
    h.dados.produtos = [produto()]
    h.dados.produtoPorId = new Map([['p1', produto()]])
    h.dados.lotesPorProduto = new Map([['p1', [lote()]]])
    const { unmount } = renderMovimentar('/movimentar?tipo=transferencia&produto=p1')
    await abrirProduto()
    expect(screen.getByText('Não há outra loja ativa disponível para receber esta transferência.')).toBeTruthy()

    unmount()
    h.ativa.lojas = [
      { id: 'l1', nome: 'Loja Centro' },
      { id: 'l2', nome: 'Loja Sul' },
    ]
    h.dados.lotesPorProduto = new Map([['p1', [lote({ saldo: 0 })]]])
    renderMovimentar('/movimentar?tipo=transferencia&produto=p1')
    await abrirProduto()
    expect(screen.getByText('Este produto não tem saldo na loja de origem para transferir.')).toBeTruthy()
  })
})

describe('Inventario', () => {
  const renderInventario = () => render(<Inventario />)
  const linhas = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLElement>('[data-inventario]'))
  const chaveLocal = 'galpao-inventario-e1-l1'

  const produtoComLotes = () => {
    const p1 = produto()
    const p2 = produto({ id: 'p2', codigo_interno: 'P002', nome: 'Semente', unidade: 'kg' })
    h.dados.produtos = [p1, p2]
    h.dados.lotesPorProduto = new Map([['p1', [lote(), lote({ lote_id: 'lt2', lote: 'L002', validade: '2027-01-10' })]]])
  }

  it('mostra carregando e estado vazio sem produtos', async () => {
    h.dados.carregando = true
    const { unmount } = renderInventario()
    expect(screen.getByText('Carregando...')).toBeTruthy()

    unmount()
    h.dados.carregando = false
    renderInventario()
    expect(screen.getByText('Nenhum produto para contar')).toBeTruthy()
    expect(screen.getByText('0 de 0 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Limpar contagem/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Revisar/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('mostra apenas produtos ativos com controle de estoque e filtra por nome, lote e validade', () => {
    const p1 = produto()
    const p2 = produto({ id: 'p2', nome: 'Semente', unidade: 'kg' })
    const inativo = produto({ id: 'p3', nome: 'Inativo', ativo: false })
    const servico = produto({ id: 'p4', nome: 'Serviço', controla_estoque: false })
    h.dados.produtos = [p1, p2, inativo, servico]
    h.dados.lotesPorProduto = new Map([
      ['p1', [lote(), lote({ lote_id: 'lt2', lote: 'L002', validade: '2027-01-10' })]],
      ['p3', [lote({ lote_id: 'lt3', produto_id: 'p3' })]],
    ])
    const { container } = renderInventario()
    expect(linhas(container)).toHaveLength(3)
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()
    expect(container.querySelector('[data-inventario="p3:lt3"]')).toBeNull()
    expect(container.querySelector('[data-inventario="p4:novo"]')).toBeNull()

    const busca = screen.getByLabelText('Buscar no inventário')
    fireEvent.change(busca, { target: { value: 'L002' } })
    expect(linhas(container)).toHaveLength(1)
    expect(linhas(container)[0].dataset.lote).toBe('L002')

    fireEvent.change(busca, { target: { value: 'semente' } })
    expect(linhas(container)).toHaveLength(1)
    expect(linhas(container)[0].dataset.produto).toBe('Semente')

    fireEvent.change(busca, { target: { value: 'jan./27' } })
    expect(linhas(container)).toHaveLength(1)
    expect(linhas(container)[0].dataset.lote).toBe('L002')

    fireEvent.change(busca, { target: { value: 'inexistente' } })
    expect(screen.getByText('Nenhum produto para contar')).toBeTruthy()
  })

  it('conta, revisa, gera ajuste no lote contado e limpa o rascunho', async () => {
    produtoComLotes()
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '8' } })
    expect(screen.getByText('1 de 3 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Limpar contagem/ }) as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    expect(screen.getAllByText('Sistema').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: 'Gerar 1 ajuste(s)' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Gerar 1 ajuste(s)' }))
    await waitFor(() => expect(h.movimentos.registrarAjuste).toHaveBeenCalledTimes(1))
    expect(h.catalogo.criarLote).not.toHaveBeenCalled()
    expect(h.movimentos.registrarAjuste).toHaveBeenCalledWith(
      'e1',
      'l1',
      {
        loteId: 'lt1',
        quantidade: -2,
        observacao: expect.stringMatching(/^Inventário \d{4}-\d{2}-\d{2} — lote L001$/),
      },
      expect.any(String),
    )

    expect(await screen.findByText('Inventário finalizado')).toBeTruthy()
    expect(screen.getByText(/Glifosato \(lote L001\): -2 L/)).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalledWith('1 ajuste(s) de inventário lançado(s).')
    expect(h.dados.recarregar).toHaveBeenCalledWith('estoque')
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByLabelText('Contagem de Glifosato lote L001') as HTMLInputElement).value).toBe('')
  })

  it('finaliza sem diferenças e preserva a revisão', async () => {
    produtoComLotes()
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '10' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    expect(screen.getByText('Nenhuma diferença entre a contagem e o sistema.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Gerar 0 ajuste(s)' }))
    expect(await screen.findByText('Nenhuma diferença encontrada. O estoque do sistema já confere com a contagem.')).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalledWith('Inventário conferido sem diferenças.')
    expect(h.movimentos.registrarAjuste).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Voltar a contar' })).toBeTruthy()
  })

  it('exige lote para saldo inicial e cria o lote ao gerar ajuste', async () => {
    h.dados.produtos = [produto({ id: 'p2', codigo_interno: 'P002', nome: 'Semente', unidade: 'kg' })]
    h.dados.lotesPorProduto = new Map()
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Semente'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Gerar 1 ajuste(s)' }))
    expect(screen.getByText('Informe o número do lote de Semente para lançar o saldo inicial.')).toBeTruthy()
    expect(h.catalogo.criarLote).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Lote de Semente'), { target: { value: 'L2' } })
    fireEvent.click(screen.getByRole('button', { name: '+6 meses' }))
    expect((screen.getByLabelText('Validade de Semente') as HTMLInputElement).value).not.toBe('')
    fireEvent.change(screen.getByLabelText('Validade de Semente'), { target: { value: '2027-05-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Gerar 1 ajuste(s)' }))

    await waitFor(() => expect(h.catalogo.criarLote).toHaveBeenCalledWith('e1', 'p2', 'L2', '2027-05-01'))
    expect(h.movimentos.registrarAjuste).toHaveBeenCalledWith(
      'e1',
      'l1',
      expect.objectContaining({ loteId: 'lt-novo', quantidade: 4, observacao: expect.stringMatching(/^Inventário /) }),
      expect.any(String),
    )
    expect(await screen.findByText('Semente: +4 kg')).toBeTruthy()
    expect(h.toast.sucesso).toHaveBeenCalledWith('1 ajuste(s) de inventário lançado(s).')
  })

  it('em falha no meio, mantém as contagens não lançadas e mostra o que já foi aplicado', async () => {
    h.dados.produtos = [produto()]
    h.dados.lotesPorProduto = new Map([
      ['p1', [lote(), lote({ lote_id: 'lt2', lote: 'L002', validade: '2027-01-10', saldo: 5 })]],
    ])
    h.movimentos.registrarAjuste
      .mockResolvedValueOnce(1)
      .mockRejectedValueOnce(new Error('Falha no segundo ajuste'))
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '8' } })
    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L002'), { target: { value: '6' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 2 contagem/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Gerar 2 ajuste(s)' }))

    expect(await screen.findByText('Falha no segundo ajuste')).toBeTruthy()
    expect(screen.getByText(/Glifosato \(lote L002\): \+1 L/)).toBeTruthy()
    expect(h.movimentos.registrarAjuste).toHaveBeenCalledTimes(2)
    expect(h.dados.recarregar).toHaveBeenCalledWith('estoque')
    expect(screen.getByText('1 de 2 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByLabelText('Contagem de Glifosato lote L001') as HTMLInputElement).value).toBe('8')
    expect((screen.getByLabelText('Contagem de Glifosato lote L002') as HTMLInputElement).value).toBe('')
  })

  it('persiste o rascunho, recarrega ao abrir e troca de loja descarta a contagem', async () => {
    produtoComLotes()
    const { unmount } = renderInventario()
    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '7' } })
    await waitFor(() => expect(localStorage.getItem(chaveLocal)).toContain('"p1:lt1":"7"'))

    unmount()
    const segundoRender = renderInventario()
    expect((screen.getByLabelText('Contagem de Glifosato lote L001') as HTMLInputElement).value).toBe('7')
    expect(screen.getByText('1 de 3 lote(s) contado(s)')).toBeTruthy()

    h.ativa.loja = { id: 'l2', nome: 'Loja Sul' }
    segundoRender.rerender(<Inventario />)
    await waitFor(() => expect((screen.getByLabelText('Contagem de Glifosato lote L001') as HTMLInputElement).value).toBe(''))
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()
    expect(localStorage.getItem('galpao-inventario-e1-l1')).toContain('"p1:lt1":"7"')
    expect(localStorage.getItem('galpao-inventario-e1-l2')).toBeNull()
  })

  it('ignora rascunho corrompido e contagem inválida', () => {
    produtoComLotes()
    localStorage.setItem(chaveLocal, '{ isso não é json')
    renderInventario()
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()

    const contagem = screen.getByLabelText('Contagem de Glifosato lote L001')
    fireEvent.change(contagem, { target: { value: 'abc' } })
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Revisar/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(contagem, { target: { value: '-1' } })
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()

    fireEvent.change(contagem, { target: { value: '0' } })
    expect(screen.getByText('1 de 3 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByRole('button', { name: /Revisar 1 contagem/ }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('pagina listas grandes e volta para a primeira página ao buscar', () => {
    h.dados.produtos = [produto()]
    h.dados.lotesPorProduto = new Map([
      [
        'p1',
        Array.from({ length: 101 }, (_, i) => lote({ lote_id: `lt${i}`, lote: `L${String(i).padStart(3, '0')}`, validade: '2027-01-01' })),
      ],
    ])
    const { container } = renderInventario()

    expect(linhas(container)).toHaveLength(100)
    expect(screen.getByText('1–100 de 101 lotes')).toBeTruthy()
    expect(screen.getByText('Página 1 de 2')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Página anterior' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(linhas(container)).toHaveLength(1)
    expect(container.querySelector('[data-inventario="p1:lt100"]')).toBeTruthy()
    expect(screen.getByText('101–101 de 101 lotes')).toBeTruthy()
    expect(screen.getByText('Página 2 de 2')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Buscar no inventário'), { target: { value: 'L' } })
    expect(screen.getByText('Página 1 de 2')).toBeTruthy()
    expect(linhas(container)).toHaveLength(100)
  })

  it('desabilita gerar ajuste sem permissão de movimentar', () => {
    h.ativa.pode = { movimentar: false, gravavel: true, cancelarVenda: false }
    produtoComLotes()
    renderInventario()

    expect(screen.getByText('Seu acesso não permite lançar ajustes de inventário.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    expect((screen.getByRole('button', { name: 'Gerar 1 ajuste(s)' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('limpa e volta a contar depois da revisão', () => {
    produtoComLotes()
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Voltar a contar' }))
    expect(screen.queryByRole('button', { name: 'Voltar a contar' })).toBeNull()
    expect(screen.getByRole('button', { name: /Revisar 1 contagem/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Limpar contagem/ }))
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()
    expect((screen.getByLabelText('Contagem de Glifosato lote L001') as HTMLInputElement).value).toBe('')
  })

  it('recusa finalizar quando a contagem é apagada durante a revisão', () => {
    produtoComLotes()
    renderInventario()

    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '8' } })
    fireEvent.click(screen.getByRole('button', { name: /Revisar 1 contagem/ }))
    fireEvent.change(screen.getByLabelText('Contagem de Glifosato lote L001'), { target: { value: '' } })
    expect(screen.getByText('0 de 3 lote(s) contado(s)')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Gerar 0 ajuste(s)' }))
    expect(screen.getByText('Informe a contagem de pelo menos um lote antes de finalizar.')).toBeTruthy()
    expect(h.movimentos.registrarAjuste).not.toHaveBeenCalled()
  })
})

describe('Vendas', () => {
  const caixasPadrao = () => [caixa(), caixa({ id: 'c2', numero: 1, nome: 'Caixa 1' })]

  const vendasPadrao = () => [
    venda(),
    venda({
      id: 'v2',
      caixa_id: 'c2',
      numero: 7,
      total: 20,
      troco: 0,
      status: 'cancelada',
      cancelada_em: '2026-12-12T11:00:00',
      cancelada_por_nome: 'Bia',
      motivo_cancelamento: 'Desistiu da compra',
    }),
    venda({ id: 'v3', caixa_id: 'c2', numero: 5, total: 50.25, troco: 0, ocorrido_em: '2026-12-12T09:30:00' }),
  ]

  const renderVendas = async () => {
    const utils = render(<Vendas />)
    await waitFor(() => expect(screen.queryByText('Carregando...')).toBeNull())
    return utils
  }

  it('mostra carregando, estado vazio e consulta a API com os filtros', async () => {
    h.vendas.listarVendas.mockReturnValueOnce(new Promise(() => {}))
    h.vendas.listarSessoes.mockReturnValueOnce(new Promise(() => {}))
    const { unmount } = render(<Vendas />)
    expect(screen.getByText('Carregando...')).toBeTruthy()
    unmount()

    const { container } = await renderVendas()
    expect(screen.getByText('Nenhuma venda no período')).toBeTruthy()
    expect(container.querySelectorAll('[data-venda]')).toHaveLength(0)
    expect(h.vendas.listarCaixas).toHaveBeenCalledWith('e1', 'l1')
    expect(h.vendas.listarVendas).toHaveBeenCalledWith(
      'e1',
      'l1',
      expect.objectContaining({ desde: expect.any(String), ate: expect.any(String) }),
    )
    expect(h.vendas.listarSessoes).toHaveBeenCalled()
    expect(h.vendas.pagamentosDasVendas).toHaveBeenCalledWith([])
  })

  it('oferece abrir o caixa nos vazios quando quem vê pode vender', async () => {
    h.ativa.pode = { ...h.ativa.pode, vender: true }
    h.vendas.listarCaixas.mockResolvedValue([])
    render(<MemoryRouter><Vendas /></MemoryRouter>)
    await waitFor(() => expect(screen.queryByText('Carregando...')).toBeNull())
    expect(screen.getByRole('link', { name: 'Abrir o caixa' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Caixas' }))
    expect(screen.getByRole('link', { name: 'Abrir o caixa' })).toBeTruthy()
  })

  it('calcula KPIs, lista vendas e resume as formas de pagamento', async () => {
    h.vendas.listarCaixas.mockResolvedValue(caixasPadrao())
    h.vendas.listarVendas.mockResolvedValue(vendasPadrao())
    h.vendas.pagamentosDasVendas.mockResolvedValue([
      { venda_id: 'v1', forma: '01', valor: 103 },
      { venda_id: 'v3', forma: '17', valor: 50.25 },
    ])
    const { container } = await renderVendas()

    expect(screen.getByText('R$ 150,75')).toBeTruthy()
    expect(screen.getByText('R$ 75,38')).toBeTruthy()
    expect(screen.getByText('Ticket médio')).toBeTruthy()
    expect(container.querySelectorAll('[data-venda]')).toHaveLength(3)
    expect(screen.getByText(/02-000123/)).toBeTruthy()
    expect(screen.getByText(/cancelada por Bia/)).toBeTruthy()
    expect(container.querySelector('[data-venda="01-000007"]')?.textContent).toContain('cancelada por Bia')

    const porForma = container.querySelector('[data-por-forma]')!
    expect(porForma.textContent).toMatch(/Dinheiro:\s*R\$\s*100,50/)
    expect(porForma.textContent).toMatch(/Pix:\s*R\$\s*50,25/)
    expect(h.vendas.pagamentosDasVendas).toHaveBeenCalledWith(['v1', 'v3'])
  })

  it('filtra por caixa e recalcula os totais', async () => {
    h.vendas.listarCaixas.mockResolvedValue(caixasPadrao())
    h.vendas.listarVendas.mockResolvedValue(vendasPadrao())
    h.vendas.pagamentosDasVendas.mockResolvedValue([{ venda_id: 'v3', forma: '17', valor: 50.25 }])
    const { container } = await renderVendas()

    const seletor = screen.getByLabelText('Caixa') as HTMLSelectElement
    expect(seletor.value).toBe('')
    fireEvent.change(seletor, { target: { value: 'c2' } })

    expect(container.querySelectorAll('[data-venda]')).toHaveLength(2)
    expect(container.querySelector('[data-venda="02-000123"]')).toBeNull()
    expect(container.querySelector('[data-venda="01-000007"]')).toBeTruthy()
    expect(screen.getAllByText('R$ 50,25').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelector('[data-por-forma]')?.textContent).toMatch(/Pix:/)

    fireEvent.change(seletor, { target: { value: '' } })
    expect(container.querySelectorAll('[data-venda]')).toHaveLength(3)
  })

  it('troca o período, abre datas personalizadas e recarrega a consulta', async () => {
    h.vendas.listarCaixas.mockResolvedValue(caixasPadrao())
    await renderVendas()
    expect(h.vendas.listarVendas).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Últimos 7 dias' }))
    await waitFor(() => expect(h.vendas.listarVendas).toHaveBeenCalledTimes(2))

    fireEvent.click(screen.getByRole('button', { name: 'Personalizado' }))
    expect(await screen.findByLabelText('De')).toBeTruthy()
    expect(h.vendas.listarVendas).toHaveBeenCalledTimes(2)

    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-12-01' } })
    await waitFor(() => expect(h.vendas.listarVendas).toHaveBeenCalledTimes(3))
    const ultima = h.vendas.listarVendas.mock.calls.at(-1)!
    expect(ultima[2].desde).toContain('2026-12-01')

    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-12-10' } })
    await waitFor(() => expect(h.vendas.listarVendas).toHaveBeenCalledTimes(4))
    const penultima = h.vendas.listarVendas.mock.calls.at(-2)!
    const atual = h.vendas.listarVendas.mock.calls.at(-1)!
    expect(atual[2].ate).not.toBe(penultima[2].ate)
  })

  it('mostra erro de carga mantendo a tela vazia', async () => {
    h.vendas.listarVendas.mockRejectedValue(new Error('Sem conexão com o servidor'))
    await render(<Vendas />)
    expect(await screen.findByText('Sem conexão com o servidor')).toBeTruthy()
    expect(screen.getByText('Nenhuma venda no período')).toBeTruthy()
    expect(screen.getAllByText('R$ 0,00').length).toBeGreaterThanOrEqual(1)
  })

  it('abre o detalhe da venda, mostra itens, pagamentos e troco', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([venda({ nfce_status: 'emitida' })])
    h.vendas.detalheDaVenda.mockResolvedValue({
      itens: [itemVenda()],
      pagamentos: [pagamentoVenda()],
    })
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    expect(await screen.findByRole('heading', { name: 'Venda 02-000123' })).toBeTruthy()
    expect(h.vendas.detalheDaVenda).toHaveBeenCalledWith('v1')
    expect(await screen.findByText('Glifosato 1 L')).toBeTruthy()
    expect(screen.getByText(/2 L × R\$ 50,25/)).toBeTruthy()
    expect(screen.getByText('Total')).toBeTruthy()
    expect(screen.getByText('Dinheiro')).toBeTruthy()
    expect(screen.getByText('Troco')).toBeTruthy()
    expect(screen.getByText('Cancelar venda')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('mostra erro no detalhe da venda', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([venda()])
    h.vendas.detalheDaVenda.mockRejectedValue(new Error('Falha ao abrir a venda'))
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    expect(await screen.findByText('Falha ao abrir a venda')).toBeTruthy()
  })

  it('cancela a venda com motivo e recarrega os dados', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([venda()])
    h.vendas.detalheDaVenda.mockResolvedValue({ itens: [itemVenda()], pagamentos: [pagamentoVenda()] })
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar venda' }))

    const confirmar = screen.getByRole('button', { name: /Confirmar cancelamento/ }) as HTMLButtonElement
    expect(confirmar.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento *'), { target: { value: 'Cliente desistiu' } })
    expect(confirmar.disabled).toBe(false)

    fireEvent.click(confirmar)
    await waitFor(() => expect(h.vendas.cancelarVenda).toHaveBeenCalledWith('v1', 'Cliente desistiu'))
    expect(h.toast.sucesso).toHaveBeenCalledWith('Venda 02-000123 cancelada.')
    expect(h.dados.recarregar).toHaveBeenCalled()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('mantém o modal aberto e mostra o erro ao falhar o cancelamento', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([venda()])
    h.vendas.detalheDaVenda.mockResolvedValue({ itens: [itemVenda()], pagamentos: [pagamentoVenda()] })
    h.vendas.cancelarVenda.mockRejectedValue(new Error('Venda já possui nota emitida'))
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar venda' }))
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento *'), { target: { value: 'Tentativa' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cancelamento/ }))

    expect(await screen.findByText('Venda já possui nota emitida')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(h.toast.sucesso).not.toHaveBeenCalled()
  })

  it('não oferece cancelamento sem permissão e mostra dados da venda já cancelada', async () => {
    h.ativa.pode = { movimentar: true, gravavel: true, cancelarVenda: false }
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([
      venda({
        status: 'cancelada',
        cancelada_em: '2026-12-12T12:00:00',
        cancelada_por_nome: 'Bia',
        motivo_cancelamento: 'Desistiu',
        relogio_suspeito: true,
      }),
    ])
    await renderVendas()

    expect(screen.getByText(/horário corrigido/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    expect(screen.getByText(/Cancelada em 12\/12\/2026 por Bia: Desistiu/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar venda' })).toBeNull()
  })

  it('lista sessões de caixa com sobra, falta, conferido e aberto', async () => {
    h.vendas.listarCaixas.mockResolvedValue(caixasPadrao())
    h.vendas.listarSessoes.mockResolvedValue([
      sessao({
        fechamento: { contado: { '01': 102 }, esperado: { '01': 100 }, diferenca_dinheiro: 2 },
      }),
      sessao({
        id: 's2',
        caixa_id: 'c2',
        operador_nome: 'Bia',
        fechamento: { contado: { '01': 98.5 }, esperado: { '01': 100 }, diferenca_dinheiro: -1.5 },
      }),
      sessao({ id: 's3', caixa_id: 'c1', operador_nome: 'Carla', fechamento: { contado: { '01': 100 }, esperado: { '01': 100 }, diferenca_dinheiro: 0 } }),
      sessao({ id: 's4', caixa_id: 'c2', operador_nome: 'Caio', fechada_em: null, fechamento: null }),
    ])
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: 'Caixas' }))
    expect(screen.getByText('Caixa 2 · Ana')).toBeTruthy()
    expect(screen.getByText('Caixa 1 · Bia')).toBeTruthy()
    expect(screen.getByText('Sobrou R$ 2,00')).toBeTruthy()
    expect(screen.getByText('Faltou R$ 1,50')).toBeTruthy()
    expect(screen.getByText('Caixa conferido')).toBeTruthy()
    expect(screen.getByText(/Caixa 1 · Caio/)).toBeTruthy()
    expect(screen.getByText(/· aberto/)).toBeTruthy()
  })

  it('mostra vazio quando não há sessões no período', async () => {
    h.vendas.listarCaixas.mockResolvedValue(caixasPadrao())
    await renderVendas()

    fireEvent.click(screen.getByRole('button', { name: 'Caixas' }))
    expect(screen.getByText('Nenhuma sessão de caixa no período')).toBeTruthy()
  })

  it('pagina 51 vendas e volta à primeira página ao mudar o período', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa({ numero: 1, nome: 'Caixa 1' })])
    h.vendas.listarVendas.mockResolvedValue(
      Array.from({ length: 51 }, (_, i) =>
        venda({ id: `v${i}`, numero: i + 1, total: 1, troco: 0, ocorrido_em: `2026-12-12T${String(10 + (i % 2)).padStart(2, '0')}:00:00` }),
      ),
    )
    const { container } = await renderVendas()

    expect(container.querySelectorAll('[data-venda]')).toHaveLength(50)
    expect(screen.getByText('1–50 de 51 vendas')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }))
    expect(container.querySelectorAll('[data-venda]')).toHaveLength(1)
    expect(screen.getByText('51–51 de 51 vendas')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Últimos 30 dias' }))
    await waitFor(() => expect(screen.getByText('1–50 de 51 vendas')).toBeTruthy())
  })
})

describe('Vendas com fiscal ativo', () => {
  beforeEach(() => {
    h.recursos.fiscalAtivo = true
  })

  it('mostra status da nota, emite pendentes e abre o detalhe fiscal', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([
      venda({
        nfce_status: 'emitida',
        nfce_chave: '35261212345678000199650010000001231000001234',
        nfce_qrcode: 'https://sefaz.example/qrcode',
        nfce_erro: 'Rejeição 999: teste',
        nfce_resolucao: 'Reprocessada manualmente',
      }),
    ])
    h.vendas.detalheDaVenda.mockResolvedValue({ itens: [itemVenda()], pagamentos: [pagamentoVenda()] })
    let liberar: (v: { status: string }[]) => void = () => {}
    h.emissao.emitirVendasPendentes.mockReturnValue(new Promise(resolve => { liberar = resolve }))

    await render(<Vendas />)
    await screen.findByRole('button', { name: /02-000123/ })
    expect(screen.getByText('Nota emitida')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Emitir notas pendentes' }))
    expect(screen.getByRole('button', { name: 'Emitindo...' })).toBeTruthy()
    await act(async () => liberar([{ status: 'emitida' }, { status: 'erro' }]))
    expect(await screen.findByText('1 nota(s) emitida(s), 1 com erro.')).toBeTruthy()
    expect(h.emissao.emitirVendasPendentes).toHaveBeenCalledWith('e1', 'l1')

    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    expect(screen.getByText(/Chave: 35261212345678000199650010000001231000001234/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Consultar nota (QR Code)' })).toBeTruthy()
    expect(screen.getByText('Motivo do erro')).toBeTruthy()
    expect(screen.getByText('Rejeição 999: teste')).toBeTruthy()
    expect(screen.getByText('Resolvida: Reprocessada manualmente')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))

    fireEvent.click(screen.getByRole('button', { name: 'Fila NFC-e' }))
    expect(screen.getByRole('button', { name: 'Fila NFC-e' })).toBeTruthy()
    expect(screen.queryByText('Vendido')).toBeNull()
  })

  it('sem emissor configurado não mostra o botão de emitir; erro de emissão é exibido', async () => {
    h.nfce.criarEmissorNFCe.mockReturnValue({ configurado: false })
    const { unmount } = render(<Vendas />)
    await screen.findByText('Nenhuma venda no período')
    expect(screen.queryByRole('button', { name: 'Emitir notas pendentes' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Fila NFC-e' })).toBeTruthy()
    unmount()

    h.nfce.criarEmissorNFCe.mockReturnValue({ configurado: true })
    h.emissao.emitirVendasPendentes.mockRejectedValue(new Error('Emissor indisponível'))
    render(<Vendas />)
    await screen.findByText('Nenhuma venda no período')
    fireEvent.click(screen.getByRole('button', { name: 'Emitir notas pendentes' }))
    expect(await screen.findByText('Emissor indisponível')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Emitir notas pendentes' })).toBeTruthy()
  })

  it('botão global respeita papel/assinatura e resume pendentes, erros e emissor desligado', async () => {
    // Caixa/estoquista (sem cancelarVenda) não vê o botão de gestão.
    h.ativa.pode = { movimentar: true, gravavel: true, cancelarVenda: false }
    const { unmount } = render(<Vendas />)
    await screen.findByText('Nenhuma venda no período')
    expect(screen.queryByRole('button', { name: 'Emitir notas pendentes' })).toBeNull()
    unmount()

    // Dono/gerente com assinatura suspensa também não vê.
    h.ativa.pode = { movimentar: true, gravavel: false, cancelarVenda: true }
    const suspensa = render(<Vendas />)
    await screen.findByText('Nenhuma venda no período')
    expect(screen.queryByRole('button', { name: 'Emitir notas pendentes' })).toBeNull()
    suspensa.unmount()

    // Dono/gerente gravável: o resumo separa emitidas, pendentes e erros e a tela relê os dados.
    h.ativa.pode = { movimentar: true, gravavel: true, cancelarVenda: true }
    h.emissao.emitirVendasPendentes.mockResolvedValueOnce([
      { vendaId: 'v1', status: 'emitida' },
      { vendaId: 'v2', status: 'pendente', mensagem: 'Aguardando a SEFAZ.' },
      { vendaId: 'v3', status: 'erro', mensagem: 'Rejeição' },
    ])
    render(<Vendas />)
    await screen.findByText('Nenhuma venda no período')
    fireEvent.click(screen.getByRole('button', { name: 'Emitir notas pendentes' }))
    expect(await screen.findByText('1 nota(s) emitida(s), 1 em processamento, 1 com erro.')).toBeTruthy()
    await waitFor(() => expect(h.dados.recarregar).toHaveBeenCalled())

    // Fila vazia e emissor desligado no servidor também têm mensagem clara.
    h.emissao.emitirVendasPendentes.mockResolvedValueOnce([])
    fireEvent.click(screen.getByRole('button', { name: 'Emitir notas pendentes' }))
    expect(await screen.findByText('Nenhuma nota pendente para emitir.')).toBeTruthy()

    h.emissao.emitirVendasPendentes.mockResolvedValueOnce([
      { vendaId: 'v4', status: 'nao_configurado', mensagem: 'Emissão fiscal não configurada no servidor.' },
    ])
    fireEvent.click(screen.getByRole('button', { name: 'Emitir notas pendentes' }))
    expect(await screen.findByText('Emissão fiscal não configurada no servidor.')).toBeTruthy()
  })

  it('cancela a NFC-e junto com a venda e segue quando a nota falha', async () => {
    h.vendas.listarCaixas.mockResolvedValue([caixa()])
    h.vendas.listarVendas.mockResolvedValue([venda({ nfce_status: 'emitida', nfce_chave: 'chave-1' })])
    h.vendas.detalheDaVenda.mockResolvedValue({ itens: [itemVenda()], pagamentos: [pagamentoVenda()] })
    h.emissao.cancelarNFCeDaVenda.mockResolvedValue(undefined)
    const { unmount } = await render(<Vendas />)

    await screen.findByRole('button', { name: /02-000123/ })
    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar venda' }))
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento *'), { target: { value: 'Erro de caixa' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cancelamento/ }))

    await waitFor(() => expect(h.emissao.cancelarNFCeDaVenda).toHaveBeenCalledWith('v1', 'Erro de caixa'))
    expect(h.toast.sucesso).toHaveBeenCalled()
    unmount()

    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    h.emissao.cancelarNFCeDaVenda.mockRejectedValue(new Error('SEFAZ fora'))
    render(<Vendas />)
    await screen.findByRole('button', { name: /02-000123/ })
    fireEvent.click(screen.getByRole('button', { name: /02-000123/ }))
    await screen.findByRole('heading', { name: 'Venda 02-000123' })
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar venda' }))
    fireEvent.change(screen.getByLabelText('Motivo do cancelamento *'), { target: { value: 'Erro de caixa' } })
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cancelamento/ }))

    await waitFor(() => expect(h.vendas.cancelarVenda).toHaveBeenCalledTimes(2))
    expect(aviso).toHaveBeenCalledWith('Falha ao cancelar a NFC-e:', expect.any(Error))
    expect(h.toast.sucesso).toHaveBeenCalledTimes(2)
    aviso.mockRestore()
  })
})
