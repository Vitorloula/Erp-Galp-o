# Laudo DevOps - gate de publicacao na branch `saas` (10/12/2026)

Escopo: owner escolheu **exigir workflow verde antes de qualquer entrada/publicacao na `saas`**.
Configurado na branch `saas` do GitHub (`Vitorloula/Erp-Galp-o`). Nada de codigo do ERP foi
alterado; nenhum deploy foi feito em producao; nenhum push direto na `saas`.

## 1. Configuracao final (GitHub, branch protection)

Estado **antes**: nenhuma protecao na `saas` (`GET /branches/saas/protection` -> 404 "Branch not
protected"), 0 rulesets no repo, nenhuma branch protegida. **Nao havia protecao existente a
preservar** - nada foi sobrescrito.

Estado **depois** (PUT `/repos/Vitorloula/Erp-Galp-o/branches/saas/protection`, status 200; confirmado
por GET de leitura, 200):

| Parametro | Valor | Motivo |
| --- | --- | --- |
| `required_status_checks.contexts` | `["qualidade", "e2e"]` | os dois jobs do workflow `Testes` (`.github/workflows/testes.yml`) |
| `required_status_checks.strict` | `false` | nao exige branch atualizada antes do merge |
| `required_pull_request_reviews.required_approving_review_count` | `0` | **PR obrigatorio, sem aprovacao humana** (o gate e o check verde; nao trava o dono esperando alguem aprovar) |
| `dismiss_stale_reviews` / `require_code_owner_reviews` / `require_last_push_approval` | `false` | sem exigencia extra |
| `enforce_admins` | `true` | vale tambem para o dono/admin: nenhum caminho sem CI |
| `restrictions` | nenhuma | nao restringe quem pode abrir PR |
| `allow_force_pushes` | `false` | nao fura o historico |
| `allow_deletions` | `false` | nao apaga a branch |
| `lock_branch`, `block_creations`, `required_linear_history`, `required_conversation_resolution`, `allow_fork_syncing` | `false` | defaults |

Efeito: **toda entrada na `saas` passa por PR** e o merge so acontece com `qualidade` e `e2e`
verdes. Push direto e recusado pelo GitHub com
`GH006: Protected branch update failed ... Changes must be made through a pull request`.

## 2. Como isso encaixa com a publicacao (Pages)

A Cloudflare Pages publica **por push na `saas`**, nao por merge. Com a protecao acima, o push direto
na `saas` fica bloqueado, entao **o unico caminho de publicacao passa a ser PR -> checks verdes ->
merge**, e o merge gera o push que a Pages transforma em build/deploy de producao. Ou seja: o gate
agora vale para a publicacao de verdade, sem precisar mexer no mecanismo do Pages nem pedir token.

Requisito residual (nao bloqueia o gate, mas convem saber): o merge na `saas` cria um commit novo
que a Pages vai buildar; os checks `qualidade`/`e2e` exigidos sao os do **head do PR** (o commit
validado), e nao os do commit de merge. Com `strict: false` o merge nao exige que a `saas` esteja
atualizada. Se o dono quiser que o **commit de merge** tambem passe pelo CI antes de ir ao ar, o
caminho e o job `deploy` no CI (opcao (b) do `devops-estado.md` §3.8, que exige token do Cloudflare
em secret do GitHub, gerado pelo dono) - **nao foi feito**.

## 3. Validacao (leitura/API + branches de teste descartaveis, sem merge na `saas`)

### 3.1 Prova de 10/12/2026 (revalidacao, criterio do PO: **apenas PR vermelho, sem merge e sem push de teste na `saas`**)

Configuracao lida de volta pela API em 10/12/2026 (`GET /branches/saas/protection` -> 200), sem
reescrever nada:

| Parametro | Valor lido | Onde aparece na UI do GitHub |
| --- | --- | --- |
| `required_status_checks.contexts` | `["qualidade", "e2e"]` | "Require status checks to pass before merging" |
| `required_status_checks.strict` | `false` | "Require branches to be up to date" desligado |
| `required_pull_request_reviews.required_approving_review_count` | `0` | "Require a pull request before merging" **ligado**, "approvals" = 0 (opcional) |
| `enforce_admins.enabled` | `true` | "Do not allow bypassing the above settings" (admins incluidos) |
| `restrictions` | `null` | "Do not restrict who can push matching branches" |
| `allow_force_pushes` / `allow_deletions` | `false` / `false` | sem force push, sem deletar branch |

Prova executada:

- Branch descartavel `teste/gate-vermelho` (worktree isolada, a partir de `origin/saas` `f00de32`)
  com **um unico arquivo de teste falho de proposito** (`src/lib/gate-vermelho-t052.test.ts`,
  `expect('workflow-vermelho').toBe('workflow-verde')`). Nada de `src/` de produto foi tocado.
- PR **#6** aberto para a `saas` (API, HTTP 201). O job `qualidade` do workflow `Testes` ficou
  **failure** (o teste proposital quebrou) e o PR ficou com `mergeable_state: blocked`.
- **Merge recusado**: `PUT /pulls/6/merge` -> **HTTP 405**, *"2 of 2 required status checks have not
  succeeded: 1 failing"*. Repetido em dois momentos (com o `e2e` ainda rodando e depois com o `e2e`
  cancelado pelo `concurrency: cancel-in-progress`): **405 nos dois**. Nenhum merge, nenhum push na
  `saas`, nenhuma branch de teste na `saas`.
