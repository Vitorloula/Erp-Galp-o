import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  canonizarJson,
  chaveIdempotenciaPadrao,
  hashPayload,
  idempotencyKeyValida,
  montarEnderecoNotaas,
  montarPayloadNFCe,
  montarProjetoDaLoja,
  PAYLOAD_FIXTURE_DRYRUN,
  PROJETO_FIXTURE_DRYRUN,
  regimeTributarioNotaas,
  somenteDigitos,
  type ContextoEmissao,
  type SnapshotFiscalEmissao,
} from './emissao.ts'

const fixture = <T>(nome: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${nome}`, import.meta.url), 'utf8')) as T

const SNAPSHOT = fixture<SnapshotFiscalEmissao>('snapshot-fiscal.json')
const PROJETO_COM_ENDERECO = fixture<Record<string, unknown>>('golden-projeto-notaas-com-endereco.json')
const PROJETO_SEM_ENDERECO = fixture<Record<string, unknown>>('golden-projeto-notaas-sem-endereco.json')

function snapshot(alterar?: (s: SnapshotFiscalEmissao) => void): SnapshotFiscalEmissao {
  const s = structuredClone(SNAPSHOT)
  alterar?.(s)
  return s
}

const CONTEXTO: ContextoEmissao = {
  empresa_id: '11111111-1111-4111-8111-111111111111',
  loja_id: '22222222-2222-4222-8222-222222222222',
  origem: 'venda',
  origem_id: '33333333-3333-4333-8333-333333333333',
  empresa_nome: 'Empresa Teste',
  razao_social: 'EMPRESA TESTE LTDA',
  loja_nome: 'Loja Teste',
  loja_endereco: 'Rua Teste, 100',
  loja_uf: 'BA',
  loja_cod_municipio_ibge: '2918357',
  cadastro: SNAPSHOT.cadastro,
}

describe('montarPayloadNFCe — dados exclusivamente do snapshot', () => {
  it('monta o payload NFC-e modelo 65 com classificação e pagamentos congelados', () => {
    const payload = montarPayloadNFCe(snapshot())
    expect(payload).toEqual({
      modelo: 65,
      serie: 1,
      naturezaOperacao: 'Venda de mercadoria',
      items: [
        {
          codigo: '55555555-5555-4555-8555-555555555555',
          descricao: 'Produto Teste',
          ncm: '84713012',
          cfop: '5102',
          unidade: 'UN',
          quantidade: 2,
          valorUnitario: 10,
          valorTotal: 20,
          origem: 0,
          csosn: '102',
        },
      ],
      pagamentos: [{ tipoPagamento: '01', valor: 20 }],
    })
    // Nada de IBS/CBS/alíquota inventada nesta etapa.
    expect(JSON.stringify(payload)).not.toMatch(/ibscbs|aliquota|cclass/i)
  })

  it('usa CST para CRT 2/3 e inclui CPF do destinatário quando informado', () => {
    const payloadCrt3 = montarPayloadNFCe(snapshot(s => {
      s.cadastro!.crt = 3
      s.itens![0].classificacao!.cst_csosn = '00'
      s.cliente_cpf = '123.456.789-09'
    }))
    const item = (payloadCrt3.items as Record<string, unknown>[])[0]
    expect(item.cst).toBe('00')
    expect(item.csosn).toBeUndefined()
    expect(payloadCrt3.dest).toEqual({ cpf: '12345678909' })

    const payloadCrt2 = montarPayloadNFCe(snapshot(s => { s.cadastro!.crt = 2 }))
    expect((payloadCrt2.items as Record<string, unknown>[])[0].cst).toBe('102')
    expect((payloadCrt2.items as Record<string, unknown>[])[0].csosn).toBeUndefined()
  })

  it('nunca presume dado: pendência, classificação vazia, unidade ou pagamento ausente bloqueiam', () => {
    expect(() => montarPayloadNFCe(snapshot(s => { s.pendencias = ['Informe a inscrição municipal da loja (ou ISENTO).'] }))).toThrow('pendências')
    expect(() => montarPayloadNFCe(snapshot(s => { s.obrigacoes_ativas = false }))).toThrow('pendências')
    expect(() => montarPayloadNFCe(snapshot(s => { s.cadastro = null }))).toThrow('Cadastro fiscal')
    expect(() => montarPayloadNFCe(snapshot(s => { s.cadastro!.serie = null }))).toThrow('Série fiscal')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens = [] }))).toThrow('sem itens')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].pendencias = ['Classificação vencida.'] }))).toThrow('pendência fiscal')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].classificacao = null }))).toThrow('sem classificação fiscal')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].classificacao!.ncm = ' ' }))).toThrow('sem NCM')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].classificacao!.cfop = null }))).toThrow('sem CFOP')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].classificacao!.cst_csosn = '' }))).toThrow('sem CST/CSOSN')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].classificacao!.origem = 9 }))).toThrow('origem fiscal')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].unidade = null }))).toThrow('sem unidade')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].quantidade = 0 }))).toThrow('quantidade inválida')
    expect(() => montarPayloadNFCe(snapshot(s => { s.itens![0].valor_total = -1 }))).toThrow('valor total inválido')
    expect(() => montarPayloadNFCe(snapshot(s => { s.pagamentos = [] }))).toThrow('sem pagamento')
    expect(() => montarPayloadNFCe(snapshot(s => { s.pagamentos = [{ forma: 'pix', valor: 20 }] }))).toThrow('forma inválida')
    expect(() => montarPayloadNFCe(snapshot(s => { s.pagamentos = [{ forma: '01', valor: 0 }] }))).toThrow('valor inválido')
    expect(() => montarPayloadNFCe(snapshot(s => { s.cliente_cpf = '123' }))).toThrow('CPF do cliente inválido')
  })
})

describe('projeto NotaaS e fixture de homologação', () => {
  it('mapeia CRT do cadastro para regimeTributario oficial sem presumir', () => {
    expect(regimeTributarioNotaas(1)).toBe('3')
    expect(regimeTributarioNotaas(2)).toBe('3e')
    expect(regimeTributarioNotaas(3)).toBe('1')
    expect(regimeTributarioNotaas(4)).toBe('2')
    expect(() => regimeTributarioNotaas(null)).toThrow('CRT')
    expect(() => regimeTributarioNotaas(9)).toThrow('CRT')
  })

  it('monta o projeto da loja com ambiente sempre 2 (homologação) e dados do cadastro', () => {
    const projeto = montarProjetoDaLoja(CONTEXTO, SNAPSHOT.cadastro!)
    expect(projeto).toEqual({
      name: 'Loja Teste',
      cnpj: '19131243000197',
      razaoSocial: 'EMPRESA TESTE LTDA',
      ambiente: 2,
      regimeTributario: '3',
      inscricaoEstadual: 'ISENTO',
      inscricaoMunicipal: 'ISENTO',
      codigoMunicipio: '2918357',
      endereco: { logradouro: 'Rua Teste', numero: '100', uf: 'BA' },
    })
    expect(() => montarProjetoDaLoja(CONTEXTO, { ...SNAPSHOT.cadastro!, cnpj: '123' })).toThrow('CNPJ')
    expect(() => montarProjetoDaLoja(CONTEXTO, { ...SNAPSHOT.cadastro!, crt: null })).toThrow('CRT')
  })

  it('payload de criação COM endereço completo bate com o golden file da Org API', () => {
    const contextoCompleto: ContextoEmissao = {
      ...CONTEXTO,
      loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP, 01310-100',
      loja_uf: 'SP',
      loja_cod_municipio_ibge: '3550308',
      loja_cep: '01310100',
    }
    const projeto = montarProjetoDaLoja(contextoCompleto, SNAPSHOT.cadastro!)
    expect(projeto).toEqual(PROJETO_COM_ENDERECO)
    expect(projeto.endereco).toEqual({
      logradouro: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
      cep: '01310100',
    })
  })

  it('CEP: coluna lojas.cep vence o texto; texto só quando a coluna está vazia (só 8 dígitos)', () => {
    const enderecoEsperado = {
      logradouro: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
      cep: '01310100',
    }
    // 1) CEP na coluna, texto sem CEP (bate com o golden file do T-065).
    const contextoColuna: ContextoEmissao = {
      ...CONTEXTO,
      loja_nome: 'Loja Teste',
      loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP',
      loja_uf: 'SP',
      loja_cod_municipio_ibge: '3550308',
      loja_cep: '01310100',
    }
    const projetoColuna = montarProjetoDaLoja(contextoColuna, SNAPSHOT.cadastro!)
    expect(projetoColuna).toEqual(PROJETO_COM_ENDERECO)
    expect(montarEnderecoNotaas(contextoColuna)).toEqual(enderecoEsperado)

    // 2) CEP só no texto (coluna vazia/nula).
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP, 01310-100',
        loja_uf: 'SP',
        loja_cep: null,
      }),
    ).toEqual(enderecoEsperado)
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP, 01310-100',
        loja_uf: 'SP',
        loja_cep: '   ',
      }),
    ).toEqual(enderecoEsperado)

    // 3) Ambos: a coluna vence, e o CEP do texto não vaza para a cidade/bairro.
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP, 99999-999',
        loja_uf: 'SP',
        loja_cep: '01310100',
      }),
    ).toEqual(enderecoEsperado)

    // 4) Nenhum: endereco sai sem cep (nada inventado) e coluna inválida não vira dado.
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP',
        loja_uf: 'SP',
        loja_cep: null,
      }),
    ).toEqual({
      logradouro: 'Avenida Paulista',
      numero: '1000',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
    })
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP',
        loja_uf: 'SP',
        loja_cep: '123',
      }),
    ).not.toHaveProperty('cep')
    // Coluna preenchida (mesmo inválida) não cai no CEP do texto: coluna vence.
    expect(
      montarEnderecoNotaas({
        loja_endereco: 'Avenida Paulista, 1000, Bela Vista, São Paulo/SP, 99999-999',
        loja_uf: 'SP',
        loja_cep: '123',
      }),
    ).not.toHaveProperty('cep')
  })

  it('payload de criação SEM endereço/UF não inclui o campo endereco e bate com o golden file', () => {
    const contextoSemEndereco: ContextoEmissao = {
      ...CONTEXTO,
      loja_endereco: null,
      loja_uf: null,
      loja_cod_municipio_ibge: null,
    }
    const projeto = montarProjetoDaLoja(contextoSemEndereco, SNAPSHOT.cadastro!)
    expect(projeto).toEqual(PROJETO_SEM_ENDERECO)
    expect('endereco' in projeto).toBe(false)
    expect('codigoMunicipio' in projeto).toBe(false)
  })

  it('endereço da loja de homologação (texto livre com "TESTE - ... Cidade/UF") vira endereco estruturado', () => {
    const contextoQa: ContextoEmissao = {
      ...CONTEXTO,
      loja_nome: 'TESTE QA HOMOLOGACAO 2 (fixture - Joao Dourado/BA)',
      loja_endereco: 'TESTE - Rua Fixture Homologacao, 100, Centro, Joao Dourado/BA',
      loja_uf: 'BA',
      loja_cod_municipio_ibge: '2918357',
    }
    const cadastroQa = { ...SNAPSHOT.cadastro!, cnpj: '20251230000130' }
    const projeto = montarProjetoDaLoja(contextoQa, cadastroQa)
    expect(projeto.ambiente).toBe(2)
    expect(projeto.codigoMunicipio).toBe('2918357')
    expect(projeto.endereco).toEqual({
      logradouro: 'TESTE - Rua Fixture Homologacao',
      numero: '100',
      bairro: 'Centro',
      cidade: 'Joao Dourado',
      uf: 'BA',
    })
    expect('cep' in (projeto.endereco ?? {})).toBe(false)
  })

  it('endereço: campo faltante não vai no payload e nada é inventado (UF/IBGE/cidade)', () => {
    // Só a coluna uf preenchida: envia apenas uf, sem rua/cidade inventadas.
    expect(montarEnderecoNotaas({ loja_endereco: null, loja_uf: 'ba' })).toEqual({ uf: 'BA' })
    // Rua e número sem UF: não deriva UF do IBGE nem cidade do código IBGE.
    const semUf = montarProjetoDaLoja(
      { ...CONTEXTO, loja_endereco: 'Rua Teste, 100', loja_uf: null, loja_cod_municipio_ibge: '2918357' },
      SNAPSHOT.cadastro!,
    )
    expect(semUf.endereco).toEqual({ logradouro: 'Rua Teste', numero: '100' })
    expect(semUf.codigoMunicipio).toBe('2918357')
    expect('uf' in (semUf.endereco ?? {})).toBe(false)
    // "Natal" é cidade, não UF AL; e UF inválida ('XX') fica de fora.
    expect(montarEnderecoNotaas({ loja_endereco: 'Rua Teste, 100, Centro, Natal', loja_uf: 'XX' })).toEqual({
      logradouro: 'Rua Teste',
      numero: '100',
      bairro: 'Centro',
      cidade: 'Natal',
    })
    // Complemento e CEP (com prefixo "CEP", normalizado só para dígitos) entram quando presentes.
    expect(
      montarEnderecoNotaas({ loja_endereco: 'Rua X, 10, Bloco B, Centro, São Paulo - SP, CEP 01310-100', loja_uf: 'SP' }),
    ).toEqual({
      logradouro: 'Rua X',
      numero: '10',
      complemento: 'Bloco B',
      bairro: 'Centro',
      cidade: 'São Paulo',
      uf: 'SP',
      cep: '01310100',
    })
    // Texto vazio/espaços e UF inválida não geram endereco nenhum.
    expect(montarEnderecoNotaas({ loja_endereco: '   ', loja_uf: '  ' })).toBeUndefined()
  })

  it('fixture de dryRun é claramente marcada como teste e nunca traz CST/alíquota inventada', () => {
    expect(PROJETO_FIXTURE_DRYRUN.ambiente).toBe(2)
    expect(PROJETO_FIXTURE_DRYRUN.name).toContain('FIXTURE HOMOLOGACAO')
    expect(PROJETO_FIXTURE_DRYRUN.name).toContain('NAO USAR EM PRODUCAO')
    expect(PROJETO_FIXTURE_DRYRUN.cnpj).toBe('19131243000197')
    expect(JSON.stringify(PAYLOAD_FIXTURE_DRYRUN)).toContain('FIXTURE HOMOLOGACAO')
    expect(JSON.stringify(PAYLOAD_FIXTURE_DRYRUN)).not.toMatch(/cst|csosn|aliquota|cclass|ibscbs/i)
    expect(PAYLOAD_FIXTURE_DRYRUN.modelo).toBe(65)
  })

  it('idempotência: chave padrão dentro do formato e hash canônico estável', async () => {
    const chave = chaveIdempotenciaPadrao('venda', CONTEXTO.origem_id)
    expect(chave).toBe(`erp:venda:${CONTEXTO.origem_id}:1`)
    expect(idempotencyKeyValida(chave)).toBe(true)
    expect(idempotencyKeyValida('curta')).toBe(false)
    expect(idempotencyKeyValida('com espaço na chave')).toBe(false)

    expect(canonizarJson({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe('{"a":[2,{"c":3,"d":4}],"b":1}')
    expect(canonizarJson({ a: [1, 2] })).not.toBe(canonizarJson({ a: [2, 1] }))
    const h1 = await hashPayload({ a: 1, b: { d: 2, c: 3 } })
    const h2 = await hashPayload({ b: { c: 3, d: 2 }, a: 1 })
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[0-9a-f]{64}$/)
    expect(await hashPayload({ a: 1, b: { c: 3, d: 4 } })).not.toBe(h1)
  })

  it('somenteDigitos normaliza CNPJ/CPF/IBGE', () => {
    expect(somenteDigitos('19.131.243/0001-97')).toBe('19131243000197')
    expect(somenteDigitos(null)).toBe('')
  })
})
