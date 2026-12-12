# Laudo: aceleracao e falha rapida do job `e2e` (avaliacao, sem mudanca)

Data: 11/12/2026. Autor: DevOps. Pedido do QA (Teste). **Nada foi editado, nenhum PR aberto, nenhum
push, nenhum deploy.** So leitura de repo, workflow, logs do GitHub Actions e documentacao.

## 1. Pergunta que o QA fez

Reavaliar a recomendacao de sharding do job `e2e` diante das medicoes novas (30 runs verdes com media
de 6,3 min; PR #7 vermelha com 90,1 min por 15 locators quebrados + timeout 120 s + retries=3), e
sugerir **guardas de falha rapida** e upload de relatorio com `if: always()`, preservando o check
obrigatorio de nome exato `e2e`.

## 2. Medicoes desta rodada (fontes: logs do Actions via API REST)

Runs verdes do job `e2e` (5 runs lidos):

| Run | Passou | Flaky | Tempo da suite |
|---|---|---|---|
| 48451979416 | 216 | 1 | 6,9 min |
| 48450764655 | 216 | 1 | 4,8 min |
| 48450753396 | 217 | 0 | 6,1 min |
| 48450750161 | 196 | 1 | 4,2 min |
| 48450659328 | 217 | 0 | 6,7 min |

- O flaky de cada run verde foi **recuperado no retry #1** (log: `x 35 ... (retry #1) (1.5s)` e
  depois `1 flaky`). Nenhum caso precisou do retry #2.
- Duracao dos testes verdes: p50 2,4 s, p95 6,9 s, **maximo 14,8 s**. Intervalo entre `ok` vizinhos:
  mediana 1,5 s, maximo 11,4 s.

