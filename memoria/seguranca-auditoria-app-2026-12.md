# Auditoria de segurança da aplicação atual — 2026-12-17

**Agente:** Segurança ERP · **Modo:** somente leitura (sem mudança de código, sem commit/push, sem deploy, sem `npm` — QA reexecutava os gates no mesmo repo durante a auditoria). Nenhum valor de segredo foi lido ou exposto: só nomes de variáveis, contagens e metadados.

**Estado auditado:** PR #10 mesclado (fiscal P1/P2/P2-UI + assinatura A1/A2 publicados no Pages) + P3/P4 entregues no working tree pelo Programador (migration `20261216180000`, `emissor-fiscal`, `webhook-notaas`, fim do A-3), migration aplicada no dev `erp_jd` (ref `vaihnxmwuouztvdojnyv`) e functions deployadas.

**Método:** leitura do código (migration, 2 Edge Functions novas, 2 de cobrança, `admin-ia`, cliente `src/`), download do bundle publicado em `https://erp-galp-o.pages.dev`, provas SQL read-only no dev e sondagem viva dos dois endpoints publicados (sem credenciais).

---

## Sumário

| Severidade | Qtd | Itens |
|---|---|---|
| Crítico | 0 | — |
| Alto | 0 | — |
| Médio | 1 | M-1 cofre com API key em texto plano (endurecimento antes da produção) |
| Baixo | 2 | B-1 CORS `*` no emissor; B-2 erros do PostgREST repassados ao cliente |

Nenhum bloqueio de segurança para o ciclo de homologação dryRun seguir ao QA/gate. As pendências externas (segredo do webhook e token de organização NotaaS) seguem com dono/DevOps, já registradas no relatório seq 880.

---

## Achados

### M-1 (médio) — Cofre `fiscal_credenciais` guarda a API key em texto plano

