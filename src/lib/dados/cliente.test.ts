import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

import { buscarTudo, exigir, memoria, num, numOuNulo, traduzirErro } from './cliente'

describe('cliente - tradução de erros e paginação', () => {
  beforeEach(() => {
    ambiente.valores.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('traduz os erros de autenticação e de conexão para linguagem de operador', () => {
    expect(traduzirErro({ message: 'Failed to fetch' }).message).toBe('Sem conexão com o servidor. Verifique a internet e tente novamente.')
    expect(traduzirErro({ message: 'NetworkError' }).message).toBe('Sem conexão com o servidor. Verifique a internet e tente novamente.')
    expect(traduzirErro({ message: 'Load failed' }).message).toBe('Sem conexão com o servidor. Verifique a internet e tente novamente.')
    expect(traduzirErro({ message: 'fetch failed' }).message).toBe('Sem conexão com o servidor. Verifique a internet e tente novamente.')
    expect(traduzirErro({ message: 'Invalid login credentials' }).message).toBe('E-mail ou senha incorretos.')
    expect(traduzirErro({ message: 'Email not confirmed' }).message).toBe('E-mail ainda não confirmado. Verifique sua caixa de entrada.')
    expect(traduzirErro(null).message).toBe('Erro desconhecido.')
    expect(traduzirErro({ message: 'Falha inesperada' }).message).toBe('Falha inesperada')
  })

  it('traduz duplicidades pelo campo citado no banco', () => {
    const duplicado = (detalhe: string) => traduzirErro({ code: '23505', message: 'duplicate', details: detalhe }).message
    expect(duplicado('codigo_interno')).toBe('Já existe um produto com este código interno.')
    expect(duplicado('lotes_unicos')).toBe('Já existe outro lote igual (mesmo número e validade) para este produto.')
    expect(duplicado('categorias_nome')).toBe('Já existe uma categoria com este nome.')
    expect(duplicado('balanca')).toBe('Já existe um produto com este código de balança.')
    expect(duplicado('outro')).toBe('Registro duplicado.')
  })

  it('traduz uso de registro, validação e permissão', () => {
    expect(traduzirErro({ code: '23503', details: 'categoria' }).message).toContain('categoria está em uso')
    expect(traduzirErro({ code: '23503' }).message).toBe('Este registro está em uso e não pode ser excluído.')
    expect(traduzirErro({ code: '23514', details: 'com_motivo' }).message).toBe('Informe o motivo (mínimo 3 caracteres).')
    expect(traduzirErro({ code: '23514', details: 'quantidade_valida' }).message).toBe('Quantidade inválida.')
    expect(traduzirErro({ code: '23514', details: 'nome' }).message).toBe('Informe o nome.')
    expect(traduzirErro({ code: '23514', message: 'regra X' }).message).toBe('Dados inválidos: regra X')
    expect(traduzirErro({ code: '42501', message: 'permission denied' }).message).toBe('Você não tem permissão para esta ação.')
    expect(traduzirErro({ code: '42501', message: 'row-level security' }).message).toBe('Você não tem permissão para esta ação.')
    expect(traduzirErro({ code: '42501', message: 'violates policy' }).message).toBe('Você não tem permissão para esta ação.')
    expect(traduzirErro({ code: '42501', message: 'Função específica recusou' }).message).toBe('Função específica recusou')
    expect(traduzirErro({ code: 'PGRST116' }).message).toBe('Registro não encontrado ou sem permissão para alterá-lo.')
  })

  it('pagina de mil em mil, mapeia as linhas e para na última página', async () => {
    const pagina1 = Array.from({ length: 1000 }, (_, i) => ({ id: i }))
    const consulta = vi.fn()
      .mockResolvedValueOnce({ data: pagina1, error: null })
      .mockResolvedValueOnce({ data: [{ id: 1000 }], error: null })

    const resultado = await buscarTudo(consulta, linha => Number(linha.id), 1500)

    expect(resultado).toEqual([...pagina1.map(linha => linha.id), 1000])
    expect(consulta).toHaveBeenNthCalledWith(1, 0, 999)
    expect(consulta).toHaveBeenNthCalledWith(2, 1000, 1499)
  })

  it('devolve lista vazia quando a primeira página não tem dados', async () => {
    const consulta = vi.fn().mockResolvedValue({ data: null, error: null })
    await expect(buscarTudo(consulta, linha => linha)).resolves.toEqual([])
  })

  it('interrompe a paginação quando a página vem incompleta', async () => {
    const consulta = vi.fn().mockResolvedValue({ data: [{ id: 1 }], error: null })
    await buscarTudo(consulta, linha => linha)
    expect(consulta).toHaveBeenCalledTimes(1)
  })

  it('propaga erro traduzido da consulta', async () => {
    const consulta = vi.fn().mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } })
    await expect(buscarTudo(consulta, linha => linha)).rejects.toThrow('Sem conexão com o servidor.')
  })

  it('exigir devolve os dados e lança o erro traduzido', () => {
    expect(exigir({ data: 'ok', error: null })).toBe('ok')
    expect(() => exigir({ data: null, error: { code: 'PGRST116' } })).toThrow('Registro não encontrado')
  })

  it('normaliza números nulos e preserva o armazenamento local degradado', () => {
    expect(num(null)).toBe(0)
    expect(num(undefined)).toBe(0)
    expect(num('4.5')).toBe(4.5)
    expect(numOuNulo(null)).toBeNull()
    expect(numOuNulo(undefined)).toBeNull()
    expect(numOuNulo('2')).toBe(2)

    memoria.gravar('chave', { a: 1 })
    expect(memoria.ler<{ a: number }>('chave')).toEqual({ a: 1 })
    memoria.apagar('chave')
    expect(memoria.ler('chave')).toBeNull()

    expect(memoria.ler('nao-existe')).toBeNull()
    vi.spyOn(JSON, 'parse').mockImplementationOnce(() => { throw new Error('json inválido') })
    expect(memoria.ler('quebrado')).toBeNull()

    const setItem = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('sem espaço') })
    expect(() => memoria.gravar('x', 1)).not.toThrow()
    setItem.mockRestore()

    const removeItem = vi.spyOn(localStorage, 'removeItem').mockImplementationOnce(() => { throw new Error('bloqueado') })
    expect(() => memoria.apagar('x')).not.toThrow()
    removeItem.mockRestore()
  })
})
