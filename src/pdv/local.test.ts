import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BancoPdv, bancoDaLoja, dispositivoId } from './local'

describe('banco local do PDV', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('grava e lê meta por chave', async () => {
    const banco = new BancoPdv(`teste-meta-${Date.now()}`)
    await banco.gravar('sessao', { id: 's1', aberta: true })
    await expect(banco.ler<{ id: string; aberta: boolean }>('sessao')).resolves.toEqual({ id: 's1', aberta: true })
    await expect(banco.ler('nao-existe')).resolves.toBeNull()
    banco.close()
  })

  it('reutiliza o banco da mesma empresa e loja e separa lojas diferentes', () => {
    const a = bancoDaLoja('e1', 'l1')
    const b = bancoDaLoja('e1', 'l1')
    const c = bancoDaLoja('e1', 'l2')
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    a.close()
    c.close()
  })

  it('reaproveita o id do aparelho e cria um novo quando não existe', () => {
    const valores = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (chave: string) => valores.get(chave) ?? null,
      setItem: (chave: string, valor: string) => { valores.set(chave, valor) },
      removeItem: (chave: string) => { valores.delete(chave) },
    })
    vi.spyOn(crypto, 'randomUUID').mockReturnValue('11111111-1111-4111-8111-111111111111')

    expect(dispositivoId()).toBe('11111111-1111-4111-8111-111111111111')
    expect(dispositivoId()).toBe('11111111-1111-4111-8111-111111111111')
    expect(crypto.randomUUID).toHaveBeenCalledTimes(1)
  })

  it('não quebra quando o armazenamento do aparelho está bloqueado', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('bloqueado') },
      setItem: () => { throw new Error('bloqueado') },
      removeItem: () => {},
    })
    expect(dispositivoId()).toBe('aparelho-sem-armazenamento')
  })
})
