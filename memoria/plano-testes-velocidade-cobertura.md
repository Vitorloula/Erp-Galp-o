# Plano T-055 — Suíte de testes mais rápida (sem afrouxar) e cobertura automatizada >90%

Arquiteto, 11/12/2026. **Revisão 2** incorpora o laudo QA medido (`memoria/laudo-qa-suite.md`): a suíte VERDE roda em 6,9 min; os >90 min são da suíte VERMELHA (locators quebrados + timeout/retries). P1 (sharding) rebaixado a CONDICIONAL; a prioridade real é restaurar o verde e conter o custo do vermelho.
Ciclo de PLANEJAMENTO: nenhum código, commit, push ou deploy por este documento.
Implementação: Programador; edição de specs: QA (REGRAS_E2E); workflow/checks: DevOps.

## 0. Repo/worktree e o que fica intocado

- Repo: `D:/ErpGalpao`, branch `saas`, HEAD `f00de32`; `git worktree list` = apenas o principal (nenhum worktree extra).
- Trabalho local não commitado preservado: `worker/` (frente WhatsApp parked + seus 7 testes não rastreados), `src/components/Layout.tsx` (correção T-053 pendente), `src/lib/recursos.ts` (flag IA), `check.mjs`, `memoria/auditoria-pendencias-2027.md` e demais laudos/planos não rastreados. NADA disto é tocado, commitado ou publicado.
- Escopo deste plano: suíte de testes do APP (`src/` + `e2e/` + workflow). `worker/` tem suíte própria e fica fora.
- **Fronteira de pacotes (delimitação explícita, verificado 11/12/2026):** `worker/` é um PACOTE SEPARADO (`erp-galpao-whatsapp-worker`) com Vitest próprio (2.1, diferente do raiz), scripts próprios (`test` = vitest run, `typecheck`) e 7 testes preexistentes não rastreados (find + `git status` = 7/7) da frente WhatsApp parked (T-047). O workflow de raiz NÃO roda esse pacote. O alvo de 90% deste plano é **SOMENTE o app principal (pacote da raiz, `src/`)**; o Worker fica INTEIRALMENTE preservado, fora da métrica e fora do ciclo — nada de misturar trabalho alheio. O gap "workflow não roda testes do worker" fica REGISTRADO como observação para a frente T-047 decidir quando reativar; nenhuma ação do T-055 sobre ele.

## 1. Situação hoje (medida em 11/12/2026; laudo-qa-suite.md + Teste + Arquiteto)

