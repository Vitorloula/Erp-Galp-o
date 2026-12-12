import { afterEach, describe, expect, it, vi } from 'vitest'
import { calcularCobertura, sugerirCompra } from './estoque'
import { intervaloRapido } from './periodos'
import {
  baixarArquivo,
  exportarComToast,
  mensagemExportacao,
  montarRelatorio,
  montarServicosRel,
  nomeArquivo,
  nomeArquivoListaCompra,
  tituloEmpresa,
} from './relatorio'
import type { ItemOS, Lote, Movimentacao, OS, Produto } from './tipos'

const lote = (produto_id: string, saldo: number): Lote => ({
  lote_id: produto_id + '-' + saldo,
  produto_id,
  lote: 'L1',
  validade: null,
  saldo,
  ultima_movimentacao: null,
})
const produto = (id: string, extra: Partial<Produto> = {}): Produto => ({
  id,
  codigo_interno: 'P' + id,
  nome: 'Produto ' + id,
  categoria_id: null,
  unidade: 'L',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: null,
  custo_ultimo: null,
  rastreio: 'lote',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '',
  codigos: [],
  ...extra,
})
const mov: Movimentacao = {
  id: 1,
  ocorrido_em: new Date().toISOString(),
  registrado_em: new Date().toISOString(),
  tipo: 'ENTRADA',
  loja_id: 'l1',
  lote_id: 'p1-10',
  produto_id: 'p1',
  quantidade: 10,
  delta: 10,
  documento: null,
  observacao: null,
  referencia_id: null,
  origem: 'manual',
  usuario_id: null,
  usuario_nome: null,
}

const intervalo = intervaloRapido('30dias')
const intervaloFixo = { de: '2026-10-01', ate: '2026-10-03' }
const movRel = (id: number, produto_id: string, tipo: Movimentacao['tipo'], delta: number, ocorrido_em: string, extra: Partial<Movimentacao> = {}): Movimentacao => ({
  ...mov,
  id,
  produto_id,
  tipo,
  quantidade: Math.abs(delta),
  delta,
  ocorrido_em,
  lote_id: extra.lote_id ?? 'p1-14',
  ...extra,
})

describe('relatório: lista de compras (reposição)', () => {
  it('traz só os produtos no ponto de pedido, do mais crítico ao menos crítico', () => {
    const produtos = [
      produto('p1', { estoque_minimo: 20 }), // saldo 10 → cobertura 0,5 (mais crítico)
      produto('p2', { estoque_minimo: 4, conteudo_embalagem: 3 }), // saldo 1 → cobertura 0,25
      produto('p3', { estoque_minimo: 5 }), // saldo 5 → no mínimo, cobertura 1
      produto('p4', { estoque_minimo: 2 }), // saldo 10 → acima, fora
      produto('p5'), // sem mínimo, fora
    ]
    const lotes = [lote('p1', 10), lote('p2', 1), lote('p3', 5), lote('p4', 10), lote('p5', 0)]
    const r = montarRelatorio(intervalo, produtos, lotes, [], () => 'Cat')

    expect(r.compras.map(c => c.produto)).toEqual(['Produto p2', 'Produto p1', 'Produto p3'])
    expect(r.compras.map(c => c.situacao)).toEqual(['abaixo', 'abaixo', 'no_minimo'])
    // Nenhuma regra nova: os números são os mesmos de lib/estoque.ts.
    expect(r.compras.find(c => c.produto === 'Produto p2')).toMatchObject({
      saldo: 1,
      minimo: 4,
      cobertura: calcularCobertura(1, 4),
      sugestaoCompra: sugerirCompra(1, 4, 3), // 3 → 1 embalagem de 3
      unidade: 'L',
      categoria: 'Cat',
    })
  })

  it('sem produtos no ponto de pedido a lista vem vazia', () => {
    const r = montarRelatorio(intervalo, [produto('p1', { estoque_minimo: 5 })], [lote('p1', 50)], [], () => 'Cat')
    expect(r.compras).toEqual([])
  })

  it('respeita o filtro de produto', () => {
    const produtos = [produto('p1', { estoque_minimo: 20 }), produto('p2', { estoque_minimo: 20 })]
    const lotes = [lote('p1', 1), lote('p2', 2)]
    const r = montarRelatorio(intervalo, produtos, lotes, [mov], () => 'Cat', 'p1')
    expect(r.compras.map(c => c.produto)).toEqual(['Produto p1'])
  })
})

