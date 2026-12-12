# Análise de produto — Recursos de IA no ERP Galpão (park/desativar)

Data: 2026-12-10 · Autor: Product Owner ERP · Pedido: dono via Teste (custo → focar módulo fiscal)
Escopo: **análise apenas**. Nenhum arquivo de código, `worker/` ou `memoria/estado.json` foi alterado.

---

## 1. Mapa: o que existe de IA no ERP (3 superfícies, não 1)

| # | Recurso | Onde está | Estado real | Consome dinheiro? |
|---|---|---|---|---|
| A | **Atendimento WhatsApp com agente** (bot que lê catálogo e cria pedido) | `worker/` (Cloudflare Worker + Queues + Hono); telas `src/pages/WhatsappConversas.tsx`, `WhatsappConectar.tsx`, `WhatsappUso.tsx`; dados `src/lib/dados/whatsapp.ts`; rotas `src/App.tsx:90-92`; menu `src/components/Layout.tsx:165` | Esqueleto F0/F1. **Nada implantado**: `workers_list` da conta Cloudflare conectada retorna 0 workers. `worker/.dev.vars` tem `LLM_API_KEY`, `META_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` **vazios** | Não hoje (não roda). Custo futuro: tokens LLM + conversas WhatsApp Business da Meta + Worker/Queues |
| B | **Agente de IA do Super Admin** (diagnóstico de incidentes, F5 do T-039) | Migration `supabase/migrations/20261120120000_agente_ia.sql` (tabela `admin_incidente_analises` + 4 RPCs + limite 50/dia); Edge Function `supabase/functions/admin-ia/index.ts` | **Stub**: a função devolve texto fixo mesmo quando acha a chave (`admin-ia/index.ts:13-22`, `tokens_entrada: 0`). Nenhuma Edge Function implantada no Supabase. Nenhuma tela do painel admin chama `admin-ia` (grep em `src/pages/admin` → zero refs) | Não. Zero gasto, zero valor |
| C | **Contagem de custo embutida no schema** | `whatsapp_mensagens.tokens_entrada/tokens_saida/custo_usd`, `whatsapp_uso_diario.custo_usd`, tela `WhatsappUso` | Só alimenta-se de dados do worker (B/A). Sem worker, fica zerada | — |

Nenhum outro recurso de IA no app: `package.json` não tem SDK de LLM; buscas por `llm|openai|gemini|chatbot|inteligência artificial` em `src/` só acham o fluxo do WhatsApp. As ocorrências de "IA" em `src/lib/exportar/*`, `estoque.ts` etc. são falsos positivos de substring.

---

## 2. Dependências (o que puxa o quê)

**A — WhatsApp:**
- Front → flag `WHATSAPP_ATIVO` (`src/lib/recursos.ts:6`) controla rotas e item de menu. Sem flag: rotas e link somem; páginas ainda são importadas de forma estática em `src/App.tsx:26-28` (continuam no bundle).
- Banco → 7+2 tabelas: `canais_whatsapp`, `whatsapp_contatos`, `whatsapp_conversas`, `whatsapp_mensagens`, `whatsapp_acoes`, `whatsapp_uso_diario`, `pedidos`, `pedidos_itens` (`20261124120000` e `20261125120000`). `pedidos` **não é usada por nenhuma outra tela** hoje.
- Externo → Meta WhatsApp Cloud API (token, Embedded Signup v5, aprovação de Tech Provider) + provedor LLM (`LLM_BASE_URL=https://api.openai.com/v1`, `gpt-4.1-mini` no exemplo; a doc cita Groq como teste) + Cloudflare Queues (`whatsapp-in`, `whatsapp-dlq`).
- Segurança em aberto: `worker/src/supabase.ts:27` devolve a **service role** como token do canal e `worker/src/meta/client.ts:30` a manda como Bearer para a Meta (registrado em T-047). Reativar sem corrigir isso é risco alto.

**B — Agente Super Admin:** só migration + função `admin_incidente_*`. As demais funções do painel (visão geral, logs, incidentes, inspeção auditável) **não dependem da IA** — dá para desligar a parte B sem tocar o T-039 inteiro.

---

## 3. Valor comprovado × custo

