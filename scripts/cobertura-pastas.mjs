import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const raizProjeto = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const raizSrc = path.join(raizProjeto, 'src')
const arquivoRelatorio = path.resolve(process.argv[2] ?? path.join(raizProjeto, 'coverage', 'coverage-final.json'))
const metricas = [
  ['lines', 'Linhas'],
  ['statements', 'Statements'],
  ['branches', 'Branches'],
  ['functions', 'Functions'],
]

function novoGrupo() {
  return {
    arquivos: new Set(),
    linhas: { cobertos: 0, total: 0 },
    statements: { cobertos: 0, total: 0 },
    branches: { cobertos: 0, total: 0 },
    functions: { cobertos: 0, total: 0 },
  }
}

function grupoDaPasta(caminhoArquivo) {
  const absoluto = path.isAbsolute(caminhoArquivo)
    ? caminhoArquivo
    : path.resolve(raizProjeto, caminhoArquivo)
  const relativo = path.relative(raizSrc, absoluto)
  if (relativo.startsWith('..') || path.isAbsolute(relativo)) return null

  const partes = relativo.split(path.sep)
  if (partes.length === 1) return 'src (arquivos diretos)'
  if (partes[0] === 'lib') return partes.length === 2 ? 'src/lib' : `src/lib/${partes[1]}`
  return `src/${partes[0]}`
}

function adicionarContadores(grupo, arquivo) {
  grupo.arquivos.add(arquivo.path)

  const linhasArquivo = new Map()
  for (const [id, instrucao] of Object.entries(arquivo.statementMap ?? {})) {
    const linha = instrucao.start.line
    linhasArquivo.set(linha, (linhasArquivo.get(linha) ?? false) || (arquivo.s?.[id] ?? 0) > 0)
  }
  grupo.linhas.total += linhasArquivo.size
  grupo.linhas.cobertos += [...linhasArquivo.values()].filter(Boolean).length

  for (const [id, contagem] of Object.entries(arquivo.s ?? {})) {
    grupo.statements.total++
    if (contagem > 0) grupo.statements.cobertos++
  }
  for (const alternativas of Object.values(arquivo.b ?? {})) {
    for (const contagem of alternativas) {
      grupo.branches.total++
      if (contagem > 0) grupo.branches.cobertos++
    }
  }
  for (const contagem of Object.values(arquivo.f ?? {})) {
    grupo.functions.total++
    if (contagem > 0) grupo.functions.cobertos++
  }
}

function percentual(cobertos, total) {
  return total ? `${((cobertos / total) * 100).toFixed(2)}%` : '0.00%'
}

try {
  const dados = JSON.parse(await readFile(arquivoRelatorio, 'utf8'))
  const pastasEsperadas = [
    'src (arquivos diretos)',
    'src/components',
    'src/contexto',
    'src/lib',
    'src/lib/admin',
    'src/lib/dados',
    'src/lib/exportar',
    'src/pages',
    'src/pdv',
  ]
  const grupos = new Map(pastasEsperadas.map(pasta => [pasta, novoGrupo()]))

  for (const arquivo of Object.values(dados)) {
    const pasta = grupoDaPasta(arquivo.path)
    if (!pasta) continue
    if (!grupos.has(pasta)) grupos.set(pasta, novoGrupo())
    adicionarContadores(grupos.get(pasta), arquivo)
  }

  const falhas = []
  console.log('| Pasta | Arquivos | Linhas | Statements | Branches | Functions |')
  console.log('|---|---:|---:|---:|---:|---:|')
  for (const [pasta, grupo] of [...grupos].sort(([a], [b]) => a.localeCompare(b))) {
    const valores = {
      lines: grupo.linhas,
      statements: grupo.statements,
      branches: grupo.branches,
      functions: grupo.functions,
    }
    const saida = metricas.map(([chave]) => percentual(valores[chave].cobertos, valores[chave].total))
    console.log(`| \`${pasta}\` | ${grupo.arquivos.size} | ${saida.join(' | ')} |`)

    if (pasta === 'src (arquivos diretos)') continue
    for (const [chave, nome] of metricas) {
      const { cobertos, total } = valores[chave]
      if (!total || (cobertos / total) * 100 < 85) {
        falhas.push(`${pasta}: ${nome} ${percentual(cobertos, total)} (mínimo 85%)`)
      }
    }
  }

  if (falhas.length) {
    console.error('\nCobertura por pasta abaixo do piso de 85%:')
    for (const falha of falhas) console.error(`- ${falha}`)
    process.exitCode = 1
  }
} catch (erro) {
  console.error(`Não foi possível ler o relatório de cobertura: ${arquivoRelatorio}`)
  console.error(erro instanceof Error ? erro.message : String(erro))
  process.exitCode = 1
}
