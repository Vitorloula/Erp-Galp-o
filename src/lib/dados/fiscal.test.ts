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

import * as fiscal from './fiscal'
import { sb } from './cliente'

describe('fiscal - conferência, decisões e configuração da loja', () => {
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

  it('lê a conferência do dia mapeando nulos e números', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('conferencia_fiscal')
      expect(params).toEqual({ p_empresa: 'e1', p_loja: 'l1', p_dia: '2026-12-11' })
      return {
        data: [{
          venda_id: 'v1',
          numero: '7',
          caixa_numero: '2',
          caixa_nome: null,
          ocorrido_em: '2026-12-11T12:00:00Z',
          operador_nome: null,
          total: '25.5',
          cliente_cpf: null,
          nfce_status: null,
          nfce_decisao: null,
          nfce_motivo: null,
          nfce_decidido_em: null,
          crt: '1',
          itens: '2',
          itens_sem_produto: '0',
          itens_sem_ncm: '1',
          produtos_sem_ncm: null,
        }],
        error: null,
      }
    }

    await expect(fiscal.listarConferencia('e1', 'l1', '2026-12-11')).resolves.toEqual([{
      venda_id: 'v1',
      numero: 7,
      caixa_numero: 2,
      caixa_nome: '',
      ocorrido_em: '2026-12-11T12:00:00Z',
      operador_nome: null,
      total: 25.5,
      cliente_cpf: null,
      nfce_status: 'pendente',
      nfce_decisao: null,
      nfce_motivo: null,
      nfce_decidido_em: null,
      crt: 1,
      itens: 2,
      itens_sem_produto: 0,
      itens_sem_ncm: 1,
      produtos_sem_ncm: [],
    }])
  })

  it('traduz erro da conferência', async () => {
    rpcHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    await expect(fiscal.listarConferencia('e1', 'l1', '2026-12-11')).rejects.toThrow('Sem conexão com o servidor.')
  })

  it('decide a nota com motivo aparado ou nulo e traduz erro', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('decidir_nfce')
      expect(params).toEqual({ p_venda: 'v1', p_decisao: 'sem_nota', p_motivo: 'Venda encerrada sem nota' })
      return { data: null, error: null }
    }
    await expect(fiscal.decidirNFCe('v1', 'sem_nota', ' Venda encerrada sem nota ')).resolves.toBeUndefined()

    rpcHandler = (_nome, params) => {
      expect(params.p_motivo).toBeNull()
      return { data: null, error: null }
    }
    await fiscal.decidirNFCe('v1', 'emitir', '  ')

    rpcHandler = () => ({ data: null, error: { message: 'Falha fiscal' } })
    await expect(fiscal.decidirNFCe('v1', 'emitir')).rejects.toThrow('Falha fiscal')
  })

  it('confere o fechamento do dia e conta as pendências anteriores', async () => {
    const chamadasRpc: Array<[string, Record<string, unknown>]> = []
    rpcHandler = (nome, params) => {
      chamadasRpc.push([nome, params])
      if (nome === 'fechar_dia_fiscal') return { data: '3', error: null }
      return { data: [{ quantidade: '2', primeira: '2026-12-01' }], error: null }
    }

    await expect(fiscal.fecharDiaFiscal('e1', 'l1', '2026-12-11')).resolves.toBe(3)
    await expect(fiscal.pendentesAnteriores('e1', 'l1')).resolves.toEqual({ quantidade: 2, primeira: '2026-12-01' })
    expect(chamadasRpc[0]).toEqual(['fechar_dia_fiscal', { p_empresa: 'e1', p_loja: 'l1', p_dia: '2026-12-11' }])

    rpcHandler = (nome) => nome === 'fechar_dia_fiscal'
      ? { data: null, error: null }
      : { data: null, error: null }
    await expect(fiscal.fecharDiaFiscal('e1', 'l1')).resolves.toBe(0)
    await expect(fiscal.pendentesAnteriores('e1', 'l1')).resolves.toEqual({ quantidade: 0, primeira: null })
  })

  it('traduz erro ao fechar o dia e buscar pendências', async () => {
    rpcHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(fiscal.fecharDiaFiscal('e1', 'l1')).rejects.toThrow('Sem conexão')
    await expect(fiscal.pendentesAnteriores('e1', 'l1')).rejects.toThrow('Sem conexão')
  })

  it('salva configuração fiscal normalizando o regime confirmado', async () => {
    const updates: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'update') updates.push(chamada.valores)
      return { data: { id: 'l1' }, error: null }
    }

    await fiscal.salvarConfigFiscal('l1', {
      crt: 1,
      politica_emissao: 'assistida',
      politica_vigencia: '2026-12-11',
      modo_conferencia: true,
      ambiente_fiscal: 'homologacao',
      regime_confirmado_em: '2026-12-11T00:00:00.000Z',
    })
    await fiscal.salvarConfigFiscal('l1', {
      crt: 2,
      politica_emissao: 'automatica',
      politica_vigencia: '2026-12-12',
      modo_conferencia: false,
      ambiente_fiscal: 'producao',
      regime_confirmado_em: null,
    })

    expect(updates[0]).toMatchObject({
      crt: 1,
      politica_emissao: 'assistida',
      politica_vigencia: '2026-12-11',
      modo_conferencia: true,
      ambiente_fiscal: 'homologacao',
      regime_confirmado_em: '2026-12-11T00:00:00.000Z',
    })
    expect(updates[1]).toMatchObject({ crt: 2, regime_confirmado_em: expect.any(String) })

    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(fiscal.salvarConfigFiscal('l1', {
      crt: null,
      politica_emissao: 'assistida',
      politica_vigencia: '2026-12-11',
      modo_conferencia: true,
      ambiente_fiscal: 'homologacao',
      regime_confirmado_em: null,
    })).rejects.toThrow('Somente o dono altera as configurações fiscais da loja.')
    fromHandler = () => ({ data: null, error: { message: 'Falha comum' } })
    await expect(fiscal.salvarConfigFiscal('l1', {
      crt: null,
      politica_emissao: 'assistida',
      politica_vigencia: '2026-12-11',
      modo_conferencia: true,
      ambiente_fiscal: 'homologacao',
      regime_confirmado_em: null,
    })).rejects.toThrow('Falha comum')
  })

  it('lista classificações da empresa ordenadas por código e versão decrescente', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'fiscal_classificacao') return { data: [{ id: 'c1', codigo: 'FAM' }], error: null }
      return { data: null, error: null }
    }
    const lista = await fiscal.listarClassificacoes('e1')
    expect(lista).toEqual([{ id: 'c1', codigo: 'FAM' }])
    const consulta = chamadas[0]
    expect(consulta.tabela).toBe('fiscal_classificacao')
    expect(consulta.colunas).toContain('codigo')
    expect(consulta.filtros).toContainEqual({ metodo: 'eq', coluna: 'empresa_id', valor: 'e1' })
    expect(consulta.ordens).toEqual([
      { coluna: 'codigo', opcoes: undefined },
      { coluna: 'versao', opcoes: { ascending: false } },
    ])

    fromHandler = () => ({ data: null, error: { message: 'Sem conexão' } })
    await expect(fiscal.listarClassificacoes('e1')).rejects.toThrow('Sem conexão')
  })

  it('cria classificação completa já ativa, sem versão (gatilho calcula) e traduz erro do banco', async () => {
    const inserts: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'insert') inserts.push(chamada.valores)
      return { data: { id: 'c-nova' }, error: null }
    }
    await expect(fiscal.criarClassificacao({
      empresa_id: 'e1',
      codigo: 'FAM',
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
      fonte: 'Matriz',
    })).resolves.toBe('c-nova')
    expect(inserts[0]).toMatchObject({ empresa_id: 'e1', codigo: 'FAM', situacao: 'ativa', vigente_ate: null })
    expect(inserts[0]).not.toHaveProperty('versao')

    fromHandler = () => ({ data: null, error: { message: 'A nova versão da classificação fiscal deve ser maior que a última versão (2).' } })
    await expect(fiscal.criarClassificacao({
      empresa_id: 'e1', codigo: 'FAM', crt: 1, regime_ibs_cbs: 'simples_das', ncm: '12345678', cfop: '5102',
      cst_csosn: '102', origem: 0, cst_ibs_cbs: 'D001', cclass_trib: '123456', vigente_de: '2026-01-01', vigente_ate: null, fonte: 'Matriz',
    })).rejects.toThrow('A nova versão da classificação fiscal deve ser maior que a última versão (2).')
  })

  it('lista os ids de classificação usados pelos produtos da empresa', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [{ classificacao_fiscal_id: 'c1' }, { classificacao_fiscal_id: null }, { classificacao_fiscal_id: 'c2' }], error: null }
    }
    await expect(fiscal.usosClassificacao('e1')).resolves.toEqual(['c1', 'c2'])
    const consulta = chamadas[0]
    expect(consulta.tabela).toBe('produtos')
    expect(consulta.filtros).toContainEqual({ metodo: 'eq', coluna: 'empresa_id', valor: 'e1' })
    expect(consulta.filtros).toContainEqual({ metodo: 'not', coluna: 'classificacao_fiscal_id', valor: 'is' })
  })
})
