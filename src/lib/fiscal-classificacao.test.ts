import { describe, expect, it } from 'vitest'
import {
  MENSAGEM_CFOP,
  MENSAGEM_CODIGO_OBRIGATORIO,
  MENSAGEM_CODIGOS_INCOMPLETOS,
  MENSAGEM_CST_CSOSN,
  MENSAGEM_FONTE,
  MENSAGEM_NCM,
  MENSAGEM_VIGENCIA_INICIO,
  MENSAGEM_VIGENCIA_ORDEM,
  OPCOES_ORIGEM_CLASSIFICACAO,
  classificacaoResumo,
  errosClassificacaoLocal,
  versaoCorrente,
  type FormularioClassificacao,
} from './fiscal-classificacao'
import type { FiscalClassificacao } from './tipos'

const formValido = (extra: Partial<FormularioClassificacao> = {}): FormularioClassificacao => ({
  codigo: 'FAMILIA-TESTE',
  crt: 1,
  regime_ibs_cbs: 'simples_das',
  ncm: '12345678',
  cfop: '5102',
  cst_csosn: '102',
  origem: 0,
  cst_ibs_cbs: 'DADO-CONTADOR-CST',
  cclass_trib: 'DADO-CONTADOR-CLASSTRIB',
  vigente_de: '2026-01-01',
  vigente_ate: '',
  fonte: 'DADO-CONTADOR-FONTE',
  ...extra,
})

const linha = (extra: Partial<FiscalClassificacao> = {}): FiscalClassificacao => ({
  id: 'c1',
  empresa_id: 'e1',
  codigo: 'FAMILIA-A',
  versao: 1,
  situacao: 'ativa',
  crt: 1,
  regime_ibs_cbs: 'simples_das',
  ncm: '12345678',
  cfop: '5102',
  cst_csosn: '102',
  origem: 0,
  cst_ibs_cbs: 'DADO-CONTADOR-CST',
  cclass_trib: 'DADO-CONTADOR-CCLASSTRIB',
  vigente_de: '2026-01-01',
  vigente_ate: null,
  fonte: 'DADO-CONTADOR-FONTE',
  criado_em: '2026-01-01T10:00:00Z',
  ...extra,
})

describe('errosClassificacaoLocal', () => {
  it('aceita um formulário completo e válido', () => {
    expect(errosClassificacaoLocal(formValido())).toEqual({})
    expect(OPCOES_ORIGEM_CLASSIFICACAO.map(o => o.rotulo)).toEqual(['0 — Nacional', '1 — Importada'])
  })

  it('exige NCM 8, CFOP 4 e CSOSN 3 apenas com dígitos (achado H-5)', () => {
    expect(errosClassificacaoLocal(formValido({ ncm: '12345' }))).toEqual({ ncm: MENSAGEM_NCM })
    expect(errosClassificacaoLocal(formValido({ ncm: '1234567A' }))).toEqual({ ncm: MENSAGEM_NCM })
    expect(errosClassificacaoLocal(formValido({ cfop: '510' }))).toEqual({ cfop: MENSAGEM_CFOP })
    expect(errosClassificacaoLocal(formValido({ cfop: '5A02' }))).toEqual({ cfop: MENSAGEM_CFOP })
    expect(errosClassificacaoLocal(formValido({ cst_csosn: '10' }))).toEqual({ cst_csosn: MENSAGEM_CST_CSOSN })
    expect(errosClassificacaoLocal(formValido({ cst_csosn: '1A2' }))).toEqual({ cst_csosn: MENSAGEM_CST_CSOSN })
  })

  it('valida código, vigência, fonte e códigos obrigatórios ausentes', () => {
    expect(errosClassificacaoLocal({})).toMatchObject({
      codigo: MENSAGEM_CODIGO_OBRIGATORIO,
      crt: MENSAGEM_CODIGOS_INCOMPLETOS,
      regime_ibs_cbs: MENSAGEM_CODIGOS_INCOMPLETOS,
      ncm: MENSAGEM_CODIGOS_INCOMPLETOS,
      cfop: MENSAGEM_CODIGOS_INCOMPLETOS,
      cst_csosn: MENSAGEM_CODIGOS_INCOMPLETOS,
      origem: MENSAGEM_CODIGOS_INCOMPLETOS,
      cst_ibs_cbs: MENSAGEM_CODIGOS_INCOMPLETOS,
      cclass_trib: MENSAGEM_CODIGOS_INCOMPLETOS,
      vigente_de: MENSAGEM_VIGENCIA_INICIO,
      fonte: MENSAGEM_FONTE,
    })
    expect(errosClassificacaoLocal(formValido({ vigente_de: '2026-02-01', vigente_ate: '2026-01-31' }))).toEqual({
      vigente_ate: MENSAGEM_VIGENCIA_ORDEM,
    })
    expect(errosClassificacaoLocal(formValido({ vigente_de: '2026-02-01', vigente_ate: '2026-02-01' }))).toEqual({})
    expect(errosClassificacaoLocal(formValido({ vigente_ate: '2026-12-31' }))).toEqual({})
  })
})

