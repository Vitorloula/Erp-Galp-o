# Verificação de infraestrutura — 17/12/2026 (DevOps ERP)

Escopo: verificação **somente leitura** do estado atual da infra do ERP Galpão após o merge do PR #10
(fiscal + assinatura) e a entrega de P3/P4 pelo Programador. Nada foi alterado, implantado, cancelado,
commitado ou publicado. Nenhum valor de segredo foi lido (só nomes, digests e flags).

Fontes: API de leitura do GitHub (repo `Vitorloula/Erp-Galp-o`), API de gerenciamento do Supabase
(`SUPABASE_ACCESS_TOKEN` do Vault compartilhado, projeto `erp_jd` / ref `vaihnxmwuouztvdojnyv`),
MCP Cloudflare (conta `6d3f09cf…2825d`) e o site público https://erp-galp-o.pages.dev.

---

## 1. Resumo do estado

| Frente | Estado | Sinal |
| --- | --- | --- |
| Supabase: migrations | 31 na base = 31 no repo, conjuntos idênticos, última `20261216180000_fiscal_emissor_credenciais` | 🟢 sem drift |
| Supabase: Edge Functions | 4 ativas: `cobranca-asaas` (JWT), `webhook-cobranca` (público), `emissor-fiscal` (JWT, v5), `webhook-notaas` (público) | 🟢 flags JWT como esperado |
| Supabase: secrets | `NOTAAS_ORG_API_KEY_DEV` presente; `NOTAAS_WEBHOOK_SECRET_DEV`, `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` **ausentes** | 🟡 3 pendências |
| CI pós-merge | Job `qualidade` verde (1m02s); job `e2e` **vermelho** (247 passaram / 1 falhou, 8m29s) | 🔴 bloqueia push |
| Runner custando minutos | 0 runs em andamento, 0 na fila; pacote fast-fail já ativo desde 12/12 | 🟢 nada queimando |
| Pages | Deploy `df9150c1` do commit `5696fcc8` (merge do PR #10) com todas as etapas verdes; UI fiscal no ar; WhatsApp desligado | 🟢 publicado |
| Custos externos ativos | GitHub Actions (repo público, sem cron), Cloudflare (0 Workers, 0 Queues, R2 desligado), OpenBot (0 automações) | 🟢 R$ 0 |

---

## 2. Supabase `erp_jd` (ref `vaihnxmwuouztvdojnyv`)

- Projeto: `ACTIVE_HEALTHY`, região `sa-east-1`, banco `db.vaihnxmwuouztvdojnyv.supabase.co`, criado em 06/11/2026.
- **Edge Functions implantadas (todas ACTIVE):**

| Função | Versão | `verify_jwt` | Observação |
| --- | --- | --- | --- |
| `emissor-fiscal` | 5 | `true` | coerente com o desenho (sem JWT → 401) |
| `webhook-notaas` | 1 | `false` | público, como o desenho exige |
| `cobranca-asaas` | 1 | `true` | leitura do client-side não se aplica |
| `webhook-cobranca` | 1 | `false` | público, protegido por token em tempo constante |

- **Histórico de migrations x repo:** base com 31 versões, repo com 31 arquivos `supabase/migrations`;
  comparação dos dois conjuntos (ignorando CRLF): **idênticos**, sem versão órfã na base e sem arquivo
  no repo sem aplicar. Última aplicada: `20261216180000_fiscal_emissor_credenciais` (P3). **Sem drift.**
- **Secrets (somente nomes, nunca valores):**
  - `NOTAAS_ORG_API_KEY_DEV` — **presente** (atualizado em 17/12 00:38 UTC).
  - `NOTAAS_WEBHOOK_SECRET_DEV` — **ausente**. Consequência: o `webhook-notaas` fica inerte (responde
    `nao_configurado` e não grava nada); o resultado da emissão depende só da consulta de status.
  - `ASAAS_API_KEY` — **ausente**; `ASAAS_WEBHOOK_TOKEN` — **ausente**. `cobranca-asaas` responde
    `nao_configurado`: nada é cobrado hoje (e nada é charged por engano).
  - Os demais 7 (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
    `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`, `SUPABASE_DB_URL`, `SUPABASE_JWKS`) são
    secrets de plataforma criados pelo próprio Supabase.
- **Outros:** `pg_cron` e `pg_net` **não instalados** (nada agendado no banco); extensão `supabase_vault`
  presente; 0 queries ativas no momento da leitura; base com 16 MB.
- **Faturamento do projeto: não verificável pela API** (endpoints de organização/billing respondem 403/404
  com este token). O plano (free ou pago) precisa ser conferido no painel pelo dono.

## 3. CI do GitHub

- Repo `Vitorloula/Erp-Galp-o` é **público** → os minutos de runner hospedado pelo GitHub são **grátis**.
- Único workflow ativo: `Testes` (`push` na `saas` + `pull_request`), **sem `schedule`/cron**,
  `concurrency` com `cancel-in-progress`.
- **PR #10**: merge confirmado em `2026-12-17T02:35:41Z`, commit de merge `5696fcc8`.
- **Run pós-merge na `saas` — id `49960603294` (VERMELHO):**

| Job | Resultado | Tempo |
| --- | --- | --- |
| `qualidade` (ubuntu: build + Vitest + test:sql) | ✅ sucesso | 1m02s |
| `e2e` (windows + Edge, Playwright) | ❌ falha | 8m29s |

  - Falha única: `e2e\app\produtos.spec.ts:74` — "Produtos › não aceita código de barras ou código interno
    repetido, nem nome vazio": esperava o aviso `Conteúdo por embalagem inválido.` no diálogo e não achou
    (timeout 10 s). Falhou na 1ª tentativa **e** no retry. Resto da suíte: **247 passaram**.
  - O run do **head do PR** (`2304179b`, 02:17 UTC) passou 100% com a mesma árvore de código; o merge
    happened 18 min depois. Isso aponta **flakiness/ordem de execução**, não conteúdo novo do PR —
    mas o check continua vermelho, e pela regra do projeto ("CI vermelho bloqueia push") isso trava o
    próximo ciclo até ser reprovado.
- **O custo antigo de runner não existe mais.** As "11 runs vermelhas ≥ 80 min ≈ 24,5 h desde 9/12"
  (`memoria/laudo-qa-suite.md`) foram resolvidas pelo pacote fast-fail (T-055 P1), mergeado em 12/12:
  o run `49031801763` levou **9,1 min**. Hoje o pipeline é `workers=1 --retries=1 --timeout=60000
  --max-failures=3`, teto de step 25 min e de job 35 min: uma run vermelha para em ~15 min em vez de 90.
- **Agora:** 0 runs `in_progress` e 0 `queued` → **nenhum minuto sendo queimado no momento**.
- Pendência de higiene: **PR #7 continua aberto** (branch antiga `feature/t053-menu-empresa`, runs de
  10-11/12 cancelados). Não custa runner, mas polui o histórico e gera preview no Pages.

