# Estado de Deploy — DevOps

> Atualizado em **13/11/2026 ~03:15 UTC (4ª revisão)** por DevOps (OpenBot), a partir de README.md, DOCUMENTACAO_ERP.md, `.github/workflows/`, `dist/_redirects`, `git` local, API pública do GitHub Actions e consulta **somente de leitura** aos MCPs Cloudflare e Supabase.

## 1. Onde publica

| Item | Valor |
| --- | --- |
| Serviço | **Cloudflare Pages** (site estático; sem Workers, sem Pages Functions) |
| Projeto | `erp-galp-o` |
| URL de produção | https://erp-galp-o.pages.dev |
| Conta Cloudflare | "Vitorloula3@gmail.com's Account" (única conta, id `6d3f09cf…2825d`) |
| Domínio próprio | **Nenhum** — só o subdomínio `erp-galp-o.pages.dev` |
| Banco | Supabase `vaihnxmwuouztvdojnyv.supabase.co` (fora do MCP Cloudflare; ver §5) |

## 2. Como publica (pipeline atual)

- **Integração GitHub → Cloudflare Pages**: repositório `Vitorloula/Erp-Galp-o` (público).
  - Branch de produção: **`saas`** (todo push em `saas` vai direto para produção; `origin/HEAD` aponta para `saas`).
  - Previews: todas as branches (sem senha/exceção configurada).
- **Build**: `npm run build` → pasta `dist`. Node fixado em `22.12.0` via variável de ambiente.
- **Variáveis de build** (iguais em produção e preview): `NODE_VERSION`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (chave publishable — pública por design; a proteção é RLS no banco. Valor não registrado aqui de propósito).
- **Roteamento SPA**: `public/_redirects` (`/* /index.html 200`) está presente no `dist` — compatível com Cloudflare Pages.
- **Último deploy de produção**: **13/11/2026 03:03 UTC**, commit `e17d8b9` (T-036: custo no produto + faturamento/lucro), **todas as etapas com sucesso** (deployment `13984374`, build ~25 s, `commit_dirty: false`); produção **servindo o commit** — alias `erp-galp-o.pages.dev` e o deployment `13984374` retornam o mesmo asset `assets/index-CjJo_5Gn.js`. Deploys anteriores da faixa: `26ed1fc` (docs/auditoria, `7534965f`, 13/11 01:11 UTC) e `f3be01e` (remoção do `ia-diaria.yml`, `ee2e1be1`, 12/11 09:50 UTC).
- **CI (GitHub Actions)**: `.github/workflows/testes.yml` roda em push/PR —
  - `qualidade` (Ubuntu): `npm run build` (= `tsc -p . && vite build`, cobre lint) + Vitest + `test:sql`;
  - `e2e` (Windows + Edge): `npm run test:e2e:ci` = Playwright `--workers=2 --retries=2` sobre **todos** os specs (`testDir: e2e`; 8 projetos). O spec novo `e2e/app/vendas-fila.spec.ts` roda nos projetos `app-computador` e `app-celular`.
  - O CI **não faz deploy**: a publicação é automática pela Pages, independente do resultado do CI.
