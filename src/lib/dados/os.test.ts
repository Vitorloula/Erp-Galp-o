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

import * as osDados from './os'
import { sb } from './cliente'

const ordem = (extra: Record<string, unknown> = {}) => ({
  id: 'o1',
  loja_id: 'l1',
  numero: '1',
  status: 'aberta',
  cliente_nome: 'Ana',
  cliente_telefone: '71999990000',
  cliente_documento: null,
  aparelho_tipo: 'Celular',
  aparelho_marca_modelo: 'Samsung',
  aparelho_serie_imei: '123',
  aparelho_cor: null,
  aparelho_acessorios: null,
  aparelho_estado: null,
  defeito_relatado: 'Tela quebrada',
  diagnostico: null,
  prazo_prometido: '2999-01-01',
  valor_mao_de_obra: '100',
  desconto: '0',
  garantia_dias: '90',
  tecnico_id: null,
  tecnico_nome: null,
  criado_em: '2026-12-01T10:00:00Z',
  criado_por_nome: null,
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

describe('ordens de serviço', () => {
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

  it('lista ordens e aplica os filtros de grupo, atraso, sem prazo e texto', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return {
        data: [
          ordem({ id: 'o1', numero: '1', status: 'aberta', prazo_prometido: '2000-01-01' }),
          ordem({ id: 'o2', numero: '2', status: 'entregue', prazo_prometido: '2000-01-01' }),
          ordem({ id: 'o3', numero: '3', status: 'em_execucao', prazo_prometido: null }),
          ordem({ id: 'o4', numero: '4', status: 'cancelada', prazo_prometido: null }),
          ordem({ id: 'o5', numero: '5', status: 'em_diagnostico', prazo_prometido: '2999-01-01', cliente_nome: 'Bia' }),
        ],
        error: null,
      }
    }

    await expect(osDados.listarOrdens('e1', 'l1')).resolves.toHaveLength(5)
    await expect(osDados.listarOrdens('e1', 'l1', { grupo: 'em_andamento' })).resolves.toHaveLength(3)
    await expect(osDados.listarOrdens('e1', 'l1', { atrasadas: true })).resolves.toEqual([
      expect.objectContaining({ id: 'o1' }),
    ])
    await expect(osDados.listarOrdens('e1', 'l1', { semPrazo: true })).resolves.toEqual([
      expect.objectContaining({ id: 'o3' }),
    ])
    await expect(osDados.listarOrdens('e1', 'l1', { texto: 'bia' })).resolves.toEqual([
      expect.objectContaining({ id: 'o5' }),
    ])
    expect(chamadas[0].ordens).toEqual([{ coluna: 'numero', opcoes: { ascending: false } }])
  })

  it('filtra pelo status no banco e traduz erro de leitura', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [ordem()], error: null }
    }
    await osDados.listarOrdens('e1', 'l1', { status: 'aberta' })
    expect(chamadas[0].filtros).toContainEqual({ metodo: 'eq', coluna: 'status', valor: 'aberta' })

    fromHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    await expect(osDados.listarOrdens('e1', 'l1')).rejects.toThrow('Sem conexão com o servidor.')
  })

  it('cria a ordem normalizando campos e converte o número', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: { id: 'o1', numero: '7' }, error: null }
    }
    const dados = {
      cliente_nome: ' Ana ',
      cliente_telefone: ' ',
      cliente_documento: ' 123 ',
      aparelho_tipo: 'Celular',
      aparelho_marca_modelo: 'Samsung',
      aparelho_serie_imei: '123',
      aparelho_cor: ' ',
      aparelho_senha: ' ',
      aparelho_acessorios: ' ',
      aparelho_estado: ' ',
      defeito_relatado: 'Tela',
      prazo_prometido: '',
      tecnico_nome: ' ',
    }
    await expect(osDados.criarOrdem('e1', 'l1', dados as never)).resolves.toEqual({ id: 'o1', numero: 7 })
    expect(chamadas[0].valores).toMatchObject({
      empresa_id: 'e1',
      loja_id: 'l1',
      cliente_nome: 'Ana',
      cliente_telefone: null,
      cliente_documento: '123',
      aparelho_cor: null,
      aparelho_senha: null,
      aparelho_acessorios: null,
      aparelho_estado: null,
      prazo_prometido: null,
      tecnico_nome: null,
    })
  })

  it('traduz erro ao criar a ordem', async () => {
    fromHandler = () => ({ data: null, error: { message: 'Falha ao abrir OS' } })
    await expect(osDados.criarOrdem('e1', 'l1', {
      cliente_nome: 'Ana',
      cliente_telefone: '',
      cliente_documento: '',
      aparelho_tipo: '',
      aparelho_marca_modelo: '',
      aparelho_serie_imei: '',
      aparelho_cor: '',
      aparelho_senha: '',
      aparelho_acessorios: '',
      aparelho_estado: '',
      defeito_relatado: '',
      prazo_prometido: '',
      tecnico_nome: '',
    } as never)).rejects.toThrow('Falha ao abrir OS')
  })

  it('carrega detalhe com itens, garantias dos produtos e pagamentos', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'ordens_servico') return { data: ordem({ id: 'o1', aparelho_senha: '1234' }), error: null }
      if (chamada.tabela === 'os_itens') {
        return {
          data: [
            { id: 'i1', os_id: 'o1', ordem: '1', origem: 'produto', produto_id: 'p1', descricao: 'Tela', quantidade: '1', preco_unitario: '80', total: '80', baixado_em: null },
            { id: 'i2', os_id: 'o1', ordem: '2', origem: 'servico', produto_id: null, descricao: 'Mão de obra', quantidade: '1', preco_unitario: '100', total: '100', baixado_em: null },
          ],
          error: null,
        }
      }
      if (chamada.tabela === 'os_pagamentos') {
        return { data: [{ id: 'pg1', forma: 'dinheiro', valor: '180', registrado_em: '2026-12-01', registrado_por_nome: null }], error: null }
      }
      return { data: [{ id: 'p1', garantia_meses: '6' }], error: null }
    }

    const detalhe = await osDados.detalheDaOrdem('o1')
    expect(detalhe.os).toMatchObject({ id: 'o1', numero: 1, valor_mao_de_obra: 100, garantia_dias: 90 })
    expect(detalhe.itens).toEqual([
      expect.objectContaining({ id: 'i1', produto_id: 'p1', garantia_meses: 6 }),
      expect.objectContaining({ id: 'i2', produto_id: null, garantia_meses: null }),
    ])
    expect(detalhe.pagamentos).toEqual([
      { id: 'pg1', forma: 'dinheiro', valor: 180, registrado_em: '2026-12-01', registrado_por_nome: null },
    ])
  })

  it('carrega detalhe sem produtos vinculados e traduz erro da OS', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'ordens_servico') return { data: ordem(), error: null }
      if (chamada.tabela === 'os_itens') return { data: [{ id: 'i1', produto_id: null, descricao: 'Peça', quantidade: 1, preco_unitario: 10, total: 10 }], error: null }
      return { data: [], error: null }
    }
    await expect(osDados.detalheDaOrdem('o1')).resolves.toMatchObject({ itens: [{ produto_id: null, garantia_meses: null }] })
    expect(chamadas.some(c => c.tabela === 'produtos')).toBe(false)
  })

  it('carrega detalhe quando os itens e pagamentos vêm nulos', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'ordens_servico') return { data: ordem(), error: null }
      return { data: null, error: null }
    }
    await expect(osDados.detalheDaOrdem('o1')).resolves.toMatchObject({ itens: [], pagamentos: [] })
  })

  it('traduz erro do detalhe', async () => {
    fromHandler = chamada => chamada.tabela === 'ordens_servico'
      ? { data: null, error: { message: 'Failed to fetch' } }
      : { data: [], error: null }
    await expect(osDados.detalheDaOrdem('o1')).rejects.toThrow('Sem conexão com o servidor.')
  })

  it('salva campos editáveis e traduz erro', async () => {
    const updates: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'update') updates.push(chamada.valores)
      return { data: null, error: null }
    }
    await osDados.salvarOrdem('o1', { diagnostico: 'Tela', garantia_dias: 90 })
    expect(updates[0]).toEqual({ diagnostico: 'Tela', garantia_dias: 90 })

    fromHandler = () => ({ data: null, error: { message: 'Falha' } })
    await expect(osDados.salvarOrdem('o1', { diagnostico: 'X' })).rejects.toThrow('Falha')
  })

  it('define itens e muda status com motivo aparado', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('os_definir_itens')
      expect(params).toEqual({ p_os: 'o1', p_itens: [] })
      return { data: null, error: null }
    }
    await expect(osDados.definirItens('o1', [])).resolves.toBeUndefined()

    rpcHandler = (nome, params) => {
      expect(nome).toBe('os_mudar_status')
      expect(params).toEqual({ p_os: 'o1', p_status: 'pronta', p_motivo: 'ok' })
      return { data: null, error: null }
    }
    await expect(osDados.mudarStatus('o1', 'pronta', ' ok ')).resolves.toBeUndefined()

    rpcHandler = () => ({ data: null, error: { message: 'Transição inválida' } })
    await expect(osDados.definirItens('o1', [])).rejects.toThrow('Transição inválida')
    await expect(osDados.mudarStatus('o1', 'entregue')).rejects.toThrow('Transição inválida')
  })

  it('registra pagamento da OS com conversão de valor', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: { id: 'pg1', forma: 'pix', valor: '25.5', registrado_em: '2026-12-01', registrado_por_nome: 'Ana' }, error: null }
    }
    await expect(osDados.registrarPagamento('e1', 'l1', 'o1', 'pix', 25.5)).resolves.toEqual({
      id: 'pg1',
      forma: 'pix',
      valor: 25.5,
      registrado_em: '2026-12-01',
      registrado_por_nome: 'Ana',
    })
    fromHandler = () => ({ data: null, error: { message: 'Falha no pagamento' } })
    await expect(osDados.registrarPagamento('e1', 'l1', 'o1', 'pix', 25.5)).rejects.toThrow('Falha no pagamento')
  })

  it('busca itens e pagamentos em blocos e devolve vazio sem ids', async () => {
    await expect(osDados.itensDasOrdens([])).resolves.toEqual([])
    await expect(osDados.pagamentosDasOrdens([])).resolves.toEqual([])

    const ids = Array.from({ length: 151 }, (_, i) => `o${i}`)
    fromHandler = chamada => {
      chamadas.push(chamada)
      return chamada.tabela === 'os_itens'
        ? { data: [{ id: 'i1', os_id: 'o1', ordem: 1, origem: 'produto', produto_id: null, descricao: 'Peça', quantidade: 1, preco_unitario: 2, total: 2, baixado_em: null }], error: null }
        : { data: [{ os_id: 'o1', id: 'pg1', forma: 'pix', valor: 2, registrado_em: '2026-12-01', registrado_por_nome: null }], error: null }
    }

    await expect(osDados.itensDasOrdens(ids)).resolves.toHaveLength(2)
    await expect(osDados.pagamentosDasOrdens(ids)).resolves.toHaveLength(2)
    expect(chamadas.filter(c => c.tabela === 'os_itens')).toHaveLength(2)
    expect(chamadas.filter(c => c.tabela === 'os_pagamentos')).toHaveLength(2)
  })
})
