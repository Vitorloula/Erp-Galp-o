import type { Page } from '@playwright/test'
import { expect, semRolagemHorizontal, test } from '../base.ts'

/** Telas principais usadas no critério de largura (390 px sem rolagem horizontal). */
const TELAS = ['/painel', '/vendas', '/produtos', '/estoque', '/relatorios', '/mais'] as const

/** Converte #rgb/#rrggbb/rgb(...) em [r,g,b] 0..255. */
function paraRgb(valor: string): [number, number, number] {
  const v = valor.trim().toLowerCase()
  if (v.startsWith('#')) {
    const h = v.slice(1)
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h
    return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)]
  }
  const m = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/)
  if (!m) throw new Error(`cor não reconhecida: ${valor}`)
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}

function luminancia([r, g, b]: [number, number, number]) {
  const canal = (c: number) => {
    const x = c / 255
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b)
}

function contraste(frente: string, fundo: string) {
  const [a, b] = [luminancia(paraRgb(frente)), luminancia(paraRgb(fundo))].sort((x, y) => y - x)
  return (a + 0.05) / (b + 0.05)
}

async function tokensDaRaiz(page: Page, nomes: string[]) {
  return page.evaluate(lista => {
    const s = getComputedStyle(document.documentElement)
    return Object.fromEntries(lista.map(n => [n, s.getPropertyValue(n).trim()]))
  }, nomes)
}

/** Tecla Tab até achar um elemento com o anel de foco amarelo de 3 px. */
async function acharAnelDeFoco(page: Page) {
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('Tab')
    // O botão tem transição de 150 ms; espera o anel de foco terminar de aparecer.
    await page.waitForTimeout(220)
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el || el === document.body) return null
      const s = getComputedStyle(el)
      return {
        elemento: `${el.tagName.toLowerCase()}: ${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}`,
        estilo: s.outlineStyle,
        largura: parseFloat(s.outlineWidth),
        cor: s.outlineColor,
      }
    })
    if (info && info.estilo === 'solid' && info.largura >= 3) return info
  }
  return null
}

test.describe('Identidade visual — ponto (ERP Galpão)', () => {
  test('alvos de toque ≥ 44 px em Vendas, Produtos e Painel', async ({ page }) => {
    for (const rota of ['/painel', '/vendas', '/produtos']) {
      await page.goto(rota)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      const pequenos = await page.evaluate(() => {
        const seletor = '.btn, .chip, .campo, [role="group"] button, aside a, header button, nav a'
        const fora: string[] = []
        for (const el of Array.from(document.querySelectorAll<HTMLElement>(seletor))) {
          if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ visibilityProperty: true })) continue
          const r = el.getBoundingClientRect()
          if (r.width <= 0 || r.height <= 0) continue
          if (r.width < 43.5 || r.height < 43.5) {
            fora.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 32)}" ${r.width.toFixed(1)}x${r.height.toFixed(1)}`)
          }
        }
        return fora
      })
      expect(pequenos, `${rota}: alvos de toque menores que 44 px`).toEqual([])
    }
  })

  test('sem rolagem horizontal nas 6 telas principais', async ({ page }) => {
    for (const rota of TELAS) {
      await page.goto(rota)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await page.waitForLoadState('networkidle')
      await semRolagemHorizontal(page)
    }
  })

  test('anel de foco visível ao tabular no PDV e em Empresa', async ({ page }) => {
    await page.goto('/pdv')
    await expect(page.getByRole('button', { name: 'Caixa 01' })).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const noPdv = await acharAnelDeFoco(page)
    expect(noPdv, 'o PDV precisa mostrar anel de foco ao tabular').not.toBeNull()
    expect(noPdv!.cor).toBe('rgb(244, 197, 66)')

    await page.goto('/empresa')
    await expect(page.getByRole('heading', { level: 1, name: 'Empresa' })).toBeVisible({ timeout: 30_000 })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    const emEmpresa = await acharAnelDeFoco(page)
    expect(emEmpresa, 'Empresa precisa mostrar anel de foco ao tabular').not.toBeNull()
    expect(emEmpresa!.cor).toBe('rgb(244, 197, 66)')
  })

  test('logo renderiza com o novo icone.svg (e o inverso publicado)', async ({ page }) => {
    await page.goto('/painel')
    await expect(page.locator('img[src="/icone.svg"]:visible').first()).toBeVisible()
    const resposta = await page.request.get('/icone.svg')
    expect(resposta.ok()).toBe(true)
    const svg = await resposta.text()
    expect(svg).toContain('viewBox="0 0 64 64"')
    expect(svg).toContain('rx="16"')
    expect(svg).toContain('r="15.5"')
    expect(svg).toContain('x="25.5" y="25.5" width="13" height="13" rx="4.5"')
    const inverso = await page.request.get('/icone-inverso.svg')
    expect(inverso.ok()).toBe(true)
    expect(await inverso.text()).toContain('fill="#171717"')
  })

  test('pares de contraste dos tokens passam AA no tema claro', async ({ page }) => {
    await page.goto('/painel')
    await expect(page.locator('html')).toHaveAttribute('data-tema', 'claro')
    const tokens = await tokensDaRaiz(page, [
      '--color-texto',
      '--color-texto-2',
      '--color-papel',
      '--color-chao',
      '--color-alerta',
      '--color-alerta-fundo',
      '--color-erro',
      '--color-erro-fundo',
      '--color-info',
      '--color-info-fundo',
      '--color-marca-escura',
      '--color-sucesso-fundo',
    ])
    const pares: [string, string][] = [
      ['--color-texto', '--color-papel'],
      ['--color-texto', '--color-chao'],
      ['--color-texto-2', '--color-papel'],
      ['--color-texto-2', '--color-chao'],
      ['--color-alerta', '--color-alerta-fundo'],
      ['--color-erro', '--color-erro-fundo'],
      ['--color-info', '--color-info-fundo'],
      ['--color-marca-escura', '--color-papel'],
      ['--color-marca-escura', '--color-sucesso-fundo'],
    ]
    for (const [frente, fundo] of pares) {
      const r = contraste(tokens[frente], tokens[fundo])
      expect(r, `${frente} sobre ${fundo} = ${r.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
    }
  })
})