```chart
type: bar
title: Minutos de runner por run recente (CI)
unit: minutos
run,minutos
49031801763 (12/12),9.1
49940207747 (17/12 00:19),8.8
49957999982 (PR #10 head),9.8
49960603294 (saas pós-merge),8.5
```

## 4. Cloudflare Pages (site público)

- Projeto `erp-galp-o` (`erp-galp-o.pages.dev`), branch de produção `saas`, build `npm run build` → `dist`,
  `uses_functions: false`, sem domínio próprio, previews para todas as branches.
- **Deploy de produção `df9150c1`**: disparado por `github:push` em `saas` no commit `5696fcc8`
  (o merge do PR #10) em 17/12 02:35:43 UTC; etapas `queued → initialize → clone_repo → build → deploy`
  **todas com sucesso** em ~30 s.
- **Conteúdo publicado (verificado no bundle em produção `assets/index-Bb3GF9Yf.js`):**
  - `Cadastro fiscal da loja` **presente** → a UI fiscal do PR #10 **está no ar**.
  - `Atendimento WhatsApp` **0 ocorrências** → `WHATSAPP_ATIVO = false` continua valendo no build
    publicado (`src/lib/recursos.ts`: `FISCAL_ATIVO = false`, `WHATSAPP_ATIVO = false`).
  - Sem `ntaas_`/`NOTAAS`/`ASAAS`/`service_role` no bundle.
- Variáveis de ambiente do Pages (produção e preview): `NODE_VERSION`, `VITE_SUPABASE_ANON_KEY`
  (chave `sb_publishable_...`, pública por design), `VITE_SUPABASE_URL`, `VITE_TURNSTILE_SITE_KEY`.
  **Nenhum segredo.**
- **Ponto de atenção:** o site público aponta para `https://vaihnxmwuouztvdojnyv.supabase.co`, o **mesmo**
  projeto usado como ambiente de teste/homologação, onde existe a loja fixture "TESTE QA" (CNPJ
  `19131243000197`) e as 4 Edge Functions ativas.
- **P3/P4 não estão publicados:** `emissor-fiscal` e `webhook-notaas` existem deployadas no Supabase,
  mas o código-fonte delas está no working tree da branch `feature/fiscal-assinatura`, **sem commit**.
  O que está no ar é exatamente o PR #10.

## 5. Custos: o que está ligado ou consumindo agora

| Serviço | Estado observado | Custo |
| --- | --- | --- |
| GitHub Actions | Repo público, 1 workflow sem cron, 0 runs ativos, sem secrets de IA | R$ 0 |
| Cloudflare Workers / Queues / R2 / D1 / KV | 0 Workers, 0 Queues, R2 não habilitado, 0 D1/KV | R$ 0 |
| Cloudflare Pages | 1 projeto (free tier), builds de minutos | R$ 0 |
| Supabase | 1 projeto ativo, 4 Edge Functions, sem `pg_cron`; **plano não verificável (403)** | não verificável |
| NotaaS | homologação (≤5 CNPJs) com chave de projeto atual; nenhum plano pago detectado | não verificável |
| Graphify | passada 2 desligada; nenhum processo local rodando | R$ 0 |
| OpenBot | 0 automações agendadas | R$ 0 |
| Meta / WhatsApp | exige login do dono; `worker/` não implantado (0 Workers na conta) | não verificável |

**Nada a parar.** Não há job rodando, fila, cron, worker ou automação consumindo recurso no momento.

## 6. Riscos (ordenados)

| # | Sev. | Risco | Impacto |
| --- | --- | --- | --- |
| A | 🔴 Alto | CI da `saas` vermelho pós-merge (1 spec e2e falhou 2x) com a regra "CI vermelho bloqueia push" | trava o próximo ciclo de código; o site já foi publicado, então o ar está ok, mas o gate está quebrado |
| B | 🔴 Alto | Site público e ambiente de homologação dividem o mesmo projeto Supabase, com loja fixture de CNPJ de teste dentro e função emissora ativa | dado de homologação no ar; risco de emissão acidental; bagunça de ambiente |
| C | 🟡 Médio | `NOTAAS_WEBHOOK_SECRET_DEV` ausente | webhook fiscal inerte; resultado da nota depende só do polling (o dryRun do P4 só fecha quando isso for configurado) |
| D | 🟡 Médio | `ASAAS_API_KEY` / `ASAAS_WEBHOOK_TOKEN` ausentes | assinatura vendada não é cobrada (A5 bloqueado); sem risco de cobrança indevida hoje |
| E | 🟡 Médio | `NOTAAS_ORG_API_KEY_DEV` é chave de **projeto CPF (Produtor Rural)**, e NFC-e exige emitente CNPJ PJ | HTTP 422 da própria NotaaS: o "teste completo" pedido pelo dono não fecha sem ação no painel da NotaaS (dono) |
| F | 🟡 Médio | CI e2e roda em `windows-latest` (2× minutos no GitHub) com 248 casos | custo de minutos é 0 (repo público), mas é o item que mais consome tempo de CI |
| G | 🟢 Baixo | Cofre `fiscal_credenciais` guarda API key em texto plano (achado M-1 do Segurança); sem política de backup/rotação | precisa cifrar e definir rotação antes da produção fiscal (#17) |
| H | 🟢 Baixo | Plano e backup do projeto Supabase não verificáveis pela API; sem backup automático confirmado | se o projeto estiver em plano pago, há consumo de compute por invocação das functions |
| I | 🟢 Baixo | PR #7 aberto com branch antiga; Pages gera preview de toda branch | ruído de histórico; previews herdam env vars públicas (sem segredo) |

## 7. Recomendações priorizadas

**P0 — agora (destrava o ciclo)**
1. Reprovar o check da `saas`: rodar de novo o job `e2e` do run `49960603294` (re-run). Se o spec
   `e2e/app/produtos.spec.ts:74` passar, era flake e o gate fecha sem mexer em código; se falhar de novo,
   é regressão real do PR #10 e precisa de QA/Programador antes de qualquer push novo.
2. Não improvisar chave da NotaaS: a correção do 422 é do dono (token de organização `ntaas_org_...` ou
   projeto CNPJ PJ). Sem isso o dryRun continua bloqueado, com custo zero.

**P1 — antes de produção fiscal (#17)**
3. Separar ambientes: projeto Supabase próprio para produção e deslinkar o site público do projeto de
   homologação; remover a loja fixture "TESTE QA" quando o dado real entrar.
4. Criar `NOTAAS_WEBHOOK_SECRET_DEV` no projeto e cadastrar a URL + eventos no painel da NotaaS; repetir a
   sonda esperando **401 "Assinatura inválida"** antes de confiar no webhook.
5. Conferir no painel Supabase (dono): plano do projeto (free?), pausa de backups automáticos, SMTP.

**P2 — higiene e custos**
6. Criar a conta sandbox do Asaas e cadastrar `ASAAS_API_KEY` / `ASAAS_WEBHOOK_TOKEN` só quando o A5
   entrar (nada de cobrança real antes).
7. Fechar o PR #7 e limpar branches antigas; desabilitar preview deployments se o ruído incomodar.
8. Cifrar o cofre em repouso e definir política de backup/rotação das credenciais fiscais.
9. **Não há runner/worker/fila para parar** — a recomendação antiga de "parar o runner vermelho" está
   superada: o fast-fail já está no lugar e não há job consumindo.

## 8. O que ficou por verificar (bloqueios)

- Faturamento/plano do Supabase, backups e SMTP: **403** na API de gerenciamento, exige painel do dono.
- NotaaS: plano pago e cadastro do token de organização — exige painel do dono.
- Meta for Business (app/número de WhatsApp): exige login do dono; nada implantado na conta Cloudflare.
- Minutos consumidos do GitHub: a API de billing por usuário respondeu **404**; irrelevante para custo
  (repo público), mas o número exato não foi lido.

## 9. Registro

- Laudo salvo em `memoria/devops-verificacao-2026-12.md`; estado consolidado em `memoria/devops-estado.md`.
- Sem commit, sem push, sem deploy, sem cancelamento de job, sem `npm`, sem alteração de infra.
  O espelhamento nas issues (#17, #23, #27, #33) fica com o Arquiteto, conforme combinado.
