import { describe, expect, it } from 'vitest'
import { chipsResumo } from './empresa-resumo'

const loja = (id: string, ativo = true) => ({ id, ativo })
const cadastro = (loja_id: string, situacao: 'pendente' | 'completo') => ({ loja_id, situacao })
const caixa = (ativo: boolean) => ({ ativo })

const porId = (chips: ReturnType<typeof chipsResumo>) => Object.fromEntries(chips.map(c => [c.id, c]))

describe('chipsResumo', () => {
  it('sem lojas: Nenhuma loja, sem chip fiscal e Nenhum caixa', () => {
    const chips = chipsResumo({ lojas: [], cadastros: [], caixas: [] })
    expect(chips.map(c => c.id)).toEqual(['lojas', 'caixas'])
    expect(chips[0]).toMatchObject({ id: 'lojas', rotulo: 'Nenhuma loja', tom: 'neutro', alvo: 'grupo-lojas' })
    expect(chips[1]).toMatchObject({ id: 'caixas', rotulo: 'Nenhum caixa', tom: 'neutro', alvo: 'grupo-operacao' })
  })

  it('1 loja com pendência: 1 loja ativa e Fiscal: 1 pendente (âmbar)', () => {
    const chips = porId(chipsResumo({ lojas: [loja('l1')], cadastros: [cadastro('l1', 'pendente')], caixas: [] }))
    expect(chips.lojas).toMatchObject({ rotulo: '1 loja ativa', alvo: 'grupo-lojas' })
    expect(chips.fiscal).toMatchObject({ rotulo: 'Fiscal: 1 pendente', tom: 'ambar', alvo: 'grupo-lojas' })
    expect(chips.caixas).toMatchObject({ rotulo: 'Nenhum caixa' })
  })

  it('2 pendentes: 2 lojas ativas e Fiscal: 2 pendentes', () => {
    const chips = porId(
      chipsResumo({
        lojas: [loja('l1'), loja('l2')],
        cadastros: [cadastro('l1', 'pendente'), cadastro('l2', 'pendente')],
        caixas: [],
      }),
    )
    expect(chips.lojas).toMatchObject({ rotulo: '2 lojas ativas' })
    expect(chips.fiscal).toMatchObject({ rotulo: 'Fiscal: 2 pendentes', tom: 'ambar' })
  })

  it('todas completas: Fiscal: completo (verde)', () => {
    const chips = porId(
      chipsResumo({
        lojas: [loja('l1'), loja('l2')],
        cadastros: [cadastro('l1', 'completo'), cadastro('l2', 'completo')],
        caixas: [],
      }),
    )
    expect(chips.fiscal).toMatchObject({ rotulo: 'Fiscal: completo', tom: 'verde', alvo: 'grupo-lojas' })
  })

  it('fontes null: três chips com — e destinos corretos', () => {
    const chips = chipsResumo({ lojas: null, cadastros: null, caixas: null })
    expect(chips.map(c => c.id)).toEqual(['lojas', 'fiscal', 'caixas'])
    expect(chips.map(c => c.rotulo)).toEqual(['—', '—', '—'])
    expect(chips.map(c => c.tom)).toEqual(['neutro', 'neutro', 'neutro'])
    expect(chips.map(c => c.alvo)).toEqual(['grupo-lojas', 'grupo-lojas', 'grupo-operacao'])
  })

  it('fontes resolvem em tempos diferentes: cada chip sai de — para o próprio valor', () => {
    const chips = porId(chipsResumo({ lojas: null, cadastros: null, caixas: [caixa(true), caixa(false)] }))
    expect(chips.lojas.rotulo).toBe('—')
    expect(chips.fiscal.rotulo).toBe('—')
    expect(chips.caixas).toMatchObject({ rotulo: '1 caixa ativo', alvo: 'grupo-operacao' })

    const semCadastro = porId(chipsResumo({ lojas: [loja('l1')], cadastros: null, caixas: [] }))
    expect(semCadastro.lojas.rotulo).toBe('1 loja ativa')
    expect(semCadastro.fiscal.rotulo).toBe('—')
  })

  it('caixas: conta só c.ativo === true e usa plural pt-BR', () => {
    expect(porId(chipsResumo({ lojas: [], cadastros: [], caixas: [caixa(true), caixa(false), caixa(true)] })).caixas).toMatchObject({
      rotulo: '2 caixas ativos',
      alvo: 'grupo-operacao',
    })
    expect(porId(chipsResumo({ lojas: [], cadastros: [], caixas: [caixa(true), caixa(false)] })).caixas.rotulo).toBe('1 caixa ativo')
    expect(porId(chipsResumo({ lojas: [], cadastros: [], caixas: [caixa(false), caixa(false)] })).caixas.rotulo).toBe('Nenhum caixa')
  })

  it('ignora lojas inativas e pendências de lojas inativas', () => {
    const chips = porId(
      chipsResumo({
        lojas: [loja('l1', true), loja('l2', false)],
        cadastros: [cadastro('l1', 'completo'), cadastro('l2', 'pendente')],
        caixas: [],
      }),
    )
    expect(chips.lojas.rotulo).toBe('1 loja ativa')
    expect(chips.fiscal).toMatchObject({ rotulo: 'Fiscal: completo', tom: 'verde' })

    const soInativa = chipsResumo({
      lojas: [loja('l2', false)],
      cadastros: [cadastro('l2', 'pendente')],
      caixas: [],
    })
    expect(soInativa.map(c => c.id)).toEqual(['lojas', 'caixas'])
    expect(soInativa[0].rotulo).toBe('Nenhuma loja')
  })
})
