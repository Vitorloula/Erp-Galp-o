/**
 * Construtor de consultas falso para os testes da camada de dados.
 * Fica fora de `src/` de propósito: é ferramenta de teste, não código do app,
 * e não entra no denominador de cobertura.
 */
export interface Resposta {
  data: unknown
  error: { message?: string; code?: string; details?: string | null } | null
  count?: number | null
}

export interface Chamada {
  tabela: string
  tipo: 'select' | 'insert' | 'update' | 'delete'
  colunas?: string
  valores?: unknown
  filtros: Array<{ metodo: string; coluna: string; valor: unknown }>
  ordens: Array<{ coluna: string; opcoes: unknown }>
  intervalo?: [number, number]
  limite?: number
  unico?: 'single' | 'maybeSingle'
}

export type Manipulador = (chamada: Chamada) => Resposta | Promise<Resposta>

export function consultaFalsa(tabela: string, manipulador: Manipulador) {
  const chamada: Chamada = { tabela, tipo: 'select', filtros: [], ordens: [] }
  const consulta: Record<string, unknown> = {}
  const encadear = (metodo: string) =>
    function (...args: unknown[]) {
      if (metodo === 'eq' || metodo === 'gte' || metodo === 'lte' || metodo === 'in' || metodo === 'is' || metodo === 'not')
        chamada.filtros.push({ metodo, coluna: args[0] as string, valor: args[1] })
      else if (metodo === 'order') chamada.ordens.push({ coluna: args[0] as string, opcoes: args[1] })
      else if (metodo === 'range') chamada.intervalo = [args[0] as number, args[1] as number]
      else if (metodo === 'limit') chamada.limite = args[0] as number
      else if (metodo === 'single' || metodo === 'maybeSingle') chamada.unico = metodo
      else if (metodo === 'select') chamada.colunas = args[0] as string
      else if (metodo === 'insert' || metodo === 'update') {
        chamada.tipo = metodo
        chamada.valores = args[0]
      } else if (metodo === 'delete') chamada.tipo = 'delete'
      return consulta
    }
  for (const metodo of ['select', 'insert', 'update', 'delete', 'eq', 'in', 'gte', 'lte', 'is', 'not', 'order', 'range', 'limit', 'single', 'maybeSingle'])
    consulta[metodo] = encadear(metodo)
  consulta.then = (resolver: (r: Resposta) => unknown, rejeitar?: (e: unknown) => unknown) =>
    Promise.resolve().then(() => manipulador(chamada)).then(resolver, rejeitar)
  return consulta as unknown as {
    select: (colunas: string) => typeof consulta
    insert: (valores: unknown) => typeof consulta
    update: (valores: unknown) => typeof consulta
    delete: () => typeof consulta
    eq: (coluna: string, valor: unknown) => typeof consulta
    in: (coluna: string, valores: unknown[]) => typeof consulta
    gte: (coluna: string, valor: unknown) => typeof consulta
    lte: (coluna: string, valor: unknown) => typeof consulta
    is: (coluna: string, valor: unknown) => typeof consulta
    not: (coluna: string, operador: string, valor: unknown) => typeof consulta
    order: (coluna: string, opcoes?: unknown) => typeof consulta
    range: (de: number, ate: number) => typeof consulta
    limit: (valor: number) => typeof consulta
    single: () => typeof consulta
    maybeSingle: () => typeof consulta
    then: (resolver: (r: Resposta) => unknown, rejeitar?: (e: unknown) => unknown) => Promise<unknown>
  }
}