Run vermelho (PR #7, run 48678689046, job `e2e`):

- Cancelado aos **90,1 min** (conclusao `cancelled`, job-level `timeout-minutes: 90`).
- **16 testes distintos falharam** (QA falou em 15 locators; o log lista 16 blocos `1)` a `16)`), em
  7 arquivos: `equipe-empresa`, `modais`, `movimentar`, `painel-estoque`, `produtos`, `relatorios`,
  `resultado`.
- **61 tentativas com falha**, das quais **45 bateram o timeout de 120 s**. Somando as duracoes
  registradas dessas tentativas: **~82 dos 90 minutos**. O resto da suite (67 passed) levou poucos
  minutos.
- 155 testes nem rodaram (`did not run`) e o step de upload do relatorio ficou `skipped`.

Causa: `timeout: 120_000` no `playwright.config.ts` + `--retries=3` no script `test:e2e:ci`
(alterados juntos no commit `0fe9a7b`, de 60 s/2 retries para 120 s/3 retries).

## 3. Veredito sobre sharding

**Concordo com o QA: sharding e desnecessario agora.** O suite verde leva 6,3 min; dividir em 4
shards nao compra tempo util e multiplica por 4 o consumo de runner. O sharding tambem nao resolve o
caso vermelho: ele nao reduz o custo das 45 tentativas batendo 120 s, so espalha os testes ruins por
runners diferentes. A guarda certa e `maxFailures`, nao sharding.

## 4. Recomendacao (por ordem de custo/beneficio)

### 4.1 `maxFailures` no CI (a guarda principal)

`--max-failures=N` (ou `maxFailures` no config, so no CI). Semantica verificada na fonte do
Playwright 1.63: um teste so conta como falha **depois do ultimo retry**, ou seja, cada teste ruim
custa `(retries+1) x timeout` antes de entrar na contagem.

Com os numeros de hoje (`retries=3`, `timeout=120 s`): cada teste quebrado = 4 x 120 s = **8 min**
antes de contar. Com 16 quebrados, o run nao volta antes de 90 min.

Com a guarda proposta (4.2 e 4.3) (`retries=1`, `timeout=60 s`): cada teste quebrado = 2 x 60 s =
**2 min**. Com `maxFailures=3`, o run vermelho para com **~6 min** de falha, somados aos ~4 min de
suite verde ate o primeiro problema: **~10-12 min no total**, em vez de 90,1.

- **Impacto**: verde nao muda (6,3 min); vermelho cai de 90,1 para ~10-15 min.
- **Risco (principal)**: o run para cedo e **apenas as N primeiras falhas aparecem**. Com 16 testes
  quebrados, `maxFailures=3` mostra 3 por rodada; o resto fica como `did not run`. O check continua
  vermelho, entao o gate nao e afetado, mas a triagem precisa de rodadas (ou de rodar local, onde
  nao ha limite).
- **Risco (secundario)**: da para ver menos de uma falha e achar que e o problema unico.

Recomendado: `maxFailures=3` no CI (custo ~6 min de falha) e `0` local.

### 4.2 `retries=3` -> `retries=1` no CI

- **Impacto**: corta pela metade o custo de cada teste que falha. Nos 30 runs verdes so houve
  **1 flaky por run, sempre recuperado no retry #1**; `retries=1` continua cobrindo esse caso.
- **Risco**: um teste que hoje passa no retry #2 ou #3 passaria a reprovar. Nao observado nos 5 runs
  verdes lidos nem nos 30 do QA, mas e o ponto a vigiar nas primeiras rodadas: se aparecer
  `flaky` com `retry #2`, volta para 2.

### 4.3 `timeout` do teste 120 s -> 60 s

- **Impacto**: com `retries=1`, cada tentativa ruim passa de 120 s para 60 s. As 45 tentativas de
  120 s do run #97 somavam ~82 min; com 60 s e 2 tentativas por teste, o mesmo volume de falha
  custa ~45 min, e com `maxFailures=3` nao chega a 10 min.
- **Base da escolha**: nos runs verdes, o teste mais lento levou **14,8 s** e o p95 foi 6,9 s. 60 s
  continua sendo mais de 4x o pior caso verde observado.
- **Risco**: um teste legitimamente lento (PDF, camera) pode virar vermelho. O timeout de
  `expect` (10 s) nao muda.

### 4.4 Relatorio sempre no artifact (`if: always()`) e timeout no step

Hoje o step de upload esta com `if: failure()`, e por isso ficou `skipped` no run #97: o job foi
**cancelado** no limite de 90 min, nao "falhou", e `failure()` nao e verdadeiro em cancelamento.

- Trocar por `if: always()` no upload do relatorio: o relatorio aparece mesmo quando o job estoura o
  tempo. Cuidado operacional: `always()` roda **tambem** em cancelamento e pode segurar um run
  cancelado ate a janela de 5 min do GitHub; dar `timeout-minutes: 5` ao step de upload.
- `if-no-files-found: warn` no upload: se o Playwright foi morto no meio, o HTML pode estar
  incompleto e o step nao pode derrubar o job.
- **Timeout no step, nao so no job**: `timeout-minutes` no step do Playwright faz o **step falhar**
  (job continua, e os steps seguintes com `failure()`/`always()` rodam), enquanto `timeout-minutes`
  no job **cancela** o job (passos seguintes ficam `skipped`). Como o relatório é justamente o
  que se quer no caso ruim, o limite deve ser do step.
- **Risco**: `always()` passa a enviar artifact tambem em run verde (o HTML reporter sempre gera a
  pasta). Custo de storage pequeno, `retention-days: 14` mantem o limite; se incomodar, subir o
  upload para `if: failure() || cancelled()`.
- **Risco (futuro)**: `upload-artifact@v4` exige nome unico por run. Com um job so, `playwright-report`
  continua valido. Se um dia entrar sharding/matrix, cada perna precisa de `playwright-report-<shard>`.

### 4.5 Trigger duplicado (economia de runner, nao de tempo de parede)

O workflow dispara em `push` **e** em `pull_request`: no PR #7 os runs #96 (push) e #97
(pull_request) rodaram os mesmos 239 casos do commit `0af4d4c`. Restringir `push` para
`branches: [saas]` corta metade dos minutos de runner sem tocar no nome do check: o check `e2e`
obrigatorio vem do evento `pull_request`, com o mesmo nome de job.

- **Risco**: pushes de branch que nao seja PR param de rodar o workflow. Se alguem quiser o `e2e`
  como sinal em branch avulsa, perde-se esse sinal. Push direto na `saas` continua bloqueado pela
  protecao (T-052), entao o `push: saas` so dispara em merge.

## 5. Preservacao do check obrigatorio `e2e`

Todas as mudancas acima sao **dentro** do job `e2e` (config do Playwright, script npm e steps).
O nome do job continua `e2e`, logo o contexto de status check exigido pela protecao da `saas`
(`qualidade` + `e2e`) continua o mesmo e nao precisa ser re-apontado. Sem matrix, sem agregador,
sem renomear nada.

Com `maxFailures` o job termina em `failure` (e nao `cancelled`), o que e melhor para o gate:
o GitHub ve um check vermelho explicito, em vez de um check cancelado.

## 6. Resumo do esperado depois das mudancas (extrapolado, nao medido)

| Cenario | Antes | Depois (estimado) |
|---|---|---|
| Suite verde | 6,3 min (medido, 30 runs) | 6,3 min (nao muda) |
| Suite vermelha | 90,1 min, cancelada, sem relatorio | ~10-15 min, `failure`, com relatorio |
| Minutos de runner por PR | 2 x suite (push + PR) | 1 x suite |

Os tempos da coluna "Depois" sao extrapolacao das medicoes de log acima; nenhum workflow foi
executado com as mudancas propostas.

## 7. O que continua bloqueando o gate

Nada aqui libera a `saas`. A suite segue vermelha por markup do Painel (`0a95517`) e por
`ProdutoForm` (`e2e/apoio/etapas.ts:19`), que e codigo de feature (QA/Programador), fora do remit
do DevOps. Estas guardas so encurtam o tempo de espera e devolvem o relatorio.

## 8. Fontes

- `.github/workflows/testes.yml`, `playwright.config.ts`, `package.json` (commit `f00de32` e
  `0fe9a7b`)
- Logs do job `e2e` dos runs 48678689046 (vermelho), 48451979416, 48450764655, 48450753396,
  48450750161, 48450659328 (verdes), lidos pela API REST do GitHub
- Documentacao do Playwright 1.63 (`maxFailures`, semantica de contagem apos o ultimo retry) e
  documentacao do GitHub Actions (`timeout-minutes` de job vs de step, `if: always()`)
