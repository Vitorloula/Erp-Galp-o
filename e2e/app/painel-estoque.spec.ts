import { ehCelular, expect, linhasEstoque, test, valorKpi } from '../base.ts'

/** Lê a cor computada em OKLCH; aceita oklch(...) ou rgb(...) (tokens hex são serializados em rgb). */
function oklchDaCor(cor: string): [number, number, number] | null {
  const ok = cor.match(/oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)/i)
  if (ok) return [Number(ok[1]), Number(ok[2]), Number(ok[3])]
  const rgb = cor.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
  if (!rgb) return null
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const [r, g, b] = [lin(Number(rgb[1])), lin(Number(rgb[2])), lin(Number(rgb[3]))]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const croma = Math.hypot(a, bb)
  const matiz = ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360
  return [L, croma, matiz]
}

// Empresa de exemplo (mesmos dados da antiga demonstração): 12 produtos; 2 lotes vencidos, 3 vencendo em 30 dias,
// 2 produtos zerados e 6 lotes em dia (13 linhas no estoque).

test.describe('Painel', () => {
  test('mostra indicadores e lista do que precisa de atenção', async ({ page }) => {
    await page.goto('/painel')

    // D1 (T-055): "Produtos com saldo" é banner estático — valor lido por texto,
    // e a navegação do botão antigo virou o link "Ver disponibilidade".
    // O parágrafo do banner divide o valor ("10") e o total ("de 12 cadastrados")
    // em nós diferentes: lê o <p> inteiro, não o <span> interno.
    await expect(page.getByText('Produtos com saldo')).toBeVisible()
    await expect(page.locator('p', { hasText: /de \d+ cadastrados/ })).toContainText('10 de 12 cadastrados')
    // Há dois links "Ver disponibilidade" no Painel (o do card "Atenção na loja" também):
    // a navegação assertada é a da própria seção "Produtos e disponibilidade".
    await page.getByRole('region', { name: 'Produtos e disponibilidade' }).getByRole('link', { name: 'Ver disponibilidade' }).click()
    await expect(page).toHaveURL(/\/estoque/)
    await expect(linhasEstoque(page)).toHaveCount(13)
    await page.goto('/painel')

    expect(await valorKpi(page.getByRole('button', { name: /Para repor/ }))).toBe(0)
    expect(await valorKpi(page.getByRole('button', { name: /Vencidos/ }))).toBe(2)
    expect(await valorKpi(page.getByRole('button', { name: /Vencem em 30 dias/ }))).toBe(3)
    expect(await valorKpi(page.getByRole('button', { name: /Estoque zerado/ }))).toBe(2)

    // D2 (T-055): cap intencional de 5 na "Atenção na loja". Vermelhos primeiro
    // (vencido, depois zerado), amarelos por ordem de vencimento. O corte fica
    // provado pela consistência: o tile diz 3 vencendo e só 1 cabe no top-5.
    const atencao = page.locator('[data-atencao]')
    await expect(atencao).toHaveCount(5)
    expect(await atencao.evaluateAll(els => els.map(e => e.getAttribute('data-situacao')))).toEqual([
      'vencido', 'vencido', 'zerado', 'zerado', 'vencendo',
    ])
    // Cores continuam valendo (D2): no Painel a situação é marcada pelo badge do item
    // (vermelho vencido/zerado, âmbar vencendo) — as classes linha-* são da tabela do Estoque.
    await expect(atencao.first().locator('span.rounded-full')).toHaveClass(/text-erro/)
    await expect(atencao.nth(4).locator('span.rounded-full')).toHaveClass(/text-alerta/)

    // O 1º vencendo do top-5 é o mesmo lote que abre primeiro em ?filtro=vencendo
    // (ordenação por validade) — amarra o card ao estoque sem fixar nome por data.
    const nomeVencendo = await atencao.nth(4).locator('p').first().textContent()
    await page.goto('/estoque?filtro=vencendo')
    // D2.3: a comparação é com o estoque ordenado POR VALIDADE — a ordem padrão da
    // tela é por nome, e o card do Painel prioriza o vencimento mais próximo.
    await page.getByLabel('Ordenar por').selectOption('validade')
    await expect(linhasEstoque(page).first()).toContainText(nomeVencendo ?? '')
    await page.goto('/painel')

    await expect(page.locator('[data-mov]')).toHaveCount(5)

    // D4 (T-055): card "Resumo de hoje" com região nomeada e rótulos atuais.
    const resultado = page.getByRole('region', { name: 'Resumo de hoje' })
    await expect(resultado).toContainText('Vendas hoje')
    await expect(resultado).toContainText('Lucro bruto')
    await expect(resultado).toContainText('Margem')
    await expect(resultado).toContainText('R$ 0,00')
    await expect(resultado).toContainText('Sem vendas concluídas hoje')

    // T-061: o bloco fiscal do Painel aparece; sem vendas hoje ele explica o estado e leva à Conferência.
    const blocoFiscal = page.locator('main').getByRole('link', { name: /Conferência fiscal/ })
    await expect(blocoFiscal).toBeVisible()
    await expect(blocoFiscal).toContainText('Nenhuma venda concluída hoje para conferir.')
    await expect(blocoFiscal).toContainText('Dia conferido')
    await blocoFiscal.click()
    await expect(page).toHaveURL(/\/fiscal$/)
  })

  test('indicadores levam ao estoque já filtrado', async ({ page }) => {
    await page.goto('/painel')
    await page.getByRole('button', { name: /Vencidos/ }).click()
    await expect(page).toHaveURL(/\/estoque\?filtro=vencido/)
    await expect(linhasEstoque(page)).toHaveCount(2)

    await page.goto('/painel')
    await page.getByRole('button', { name: /Estoque zerado/ }).click()
    await expect(linhasEstoque(page)).toHaveCount(2)
    await expect(linhasEstoque(page).first()).toContainText('Sem estoque')
  })

  test('item de atenção abre o produto', async ({ page }) => {
    // D3 (T-055): o destino coberto é "a atenção roteia para o produto certo" —
    // um item de cada situação do top-5 (vencido, zerado, vencendo), com o nome
    // lido do próprio card; o h1 aberto tem que ser do mesmo produto.
    for (const indice of [0, 2, 4]) {
      await page.goto('/painel')
      const item = page.locator('[data-atencao]').nth(indice)
      await expect(item).toBeVisible()
      const nome = await item.locator('p').first().textContent()
      await item.click()
      await expect(page.getByRole('heading', { level: 1, name: nome ?? '' })).toBeVisible()
    }
  })

  test('atalhos rápidos do celular', async ({ page }, info) => {
    test.skip(!ehCelular(info), 'atalhos aparecem só no celular')
    await page.goto('/painel')
    // O card "Ações rápidas" tem outro link "Entrada": os atalhos testados são a
    // grade inferior do celular, a que contém "Escanear baixa" (único na página).
    const gradeCelular = page.getByRole('link', { name: 'Escanear baixa' }).locator('..')
    await gradeCelular.getByRole('link', { name: 'Entrada', exact: true }).click()
    await expect(page).toHaveURL(/tipo=entrada/)
    await expect(page.getByRole('button', { name: 'Entrada', exact: true })).toHaveClass(/bg-papel/)
    await page.goto('/painel')
    await page.getByRole('link', { name: 'Saída manual' }).click()
    await expect(page).toHaveURL(/tipo=saida$/)
    await page.goto('/painel')
    await page.getByRole('link', { name: 'Escanear baixa' }).click()
    await expect(page.getByRole('dialog', { name: 'Escanear código de barras' })).toBeVisible()
  })
})