describe('exportarComToast (T-018)', () => {
  const avisos = () => ({ sucesso: vi.fn(), erro: vi.fn() })

  it('usa a mesma mensagem de sucesso para Excel e PDF', () => {
    expect(mensagemExportacao('xlsx')).toBe('Planilha Excel gerada.')
    expect(mensagemExportacao('pdf')).toBe('PDF gerado.')
  })

  it('gera, baixa e avisa sucesso, controlando o estado "gerando"', async () => {
    const toast = avisos()
    const baixar = vi.fn()
    const estados: Array<'xlsx' | 'pdf' | null> = []
    const conteudo = new Blob(['ok'])

    const ok = await exportarComToast({
      formato: 'pdf',
      nome: 'relatorio.pdf',
      gerar: async () => conteudo,
      avisos: toast,
      aoMudarEstado: estado => estados.push(estado),
      baixar,
    })

    expect(ok).toBe(true)
    expect(baixar).toHaveBeenCalledWith(conteudo, 'relatorio.pdf')
    expect(toast.sucesso).toHaveBeenCalledWith('PDF gerado.')
    expect(toast.erro).not.toHaveBeenCalled()
    expect(estados).toEqual(['pdf', null])
  })

  it('transforma falha do gerador em toast de erro e sempre limpa o estado', async () => {
    const toast = avisos()
    const baixar = vi.fn()
    const estados: Array<'xlsx' | 'pdf' | null> = []

    const ok = await exportarComToast({
      formato: 'xlsx',
      nome: 'relatorio.xlsx',
      gerar: async () => {
        throw new Error('sem permissão')
      },
      avisos: toast,
      aoMudarEstado: estado => estados.push(estado),
      baixar,
    })

    expect(ok).toBe(false)
    expect(baixar).not.toHaveBeenCalled()
    expect(toast.erro).toHaveBeenCalledWith('Não foi possível gerar o arquivo: sem permissão')
    expect(toast.sucesso).not.toHaveBeenCalled()
    expect(estados).toEqual(['xlsx', null])
  })
})

