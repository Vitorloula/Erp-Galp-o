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

import * as empresas from './empresas'
import { sb } from './cliente'

describe('empresas, lojas, equipe e convites', () => {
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
    vi.spyOn(sb, 'rpc').mockImplementation((nome: string, params: Record<string, unknown>) => Promise.resolve(rpcHandler(nome, params)))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lista empresas e guarda a última lista no aparelho', async () => {
    const vinculos = [{ empresa_id: 'e1', nome: 'Loja A', papel: 'dono', lojas: [] }]
    rpcHandler = nome => {
      expect(nome).toBe('minhas_empresas')
      return { data: vinculos, error: null }
    }
    await expect(empresas.minhasEmpresas('u1')).resolves.toEqual(vinculos)
    expect(empresas.empresasSalvas('u1')).toEqual(vinculos)
  })

  it('usa a lista local quando a rede falha e lança se não houver cópia', async () => {
    rpcHandler = () => ({ data: null, error: { message: 'Failed to fetch' } })
    await expect(empresas.minhasEmpresas('u1')).rejects.toThrow('Sem conexão com o servidor.')

    ambiente.valores.set('galpao-empresas-u1', JSON.stringify([{ empresa_id: 'e1' }]))
    await expect(empresas.minhasEmpresas('u1')).resolves.toEqual([{ empresa_id: 'e1' }])
  })

  it('cria empresa com nome aparado e loja padrão', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('criar_empresa')
      expect(params).toEqual({ p_nome: 'Mercado', p_segmento: 'mercado', p_nome_loja: 'Loja principal' })
      return { data: 'e1', error: null }
    }
    await expect(empresas.criarEmpresa(' Mercado ', 'mercado', '  ')).resolves.toBe('e1')
    await expect(empresas.criarEmpresa('  ', 'mercado', 'Loja')).rejects.toThrow('Informe o nome da empresa.')
  })

  it('cria empresa de exemplo e lê os dados da empresa', async () => {
    rpcHandler = () => ({ data: 'e2', error: null })
    await expect(empresas.criarEmpresaExemplo()).resolves.toBe('e2')

    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: { id: 'e1', nome: 'Loja', config: {} }, error: null }
    }
    await expect(empresas.dadosEmpresa('e1')).resolves.toEqual({ id: 'e1', nome: 'Loja', config: {} })
    expect(chamadas[0]).toMatchObject({ tabela: 'empresas', filtros: [{ coluna: 'id', valor: 'e1' }] })
  })

  it('salva empresa normalizando campos e propaga erro de permissão', async () => {
    const updates: unknown[] = []
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tipo === 'update') updates.push(chamada.valores)
      return { data: { id: 'e1' }, error: null }
    }

    await empresas.salvarEmpresa('e1', { nome: ' Loja A ', razao_social: ' ', documento: '12.345.678/0001-99', config: { x: 1 } })
    expect(updates[0]).toEqual({ nome: 'Loja A', razao_social: null, documento: '12345678000199', config: { x: 1 } })
    await empresas.salvarEmpresa('e1', { nome: 'Loja A' })
    expect(updates[1]).toEqual({ nome: 'Loja A', razao_social: null, documento: null })

    await expect(empresas.salvarEmpresa('e1', { nome: ' ' })).rejects.toThrow('Informe o nome da empresa.')

    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(empresas.salvarEmpresa('e1', { nome: 'Loja' })).rejects.toThrow('Somente o dono altera os dados da empresa.')
    fromHandler = () => ({ data: null, error: { message: 'Falha comum' } })
    await expect(empresas.salvarEmpresa('e1', { nome: 'Loja' })).rejects.toThrow('Falha comum')
  })

  it('lista lojas com os campos fiscais', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [{ id: 'l1', nome: 'Matriz' }], error: null }
    }
    await expect(empresas.listarLojas('e1')).resolves.toEqual([{ id: 'l1', nome: 'Matriz' }])
    expect(chamadas[0]).toMatchObject({ tabela: 'lojas', filtros: [{ coluna: 'empresa_id', valor: 'e1' }] })
  })

  it('salva loja existente e nova, normalizando cnpj, ie e uf', async () => {
    const operacoes: Array<{ tipo: string; valores: unknown }> = []
    fromHandler = chamada => {
      operacoes.push({ tipo: chamada.tipo, valores: chamada.valores })
      return { data: { id: 'l1' }, error: null }
    }

    await empresas.salvarLoja('e1', { nome: ' Matriz ', cnpj: '12.345.678/0001-99', ie: ' 123 ', uf: 'sp', cod_municipio_ibge: '35.123-456' }, 'l1')
    await empresas.salvarLoja('e1', { nome: 'Filial', ativo: false })

    expect(operacoes[0].valores).toMatchObject({
      nome: 'Matriz',
      cnpj: '12345678000199',
      ie: '123',
      uf: 'SP',
      cod_municipio_ibge: '35123456',
      ativo: true,
    })
    expect(operacoes[1].valores).toMatchObject({ empresa_id: 'e1', nome: 'Filial' })
    await expect(empresas.salvarLoja('e1', { nome: ' ' })).rejects.toThrow('Informe o nome da loja.')

    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(empresas.salvarLoja('e1', { nome: 'Matriz' }, 'l1')).rejects.toThrow('Somente o dono altera as lojas.')
  })

  it('lista equipe combinando membros e perfis', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      if (chamada.tabela === 'membros') {
        return {
          data: [
            { usuario_id: 'u1', nome: 'Nome antigo', papel: 'dono', lojas: [], ativo: true, criado_em: 'x' },
            { usuario_id: 'u2', nome: null, papel: 'caixa', lojas: [], ativo: true, criado_em: 'y' },
            { usuario_id: 'u3', nome: null, papel: 'estoquista', lojas: [], ativo: true, criado_em: 'z' },
          ],
          error: null,
        }
      }
      return {
        data: [
          { id: 'u1', nome: 'Ana', email: 'ana@teste.com' },
          { id: 'u2', nome: 'Bia', email: null },
        ],
        error: null,
      }
    }

    await expect(empresas.listarEquipe('e1')).resolves.toEqual([
      { usuario_id: 'u1', nome: 'Ana', papel: 'dono', lojas: [], ativo: true, criado_em: 'x', email: 'ana@teste.com' },
      { usuario_id: 'u2', nome: 'Bia', papel: 'caixa', lojas: [], ativo: true, criado_em: 'y', email: null },
      { usuario_id: 'u3', nome: 'Usuário', papel: 'estoquista', lojas: [], ativo: true, criado_em: 'z', email: null },
    ])
  })

  it('traduz permissão ao alterar e remover membro', async () => {
    fromHandler = () => ({ data: null, error: { code: 'PGRST116' } })
    await expect(empresas.alterarMembro('e1', 'u1', { papel: 'caixa' })).rejects.toThrow('Somente o dono altera a equipe')
    await expect(empresas.removerMembro('e1', 'u1')).rejects.toThrow('Somente o dono remove pessoas da equipe.')
  })

  it('lista convites em ordem decrescente', async () => {
    fromHandler = chamada => {
      chamadas.push(chamada)
      return { data: [{ id: 'c1' }], error: null }
    }
    await expect(empresas.listarConvites('e1')).resolves.toEqual([{ id: 'c1' }])
    expect(chamadas[0].ordens[0]).toMatchObject({ coluna: 'criado_em', opcoes: { ascending: false } })
  })

  it('cria convite e devolve o link com o token', async () => {
    rpcHandler = (nome, params) => {
      expect(nome).toBe('criar_convite')
      expect(params).toEqual({ p_empresa: 'e1', p_papel: 'caixa', p_email: 'bia@teste.com', p_lojas: ['l1'] })
      return { data: 'a'.repeat(64), error: null }
    }
    await expect(empresas.criarConvite('e1', 'caixa', ' bia@teste.com ', ['l1']))
      .resolves.toBe(`https://erp.teste/convite#${'a'.repeat(64)}`)
  })

  it('extrai token de convite de link, trecho ou código puro', () => {
    const token = 'b'.repeat(64)
    expect(empresas.tokenDoConvite(`https://erp.teste/convite#${token}`)).toBe(token)
    expect(empresas.tokenDoConvite(`#${token.toUpperCase()}`)).toBe(token)
    expect(empresas.tokenDoConvite('texto sem token')).toBeNull()
  })

  it('cancela, consulta e aceita convite', async () => {
    const respostas: Record<string, Resposta> = {
      cancelar_convite: { data: null, error: null },
      ver_convite: { data: [{ empresa: 'Loja', papel: 'caixa', situacao: 'valido' }], error: null },
      aceitar_convite: { data: 'e1', error: null },
    }
    rpcHandler = nome => respostas[nome]
    await expect(empresas.cancelarConvite('c1')).resolves.toBeUndefined()
    await expect(empresas.verConvite('b'.repeat(64))).resolves.toEqual({ empresa: 'Loja', papel: 'caixa', situacao: 'valido' })
    await expect(empresas.aceitarConvite('b'.repeat(64))).resolves.toBe('e1')

    rpcHandler = () => ({ data: [], error: null })
    await expect(empresas.verConvite('x')).resolves.toBeNull()
    rpcHandler = () => ({ data: null, error: { message: 'Convite inválido' } })
    await expect(empresas.cancelarConvite('c1')).rejects.toThrow('Convite inválido')
  })
})
