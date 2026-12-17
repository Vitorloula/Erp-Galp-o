import { describe, expect, it } from 'vitest'
import {
  MENSAGEM_CNPJ_INVALIDO,
  MENSAGEM_SERIE_INVALIDA,
  OPCOES_CERTIFICADO,
  OPCOES_REGIME_IBS_CBS,
  errosCadastroLocal,
  formatarCnpj,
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

describe('errosCadastroLocal', () => {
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
