import { describe, expect, it } from 'vitest'
import {
  MENSAGEM_CEP_INVALIDO,
  MENSAGEM_CNPJ_INVALIDO,
  MENSAGEM_IBGE_INVALIDO,
  MENSAGEM_SERIE_INVALIDA,
  MENSAGEM_UF_INVALIDA,
  OPCOES_CERTIFICADO,
  OPCOES_REGIME_IBS_CBS,
  errosCadastroLocal,
  formatarCep,
  formatarCnpj,
  ufValida,
} from './fiscal-cadastro'

describe('formatarCnpj', () => {
  it('formata 14 dígitos no padrão 00.000.000/0000-00', () => {
    expect(formatarCnpj('19131243000197')).toBe('19.131.243/0001-97')
    expect(formatarCnpj('00000000000101')).toBe('00.000.000/0001-01')
  })

  it('aceita entrada já mascarada e normaliza de novo', () => {
    expect(formatarCnpj('19.131.243/0001-97')).toBe('19.131.243/0001-97')
    expect(formatarCnpj(' 19 131 243 0001 97 ')).toBe('19.131.243/0001-97')
  })

  it('devolve o texto original quando não tem 14 dígitos (inválido ou incompleto)', () => {
    expect(formatarCnpj('123')).toBe('123')
    expect(formatarCnpj('')).toBe('')
    expect(formatarCnpj('abc')).toBe('abc')
    expect(formatarCnpj('19.131.243/0001-9')).toBe('19.131.243/0001-9')
  })
})

describe('opções do cadastro fiscal', () => {
  it('mapeia os valores de banco do certificado para os rótulos da tela', () => {
    expect(OPCOES_CERTIFICADO.map(o => [o.valor, o.rotulo])).toEqual([
      ['certificado_a1', 'Certificado A1'],
      ['procuracao_rfb', 'Procuração RFB'],
    ])
    expect(OPCOES_CERTIFICADO.every(o => o.ajuda.includes('.pfx') && o.ajuda.includes('nunca recebe'))).toBe(true)
  })

  it('mapeia os valores de banco do regime de IBS/CBS para os rótulos da tela', () => {
    expect(OPCOES_REGIME_IBS_CBS.map(o => [o.valor, o.rotulo])).toEqual([
      ['simples_das', 'Simples Nacional (DAS)'],
      ['regular_opcao', 'Simples — Opção Regular'],
      ['regime_normal', 'Regime Normal'],
    ])
    expect(OPCOES_REGIME_IBS_CBS.every(o => o.ajuda.includes('contador'))).toBe(true)
  })
})

describe('formatarCep', () => {
  it('formata 8 dígitos no padrão 00000-000', () => {
    expect(formatarCep('44750000')).toBe('44750-000')
    expect(formatarCep('01310100')).toBe('01310-100')
  })

  it('aceita entrada já mascarada e normaliza de novo', () => {
    expect(formatarCep('44750-000')).toBe('44750-000')
    expect(formatarCep(' 44 750 000 ')).toBe('44750-000')
  })

  it('devolve o texto original quando não tem 8 dígitos (inválido ou incompleto)', () => {
    expect(formatarCep('12345')).toBe('12345')
    expect(formatarCep('')).toBe('')
    expect(formatarCep('abc')).toBe('abc')
    expect(formatarCep('44750-00')).toBe('44750-00')
  })
})

describe('ufValida', () => {
  it('aceita as 27 UFs canônicas em qualquer caixa e recusa o resto', () => {
    expect(ufValida('BA')).toBe(true)
    expect(ufValida(' ba ')).toBe(true)
    expect(ufValida('XX')).toBe(false)
    expect(ufValida('')).toBe(false)
    expect(ufValida('Natal')).toBe(false)
  })
})

describe('errosCadastroLocal', () => {
  it('espelha os textos exatos de UF, IBGE e CEP do banco', () => {
    expect(errosCadastroLocal({ uf: 'XX' })).toEqual({ uf: MENSAGEM_UF_INVALIDA })
    expect(errosCadastroLocal({ ibge: '123' })).toEqual({ ibge: MENSAGEM_IBGE_INVALIDO })
    expect(errosCadastroLocal({ ibge: '12345678' })).toEqual({ ibge: MENSAGEM_IBGE_INVALIDO })
    expect(errosCadastroLocal({ cep: '12345' })).toEqual({ cep: MENSAGEM_CEP_INVALIDO })
    expect(errosCadastroLocal({ cep: '44750-00' })).toEqual({ cep: MENSAGEM_CEP_INVALIDO })
  })

  it('aceita UF, IBGE e CEP preenchidos corretamente e não erra campo vazio', () => {
    expect(errosCadastroLocal({ uf: 'ba', ibge: '2918357', cep: '44750-000' })).toEqual({})
    expect(errosCadastroLocal({ uf: '  ', ibge: '', cep: null })).toEqual({})
  })

  it('usa o texto exato do gatilho para CNPJ inválido', () => {
    expect(errosCadastroLocal({ cnpj: '123' })).toEqual({ cnpj: MENSAGEM_CNPJ_INVALIDO })
    expect(errosCadastroLocal({ cnpj: '19.131.243/0001-9' })).toEqual({ cnpj: MENSAGEM_CNPJ_INVALIDO })
  })

  it('usa o texto exato do gatilho para série fora de 1 a 999', () => {
    expect(errosCadastroLocal({ serie: '0' })).toEqual({ serie: MENSAGEM_SERIE_INVALIDA })
    expect(errosCadastroLocal({ serie: '1000' })).toEqual({ serie: MENSAGEM_SERIE_INVALIDA })
    expect(errosCadastroLocal({ serie: '1.5' })).toEqual({ serie: MENSAGEM_SERIE_INVALIDA })
    expect(errosCadastroLocal({ serie: 'abc' })).toEqual({ serie: MENSAGEM_SERIE_INVALIDA })
  })

  it('aceita CNPJ de 14 dígitos e série de 1 a 999', () => {
    expect(errosCadastroLocal({ cnpj: '19.131.243/0001-97', serie: '1' })).toEqual({})
    expect(errosCadastroLocal({ cnpj: '19131243000197', serie: 999 })).toEqual({})
  })

  it('campo vazio não é erro local (é pendência da view, não bloqueia homologação)', () => {
    expect(errosCadastroLocal({})).toEqual({})
    expect(errosCadastroLocal({ cnpj: null, serie: null })).toEqual({})
    expect(errosCadastroLocal({ cnpj: '  ', serie: '' })).toEqual({})
  })
})
