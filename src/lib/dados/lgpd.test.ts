import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { consultaFalsa, type Chamada, type Manipulador } from '../../../test/supabase-falso'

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

import * as lgpd from './lgpd'
import { sb } from './cliente'

describe('exportação LGPD', () => {
  let fromHandler: Manipulador
  let chamadas: Chamada[]

  beforeEach(() => {
    chamadas = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'empresas') return { data: { id: 'e1', nome: 'Loja' }, error: null }
      if (chamada.tabela === 'membros') return { data: [{ usuario_id: 'u1' }, { usuario_id: 'u1' }, { usuario_id: 'u2' }], error: null }
      if (chamada.tabela === 'perfis') return { data: [{ id: 'u1', nome: 'Ana', email: 'ana@teste.com' }], error: null }
      return { data: [{ id: `${chamada.tabela}-1` }], error: null }
    }
    vi.spyOn(sb, 'from').mockImplementation((tabela: string) => consultaFalsa(tabela, chamada => fromHandler(chamada)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('exporta todas as tabelas da empresa e os perfis dos membros', async () => {
    const resultado = await lgpd.exportarDadosEmpresa('e1')

    expect(resultado.empresa_id).toBe('e1')
    expect(resultado.gerado_em).toEqual(expect.any(String))
    expect(resultado.aviso).toContain('dados pessoais')
    expect(resultado.tabelas.empresas).toEqual([{ id: 'e1', nome: 'Loja' }])
    expect(resultado.tabelas.membros).toHaveLength(3)
    expect(resultado.tabelas.perfis).toEqual([{ id: 'u1', nome: 'Ana', email: 'ana@teste.com' }])
    expect(Object.keys(resultado.tabelas)).toHaveLength(24)
    expect(resultado.tabelas.convites).toEqual([{ id: 'convites-1' }])
    expect(resultado.tabelas.os_pagamentos).toEqual([{ id: 'os_pagamentos-1' }])

    const perfis = chamadas.find(c => c.tabela === 'perfis')
    expect(perfis?.filtros).toContainEqual({ metodo: 'in', coluna: 'id', valor: ['u1', 'u2'] })
    expect(chamadas.find(c => c.tabela === 'estoque_saldos')?.ordens.map(o => o.coluna)).toEqual(['loja_id', 'lote_id'])
  })

  it('não busca perfis quando a empresa não tem membros', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'empresas') return { data: { id: 'e1' }, error: null }
      if (chamada.tabela === 'membros') return { data: [], error: null }
      return { data: [], error: null }
    }

    const resultado = await lgpd.exportarDadosEmpresa('e1')
    expect(resultado.tabelas.perfis).toEqual([])
    expect(chamadas.some(c => c.tabela === 'perfis')).toBe(false)
  })

  it('propaga erro de qualquer tabela com a mensagem traduzida', async () => {
    fromHandler = chamada => chamada.tabela === 'empresas'
      ? { data: { id: 'e1' }, error: null }
      : { data: null, error: { message: 'Failed to fetch' } }

    await expect(lgpd.exportarDadosEmpresa('e1')).rejects.toThrow('Sem conexão com o servidor.')
  })
})
