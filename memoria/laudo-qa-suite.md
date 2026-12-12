# Laudo QA — Diagnóstico independente da suíte (velocidade + cobertura > 90%)

**Data:** 11/12/2026 · **Quem:** QA ERP (agente) · **Repo:** `D:\ErpGalpao`, branch `saas`, HEAD `f00de32` + alterações locais preexistentes intactas (flag `WHATSAPP_ATIVO=false`, `worker/` parked, `check.mjs`, laudos novos).
**Pedido (Teste, pelo dono):** suíte mais rápida e cobertura acima de 90%, sem enfraquecer testes. Baseline primeiro, priorização e gates verificáveis. Sem editar código, sem commit/push/merge/deploy.
**Método:** tudo executado/extraído por conta própria — gates locais cronometrados, cobertura medida com o provider v8 da config (instalado com `npm install --no-save @vitest/coverage-v8`, que não altera `package.json`/lockfile), logs do CI baixados pela API REST do GitHub (token já no gerenciador de credenciais do Git, nunca exposto). `node_modules` estava **ausente** na máquina; reconstruído com `npm ci` (exato do lockfile).

---

## 1. Baseline de duração (medido, não alegado)

### Gates locais (máquina do repo, `npm ci` fresco)

| Comando | Resultado | Duração |
|---|---|---|
| `npm run lint` (tsc -p . --noEmit) | exit 0 | **4 s** |
| `npm test` (vitest) | **162/162** (15 arquivos) | **22 s** |
| `npm run test:sql` (PGlite) | **378/378** | **13 s** |
| `npm run build` | exit 0 | **15 s** |
| `npx tsc -p e2e` | exit 0 | **6 s** |
| **Total (sem E2E)** | tudo verde | **~60 s** |

### E2E Playwright: 239 testes, 25 arquivos, 8 projetos

| Projeto | Testes |
|---|---|
| app-computador / app-celular | 102 + 102 |
| acesso | 22 |
| pdv + camera + camera-sem-codigo + pwa + servidor-local | 4 + 4 + 3 + 1 + 1 |

