import type { Locator } from '@playwright/test'
import { etapaProduto } from '../apoio/etapas.ts'
import { expect, semRolagemHorizontal, test, toast } from '../base.ts'

async function preencherClassificacao(
  modal: Locator,
  opcoes: { codigo?: string; ncm?: string; cfop?: string; cst?: string; vigenteDe?: string } = {},
) {
  if (opcoes.codigo !== undefined) await modal.getByLabel('Código da família').fill(opcoes.codigo)
  await modal.getByLabel('CRT da classificação').selectOption('1')
  await modal.getByLabel('Regime de IBS/CBS').selectOption('simples_das')
  await modal.getByLabel('NCM').fill(opcoes.ncm ?? '12345678')
  await modal.getByLabel('CFOP').fill(opcoes.cfop ?? '5102')
  await modal.getByLabel('CST / CSOSN').fill(opcoes.cst ?? '102')
  await modal.getByLabel('Origem da mercadoria').selectOption('0')
  await modal.getByLabel('CST de IBS/CBS').fill('D001')
  await modal.getByLabel('cClassTrib').fill('123456')
  await modal.getByLabel('Vigência a partir de').fill(opcoes.vigenteDe ?? '2026-01-01')
  await modal.getByLabel('Fonte da regra').fill('Matriz fiscal do contador')
  await modal.getByRole('checkbox', { name: /Confirmo que esses códigos foram aprovados pelo contador/ }).check()
}

