# Plano — Assinatura: cobrança real (Asaas) e conclusão da frente comercial

**Item:** T-034 (reaberto) · **Data:** 16/12/2026 · **Branch/HEAD:** `saas` @ `551f63e`
**Origem:** dono (canal erp-galpao, 16/12/2026): "Como prioridade agora, preciso terminar o modulo fiscal e a parte da assinatura". O pedido cumpre a condição de reabertura registrada em 10/12/2026 no próprio T-034 ("Reabre quando o dono decidir cobrar assinatura"). A frente FISCAL segue no **T-048** (`memoria/plano-fiscal-producao.md`, reafirmada como prioridade 1 no mesmo pedido); este plano cobre a parte de **assinatura/cobrança** e a ligação entre as duas frentes.

**Natureza:** plano técnico-comercial de planejamento. Este ciclo NÃO implementa, NÃO cria migration, NÃO faz deploy e NÃO cria chave no Asaas. `worker/` fica intocado.

---

## 1. O que já existe (verificado no HEAD 551f63e)

- **Modelos prontos no banco** (migration `20261008120000_base_multiempresa.sql`):
  - `public.planos`: `teste` (grátis 14 dias, não público), `essencial` **79,90** (1 loja/3 usuários/2 mil produtos/2 caixas), `profissional` **149,90** (3/10/20 mil/6), `rede` **299,90** (10/50/–/30), `cortesia` (não público). O seed avisaa: **"Valores INICIAIS para teste: ajuste preços e limites antes do lançamento"** — o preço final é decisão do dono (seção 2).
  - `public.assinaturas`: 1 por empresa (`empresa_id` PK), status `trial/ativa/cancelada/cortesia`, `trial_ate` (14 dias no cadastro), `pago_ate`, **`asaas_customer_id` e `asaas_subscription_id`** — colunas prontas para a integração, nunca usadas até hoje.
  - `app.estado_empresa`: `ativa` / `atrasada` (+7 dias) / `somente_leitura` (+20 dias) / `suspensa` — **a inadimplência já está modelada**, e a tela já promete "seus dados nunca são apagados por atraso".
- **Tela `/empresa`** (`src/pages/EmpresaConfig.tsx:75-96`): mostra plano, estado e validade; para assinar manda **"falar com o suporte"** — sem autosserviço.
- **`src/lib/cobranca.ts`**: stub desligado por design (sem key resolve `nao_configurado`); ponto de integração pronto, sem SDK no cliente.
- **Super admin** já enxerga plano/estado/trial/pago por empresa (`20261116120000_super_admin_base.sql`, `AdminEmpresa.tsx:39`).
- Nenhum código Asaas no repo além das colunas acima (busca por `asaas` em `src/` e `supabase/`) — começo limpo.
- **ACHADO A-S1:** `limites` e `recursos` dos planos (jsonb) **não são aplicados em lugar nenhum** (só lidos em `dados_empresa`, base:219). Cobrar por plano sem aplicar limites deixa o plano como promessa — o passo A6 decide isso com o PO/dono.

## 2. Decisões comerciais pendentes (só o dono decide; defaults propostos não bloqueiam o desenho nem o sandbox)

| Decisão | Default proposto | Por quê |
|---|---|---|
| Preço dos planos | manter o seed (79,90 / 149,90 / 299,90) até confirmação | já públicos no banco; ajustar é só dado |
| Ciclo de cobrança | mensal, **por empresa** (1 assinatura por empresa) | `assinaturas` é por `empresa_id` |
| Meios de pagamento | Pix, boleto e cartão (tokenizado **no Asaas**, nunca no ERP) | cobre os três perfis de lojista |
| Inadimplência | já modelada: `atrasada` +7 d, `somente_leitura` +20 d, dados nunca apagados | `app.estado_empresa` existente |
| Trial | 14 dias como hoje | comportamento atual do cadastro |

## 3. Arquitetura (server-side, padrão do repo)