- O job `e2e` **não chegou a concluir** nessa rodada (o `concurrency` do workflow cancelou o run
  anterior e o re-run foi interrompido na hora da limpeza). Isso **não enfraquece a prova**: a
  recusa do merge se apoia no `qualidade` **failure**, que e o job que determina o bloqueio
  (*"1 failing"*). Nao se tentou de novo para nao gastar mais runner do necessario.
- **Nenhum deploy de producao**: `https://erp-galp-o.pages.dev` continua respondendo **200** e
  servindo o **mesmo asset de antes** (`assets/index-PACJEdUM.js`); o unico build novo foi o
  **preview** da branch de teste (check "Cloudflare Pages" = success, ou seja, build de preview).
- Branch e PR de teste removidos ao fim (PR #6 **closed, `merged: false`**; branch
  `teste/gate-vermelho` apagada; run em andamento cancelado); worktree temporario apagado;
  repositorio local com as modificacoes preexistentes intactas (nada commitado, nada descartado).
- **Estado final conferido**: branches do repo = `saas` (`f00de32`, **inalterada**), `main`,
  `ia-autonoma/*`; nenhum PR aberto; producao em HTTP 200 servindo `assets/index-PACJEdUM.js`.
- `rulesets` do repo: **vazio** (0), ou seja, nao existe regra paralela que conflitaria com a
  branch protection.

Observacao sobre o criterio do PO: como a protecao esta aplicada **na propria `saas`** (e nao em
branches de teste com configuracao copiada), a prova nao depende de simular a regra noutra branch.
O push direto na `saas` **nao foi testado de proposito** (criterio do PO); o caminho de publicacao
continua sendo PR -> checks verdes -> merge, que e o que o Pages builda.

### 3.2 Validacao original (10/12/2026, primeira rodada)

- **Push direto bloqueado**: branch descartavel `teste/pr-obrigatorio` com **a mesma configuracao**
  (checks + PR obrigatorio + `enforce_admins`) -> `git push` de commit novo recusado com
  `GH006 ... Changes must be made through a pull request` + `2 of 2 required status checks are
  expected`. A configuracao da `saas` foi lida depois e confere parametro a parametro.
- **Merge sem CI verde bloqueado**: PR de teste com um `.test.ts` falho de proposito -> job
  `qualidade` ficou **failure** e o merge via API foi recusado com **HTTP 405**
  (*"2 of 2 required status checks have not succeeded: 1 failing"*). PR fechado sem merge.
- **Merge com CI verde e 0 aprovacoes humana liberado**: PR de teste com `qualidade` e `e2e`
  verdes -> merge via API **HTTP 200 "Pull Request successfully merged"**, sem nenhuma review humana
  registrada. Prova que o gate nao trava o fluxo legitimo.
- **Nenhum deploy de producao**: o site `https://erp-galp-o.pages.dev` responde **200** servindo o
  mesmo asset de antes (`assets/index-PACJEdUM.js`), e o ultimo deployment de producao continua sendo
  `06a746b0` (commit `f00de32`, 24/11). As unicas builds novas foram **preview** de branches de teste.
- **Limpeza**: todas as branches de teste (`teste/*`), suas protecoes temporarias e os PRs #3, #4 e #5
  foram removidos/fechados (nenhum merge na `saas`). Worktrees temporarios apagados, repositorio local
  com as mesmas modificacoes de antes (nada commitado, nada descartado) e nenhum arquivo alterado em
  `src/` ou `worker/`. Arquivo temporario com o token apagado.
- **Nenhuma alteracao de fluxo de deploy** e **nenhum token gerado/pedido**.

## 4. Limitacoes / nao verificado

- **MCP do GitHub continua sem sign-in** ("the sign-in server cannot register OpenBot as an app"):
  a configuracao foi feita pela **API REST do GitHub** com o token admin da maquina (escopo
  `gist, repo, workflow`).
- **O MCP da Cloudflare ficou indisponivel durante a sessao** (perda de conexao/scope no fim do
  trabalho), entao a conferencia final de deployments foi feita pelo **site publico** (HTTP 200 e mesmo
  asset) e pelo historico ja coletado antes da queda. A lista de deployments do Pages **nao foi
  relida** no fim; se o owner quiser o fechamento exato, e so repetir a leitura.
- **Cobrancas da Cloudflare nao conferidas** (endpoint de faturamento responde 403 para esta
  credencial) - fora do escopo.
- **Previews de teste ficaram no Pages**: deploys de *preview* de branches `teste/*` (URLs
  `https://<id>.erp-galp-o.pages.dev`, de 10/12). Nao afetam producao e **nao foram apagados** -
  remover deployment e acao que precisa de confirmacao do dono.