| Suíte | Hoje | Observação |
|---|---|---|
| Unit (Vitest) | 162 testes / 15 arquivos, **22s** | `npm test`; pool vmThreads |
| SQL (PGlite) | **378 verificações verdes**, 13s | `npm run test:sql` |
| Gates locais (sem E2E) | tudo verde em **~60s** (lint 4s, build 15s, tsc e2e 6s) | laudo §1 |
| E2E (Playwright) | **239 testes em 25 arquivos** (exato; app roda 2x) | `npx playwright test --list` (Arquiteto + Teste) |
| E2E CI **verde** | runs verdes históricas: **4,2–6,9 min** — todas sob config **2 workers/2 retries/60s** (run 48451979416 = 6,9 min; média das 30 = 6,3 min). **A config ATUAL (1 worker/3 retries/120s) NÃO tem baseline verde medido** | laudo §1 + medições DevOps 11/12/2026 |
| E2E CI **vermelha** | **90,1 min** no PR #7 (15 failed / 67 passed, ~34% executada); run #97: **~80 dos 90 min em 40 tentativas de timeout de 120s**; 11 runs vermelhas ≥80 min ≈ **24,5 h de runner** desde 9/12 | laudo §1/§2 + DevOps |
| Runs duplicadas | workflow dispara em `push` E `pull_request`: runs **#96 e #97 repetiram os mesmos 239 testes no mesmo commit** (runner pago 2×) | DevOps 11/12/2026 |
| Base do fast-fail (laudo `laudo-ci-fastfail-e2e.md`) | **MEDIÇÕES**: 5 runs verdes 4,2–6,9 min (flaky: 1/run, sempre recuperado no retry #1; teste verde mais lento 14,8s, p95 6,9s); vermelho: **16 testes distintos**, 61 tentativas falhas, **45 bateram o timeout de 120s ≈ 82 dos 90 min**; a config 120s/3 veio do commit `0fe9a7b` (era 60s/2) | DevOps 11/12/2026, logs via API |
| Cobertura (pré-baseline do laudo) | tocados pelos testes: 82,03/72,95/82,07/83,35 · **todo src/: 18,41/12,74/12,71/18,77** | laudo §3; baseline OFICIAL no §3 deste plano ainda sai no P2 |

## 2. Diagnóstico corrigido pelo laudo: o gargalo é a suíte VERMELHA, não o throughput

**Não existe gargalo de velocidade quando a suíte está verde** (6,9 min; piores testes 15s; média ~3s). Os 90 min vêm de:

1. **Suíte vermelha desde `0a95517`** (redesign do Painel: bento grid): a marcação mudou e **15 specs travam em 7 arquivos** (`equipe-empresa`, `modais`, `movimentar`, `painel-estoque`, `produtos`, `relatorios`, `resultado` — lista completa no laudo §4). Duas assinaturas dominantes: `getByRole('button', { name: /Produtos com saldo/ })` não existe mais; `[data-linha-estoque]:visible` resolve 13 elementos onde o spec espera 1. Os specs de navegação PASSAM (a linha do T-053 funciona; as 15 falhas são pré-existentes).
2. **Retry multiplica o prejuízo:** CI usa `--workers=1 --retries=3` com timeout de **120s por teste** → cada spec quebrado roda 4×, ~2 min por tentativa, ~8 min por spec ≈ **85-90 min** da rodada vermelha. Confirmação DevOps: o run #97 gastou **~80 dos 90 min em 40 tentativas de timeout de 120s**.
3. **Teto do job de 90 min** deixa o runner Windows (2× minutos) queimar 1,5 h antes de cancelar.
4. **Relatório perdido:** upload `if: failure()` não roda quando o job é cancelado — a run de 90 min não deixou artefato nenhum.

Achados secundários (custo fixo, não urgente): `e2e/servidor.mjs:26` refaz o build de produção dentro do webServer em toda execução; `workers=1` decorre do webServer único + PGlite compartilhados (flakiness do T-042).

**Cobertura (achado A1 — central):** o gate JÁ EXISTE na config (`vite.config.ts`: lines/functions/statements 80, branches 75) e **nunca é executado** — `@vitest/coverage-v8` não está instalado (Arquiteto) e nenhum script/CI roda `--coverage`. Se rodasse hoje, **já reprovaria** (branches 72,95% < 75% no escopo tocado — laudo §3). A pré-medida do laudo (provider instalado com `--no-save`) registrou as duas leituras da tabela acima; o baseline OFICIAL no escopo do §3 sai no P2.

## 3. Definição mensurável de cobertura (a régua do aceite)

- **Ferramenta:** Vitest coverage provider v8 (`@vitest/coverage-v8`, devDependency no ciclo de implementação; o laudo mediu com `--no-save`, sem alterar lockfile).
- **Pacote medido: o app principal (raiz), apenas.** A régua dos 90% vale para o pacote da raiz (`src/`). O `worker/` é pacote separado (Vitest 2.1 próprio) com testes preexistentes não rastreados de outra frente (T-047): fora da métrica, fora do denominador, intocado por este ciclo.
- **Escopo:** todos os TS/TSX de `src/` — exceto `*.test.ts`, `src/main.tsx`, `src/vite-env.d.ts` e arquivos só de tipos (`src/lib/tipos.ts`, `src/lib/admin/tipos.ts`) adicionados ao `coverage.exclude`. ~97 arquivos de runtime.
- **Métricas:** `lines`, `statements`, `branches`, `functions` — **todas ≥ 90% global**; nenhuma pasta top-level (lib, dados, exportar, pdv, components, pages, contexto) termina abaixo de 85%.
- **Comando de medição:** novo script `"test:cobertura": "vitest run --coverage"`. O JSON do report é a evidência anexada ao laudo do QA.
- **Baseline oficial:** o P2 roda a primeira medição no escopo deste §3 e registra em `memoria/cobertura-baseline-2026-12.md` (tabela por pasta). As duas leituras do laudo (tocados 82/73/82/83; todo src/ 18,4/12,7/12,7/18,8) ficam como pré-baseline citado.

### 3.1 Escopo não enganoso (regras anti-gaming)

O número só vale se o denominador for honesto. Estas regras fazem parte do aceite:

- **Incluído (o denominador):** todo TS/TSX de runtime em `src/` (~97 arquivos) — `lib`, `lib/dados`, `lib/exportar`, `lib/admin`, `pdv`, `components`, `pages`, `contexto`. Nenhuma pasta de runtime fica fora da métrica.
- **Excluído (com motivo, versionado no `coverage.exclude` do `vite.config.ts`; qualquer mudança nessa lista exige revisão do QA no mesmo passo):** `*.test.ts` (o instrumento, não o produto), `src/main.tsx` (bootstrap), `src/vite-env.d.ts` e arquivos só de tipos (sem código executável; sem isso aparecem como 0% injusto).
- **Proibido para inflar o número:** mover código de produto para arquivo excluído; `/* v8 ignore */` sem revisão do QA; excluir pasta inteira (ex.: `pages/`) do relatório.
- **Global e por pasta usam o MESMO escopo** em todos os degraus: o piso por pasta ≥85% impede "global bonito com buraco".
- **A métrica não substitui os gates funcionais:** os 90% medem a instrumentação unitária de `src/`; o E2E (239 testes em 25 arquivos) e o `test:sql` (378 verificações) continuam como gates obrigatórios, intocados e fora da métrica.

### 3.2 Piso por pasta (≥85%) verificável no CI, sem mudar o denominador

Fechamento de implementação (pedido do Teste, 11/12/2026): os thresholds por glob do Vitest têm semântica `perFile` PRÓPRIA por glob — segundo a doc oficial v5.0.3, globs NÃO herdam o `perFile` global e o `perFile: true` explícito é que ativa checagem POR ARQUIVO; sem ele, o threshold do glob aplica ao agregado dos arquivos que casam. Como a leitura exata divergiu entre time e doc, o mecanismo de aceite NÃO depende dessa semântica:

1. **Padrão recomendado (o mecanismo do aceite): script de agregação por pasta sobre `coverage-final.json`.** O reporter `json` (já configurado) grava `coverage/coverage-final.json` (formato istanbul, contadores por arquivo). Um script puro e pequeno (`scripts/cobertura-pastas.mjs`, npm `test:cobertura:pastas`) agrupa por pasta top-level de `src/` (lib, lib/dados, lib/exportar, lib/admin, pdv, components, pages, contexto), soma os contadores das 4 métricas e sai com erro listando qualquer pasta <85%. Roda no CI logo após `test:cobertura`. Mesmo relatório, mesmo escopo, mesmo denominador — zero dependência de semântica de threshold.
2. **Alternativa nativa (opcional, só com verificação empírica): thresholds por glob** (`coverage.thresholds['src/pages/**'] = {...85}`) — pela doc v5.0.3 o agregado do glob é o comportamento padrão (perFile ausente). Duas ressalvas antes de adotar: (a) o time leu a doc como perFile — o Programador deve provar na versão instalada (5.0.x) com um experimento rápido (pasta artificialmente abaixo do piso reprova; acima passa) antes de confiar; (b) globs sobrepostos (`src/lib/**` vs `src/lib/dados/**`) têm comportamento não documentado — usar globs sem sobreposição.
3. **Piso por arquivo (`perFile: true`, mais forte que o aceite):** registrado como endurecimento OPCIONAL futuro (cada arquivo ≥85 individualmente), não como mecanismo do aceite — exigiria todas as pages individualmente no piso desde o dia 1.

Nota de andamento (preservar trabalho alheio): o `vite.config.ts` local JÁ recebeu, sem commit, o `coverage.include: ['src/**/*.{ts,tsx}']` e as exclusões do §3.1 (`*.test.ts`, `main.tsx`, `vite-env.d.ts`, tipos-only) — exatamente o escopo deste plano; o trabalho do implementador fica preservado e o P2 apenas o complementa (devDep no lockfile + script de pastas + baseline oficial).

## 4. Alvos (revisados com as medições do laudo)

| Métrica | Hoje (medido) | Meta |
|---|---|---|
| E2E CI **verde** (wall) | SEM baseline na config atual (1/3/120; cálculo DevOps **~14–16 min, estimativa**); histórico 4,2–6,9 min era outra config (2/2/60) | **≤10 min medido na config vigente** (gatilho do P5 no limite: o dado real do P0 decide; shards est. 5–6 min, não verificado) |
| E2E CI **vermelha** | 90,1 min sem relatório (run #97: ~80 min em timeouts) | **termina ≤15 min** com relatório publicado (`max-failures` + upload `if: always()`; com shards est. 11–13 min, não verificado) |
| Execuções E2E | 239 testes / 25 arquivos | **239/25 idênticas** — nada removido, nenhum skip |
| Sharding de CI | não existe | **FORA POR ORA — CONTINGÊNCIA** (laudo `laudo-ci-fastfail-e2e.md`: verde medido 4,2–6,9 min; sharding multiplicaria runner ×4 sem resolver o vermelho — a guarda certa é `maxFailures`); disparo somente se dados pós-P0+P1 indicarem (verde >15 min em ≥2 rodadas) |
| npm test | 22s | **≤60s** mesmo com os novos testes de cobertura |
| Cobertura (4 métricas) | pré-baseline: branches 72,95% (tocado) já reprovaria o gate | **≥90% global, ≥85% por pasta** no escopo do §3 (piso via §3.2) |

## 5. Passos (pequenos, cada um com gate verificador; ordem revista)

**P0 — Restaurar a suíte E2E ao verde (a alavanca real; desbloqueia T-052/T-051).** QA edita; Arquiteto lista.
Alinhar os **15 specs em 7 arquivos** (lista do laudo §4) à marcação pós-`0a95517`, mantendo as asserções (ex.: esperar a LINHA CERTA entre as 13, não `first()` às cegas; conferir para onde foi o botão "Produtos com saldo" — quando a marcação legítima removeu um elemento que o spec usava, o QA alinha com o PO o substituto visível antes de editar). Política permanente: `getByRole`/nome acessível primeiro; `data-testid` estável em elementos dinâmicos; helpers por tela em `e2e/apoio/` (padrão `etapas.ts`). REGRAS_E2E: nada de `.skip`, nenhuma asserção removida.
Gate: `npx playwright test --workers=1` com 0 falha local; job `e2e` do CI **verde ≤10 min**; `git diff e2e/` só com locators/atributos estáveis, asserts intactos.

**P1 — Pacote fast-fail do CI (após o P0; recomendação do laudo `laudo-ci-fastfail-e2e.md`).** DevOps.
Sequência explícita: **P0 primeiro** (specs verdes), **P1 depois** — a guarda existe para conter runs vermelhas futuras, não para mascarar as 16 atuais.
1. `--max-failures=3` no CI (`0` local) — semântica verificada na fonte do Playwright 1.63: um teste só conta como falha **depois do último retry**. **RISCO registrado**: a run vermelha para cedo e só as 3 primeiras falhas aparecem (o resto fica `did not run`; triagem precisa de rodadas ou de rodar local, onde não há limite; risco secundário: ver menos de uma falha e achar que é o problema único).
2. `retries: 3 → 1` no CI — **base MEDIDA**: nas 5 runs verdes lidas + 30 do QA houve no máximo 1 flaky/run, sempre recuperado no **retry #1**. **Regra de vigia**: se aparecer flaky recuperado só no retry #2, volta para 2.
3. `timeout: 120s → 60s` por teste — **base MEDIDA**: teste verde mais lento 14,8s, p95 6,9s (60s = 4× o pior caso). **Regra de vigia**: teste legitimamente lento (PDF, câmera) que virar vermelho ganha `test.setTimeout` individual, sem reverter o global. A config 120s/3 veio do commit `0fe9a7b` (a era medida era 60s/2).
4. Relatório sempre no artefato: upload com `if: always()` + `if-no-files-found: warn` + `timeout-minutes: 5` no step de upload (`always()` roda também em cancelamento; `warn` para não derrubar o job se o HTML estiver incompleto).
5. **Timeout no STEP, não só no job**: `timeout-minutes` no step do Playwright faz o step falhar e o job continuar (upload roda); no job ele cancela e o upload fica `skipped` — é o que aconteceu no run #97.
6. Trigger `push` restrito a `branches: [saas]` — corta a duplicação (#96/#97) **sem tocar no nome do check**: o `e2e` obrigatório vem do evento `pull_request`, com o mesmo nome de job.
Projeção (ESTIMATIVA rotulada, não run nova): vermelha ~10–15 min (3 falhas × 2 min + ~4 min de verde até a primeira). Verde: MEDIÇÃO 4,2–6,9 min.
Gate: run vermelha proposital (PR de teste, método T-052, sem mesclar/publicar — somente com autorização atual do dono) termina ≤15 min com o artefato publicado; suíte verde inalterada (239/25); 2 rodadas verdes pós-P1 sem flaky retry #2.

**P2 — Instrumentar a cobertura + baseline oficial + piso por pasta verificável.** Programador.
O `coverage.include`/`coverage.exclude` do §3.1 JÁ estão aplicados no `vite.config.ts` local (sem commit; trabalho preservado). Falta: instalar `@vitest/coverage-v8` (devDep, no lockfile); criar script `test:cobertura`; criar `scripts/cobertura-pastas.mjs` + npm `test:cobertura:pastas` (§3.2 item 1: agrega `coverage-final.json` por pasta top-level e falha se alguma <85%, enforcement ativado junto com os degraus); rodar no escopo do §3 e salvar `memoria/cobertura-baseline-2026-12.md` (tabela por pasta), citando as duas leituras do laudo como pré-baseline.
Gate: `npm run test:cobertura` roda e imprime as 4 métricas; `npm run test:cobertura:pastas` roda e reporta as pastas (valores do baseline registrados, enforcement sobe com os degraus); `npm test` segue 162/162.

**P3 — (absorvido pelo P1.)** Os knobs retries 3→1 e timeout 120→60 entraram no pacote fast-fail do P1 com base medida (flaky sempre recuperado no retry #1; pior verde 14,8s) e regras de vigia — não exigem mais a prova prévia de 3 rodadas verdes porque os dados existem; a confirmação vira o gate do próprio P1 (2 rodadas verdes pós-aplicação sem flaky retry #2).

**P4 — Eliminar o rebuild duplicado do servidor E2E (custo fixo, menor).** Programador.
`e2e/servidor.mjs` ganha modo "servir dist existente" (ex.: env `GALPAO_E2E_DIST_PRONTO=1` pula o `build()` quando `dist/` existe); o CI builda 1x antes do Playwright.
Gate: nenhum spec alterado; E2E local dirigido verde; mesmo asset servido.

**P5 — Sharding de CI: FORA POR ORA; CONTINGÊNCIA documentada (só se dados pós-P0+P1 indicarem).**
Veredito do laudo `laudo-ci-fastfail-e2e.md`: **sharding é desnecessário agora** — a suíte verde leva 4,2–6,9 min (medido); dividir em 4 shards não compra tempo útil, multiplica o consumo de runner ×4 e **não resolve o caso vermelho** (não reduz o custo das tentativas batendo timeout, só espalha testes ruins por runners diferentes). A guarda certa é `maxFailures` (P1).
Gatilho da contingência (só se disparar, com o pacote fast-fail ativo): **job `e2e` verde passando de 15 min em ≥2 rodadas CI**. Ativação, se algum dia disparar: autorização atual do dono + desenho DevOps pronto — matrix 4 shards × 1 worker (60/60/60/59 equilibra CONTAGEM, não peso: rebalancear pela tabela real do QA), knobs por shard 60s/2/45min, fail-fast false, **artefatos v4 imutáveis com nomes distintos por shard** (`playwright-report-shard-N` ou blob+merge), **agregador com nome exato `e2e`** rodando `if: always()` com passo final que reprova se qualquer shard não for `success`, e prova em PR de teste (método T-052: sem mesclar, sem publicar) transformando as estimativas (verde 5–6 / vermelho 11–13) em medidas.
Gate (só se ativado): contagem 239/25 idêntica; required check preservado; artefatos de todos os shards; agregador reprova propositalmente com shard de teste falho.

**P6 — Wave A: módulos puros sem teste em `src/lib/` + fechar o gap de branches.** Programador.
Prioridade dentro da onda: primeiro fechar `branches 72,95% → ≥75%` no escopo tocado (o gate configurado já reprovaria: furos do laudo §3 — `pdv/local.ts` 31%, `nfce.ts` 62,5%, `relatorio.ts` 61,3% branches, `formato.ts`, `sincronizador.ts`, `lista-compra.ts`, `excel.ts`, `importacao.ts`) para SÓ DEPOIS ativar `npm run test:cobertura` no job `qualidade` do CI com os thresholds atuais. Depois, testar os puros sem cobertura (`formato`, `gs1`, `periodos`, `permissoes`, `monitoramento`, `atualizacao`, `cobranca`, `emissao`, `estoque`, `recursos` — lista final confirmada pelo baseline do P2).
Gate: `npm run test:cobertura` VERDE com os thresholds atuais no CI (primeira vez que o gate existe de fato); pasta `src/lib` (sem dados) ≥90%; `npm test` ≤60s.

**P7 — Wave B: camada `src/lib/dados/` (12 arquivos).** Programador.
Testes com cliente Supabase mockado (`vi.mock`) + `fake-indexeddb` (já devDep): `catalogo.ts`, `movimentos.ts`, `vendas.ts`, `os.ts`, `fiscal.ts`, `lgpd.ts`, `sessao.ts`, `empresas.ts`, `cliente.ts`, `tempo-real.ts` (WebSocket mockado), `index.ts`, `admin/cliente.ts`.
Gate: `src/lib/dados` ≥90%; `npm test` ≤60s.

**P8 — Wave C: componentes `src/components/` (21).** Programador.
Novos devDeps: `jsdom` + `@testing-library/react`. Smoke render de todos + interações nos críticos (`ProdutoForm`, `Etapas`, `Layout`, `Toast`, `ListaMovimentacoes`, `FilaNFCe`).
Gate: `src/components` ≥90%; `npm test` ≤60s (jsdom seletivo por arquivo — `// @vitest-environment jsdom`).

**P9 — Wave D: telas `src/pages/` (33) + `src/contexto/` (3) + `src/pdv/` restante + degraus de threshold.** Programador.
Smoke render por tela com `dados/` mockado; thresholds sobem em degraus auditáveis (atuais 80/80/75/80 → 85 → 90) sempre com o passo de coverage do CI falhando abaixo. Final: `lines/statements/branches/functions = 90/90/90/90`.
Gate: cobertura global ≥90% nas 4 métricas e por pasta ≥85%; CI `qualidade` reprova se cair.

**P10 — Validação final.** QA.
Reexecuta tudo: `lint` | `npm test` | `test:sql` | `build` | `tsc -p e2e` | Playwright completo (`--workers=1`) | `test:cobertura` ≥90. Laudo em `memoria/laudo-testes-t055.md` com antes/depois (tempo CI verde/vermelho, contagem 239/25, cobertura por pasta, JSON anexado).
Gate: laudo verde; NADA commitado/pushed por este ciclo — commit/push só pela cadeia T-052 com QA verde.

### 5.1 Sequência de implementação/QA (ordem revista)

| Ordem | Passo | Quem executa | Quem valida |
|---|---|---|---|
| 1 | P0 specs verdes (15 falhas / 7 arquivos) | QA edita (lista do laudo §4 + política do plano) | QA: 0 falha local + CI verde ≤10 min; PO só nos 1-2 seletores sem substituto óbvio |
| 2 | P1 pacote fast-fail (max-failures=3, retries 1, timeout 60, upload always, step timeout, push→saas) | DevOps | QA prova em run vermelha proposital ≤15 min com artefato (com autorização do dono) + 2 rodadas verdes sem flaky retry #2 |
| 3 | P2 cobertura + baseline oficial | Programador | QA confere baseline e escopo do §3.1 |
| 4 | P3 (absorvido pelo P1) | — | — |
| 5 | P4 servidor E2E sem rebuild duplicado | Programador | QA reexecuta E2E dirigido |
| 6 | P5 sharding (CONTINGÊNCIA) | DevOps (SÓ se o gatilho disparar com dados pós-P0+P1) | QA + DevOps (required check em PR de prova autorizado) |
| 7 | P6 → P7 → P8 → P9 ondas de cobertura | Programador (uma onda por vez, gate por onda) | QA revalida cada onda e os degraus de threshold |
| 8 | P10 laudo final | — | QA |

Cada ordem só começa com a anterior verde; qualquer falha volta ao dono do passo (não ao QA consertar código alheio).

### 5.2 Higiene da árvore (a árvore está suja de trabalho preexistente)

A árvore tem modificações não commitadas de docs, `src` e `worker/` (frente WhatsApp parked, T-053, flag IA, laudos). Regras deste ciclo:
- **Tocar SOMENTE os arquivos do ciclo:** `vite.config.ts`, `playwright.config.ts`, `.github/workflows/testes.yml`, `package.json`, novos `*.test.ts` em `src/`, `e2e/apoio/`, os specs que o QA editar no P0, `e2e/servidor.mjs` (P4) e os documentos de `memoria/` deste plano.
- **Nada de stash, checkout ou discard** de arquivo preexistente; nada em `worker/` (nem os 7 testes não rastreados), `check.mjs`, `memoria/auditoria-pendencias-2027.md`.
- Gate de higiene por passo: `git status` do ciclo só pode mostrar os arquivos do ciclo ALÉM dos preexistentes já documentados no T-047/T-053/T-051.

## 6. Riscos e mitigações

| Risco | Mitigação |
|---|---|
| `max-failures` cortar uma run que se recuperaria | valor conservador (= tamanho da quebra atual, 15) escolhido pelo QA; não afeta a run verde (executa as 239) |
| Reduzir timeout/retries cedo virar flaky vermelho | P3 exige 3 rodadas CI verdes seguidas ANTES de aplicar; se aparecer flaky, o QA reverte e o plano registra |
| `max-failures=3` corta a triagem (só 3 falhas visíveis; resto `did not run`) | risco REGISTRADO no aceite; triagem complementar roda local (limite 0); check segue vermelho, gate intacto |
| `retries=1`/`timeout=60s`: teste que passava no retry #2 ou teste legitimamente lento pode virar vermelho | base medida (flaky sempre retry #1; pior verde 14,8s) + regras de vigia: retry #2 → volta a 2; teste lento → setTimeout individual |
| Sharding (contingência): artefatos v4 colidem e agregador pode "passar" com shard vermelho | nomes distintos por shard ou blob+merge; agregador com passo final que reprova se qualquer shard != success; prova em PR autorizado; ativação só com dados pós-P0+P1 + autorização do dono |
| Upload `if: always()` publica artefato também em verde | custo de storage pequeno, `retention-days: 14` mantém o limite; alternativa `if: failure() \|\| cancelled()` se incomodar |
| Reativar workers>1 reintroduz flakiness (webServer/PGlite compartilhados) | fora de escopo; exigiria isolamento por worker + prova de estabilidade do QA |
| Testes de cobertura deixarem `npm test` lento | guard ≤60s por onda; testes puros/mockados; jsdom seletivo por arquivo |
| Cobertura virar número (testes vazios) | cada onda revisada pelo QA (asserções reais); JSON do coverage anexado ao laudo |
| 90% global escondendo pasta fraca | exigência por pasta ≥85% no aceite |
| Edição de specs por quem não é dono | REGRAS_E2E: Arquiteto lista os afetados, QA edita; teste não é enfraquecido |
| Conflito com trabalho local não commitado (worker/, T-053) | escopo limitado (§5.2); nada de stash/discard de arquivos de outra frente |

## 7. Critérios de aceite (verificáveis; nenhum assert afrouxado, nenhuma execução omitida)

1. `npm run test:cobertura` reporta `lines ≥90`, `statements ≥90`, `branches ≥90`, `functions ≥90` — **escopo = pacote da raiz (app principal, `src/`), Worker fora** — thresholds finais 90/90/90/90 com enforcement no job `qualidade` do CI (ativado só depois de o gate atual passar, P6); **piso por pasta ≥85% verificado por `npm run test:cobertura:pastas`** (script sobre `coverage-final.json`, §3.2, sem mudar denominador; alternativa de glob nativo só após prova empírica na versão instalada; `perFile` por arquivo é endurecimento opcional, não aceite).
2. E2E CI **verde ≤10 min medido na config vigente** (o primeiro número real sai do P0) e **vermelha termina ≤15 min** com relatório publicado — via pacote fast-fail do P1 (`max-failures=3` no CI com RISCO de triagem registrado: só 3 falhas visíveis por run, resto `did not run`, triagem local sem limite; upload `if: always()` + `if-no-files-found: warn` + `timeout-minutes: 5` no step de upload; timeout-minutes no STEP do Playwright, não só no job; trigger `push` restrito à `saas` mantendo o check de PR); contagem **239 testes em 25 arquivos idêntica antes/depois** (`npx playwright test --list`); nenhum teste removido/skipado; `git diff e2e/` só com locators/atributos estáveis editados pelo QA conforme REGRAS_E2E.
3. `retries: 3 → 1` e `timeout: 120s → 60s` no CI com **base MEDIDA** (flaky: máx 1/run, sempre recuperado no retry #1 nas 5 runs verdes lidas + 30 do QA; teste verde mais lento 14,8s → 60s = 4× a margem) e **regras de vigia** (flaky recuperado só no retry #2 → retries volta a 2; teste legitimamente lento → `test.setTimeout` individual, sem reverter o global); gate: 2 rodadas verdes pós-P1 sem flaky retry #2; asserções intactas em todos os passos.
4. Sharding **FORA POR ORA — contingência documentada** (laudo `laudo-ci-fastfail-e2e.md`: verde medido 4,2–6,9 min; sharding multiplica runner ×4 e não resolve o vermelho); disparo SOMENTE se dados pós-P0+P1 mostrarem verde >15 min em ≥2 rodadas CI, com autorização atual do dono; se ativado: balanceamento por peso (tabela do QA), artefatos v4 com nomes distintos por shard (ou blob+merge), agregador `e2e` com passo final que reprova se qualquer shard não for `success`, required check preservado e estimativas virando medidas em PR de prova (método T-052, sem mesclar/publicar).
5. `npm test` ≤60s com todos os novos testes de cobertura.
6. Os 15 specs quebrados pelo redesign do Painel corrigidos pelo QA (7 arquivos) e estáveis em 2 rodadas seguidas.
7. Laudo do QA em `memoria/laudo-testes-t055.md` com antes/depois medidos.
8. Escopo não enganoso (§3.1) + higiene: exclusões do coverage apenas as motivadas e revisadas pelo QA; `git status` do ciclo mostra apenas arquivos do ciclo além dos preexistentes documentados; nada commitado/pushed neste ciclo; `worker/`, `check.mjs` e `memoria/auditoria-pendencias-2027.md` intocados.

## 8. Coordenação

- **QA:** P0 (edição dos 15 specs, dono único; PO nos 1-2 seletores sem substituto óbvio), prova de estabilidade do P3, revalidação por onda, laudo P10; tabela de durações do laudo é a fonte oficial se o sharding disparar.
- **DevOps:** P1 (max-failures + `if: always()`), P3 (retries/timeout após prova), P5 somente sob gatilho.
- **Programador:** P2, P4, P6-P9 (nenhum commit/push próprio — push coordenado pelo Teste via cadeia T-052).
- **Arquiteto:** este plano, a lista/política de seletores do P0 e ajustes de rota conforme as medições.
- **Teste/dono:** decisão de escopo da meta de cobertura (o laudo §6-P3 registra o caminho barato — 90% na lógica pura + E2E para UI — versus o caminho caro do plano atual: 90% sobre todo `src/` com testes de componente; este plano mantém o alvo global como pedido, e a revisão pode reabrir a decisão com o dono sem afrouxar nada do que já está medido).