describe('versaoCorrente', () => {
  it('escolhe a maior versão ativa e usável hoje por família', () => {
    const rows = [
      linha({ id: 'v1', codigo: 'FAMILIA-A', versao: 1, vigente_de: '2026-01-01' }),
      linha({ id: 'v2', codigo: 'FAMILIA-A', versao: 2, vigente_de: '2026-06-01' }),
      linha({ id: 'b1', codigo: 'FAMILIA-B', versao: 1, vigente_de: '2026-01-01' }),
    ]
    expect(versaoCorrente(rows, '2026-07-01').map(r => r.id)).toEqual(['v2', 'b1'])
    // Antes da v2 começar, a v1 ainda é a usável hoje.
    expect(versaoCorrente(rows, '2026-03-01').map(r => r.id)).toEqual(['v1', 'b1'])
  })

  it('exclui pendente, futura, vencida e versão inferior', () => {
    const rows = [
      linha({ id: 'pendente', codigo: 'FAMILIA-A', versao: 9, situacao: 'pendente' }),
      linha({ id: 'futura', codigo: 'FAMILIA-A', versao: 8, vigente_de: '2027-01-01' }),
      linha({ id: 'vencida', codigo: 'FAMILIA-A', versao: 7, vigente_de: '2025-01-01', vigente_ate: '2026-01-01' }),
      linha({ id: 'atual', codigo: 'FAMILIA-A', versao: 2, vigente_de: '2026-01-01', vigente_ate: '2026-12-31' }),
      linha({ id: 'antiga', codigo: 'FAMILIA-A', versao: 1, vigente_de: '2025-01-01' }),
      linha({ id: 'sem-data', codigo: 'FAMILIA-A', versao: 10, vigente_de: null }),
      linha({ id: 'outra-vencida', codigo: 'FAMILIA-B', versao: 1, vigente_de: '2025-01-01', vigente_ate: '2025-12-31' }),
    ]
    expect(versaoCorrente(rows, '2026-07-01').map(r => r.id)).toEqual(['atual'])
  })
})

describe('classificacaoResumo', () => {
  it('monta chips só com os códigos preenchidos', () => {
    expect(classificacaoResumo(linha())).toEqual([
      { rotulo: 'NCM', valor: '12345678' },
      { rotulo: 'CFOP', valor: '5102' },
      { rotulo: 'CSOSN', valor: '102' },
      { rotulo: 'CST IBS-CBS', valor: 'DADO-CONTADOR-CST' },
      { rotulo: 'cClassTrib', valor: 'DADO-CONTADOR-CCLASSTRIB' },
    ])
    expect(classificacaoResumo(linha({ cfop: null, cst_ibs_cbs: null, cclass_trib: '  ' }))).toEqual([
      { rotulo: 'NCM', valor: '12345678' },
      { rotulo: 'CSOSN', valor: '102' },
    ])
  })
})
