import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { escutarEmpresa } from './tempo-real'
import { sb } from './cliente'

describe('tempo real do catálogo e do estoque', () => {
  beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.123456)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('assina as tabelas certas e avisa catálogo ou estoque em cada mudança', () => {
    const recebidas: Array<{ tabela: string; evento: unknown }> = []
    const canal = {
      on: vi.fn((_evento: string, config: { table: string }, cb: () => void) => {
        recebidas.push({ tabela: config.table, evento: cb })
        return canal
      }),
      subscribe: vi.fn(),
    }
    const channel = vi.spyOn(sb, 'channel').mockReturnValue(canal as never)
    const removeChannel = vi.spyOn(sb, 'removeChannel').mockImplementation(() => {})
    const cb = vi.fn()

    const cancelar = escutarEmpresa('empresa-1', cb)

    expect(channel).toHaveBeenCalledWith(expect.stringContaining('empresa-empresa-1-'))
    expect(recebidas.map(item => item.tabela)).toEqual([
      'produtos',
      'produtos_codigos',
      'categorias',
      'lotes',
      'estoque_saldos',
    ])
    expect(canal.subscribe).toHaveBeenCalledOnce()

    for (const item of recebidas) (item.evento as () => void)()
    expect(cb.mock.calls.map(([alteracao]) => alteracao)).toEqual([
      'catalogo',
      'catalogo',
      'catalogo',
      'estoque',
      'estoque',
    ])

    cancelar()
    expect(removeChannel).toHaveBeenCalledWith(canal)
  })

  it('filtra as alterações pela empresa assinada', () => {
    const configs: Array<{ filter: string; event: string; schema: string }> = []
    const canal = {
      on: vi.fn((evento: string, config: { filter: string; schema: string }) => {
        configs.push({ ...config, event: evento })
        return canal
      }),
      subscribe: vi.fn(),
    }
    vi.spyOn(sb, 'channel').mockReturnValue(canal as never)
    vi.spyOn(sb, 'removeChannel').mockImplementation(() => {})

    escutarEmpresa('empresa-2', vi.fn())

    expect(configs).toHaveLength(5)
    for (const config of configs) {
      expect(config).toMatchObject({
        event: 'postgres_changes',
        schema: 'public',
        filter: 'empresa_id=eq.empresa-2',
      })
    }
  })
})