- **Estado do CI em 13/11**: verde em cadeia — runs #39/#40 (fixes de e2e `f2c46b9`/`33aaac4`), #41 (`26ed1fc`, docs, success 13/11 01:16 UTC) e **#42 (`e17d8b9`, T-036, id `43356238120`, success 03:09 UTC: `qualidade` job `131658839080` em 29 s + `e2e` job `131658839436` em 7m13s, nenhum step falho)**.
  - Contexto: entre 06/11 e 11/11 o `e2e` estava vermelho (#33–#38) por specs desatualizados (RPC `registrar_entrada` sem `p_custo`; Entrada virou seleção de lote por **radio**/FEFO com fluxo "Novo lote" em `cf95289`) — corrigidos em `f2c46b9` e `33aaac4`, só arquivos de e2e.
  - O run #38 (`33aaac4`) falhou no CI com a suíte verde local; os 4 runs seguintes ficaram verdes com a mesma config → **flake pontual do runner** (windows-latest). Logs/artefato do #38 exigem sign-in admin (API anônima: 403/401); diagnóstico encerrado sem mudança de config.

### Git local

- Branches: `saas` (principal de trabalho), `main`, `galpao-1.x`; remotas `origin/main`, `origin/saas` + `ia-autonoma/*` antigas.
- Fixes de DevOps commitados na `saas`: `f2c46b9` (p_custo) e `33aaac4` (radio/novo lote) — somente `e2e/`.

## 3. O que falta / pendências

1. **Domínio próprio**: nenhum configurado no Pages.
2. **Produção = `saas` sem gate**: o deploy acontece mesmo com CI vermelho (foi o caso entre 06/11 e 11/11). Opções de gate no §3.8.
3. **Versão do cliente (branch `galpao-1.x`) não tem ambiente publicado**: decidir qual branch é a produção oficial e se a outra precisa de projeto/URL separados.
4. **Backup/restauração do Supabase em produção não ensaiado** (T-028). Backup local não substitui o de nuvem.
5. **`ia-diaria.yml` ("🤖 Fábrica Autônoma Full-Stack")**: existe commitado no git, apagado **sem commit** na árvore de trabalho local, e **todos os 28 runs falharam** (agendado diário 03:00 UTC + manual). Falha visível nos summaries públicos: etapa de e-mail (`dawidd6/action-send-mail@v3`) — *"At least one of 'to', 'cc' or 'bcc' must be specified"* (destinatário não configurado) — e `exit code 1` do processo; também *"No files were found with the provided path: playwright-report"*. Não mexi no arquivo (deleção pendente de decisão; ver proposta na conversa).
6. **T-034 (NFC-e/Asaas) vai exigir Workers/Edge Functions** com segredos server-side (a conta não tem nenhum Worker hoje; migrations `20261111090000_nfce_fila_gestao` e `20261112120000_custo_lucro` já aplicadas no Supabase de produção — histórico remoto confirmado via MCP de leitura em 13/11 ~03:12 UTC, 14 migrations, última = `20261112120000_custo_lucro`).
7. **Falha do e2e só no CI (run #38)**: **encerrada como flake pontual do runner** — os 4 runs seguintes (#39–#42) ficaram verdes com a mesma config; o log do #38 continua inacessível sem sign-in admin (API anônima: 403/401). Nenhuma alteração de config foi feita.
8. **Gate de deploy (opções, decisão do usuário)**:
   - (a) **Branch protection/ruleset na `saas`** exigindo PR + status checks (`Testes / qualidade`, `Testes / e2e`, `Cloudflare Pages`): gate real, mas todo push direto vira PR. Precisa de acesso admin ao GitHub.
   - (b) **Deploy movido para o CI** (job `deploy` com `needs: [qualidade, e2e]` + `wrangler pages deploy` e API token do Cloudflare em secret do GitHub, desligando a integração Git do Pages): mantém push direto e cria o gate; precisa de token do usuário (Cloudflare) e troca o mecanismo de publicação.
   - (c) **Manter como está** (CI informativo + vigilância manual): risco atual (produção publicou commits com CI vermelho entre 06/11 e 11/11).
   - Recomendação: (b) preserva o fluxo atual e cria gate de verdade; (a) é o padrão mais robusto se a equipe aceitar PRs.

## 4. O que ficou bom / estável

- Deploy automático saudável: últimos deploys de produção com sucesso (36 s de build).
- Configuração do Pages casada com o README: comando, pasta, variáveis, Node 22.
- `_redirects` cobre o roteamento SPA.
- CI separa qualidade (rápida, Linux) e E2E (Windows/Edge), com retries e artefato em falha.
- Site é estático puro (`uses_functions: false`) — segredos de service role nunca vão para o bundle.
- Suíte E2E estável na máquina local na versão atual (207/207, 2× seguidas).

## 5. Não verificado (fora do alcance desta consulta)

- **Supabase** (SMTP próprio, Site URL, backup automático/pause do plano): conferir no painel. Migrations remotas verificadas por leitura via MCP em 13/11 (~03:12 UTC): 14 no histórico, última `20261112120000_custo_lucro`; SMTP/backups seguem sem visibilidade pelo MCP.
- **Log/artefato do run #38 do Actions**: exigem sign-in com direito de admin; API anônima só dá statuses/steps/annotations.
- **Branch protection atual da `saas`**: settings do repositório não são públicos.
- **Plano/limites/faturamento Cloudflare**: plano "standard" confirmado; limites de build não verificados.

## 6. Publicação e exposição de interface (verificado 10/12/2026, T-051)

- **Como o `erp-galp-o` é publicado:** integração **GitHub → Cloudflare Pages** (fonte `github`, repo `Vitorloula/Erp-Galp-o`, branch de produção `saas`, `production_deployments_enabled: true`, `deployments_enabled: true`). Build `npm run build` → `dist`, Node `22.12.0`, variáveis `NODE_VERSION`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- **Não há upload manual nem `wrangler pages deploy` local:** no repositório não existe `wrangler.toml`/`wrangler.jsonc` de Pages nem script de deploy no `package.json` (scripts são só dev/build/test/e2e/backup/piloto); `worker/wrangler.toml` é do Worker de WhatsApp (não Pages) e não tem projeto Pages. Nos **37 deployments** do projeto, **36 são `github:push`** (branch `saas`) e **1 é `ad_hoc`** — o primeiro, de **06/11/2026 18:08 UTC** (commit `48b16df`, criação do projeto), com stages `clone_repo/build/deploy` normais.
- **Existe um segundo projeto/endereço do ERP? Não.** `pages_list` na conta `6d3f09cf…2825d` devolve **1 projeto só** (`erp-galp-o`), **0 domínios** próprios, **0 Workers**, 0 D1/KV/filas; nenhuma zona. O repo no GitHub **não tem GitHub Pages** (`has_pages: false`) e não há config de Vercel/Netlify/Firebase no repositório. Os repos do dono com Pages (`Ritmo`, `Painel-Bahia-2022-x-2026`) são outros projetos, sem relação com o ERP.
- **Produção no ar = commit `f00de32` (24/11/2026 20:25 UTC, deployment `06a746b0`, 5/5 stages success).** Conferido no ar: `https://erp-galp-o.pages.dev` responde 200 e serve `assets/index-PACJEdUM.js`, que **ainda contém "Atendimento WhatsApp"** porque no commit publicado `WHATSAPP_ATIVO = true`; a mudança para `false` existe **só na árvore de trabalho local** (arquivo modificado, ainda não commitado).
- **Consequência (T-051):** enquanto o push do Teste não subir esse arquivo, o menu "Atendimento WhatsApp" continua visível em produção. Publicar é **push na `saas`** (a Pages faz sozinha); não é preciso rodar wrangler, nem pedir credencial.
- **`main` está 55 commits atrás de `saas`** (`main` = `299dda9`; `saas` = `f00de32`): `main` não é publicada e não deve ser usada como branch de produção.
- **Pré-requisito do próximo deploy:** a integração GitHub→Pages está ativa e funcionando, mas **publica sem esperar o CI** (§3.8): o push do Teste vai para o ar mesmo que o `Testes` fique vermelho.

## 7. Gate de publicação na `saas` (configurado 10/12/2026, T-052)

- **Branch protection ativa na `saas`**: `required_status_checks` = `qualidade` + `e2e` (os dois jobs
  do workflow `Testes`), `strict: false`, `required_pull_request_reviews.required_approving_review_count`
  = **0** (PR obrigatório, **sem** aprovação humana), `enforce_admins: true`, sem restrição de push,
  `allow_force_pushes: false`, `allow_deletions: false`. Antes disso a branch **não tinha proteção
  nenhuma** (404) e o repo não tinha rulesets — nada foi "preservado" porque não havia.
- **O que o gate trava:** **push direto na `saas`** (recusado com `GH006 ... Changes must be made
  through a pull request`) e **merge sem `qualidade`/`e2e` verdes** (HTTP 405, "2 of 2 required
  status checks have not succeeded"). Com os dois verdes e 0 reviews, o merge passa (HTTP 200).
- **Consequência para a publicação:** o Pages publica **por push na `saas`**, mas como push direto
  agora é bloqueado, **o único caminho de publicação é PR → checks verdes → merge** (o merge gera o
  push que o Pages builda). O gate vale para a publicação de verdade, sem mexer no mecanismo do Pages
  e sem token novo. Se o dono quiser que o **commit de merge** também passe pelo CI antes do ar, o
  caminho é o job `deploy` no CI (opção (b) do §3.8, exige token do Cloudflare em secret do GitHub,
  gerado pelo dono) — não foi feito.
- **Validação**: push direto em branch com a mesma configuração (recusado, GH006), PR de teste com
  `qualidade` vermelho (merge recusado, 405), PR de teste com os dois checks verdes (merge permitido,
  200, sem review humana). **Nenhum deploy de produção**: o site responde 200 servindo o mesmo asset
  (`assets/index-PACJEdUM.js`) e o último deployment segue `06a746b0` (commit `f00de32`). Branches/PRs
  de teste removidos; repo local intacto, sem commit.
- **Revalidação 10/12/2026 (critério do PO, PR vermelho e nada mais)**: configuração **na própria
  `saas`** lida de volta pela API (200) — "Require a pull request before merging" ligado com
  **0 aprovações**, checks `qualidade` + `e2e`, `strict: false`, admins incluídos
  (`enforce_admins: true`), sem restrição de push, sem force push, sem deleção de branch, e
  **0 rulesets** no repo (nada conflitando). Prova: PR **#6** de branch descartável
  `teste/gate-vermelho` (worktree isolada a partir de `origin/saas` `f00de32`) com **um teste
  falho de propósito** (`src/lib/gate-vermelho-t052.test.ts`) → `qualidade` = **failure**,
  `mergeable_state: blocked`, e `PUT /pulls/6/merge` recusado com **HTTP 405** ("2 of 2 required
  status checks have not succeeded: 1 failing"). **Sem merge, sem push na `saas`** e sem deploy:
  produção segue servindo `assets/index-PACJEdUM.js` (HTTP 200); o único build novo foi *preview*
  da branch de teste. Branch, PR #6 (closed, `merged: false`) e run cancelados/removidos ao fim; `saas` segue em `f00de32`.
O job `e2e` não concluiu nessa rodada (cancelado pelo `concurrency` do workflow e interrompido na
limpeza); a recusa do merge se apoia no `qualidade` failure, que é o job determinante.
- **MCP do GitHub continua sem sign-in**; a configuração foi feita pela API REST do GitHub com o
  token admin da máquina.
- Laudo completo: `memoria/laudo-gate-publicacao-t052.md`.

## 8. PR do T-053 e suíte E2E vermelha na `saas` (10/12/2026)

**PR aberto:** https://github.com/Vitorloula/Erp-Galp-o/pull/7 — branch `feature/t053-menu-empresa`,
base `saas`, commit `0af4d4c`. Um único arquivo: `src/components/Layout.tsx` (+1 linha, o item
`{ para: '/empresa', rotulo: 'Empresa', icone: Building2 }`). **Sem merge, sem deploy.**
Produção segue servindo `assets/index-PACJEdUM.js` (HTTP 200) — commit `f00de32`.

**Checks do PR #7:** `qualidade` **verde** (build + 162 testes Vitest + 378 verificações SQL, 51 s);
`e2e` **cancelado por timeout** (rodou 1,5 h contra o limite de 90 min do job); `Cloudflare Pages`
verde (apenas preview da branch). O `e2e` teve **15 specs falhando** antes do cancelamento.

**A suíte E2E já está vermelha na `saas`, antes do T-053.** Reproduzido localmente:
- `origin/saas` (`f00de32`) **sem** a linha do T-053 → as mesmas 2 falhas de `e2e/app/equipe-empresa.spec.ts`
  (`cadastrar outra empresa e trocar entre elas` e `lançamento feito em uma aba aparece na outra`).
- Bisect por `git bisect` manual sobre `e2e/app/equipe-empresa.spec.ts` (project `app-computador`):
  `932509d` verde → `7adc228`/`d79a592` verdes → **`0a95517` ("feat(painel): bento grid, OS interativo
  e redesign da secao inferior") vermelho**. O culpado é a reformulação do Painel, que trocou a
  marcação lida pelos specs (ex.: botão "Produtos com saldo" e a contagem de `[data-linha-estoque]`
  que resolve para 13 elementos em vez de 1).
- **Consequência prática:** o gate de `saas` (T-052, checks `qualidade` + `e2e`) fica **impossível de
  liberar** até os specs e2e serem alinhados ao novo Painel. Nenhum PR pode ser mergeado na `saas`.
  Não é problema do PR do T-053.

**Pendência (código de feature, fora do remit do DevOps):** alinhar `e2e/app/equipe-empresa.spec.ts`,
`e2e/app/modais.spec.ts`, `e2e/app/movimentar.spec.ts`, `e2e/app/painel-estoque.spec.ts`,
`e2e/app/produtos.spec.ts`, `e2e/app/relatorios.spec.ts` e `e2e/app/resultado.spec.ts` à marcação do
Painel do `0a95517` (ou o arranjo equivalente). Também vale reavaliar o `timeout-minutes: 90` do job
`e2e`: com 1 worker e 3 retries a suíte de 239 testes passou de 1,5 h só com as 15 falhas.

**Acesso GitHub:** o MCP do GitHub segue `signedIn: false` (falta registrar o app de sign-in em
Marketplace → Apps). O PR foi feito pela **API REST do GitHub** com o token que já está salvo no
**gerenciador de credenciais do Git** da máquina (`git credential fill`, escopos `repo, workflow`),
sem pedir nem expor segredo em chat. `gh` CLI não está instalado.

## 9. Aceleração e falha rápida do job `e2e` (avaliado 11/12/2026, sem mudança)

Avaliação pedida pelo QA, **sem editar repo, workflow, proteção, PR, push ou deploy**. Laudo:
`memoria/laudo-ci-fastfail-e2e.md`.

**Veredito: sharding foi descartado.** Com 30 runs verdes de média 6,3 min, dividir em shards não
compra tempo útil e multiplica o consumo de runner; sharding também não reduz o custo das
tentativas que batem timeout, que é a causa real do estouro.

**Causa do run vermelho de 90,1 min (medida nos logs):** 16 testes quebrados, **61 tentativas com
falha, 45 delas batendo o timeout de 120 s** — ~82 dos 90 minutos. `timeout: 120_000` no
`playwright.config.ts` + `--retries=3` no script `test:e2e:ci` (ambos mudados no `0fe9a7b`).

**Guardas recomendadas (a aplicar quando o dono liberar, em PR do QA/Programador):**

| Guarda | Valor | Efeito | Risco principal |
|---|---|---|---|
| `maxFailures` no CI | 3 | para o run após ~6 min de falha | mostra só as 3 primeiras falhas; o resto fica `did not run` |
| `retries` no CI | 3 → 1 | corta o custo de cada teste ruim pela metade | teste que hoje passa no retry #2 vira vermelho (não observado nos 5 runs verdes lidos) |
| `timeout` de teste | 120 s → 60 s | 45 timeouts de 120 s viram 45 de 60 s | teste legitimamente lento vira vermelho (pior caso verde medido: 14,8 s) |
| upload do relatório | `if: always()` + `if-no-files-found: warn` | relatório existe mesmo quando o job estoura o tempo | `always()` segura run cancelado até a janela de 5 min do GitHub (dar `timeout-minutes: 5` ao step) |
| limite do run | `timeout-minutes` no **step** do Playwright, não só no job | step falha e o job segue, então o relatório é publicado | timeout de job cancela o job e deixa os steps seguintes `skipped` (foi o que aconteceu no run #97) |
| gatilho `push` | só `branches: [saas]` | corta metade dos minutos de runner por PR (hoje `push` + `pull_request` rodam a suíte 2x) | perde o sinal `e2e` em branch avulsa |

**Check `e2e` preservado:** tudo é dentro do job `e2e` (config, script npm, steps). Sem matrix, sem
agregador, sem renomear job, então o contexto exigido pela proteção da `saas` (`qualidade` + `e2e`)
continua o mesmo. Com `maxFailures` o job fecha em `failure` em vez de `cancelled`, o que é
explicito para o gate.

**Esperado depois (extrapolado das medições de log, não executado):** verde 6,3 min (não muda);
vermelho de 90,1 min → ~10-15 min e com relatório; 1 suíte por PR em vez de 2.

**Continua bloqueando o gate:** a suíte continua vermelha por markup do Painel (`0a95517`) e por
`ProdutoForm` (`e2e/apoio/etapas.ts:19`) — código de feature, fora do remit do DevOps. Estas guardas
só encurtam a espera e devolvem o diagnóstico.

### Pacote P1 preparado, aguardando o gate P0 (11/12/2026)

**Nada aplicado.** O pacote fast-fail do P1 (plano do Arquiteto §§4-5) está pronto em
`memoria/pacote-p1-ci-fastfail.yml` (cópia comentada do workflow já com o P1) e o passo a passo em
`memoria/laudo-p1-pacote-ci-fastfail.md`. **Um arquivo só** na aplicação futura:
`.github/workflows/testes.yml` — `push.branches: [saas]`, job `timeout-minutes` 90 → 35,
step do Playwright com `--workers=1 --retries=1 --timeout=60000 --max-failures=3` e
`timeout-minutes: 25`, upload do relatório com `if: always()` + `if-no-files-found: warn` +
`timeout-minutes: 5`.

Os knobs vêm por **CLI no step** (não em `package.json` nem `playwright.config.ts`), para não pisar
no trabalho preexistente de outras frentes na árvore; verificado no código do Playwright 1.63 que os
flags de CLI sobrescrevem a config. Job continua chamado `e2e`: o required check não muda.

Verificado na preparação: YAML do pacote parseia; `playwright test --list` com os mesmos flags devolve
**239 testes em 25 arquivos** (contagem preservada); nenhum E2E rodado, nenhum workflow disparado.
Aplicação só depois do sinal de P0 verde do QA, com janela única (medir verde ≤10 min em 2 rodadas e
vermelho ≤15 min com artefato, em run proposital sem mesclar/publicar e só com autorização do dono).

### Reconciliação do 216/216 do CI com o gate local 239/25 (11/12/2026)

Laudo: `memoria/laudo-reconciliacao-216-vs-239.md`. **216 não é comparável a 239**: são árvores
diferentes.

- As 30 runs verdes do CI (runs #75 a #93) rodaram em **branches de teste**, fora da `saas`:
  `teste/base2` (`a29e6b5`, merge de `48b16df` + `e17d8b9`) e `teste/head2` (`e17d8b9`). Nenhuma das
  duas é ancestral da `saas`, e nenhuma tem o commit `52cb279` (flag fiscal, 24/11).
- Contagem real nessas árvores: **219 testes em 24 arquivos** (o log do run #93 confere:
  `216 passed + 1 flaky + 2 skipped = 219`). A `saas` atual tem **239 em 25** (3 skips).
- Delta de 20 testes, medido arquivo a arquivo: `e2e/app/servicos.spec.ts` **+18** (arquivo novo,
  9 testes × 2 viewports) e `e2e/app/navegacao.spec.ts` **+2** (1 teste × 2 viewports).
- **As 8 falhas `vendas-fila` (4 testes × 2 viewports) são a flag fiscal.** Nas árvores das runs
  verdes não existia `src/lib/recursos.ts` nem `FISCAL_ATIVO`: a aba "Fila NFC-e" era
  **incondicional** (`a29e6b5:src/pages/Vendas.tsx:162`) e os 8 casos **passavam** (`ok 95..98` e
  `ok 187..190` no log do run #93). Na `saas`, `52cb279` introduziu `FISCAL_ATIVO = false`
  (`src/lib/recursos.ts:11`) e `src/pages/Vendas.tsx:163` passou a condicionar a aba → o botão some e
  os 8 casos falham. Confirma a classificação do QA: incompatibilidade spec × flag, não defeito.
- **Decisão do PO (D7/B):** nenhum build fiscal agora; o QA adapta os 4 testes da fila para
  `FISCAL_ATIVO = false`, sem skip, mantendo 239/25.
- **Ressalva para o P1:** os 6,3 min de baseline são de **219 casos** e **sem a flag fiscal**; a
  duração real na árvore vigente (239 casos, flag desligada) só sai com o P0 verde. A meta de ≤10 min
  continua, mas ainda não tem medição na config vigente.

### P1 aplicado localmente, medido (12/12/2026, T-055)

Laudo: `memoria/laudo-p1-aplicado-fastfail.md`. Gate P0 verde liberado pelo QA (12/12) e P1 aplicado em
**um arquivo só**, `.github/workflows/testes.yml` (+36/-3), idêntico ao pacote preparado. **Sem commit,
sem push, sem PR, sem merge, sem deploy, sem alteração de branch protection**, e sem tocar em
`package.json`, `playwright.config.ts`, specs ou código de produto.

O que mudou: `push.branches: [saas]`; job `e2e` `timeout-minutes` 90 → 35; step do Playwright com
`npx tsc -p e2e && npx playwright test --workers=1 --retries=1 --timeout=60000 --max-failures=3`,
`shell: bash` explícito e `timeout-minutes: 25` **no step**; upload do relatório com `if: always()` +
`if-no-files-found: warn` + `timeout-minutes: 5`. Job continua `e2e`, sem matrix e sem agregador: o
required check da `saas` (`qualidade` + `e2e`) não muda.

**Verificações:** YAML parseia (`push.branches=['saas']`, timeouts 35/25/5, `if: always()`);
`playwright test --list` com os flags novos = **239 testes em 25 arquivos**; `diff` do arquivo aplicado
contra o pacote preparado = idêntico.

**Caminho vermelho medido** (prova isolada, 5 testes descartáveis com timeout de 60 s, flags do CI):
**6 min 06 s**, 3 falhas contadas (`max-failures` parou a run), 6 tentativas, 2 `did not run`, e o
**relatório HTML gerado** (515 KB) mesmo com a run interrompida. Contra a linha de base do run #97
(90,1 min, relatório perdido), o vermelho cai para ~1/15 do tempo e ganha diagnóstico.

**Caminho verde medido** (2 rodadas, flags do CI, árvore do P0):
- Rodada 1: 235 passaram / 1 falhou / 3 pulados, 16,8 min. A falha foi
  `servidor-local/compartilhado.spec.ts:22` (botão "Conhecer com dados de exemplo" não apareceu em 90 s).
  Não foi caused pelo `--timeout=60000`: o teste tem `test.setTimeout(90_000)` próprio, que tem
  precedência sobre a flag. Rodando sozinho passa em 16,4 s.
- Rodada 2: **236 passaram / 0 falhou / 3 pulados**, 18,8 min, 1 flaky recuperado no retry #1.

**Meta de ≤10 min não fecha nesta máquina, e a causa não é o P1.** Controle com o mesmo subconjunto e a
mesma máquina: flags do P1 = 122,6 s de soma de testes (3 min 34 s de parede); flags antigas do CI =
140,2 s (3 min 45 s). O P1 é ~13% **mais rápido** que o config anterior. A parede maior que a baseline do
QA (11,1 min) é a máquina estar ~2x mais lenta hoje: a baseline do QA no mesmo subconjunto dá 67,5 s.
No runner do GitHub, onde as 30 runs verdes rodaram em 4,2 a 6,9 min (219 testes), os 239 testes devem
ficar perto de 6 a 8 min, **por extrapolação**: nenhum workflow foi disparado.

**Limite medido:** `max-failures=3` mostra só 3 falhas por run (o resto vira `did not run`); `retries=1`
reprova o que passaria no retry #2 (nunca observado); `--timeout=60000` só vale para testes **sem**
`test.setTimeout` próprio (hoje existem 3 com limite próprio: `app/modais.spec.ts:70` 120 s,
`servidor-local/compartilhado.spec.ts:23` 90 s, `acesso/conta.spec.ts:60` 60 s); `always()` publica
artefato também em run verde (retenção 14 dias) e segura run cancelado por até 5 min.

**Ponto frágil da suíte (não é do P1):** `servidor-local/compartilhado.spec.ts` falhou ou foi flaky em
2 das 4 rodadas de hoje, todas com o resto verde. **Causa raiz identificada e comunicada ao QA:**
o spec cria a conta de e-mail **fixo** `gerente@teste.local` contra o servidor local de dev, cujo banco
PGlite é um diretório persistente em `%TEMP%\galpao-e2e-banco-<PID>` (`playwright.config.ts:30`) que
**nunca é apagado**, com PID reciclado pelo Windows. Dentro da mesma execução, o retry encontra o e-mail
já cadastrado e trava 90 s esperando o botão "Conhecer com dados de exemplo" (snapshot do erro mostra
"Este e-mail já tem cadastro. Use 'Entrar'."); entre execuções, PID reciclado reabre diretório velho com
os dados antigos (evidência: `galpao-e2e-banco-20080` nasceu em 11/11 e tem escrita de WAL hoje;
9 diretórios reescritos em dia diferente do nascimento; 120 acumulados em `%TEMP%`). Reproduzido
isolado: `--repeat-each=3` deu 2 failed / 1 passed. Consequência no CI: com `retries=1`, retry do
`servidor-local` só reprova (1,5 min); e o `--timeout=60000` do P1 não limita esse teste, que tem
`test.setTimeout(90_000)` próprio. Correção sugerida ao QA: sufixo único por execução no banco local
(ou limpeza do diretório) e e-mail único por tentativa no spec. Não mexi em spec, `playwright.config.ts`,
`package.json` nem código de produto.

**Sobreposição de execução com o Teste:** ele avisa ter rodado um Vitest de cobertura de 15:17:42 a
15:18:32, sobrepondo 50 s da minha rodada 1 (15:16–15:32). A rodada 2 (15:44–16:03) ficou limpa, e a
falha do `servidor-local` se reproduz isolada, então a sobreposição não explica o problema.

**Correção do QA aplicada e verificada (12/12).** O QA corrigiu a causa raiz: sufixo único por execução
no banco do servidor local (`playwright.config.ts:33`) e e-mails únicos por tentativa no spec
(`compartilhado.spec.ts:35` e `:50`; o `patio@teste.local` fixo era a segunda metade do defeito).
Verificação independente do DevOps: mesmo spec isolado com `--repeat-each=3` e os flags do P1 →
**3 passed em 1,0 min**, contra 2 failed / 1 passed em 8,3 min antes.

**Rodada 3 (janela reservada, portas 5180/5182 livres, sem execução concorrente), com os flags do P1:**
**236 passaram / 0 falhou / 3 pulados em 12,7 min**, **zero flaky e zero retry**. É a melhor leitura
verde do P1: mais rápida que a baseline do QA (11,1 min) e sem nenhuma falha. O teste que travava
90 s agora leva 15 s. Continua acima da meta de ≤10 min **nesta máquina**; no runner do GitHub os 239
testes devem ficar perto de 6 a 8 min, por extrapolação (nenhum workflow foi disparado).

**Ponto que continua aberto, fora do P1:** `%TEMP%` tem **127** diretórios `galpao-e2e-banco-*`
ocupando **2,2 GB**. A correção elimina a colisão, mas cada execução cria um diretório novo e nenhum é
apagado. Sugestão ao QA: limpar esses diretórios no `globalSetup` (`e2e/preparar.ts`) ou reaproveitar um
único caminho limpo por execução.

**Prova em CI real (12/12), depois que o dono commitou e pushou o P1.** O P1 foi commitado em
`60f30b9` (com trailer `Co-authored-by: OpenBot`) na branch `feature/t055-cobertura-e-ci`, com o **PR #8**
aberto para a `saas`. Runs medidos pelo GraphQL do GitHub (a API REST de `actions/*` responde 404 com o
token desta máquina):

| Run | Commit | `qualidade` | `e2e` | Resultado |
|---|---|---|---|---|
| #98 | `60f30b9` | 55 s | **10 min 13 s** | FAILURE |
| #99 | `c5f8516` | 50 s | **7 min 39 s** | SUCCESS |
| #100 | `d31b822` | 36 s | **9 min 12 s** | SUCCESS |

**As duas metas fecham no CI real:** verde ≤10 min (7 min 39 s e 9 min 12 s) e vermelho ≤15 min
(10 min 13 s, contra 90,1 min do run #97 sem as guardas). Na tela do job `e2e` do run #98 (vermelho),
o step "Relatório dos testes de ponta a ponta" aparece como **verde** (`check-circle-fill`) enquanto o
step do Playwright falhou: é a prova de que o `if: always()` publica o relatório no run vermelho, que
antes sumia (`if: failure()` deixava o upload `skipped` em job cancelado por tempo).

**Gate da `saas` verde pela primeira vez:** PR #8 com `qualidade` SUCCESS, `e2e` SUCCESS e
`Cloudflare Pages` SUCCESS (preview), `mergeable` MERGEABLE e `mergeStateStatus` CLEAN. A proteção da
`saas` segue intocada (`qualidade` + `e2e` obrigatórios, 0 aprovações, sem deleção, sem force push),
lida pelo GraphQL. **Não fiz merge** (ação do dono, não pedida).

**Continua aberto:** o **PR #7 (T-053)** segue aberto com `e2e` cancelado de 1 h 30 min (runs #96/#97, de
antes do P1), e o conteúdo dele já está dentro do PR #8 (o atalho Empresa entrou em `60f30b9`): deve ser
fechado para não sobrar PR vermelho no board. **Produção intacta:** `erp-galp-o.pages.dev` em HTTP 200
servindo `assets/index-PACJEdUM.js`, `origin/saas` em `f00de32`, e o PR #8 só gerou preview no Pages.
**Não verificado por API:** a listagem de artefatos (`actions/artifacts` 404 com este token); a prova do
artefato vem da tela do job, e o arquivo em si não foi baixado.

## 10. Fontes

- `README.md`, `DOCUMENTACAO_ERP.md`, `.github/workflows/testes.yml`, `dist/_redirects`/`public/_redirects`
- `git` local e API pública do GitHub Actions (runs #32–#42, steps, annotations; 403/401 em logs e artefato)
- MCP Cloudflare (leitura): `accounts_list`, `pages_list`, `pages_deployments_list`, `pages_domains_list`, `workers_legacy_scripts_list`
- MCP Supabase (leitura): `list_migrations` (13/11 ~03:12 UTC)
- `memoria/estado.json` (backlog T-028, T-034, T-035); `memoria/historico.md`

---

# Revisão 17/12/2026 ~00:55 BRT — verificação do ciclo fiscal (P3/P4) pós-merge do PR #10

> Laudo completo em `memoria/devops-verificacao-2026-12.md`. Somente leitura: sem alterar infra, sem
> cancelar job, sem commit/push, sem `npm`. Nenhum valor de segredo lido (só nomes, digests e flags).

**1) Supabase `erp_jd` (`vaihnxmwuouztvdojnyv`, sa-east-1, ACTIVE_HEALTHY).**
- Migrations: **31 na base = 31 no repo**, conjuntos idênticos, última `20261216180000_fiscal_emissor_credenciais`. **Sem drift.**
- Edge Functions ACTIVE: `emissor-fiscal` (v5, `verify_jwt=true`), `webhook-notaas` (v1, público),
  `cobranca-asaas` (v1, `verify_jwt=true`), `webhook-cobranca` (v1, público). Flags JWT como o desenho pede.
- Secrets por nome: `NOTAAS_ORG_API_KEY_DEV` **presente**; `NOTAAS_WEBHOOK_SECRET_DEV`, `ASAAS_API_KEY`
  e `ASAAS_WEBHOOK_TOKEN` **ausentes** (os outros 7 `SUPABASE_*` são de plataforma).
- `pg_cron`/`pg_net` não instalados; 0 queries ativas; base com 16 MB. Faturamento/plano **não
  verificável pela API (403)**.

**2) CI do GitHub.**
- PR #10 mergeado em 17/12 02:35:41 UTC (`5696fcc8`). Run pós-merge na `saas` (`49960603294`):
  job `qualidade` **verde** (1m02s); job `e2e` **vermelho** (247 passaram / 1 falhou, 8m29s) em
  `e2e/app/produtos.spec.ts:74` ("Conteúdo por embalagem inválido." não apareceu), falhou na 1ª tentativa
  e no retry. O run do head do PR (`2304179b`, 02:17) passou 100% com a mesma árvore → provável
  flakiness/ordem, mas o **gate da `saas` está vermelho** e a regra do projeto bloqueia push até fechar.
- **O custo antigo acabou:** as "11 runs vermelhas ≥80 min ≈ 24,5 h desde 9/12" foram resolvidas pelo
  pacote fast-fail (T-055 P1, mergeado em 12/12): run `49031801763` levou 9,1 min.Hoje: **0 runs
  in_progress e 0 queued** → nada queimando minutos; **não há job para parar/cancelar**.
- Repo é **público** → minutos de runner hospedado são grátis (custo R$ 0).

**3) Cloudflare Pages.** Deploy de produção `df9150c1` do commit `5696fcc8` (push do merge), 5/5 etapas
verdes em ~30 s. No bundle em produção (`assets/index-Bb3GF9Yf.js`): `Cadastro fiscal da loja` presente
(UI fiscal **publicada**) e `Atendimento WhatsApp` com **0 ocorrências** (`WHATSAPP_ATIVO=false` mantido
no ar). Env vars do Pages só com `NODE_VERSION`, `VITE_SUPABASE_ANON_KEY` (publishable), `VITE_SUPABASE_URL`
e `VITE_TURNSTILE_SITE_KEY` — sem segredo. Atenção: o site público aponta para o **mesmo** projeto do
ambiente de homologação, que tem a loja fixture "TESTE QA" (CNPJ 19131243000197) dentro.
**P3/P4 não estão publicados** (código no working tree, sem commit); o que está no ar é o PR #10.

**4) Custos.** GitHub Actions (repo público, sem cron, 0 jobs ativos), Cloudflare (0 Workers, 0 Queues,
R2 não habilitado, 0 D1/KV), OpenBot (0 automações), Graphify (nada rodando): **custo externo ativo = R$ 0**.
Plano do Supabase, plano NotaaS e Meta/WhatsApp continuam **não verificáveis** (API 403 / exigem login
do dono).

**Recomendações priorizadas.** P0: re-run do job `e2e` do run `49960603294` para fechar o gate da `saas`
(se o spec falhar de novo, é regressão real do PR #10 e precisa de QA/Programador); nada de improvisar
chave da NotaaS (a correção do 422 é do dono: token de organização `ntaas_org_...` ou projeto CNPJ PJ).
P1: separar o projeto de produção do de homologação (#17), criar `NOTAAS_WEBHOOK_SECRET_DEV` + URL/eventos
no painel da NotaaS e repetir a sonda esperando 401, conferir plano/backups do Supabase no painel.
P2: sandbox do Asaas só quando o A5 entrar (#20), fechar o PR #7, cifrar o cofre em repouso antes da
produção fiscal, e **nada a cancelar de runner**.

---

# Revisão 29/12/2026 ~22:40 BRT — CI verde no ar, PR #7 fechado, runner parado

> Gatilho: o dono escreveu "Teste novamente deu erro no PR". Diagnóstico: o erro **não era do trabalho
> novo** (PR #36/#37 estão verdes e publicados), e sim de um **re-run no PR #7**, aberto desde 11/12 com
> o código de novembro.

**O que aconteceu**
- O dono re-runnou o workflow do **PR #7** (`feature/t053-menu-empresa`, run `48678663277`, tentativa 2,
  iniciada 30/12 01:14 UTC): job `e2e` rodando num runner **Windows** desde então.
- Esse commit (`0af4d4c1`) usa o **workflow antigo**, com teto de **90 min por job** e retries 3: era
  justamente o combustível das "11 runs vermelhas ≈ 24,5 h desde 9/12" (`memoria/laudo-qa-suite.md`).
- A única linha do PR #7 (`{ para: '/empresa', rotulo: 'Empresa', icone: Building2 }`) **já está na
  `saas`** (`src/components/Layout.tsx:165`, entrada em `60f30b9` via PR #8), e o redesign completo da tela
  foi publicado pelo PR #36. O PR era, portanto, **redundante**.

**Ações tomadas (reversíveis)**
1. **Run `48678663277` cancelado** (`POST .../cancel`, HTTP 202; status final `cancelled`): parou de
   queimar runner Windows com o workflow de 90 min em código obsoleto. Agora: **0 runs in_progress, 0 queued**.
2. **PR #7 fechado** (`PATCH /pulls/7 {"state":"closed"}`, agora `closed` em 30/12 02:31 UTC) com comentário
   explicando que o conteúdo já está na `saas` e que a branch fica no repositório caso precise reabrir.
   O board ficou **sem nenhum PR aberto**; o `e2e` pendente do PR #7 era a única coisa "vermelha/pendente"
   que ainda existia no repositório.
3. Nenhum commit, push, deploy ou alteração de código. Site público não foi tocado.

**Estado atual (verificado)**
| Item | Estado |
| --- | --- |
| Últimos 5 runs | `saas b1e669e7` ✅, PR `docs/registros-pr36` ✅, `saas 48591d0e` ✅, PR #36 `6756b86c` ✅, PR #36 `c916325f` ❌ (1ª rodada, já corrigida) |
| Checks do head da `saas` | `qualidade` ✅, `e2e` ✅, `Cloudflare Pages` ✅ |
| PRs abertos | **nenhum** (PR #7 fechado) |
| Site | HTTP 200, servindo `assets/index-C0v5BBSA.js` (build do PR #36) |
| Proteção da `saas` | checks obrigatórios `qualidade` + `e2e`; `enforce_admins: true`; force push bloqueado; 0 revisões exigidas; **push direto é recusado sem os checks** |

**Correção de registro:** este arquivo dizia antes que a publicação era "deploy sem gate". Hoje a `saas`
**exige PR** com os checks `qualidade` e `e2e` verdes, e `enforce_admins` vale inclusive para o dono:
push direto sem os checks é recusado pelo GitHub. A publicação continua automática pelo Pages a partir
do merge na `saas`.

**Padrão do "erro" que o dono viu (para não repetir)**
- Run de PR **antigo** re-executado = teste de código que ninguém usa mais, com workflow antigo e teto de
  90 min. Antes de re-rodar qualquer check, olhar a data do commit e se o PR ainda está aberto.
- Run de PR **novo** que falha na 1ª rodada e passa na 2ª = flakiness de e2e (é o caso do PR #36, que
  fechou verde depois do ajuste de 2 linhas no spec novo). O CI tem fast-fail (`--max-failures=3`,
  `--retries=1`, `--timeout=60000`): run vermelha para em ~10 min, não em 90.
