import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consultaFalsa, type Chamada, type Manipulador, type Resposta } from '../../../test/supabase-falso'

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

import * as catalogo from './catalogo'
import { sb } from './cliente'

const produtoBanco = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  codigo_interno: 'P1',
  nome: 'Zebra',
  categoria_id: null,
  unidade: 'un',
  conteudo_embalagem: null,
  estoque_minimo: null,
  preco_venda: '10.50',
  custo_ultimo: null,
  rastreio: 'lote',
  pesavel: false,
  codigo_balanca: null,
  controla_estoque: true,
  fabricante: null,
  observacao: null,
  ativo: true,
  criado_em: '',
  ...extra,
})

describe('catálogo - produtos, categorias e lotes', () => {
  let fromHandler: Manipulador
  let rpcHandler: (nome: string, params: Record<string, unknown>) => Resposta
  let chamadas: Chamada[]

  beforeEach(() => {
    ambiente.valores.clear()
    chamadas = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: null, error: null }
    }
    rpcHandler = () => ({ data: null, error: null })
    vi.spyOn(sb, 'from').mockImplementation((tabela: string) => consultaFalsa(tabela, chamada => fromHandler(chamada)))
    vi.spyOn(sb, 'rpc').mockImplementation((nome: string, params: Record<string, unknown>) =>
      Promise.resolve(rpcHandler(nome, params)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lê os mínimos locais e descarta conteúdo incompatível', () => {
    ambiente.valores.set('galpao-minimos-e1', JSON.stringify({ p1: 3 }))
    expect(catalogo.lerMinimosLocais('e1')).toEqual({ p1: 3 })
    ambiente.valores.set('galpao-minimos-e1', 'null')
    expect(catalogo.lerMinimosLocais('e1')).toEqual({})
  })

  it('lista produtos com códigos, mínimo local e ordem alfabética pt-BR', async () => {
    ambiente.valores.set('galpao-minimos-e1', JSON.stringify({ p1: 5 }))
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'produtos_codigos')
        return { data: [{ produto_id: 'p1', codigo: '7891000000014', fator: 2 }], error: null }
      return {
        data: [
          produtoBanco({ id: 'p1', nome: 'Zebra', preco_venda: '10.50' }),
          produtoBanco({ id: 'p2', nome: 'Abacaxi', estoque_minimo: '3', preco_venda: null }),
        ],
        error: null,
      }
    }

    const lista = await catalogo.listarProdutos('e1')

    expect(lista.map(p => p.nome)).toEqual(['Abacaxi', 'Zebra'])
    expect(lista[0]).toMatchObject({ id: 'p2', estoque_minimo: 3 })
    expect(lista[1]).toMatchObject({ id: 'p1', estoque_minimo: 5, preco_venda: 10.5 })
    expect(lista[1].codigos).toEqual([{ codigo: '7891000000014', fator: 2 }])
    expect(chamadas.some(c => c.tabela === 'produtos' && c.ordens.some(o => o.coluna === 'id'))).toBe(true)
  })

  it('cai para as colunas sem estoque_minimo quando a migration ainda não chegou', async () => {
    ambiente.valores.set('galpao-minimos-e1', JSON.stringify({ p1: 7 }))
    let tentativas = 0
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'produtos_codigos') return { data: [], error: null }
      tentativas++
      if (tentativas === 1) return { data: null, error: { message: 'column produtos.estoque_minimo does not exist' } }
      return { data: [produtoBanco({ id: 'p1' })], error: null }
    }

    await expect(catalogo.listarProdutos('e1')).resolves.toMatchObject([{ id: 'p1', estoque_minimo: 7 }])
    expect(chamadas.filter(c => c.tabela === 'produtos')).toHaveLength(2)
  })

  it('não engole erro de banco que não é a coluna ausente', async () => {
    fromHandler = chamada => chamada.tabela === 'produtos'
      ? { data: null, error: { message: 'Falha grave' } }
      : { data: [], error: null }

    await expect(catalogo.listarProdutos('e1')).rejects.toThrow('Falha grave')
  })

  it('salva produto, normaliza campos e grava o mínimo na coluna', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('salvar_produto')
      expect(params).toMatchObject({
        p_empresa: 'e1',
        p_id: null,
        p_dados: {
          nome: 'Produto A',
          codigo_interno: 'A1',
          codigo_balanca: null,
          fabricante: null,
          observacao: null,
          ncm: null,
          cfop: null,
          cst_csosn: null,
          unidade_tributavel: null,
          cest: null,
          estoque_minimo: 5.432,
        },
      })
      expect(params.p_codigos).toEqual([{ codigo: '7891000000014', fator: 1 }])
      return { data: 'p1', error: null }
    }
    fromHandler = chamada => {
      chamadas.push(chamada)
      return chamada.tabela === 'produtos'
        ? { data: { id: 'p1' }, error: null }
        : { data: null, error: null }
    }

    await expect(catalogo.salvarProduto('e1', {
      nome: ' Produto A ',
      codigo_interno: ' A1 ',
      estoque_minimo: 5.4321,
      codigo_balanca: ' ',
      fabricante: ' ',
      observacao: ' ',
      ncm: '',
      cfop: '',
      cst_csosn: '',
      unidade_tributavel: '',
      cest: '',
    }, [{ codigo: '07891000000014', fator: 1 }])).resolves.toBe('p1')

    expect(chamadas.find(c => c.tabela === 'produtos')?.valores).toEqual({ estoque_minimo: 5.432 })
  })

  it('envia a classificação fiscal versionada normalizada e não envia alíquotas livres', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('salvar_produto')
      const dados = params.p_dados as Record<string, unknown>
      expect(dados.classificacao_fiscal_id).toBe('c1')
      expect('ibs_aliquota' in dados).toBe(false)
      expect('cbs_aliquota' in dados).toBe(false)
      return { data: 'p1', error: null }
    }
    fromHandler = chamada => chamada.tabela === 'produtos'
      ? { data: { id: 'p1' }, error: null }
      : { data: null, error: null }

    await expect(catalogo.salvarProduto('e1', {
      nome: 'Produto C',
      codigo_interno: 'C1',
      classificacao_fiscal_id: ' c1 ',
    } as never, [])).resolves.toBe('p1')
  })

  it('recusa nome vazio e rpc com erro real', async () => {
    await expect(catalogo.salvarProduto('e1', { nome: '   ' } as never, [])).rejects.toThrow('Informe o nome do produto.')
    rpcHandler = () => ({ data: null, error: { message: 'Falha do banco' } })
    await expect(catalogo.salvarProduto('e1', { nome: 'A', codigo_interno: 'A' } as never, []))
      .rejects.toThrow('Falha do banco')
  })

  it('na falta da coluna, repete o rpc e guarda o mínimo no aparelho', async () => {
    let tentativas = 0
    rpcHandler = (_nome, params) => {
      tentativas++
      if (tentativas === 1) return { data: null, error: { message: 'column estoque_minimo does not exist' } }
      expect(params.p_dados.estoque_minimo).toBeUndefined()
      return { data: 'p1', error: null }
    }
    fromHandler = chamada => chamada.tabela === 'produtos'
      ? { data: null, error: { message: 'column estoque_minimo does not exist' } }
      : { data: null, error: null }

    await expect(catalogo.salvarProduto('e1', { nome: 'A', codigo_interno: 'A', estoque_minimo: 4 } as never, []))
      .resolves.toBe('p1')
    expect(JSON.parse(ambiente.valores.get('galpao-minimos-e1') ?? '{}')).toEqual({ p1: 4 })
  })

  it('salva o estoque mínimo e desliga com zero ou nulo', async () => {
    const updates: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'produtos' && chamada.tipo === 'update') updates.push(chamada.valores)
      return { data: { id: 'p1' }, error: null }
    }

    await expect(catalogo.salvarEstoqueMinimo('e1', { id: 'p1' } as never, 3.14159)).resolves.toBeNull()
    await expect(catalogo.salvarEstoqueMinimo('e1', { id: 'p1' } as never, 0)).resolves.toBeNull()
    await expect(catalogo.salvarEstoqueMinimo('e1', { id: 'p1' } as never, null)).resolves.toBeNull()
    expect(updates).toEqual([
      { estoque_minimo: 3.142 },
      { estoque_minimo: null },
      { estoque_minimo: null },
    ])
  })

  it('lista e cria categorias com validação e ordenação', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'insert') return { data: { id: 'c2', nome: 'Bebidas' }, error: null }
      return { data: [{ id: 'c2', nome: 'Zebra' }, { id: 'c1', nome: 'Água' }], error: null }
    }

    await expect(catalogo.listarCategorias('e1')).resolves.toEqual([{ id: 'c1', nome: 'Água' }, { id: 'c2', nome: 'Zebra' }])
    await expect(catalogo.criarCategoria('e1', ' Bebidas ')).resolves.toEqual({ id: 'c2', nome: 'Bebidas' })
    await expect(catalogo.criarCategoria('e1', '   ')).rejects.toThrow('Informe o nome da categoria.')
  })

  it('traduz erro ao listar e criar categorias', async () => {
    fromHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(catalogo.listarCategorias('e1')).rejects.toThrow('Sem conexão')
    await expect(catalogo.criarCategoria('e1', 'Bebidas')).rejects.toThrow('Sem conexão')
  })

  it('renomeia e exclui categorias com mensagens de permissão', async () => {
    fromHandler = chamada => {
      if (chamada.tipo === 'update' || chamada.tipo === 'delete')
        return { data: null, error: { code: 'PGRST116' } }
      return { data: null, error: null }
    }
    await expect(catalogo.renomearCategoria('c1', 'Nova')).rejects.toThrow('Somente dono ou gerente alteram categorias.')
    await expect(catalogo.excluirCategoria('c1')).rejects.toThrow('Somente dono ou gerente excluem categorias.')
    await expect(catalogo.renomearCategoria('c1', ' ')).rejects.toThrow('Informe o nome da categoria.')
  })

  it('propaga erro comum ao renomear categoria e corrigir lote', async () => {
    fromHandler = () => ({ data: null, error: { message: 'Falha comum' } })
    await expect(catalogo.renomearCategoria('c1', 'Nova')).rejects.toThrow('Falha comum')
    await expect(catalogo.excluirCategoria('c1')).rejects.toThrow('Falha comum')
    await expect(catalogo.atualizarLote('l1', { lote: 'L', validade: null })).rejects.toThrow('Falha comum')
  })

  it('cria lote, reutiliza o existente em duplicidade e traduz demais erros', async () => {
    fromHandler = chamada => {
      if (chamada.tipo === 'insert') return { data: null, error: { code: '23505' } }
      return { data: { id: 'l1' }, error: null }
    }
    await expect(catalogo.criarLote('e1', 'p1', ' lote-1 ', null)).resolves.toBe('l1')
    await expect(catalogo.criarLote('e1', 'p1', 'lote-1', '2026-12-31')).resolves.toBe('l1')

    fromHandler = () => ({ data: null, error: { message: 'Falha de lote' } })
    await expect(catalogo.criarLote('e1', 'p1', 'lote-1', null)).rejects.toThrow('Falha de lote')
  })

  it('importa catálogo e devolve o resumo do banco', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('importar_catalogo')
      expect(params).toMatchObject({ p_empresa: 'e1', p_loja: 'l1' })
      return { data: { criados: 2, estoques: 1, erros: [] }, error: null }
    }
    await expect(catalogo.importarCatalogo('e1', 'l1', [])).resolves.toEqual({ criados: 2, estoques: 1, erros: [] })

    rpcHandler = () => ({ data: null, error: { message: 'Falha na importação' } })
    await expect(catalogo.importarCatalogo('e1', 'l1', [])).rejects.toThrow('Falha na importação')
  })
})
