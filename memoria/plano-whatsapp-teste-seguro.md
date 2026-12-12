# Plano — Caminho seguro para testar WhatsApp com o número de teste da Meta

**Item:** T-047 (fatia da Frente B da auditoria) · **Data:** 10/12/2026 · **Branch/HEAD:** `saas` @ `f00de32`
**Origem:** pedido do dono via Teste; achados em `memoria/auditoria-pendencias-2027.md` (Frente B).
**Natureza:** plano mínimo de preparação. Este ciclo NÃO faz deploy, NÃO envia mensagem real e NÃO escreve código (Arquiteto só planeja).

---

## 1. Achados confirmados (HEAD f00de32)

- `worker/src/supabase.ts:27` devolve `env.SUPABASE_SERVICE_ROLE_KEY` como `token` do canal (placeholder com TODO na linha 21); `worker/src/meta/client.ts:30` envia esse valor como `Bearer` para `graph.facebook.com`. Hoje, qualquer envio real vazaria a service role do Supabase para a Meta.
- `worker/src/env.ts` não tem variável de token Meta (só `META_APP_SECRET`, `META_VERIFY_TOKEN`, `META_GRAPH_VERSION`).
- `worker/.dev.vars` não existe (só `.dev.vars.example`; `.gitignore:32` já cobre o nome). Logo a validação alegada em `memoria/historico.md:794` e `memoria/backlog-features.md:42` ("Motor validado end-to-end com numero de teste da Meta (Groq)") **não é reproduzível** — não havia segredo local nem token Meta no código. A única evidência aceita passa a ser a nova rodada da Fase T (§7). CORRECAO (10/12/2026): `worker/.dev.vars` passou a existir no ambiente local (312 bytes, ignorado pelo git) com LLM_API_KEY, META_ACCESS_TOKEN e SUPABASE_SERVICE_ROLE_KEY **vazios**. A conclusao continua de pe: sem segredo preenchido, a validacao alegada nao e reproduzivel. Registrar no T-047.
- `supabase/migrations/20261124120000_whatsapp_atendimento.sql` — `canais_whatsapp` NÃO tem coluna de token (bom), mas a RLS concede SELECT a `authenticated` (política `canais_leitura`, linhas 156/185): guardar token Meta nessa tabela vazaria para qualquer usuário do app. Não fazer.
- `worker/src/index.ts:21-26` — simulador `POST /dev/simular` sem autenticação, ligado só por `SIMULADOR_ATIVO === 'true'` (unset → 403). Um `[vars]` em `wrangler.toml` o ligaria em produção.
- `worker/src/queue.ts` — sem deduplicação por `provider_id`; reenvio de webhook da Meta duplicaria chamadas de LLM e envios.
- `worker/src/agent/runtime.ts:49-50` — grava mensagem `out` mesmo quando `enviarTexto` falha (retorna `null`): registro falso de sucesso.
- `worker/src/meta/verify.ts` — assinatura HMAC fail-closed (sem `META_APP_SECRET` → 401). Manter como está.
- Sem `worker/**/*.test.ts`; `worker/package.json` já tem `typecheck` (tsc) e `test` (vitest) prontos para uso.
- Nenhum Worker implantado (auditoria: lista Cloudflare vazia) — **não há simulador para desligar hoje**; o risco é futuro (ver §4).

## 2. Objetivo e fora do escopo

**Objetivo:** deixar o Worker WhatsApp testável com segurança — credencial Meta separada da service role (fail-closed), teste isolado ao canal do número de teste da Meta, dedup mínima, simulador local-only e testes com mocks — tudo sem deploy e sem mensagem real durante o ciclo de preparação.

**Fora do escopo desta fatia:** Embedded Signup v5, troca/renovação de token, cofre de tokens por canal, echoes/coexistence, tela de Pedidos operacional, `politica_loja` real (`worker/src/agent/tools.ts:89-90`), golden set (Frentes B/F completas); qualquer `wrangler deploy`; qualquer envio real.

## 3. Decisões (fail-closed)

- **D1 — Credencial separada:** novo segredo `META_ACCESS_TOKEN` (`.dev.vars` local; `wrangler secret put` em ambiente futuro). `buscarCanal` devolve esse valor; a service role fica **exclusivamente** nas chamadas REST ao Supabase (`headers()` de `supabase.ts`). Sem token → **não envia, não grava `out` de sucesso, log explícito**. Ausência de credencial desliga o envio; nunca degrada para outra chave.
- **D2 — Token fora do banco:** não criar coluna de token em `canais_whatsapp` (vaza por RLS SELECT a `authenticated`). Cofre/tabela criptografada fica para a Frente B completa.
- **D3 — Isolamento no número de teste:** canal semeado com o `phone_number_id` do número de TESTE da Meta e `escopo_piloto = { modo_teste: true, permitidos: [<números allowlist>] }`. O Worker só envia quando `modo_teste` é true **e** o destinatário está na lista; canais de loja real não recebem envio nesta fase. Complemento no app Meta: allowlist de destinatários (até 5) e app em modo desenvolvimento.
- **D4 — Dedup mínima:** antes de processar, consultar `whatsapp_mensagens` por `provider_id` (coluna já existe; sem migration); repetido → ack sem reprocessar. Protege contra reenvio de webhook da Meta.
- **D5 — Registro honesto:** envio que falha não grava `out` como entregue (grava falha explícita ou não grava, com log).
- **D6 — Simulador local-only:** porta dupla `ENV === 'dev'` **E** `SIMULADOR_ATIVO === 'true'`; `wrangler.toml` segue sem `SIMULADOR_ATIVO`; checklist de deploy futuro exige `POST /dev/simular` → 403 no URL implantado.

## 4. Simulador em deploy