- **Custo realizado: nenhum medido.** Nenhum worker/edge function implantado (verificado por API na conta conectada), chaves de LLM vazias.
- **Valor realizado: nenhum observado.** A promessa de teste E2E ("Motor validado end-to-end com número de teste da Meta", `DOCUMENTACAO_ERP.md:17` e `:284`) **não é reproduzível no HEAD** — registrado em T-047 e em `memoria/auditoria-pendencias-2027.md:14-15`. Ou seja: não há métrica de conversas atendidas, pedidos gerados ou tempo economizado pela loja.
- **Custo futuro se ligado:** token por conversa (o bot manda histórico + catálogo ao modelo a cada mensagem) + preço por conversa da Meta + aprovação de número (Tech Provider, verificação do negócio) + manutenção de worker e fila. Custo por loja hoje desconhecido — não há medição porque nada rodou.
- **Custo de oportunidade (o argumento do dono):** cada ciclo de agente gasto em WhatsApp/IA é ciclo não gasto em fiscal, que é onde o ERP gera receita (NF-e = exigência legal da loja; assinatura = Asaas). Itens fiscais parados: T-034 (NFC-e real + Asaas), T-028 (piloto), T-035, T-036 (custo/lucro), fila NFC-e (itens 4 e 5 do backlog).
- **Alocação de flag contradiz o discurso:** `FISCAL_ATIVO = false` e `WHATSAPP_ATIVO = true` (`src/lib/recursos.ts:5-6`). Hoje a interface esconde o módulo fiscal e mostra o de IA — o oposto da intenção declarada pelo dono.

---

## 4. Proposta reversível: **desativar e esconder, manter código e schema** (recomendado)

Nada é apagado. Ordem sugerida, cada passo com teste e rollback trivial:

1. **Flag** — `WHATSAPP_ATIVO = false` em `src/lib/recursos.ts` (uma linha, o mecanismo já existe e é exatamente para isso). Rollback: voltar a `true`.
2. **Rodar os gates** — `npm run lint`, `npm test`, `npm run build`, e o smoke E2E (`npm run test:e2e:smoke`). Atenção: `e2e/app/equipe-empresa.spec.ts:23` verifica o botão "WhatsApp" do **convite** (link `wa.me`) — esse é independente do módulo de IA e **não deve** ser tocado.
3. **Higiene de bundle (opcional, ainda reversível)** — converter os imports de `src/App.tsx:26-28` para `lazy()` para a flag também tirar as telas do bundle. Ganho pequeno; pode ficar para depois.
4. **Documentação (fonte da verdade)** — corrigir `DOCUMENTACAO_ERP.md:16-17` e `:284-286`: trocar "motor validado end-to-end" por "parked, sem deploy, validação não reproduzível". Manter uma doc otimista sobre algo que não roda é o que gerou a decisão errada de custo.
5. **Nuvem** — não implantar worker, não colocar chaves em `wrangler secret put`. Se houver recurso Meta criado, deixar inativo e anotar (não excluir: aprovação de número demora). **Isto precisa do dono**: só ele autoriza apagar/excluir no painel da Meta/Cloudflare.
6. **Segurança residual** — mesmo desligado, `worker/src/supabase.ts:27` (service role como token do canal) e a Edge Function `admin-ia` ficam no repo como risco latente. Manter T-047 no backlog como "blindagem antes de qualquer reativação", não como feature a terminar.
7. **Agente do Super Admin (B)** — desligamento natural: **não implementar a UI do botão "Analisar"** e marcar F5 do T-039 como cortada do escopo. Tabelas e RPCs ficam (barato, inofensivo, RLS+limite já prontos). A Edge Function `admin-ia` pode permanecer como stub sem custo.

**Custo da desativação:** 1 linha de código + 1 docs. **Risco:** baixo, isolado por flag. **Reversão:** 1 linha.

---

## 5. Remoção definitiva — quando e como (NÃO agora)

Diferença prática entre os dois caminhos:

| | Desativar + esconder | Remover de vez |
|---|---|---|
| Código | fica no repo, fora do menu | `worker/`, 3 telas, `src/lib/dados/whatsapp.ts`, rotas apagados |
| Banco | 8 tabelas ociosas ocupando ~nada | migration de `drop` + migração de qualquer dado real |
| Custo | zero | zero |
| Reativação | 1 flag, horas | semanas (rebuild + aprovação Meta) |
| Risco | nenhum novo | perda de contexto, dados de piloto se existirem |

Critério sugerido para remover (não antes): IA parked por **≥ 2 ciclos trimestrais** sem demanda real de loja **e** módulo fiscal estável com piloto concluído. Antes de qualquer `drop`: backup (`npm run backup`) e contagem de linhas em `pedidos`, `whatsapp_*` (hoje presumivelmente zero, **não verificado** — o MCP do Supabase respondeu "Database is possibly not accessible"; confirmar no banco de produção).

---

## 6. Sugestão de atualização do backlog (parked/deferred, com contexto)

**Gravado em `memoria/estado.json` em 10/12/2026** (após a resposta do dono; numeração final abaixo):

- **T-047** → `status: "parked"`, `prioridade: 4`, com os critérios de reativação no detalhe (ver §7).
- **T-039** → marcador `ia_parked` registrando a F5 (agente de IA) cortada do escopo, sem remover tabelas/RPCs.
- **T-048** → título e detalhe como **trilha fiscal/homologação** com NotaaS, com a trava explícita de que
  `FISCAL_ATIVO` continua `false` e de que cobrança não faz parte deste ticket.
