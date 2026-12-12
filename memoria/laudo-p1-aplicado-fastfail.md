# P1 aplicado: fast-fail no job `e2e` (T-055)

Data: 12/12/2026 — DevOps. Árvore: `D:\ErpGalpao` (local, suja de outras frentes, **nada commitado**).

## 1. O que foi aplicado

Um arquivo só: `.github/workflows/testes.yml`. Diff de +36/-3 linhas, idêntico ao pacote preparado em
`memoria/pacote-p1-ci-fastfail.yml` (comparado byte a byte após remover o cabeçalho de comentários).

| Onde | Antes | Agora |
|---|---|---|
| `on.push` | sem filtro (todo push rodava a suíte) | `branches: [saas]` |
| job `e2e` `timeout-minutes` | 90 | 35 (rede de segurança) |
| step Playwright | `npm run test:e2e:ci` (= `tsc -p e2e` + `--workers=1 --retries=3`) | `npx tsc -p e2e && npx playwright test --workers=1 --retries=1 --timeout=60000 --max-failures=3`, `shell: bash` explícito |
| `timeout-minutes` do step Playwright | não existia | 25 (o limite que manda) |
| upload do relatório | `if: failure()` | `if: always()` + `if-no-files-found: warn` + `timeout-minutes: 5` |

O job continua se chamando `e2e`, sem matrix e sem agregador: o required check da `saas`
(`qualidade` + `e2e`) não muda.

## 2. Verificações de configuração

- **YAML parseia** (Python `yaml.safe_load`): `push.branches = ['saas']`, job `e2e` com
  `timeout-minutes: 35`, step do Playwright com `timeout-minutes: 25` e `shell: bash`,
  step do upload com `if: always()` e `timeout-minutes: 5`. Jobs: `qualidade`, `e2e`.
- **Contagem preservada**: `npx playwright test --list` com os flags novos devolve
  **239 testes em 25 arquivos** (mesmo número do gate do QA).
- **Diff é o do pacote**: `diff` entre o pacote preparado e o arquivo aplicado → idêntico.

## 3. Medição do caminho vermelho (o que o P1 promete)

Prova isolada, sem tocar no produto: 5 testes descartáveis que dão timeout de 60 s cada, em
`Temp/opencode/p1-red`, rodando com os flags exatos do CI (`--workers=1 --retries=1 --timeout=60000
--max-failures=3`).

| Medida | Valor |
|---|---|
| Duração total | **6 min 06 s** |
| Testes quebrados contados | 3 (o `max-failures` parou a run) |
| Tentativas totais | 6 (3 testes × 2 tentativas: original + retry) |
| Testes que nem rodaram | 2 (`did not run`) |
| Relatório HTML gerado | sim, `playwright-report/index.html` (515 KB) |

Ou seja: **3 testes travados em timeout custam 6 min, não 90**, e o relatório existe mesmo com a run
interrompida. A linha de base do problema (run #97: 90,1 min, 61 tentativas, 45 timeouts, relatório
perdido) cai para um terço do tempo e ganha diagnóstico.

## 4. Medição do caminho verde (rodada 1)

Comando com os flags do CI, na árvore atual do P0 (com as correções D-A/D-B/D4/D7 do QA e do
Programador):

