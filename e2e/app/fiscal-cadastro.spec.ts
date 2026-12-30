import type { Page } from '@playwright/test'
import { adicionarMembro, entrarComo } from '../apoio/supabase.ts'
import { expect, semRolagemHorizontal, test, toast } from '../base.ts'

async function preencherCadastroCompleto(page: Page) {
  await page.getByLabel('CNPJ da loja').fill('19131243000197')
  await page.getByLabel('Inscrição Estadual (IE)').fill('ISENTO')
  await page.getByLabel('Inscrição Municipal (IM)').fill('ISENTO')
  await page.getByLabel('Série fiscal').fill('1')
  await page.getByLabel('Certificado ou procuração').selectOption('certificado_a1')
  await page.getByLabel('Regime de IBS/CBS').selectOption('simples_das')
  await page.getByLabel('Regime tributário (como paga imposto)').selectOption('1')
}

test.describe('Cadastro fiscal da loja', () => {
  test('dono vê o cadastro fiscal pendente e a Conferência fiscal para loja nova', async ({ page }) => {
    await page.goto('/empresa')
    await expect(page.getByRole('heading', { name: 'Cadastro fiscal da loja' })).toBeVisible()
    // T-061: com FISCAL_ATIVO=true a seção Conferência fiscal (#fiscal) aparece na mesma tela.
    const conferencia = page.locator('#fiscal')
    await expect(conferencia.getByRole('heading', { name: 'Conferência fiscal' })).toBeVisible()
    await expect(conferencia).toContainText('Regime não configurado')

    await page.getByRole('button', { name: 'Nova loja' }).click()
    const modal = page.getByRole('dialog', { name: 'Nova loja' })
    await modal.getByLabel('Nome da loja *').fill('Filial Fiscal')
    await modal.getByRole('button', { name: 'Salvar' }).click()
    await expect(toast(page, 'Loja Filial Fiscal criada.')).toBeVisible()

    const secao = page.locator('#cadastro-fiscal')
    await secao.getByLabel('Loja', { exact: true }).selectOption({ label: 'Filial Fiscal' })
    await expect(secao.getByText('Cadastro incompleto (7)')).toBeVisible()
    await expect(secao.getByText('Complete o cadastro fiscal.')).toBeVisible()
    await expect(secao.getByRole('listitem').filter({ hasText: 'Informe a inscrição municipal da loja (ou ISENTO).' })).toBeVisible()
    await expect(secao.getByRole('listitem').filter({ hasText: 'Informe o CNPJ da loja.' })).toBeVisible()
    await expect(secao.getByLabel('Inscrição Municipal (IM)')).toHaveValue('')
    await expect(secao.getByLabel('Certificado ou procuração')).toHaveValue('')
  })

  test('preenche o cadastro fiscal, salva e vira Cadastro completo', async ({ page, supabase }) => {
    await page.goto('/empresa')
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByText(/Cadastro incompleto \(7\)/)).toBeVisible()
    await preencherCadastroCompleto(page)
    await secao.getByRole('button', { name: 'Salvar cadastro fiscal' }).click()
    await expect(toast(page, 'Cadastro fiscal salvo.')).toBeVisible()
    await expect(secao.getByText('Cadastro completo')).toBeVisible()
    await expect(secao.getByText('Informe a inscrição municipal da loja (ou ISENTO).')).toHaveCount(0)
    await expect(secao.getByLabel('CNPJ da loja')).toHaveValue('19.131.243/0001-97')

    // Persistiu no banco (PATCH em lojas) com os campos fiscais e regime_confirmado_em.
    const patches = supabase
      .chamadas('PATCH', '/rest/v1/lojas')
      .map(p => p.corpo as Record<string, unknown>)
      .filter(corpo => corpo?.im === 'ISENTO')
    expect(patches.length).toBeGreaterThanOrEqual(1)
    expect(patches.at(-1)).toMatchObject({
      cnpj: '19131243000197',
      ie: 'ISENTO',
      im: 'ISENTO',
      serie_fiscal: 1,
      certificado_ou_procuracao: 'certificado_a1',
      regime_ibs_cbs: 'simples_das',
      crt: 1,
      ambiente_fiscal: 'homologacao',
    })
    expect(typeof patches.at(-1)!.regime_confirmado_em).toBe('string')

    await page.reload()
    await expect(secao.getByText('Cadastro completo')).toBeVisible()
    await expect(secao.getByLabel('CNPJ da loja')).toHaveValue('19.131.243/0001-97')
    await expect(secao.getByLabel('Série fiscal')).toHaveValue('1')
    await expect(secao.getByLabel('Regime de IBS/CBS')).toHaveValue('simples_das')
  })

  test('CNPJ inválido: erro local, foco no campo e nenhuma chamada ao banco', async ({ page, supabase }) => {
    await page.goto('/empresa')
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByText(/Cadastro incompleto \(7\)/)).toBeVisible()
    const campo = secao.getByLabel('CNPJ da loja')
    await campo.fill('123')
    await secao.getByRole('button', { name: 'Salvar cadastro fiscal' }).click()
    await expect(secao.getByText('CNPJ da loja inválido: informe os 14 dígitos.')).toBeVisible()
    await expect(campo).toBeFocused()
    expect(supabase.chamadas('PATCH', '/rest/v1/lojas')).toHaveLength(0)
  })

  test('produção fica bloqueada com pendência e libera quando o cadastro fica completo', async ({ page }) => {
    await page.goto('/empresa')
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByText(/Cadastro incompleto \(7\)/)).toBeVisible()
    await secao.getByLabel('Ambiente da nota').selectOption('producao')
    await expect(secao.getByText('A produção fica bloqueada até o cadastro ficar completo.')).toBeVisible()
    const botao = secao.getByRole('button', { name: 'Salvar cadastro fiscal' })
    await expect(botao).toBeDisabled()
    await expect(botao).toHaveAttribute('aria-describedby', 'cf-aviso-producao')

    await preencherCadastroCompleto(page)
    await expect(botao).toBeEnabled()
    await expect(secao.getByText('A produção fica bloqueada até o cadastro ficar completo.')).toHaveCount(0)
    await botao.click()
    await expect(toast(page, 'Cadastro fiscal salvo.')).toBeVisible()
    await expect(secao.getByText('Cadastro completo')).toBeVisible()
    await page.reload()
    await expect(secao.getByText('Cadastro completo')).toBeVisible()
    await expect(secao.getByLabel('Ambiente da nota')).toHaveValue('producao')
  })

  test('caixa (não-dono) vê os campos desabilitados e a nota de permissão', async ({ page, servidor, conta }) => {
    const caixa = await adicionarMembro(servidor, conta.usuarioId, conta.empresaId, 'caixa', 'Caixa Fiscal')
    await entrarComo(page, servidor, caixa.usuarioId)
    await page.goto('/empresa')
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByText(/Cadastro incompleto \(7\)/)).toBeVisible()
    await expect(secao.getByLabel('Inscrição Municipal (IM)')).toBeDisabled()
    await expect(secao.getByLabel('CNPJ da loja')).toBeDisabled()
    await expect(secao.getByText('Somente o dono preenche o cadastro fiscal da loja.')).toBeVisible()
    await expect(secao.getByRole('button', { name: 'Salvar cadastro fiscal' })).toHaveCount(0)
  })

  test('em 390 px a seção não tem rolagem horizontal e os campos são alcançáveis', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/empresa')
    const secao = page.locator('#cadastro-fiscal')
    await expect(secao.getByText(/Cadastro incompleto \(7\)/)).toBeVisible()
    await semRolagemHorizontal(page)
    await preencherCadastroCompleto(page)
    const botao = secao.getByRole('button', { name: 'Salvar cadastro fiscal' })
    await botao.scrollIntoViewIfNeeded()
    await botao.click()
    await expect(toast(page, 'Cadastro fiscal salvo.')).toBeVisible()
    await expect(secao.getByText('Cadastro completo')).toBeVisible()
    await semRolagemHorizontal(page)
  })
})