test.describe('Estoque', () => {
  test('filtros por situação com contadores', async ({ page }) => {
    await page.goto('/estoque')
    const contagens = { Todos: 13, Vencidos: 2, Zerados: 2, 'Vencem em 30 dias': 3, 'Em dia': 6 }
    for (const [nome, n] of Object.entries(contagens)) {
      const chip = page.getByRole('button', { name: new RegExp('^' + nome) })
      await expect(chip).toContainText(String(n))
      await chip.click()
      await expect(linhasEstoque(page)).toHaveCount(n)
    }
    await expect(page).toHaveURL(/filtro=ok/)
  })

  test('linhas vermelhas e amarelas seguem o padrão da empresa', async ({ page }) => {
    await page.goto('/estoque')
    await expect(linhasEstoque(page)).toHaveCount(13)
    for (const linha of await linhasEstoque(page).all()) {
      const sit = await linha.getAttribute('data-situacao')
      await expect(linha).toHaveClass(new RegExp(`linha-${sit}`))
      const fundo = await linha.evaluate(e => getComputedStyle(e).backgroundColor)
      const [, croma, matiz] = oklchDaCor(fundo) ?? []
      if (sit === 'vencido' || sit === 'zerado') {
        expect(croma, `fundo colorido (${sit}): ${fundo}`).toBeGreaterThan(0.005)
        expect(matiz, `fundo vermelho (${sit}): ${fundo}`).toBeLessThan(40)
      } else if (sit === 'vencendo') {
        expect(matiz, `fundo amarelo: ${fundo}`).toBeGreaterThan(60)
        expect(matiz, `fundo amarelo: ${fundo}`).toBeLessThan(110)
      }
    }
    // Validade no formato amigável "set./26"
    const textos = await linhasEstoque(page).filter({ hasText: 'Atrazina' }).allInnerTexts()
    expect(textos.join(' ')).toMatch(/[a-z]{3}\.\/\d{2}/)
  })

  test('busca, categoria e ordenação por validade', async ({ page }) => {
    await page.goto('/estoque')
    await page.getByLabel('Buscar').fill('glif')
    await expect(linhasEstoque(page)).toHaveCount(1)
    await expect(linhasEstoque(page)).toContainText('Glifosato 480 SL')

    await page.getByLabel('Buscar').fill('7891000000083') // código de barras do MAP
    await expect(linhasEstoque(page)).toHaveCount(1)
    await expect(linhasEstoque(page)).toContainText('MAP 11-52-00')

    await page.getByLabel('Buscar').fill('')
    await page.getByLabel('Categoria').selectOption({ label: 'Fertilizante' })
    await expect(linhasEstoque(page)).toHaveCount(5)

    await page.getByLabel('Categoria').selectOption('')
    await page.getByLabel('Ordenar por').selectOption('validade')
    await expect(linhasEstoque(page).first()).toContainText('Atrazina 500 SC') // venceu há 9 dias
    await expect(linhasEstoque(page).nth(1)).toContainText('Fertilizante foliar Boro') // venceu há 3 dias
    await expect(linhasEstoque(page).nth(2)).toContainText('Tiametoxam')

    await page.getByLabel('Ordenar por').selectOption('situacao')
    expect(await linhasEstoque(page).evaluateAll(els => els.slice(0, 5).map(e => e.getAttribute('data-situacao')))).toEqual([
      'vencido', 'vencido', 'zerado', 'zerado', 'vencendo',
    ])
  })

  test('clicar na linha abre o produto', async ({ page }) => {
    await page.goto('/estoque')
    await linhasEstoque(page).filter({ hasText: 'Óleo mineral' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Óleo mineral adjuvante' })).toBeVisible()

    // D3 (T-055): o roteamento do Mancozebe — fora do cap de 5 do Painel — segue
    // coberto por aqui: busca 'manco' → 1 linha → clique abre o produto.
    await page.goto('/estoque')
    await page.getByLabel('Buscar').fill('manco')
    await expect(linhasEstoque(page)).toHaveCount(1)
    await linhasEstoque(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Mancozebe 800 WP' })).toBeVisible()
  })

  test('botão Baixa já abre a saída com o lote escolhido', async ({ page }, info) => {
    test.skip(ehCelular(info), 'botão Baixa fica na tabela do computador')
    await page.goto('/estoque?filtro=vencido')
    await linhasEstoque(page).filter({ hasText: 'Atrazina' }).getByRole('link', { name: 'Baixa' }).click()
    await expect(page).toHaveURL(/tipo=saida&produto=.+&lote=/)
    await expect(page.getByRole('radio', { name: /AT2401/ })).toBeChecked()
    await expect(page.getByText(/este lote está/)).toContainText('vencido')
  })
})