| Cenário | Duração real | Fonte |
|---|---|---|
| Suíte **verde** no CI (commit `a29e6b5`): 216 passed + 2 skipped | **6,9 min** (job 7,6 min c/ npm ci + tsc) | run 48451979416, job 148830236893 |
| Média das **30 runs verdes** do workflow "Testes" | **6,3 min** | API GitHub Actions |
| Suíte **vermelha** (PR #7, `0af4d4c`): cancelada no teto do job | **90,1 min** → **15 failed / 67 passed**, ~34% da suíte executada | run 48678689046, log do job 149623439696 |
| Runs vermelhas ≥ 80 min desde 9/12 | **11 runs = 1470 min ≈ 24,5 h** de runner queimado (inclui 1 outlier de 568 min, quase todo fila do runner Windows) | API GitHub Actions |

Testes verdes rodam rápido: piores casos **15 s** (celular, `pdv.spec.ts:77`) e 10 s; média por teste ~3 s. **Não existe gargalo de velocidade quando a suíte está verde.** O gargalo é a suíte quebrada (seção 2).

## 2. Gargalos — por que 6,9 min viram 1,5 h

1. **A suíte está vermelha desde o commit `0a95517`** ("feat(painel): bento grid, OS interativo e redesign da secao inferior"): o Painel mudou a marcação e **15 specs travam** (lista completa no §4). Isso já bloqueia todo PR na `saas` (gate do T-052) e trava o T-051. Os specs de navegação **passam** no PR #7 (inclusive "menu leva a todas as telas", 1,7 s) — a linha do T-053 funciona; as 15 falhas são 100% pré-existentes.
2. **Retry multiplica o prejuízo:** o CI usa `--workers=1 --retries=3` (`.github/workflows/testes.yml:55`, `playwright.config.ts:45`). Cada spec quebrado roda **4×**; 11 dos 15 travam até o timeout de **120 s por teste** (`playwright.config.ts:47`) → **~2 min por tentativa, ~8 min por spec**, só em falhas+retries ≈ **85-90 min** da rodada (soma dos timestamps do log). As 67 passadas consumiram o resto.
3. **O teto de 90 min (`testes.yml:42`) deixa o runner queimar 1,5 h antes de cancelar** — e o custo é de runner **Windows (2× minutos** no GitHub Actions).
4. **Relatório perdido:** o upload do `playwright-report` é `if: failure()` (`testes.yml:60`) e **não roda quando o job é cancelado** — a run cancelada não tem artefato nenhum (confirmado via API).
5. **11 runs vermelhas ≥ 80 min = 24,5 h de runner desde 9/12** — cada push/PR quebrado paga 90 min.

Erro dominante no log do PR #7: **40× `locator.click: Test timeout of 120000ms exceeded`** + **12× `toContainText(expected) failed`**, com duas assinaturas ligadas ao redesign do Painel:
- `getByRole('button', { name: /Produtos com saldo/ })` → *element(s) not found* (botão não existe mais);
- `locator('[data-linha-estoque]:visible')` → *strict mode violation: resolved to 13 elements* (o Painel agora renderiza 13 linhas onde o spec espera 1).

**Nota de boot:** `e2e/servidor.mjs:26` faz o **build de produção completo dentro do webServer** (verificado por leitura direta) — o tempo entra no wall da suíte em toda execução (alvo P2 do plano do T-055). Paralelismo E2E: `workers=1` no CI é consequência do **webServer único + PGlite compartilhado**; o plano do T-055 (P1) propõe shards de CI para dividir a suíte sem mexer nessa restrição.

## 3. Cobertura atual (provider v8, `npx vitest run --coverage`)

**Duas leituras — o número depende do denominador:**

| Métrica | Escopo dos arquivos tocados pelos testes unitários (relatório padrão) | Escopo **todo `src/`** (`--coverage.all --coverage.include='src/**'`) |
|---|---|---|
| Statements | **82,03%** (1260/1536) | 18,41% (1260/6843) |
| Branches | **72,95%** (804/1102) | 12,74% (804/6307) |
| Functions | **82,07%** (261/318) | 12,71% (261/2052) |
| Lines | **83,35%** (1067/1280) | 18,77% (1067/5683) |

**Achado central: o gate de cobertura já existe na config (`vite.config.ts:64-69`: lines 80 / functions 80 / branches 75 / statements 80) e nunca é verificado** — `npm test` roda sem `--coverage`, e nenhum script do `package.json` nem o job `qualidade` do CI o executa. Se alguém rodasse hoje, ele **já reprovaria** (branches 72,95% < 75%).

- **Furos por arquivo (escopo atual):** `pdv/local.ts` 31% linhas · `nfce.ts` 62,5% · `relatorio.ts` 73,8% linhas / 61,3% branches · `formato.ts` 71,9% branches · `sincronizador.ts` 71,1% branches · `lista-compra.ts` 70% branches · `excel.ts` 79,1% linhas · `importacao.ts` 76,9% branches.
- **Zero unitário:** todas as `pages/`, quase todos `components/` e todo `src/lib/dados/` (camada Supabase) — cobertos só pelos 239 E2E, que não têm instrumentação. Por isso o número global despenca para 18,8% quando o denominador é o `src/` inteiro.

### Ressalva de escopo (pedido do Teste) e métrica de aceite do T-055

`worker/package.json` tem suíte Vitest própria, mas os 7 arquivos `worker/src/**/*.test.ts` (≈20 blocos `it/test`) são **trabalho preexistente não rastreado** (T-047, WhatsApp parked por decisão do dono) e **o workflow atual não os executa** — não fazem parte de nenhum gate. **O alvo de 90% do T-055 é SOMENTE o app principal (pacote da raiz, `src/`)**; `worker/` fica inteiramente preservado, fora da métrica e fora do denominador (fronteira confirmada no plano, seção do T-055 em `memoria/estado.json`). Não editei nem limpei nada em `worker/`.

**Métrica de aceite do T-055 (registro explícito):** o denominador oficial é **todo o TS/TSX de runtime de `src/` com as exclusões motivadas da seção 3.1 do plano** (`memoria/plano-testes-velocidade-cobertura.md`, ~97 arquivos previstos; **98 medidos**). A leitura "todo `src/`" da tabela acima (18,41/12,74/12,71/18,77) era a minha medição pré-baseline com 101 arquivos (3 a mais, sem impacto nos contadores — explicação no §5.1); o **baseline oficial do P2, medido pelo Programador e revalidado por mim no §5.1, dá o mesmo número** — o escopo do §3.1 está medido e validado.

## 4. Os 15 specs que falharam no CI (PR #7, todos `app-computador`)

| # | Spec | Sintoma |
|---|---|---|
| 1 | `e2e/app/equipe-empresa.spec.ts:110` cadastrar outra empresa e trocar entre elas | botão "Produtos com saldo" não existe mais |
| 2 | `e2e/app/equipe-empresa.spec.ts:140` lançamento em uma aba aparece na outra | `[data-linha-estoque]` resolve 13 elementos |
| 3 | `e2e/app/modais.spec.ts:72` etapas fixas (mais 5 casos do arquivo pulados em cascata) | ~15 s por tentativa |
| 4 | `e2e/app/movimentar.spec.ts:178` código não cadastrado oferece cadastro rápido | timeout ~2 min ×4 |
| 5 | `e2e/app/painel-estoque.spec.ts:7` mostra indicadores e lista | timeout |
| 6 | `e2e/app/painel-estoque.spec.ts:46` item de atenção abre o produto | 2,0 min ×4 |
| 7 | `e2e/app/produtos.spec.ts:18` cadastro com código automático | ~2 min ×4 |
| 8 | `e2e/app/produtos.spec.ts:51` não aceita código repetido | ~2 min ×4 |
| 9 | `e2e/app/produtos.spec.ts:87` dono edita o cadastro | 2,0 min ×4 |
| 10 | `e2e/app/produtos.spec.ts:99` produto inativado some das listas | ~2 min ×4 |
| 11 | `e2e/app/relatorios.spec.ts:89` baixa PDF e escolhe seções | falha rápida (~2 s ×4) |
| 12 | `e2e/app/resultado.spec.ts:48` Painel mostra faturamento, lucro e margem | ~2 min ×4 |
| 13 | `e2e/app/resultado.spec.ts:62` Relatórios mostra KPIs e linha do produto | ~2 min ×4 |
| 14 | `e2e/app/resultado.spec.ts:80` produto sem custo com aviso, fora do CMV | ~2 min ×4 |
| 15 | `e2e/app/resultado.spec.ts:93` venda cancelada fora do faturamento | ~2 min ×4 |

Reprodução local (mesma árvore, sem editar nada; timeout reduzido só via CLI para não queimar 8 min por spec): ver seção 5.

## 5. Reprodução local independente

**Comando:** `npx playwright test e2e/app/equipe-empresa.spec.ts e2e/app/painel-estoque.spec.ts e2e/app/produtos.spec.ts --project=app-computador --workers=1 --timeout=30000` (timeout reduzido só via CLI para acelerar o diagnóstico — mesmas asserções, nenhum arquivo editado).

**Resultado: 8 failed / 14 passed / 1 skipped (5,5 min)** — mesmos specs e mesmas assinaturas do CI, provando que **não é flakiness de runner**:

| Spec | Assinatura local |
|---|---|
| `equipe-empresa.spec.ts:110` | `getByRole('button', { name: /Produtos com saldo/ })` → *element(s) not found* (botão não existe mais) |
| `equipe-empresa.spec.ts:140` | `[data-linha-estoque]:visible` → *strict mode violation: resolved to 13 elements* |
| `painel-estoque.spec.ts:7` | `expect.poll` no KPI "Produtos com saldo" → timeout (botão não existe) |
| `painel-estoque.spec.ts:46` | `[data-atencao]` com 'Mancozebe' → não existe (lista de atenção do Painel mudou) |
| `produtos.spec.ts:18`, `:51`, `:87`, `:99` | **Achado novo:** todas travam no helper `e2e/apoio/etapas.ts:19`, esperando o botão "Continuar" no diálogo "Novo produto"/"Editar produto" — os 4 specs de produtos **não são dor de Painel**, são divergência no **fluxo de etapas do ProdutoForm** (origem exata a apurar no P0/P3; o bisect do DevOps culpou `0a95517` pelo `equipe-empresa`, o resto precisa da lista do Arquiteto) |

Os outros 7 specs que falharam no CI (modais, movimentar, relatorios, resultado ×4) não foram re-rodados localmente para não gastar mais tempo — o log completo do CI (§4) é a evidência deles, com a mesma dupla assinatura (timeout de `locator.click` + KPI "Produtos com saldo"). Pergunta em aberto para o PO/Arquiteto: **para onde foi o botão/KPI "Produtos com saldo"** — quando a marcação legítima removeu um elemento que o spec usava, o QA precisa do substituto visível combinado antes de editar (regra do P0 do plano).

### 5.1 Revisão do baseline oficial do Programador (P2 do T-055, instrumentação concluída)

**Veredito do QA: baseline VÁLIDO e fiel ao §3.1 do plano** — reexecutado e cotejado por mim, não aceito por alegação:

- **Config (não commitada, trabalho do ciclo):** `coverage.include: ['src/**/*.{ts,tsx}']` + exclusões exatamente motivadas (`src/**/*.test.ts` — o instrumento, não o produto; `src/main.tsx` — bootstrap; `src/vite-env.d.ts`; `src/lib/tipos.ts` e `src/lib/admin/tipos.ts` — só tipos, sem código executável). **Thresholds intactos (80/80/75/80), nada rebaixado para mascarar.** `package.json` ganhou `test:cobertura` e o devDep `@vitest/coverage-v8`.
- **Reexecutado por mim** (`npx vitest run --coverage`, relatório gravado em temp para não tocar em `coverage/`): 162/162 verdes, cobertura **18,41% statements / 12,74% branches / 12,71% funções / 18,77% linhas** — idêntica ao do Programador — e **rc=1 intencional** (4 erros de threshold: o gate falha hoje como deve, sinalizando o trabalho, não escondendo).
- **Cotejo arquivo a arquivo** com a minha medição pré-baseline (`coverage/coverage-final.json` × `t055-coverage/coverage-final.json`): contadores **idênticos** (statements 6843/1260, branches 6307/804, funções 2052/261). A diferença 101 × 98 arquivos é explicada: meu include `src/**` pegou `src/index.css` (sem contadores) e os 2 arquivos só-tipos que o §3.1 exclui com motivo — **nenhum impacto nos números**.
- **Denominador por pasta (98 arquivos):** lib 35 (inclui dados/exportar/admin), pages 33, components 21, pdv 5, contexto 3, raiz 1 (`App.tsx`) — nenhuma pasta de runtime fora da métrica; **0 arquivos `.test.ts`** no denominador.
- **Conclusão:** a leitura "todo `src/`" do §3 é o mesmo número do baseline oficial; o denominador de aceite do T-055 está medido e validado. **Estado do P0 (suíte E2E verde): NÃO pronto** — os 15 specs em 7 arquivos seguem reprodutíveis (§4/§5); falta a lista oficial de seletores do Arquiteto, a decisão do PO sobre o substituto do "Produtos com saldo" e a edição dos specs pelo QA sob REGRAS_E2E (não iniciada, conforme combinado).

## 6. Recomendações priorizadas (sem enfraquecer nenhum teste)

**Alinhamento com o plano do T-055** (`memoria/plano-testes-velocidade-cobertura.md`, P0–P8): as prioridades abaixo confirmam o plano com dados medidos e apontam a tabela deste laudo (durações reais por spec, §1/§5) como a fonte oficial para compor os shards do P1 — nunca contagem a olho.

**P0 — Voltar a suíte E2E ao verde (bloqueia T-051, T-052 e todo PR).**
Alinhar os 7 arquivos de spec à marcação do Painel pós-`0a95517` (`equipe-empresa`, `modais`, `movimentar`, `painel-estoque`, `produtos`, `relatorios`, `resultado`). Mesma política do T-053: o teste está certo, o seletor é que envelheceu — atualizar seletores mantendo as asserções (ex.: esperar a linha certa entre as 13, não `first()` às cegas; e conferir para onde foi o botão "Produtos com saldo" ou acordar com o PO o substituto visível). No ciclo do T-055 isso é o **P3 do plano** (Arquiteto lista, QA edita sob REGRAS_E2E); **neste diagnóstico nada foi editado**.
**Gate verificável:** `npx playwright test --workers=1` com 0 falha local; job `e2e` verde no CI **≤ 10 min**.

**P1 — Conter o custo do CI quando a suíte estiver vermelha.**
- `--max-failures=15` no `test:e2e:ci`: para a rodada quando já está claro que é produto (evita 90 min por push);
- `retries: 3 → 1` no CI (retry é para flakiness; com produto quebrado só queima 4× o tempo; o histórico verde quase não tem flaky);
- `timeout: 120s → 45s` por teste (verdes rodam < 15 s; 45 s dá margem de 3×);
- upload do relatório com `if: always()` em vez de `if: failure()` (hoje o cancelamento perde o relatório inteiro).
**Gate verificável:** uma run vermelha proposital termina ≤ 15 min e publica o artefato do relatório.

**P2 — Ativar o gate de cobertura que já existe (está morto).**
Colocar `vitest run --coverage` no job `qualidade` do CI. Antes de subir a meta: fechar `branches 72,95% → 75%+` (o gate configurado já reprovaria hoje). Depois subir thresholds gradualmente (80 → 85 → 90) conforme os furos do §3 fecham.
**Gate verificável:** `npx vitest run --coverage` verde com os thresholds da config, no CI, a cada PR.

**P3 — Definir o denominador da meta 90% com o dono (decisão de produto).**
- **Caminho recomendado (barato e honesto):** meta 90%+ **todas as métricas** no escopo da lógica pura (`src/lib/**`, `src/lib/exportar/**`, `src/pdv/**` — hoje linhas 91%/85%/93% por pasta, com furos pontuais listados no §3) + UI garantida pelos 239 E2E (contagem por tela no `GUIA_DE_TESTES.md`). Chegando lá, o "90% do que é testável por unidade" fica cumprido sem inventar 30 suítes de componente.
- **Caminho caro:** meta 90% sobre **todo** `src/` com `coverage.all` (hoje 18,8%) — exige testes de componente React para ~35 arquivos de `pages/`+`components/` e da camada `lib/dados/` (mock de Supabase). É a única forma de o número global passar de 90%.
- Em ambos: `worker/` fica fora até o T-047 voltar (ressalva do §3).

**P4 — Velocidade quando verde: nada a fazer.** E2E 6,9 min, vitest 22 s, SQL 13 s, build 15 s. Qualquer "otimização" aqui é desperdício perto do P0/P1.

## 7. Gates verificáveis propostos (resumo para o dono conferir)

1. `npm run lint` · `npm test` 162/162 · `npm run test:sql` 378/378 · `npm run build` · `npx tsc -p e2e` — ~60 s, já verdes.
2. Playwright completo `--workers=1`: **0 falha**; job `e2e` do CI verde em **≤ 10 min**.
3. `npm run test:cobertura` (script novo do T-055, escopo §3.1): thresholds da config cumpridos (hoje reprova de propósito: as 4 métricas abaixo de 80/75 — sinal de trabalho, não de gate quebrado).
4. Run vermelha (se houver): termina **≤ 15 min** com artefato do relatório publicado.
5. Meta de cobertura (após decisão do dono sobre o escopo do P3): ≥ 90% em linhas/statements/branches/funções no escopo escolhido, medida pelo mesmo comando do gate 3.

## 8. Não verificado / limitações

- E2E **completo** localmente não foi re-executado (suíte vermelha + 90 min de custo sem informação nova; usei logs completos do CI + rodada parcial local do §5).
- Duração do job inclui `npm ci` (~1-2 min com cache); o tempo da suíte Playwright em si está destacado.
- Cobertura E2E sobre `pages/` não é instrumentada — o §6-P3 trata essa decisão.
- Suíte do `worker/` não executada (parked, fora do CI, ressalva registrada).
- Os 24,5 h de runner queimado incluem 1 outlier de 568 min quase todo fila de runner; sem ele são ~10 runs × 90 min ≈ 15 h.

## 9. Evidências

- Logs CI: `e2e-pr7.log` (run 48678689046 do PR #7, cancelada em 90,1 min, 15 failed/67 passed) e `e2e-verde.log` (run 48451979416, verde, 6,9 min de suíte) — extraídos via API REST do GitHub; cópias em `C:\Users\vitor\AppData\Local\Temp\opencode\`.
- Cobertura: minha saída pré-baseline (`coverage-full.txt`, `coverage-all.txt`) e a **reexecução independente do baseline do P2** (`test-cobertura-repro.log`, relatório em `qa-repro-t055/`, tudo em temp); cotejo arquivo a arquivo no §5.1 (meu `coverage/coverage-final.json` × `t055-coverage/coverage-final.json` do Programador).
- Cronometragem local: `qa-suite-gates.log.tempo` e `e2e-local-repro.log` (8 failed/14 passed/1 skipped, 5,5 min), no mesmo temp.
- `coverage/` da minha medição **permanece intacto** (mtime 07:14, preservado a pedido do Teste para dono/PO verem; não está no `.gitignore` — excluir de qualquer commit).
- Nenhum arquivo de `src/`, `supabase/`, `e2e/` ou `worker/` foi alterado por mim; sem commit/push/merge/deploy. Artefatos de build (`dist/`), `node_modules` (reconstruído com `npm ci`) e `test-results/`/`playwright-report/` da rodada local são descartáveis e removidos ao fim; os diffs não commitados de `package.json`/`vite.config.ts` (script `test:cobertura`, devDep, escopo §3.1) são **do Programador**, parte do ciclo T-055, preservados.