- **Evidência:** `supabase/migrations/20261216180000_fiscal_emissor_credenciais.sql:41-43` (coluna `api_key text` com CHECK de formato); SQL no dev confirma `api_key` como `text` sem cifra.
- **Mitigações já existentes (por isso médio e não alto):** a ACL das três tabelas fiscais tem **único grantee `postgres`** (nem `service_role`, nem `authenticated`, nem `anon`, nem `PUBLIC`); RLS ligada **sem política nenhuma** (nega por padrão); leitura/escrita só via RPC `SECURITY DEFINER` executável por `service_role`+`postgres`; o cofre está vazio hoje (0 linhas, 0 tokens `ntaas_org_`; SQL). Risco atual: exposição via acesso de dono do banco, SQL editor, backups e dumps.
- **Correção recomendada:** antes da produção fiscal real (#17), cifrar em repouso (Supabase Vault/pgsodium, decrypt só dentro da RPC `fiscal_credencial_obter`) e incluir a coluna na política de backup/rotação (a RPC `fiscal_credencial_remover` já existe para expurgo/rotação).

### B-1 (baixo) — CORS `Access-Control-Allow-Origin: *` no emissor-fiscal

- **Evidência:** `supabase/functions/emissor-fiscal/handler.ts:36-41`.
- **Risco:** desprezível na prática (Bearer JWT exigido; navegador não anexa `Authorization` entre origens sem credenciais CORS). É espaço de endurecimento, não falha.
- **Correção recomendada:** quando o app tiver domínio fixo, restringir à origem do Pages (e manter `webhook-notaas` sem CORS, como hoje).

### B-2 (baixo) — Mensagens de erro do PostgRESS/NotaaS repassadas ao cliente

- **Evidência:** `emissor-fiscal/handler.ts:655-656` e `webhook-notaas/handler.ts:210-211` devolvem `erro.message` (extraído de `message/error/hint` do PostgREST) em 403/422.
- **Risco:** as mensagens atuais são as `raise exception` fixas do próprio ERP (seguras) ou hints do PostgREST; nenhum segredo passa (o cliente NotaaS ainda aplica `limparSegredos`, `emissor-fiscal/notaas.ts:149-155`). Residual: vazar detalhe interno de banco em erro inesperado.
- **Correção recomendada:** mapear erros de banco para mensagens do ERP (como já faz o caminho 502) e logar o detalhe server-side quando houver observabilidade estruturada.

---

## Verificado e aprovado (com evidência)

### 1. Superfície fiscal nova (P3/P4)

- **Grants do cofre por papel (SQL no dev):** ACL de `fiscal_credenciais`/`fiscal_emissao`/`fiscal_eventos` = somente `postgres`; `EXECUTE` das 9 RPCs de cofre/resultado = `service_role`+`postgres`; `fiscal_emissao_contexto`/`fiscal_emissao_contexto_loja` também `authenticated`, com checagem interna de papel (dono/gerente + `minhas_lojas` + assinatura gravável: migration `:290-298`, `:360-368`). Nada executável por `anon`/`PUBLIC`.
- **RPCs:** 11/11 `SECURITY DEFINER` com `search_path=''` (SQL: `prosecdef=true`, `proconfig={"search_path=\"\""}` em todas); SQL estático, sem SQL dinâmico; validação de entrada em todas.
- **Idempotência no banco:** `UNIQUE (empresa_id, loja_id, provedor, idempotency_key)` + conflito por `payload_hash` divergente (`:563-575`, `:586-605` com captura de `unique_violation`); índice único parcial `(provedor, invoice_id)` (SQL: `fiscal_emissao_invoice_uq`) impede dois vínculos para o mesmo invoice; `FOR UPDATE` em todas as transições.
- **Webhook:** HMAC-SHA256 sobre o corpo bruto **antes de qualquer acesso ao banco** (`webhook-notaas/handler.ts:103-107`); comparação em tempo constante (`:48-57`); dedup por `evento_id` com `ON CONFLICT DO NOTHING` (migration `:753-766`); sem segredo responde `200 nao_configurado` sem tocar em nada (`:90-93`). Golden file do falsificado (`fixtures/golden-webhook-falsificado.json`) cobre o 401.
- **JWT do emissor:** deploy `verify_jwt=true` confirmado ao vivo (POST sem header → `401 UNAUTHORIZED_NO_AUTH_HEADER`); o handler ainda exige bearer (`emissor-fiscal/handler.ts:250-251`) e a autorização por documento é feita no banco pela RPC com o JWT do usuário (não aceita `empresa/loja` do corpo sem conferir pertencimento: `:275-277`).
- **Produção bloqueada:** ambiente do cadastro deve ser `homologacao` (`handler.ts:340-345`); provisionamento NotaaS sempre `ambiente: 2` (`emissao.ts:142`); CHECK no cofre recusa `ntaas_org_` e formatos curtos; `FISCAL_ATIVO=false` inalterado.
- **Timeout/_retry:** tentativa sem confirmação fica `aguardando_conciliacao` e **não reenvia às cegas** (`handler.ts:451-458`); antes de qualquer retry consulta o status na NotaaS (`:460-512`).
- **Cliente:** nenhuma variável `VITE_*` nova no código fiscal (as existentes em `src/` são config pública: Supabase URL/anon, Turnstile site key, Meta config id, nome do sistema); grep `ntaas|NOTAAS` em `src/` limpo (só 2 comentários informativos em `src/lib/emissao.ts:29,56`).

### 2. Manuseio de segredos (todas as functions)

- Zero `console.log/warn/error/info` nas 4 functions (grep). Segredos só via `Deno.env` (`emissor-fiscal/index.ts:19-25`, `webhook-notaas/index.ts:20-24`, `webhook-cobranca/index.ts:22-26`, `cobranca-asaas/index.ts:18-20`).
- O cliente NotaaS aplica `limparSegredos` (substitui o segredo por `[credencial]`) em toda mensagem que sai (`notaas.ts:149-155`, aplicado em `:285-288`, `:416-433`, `:446-447`, `:488-513`, `:540`); `SUPABASE_SERVICE_ROLE_KEY` só é usada como header de chamada RPC, nunca logada/devolvida; sem chave → `200 nao_configurado` sem tocar em nada (comprovado ao vivo em ambos os endpoints).
- `admin-ia` é placeholder: lê `OPENAI_API_KEY` e não ecoa o valor (`admin-ia/index.ts:5-16`).
- Fixtures contêm só chaves sintéticas (`fixtures/notaas-org-apikey.json`: `ntaas_chave_projeto_fixture_nao_real_0001`); nenhum `ntaas_...` real em `supabase/functions/` (grep).
- `NOTAAS_ORG_API_KEY_DEV` e `SUPABASE_SERVICE_ROLE_KEY`: nenhum caminho de resposta/erro/log os inclui; nenhum valor foi lido nesta auditoria.

### 3. Achado A-3 — cliente não grava mais resultado fiscal (provado em 3 camadas)

- **Código:** `salvarNFCe` saiu de `src/lib/dados/vendas.ts` (grep: só restam testes afirmando a ausência, `vendas.test.ts:161-162`, `emissao.test.ts:69-70`); `src/lib/emissao.ts:28-31,55-57` documentam que o cliente só solicita.
- **Banco (SQL no dev):** `salvar_nfce` não existe mais (0 em `pg_proc`); `authenticated` e `anon` **não têm UPDATE/INSERT/DELETE em `public.vendas`** e não têm UPDATE na coluna `nfce_chave`; trigger `app.vendas_proteger` ativo (`tgenabled=O`) permitindo só cancelamento e transições de fila.
- **Bundle publicado:** nenhum caminho de gravação fiscal; o cliente nem invoca `emissor-fiscal` ainda (a chamada UI→Edge Function é passo seguinte — a superfície do banco já está fechada independentemente disso).

### 4. Bundle publicado no Pages (https://erp-galp-o.pages.dev)

- Baixados `index.html` + 6 assets JS publicados. Contém apenas: URL pública do projeto (`https://vaihnxmwuouztvdojnyv.supabase.co`) e chave publicável `sb_publishable_...` (pública por design, protegida por RLS).
- **Ausências confirmadas (grep):** nenhum `ntaas_`/`NOTAAS`/`ASAAS_API_KEY`/`ASAAS_WEBHOOK_TOKEN`/`OPENAI`/`service_role`/`SUPABASE_SERVICE`/JWT (`eyJ...`)/`sk-`; nenhum header de webhook. A seção "Cadastro fiscal" da UI está publicada (presente no bundle).

### 5. Provas SQL read-only no dev `erp_jd`

- Migration `20261216180000` aplicada (topo de `supabase_migrations.schema_migrations`).
- Cofre vazio: 0 linhas, 0 tokens `ntaas_org_` (o 422 da NotaaS aconteceu antes de qualquer gravação, como reportado).
- Loja de fixture conforme autorização do dono (canal seq 703): CNPJ `19131243000197`, ambiente `homologacao`, série 1, CRT 1, situação `completo`.
- Todas as provas acima de grants/RLS/constraints/índices/RPCs/trigger vieram de consultas `SELECT` sobre catálogos (`pg_proc`, `aclexplode`, `pg_class`, `pg_policies`, `pg_constraint`, `pg_indexes`, `has_table_privilege`, `has_column_privilege`).

---

## Sondagem viva dos endpoints publicados (sem credenciais)

| Endpoint | Pedido | Resposta |
|---|---|---|
| `webhook-notaas` | POST com assinatura falsificada | `200 {"status":"nao_configurado"}` — segredo `NOTAAS_WEBHOOK_SECRET_DEV` ausente; nada é gravado |
| `emissor-fiscal` | POST sem JWT | `401 UNAUTHORIZED_NO_AUTH_HEADER` |

Nota: com o segredo ausente, o 401-antes-do-banco do webhook está provado por código + golden file, não ao vivo. **Ao configurar `NOTAAS_WEBHOOK_SECRET_DEV` (pendência do dono), reexecutar a sonda esperando `401 Assinatura do webhook inválida.`**

---

## Não verificado / fora deste ciclo

- Gates (lint/test/test:sql/e2e) reexecutados pelo QA no mesmo repo — não rodei `npm` para não conflitar.
- Drift de infra, CI pós-merge e custos de runners: com o DevOps (despacho seq 892).
- Segredo `NOTAAS_WEBHOOK_SECRET_DEV` ausente e token de organização NotaaS: pendências do dono já registradas (seq 880); sem elas o webhook fiscal fica inerte (sem risco de gravação indevida, mas o resultado fiscal depende só da consulta de status no retry).
- Emissão real de homologação: bloqueada por design até certificado A1/procuração + dados reais.

## Recomendações priorizadas

1. **Dono/DevOps (já pendentes):** configurar `NOTAAS_WEBHOOK_SECRET_DEV` + URL/eventos no Dashboard NotaaS; trocar `NOTAAS_ORG_API_KEY_DEV` por token de organização CNPJ PJ. Depois disso, reexecutar a sonda do 401 do webhook.
2. **Programador (fácil, junto do wiring UI→emissor):** B-2 (mapear erros de banco para mensagens do ERP) e, quando houver domínio fixo, B-1 (CORS restrito).
3. **Antes da produção fiscal (#17):** M-1 (cifrar `api_key` em repouso + política de rotação/backup).