describe('montarRelatorio: movimentações, saldos e recortes', () => {
  const produtos = [
    produto('p1', { estoque_minimo: 10 }),
    produto('p2', { estoque_minimo: 5 }),
    produto('p3', { ativo: false }),
  ]
  const lotes = [
    lote('p1', 14),
    lote('p2', 0),
    lote('p3', 0),
  ]
  const movimentos = [
    movRel(3, 'p1', 'ENTRADA', 10, '2026-10-01T12:00:00.000Z'),
    movRel(2, 'p1', 'AJUSTE', -1, '2026-10-02T12:00:00.000Z', { lote_id: 'ausente', observacao: 'ajustado', referencia_id: 7 }),
    movRel(1, 'p1', 'SAIDA', -3, '2026-10-02T12:00:00.000Z'),
    movRel(4, 'p1', 'ENTRADA', 4, '2026-10-04T12:00:00.000Z'),
    movRel(5, 'desconhecido', 'ENTRADA', 1, '2026-10-02T12:00:00.000Z', { lote_id: 'lote-ausente', documento: null, usuario_nome: null }),
  ]

  it('ordena lançamentos, mapeia dados ausentes e reconstitui o saldo no fim do período', () => {
    const r = montarRelatorio(intervaloFixo, produtos, lotes, movimentos, id => id ?? 'Sem categoria')

    expect(r.movimentacoes.map(linha => linha.id)).toEqual([3, 1, 2, 5])
    expect(r.movimentacoes.find(linha => linha.id === 2)).toMatchObject({
      produto: 'Produto p1',
      lote: '',
      validade: null,
      documento: '',
      usuario: '',
      observacao: 'ajustado · corrige #7',
    })
    expect(r.movimentacoes.find(linha => linha.id === 5)).toMatchObject({
      codigo: '',
      produto: '',
      unidade: '',
      lote: '',
      documento: '',
      usuario: '',
    })
    expect(r.resumo).toMatchObject([
      { produto: 'Produto p1', saldoInicial: 4, entradas: 10, saidas: 3, ajustes: -1, saldoFinal: 10 },
      { produto: 'Produto p2', saldoFinal: 0 },
    ])
    expect(r.resumo.some(linha => linha.produto === 'Produto p3')).toBe(false)
    expect(r.totais).toEqual({ entradas: 2, saidas: 1, ajustes: 1 })
    expect(r.compras.map(linha => linha.produto)).toEqual(['Produto p2'])
  })

  it('filtra movimentações e resumo por produto e aplica o recorte só à posição e compras', () => {
    const porProduto = montarRelatorio(intervaloFixo, produtos, lotes, movimentos, () => 'Cat', 'p1')
    expect(porProduto.movimentacoes.every(linha => linha.produto === 'Produto p1')).toBe(true)
    expect(porProduto.resumo.map(linha => linha.produto)).toEqual(['Produto p1'])

    const recortado = montarRelatorio(intervaloFixo, produtos, lotes, movimentos, () => 'Cat', undefined, [produtos[1]])
    expect(recortado.resumo.map(linha => linha.produto)).toEqual(['Produto p1', 'Produto p2'])
    expect(recortado.movimentacoes).toHaveLength(4)
    expect(recortado.posicao.map(linha => linha.produto)).toEqual(['Produto p2'])
    expect(recortado.compras.map(linha => linha.produto)).toEqual(['Produto p2'])
  })

  it('monta linhas de serviços com itens associados, campos opcionais e totais em centavos', () => {
    const ordem = {
      id: 'os-1',
      numero: 123,
      cliente_nome: 'Ana',
      aparelho_tipo: 'Celular',
      aparelho_marca_modelo: 'Marca X',
      status: 'pronta',
      criado_em: '2026-10-02T12:00:00.000Z',
      prazo_prometido: null,
      entregue_em: null,
      tecnico_nome: null,
      valor_mao_de_obra: 10,
      desconto: 2,
    } as OS
    const item = {
      id: 'item-1',
      os_id: 'os-1',
      quantidade: 2,
      preco_unitario: 5,
    } as ItemOS

    expect(montarServicosRel([ordem], [item], 1800)).toEqual({
      linhas: [{
        os: 'OS 000123',
        cliente: 'Ana',
        aparelho: 'Celular Marca X',
        status: 'Pronta',
        recebidaEm: '2026-10-02',
        prazo: '',
        entregueEm: '',
        tecnico: '',
        total: 1800,
      }],
      faturamento: 1800,
    })
  })
})

describe('nomes, títulos e download de relatórios', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('monta nomes de arquivo e título com ou sem várias lojas', () => {
    const relatorio = montarRelatorio(intervaloFixo, [], [], [], () => '')
    expect(nomeArquivo(relatorio, 'pdf')).toBe('relatorio-estoque_2026-10-01_a_2026-10-03.pdf')
    expect(nomeArquivoListaCompra('xlsx', '2026-10-03')).toBe('lista-de-compras_2026-10-03.xlsx')
    expect(tituloEmpresa('Empresa', 'Loja 1', true)).toBe('Empresa — Loja 1')
    expect(tituloEmpresa('Empresa', 'Loja 1', false)).toBe('Empresa')
  })

  it('cria, clica, remove e revoga a URL temporária do arquivo', () => {
    const ancora = { href: '', download: '', click: vi.fn(), remove: vi.fn() }
    const documento = {
      createElement: vi.fn(() => ancora),
      body: { appendChild: vi.fn() },
    }
    const criarUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:relatorio')
    const revogarUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined)
    vi.stubGlobal('document', documento as unknown as Document)
    vi.useFakeTimers()

    baixarArquivo(new Blob(['relatório']), 'resultado.xlsx')

    expect(criarUrl).toHaveBeenCalledOnce()
    expect(ancora).toMatchObject({ href: 'blob:relatorio', download: 'resultado.xlsx' })
    expect(documento.body.appendChild).toHaveBeenCalledWith(ancora)
    expect(ancora.click).toHaveBeenCalledOnce()
    expect(ancora.remove).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(2000)
    expect(revogarUrl).toHaveBeenCalledWith('blob:relatorio')
  })
})