| Métrica | Valor |
|---|---|
| Resultado | **235 passaram / 1 falhou / 3 pulados** (3 skips condicionais por viewport, zero novos) |
| Duração de parede | **16,8 min** |
| Falha | `servidor-local/compartilhado.spec.ts:22` — "Conhecer com dados de exemplo" não apareceu em 90 s (falhou 2×: original + retry #1) |

Sobre essa falha, três medições:

1. **O `--timeout=60000` do CLI não causou a falha.** O teste tem `test.setTimeout(90_000)`
   (`e2e/servidor-local/compartilhado.spec.ts:23`), que tem precedência sobre config e flag de CLI.
   A mensagem foi `Test timeout of 90000ms exceeded`, ou seja, o próprio limite do teste.
2. **Rodando sozinho, o mesmo teste passa**: `npx playwright test e2e/servidor-local/compartilhado.spec.ts
   --project=servidor-local --workers=1 --retries=1 --timeout=60000 --max-failures=3` → **1 passed em
   16,4 s**. O botão não apareceu porque o servidor local de desenvolvimento (`vite --mode servidor`,
   porta 5182) respondeu devagar naquela rodada, não porque a asserção ou o código estejam errados.
3. **No gate do QA, o mesmo teste passou em 11,2 s** (`t055-suite-final.log`, linha 242), e numa rodada
   anterior ele já havia falhado por outro motivo (`p0-gate-239.log`, linha 242). É o ponto mais frágil
   da suíte: depende do boot do servidor local de dev.

## 5. Rodada 2 e comparação com a baseline do QA

### 5.1 As duas rodadas

| Rodada | Resultado | Parede | Observação |
|---|---|---|---|
| 1 | 235 passaram / 1 falhou / 3 pulados | 16,8 min | falha no `servidor-local/compartilhado` (§4) |
| 2 | **236 passaram / 0 falhou / 3 pulados** | 18,8 min | **1 flaky** (`acesso/conta.spec.ts:107`) recuperado no retry #1 |

Zero skips novos nas duas (os 3 são os condicionais por viewport de sempre), 239/25 preservado.
Rodada 2 verde limpo.

### 5.2 A máquina está mais lenta hoje, e o P1 não é a causa

Comparação de controle, mesmo subconjunto (`historico.spec.ts` + `painel-estoque.spec.ts`, 26 testes),
mesma máquina, alternando o grupo de flags:

| Grupo de flags | Soma das durações individuais | Parede |
|---|---|---|
| antigo do CI (`--workers=1 --retries=3`, timeout 120 s da config) | 140,2 s | 3 min 45 s |
| **P1 (`--workers=1 --retries=1 --timeout=60000 --max-failures=3`)** | **122,6 s** | **3 min 34 s** |

Os flags novos são **mais rápidos** (–13% na soma dos testes) que os antigos, porque o `retries=1`
corta o custo do retry caro e o timeout de 60 s encurta o teste que trava.

E a baseline do QA, no mesmo subconjunto, dá **67,5 s** de soma (`t055-suite-final.log`). Ou seja, a
máquina de hoje está ~2x mais lenta do que quando o QA rodou o gate, com qualquer grupo de flags.
A diferença de parede entre as rodadas P1 (16,8 e 18,8 min) e a baseline do QA (11,1 min) é
**carga da máquina, não o pacote**: o P1 só muda como o run quebra, não como o teste verde roda, e o
controle mostra que ele até acelera.

**Meta de ≤10 min: não fecha nesta máquina, mas a causa não é o P1.** A meta foi calibrada para o
runner do GitHub, onde as 30 runs verdes rodaram em 4,2 a 6,9 min (219 testes). Com 239 testes e o
`retries=1`, o CI deve ficar perto de 6 a 8 min — mas isso é **extrapolação**: nenhum workflow foi
disparado, porque a aplicação é local (sem commit, sem push, sem PR), como o QA pediu.

## 6. O que o P1 **não** faz (limites medidos)

- Não conserta o teste mais frágil da suíte: `servidor-local/compartilhado.spec.ts` depende do boot do
  servidor local de dev e já falhou em 2 das 4 rodadas querodei hoje (1 falha com 90 s, 1 flaky). Passa
  em 16 s rodando sozinho.
- Não aumenta a cobertura nem cria teste novo.
- Não muda o nome do check, nem a proteção da `saas`.
- Não roda no CI ainda: está aplicado só na árvore local, sem commit.

## 7. Riscos que continuam de pé

- `max-failures=3` mostra só as 3 primeiras falhas; o resto vira `did not run`. O gate segue vermelho,
  a triagem completa roda local.
- `retries=1` reprova o que hoje passaria no retry #2 (não observado nos runs verdes: o flaky
  observado sempre voltou no retry #1).
- `--timeout=60000` só vale para testes **sem** `test.setTimeout` próprio. Hoje existem 3 com limite
  próprio: `app/modais.spec.ts:70` (120 s), `servidor-local/compartilhado.spec.ts:23` (90 s),
  `acesso/conta.spec.ts:60` (60 s). Teste novo e lento precisa de `test.setTimeout` individual.
- `always()` publica artefato também em run verde (retenção 14 dias) e segura run cancelado por até
  5 min (timeout próprio do step).
- `push` restrito à `saas` tira o sinal `e2e` de branch avulsa; o required check vem do `pull_request`.

## 8. Causa raiz da falha do `servidor-local` (achado do QA, não do P1)

O Teste avisou que rodou um Vitest de cobertura de 15:17:42 a 15:18:32, sobrepondo 50 s da minha
rodada 1 (15:16–15:32), e pediu para tratar rodada contaminada como suspeita. Rodei a verificação na
janela limpa e o problema **não é a sobreposição**: a falha se reproduz isolada.

**Reprodução:** `npx playwright test e2e/servidor-local/compartilhado.spec.ts --project=servidor-local
--workers=1 --retries=1 --timeout=60000 --max-failures=3 --repeat-each=3` → **2 failed / 1 passed em
8,3 min**. Com `--repeat-each=2`: 1 passed (21,3 s) + 1 failed (1,5 min).

**Causa:** o spec cria a conta de e-mail **fixo** `gerente@teste.local`
(`e2e/servidor-local/compartilhado.spec.ts:32`) contra o servidor local de dev, cujo banco PGlite é um
diretório persistente em `%TEMP%\galpao-e2e-banco-<PID>` (`playwright.config.ts:30`, via
`GALPAO_BANCO_LOCAL`). Esse diretório **nunca é apagado** e o Windows recicla PIDs, então:

1. **Dentro da mesma execução**, a segunda tentativa (retry ou `--repeat-each`) encontra o e-mail já
   cadastrado e trava 90 s esperando o botão "Conhecer com dados de exemplo", que só aparece depois da
   conta ser criada. O snapshot do erro (`error-context.md`) mostra a tela de login com o texto
   **"Este e-mail já tem cadastro. Use 'Entrar'."** — o retry não tem como recuperar.
2. **Entre execuções**, PID reciclado reaproveita diretório velho. Evidência de arquivo:
   `galpao-e2e-banco-20080` nasceu em **11/11** e tem escrita de WAL de **hoje 12/12 14:54**;
   `galpao-e2e-banco-14132` nasceu em **11/12 09:53** e foi reescrito em **11/12 15:46**. Nove
   diretórios foram reescritos em dia diferente do nascimento, e há **120** desses diretórios
   acumulados em `%TEMP%`.

**Consequência para o CI:** se a primeira tentativa do `servidor-local` falhar, o retry (`retries=1`
do P1) só reprova — e o retry consome 1,5 min de um orçamento de 35 min. Com o config antigo
(`retries=3`) o mesmo defeito custava 6 min. E o `--timeout=60000` do P1 **não** limita esse teste:
ele tem `test.setTimeout(90_000)` próprio (linha 23), que tem precedência sobre a flag de CLI.

**Correção é do QA, fora do meu remit** (não mexi em spec, `playwright.config.ts`, `package.json` nem
código de produto): (a) sufixo único por execução no banco do servidor local, ou limpeza do diretório
no início; (b) e-mail único por tentativa no spec, ou tolerar o texto "Este e-mail já tem cadastro".
Observação extra: o seed "Conhecer com dados de exemplo" também parece lento — na rodada 2, o spec
irmão `e2e/acesso/conta.spec.ts:107` (mesmo botão) foi flaky e só passou no retry #1.

Comunicado ao QA ERP, que é o dono do spec.

## 9. O que não foi feito

Sem commit, sem push, sem PR, sem merge, sem deploy, sem alteração de branch protection, sem tocar em
`package.json` nem `playwright.config.ts`, sem tocar em spec ou em código de produto. Nenhum workflow
foi disparado no GitHub. A árvore local suja de outras frentes ficou intacta.

## 10. Evidências

- `Temp/opencode/p1-verde.log` (rodada 1, 16,8 min, 1 falha) e `Temp/opencode/p1-verde2.log`
  (rodada 2, 18,8 min, verde com 1 flaky)
- `Temp/opencode/p1-red.log` (caminho vermelho, 6 min 06 s) e `Temp/opencode/p1-red/` (specs e config
  descartáveis)
- `Temp/opencode/subset-p1.log` e `Temp/opencode/subset-old.log` (controle de flags, mesmo subconjunto)
- `Temp/opencode/srv-repeat.log` (reprodução isolada do `servidor-local` com `--repeat-each=2`)
- `Temp/opencode/t055-gate-final/t055-suite-final.log` (baseline do QA, 11,1 min)
- `Temp/opencode/p0-gate-239.log` (rodada anterior do QA)
- Evidência de banco local: `%TEMP%\galpao-e2e-banco-*` (datas de nascimento × escrita, e presença de
  `gerente@teste.local` dentro dos diretórios reaproveitados)