- **T-034** → `status: "deferred"`, prioridade 3: **cobrança Asaas separada da emissão fiscal** para não
  acrescentar custo antes das adesões.
- **T-049** → `status: "deferred"`, prioridade 4: **requisito futuro de IA** (custo por conversa, teto,
  blindagem de token), só se a IA voltar.
- **Fila** vigente: T-048 (fiscal/homologação) e T-028 (piloto) na frente; T-035, T-037, T-040 seguem;
  T-034, T-047 e T-049 ficam parados até decisão do dono.

---

## 7. Decisões do dono — RESPONDIDAS em 10/12/2026 (via Teste)

Resposta registrada: **park reversível em vez de remoção**; no ambiente auditado não houve uso nem custo observado, e o gasto externo total **não** foi verificado (laudo do DevOps pendente); foco no fiscal
com NotaaS **a integrar e a testar** (sem chamadas autenticadas ainda) e emissão real em produção só depois de alguns clientes assinarem e da
aprovação contábil da matriz. Como ficou:

| Pergunta do PO | Resposta do dono | Onde ficou |
|---|---|---|
| Park × remoção | Park, sem remover código/dados | `memoria/estado.json` T-047 `parked`, prio 4 |
| Cortar a F5 (agente do Super Admin) também? | Sim, parked, não remover | `T-039` com marcador `ia_parked`; condições no **T-049** |
| Ligar `FISCAL_ATIVO = true` agora? | **Não** — não propor agora | `T-048` registra a trava; `FISCAL_ATIVO` segue `false` |
| Cobrança Asaas junto do fiscal? | **Separada**, adiada (não soma custo agora) | `T-034` `deferred`, prio 3 |
| Abrangência do fiscal | Vale para **todo regime informado por cada cliente** (CRT 1/2/3/4 + opção de regime regular de IBS/CBS), como **configuração por empresa/loja** e com **testes por regime × operação × documento**; João Dourado é só o primeiro exemplo de piloto, sem regra ou default fixada nele | `T-048` detalhe/criterios, 10/12/2026 |
| Contas Meta / outra Cloudflare | Verificado por API pelo DevOps: **nada ativo que possa cobrar** (1 conta Cloudflare, 0 Workers, 0 Queues, 0 cron, 0 Edge Functions, 0 secrets no Supabase, 0 chaves no cofre, chave DeepSeek local sem saldo) | `memoria/laudo-devops-custo-2026-12.md` |
| Achado novo do laudo | O site publicado (Cloudflare Pages `erp-galp-o`) ainda é o build de 24/11 (`f00de32`), **com a IA visível no ar**; a flag desligada só vale a partir do próximo deploy | novo ticket **T-051** |

Ação do PO: registrar park e tarefas fiscais no backlog (feito). Mudança de código e de flag ficou fora da
etapa de backlog pedida pelo dono; o que já havia sido aplicado antes da resposta (a flag da IA desligada,
com gates verdes) está descrito no `memoria/historico.md` e no T-047, e reverter é uma linha.

---

## Fontes

- Flags: `src/lib/recursos.ts:5-6` · Rotas/menu: `src/App.tsx:26-28,90-92`, `src/components/Layout.tsx:165`
- WhatsApp front: `src/lib/dados/whatsapp.ts` (todo), `src/pages/Whatsapp{Conversas,Conectar,Uso}.tsx`
- Worker: `worker/src/agent/llm.ts:7-12`, `worker/src/env.ts`, `worker/src/agent/tools.ts`, `worker/wrangler.toml`, `worker/.dev.vars`, `worker/.dev.vars.example`, `worker/README.md`
- Schema: `supabase/migrations/20261124120000_whatsapp_atendimento.sql:10-108`, `20261125120000_whatsapp_pedidos.sql`, `20261120120000_agente_ia.sql`, `20261116120000_super_admin_base.sql`
- Stub do agente admin: `supabase/functions/admin-ia/index.ts:13-22`
- Auditoria e histórico: `memoria/auditoria-pendencias-2027.md:14-15,181,215,352`, `memoria/estado.json` (T-039, T-047), `memoria/plano-super-admin.md:287,409`
- Verificações externas (2026-12-10): Cloudflare `workers_list` → 0 workers; Supabase `execute_sql` → indisponível ("Database is possibly not accessible") ⇒ contagem de linhas **não verificada**.
- Git: `52cb279 feat: atendimento WhatsApp (F0/F1) + desligar fiscal por flag`, `9757ab6 feat: tela Uso e custo do WhatsApp (F1)`