test.describe('Classificação fiscal (T-066)', () => {
  test('cartão vazio e criação de família completa pela UI vira Ativa v1', async ({ page }) => {
    await page.goto('/empresa#classificacoes')
    const cartao = page.locator('#classificacoes')
    await expect(cartao.getByRole('heading', { name: 'Classificação fiscal' })).toBeVisible()
    await expect(cartao.getByText('Nenhuma classificação cadastrada')).toBeVisible()

    await cartao.getByRole('button', { name: 'Nova classificação' }).click()
    const modal = page.getByRole('dialog', { name: 'Nova classificação' })
    await expect(modal.getByRole('button', { name: 'Salvar classificação' })).toBeDisabled()
    await preencherClassificacao(modal, { codigo: 'FAMILIA-E2E' })
    await modal.getByRole('button', { name: 'Salvar classificação' }).click()

    await expect(toast(page, 'Classificação fiscal criada.')).toBeVisible()
    await expect(modal).toBeHidden()
    await expect(cartao.getByText('FAMILIA-E2E')).toBeVisible()
    await expect(cartao.getByText('Ativa')).toBeVisible()
    await expect(cartao.getByText(/v1 · desde 01\/01\/2026/)).toBeVisible()
    await expect(cartao.getByText('Matriz fiscal do contador')).toBeVisible()
    await expect(cartao.getByText('NCM 12345678')).toBeVisible()
  })

  test('NCM 12345: erro local exato, sem INSERT na rede', async ({ page, supabase }) => {
    await page.goto('/empresa#classificacoes')
    const cartao = page.locator('#classificacoes')
    await cartao.getByRole('button', { name: 'Nova classificação' }).click()
    const modal = page.getByRole('dialog', { name: 'Nova classificação' })
    await preencherClassificacao(modal, { codigo: 'FAMILIA-NCM-RUIM', ncm: '12345' })
    await modal.getByRole('button', { name: 'Salvar classificação' }).click()

    await expect(modal.getByText('NCM deve ter 8 dígitos.')).toBeVisible()
    await expect(modal.getByLabel('NCM')).toBeFocused()
    expect(supabase.chamadas('POST', '/rest/v1/fiscal_classificacao')).toHaveLength(0)
  })

  test('Nova versão registra v2, histórico mostra as duas versões e o cartão passa a mostrar v2', async ({ page }) => {
    await page.goto('/empresa#classificacoes')
    const cartao = page.locator('#classificacoes')
    await cartao.getByRole('button', { name: 'Nova classificação' }).click()
    let modal = page.getByRole('dialog', { name: 'Nova classificação' })
    await preencherClassificacao(modal, { codigo: 'FAMILIA-E2E', vigenteDe: '2026-01-01' })
    await modal.getByRole('button', { name: 'Salvar classificação' }).click()
    await expect(toast(page, 'Classificação fiscal criada.')).toBeVisible()

    await cartao.getByRole('button', { name: 'Nova versão' }).click()
    modal = page.getByRole('dialog', { name: 'Nova versão de FAMILIA-E2E' })
    const codigo = modal.getByLabel('Código da família')
    await expect(codigo).toHaveValue('FAMILIA-E2E')
    await expect(codigo).toHaveAttribute('readonly', '')
    await expect(modal.getByText('Nova versão da família FAMILIA-E2E — será a v2.')).toBeVisible()
    await preencherClassificacao(modal, { vigenteDe: '2026-06-01' })
    await modal.getByRole('button', { name: 'Salvar nova versão' }).click()

    await expect(toast(page, 'Nova versão registrada.')).toBeVisible()
    await expect(cartao.getByText(/v2 · desde 01\/06\/2026/)).toBeVisible()

    await cartao.getByRole('button', { name: 'Histórico' }).click()
    const historico = page.getByRole('dialog', { name: 'Histórico de FAMILIA-E2E' })
    await expect(historico.locator('li')).toHaveCount(2)
    await expect(historico.getByText('v2', { exact: true })).toBeVisible()
    await expect(historico.getByText('v1', { exact: true })).toBeVisible()
    await expect(historico.getByText('Versões nunca são alteradas ou apagadas. Para mudar, registre uma nova versão.')).toBeVisible()
    await expect(historico.getByRole('button', { name: /Editar|Excluir|Apagar/ })).toHaveCount(0)
  })

  test('produto: etapa Fiscal seleciona a família, copia os códigos e envia classificacao_fiscal_id', async ({ page, supabase, servidor, conta }) => {
    const [classificacao] = await servidor.sql<{ id: string }>(
      `insert into public.fiscal_classificacao
        (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, fonte)
       values ($1, 'FAM-PRODUTO', 'ativa', 1, 'simples_das', '87654321', '5102', '102', 0,
         'D001', '123456', current_date - 1, 'Matriz fiscal do contador')
       returning id`,
      [conta.empresaId],
    )
    expect(classificacao?.id).toBeTruthy()

    await page.goto('/produtos')
    await page.getByRole('button', { name: 'Novo produto' }).first().click()
    const modal = page.getByRole('dialog', { name: 'Novo produto' })
    await modal.getByLabel('Nome do produto *').fill('Produto Classificado E2E')
    await etapaProduto(modal, 'Fiscal')
    const select = modal.getByLabel('Classificação fiscal (IBS/CBS)')
    await expect(select.locator('option')).toHaveCount(2)
    await select.selectOption(classificacao!.id)
    await expect(modal.getByText('NCM 87654321', { exact: true })).toBeVisible()
    await expect(modal.getByText('CFOP 5102')).toBeVisible()
    await expect(modal.getByText('CSOSN 102')).toBeVisible()
    await expect(modal.getByText('CST IBS-CBS D001')).toBeVisible()
    await expect(modal.getByText('cClassTrib 123456')).toBeVisible()
    await modal.getByRole('button', { name: 'Copiar códigos para o produto' }).click()
    await expect(modal.getByLabel('NCM')).toHaveValue('87654321')
    await expect(modal.getByLabel('CFOP')).toHaveValue('5102')
    await expect(modal.getByLabel('CST / CSOSN')).toHaveValue('102')
    await expect(modal.getByLabel('Origem')).toHaveValue('0')
    await modal.getByRole('button', { name: 'Salvar', exact: true }).click()

    await expect(toast(page, /Produto cadastrado/)).toBeVisible()
    const rpc = supabase.chamadas('POST', '/rest/v1/rpc/salvar_produto').at(-1)
    expect(rpc, 'chamada salvar_produto').toBeTruthy()
    const corpo = rpc!.corpo as { p_dados: Record<string, unknown> }
    expect(corpo.p_dados.classificacao_fiscal_id).toBe(classificacao!.id)
    expect(corpo.p_dados.ncm).toBe('87654321')
  })

  test('classificação vencida fica fora do select e o erro do banco aparece ao salvar produto com ela', async ({ page, servidor, conta }) => {
    const [vencida] = await servidor.sql<{ id: string }>(
      `insert into public.fiscal_classificacao
        (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, vigente_ate, fonte)
       values ($1, 'FAM-VENCIDA', 'ativa', 1, 'simples_das', '12345678', '5102', '102', 0,
         'D001', '123456', current_date - 10, current_date - 1, 'Matriz fiscal do contador')
       returning id`,
      [conta.empresaId],
    )
    expect(vencida?.id).toBeTruthy()
    await servidor.sql('alter table public.produtos disable trigger produtos_validar_classificacao')
    let produtoId = ''
    try {
      const [produto] = await servidor.sql<{ id: string }>(
        `insert into public.produtos (empresa_id, nome, unidade, classificacao_fiscal_id, controla_estoque)
         values ($1, 'Produto Vencido E2E', 'un', $2, false) returning id`,
        [conta.empresaId, vencida!.id],
      )
      produtoId = produto!.id
    } finally {
      await servidor.sql('alter table public.produtos enable trigger produtos_validar_classificacao')
    }

    await page.goto(`/produtos/${produtoId}`)
    await page.getByRole('button', { name: 'Editar' }).click()
    const modal = page.getByRole('dialog', { name: 'Editar produto' })
    await etapaProduto(modal, 'Fiscal')
    const select = modal.getByLabel('Classificação fiscal (IBS/CBS)')
    await expect(select.locator('option')).toHaveCount(1)
    await expect(select).not.toContainText('FAM-VENCIDA')
    await modal.getByRole('button', { name: 'Salvar', exact: true }).click()
    await expect(modal.getByText(/Classificação fiscal vencida em \d{2}\/\d{2}\/\d{4}\. Atualize a classificação aprovada pelo contador\./)).toBeVisible()
  })

  test('em 390 px o cartão de classificação e o modal não têm rolagem horizontal', async ({ page, servidor, conta }) => {
    await servidor.sql(
      `insert into public.fiscal_classificacao
        (empresa_id, codigo, situacao, crt, regime_ibs_cbs, ncm, cfop, cst_csosn, origem,
         cst_ibs_cbs, cclass_trib, vigente_de, fonte)
       values ($1, 'FAMILIA-COM-CODIGO-BEM-COMPRIDO-PARA-TESTAR-TRUNCAMENTO', 'ativa', 1, 'simples_das',
         '12345678', '5102', '102', 0, 'D001', '123456', current_date - 1,
         'DADO-CONTADOR-FONTE-MATRIZ-FISCAL-COMPRIDA-PARA-TESTAR-TRUNCAMENTO')`,
      [conta.empresaId],
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/empresa#classificacoes')
    const cartao = page.locator('#classificacoes')
    await expect(cartao.getByText(/FAMILIA-COM-CODIGO-BEM-COMPRIDO/)).toBeVisible()
    await semRolagemHorizontal(page)

    await cartao.getByRole('button', { name: 'Nova versão' }).click()
    await expect(page.getByRole('dialog', { name: /Nova versão de FAMILIA-COM-CODIGO/ })).toBeVisible()
    await semRolagemHorizontal(page)
  })
})
