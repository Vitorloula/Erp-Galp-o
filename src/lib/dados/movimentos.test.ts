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

import * as movimentos from './movimentos'
import { sb } from './cliente'

describe('movimentos - leitura, lançamentos e idempotência', () => {
  let fromHandler: Manipulador
  let rpcHandler: (nome: string, params: Record<string, unknown>) => Resposta
  let chamadas: Chamada[]

  beforeEach(() => {
    chamadas = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: null, error: null }
    }
    rpcHandler = () => ({ data: null, error: null })
    vi.spyOn(sb, 'from').mockImplementation((tabela: string) => consultaFalsa(tabela, chamada => fromHandler(chamada)))
    vi.spyOn(sb, 'rpc').mockImplementation((nome: string, params: Record<string, unknown>) => Promise.resolve(rpcHandler(nome, params)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lista saldos mapeando números e campos opcionais', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return {
        data: [{
          lote_id: 'l1',
          produto_id: 'p1',
          lote: null,
          validade: null,
          saldo: '2.5',
          ultima_movimentacao: null,
        }],
        error: null,
      }
    }

    await expect(movimentos.listarSaldos('e1', 'loja1')).resolves.toEqual([{
      lote_id: 'l1',
      produto_id: 'p1',
      lote: '',
      validade: null,
      saldo: 2.5,
      ultima_movimentacao: null,
    }])
    expect(chamadas[0]).toMatchObject({
      tabela: 'vw_estoque',
      filtros: [
        { coluna: 'empresa_id', valor: 'e1' },
        { coluna: 'loja_id', valor: 'loja1' },
      ],
      ordens: [{ coluna: 'lote_id' }],
      intervalo: [0, 999],
    })
  })

  it('aplica todos os filtros e o limite de movimentações', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return {
        data: [{
          id: '9',
          quantidade: '2',
          delta: '-2',
          referencia_id: null,
          tipo: 'SAIDA',
        }, {
          id: 10,
          quantidade: 1,
          delta: 1,
          referencia_id: '3',
          tipo: 'AJUSTE',
        }],
        error: null,
      }
    }

    await expect(movimentos.listarMovimentacoes('e1', 'loja1', {
      desde: '2026-12-01',
      ate: '2026-12-11',
      produtoId: 'p1',
      loteId: 'l1',
      referenciaId: 3,
      limite: 2,
    })).resolves.toMatchObject([
      { id: 9, quantidade: 2, delta: -2, referencia_id: null },
      { id: 10, quantidade: 1, delta: 1, referencia_id: 3 },
    ])

    expect(chamadas[0].filtros.map(f => f.coluna)).toEqual(['empresa_id', 'loja_id', 'ocorrido_em', 'ocorrido_em', 'produto_id', 'lote_id', 'referencia_id'])
    expect(chamadas[0].ordens.map(o => o.coluna)).toEqual(['ocorrido_em', 'id'])
    expect(chamadas[0].intervalo).toEqual([0, 1])
  })

  it('lista movimentações sem filtros opcionais', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [], error: null }
    }
    await expect(movimentos.listarMovimentacoes('e1', 'loja1')).resolves.toEqual([])
    expect(chamadas[0].filtros.map(f => f.coluna)).toEqual(['empresa_id', 'loja_id'])
  })

  it('registra entrada pelo rpc, convertendo número e nulos', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('registrar_entrada')
      expect(params).toEqual({
        p_loja_id: 'loja1',
        p_produto_id: 'p1',
        p_lote: 'L1',
        p_validade: '2026-12-31',
        p_quantidade: 2,
        p_documento: null,
        p_observacao: null,
        p_origem_id: 'origem1',
        p_custo: null,
      })
      return { data: '7', error: null }
    }

    await expect(movimentos.registrarEntrada('loja1', {
      produtoId: 'p1',
      lote: 'L1',
      validade: '2026-12-31',
      quantidade: 2,
    }, 'origem1')).resolves.toBe(7)
  })

  it('traduz erro de entrada e de transferência', async () => {
    rpcHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(movimentos.registrarEntrada('loja1', { produtoId: 'p1' } as never, 'o1')).rejects.toThrow('Sem conexão')
    await expect(movimentos.registrarTransferencia('e1', 'o1', { destinoLojaId: 'l2', loteId: 'l1', quantidade: 1, motivo: 'x' }, 't1'))
      .rejects.toThrow('Sem conexão')
  })

  it('registra transferência com os parâmetros do banco', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('transferir_estoque')
      expect(params).toEqual({
        p_empresa: 'e1',
        p_origem: 'o1',
        p_destino: 'l2',
        p_lote: 'l1',
        p_quantidade: 3,
        p_motivo: 'reposição',
        p_transferencia: 't1',
      })
      return { data: null, error: null }
    }
    await expect(movimentos.registrarTransferencia('e1', 'o1', { destinoLojaId: 'l2', loteId: 'l1', quantidade: 3, motivo: 'reposição' }, 't1'))
      .resolves.toBeUndefined()
  })

  it('lança saída, ajuste e correção com id de origem e campos opcionais', async () => {
    const insercoes: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'insert') {
        insercoes.push(chamada.valores)
        return { data: { id: '11' }, error: null }
      }
      return { data: null, error: null }
    }

    await expect(movimentos.registrarSaida('e1', 'loja1', { loteId: 'l1', quantidade: 2, documento: '', observacao: '' }, 'o1')).resolves.toBe(11)
    await expect(movimentos.registrarAjuste('e1', 'loja1', { loteId: 'l1', quantidade: 3, observacao: 'conferência' }, 'o2')).resolves.toBe(11)
    await expect(movimentos.registrarCorrecao('e1', 'loja1', { loteId: 'l1', quantidade: 1, observacao: 'erro', referenciaId: 4 }, 'o3')).resolves.toBe(11)

    expect(insercoes).toEqual([
      { empresa_id: 'e1', loja_id: 'loja1', tipo: 'SAIDA', lote_id: 'l1', quantidade: 2, documento: null, observacao: null, origem_id: 'o1' },
      { empresa_id: 'e1', loja_id: 'loja1', tipo: 'AJUSTE', lote_id: 'l1', quantidade: 3, observacao: 'conferência', origem_id: 'o2' },
      { empresa_id: 'e1', loja_id: 'loja1', tipo: 'CORRECAO', lote_id: 'l1', quantidade: 1, observacao: 'erro', referencia_id: 4, origem_id: 'o3' },
    ])
  })

  it('reenvio idempotente devolve o id já gravado', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'insert') return { data: null, error: { code: '23505', message: 'duplicate', details: 'origem_id' } }
      return { data: { id: '77' }, error: null }
    }

    await expect(movimentos.registrarSaida('e1', 'loja1', { loteId: 'l1', quantidade: 1 }, 'o1')).resolves.toBe(77)
    expect(chamadas.at(-1)).toMatchObject({ tipo: 'select', filtros: [{ coluna: 'origem_id', valor: 'o1' }] })
  })

  it('erro de banco que não é reenvio é traduzido', async () => {
    fromHandler = chamada => chamada.tipo === 'insert'
      ? { data: null, error: { code: '23503', message: 'foreign key' } }
      : { data: null, error: null }
    await expect(movimentos.registrarAjuste('e1', 'loja1', { loteId: 'l1', quantidade: 1, observacao: 'x' }, 'o1'))
      .rejects.toThrow('Este registro está em uso')
  })

  it('falha ao buscar o lançamento já gravado também é traduzida', async () => {
    fromHandler = chamada => chamada.tipo === 'insert'
      ? { data: null, error: { code: '23505', message: 'duplicate', details: 'origem_id' } }
      : { data: null, error: { message: 'Failed to fetch' } }
    await expect(movimentos.registrarCorrecao('e1', 'loja1', { loteId: 'l1', quantidade: 1, observacao: 'x', referenciaId: 1 }, 'o1'))
      .rejects.toThrow('Sem conexão com o servidor.')
  })

  it('traduz erro ao listar saldos e movimentações', async () => {
    fromHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    await expect(movimentos.listarSaldos('e1', 'l1')).rejects.toThrow('Sem conexão com o servidor.')
    await expect(movimentos.listarMovimentacoes('e1', 'l1')).rejects.toThrow('Sem conexão com o servidor.')
  })
})