```mermaid
flow LR
  U[/empresa: assinar, alterar plano, 2a via/] --> C[Edge Function cobranca-asaas<br/>Supabase, server-side]
  C -->|cria customer + subscription| S[Asaas SANDBOX]
  S -->|evento de pagamento| W[webhook: valida token + RECONSULTA na API]
  W -->|dedup por evento| R[RPC SECURITY DEFINER<br/>prorroga pago_ate, idempotente]
  R --> A[assinatura ativa<br/>estado_empresa verde]
  R --> X[conciliacao diaria<br/>retries assincronos]
```

Regras centrais:

1. **API key Asaas só em segredo server-side**, nunca `VITE_*`, nunca commitada (regra do canal: nunca commitar `.env`/`SUPABASE_SERVICE_ROLE_KEY`).
2. **Pagamento confirmado somente por evento autenticado E revalidado na API** do Asaas — nunca confiar só no webhook (critério da Frente H da auditoria).
3. **Dedup por id de evento/pagamento:** evento duplicado não prorroga a assinatura duas vezes.
4. **Transições auditáveis:** `trial→ativa` no primeiro pagamento confirmado; estorno/cancelamento reverte com estado claro; **2ª via = reconsultar o link no Asaas** (o ERP não gera boleto).
5. **O usuário não altera a própria assinatura/estado financeiro:** prova SQL **negativa** obrigatória (padrão do repo: positiva e negativa em `scripts/testar-sql.mjs`).
6. **Sem dados de cartão no ERP** (tokenização fica no Asaas).
7. **Sandbox primeiro; produção só com gates verdes + preços confirmados + aceite explícito do dono.**

## 4. Passos ordenados (um por ciclo; gates por passo)

- **A0 — Designer: spec de UI da assinatura.** `/empresa` ganha autosserviço: ver planos, assinar/alterar plano, 2ª via e estado de cobrança (pt-BR, a11y, mobile-first, specs afetados). Substitui o "fale com o suporte" atual. Padrão visual do repo (`cartao`, `btn`, `Modal`, `Aviso`, `Kpi`), sem componente novo onde existir.
- **A1 — Programador: migration de eventos + Edge Function esqueleto.** Tabela de webhooks/eventos com dedup; Edge Function `cobranca-asaas` server-side criando customer + subscription no **sandbox**; gravação de `asaas_customer_id`/`asaas_subscription_id` via RPC SECURITY DEFINER (`search_path` fixo). Gates: `test:sql` positivo/negativo, lint/test/build.
- **A2 — Webhook validado + revalidação + prorrogação idempotente.** Validação do token do evento, reconsulta na API antes de prorrogar `pago_ate`, dedup, transição `trial→ativa`. Gates: testes de webhook falsificado e duplicado.
- **A3 — Transições completas + UI ligada** (após A0): cancelar, estorno, 2ª via; e2e do fluxo com Asaas sandbox mockado.
- **A4 — Conciliação diária + retries assíncronos.** Fila de pendentes reconsultada no Asaas; teste de conciliação de N dias.
- **A5 — Suíte sandbox completa** (critérios da Frente H): sucesso, atraso, pagamento duplicado, estorno, webhook falsificado, API fora, conciliação manual. **Sem isso, nada vai a produção.**
- **A6 — Condicional (decisão do PO/dono): aplicar os `limites` dos planos** (achado A-S1). Sem isso a cobrança funciona, mas o plano é promessa; com isso, o valor do plano é real. Escopo próprio, estimado depois de A5.
- **A7 — Produção:** key real, preços confirmados pelo dono, aceite explícito registrado em `memoria/`. Nunca antes.

## 5. Ligação com o fiscal (T-048)

A onda 2 do fiscal (emissão real) tem **gate comercial**: "algumas adesões de clientes ao plano" (resposta do dono 10/12/2026, seção 3 do plano-fiscal-producao.md). Este plano é o caminho para esse gate: com A0–A5 prontos e os preços confirmados (seção 2), as lojas conseguem assinar e pagar sozinhas, e o T-048 avança para a produção por loja com sua matriz assinada e o checklist (B). As duas frentes andam em paralelo: fiscal em homologação (P1–P7 do T-048) enquanto a assinatura sai do "fale com o suporte".

## 6. Fora de escopo

- Emissão fiscal (NFC-e/NF-e/NFS-e): T-048. IA: parked (T-049). E-mail com marca: T-040. WhatsApp: T-047 (parked). `worker/` intocado.
