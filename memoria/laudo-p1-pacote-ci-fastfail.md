# Pacote P1 (fast-fail do CI) - PREPARADO, AGUARDANDO GATE P0

Data: 11/12/2026. Autor: DevOps. Pedido: Teste (QA), T-055 / preparação condicional P1.
Origem do conteúdo: `memoria/plano-testes-velocidade-cobertura.md` (Arquiteto, revisão 2) §§4-5,
passo P1, com as medições de `memoria/laudo-ci-fastfail-e2e.md` (DevOps) e
`memoria/laudo-qa-suite.md` (QA).

**Estado: PRONTO PARA APLICAR, NÃO APLICADO.** Nenhum arquivo de workflow, spec ou config foi
editado. Nenhum E2E foi rodado. Sem commit, push, deploy ou PR de teste.

## 1. Arquivos

| Arquivo | Situação agora | Mudança no P1 |
|---|---|---|
| `.github/workflows/testes.yml` | intacto (é o arquivo que muda) | 6 ajustes, todos no job `e2e` + no gatilho |
| `memoria/pacote-p1-ci-fastfail.yml` | **NOVO, criado nesta preparação** | cópia do workflow já com o P1 aplicado e comentada (fonte da aplicação futura) |
| `memoria/laudo-ci-fastfail-e2e.md` | já existia | base de medição do pacote |
| `package.json`, `playwright.config.ts` | **não serão tocados** | os knobs vêm por CLI no step, que sobrescreve a config |
| specs em `e2e/`, `src/`, `worker/`, `vite.config.ts` | **não serão tocados** | trabalho preexistente do QA/Programador em andamento |

## 2. O patch exato (aplicação futura, 1 arquivo)

Aplicar em `.github/workflows/testes.yml`:

```diff
 on:
   push:
+    branches:
+      - saas
   pull_request:
```

```diff
   e2e:
     runs-on: windows-latest
-    timeout-minutes: 90
+    timeout-minutes: 35
```

```diff
       - name: Testes de ponta a ponta (Playwright + Edge)
-        run: npm run test:e2e:ci
+        run: npx tsc -p e2e && npx playwright test --workers=1 --retries=1 --timeout=60000 --max-failures=3
+        shell: bash
         env:
           CI: true
+        timeout-minutes: 25
```

```diff
       - name: Relatório dos testes de ponta a ponta
-        if: failure()
+        if: always()
         uses: actions/upload-artifact@v4
         with:
           name: playwright-report
           path: playwright-report
           retention-days: 14
+          if-no-files-found: warn
+        timeout-minutes: 5
```

### Por que os knobs vão por CLI e não em `playwright.config.ts`

Verificado no código instalado do Playwright 1.63 (`node_modules/playwright/lib/cli/testActions.js`,
linhas 124/129/133): `maxFailures`, `retries` e `timeout` passados na linha de comando **sobrescrevem**
a config; quando o flag não é informado, o valor undefined deixa a config valendo. Como o `CI=true`
continua no step, a config continua mandando em `workers` e `expect.timeout`.

Vantagem de fazer assim: **um arquivo só** (`.github/workflows/testes.yml`), nada de `package.json` nem
de `playwright.config.ts` — que têm trabalho preexistente de outras frentes na árvore. Risco de
divergência: o script npm `test:e2e:ci` continua com `--retries=3` e a config continua com
`timeout: 120_000`; quem rodar E2E localmente com aquele script não sente o P1. Isso é intencional
(o P1 é guarda do CI) e está registrado.

## 3. Verificações feitas na preparação (sem rodar E2E)

- **YAML do pacote parseia** (`python yaml.safe_load`): jobs `qualidade` + `e2e`, `push.branches =
  [saas]`, `if: always()` no upload, `timeout-minutes` 25 no step e 35 no job.
- **Contagem preservada**: `npx playwright test --list --workers=1 --retries=1 --timeout=60000
  --max-failures=3` → **239 testes em 25 arquivos**, igual à baseline. Os flags não removem nem
  pulam casos.
- **Flags existem na versão instalada** (`playwright test --help` na 1.63): `--max-failures`,
  `--retries`, `--timeout`, `--workers`.
- **`shell: bash` explícito** no step: o runner do Windows usa pwsh por padrão e o encadeamento `&&`
  não deve depender disso (o job `qualidade` já é bash em ubuntu).
- **Nome do job continua `e2e`**: sem matrix, sem agregador, sem renomear, então o contexto de status
  check exigido pela proteção da `saas` (`qualidade` + `e2e`) continua idêntico e não precisa ser
  re-apontado.

