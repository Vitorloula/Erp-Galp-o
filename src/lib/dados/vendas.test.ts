import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consultaFalsa, type Chamada, type Manipulador, type Resposta } from '../../../test/supabase-falso'

const ambiente = vi.hoisted(() => {
  ;(globalThis as unknown as { window: unknown }).window = {
    location: { origin: 'https://erp.teste', hash: '', href: 'https://erp.teste/painel' },
  }
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }
  return {}
})

import * as vendas from './vendas'
import { sb } from './cliente'

const vendaBanco = (extra: Record<string, unknown> = {}) => ({
  id: 'v1',
  caixa_id: 'c1',
  numero: '1',
  ocorrido_em: '2026-12-11T10:00:00Z',
  operador_nome: 'Ana',
  subtotal: '10',
  desconto: '1',
  total: '9',
  troco: '0',
  status: 'concluida',
  cancelada_em: null,
  cancelada_por_nome: null,
  motivo_cancelamento: null,
  relogio_suspeito: false,
  nfce_status: null,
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

describe('vendas, caixas, sessões e divergências', () => {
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

  it('lista caixas por empresa e opcionalmente por loja, convertendo o número', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [{ id: 'c1', loja_id: 'l1', numero: '2', nome: 'Caixa 2', ativo: true, dispositivo_em: null }], error: null }
    }
    await expect(vendas.listarCaixas('e1')).resolves.toEqual([{ id: 'c1', loja_id: 'l1', numero: 2, nome: 'Caixa 2', ativo: true, dispositivo_em: null }])
    await vendas.listarCaixas('e1', 'l1')
    expect(chamadas[1].filtros).toContainEqual({ metodo: 'eq', coluna: 'loja_id', valor: 'l1' })
    fromHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(vendas.listarCaixas('e1')).rejects.toThrow('Sem conexão')
  })

  it('salva caixa existente e novo, com validação e tradução', async () => {
    const operacoes: Array<{ tipo: string; valores: unknown }> = []
    fromHandler = chamada => {
      operacoes.push({ tipo: chamada.tipo, valores: chamada.valores })
      return { data: { id: 'c1' }, error: null }
    }
    await vendas.salvarCaixa('e1', 'l1', { nome: ' Caixa A ' }, 'c1')
    await vendas.salvarCaixa('e1', 'l1', { nome: 'Caixa B', ativo: false })
    expect(operacoes[0].valores).toEqual({ nome: 'Caixa A', ativo: true })
    expect(operacoes[1].valores).toEqual({ empresa_id: 'e1', loja_id: 'l1', nome: 'Caixa B' })
    await expect(vendas.salvarCaixa('e1', 'l1', { nome: ' ' })).rejects.toThrow('Informe o nome do caixa.')

    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(vendas.salvarCaixa('e1', 'l1', { nome: 'Caixa' }, 'c1')).rejects.toThrow('Somente dono ou gerente cadastram caixas.')
    fromHandler = () => ({ data: null, error: { message: 'Falha comum' } })
    await expect(vendas.salvarCaixa('e1', 'l1', { nome: 'Caixa' })).rejects.toThrow('Falha comum')
  })

  it('lista vendas do período com filtros e normalização fiscal', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [vendaBanco({ nfce_status: null })], error: null }
    }
    const lista = await vendas.listarVendas('e1', 'l1', { desde: '2026-12-01', ate: '2026-12-11' })
    expect(lista[0]).toMatchObject({ numero: 1, subtotal: 10, desconto: 1, total: 9, troco: 0, nfce_status: 'pendente' })
    expect(chamadas[0].filtros.map(f => f.coluna)).toEqual(['empresa_id', 'loja_id', 'ocorrido_em', 'ocorrido_em'])
    expect(chamadas[0].ordens).toEqual([{ coluna: 'ocorrido_em', opcoes: { ascending: false } }])
  })

  it('lê pagamentos e itens em blocos, com listas vazias', async () => {
    await expect(vendas.pagamentosDasVendas([])).resolves.toEqual([])
    await expect(vendas.itensDasVendas([])).resolves.toEqual([])

    const ids = Array.from({ length: 151 }, (_, i) => `v${i}`)
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'vendas_pagamentos') return { data: [{ venda_id: 'v1', forma: 'pix', valor: '2.5' }], error: null }
      return { data: [{ venda_id: 'v1', produto_id: null, descricao: 'Peça', quantidade: '1', unidade: 'un', preco_unitario: '2.5', total: '2.5', custo_unitario: null }], error: null }
    }
    const pagamentos = await vendas.pagamentosDasVendas(ids)
    const itens = await vendas.itensDasVendas(ids)
    expect(pagamentos).toHaveLength(2)
    expect(itens).toHaveLength(2)
    expect(pagamentos[0]).toEqual({ venda_id: 'v1', forma: 'pix', valor: 2.5 })
    expect(itens[0]).toEqual({
      venda_id: 'v1',
      produto_id: null,
      descricao: 'Peça',
      quantidade: 1,
      unidade: 'un',
      preco_unitario: 2.5,
      total: 2.5,
      custo_unitario: null,
    })
    expect(chamadas.filter(c => c.tabela === 'vendas_pagamentos')).toHaveLength(2)
    expect(chamadas.filter(c => c.tabela === 'vendas_itens')).toHaveLength(2)
  })

  it('carrega o detalhe da venda com itens e pagamentos', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'vendas_itens')
        return { data: [{ id: 'i1', ordem: 1, descricao: 'Peça', quantidade: '2', unidade: 'un', preco_unitario: '5', desconto: '1', total: '9', custo_unitario: null }], error: null }
      return { data: [{ forma: 'pix', valor: '9' }], error: null }
    }
    await expect(vendas.detalheDaVenda('v1')).resolves.toEqual({
      itens: [{ id: 'i1', ordem: 1, descricao: 'Peça', quantidade: 2, unidade: 'un', preco_unitario: 5, desconto: 1, total: 9, custo_unitario: null }],
      pagamentos: [{ forma: 'pix', valor: 9 }],
    })
  })

  it('cancela venda com motivo mínimo e rpc', async () => {
    await expect(vendas.cancelarVenda('v1', 'ab')).rejects.toThrow('Informe o motivo do cancelamento.')
    rpcHandler = (nome, params) => {
      expect(nome).toBe('cancelar_venda')
      expect(params).toEqual({ p_venda: 'v1', p_motivo: 'cliente desistiu' })
      return { data: null, error: null }
    }
    await expect(vendas.cancelarVenda('v1', ' cliente desistiu ')).resolves.toBeUndefined()
    rpcHandler = () => ({ data: null, error: { message: 'Falha ao cancelar' } })
    await expect(vendas.cancelarVenda('v1', 'motivo')).rejects.toThrow('Falha ao cancelar')
  })

  it('salva o resultado da NFC-e com campos opcionais', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('salvar_nfce')
      expect(params).toEqual({ p_venda: 'v1', p_status: 'emitida', p_chave: 'c1', p_qrcode: 'q1', p_mensagem: 'ok' })
      return { data: null, error: null }
    }
    await expect(vendas.salvarNFCe('v1', { status: 'emitida', chave: 'c1', qrcode: 'q1', mensagem: ' ok ' })).resolves.toBeUndefined()
    rpcHandler = (_nome, params) => {
      expect(params).toMatchObject({ p_chave: null, p_qrcode: null, p_mensagem: null })
      return { data: null, error: null }
    }
    await vendas.salvarNFCe('v1', { status: 'erro', mensagem: '  ' })
    rpcHandler = () => ({ data: null, error: { message: 'Falha' } })
    await expect(vendas.salvarNFCe('v1', { status: 'erro' })).rejects.toThrow('Falha')
  })

  it('busca a venda para cancelamento e tolera venda ausente', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: { nfce_status: null, nfce_chave: null }, error: null }
    }
    await expect(vendas.buscarVendaParaCancelamento('v1')).resolves.toEqual({ nfce_status: 'pendente', nfce_chave: null })
    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(vendas.buscarVendaParaCancelamento('v1')).resolves.toBeNull()
  })

  it('lista pendentes e a fila de gestão com os filtros corretos', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return {
        data: [vendaBanco({ nfce_status: 'erro', nfce_erro: 'rejeitada', operador_nome: null })],
        error: null,
      }
    }
    const pendentes = await vendas.listarVendasPendentes('e1', 'l1')
    expect(pendentes).toEqual([{ id: 'v1', caixa_id: 'c1', numero: 1, total: 9, ocorrido_em: '2026-12-11T10:00:00Z', cliente_cpf: null }])
    expect(chamadas[0].filtros.map(f => [f.coluna, f.valor])).toEqual([
      ['empresa_id', 'e1'],
      ['loja_id', 'l1'],
      ['status', 'concluida'],
      ['nfce_status', 'pendente'],
      ['nfce_decisao', 'emitir'],
    ])

    const fila = await vendas.listarVendasFilaNFCe('e1', 'l1')
    expect(fila[0]).toMatchObject({ nfce_status: 'erro', nfce_erro: 'rejeitada', operador_nome: null })
    expect(chamadas[1].filtros).toContainEqual({ metodo: 'in', coluna: 'nfce_status', valor: ['pendente', 'erro'] })
  })

  it('marca NFC-e resolvida com motivo válido', async () => {
    await expect(vendas.marcarNFCeResolvida('v1', 'ab')).rejects.toThrow('Informe o motivo da resolução.')
    rpcHandler = (nome, params) => {
      expect(nome).toBe('marcar_nfce_resolvida')
      expect(params).toEqual({ p_venda: 'v1', p_motivo: 'resolvido fora' })
      return { data: null, error: null }
    }
    await expect(vendas.marcarNFCeResolvida('v1', ' resolvido fora ')).resolves.toBeUndefined()
    rpcHandler = () => ({ data: null, error: { message: 'Falha' } })
    await expect(vendas.marcarNFCeResolvida('v1', 'motivo')).rejects.toThrow('Falha')
  })

  it('cruza itens fiscais com dados do produto', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'vendas_itens')
        return { data: [{ produto_id: 'p1', quantidade: '2', total: '20' }, { produto_id: 'p2', quantidade: 1, total: 5 }], error: null }
      if (chamada.tabela === 'produtos')
        return { data: [{ id: 'p1', codigo_interno: 'P1', nome: 'Produto', unidade: 'un', ncm: '123', cfop: null, cst_csosn: null, origem: '0', ibs_aliquota: '1.5', cbs_aliquota: null }], error: null }
      return { data: null, error: null }
    }
    await expect(vendas.itensFiscaisDaVenda('v1')).resolves.toEqual([
      {
        produto: { codigo_interno: 'P1', nome: 'Produto', unidade: 'un', ncm: '123', cfop: null, cst_csosn: null, origem: 0, ibs_aliquota: 1.5, cbs_aliquota: null },
        quantidade: 2,
        valor: 20,
      },
      { produto: null, quantidade: 1, valor: 5 },
    ])
  })

  it('não consulta produtos quando a venda não tem itens com produto', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [], error: null }
    }
    await expect(vendas.itensFiscaisDaVenda('v1')).resolves.toEqual([])
    expect(chamadas.some(c => c.tabela === 'produtos')).toBe(false)
  })

  it('lista sessões com fechamento e sem fechamento', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'sessoes_caixa')
        return { data: [{ id: 's1', caixa_id: 'c1', operador_nome: null, aberta_em: '2026-12-01', fechada_em: null, valor_abertura: '10' }, { id: 's2', caixa_id: 'c2', operador_nome: 'Ana', aberta_em: '2026-12-02', fechada_em: null, valor_abertura: '20' }], error: null }
      return { data: [{ sessao_id: 's1', contado: { dinheiro: 5 }, esperado: { dinheiro: 5 }, diferenca_dinheiro: '0' }], error: null }
    }
    const sessoes = await vendas.listarSessoes('e1', 'l1', { desde: '2026-12-01', ate: '2026-12-11' })
    expect(sessoes[0]).toMatchObject({ id: 's1', valor_abertura: 10, fechamento: { contado: { dinheiro: 5 }, esperado: { dinheiro: 5 }, diferenca_dinheiro: 0 } })
    expect(sessoes[1].fechamento).toBeNull()
  })

  it('não busca fechamentos quando não há sessões', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [], error: null }
    }
    await expect(vendas.listarSessoes('e1', 'l1', { desde: '2026-12-01', ate: '2026-12-11' })).resolves.toEqual([])
    expect(chamadas.some(c => c.tabela === 'sessoes_caixa_fechamentos')).toBe(false)
  })

  it('lista divergências abertas e resolvidas com o filtro certo', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [{ id: 'd1', tipo: 'estoque', descricao: 'x', venda_id: null, produto_id: null, criado_em: 'x', resolvida_em: null, resolvida_por_nome: null, resolucao: null }], error: null }
    }
    await expect(vendas.listarDivergencias('e1', 'l1', true)).resolves.toHaveLength(1)
    await expect(vendas.listarDivergencias('e1', 'l1', false)).resolves.toHaveLength(1)
    expect(chamadas[0].filtros).toContainEqual({ metodo: 'is', coluna: 'resolvida_em', valor: null })
    expect(chamadas[1].filtros).toContainEqual({ metodo: 'not', coluna: 'resolvida_em', valor: 'is' })
    expect(chamadas[0].limite).toBe(500)
  })

  it('conta divergências abertas e trata o erro', async () => {
    fromHandler = () => ({ data: null, error: null, count: 3 })
    await expect(vendas.contarDivergenciasAbertas('e1', 'l1')).resolves.toBe(3)
    fromHandler = () => ({ data: null, error: null, count: null })
    await expect(vendas.contarDivergenciasAbertas('e1', 'l1')).resolves.toBe(0)
    fromHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(vendas.contarDivergenciasAbertas('e1', 'l1')).rejects.toThrow('Sem conexão')
  })

  it('resolve divergência com o motivo aparado e traduz erro', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('resolver_divergencia')
      expect(params).toEqual({ p_divergencia: 'd1', p_resolucao: 'ajustado' })
      return { data: null, error: null }
    }
    await expect(vendas.resolverDivergencia('d1', ' ajustado ')).resolves.toBeUndefined()
    rpcHandler = () => ({ data: null, error: { message: 'Falha' } })
    await expect(vendas.resolverDivergencia('d1', 'x')).rejects.toThrow('Falha')
  })
})
