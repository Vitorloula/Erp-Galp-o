# Plano — T-053: restaurar o link "Empresa" no menu lateral do computador

**Item:** T-053 · **Data:** 10/12/2026 · **Branch/HEAD:** `saas` @ `f00de32`
**Origem:** defeito D-1 reportado pelo QA independente do T-051, confirmado pelo PO como **bug de produto** (decisão 10/12/2026). E2E `navegacao.spec.ts` vermelho bloqueia o push da cadeia (T-052 → T-051), então este item vem primeiro.
**Natureza:** plano mínimo; **nenhum código, commit ou push neste ciclo.**

---

## 1. Defeito confirmado no código (HEAD f00de32)

Desde a fase multiempresa (`cf82540`/`52cb279`) o item saiu do menu lateral e **não sobrou nenhuma entrada para `/empresa` no computador**:

- `src/components/Layout.tsx:152-167` — array `menu: ItemMenu[]` **sem** `/empresa` (o menu lateral do desktop é o único caminho em `lg`).
- `src/components/Layout.tsx:341` — barra inferior é `lg:hidden`: só celular.
- `src/components/Layout.tsx:392-433` — o cartão do topo abre o modal "Empresa e loja" que **só troca empresa/loja** (+ "Cadastrar outra empresa"), sem link para `/empresa`.
- Os únicos `Link` para `/empresa` estão em `src/pages/Fiscal.tsx:279,312,522` — tela oculta porque `FISCAL_ATIVO=false`.
- No **celular** o caminho existe (`src/pages/Mais.tsx:66`, item incondicional).
- E2E que falha: `e2e/app/navegacao.spec.ts:52` (ramo computador, teste "menu leva a todas as telas") espera `aside nav` com link **"Empresa"** e fica em timeout `waiting for locator`.

## 2. Decisão de produto (PO, 10/12/2026) — os dois convivem

| Superfície | Papel | Fica como está? |
|---|---|---|
| Cartão do topo | **Troca de contexto** ("Trocar de empresa") | Sim, inalterado, sem link para `/empresa` |
| Item do menu lateral (desktop) | **Tela de configuração** "Empresa" (dados, lojas, assinatura) | **Restaurar agora** (este plano) |

Alternativa avaliada e **rejeitada** como caminho único: link dentro do modal do seletor do topo (esconderia a assinatura atrás de um botão de troca e exigiria mudar o spec) — pode virar refinamento depois, fora daqui. **O teste não deve ser enfraquecido:** nenhuma edição em `navegacao.spec.ts`.

## 3. Correção (1 linha de código, sem condicional nova)

Adicionar ao array `menu` em `src/components/Layout.tsx`, logo após o item "Equipe" (linha 164, mesma ordem do celular em `Mais.tsx`):

```
{ para: '/empresa', rotulo: 'Empresa', icone: Building2 },
```

- **Ícone `Building2` já importado** em `Layout.tsx:6` — nenhuma outra mudança no arquivo.
- **Rótulo exato `Empresa`**: é o nome acessível que o spec usa (`getByRole(link, name: 'Empresa')`).
- **Sem guarda de permissão no item** — igual ao celular (`Mais.tsx:66` é incondicional) e à própria tela: `EmpresaConfig.tsx` renderiza para qualquer papel autenticado (sem `Navigate` de guarda, ao contrário de `Equipe.tsx:42`) e trata edição via `pode.gerenciarEmpresa`. O item fica visível a quem pode ver a tela, ou seja, todos.
- **Não tocar**: modal do topo, barra inferior, `Mais.tsx`, `Fiscal.tsx`, rotas em `App.tsx`.

## 4. Arquivos

| Arquivo | Mudança |
|---|---|
| `src/components/Layout.tsx` | +1 linha no array `menu` (única mudança de código) |

Testes **afetados mas não editados** (lista para o Programador/QA):
- `e2e/app/navegacao.spec.ts` — inteiro, **2 contextos** (computador e celular): o ramo computador volta ao verde; o ramo celular segue verde (barra/Mais intactos).

Nenhum `.spec.ts` é editado; nenhum teste unitário novo (menu é render, sem lógica isolável).

## 5. Passos (1 ciclo)

- **P1 — Restaurar o item (código):** a linha do §3. Commit `fix` só com os gates verdes; push continua coordenado pelo Teste.
- **P2 — Gates:** reexecutar tudo abaixo e registrar evidência.

## 6. Gates por passo

`lint 0` | `npm test` | `npm run build` | `tsc -p e2e` | Playwright `npx playwright test e2e/app/navegacao.spec.ts --workers=1` (computador **e** celular).

Regressão mínima opcional: `pdv.spec.ts` (fluxo principal renderiza o mesmo layout; um item novo de menu não altera seletores existentes, mas roda para provar zero regressão antes do push da cadeia).

## 7. Critérios verificáveis (QA)

1. `navegacao.spec.ts:52` (ramo computador, "menu leva a todas as telas") **verde sem dif** — `git diff e2e/app/navegacao.spec.ts` vazio (teste não enfraquecido).
2. No desktop (`lg`), `aside nav` expõe link com nome acessível **exato "Empresa"** e o clique leva a `/empresa` (URL final, sem redirect).
3. Menu **recolhido**: o item continua acessível pelo mesmo nome acessível (padrão que o spec "menu lateral recolhe, lembra a escolha e continua navegando" já exige).
4. **Celular**: barra inferior e `/mais` inalterados; ramo celular do spec verde.
5. **Cartão do topo** inalterado: continua sendo troca de contexto, sem link para `/empresa` (decisão do PO preservada).
6. **Permissão**: item visível a todos os papéis autenticados (donos editam via `pode.gerenciarEmpresa`; caixa/estoquista veem leitura) — mesma regra do celular e da tela.
7. Nenhuma outra tela/spec alterada; `git status` mostra apenas `src/components/Layout.tsx` (+ docs de memória) no commit.

## 8. Fora de escopo

- Refinamento do modal do seletor do topo (alternativa rejeitada pelo PO; eventual item futuro).
- `FISCAL_ATIVO`, links do `Fiscal.tsx`, barra inferior, `/mais`.
- T-052 (proteção de CI) e T-051 (commit operacional) — **dependem** deste E2E verde e vêm depois, na ordem do ticket.

## 9. Cadência da cadeia (do T-053)

```mermaid
flow LR
  A[T-053: 1 linha de menu] --> B[navegacao.spec.ts verde]
  B --> C[T-052: bloqueio provado em PR de teste]
  C --> D[T-051: commit operacional isolado]
```
