import type { Page } from '@playwright/test'
import { adicionarMembro, entrarComo } from '../apoio/supabase.ts'
import { ehCelular, expect, semRolagemHorizontal, test, toast } from '../base.ts'

const navDaEmpresa = (page: Page) => page.getByRole('navigation', { name: 'Seções da empresa' })
const resumoDaEmpresa = (page: Page) => page.getByRole('region', { name: 'Resumo da empresa' })

test.describe('Redesign da tela Empresa (T-060)', () => {
  test('mostra a navegação com 4 grupos, os grupos no DOM e o indicador inicial em Empresa', async ({ page }) => {
    await page.goto('/empresa')
    const nav = navDaEmpresa(page)
    await expect(nav).toBeVisible()
    await expect(nav.getByRole('button')).toHaveCount(4)
    for (const rotulo of ['Empresa', 'Lojas e fiscal', 'Operação', 'Plano e conta']) {
      await expect(nav.getByRole('button', { name: rotulo, exact: true })).toBeVisible()
    }
    for (const id of ['grupo-empresa', 'grupo-lojas', 'grupo-operacao', 'grupo-conta']) {
      await expect(page.locator(`#${id}`)).toBeAttached()
    }
    await expect(nav.getByRole('button', { name: 'Empresa', exact: true })).toHaveAttribute('aria-current', 'true')
    await expect(nav.locator('[aria-current="true"]')).toHaveCount(1)

    // Aceite da spec: link direto com âncora posiciona no cartão com o título visível.
    await page.goto('/empresa#cadastro-fiscal')
    await expect(page.getByRole('heading', { name: 'Cadastro fiscal da loja' })).toBeInViewport()
    await expect.poll(async () => nav.getByRole('button', { name: 'Lojas e fiscal', exact: true }).getAttribute('aria-current')).toBe('true')
  })

  test('clicar em Plano e conta rola até Assinatura, foca o grupo e atualiza o indicador', async ({ page }) => {
    await page.goto('/empresa')
    const nav = navDaEmpresa(page)
    const botao = nav.getByRole('button', { name: 'Plano e conta', exact: true })
    await botao.click()
    await expect(page.getByRole('heading', { name: 'Assinatura' })).toBeInViewport()
    await expect(page.locator('#grupo-conta')).toBeFocused()
    await expect.poll(async () => botao.getAttribute('aria-current')).toBe('true')
    await expect(nav.locator('[aria-current="true"]')).toHaveCount(1)
  })

  test('resumo sai de Nenhuma loja para 1 loja ativa e Fiscal: 1 pendente ao criar Filial A sem recarregar', async ({ page, servidor, conta }) => {
    // Cria uma empresa nova pelo fluxo existente. Toda empresa nasce com uma loja
    // ("Loja principal") e um caixa; para exercitar o estado "Nenhuma loja" no
    // resumo, a única loja é desativada enquanto o app já está aberto (o contexto
    // mantém a loja ativa; a tela /empresa relê a lista de lojas ao abrir).
    await page.goto('/empresas/nova')
    await page.getByLabel('Nome da empresa *').fill('Empresa Resumo')
    await page.getByText('Mercadinho / conveniência').click()
    await page.getByRole('button', { name: /Criar empresa/ }).click()
    await expect(toast(page, 'Empresa Empresa Resumo criada. Bom trabalho!')).toBeVisible()

    // Deixa o app assentar o contexto da empresa nova antes de desativar a loja:
    // em CI lento, o SQL chegava enquanto o app ainda resolvia o acesso e a tela
    // caía no aviso "sem loja ativa" (mesma espera do spec de equipe-empresa).
    await expect(page.getByText('Produtos com saldo')).toBeVisible()

    const [nova] = await servidor.sql<{ id: string }>(
      `select id from public.empresas where nome = 'Empresa Resumo' and criado_por = $1 order by criado_em desc limit 1`,
      [conta.usuarioId],
    )
    expect(nova?.id).toBeTruthy()
    await servidor.sql(`update public.lojas set ativo = false where empresa_id = $1`, [nova.id])

    // Vai para /empresa pela navegação do app (sem recarregar a página inteira).
    if (ehCelular(test.info())) {
      await page.getByRole('navigation').last().getByRole('link', { name: 'Mais', exact: true }).click()
      await page.getByRole('link', { name: /^Empresa/ }).click()
    } else {
      await page.locator('aside').getByRole('link', { name: 'Empresa' }).click()
    }
    await expect(page).toHaveURL(/\/empresa$/)

    const resumo = resumoDaEmpresa(page)
    await expect(resumo.getByText('Nenhuma loja')).toBeVisible()
    await expect(resumo.getByText('1 caixa ativo')).toBeVisible()
    await expect(resumo.getByText(/^Fiscal:/)).toHaveCount(0)

    // Cria a Filial A pelo fluxo existente, sem recarregar a página.
    await page.getByRole('button', { name: 'Nova loja' }).click()
    const modal = page.getByRole('dialog', { name: 'Nova loja' })
    await modal.getByLabel('Nome da loja *').fill('Filial A')
    await modal.getByRole('button', { name: 'Salvar' }).click()
    await expect(toast(page, 'Loja Filial A criada.')).toBeVisible()

    await expect(resumo.getByText('1 loja ativa')).toBeVisible()
    await expect(resumo.getByText('Fiscal: 1 pendente')).toBeVisible()
    await expect(resumo.getByText('Nenhuma loja')).toHaveCount(0)
    await expect(page).toHaveURL(/\/empresa$/)
  })

  test('não-dono navega pelos grupos, vê o resumo e encontra os campos desabilitados', async ({ page, servidor, conta }) => {
    const caixa = await adicionarMembro(servidor, conta.usuarioId, conta.empresaId, 'caixa', 'Caixa Redesign')
    await entrarComo(page, servidor, caixa.usuarioId)
    await page.goto('/empresa')

    const nav = navDaEmpresa(page)
    await expect(nav).toBeVisible()
    const resumo = resumoDaEmpresa(page)
    await expect(resumo).toBeVisible()
    await expect(resumo.getByText('1 loja ativa')).toBeVisible()
    await expect(resumo.getByText('Fiscal: 1 pendente')).toBeVisible()

    // Dados da empresa: somente leitura para quem não é dono.
    await expect(page.getByLabel('Nome *', { exact: true })).toBeDisabled()

    // A âncora #cadastro-fiscal fica alcançável pelo grupo Lojas e fiscal.
    const botaoLojas = nav.getByRole('button', { name: 'Lojas e fiscal', exact: true })
    await botaoLojas.click()
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByRole('heading', { name: 'Cadastro fiscal da loja' })).toBeInViewport()
    await expect(secao.getByLabel('CNPJ da loja')).toBeDisabled()
    await expect(secao.getByText('Somente o dono preenche o cadastro fiscal da loja.')).toBeVisible()
    await expect(page.locator('#grupo-lojas')).toBeFocused()
    await expect.poll(async () => botaoLojas.getAttribute('aria-current')).toBe('true')

    // Regras de operação: campos bloqueados e sem botão de salvar para não-dono.
    await nav.getByRole('button', { name: 'Operação', exact: true }).click()
    await expect(page.getByLabel('Alerta de vencimento (dias)')).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Salvar regras' })).toHaveCount(0)
  })

  test('em 390 px não há rolagem horizontal e Operação rola até Caixas (PDV)', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/empresa')
    const nav = navDaEmpresa(page)
    await expect(nav).toBeVisible()
    await expect(nav.getByRole('button')).toHaveCount(4)
    await semRolagemHorizontal(page)

    const botaoOperacao = nav.getByRole('button', { name: 'Operação', exact: true })
    await botaoOperacao.click()
    await expect(page.getByRole('heading', { name: 'Caixas (PDV)' })).toBeInViewport()
    await expect(page.locator('#grupo-operacao')).toBeFocused()
    await expect.poll(async () => botaoOperacao.getAttribute('aria-current')).toBe('true')
    await semRolagemHorizontal(page)
  })
})