Hoje não há Worker publicado, então nada precisa ser desligado. A decisão é preventiva: **em qualquer deploy futuro** o simulador fica desligado por padrão (fail-closed em duas condições, D6) e a verificação pós-deploy (403 no `/dev/simular`) entra no checklist do DevOps. Nenhum segredo vai em `[vars]` do `wrangler.toml` — só `ENV`.

## 5. Mocks necessários (testes do Worker, zero rede)

| Alvo | Mock | O que prova |
|---|---|---|
| `meta/client.ts` | fetch simulado capturando `Authorization` | Bearer === `META_ACCESS_TOKEN` e **≠** service role (D1); falha → `null` e sem `out` gravada (D5) |
| `supabase.ts` | stub de fetch (canal de teste, contato, conversa) ou `supabase start` local com seed | fail-closed sem token (D1); canal de teste (D3) |
| `agent/llm.ts` | fixture determinística (resposta direta, loop de tool calls, sem chave) | pipeline sem custo de LLM e caminho de erro |
| `meta/verify.ts` | HMAC válido/inválido/ausente, segredo ausente | webhook rejeita sem assinatura (já fail-closed; prova) |
| fila/runtime | mensagem com `provider_id` repetido; destinatário fora da allowlist; token ausente; flags do simulador | D3, D4, D5, D6 |

## 6. Passos para o Programador (ordem, cada um pequeno)

- **P1 — Segredo e env:** `worker/src/env.ts` (+ `META_ACCESS_TOKEN`), `worker/.dev.vars.example` (documentar preenchimento), criar `worker/.dev.vars` local (já gitignored). Gate: `npm run typecheck`.
- **P2 — `worker/src/supabase.ts#buscarCanal`:** `token: env.META_ACCESS_TOKEN ?? null`; remover placeholder/TODO da linha 27. Gate: typecheck + `grep -rn "SERVICE_ROLE" worker/src/meta/ worker/src/agent/` vazio.
- **P3 — `worker/src/agent/runtime.ts`:** fail-closed sem token (D1); allowlist `modo_teste` antes de enviar (D3); registro honesto (D5); dedup por `provider_id` (D4, sem migration). Gate: typecheck.
- **P4 — `worker/src/index.ts`:** dupla porta do simulador (D6). Gate: typecheck.
- **P5 — Testes novos** `worker/src/*.test.ts` com os mocks do §5. Gates: `npm run typecheck` + `npm test` no worker.
- **P6 — Prova local sem Meta:** `npm run dev` + `POST /dev/simular` com canal de teste semeado no Supabase **local** (`supabase start` + seed) e **sem** `META_ACCESS_TOKEN` → log "envio desligado (sem token)" e nenhuma chamada a `graph.facebook.com` (assert do mock). Nada sai do máquina do dev.

## 7. Fase T — teste real com o número da Meta (futura, gated, fora deste ciclo)

1. **Desbloqueio (só o dono):** app Meta com número de teste + allowlist de destinatários; business token temporário entregue **fora do repo/chat** — o dono cola em `worker/.dev.vars` ou roda `wrangler secret put` (nunca commit, tabela ou chat).
2. **Execução:** `wrangler dev` local + quick tunnel (`cloudflared`) para callback HTTPS; validar GET (verify token) e POST assinado; 1 mensagem de ida e volta **somente** para número da allowlist. **SEM `wrangler deploy`.**
3. **Evidências:** logs, IDs de mensagem, captura; laudo curto em `memoria/`.
4. **Aprovação:** a Fase T só começa com autorização explícita do dono (envia mensagem real de teste, ainda que de teste). Antes disso: nenhum deploy, nenhuma mensagem.

## 8. Critérios de aceite verificáveis (QA)

1. `grep -rn "SERVICE_ROLE" worker/src/meta/ worker/src/agent/` não retorna uso como token Meta; teste unitário asserting Bearer == `META_ACCESS_TOKEN` ≠ service role.
2. `worker/.dev.vars` existe local e `git check-ignore worker/.dev.vars` o ignora; nenhum token em commit/`git status`.
3. Worker `npm run typecheck` e `npm test` verdes com os casos do §5 (D1, D3, D4, D5, D6 e assinatura).
4. Sem deploy e sem mensagem real no ciclo: nenhum `wrangler deploy` executado; Cloudflare segue sem o Worker; nenhuma linha `out` nova em ambiente compartilhado; `graph.facebook.com` só aparece com fetch mockado.
5. Teste provando `/dev/simular` → 403 com `ENV != dev` ou `SIMULADOR_ATIVO != true`.
6. (Fase T, após aprovação) laudo com evidência de 1 ciclo webhook→resposta no número de teste e nada enviado fora da allowlist.

## 9. Suposições e desbloqueios só do dono

- **Suposição:** o dono tem (ou criará) o app de teste no dashboard da Meta com número de teste e allowlist. Se não, desbloqueio = criar o app/número de teste (só ele).
- O token de teste da Meta expira rápido; a Fase T deve rodar logo após obtê-lo. Renovação automática/Embedded Signup ficam na Frente F completa.
- Provedor LLM (histórico cita Groq) é escolha do dono; chave só em `.dev.vars` (`LLM_*` já existe no `Env`).
- **Alternativa rejeitada:** coluna de token em `canais_whatsapp` (vazaria por RLS SELECT a `authenticated` — migration 20261124120000:156/185).

## 10. Preservação

- `check.mjs` e `memoria/auditoria-pendencias-2027.md` (não rastreados) permanecem intocados; nada de `git stash/pop/reset/clean` nesta tarefa.
- Escritos pelo Arquiteto: apenas este arquivo e `memoria/estado.json` (backlog T-047 + `plano_atual`).
