import { describe, expect, it } from 'vitest'
import {
  dataPlanilha,
  detectarSeparador,
  lerArquivo,
  lerCSV,
  mapearLinhas,
  modeloCSV,
  normalizarCabecalho,
  numeroPlanilha,
} from './importacao'

describe('importação de catálogo', () => {
  it('lê CSV com ponto e vírgula, aspas, quebra de linha e BOM', () => {
    const csv = '\uFEFFnome;preco_venda;observacao\r\n"Produto; especial";10,50;"linha 1\nlinha 2"\r\nOutro;2;ok\r\n'
    expect(lerCSV(csv)).toEqual([
      ['nome', 'preco_venda', 'observacao'],
      ['Produto; especial', '10,50', 'linha 1\nlinha 2'],
      ['Outro', '2', 'ok'],
    ])
  })

  it('detecta vírgula como separador quando o cabeçalho usa vírgula', () => {
    expect(lerCSV('nome,unidade\nArroz,kg\n')).toEqual([
      ['nome', 'unidade'],
      ['Arroz', 'kg'],
    ])
  })

  it('converte números brasileiros e datas', () => {
    expect(numeroPlanilha('R$ 1.234,56')).toBe(1234.56)
    expect(numeroPlanilha('32,90')).toBe(32.9)
    expect(numeroPlanilha('1234.56')).toBe(1234.56)
    expect(dataPlanilha('31/12/2027')).toBe('2027-12-31')
    expect(dataPlanilha('2027-01-05')).toBe('2027-01-05')
  })

  it('mapeia colunas, códigos, lote, validade e mínimo', () => {
    const tabela = lerCSV(
      'Produto;SKU;EAN;Grupo;Unidade;Preço;Mínimo;Quantidade;Lote;Validade;Controla estoque;Rastreio\n' +
        'Atrazina;A001;7891234567890;Defensivo;L;32,90;10;100;AT-1;31/12/2027;sim;lote\n',
    )
    const r = mapearLinhas(tabela)
    expect(r.erros).toEqual([])
    expect(r.linhas).toHaveLength(1)
    expect(r.linhas[0]).toMatchObject({
      linha: 2,
      nome: 'Atrazina',
      codigo_interno: 'A001',
      categoria: 'Defensivo',
      unidade: 'L',
      preco_venda: 32.9,
      estoque_minimo: 10,
      quantidade: 100,
      lote: 'AT-1',
      validade: '2027-12-31',
      controla_estoque: true,
      rastreio: 'lote',
    })
    expect(r.linhas[0].codigos[0]).toMatchObject({ codigo: '07891234567890', fator: 1 })
  })

  it('rejeita linhas inválidas sem derrubar o arquivo e aponta a linha', () => {
    const tabela = lerCSV(
      'nome;unidade;preco_venda;quantidade;codigo_interno\n' +
        ';L;10;1;A1\n' +
        'Produto;xx;10;1;A2\n' +
        'Produto 2;un;abc;1;A3\n' +
        'Produto 3;un;10;-1;A4\n' +
        'Produto 4;un;10;1;A5\n' +
        'Produto 5;un;10;1;A5\n',
    )
    const r = mapearLinhas(tabela)
    expect(r.linhas).toHaveLength(1)
    expect(r.linhas[0].nome).toBe('Produto 4')
    expect(r.erros).toHaveLength(5)
    expect(r.erros[0]).toContain('Linha 2')
    expect(r.erros[4]).toContain('código interno A5 repetido')
  })

  it('deixa o lote opcional para saldo sem lote; o banco decide o que fazer', () => {
    const r = mapearLinhas(lerCSV('nome;quantidade;rastreio\nProduto;5;lote\n'))
    expect(r.erros).toEqual([])
    expect(r.linhas[0]).toMatchObject({ quantidade: 5, rastreio: 'lote', lote: '' })
  })

  it('aceita mais de um código na mesma célula e descarta a linha com código repetido', () => {
    const tabela = [
      ['nome', 'codigo_barras'],
      ['Produto A', '7890000000011, 7890000000028'],
      ['Produto B', '7890000000011'],
      ['Produto C', '7890000000028'],
    ]
    const r = mapearLinhas(tabela)
    expect(r.linhas).toHaveLength(1)
    expect(r.linhas[0].codigos).toHaveLength(2)
    expect(r.erros).toHaveLength(2)
    expect(r.erros[0]).toContain('código de barras 7890000000011 repetido')
    expect(r.erros[1]).toContain('código de barras 7890000000028 repetido')
  })

  it('lê a primeira aba de um XLSX', async () => {
    const ExcelJS = (await import('exceljs')).default
    const pasta = new ExcelJS.Workbook()
    const aba = pasta.addWorksheet('Catálogo')
    aba.addRow(['nome', 'unidade', 'preco_venda', 'quantidade', 'validade'])
    aba.addRow(['Produto XLSX', 'kg', 12.5, 3, new Date(Date.UTC(2027, 11, 31))])
    const buffer = await pasta.xlsx.writeBuffer()
    const arquivo = { name: 'catalogo.xlsx', arrayBuffer: async () => buffer } as unknown as File

    const r = mapearLinhas(await lerArquivo(arquivo))
    expect(r.erros).toEqual([])
    expect(r.linhas[0]).toMatchObject({
      nome: 'Produto XLSX',
      unidade: 'kg',
      preco_venda: 12.5,
      quantidade: 3,
      validade: '2027-12-31',
    })
  }, 20_000)

  it('o modelo CSV volta a ser importável', () => {
    const r = mapearLinhas(lerCSV(modeloCSV()))
    expect(r.erros).toEqual([])
    expect(r.linhas).toHaveLength(1)
    expect(r.linhas[0].nome).toBe('Produto exemplo')
  })

  it('normaliza cabeçalhos e detecta tab fora de aspas', () => {
    expect(normalizarCabecalho('  Código de Barras  ')).toBe('codigo_de_barras')
    expect(detectarSeparador('"coluna;com ponto e vírgula"\tvalor')).toBe('\t')
    expect(detectarSeparador('a,b;c')).toBe(';')
  })

  it('lê aspas duplicadas e descarta linhas vazias no CSV', () => {
    expect(lerCSV('nome;observacao\n"Produto ""A""";"texto;com separador"\n\n;;\n')).toEqual([
      ['nome', 'observacao'],
      ['Produto "A"', 'texto;com separador'],
    ])
  })

  it('lê CSV, TSV e TXT e recusa formatos não suportados', async () => {
    const arquivo = (name: string, conteudo: string) => ({
      name,
      text: async () => conteudo,
    }) as unknown as File

    await expect(lerArquivo(arquivo('CATALOGO.CSV', 'nome;unidade\nArroz;kg')))
      .resolves.toEqual([['nome', 'unidade'], ['Arroz', 'kg']])
    await expect(lerArquivo(arquivo('catalogo.tsv', 'nome\tunidade\nArroz\tkg')))
      .resolves.toEqual([['nome', 'unidade'], ['Arroz', 'kg']])
    await expect(lerArquivo(arquivo('catalogo.txt', 'nome,unidade\nArroz,kg')))
      .resolves.toEqual([['nome', 'unidade'], ['Arroz', 'kg']])
    await expect(lerArquivo({ name: 'catalogo.pdf' } as File))
      .rejects.toThrow('Envie um arquivo .xlsx ou .csv.')
  })

  it('retorna vazio quando o XLSX não tem abas', async () => {
    const ExcelJS = (await import('exceljs')).default
    const arquivo = {
      name: 'vazio.xlsx',
      arrayBuffer: async () => await new ExcelJS.Workbook().xlsx.writeBuffer(),
    } as unknown as File

    await expect(lerArquivo(arquivo)).resolves.toEqual([])
  })

  it('converte números e datas válidas e rejeita valores fora do formato', () => {
    expect(numeroPlanilha(undefined)).toBeNull()
    expect(numeroPlanilha(' R$ 1.234,56 ')).toBe(1234.56)
    expect(numeroPlanilha('2,5')).toBe(2.5)
    expect(numeroPlanilha('2.5')).toBe(2.5)
    expect(numeroPlanilha('')).toBeNull()
    expect(numeroPlanilha('1,2,3')).toBeNull()
    expect(numeroPlanilha('Infinity')).toBeNull()

    expect(dataPlanilha(null)).toBeNull()
    expect(dataPlanilha('')).toBeNull()
    expect(dataPlanilha('5/2/2027')).toBe('2027-02-05')
    expect(dataPlanilha('45000.5')).toBe('2023-03-15')
    expect(dataPlanilha('20000')).toBeNull()
    expect(dataPlanilha('60000')).toBeNull()
    expect(dataPlanilha('2027.02.31')).toBeNull()
  })

  it('valida colunas opcionais e usa defaults sem descartar uma linha válida', () => {
    const r = mapearLinhas([
      ['nome', 'quantidade', 'lote', 'validade', 'controla_estoque', 'rastreio'],
      ['Produto A', '', '', '', '', ''],
      ['Produto B', '0', 'LT-2', '2027-01-03', 'não', 'série'],
      ['Produto C', '0', '', '', 'talvez', 'desconhecido'],
    ])

    expect(r.erros).toEqual([])
    expect(r.linhas).toMatchObject([
      { unidade: 'un', quantidade: 0, controla_estoque: true, rastreio: 'nenhum' },
      { quantidade: 0, lote: 'LT-2', validade: '2027-01-03', controla_estoque: false, rastreio: 'serie' },
      { controla_estoque: true, rastreio: 'nenhum' },
    ])
  })

  it('lê a coluna opcional de classificação fiscal sem inventar valor quando vazia', () => {
    const r = mapearLinhas(lerCSV('nome;classificacao_fiscal\nProduto A;CODIGO-CONTADOR-TESTE\nProduto B;\n'))
    expect(r.erros).toEqual([])
    expect(r.linhas[0].classificacao_fiscal_codigo).toBe('CODIGO-CONTADOR-TESTE')
    expect(r.linhas[1].classificacao_fiscal_codigo).toBeUndefined()
  })

  it('informa cabeçalho, nome, mínimo, embalagem, validade e quantidade inválidos', () => {
    expect(mapearLinhas([]).erros).toEqual(['A planilha precisa ter o cabeçalho e pelo menos uma linha de produto.'])
    expect(mapearLinhas([['unidade'], ['kg']]).erros).toEqual(['A planilha precisa ter a coluna "nome".'])

    const validar = (coluna: string, valor: string) => mapearLinhas([
      ['nome', coluna],
      ['Produto', valor],
    ])
    expect(mapearLinhas([['nome'], ['']]).erros[0]).toContain('informe o nome')
    expect(validar('estoque_minimo', '-1').erros[0]).toContain('estoque mínimo inválido')
    expect(validar('conteudo_embalagem', '0').erros[0]).toContain('conteúdo por embalagem inválido')
    expect(validar('validade', 'data inválida').erros[0]).toContain('validade inválida')
    expect(validar('quantidade', '-1').erros[0]).toContain('quantidade inicial não pode ser negativa')
  })
})
