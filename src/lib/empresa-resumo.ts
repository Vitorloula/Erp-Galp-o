import type { Caixa } from './dados/vendas'
import type { CadastroFiscalLoja, Loja } from './tipos'

/** Grupos de destino dos chips do resumo (ids das seções da página /empresa). */
export type AlvoResumo = 'grupo-lojas' | 'grupo-operacao'
export type TomResumo = 'neutro' | 'verde' | 'ambar'
export type IdChipResumo = 'lojas' | 'fiscal' | 'caixas'

export interface ChipResumo {
  id: IdChipResumo
  /** Texto exibido no chip; `—` enquanto a fonte não resolveu. */
  rotulo: string
  tom: TomResumo
  alvo: AlvoResumo
}

type LojaResumo = Pick<Loja, 'id' | 'ativo'>
type CadastroResumo = Pick<CadastroFiscalLoja, 'loja_id' | 'situacao'>
type CaixaResumo = Pick<Caixa, 'ativo'>

const TRACO = '—'

/**
 * Monta os chips do resumo da tela /empresa a partir das mesmas fontes dos cartões.
 * Função pura: não busca dados, não conhece a UI e degrada para `—` quando a fonte
 * ainda não resolveu (null). Os textos são próprios do resumo e não repetem os
 * textos dos cartões (regra anti-duplicação da spec).
 */
export function chipsResumo({
  lojas,
  cadastros,
  caixas,
}: {
  lojas: readonly LojaResumo[] | null
  cadastros: readonly CadastroResumo[] | null
  caixas: readonly CaixaResumo[] | null
}): ChipResumo[] {
  const chips: ChipResumo[] = []

  // Lojas: só as ativas entram na contagem.
  if (lojas === null) {
    chips.push({ id: 'lojas', rotulo: TRACO, tom: 'neutro', alvo: 'grupo-lojas' })
  } else {
    const ativas = lojas.filter(l => l.ativo).length
    chips.push({
      id: 'lojas',
      rotulo: ativas === 0 ? 'Nenhuma loja' : ativas === 1 ? '1 loja ativa' : `${ativas} lojas ativas`,
      tom: 'neutro',
      alvo: 'grupo-lojas',
    })
  }

  // Fiscal: só aparece com pelo menos uma loja ativa; conta pendências das lojas ativas.
  if (lojas === null) {
    chips.push({ id: 'fiscal', rotulo: TRACO, tom: 'neutro', alvo: 'grupo-lojas' })
  } else {
    const ativas = lojas.filter(l => l.ativo)
    if (ativas.length > 0) {
      if (cadastros === null) {
        chips.push({ id: 'fiscal', rotulo: TRACO, tom: 'neutro', alvo: 'grupo-lojas' })
      } else {
        const pendentes = ativas.filter(l => cadastros.some(c => c.loja_id === l.id && c.situacao === 'pendente')).length
        chips.push({
          id: 'fiscal',
          rotulo: pendentes === 0 ? 'Fiscal: completo' : pendentes === 1 ? 'Fiscal: 1 pendente' : `Fiscal: ${pendentes} pendentes`,
          tom: pendentes === 0 ? 'verde' : 'ambar',
          alvo: 'grupo-lojas',
        })
      }
    }
  }

  // Caixas: o chip fala de "ativos"; o cartão mostra ativos e inativos.
  if (caixas === null) {
    chips.push({ id: 'caixas', rotulo: TRACO, tom: 'neutro', alvo: 'grupo-operacao' })
  } else {
    const ativos = caixas.filter(c => c.ativo === true).length
    chips.push({
      id: 'caixas',
      rotulo: ativos === 0 ? 'Nenhum caixa' : ativos === 1 ? '1 caixa ativo' : `${ativos} caixas ativos`,
      tom: 'neutro',
      alvo: 'grupo-operacao',
    })
  }

  return chips
}
