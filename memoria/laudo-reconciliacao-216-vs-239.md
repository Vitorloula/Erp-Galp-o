# Reconciliação: 216/216 dos runs verdes do CI vs 239/25 do gate local

Data: 11/12/2026. Autor: DevOps. Pedido: Teste (QA), T-055.
**Nada editado, nenhum teste iniciado, nenhum workflow disparado.** Só leitura de repo, de logs do
GitHub Actions e de duas worktrees descartáveis (criadas e removidas ao fim).

## 1. Resposta curta

**216 não é comparável a 239.** As runs verdes do CI (216 passed) rodaram uma **árvore diferente**,
com **219 testes em 24 arquivos** e **sem a flag `FISCAL_ATIVO`**. O gate local roda a árvore atual da
`saas`, com **239 testes em 25 arquivos** e a flag fiscal **desligada**. A diferença de 20 testes vem
de arquivos novos, e as 8 falhas remanescentes (`vendas-fila`) são consequência direta da flag fiscal
estar desligada na `saas` — o mesmo conjunto de testes **passava** nas runs verdes.

## 2. Qual árvore as runs verdes usavam

Todas as runs verdes recentes do CI (runs #75 a #93, as 30 do QA) rodaram **fora da `saas`**, em
branches de teste:

| Run | Branch | HEAD do run | Conclusão |
|---|---|---|---|
| 93 | `teste/base2` | `a29e6b5` | success |
| 92 | `teste/head2` | `e17d8b9` | success |
| 91 | `teste/head2` | `e17d8b9` | success |
| 90 | `teste/base2` | `48b16df` | success |
| 89 | `teste/pr-head2` | `e17d8b9` | success |
| 77, 75, 74 | `teste/*` | `e17d8b9` | success |

- `a29e6b5` = merge de `48b16df` + `e17d8b9`, de **09/12**, e **não é ancestral da `saas`**
  (verificado com `git merge-base --is-ancestor`).
- `e17d8b9` é de **13/11** e também **não tem** o commit `52cb279` ("desligar fiscal por flag",
  24/11), que é ancestral da `saas`.
- As únicas runs verdes que rodaram **`saas`** são antigas (#17 a #51, outubro/novembro), com árvores
  bem anteriores.

## 3. A contagem 216 x 239, reconciliada por árvore

Medido com `npx playwright test --list` em duas worktrees descartáveis (junction de `node_modules`,
sem executar teste nenhum):

| Árvore | Testes | Arquivos | `test.skip` | `FISCAL_ATIVO` |
|---|---|---|---|---|
| `a29e6b5` (runs verdes do CI) | **219** | **24** | 2 | **não existe** (sem `src/lib/recursos.ts`) |
| `f00de32` (`saas` atual) | **239** | **25** | 3 | `false` |

O log do run #93 confere exatamente: `216 passed + 1 flaky + 2 skipped = 219`.

### Delta de 20 testes (por arquivo, medido)

| Arquivo | `a29e6b5` | `f00de32` | Delta |
|---|---|---|---|
| `e2e/app/servicos.spec.ts` | 0 (arquivo não existia) | 18 | **+18** (9 testes × 2 viewports) |
| `e2e/app/navegacao.spec.ts` | 26 | 28 | **+2** (1 teste × 2 viewports) |
| demais 22 arquivos | iguais | iguais | 0 |

E o skip: `e2e/app/navegacao.spec.ts:61` (`test.skip(ehCelular)`) só existe na `saas`. Daí **3 skips**
na `saas` contra **2** na árvore das runs verdes.

## 4. Por que as 8 falhas `vendas-fila` não aparecem nas runs verdes

Este é o ponto que reconcilia o gate final do QA (228/8/3 = 239) com o 216 verde do CI.

- `e2e/app/vendas-fila.spec.ts` tem **4 testes**, e `e2e/app/**` roda em **2 viewports**
  (`app-computador` e `app-celular`) → **4 × 2 = 8 casos**, exatamente as 8 falhas do QA.
- Os 4 testes abrem a aba **"Fila NFC-e"** em `/vendas` (`page.getByRole('button', { name: 'Fila NFC-e' })`).
- Na árvore das runs verdes (`a29e6b5`, `e17d8b9`) **não existia flag fiscal**: `src/lib/recursos.ts`
  **não existe** nesses commits e `git grep FISCAL_ATIVO` não acha nada. Em `a29e6b5:src/pages/Vendas.tsx`
  a aba é **incondicional**:
  `{ valor: 'fila', rotulo: 'Fila NFC-e' }` — sem `FISCAL_ATIVO` no meio.
  → Os 8 casos **passavam** (confirmado no log do run #93: `ok 95..98` e `ok 187..190`).
- Na `saas` atual, `52cb279` introduziu `FISCAL_ATIVO = false` (`src/lib/recursos.ts:11`), e
  `src/pages/Vendas.tsx:163` passou a condicionar a aba:
  `...(FISCAL_ATIVO ? [{ valor: 'fila', rotulo: 'Fila NFC-e' }] : [])`.
  → Com a flag desligada, a aba **não existe**, e os 4 testes × 2 viewports falham ao procurar o botão.

**Logo: as 8 falhas são incompatibilidade entre spec fiscal e flag desligada, não defeito do produto.**
É a classificação que o QA propôs, e a evidência do CI confirma: **o mesmo spec passou 8/8 no CI**
quando a aba era incondicional.

## 5. A flag fiscal e o estado atual

- `saas` (`f00de32`): `FISCAL_ATIVO = false`, `WHATSAPP_ATIVO = true` (`src/lib/recursos.ts`).
- A árvore local tem `FISCAL_ATIVO = false` e mais mudanças do QA ( specs, `ProdutoForm`, `Painel`,
  `recursos.ts`), então o gate local de 239/25 é a **árvore de trabalho**, não a `saas` publicada.
- **Decisão do PO (D7/B):** nenhum build fiscal será criado agora; o QA adapta os mesmos 4 testes da
  fila para `FISCAL_ATIVO = false` (aba ausente, outras abas e venda funcionando), sem skip e
  mantendo 239/25. Nada disso muda a reconciliação acima: o alvo continua sendo 239 casos, agora
  verdes com a flag desligada.

## 6. Consequências para o P1 (pacote fast-fail)

1. **A meta de contagem continua 239/25**, e o gate deve ser lido assim: **239 casos verdes**, não 216.
   O número 216 é de outra árvore (219 casos) e não pode ser usado como "o verde do CI".
2. **A linha de base de tempo precisa de ressalva:** os 6,3 min (média das 30 runs verdes) são de
   **219 casos** e **sem a flag fiscal**. Com 239 casos e a flag desligada, a duration real só sai
   depois do P0 verde. A meta de ≤10 min do P1 permanece, mas **ainda não tem medição na árvore
   vigente** — é a primeira leitura real do gate.
3. **A projeção do vermelho (~10-15 min)** segue válida: ela foi derivada de tentativas que batem
   timeout, não da contagem de casos. `max-failures=3` corta depois de 3 testes quebrados
   (2 tentativas × 60 s cada = 2 min por teste).
4. **O gate do P1 não muda:** 2 rodadas verdes pós-P1, sem flaky recuperado só no retry #2, e
   contagem 239/25. Se as 8 falhas da fila forem resolvidas como o PO decidiu, a suite deve fechar em
   239 verde (3 skips históricos por viewport, que já são accounted).

## 7. Riscos

| Risco | Situação |
|---|---|
| Ler 216 como "o verde do CI" e achar que o gate perdeu 23 casos | resolvido por este laudo: são árvores e contagens diferentes |
| O gate local (239) e o CI (219 na árvore de teste) divergirem de novo | a `saas` hoje tem 239; qualquer run verde medido em `teste/*` precisa registrar o HEAD |
| A flag fiscal voltar a `true` e os specs da fila passarem a depender disso | decisão do PO é não ligar o fiscal agora; se isso mudar, os 4 testes da fila precisam voltar a esperar a aba |
| `max-failures=3` esconder a falha da fila entre as 3 primeiras | risco já registrado no plano do P1; triagem completa roda local (limite 0) |

## 8. Fontes

- Logs do job `e2e` do run 48451979416 (verde, HEAD `a29e6b5`): `216 passed + 1 flaky + 2 skipped`
  e `ok 95..98` / `ok 187..190` de `vendas-fila.spec.ts`.
- API REST do GitHub: runs #75 a #93, com `head_branch` e `head_sha`.
- `git`: `merge-base --is-ancestor`, `git show`, `git grep` em `a29e6b5`, `e17d8b9`, `0af4d4c`, `f00de32`.
- `npx playwright test --list` em worktrees descartáveis de `a29e6b5` (219/24) e `f00de32` (239/25),
  removidas ao fim (`git worktree list` = só o principal).
- `src/lib/recursos.ts:11` e `src/pages/Vendas.tsx:163` (flag atual); `a29e6b5:src/pages/Vendas.tsx:162`
  (aba incondicional antes da flag).
