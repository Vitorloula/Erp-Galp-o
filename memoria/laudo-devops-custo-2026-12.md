# Laudo DevOps - onde ainda pode haver custo de IA (leitura, 10/12/2026)

Escopo: verificar, sem desligar nem excluir nada, se sobrou algo vivo que possa cobrar
(Cloudflare, Meta, chave de LLM). Nada foi alterado, implantado ou removido.

## 1) Cloudflare - Workers / Queues / cron / API tokens

Checado (MCP Cloudflare, credencial da conta "Vitorloula3@gmail.com's Account", id 6d3f09cf08ecba1d8c4c994c36a2825d):
- `user_memberships_list`: 1 conta acessivel (total_count 1). Nenhuma outra conta visivel por esta credencial.
- `workers_list` e `workers_legacy_scripts_list`: **0 Workers**. Sem `erp-galpao-whatsapp` implantado.
- `queues_list`: **0 Queues**. `whatsapp-in` e `whatsapp-dlq` **nao existem** na conta.
- Cron: cron trigger e por script; sem Workers, nao ha trigger de cron. `workers_subdomains_get` devolve `vitorloula3` (subdomain workers.dev reservado, sem script).
- R2: nao habilitado (`Please enable R2 through the Cloudflare Dashboard`). D1: 0. KV: 0. Secrets Store: 0. Zonas: 0.
- Pages: 1 projeto (`erp-galp-o`), `uses_functions: false`, sem dominio proprio, ultimo deploy 24/11 (commit f00de32) 5/5 stages success.
- Workers account settings: `default_usage_model: standard` (plano free), `green_compute: false`.

Nao verificado (bloqueio de escopo da credencial, nao ausencia de recurso):
- `accounts_tokens_list` (API tokens da conta) -> 403 "Insufficient scope".
- `billable-usage` / `billing_usage_getV1` -> 403. Faturamento da conta nao conferido.
- Contas Cloudflare fora desta credencial (outro e-mail/empresa) nao sao visiveis por API aqui.

Acao sugerida (owner): no painel Cloudflare, conferir "Faturamento" e "API Tokens" da conta e
listar as contas em "Accounts" para garantir que nao ha outra conta com Worker/Queue ativo.

## 2) Meta - app/numero de WhatsApp Business

Checado:
- Banco de producao (Supabase): `canais_whatsapp` tem 1 linha com `phone_number_id = '1234567890'`
  (placeholder, nao e ID real da Meta). `whatsapp_mensagens` (10 linhas) tem `provider_id` no formato
  `sim-...` e `direcao` in/out de **simulador local**; `custo_usd` total = 0; `whatsapp_uso_diario` = 0 linhas.
- Git (todo o historico): nenhum `META_APP_ID`, `waba_id` ou `phone_number_id` real; so a migration
  `20261124120000_whatsapp_atendimento.sql` com colunas vazias. `VITE_META_EMBEDDED_SIGNUP_CONFIG_ID`
  nunca foi definido (so placeholder em `src/pages/WhatsappConectar.tsx`).

Nao verificado (exige o dono): se existe no painel Meta for Business (business.facebook.com) um app
com categoria Tech Provider, um numero de teste com assinatura ativa ou cobranca por conversa.
O navegador chegou a `business.facebook.com/business/loginpage` (Meta for Business) - **sem sign-in**,
sem login salvo no cofre do OpenBot, e o pedido de takeover foi cancelado. Nao houve tentativa de login.

Acao sugerida (owner): abrir Meta for Business > WhatsApp Manager (e developers.facebook.com > Apps)
e olhar: conta de businessman ativa, "Pagamento"/faturamento, numeros de telefone e apps. Se houver
app com Tech Provider aprovado, **nao excluir** (a aprovacao demora); apenas deixar inativo e anotar.

## 3) Chave de LLM com uso ou plano pago

- Cofre do OpenBot: 0 logins, 0 cartoes, 0 contatos; `list_api_keys` vazio. **Nada guardado no cofre.**
- Supabase de producao: `list_edge_functions` = **0 funcoes** (admin-ia nao implantada); `vault.secrets` = 0 linhas;
  sem `pg_cron`/`pg_net` no projeto; nenhuma funcao em `public` com referencia a openai/anthropic/groq/deepseek.
- `D:\ErpGalpao\.env` (ignorado pelo Git, nunca commitado): `OPENAI_API_KEY` apontando para
  `https://api.deepseek.com/v1`, modelo `deepseek-chat`. Consulta de saldo na API da DeepSeek:
  `is_available: false`, saldo total **-0,41 USD**, `topped_up_balance: -0,41` -> **sem credito e sem consumo
  em andamento**; a chave nao consegue gerar gasto hoje (falta saldo). E a chave da fabrica (`agents/`), nao
  do app em producao.
- GitHub Actions: o unico workflow ativo e `Testes` (push/PR, sem `schedule`, sem `secrets.*`).
  O workflow agendado "Fabrica Autonoma" (usava `secrets.OPENCODE_GO_API_KEY`, OpenCode Console Go) foi
  **removido em 12/11 (f3be01e)**; ultimo run agendado = 11/11 (falha), nenhum depois. Nao ha mais corrida
  automatica que gaste LLM.
- Maquina local: `.codex`/`.claude` tem chaves `OPENAI_API_KEY`/`ANTHROPIC_API_KEY` (12/1 ocorrencias de
  nome de variavel) - sao ferramentas de desenvolvimento da maquina, fora do ERP e fora da producao. Nao ha
  chave `GROQ_API_KEY` em lugar nenhum.

Nao verificado: se ainda existe o secret `OPENCODE_GO_API_KEY` cadastrado no repo (Settings > Secrets).
Listar secrets exige admin e a API anonima devolve 401.

Acao sugerida (owner): conferir Settings > Secrets and Variables > Actions do repo `Vitorloula/Erp-Galp-o`
e apagar o que nao for mais usado (ex.: `OPENCODE_GO_API_KEY`, `MAIL_*`), se o objetivo e zero custo parado.

## Resumo

Nada ativo que possa cobrar foi encontrado: 0 Workers, 0 Queues, 0 cron, 0 Edge Functions, 0 secrets no
Supabase, 0 chaves no cofre, nenhuma rotina/schedule do OpenBot ativa e a unica chave LLM local (DeepSeek)
esta sem saldo. Ficaram de fora apenas os paineis que exigem o login do dono (faturamento e API tokens da
Cloudflare, secrets do GitHub, Meta for Business).