## 4. Riscos (os mesmos do plano, com o que muda na prática)

| Risco | Situação | Mitigação no pacote |
|---|---|---|
| `max-failures=3` corta a triagem: só 3 falhas visíveis, resto `did not run` | aceito pelo plano | check continua vermelho, gate intacto; triagem completa roda local (sem limite). **Mudança real:** com `retries=1` e `timeout=60 s`, cada teste quebrado custa 2 min em vez de 8 min, então o corte chega antes e sobra menos informação por rodada do que oestimado no plano | buscar o resto rodando local (`npm run test:e2e`, sem limite) |
| `retries=1` reprova o que hoje passa no retry #2 | não observado (30 runs verdes do QA: máx. 1 flaky/run, sempre no retry #1) | regra de vigia: se aparecer flaky recuperado só no retry #2, voltar para 2 |
| `timeout=60 s` reprova teste legitimamente lento | pior caso verde medido 14,8 s (p95 6,9 s) | regra de vigia: `test.setTimeout` individual no teste lento, sem reverter o global |
| `if: always()` segura um run cancelado | o GitHub dá 5 min de janela de cancelamento | `timeout-minutes: 5` no step de upload |
| `always()` publica artefato também em run verde | storage pequeno | `retention-days: 14` mantido; alternativa `if: failure() || cancelled()` se incomodar |
| `push` restrito à `saas` tira o `e2e` de branch avulsa | branch avulsa sem PR deixa de rodar a suíte | o check obrigatório vem do evento `pull_request`, com o mesmo nome de job |
| `timeout-minutes` do step (25) corta um verde lento | o step falha, mas o job continua e o relatório é publicado | 25 min é folga sobre as metas (verde ≤10 min, vermelho ≤15 min) |
| Job `timeout-minutes` 35 corta antes do upload | só se o step estourar 25 min **e** o upload levar >10 min | upload tem 5 min de timeout próprio |
| Nomes de artefato colidem (v4 é imutável) | não colide hoje (1 job, 1 upload) | se o sharding entrar (contingência P5), cada perna precisa de `playwright-report-<shard>` |
| Checks requiredCheck viram "pending" se o workflow for pulado | `push` restrito não pula `pull_request`; e check `e2e` do PR vem de `pull_request` | se o PR for de fork, o `pull_request` ainda roda |

## 5. Janela de aplicação e medição (depois do sinal de P0 verde)

Sequência única, sem testes concorrentes (o QA pediu janela por vez):

1. **Sinal de P0 verde** (QA/Programador: 0 falha local + `e2e` verde no CI).
2. DevOps aplica o patch acima **só** em `.github/workflows/testes.yml` (local, sem commit).
3. Medir **verde**: 2 rodadas do job `e2e` em CI, anotar wall clock e contagem 239/25.
   Meta: **≤10 min**. Vigia: nenhum flaky recuperado só no retry #2.
4. Medir **vermelho**: run proposital com workflow vermelho, **sem mesclar e sem publicar**, e
   **somente com autorização atual do dono** (método T-052 do plano).
   Meta: **≤15 min** com **artefato publicado** (`playwright-report` presente no run).
5. Se qualquer meta estourar: reverter o pacote (é um arquivo só) e registrar no laudo.

## 6. O que este pacote NÃO faz

- Não libera a `saas`. A suíte continua vermelha até o P0 (markup do Painel `0a95517` e
  `ProdutoForm` em `e2e/apoio/etapas.ts:19`): é código de feature, fora do remit do DevOps.
- Não mexe em sharding (P5, contingência, só se o verde passar de 15 min em ≥2 rodadas).
- Não mexe em cobertura (P2/P6-P9, Programador).
- Não mexe na proteção da branch nem no nome dos checks.
- Não roda E2E localmente para medir: a medição de duração é no CI, depois do P0.

## 7. Fontes

- `memoria/plano-testes-velocidade-cobertura.md` §§4-5 (P1, riscos, gates) - Arquiteto, 11/12/2026
- `memoria/laudo-ci-fastfail-e2e.md` (DevOps, 11/12/2026) - medições de log do Actions
- `memoria/laudo-qa-suite.md` (QA, 11/12/2026) - baseline 6,3 min verde / 90,1 min vermelho
- `.github/workflows/testes.yml` (commit `f00de32`), `playwright.config.ts`, `package.json`
- `node_modules/playwright/lib/cli/testActions.js` (1.63) - precedência dos flags de CLI
- Documentação do Playwright 1.63 (`maxFailures`) e do GitHub Actions (timeout de job vs de step)
