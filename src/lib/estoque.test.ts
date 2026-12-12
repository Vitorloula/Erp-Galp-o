import { describe, expect, it } from 'vitest'
import {
  encontrarPorCodigo,
  filtrarItensCompra,
  montarLinhasEstoque,
  montarReposicao,
  ordenarFefo,
  produtoCombina,
  saldosPorProduto,
} from './estoque'
import type { Lote, Produto } from './tipos'

const HOJE = '2026-10-03'
const produto = (id: string, extra: Partial<Produto> = {}): Produto => ({
  id,
  codigo_interno: `P${id}`,
  nome: `Produto ${id}`,
  categoria_id: null,
  unidade: 'un',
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
const lote = (id: string, saldo: number, validade: string | null, extra: Partial<Lote> = {}): Lote => ({
  lote_id: id,
  produto_id: 'p1',
  lote: id,
  validade,
  saldo,
  ultima_movimentacao: null,
  ...extra,
})

describe('estoque - recortes e agregações complementares', () => {
  it('ordena por validade, usa o lote como desempate e deixa sem validade no fim', () => {
    const lotes = [
      { lote: 'Z', validade: null },
      { lote: 'B', validade: '2026-11-01' },
      { lote: 'A', validade: '2026-11-01' },
      { lote: 'C', validade: '2026-10-15' },
      { lote: 'Y', validade: null },
    ]

    expect(ordenarFefo(lotes).map(item => item.lote)).toEqual(['C', 'A', 'B', 'Y', 'Z'])
    expect(lotes[0].lote).toBe('Z')
  })

  it('não lista serviços nem produto inativo zerado, mas mantém produto inativo com saldo', () => {
    const produtos = [
      produto('servico', { controla_estoque: false }),
      produto('inativo-zero', { ativo: false }),
      produto('ativo-zero'),
      produto('inativo-com-saldo', { ativo: false }),
    ]
    const lotes = [
      lote('zerado', 0, '2026-10-01', { produto_id: 'inativo-zero' }),
      lote('saldo', 2, null, { produto_id: 'inativo-com-saldo' }),
    ]

    expect(montarLinhasEstoque(produtos, lotes, HOJE).map(linha => [linha.produto.id, linha.saldo, linha.situacao]))
      .toEqual([['ativo-zero', 0, 'zerado'], ['inativo-com-saldo', 2, 'ok']])
  })

  it('inclui inativo com saldo no ponto de pedido e exclui inativo sem saldo', () => {
    const produtos = [
      produto('inativo-com-saldo', { ativo: false, estoque_minimo: 5 }),
      produto('inativo-zero', { ativo: false, estoque_minimo: 5 }),
    ]
    const reposicao = montarReposicao(
      produtos,
      [lote('saldo', 2, null, { produto_id: 'inativo-com-saldo' })],
      HOJE,
    )

    expect(reposicao.map(item => [item.produto.id, item.saldo, item.situacao]))
      .toEqual([['inativo-com-saldo', 2, 'abaixo']])
  })

  it('soma saldos por produto com arredondamento de três casas', () => {
    expect(saldosPorProduto([
      lote('a', 0.1, null, { produto_id: 'p1' }),
      lote('b', 0.2, null, { produto_id: 'p1' }),
      lote('c', 1.23456, null, { produto_id: 'p2' }),
    ])).toEqual(new Map([['p1', 0.3], ['p2', 1.235]]))
    expect(saldosPorProduto([])).toEqual(new Map())
  })

  it('filtra itens marcados, preserva a ordem e traduz a categoria sem recalcular a compra', () => {
    const produtos = [
      produto('abaixo', { estoque_minimo: 10, categoria_id: 'cat-1' }),
      produto('no-minimo', { estoque_minimo: 5, categoria_id: 'cat-2' }),
      produto('sem-minimo'),
    ]
    const itens = montarReposicao(
      produtos,
      [
        lote('abaixo', 4, null, { produto_id: 'abaixo' }),
        lote('no-minimo', 5, null, { produto_id: 'no-minimo' }),
      ],
      HOJE,
      { incluirSemMinimo: true },
    )
    const selecionados = new Set(['abaixo', 'no-minimo', 'sem-minimo', 'inexistente'])

    expect(filtrarItensCompra(itens, new Set())).toEqual([])
    expect(filtrarItensCompra(itens, selecionados, id => id ? `Nome ${id}` : 'Sem categoria'))
      .toMatchObject([
        { produto: { id: 'abaixo' }, categoria: 'Nome cat-1', sugestaoCompra: 6, situacao: 'abaixo' },
        { produto: { id: 'no-minimo' }, categoria: 'Nome cat-2', sugestaoCompra: 0, situacao: 'no_minimo' },
      ])
    expect(filtrarItensCompra(itens, new Set(['abaixo']))[0].categoria).toBe('')
  })

  it('ignora situação acima do mínimo mesmo se vier em uma lista externa', () => {
    const acima = {
      produto: produto('acima', { estoque_minimo: 1 }),
      saldo: 2,
      minimo: 1,
      cobertura: 2,
      sugestaoCompra: 0,
      situacao: 'acima',
      situacaoLote: 'ok',
    } as const

    expect(filtrarItensCompra([acima], new Set(['acima']))).toEqual([])
  })

  it('trata código vazio e busca vazia sem inventar correspondência', () => {
    const p = produto('1', { nome: 'Óleo mineral', codigos: [{ codigo: '07891000000014', fator: 1 }] })
    expect(encontrarPorCodigo([p], '')).toBeUndefined()
    expect(produtoCombina(p, '')).toBe(true)
    expect(produtoCombina(p, 'oleo')).toBe(true)
    expect(produtoCombina(p, 'marca inexistente')).toBe(false)
  })
})
