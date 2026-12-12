# Plano — Estrutura de custo-benefício e geração de valor

Data: 12/12/2026 · Autor: Arquiteto ERP · Pedido: dono (canal `erp-galpao`, 12/12/2026)
Escopo: **organização do trabalho** — sequência, custo e valor do que já existe no backlog.
Nenhum código, commit, push ou deploy foi feito neste ciclo. Nenhuma decisão de produto foi alterada:
as decisões do dono de 10-11/12 (IA parked, cobrança Asaas adiada, foco no fiscal) seguem valendo;
este plano as transforma em **ordem de execução** e em **regras permanentes de custo**.

---

## 1) O que é "custo" aqui (diagnóstico, medido)

| Custo corrente | Tamanho | Fonte |
|---|---|---|
| CI vermelho | 11 runs ≥80 min desde 9/12 ≈ **24,5 h de runner Windows queimado sem valor** | `laudo-qa-suite.md` |
| Spec quebrado multiplica o vermelho | 15 specs travados × 4 tentativas × timeout 120 s ≈ 8 min por spec quebrado | `laudo-qa-suite.md` §4 |
| IA | **R$ 0 verificado** (0 Workers, 0 Queues, 0 Edge Functions, chave LLM local sem saldo) | `laudo-devops-custo-2026-12.md` |
| Integrações pagas | desligadas: NotaaS só em homologação (grátis), Asaas deferred, Resend sem domínio próprio | decisão do dono 10/12 |
| Custo de oportunidade | cada ciclo fora da trilha fiscal/piloto é ciclo que não gera receita | dono, 10/12 (`analise-ia-2026-12.md` §3) |

**Conclusão:** o único custo real mensurável hoje é o CI vermelho + o tempo do time. Dinheiro externo
está em zero. Logo, custo-benefício agora significa: **(a)** conter o CI, **(b)** não gastar ciclos
fora da cadeia de valor, **(c)** deixar pronto, de graça, aquilo que faz a loja querer pagar.

## 2) O que é "valor" aqui (a tese)

Uma loja assina o ERP Galpão quando ele:

1. controla estoque, vendas e OS sem erro — **feito e testado** (T-036/T-038/T-041 concluídos);
2. emite nota fiscal em conformidade — **é a lacuna que falta** (sem NFC-e/NFS-e o PDV é só um cupom;
   exigência legal, portanto item de assinatura, não item de marketing);
3. está publicado, estável e com suporte — **quase** (o site publicado ainda exibe a IA desligada;
   a suíte E2E está sendo restaurada ao verde).

A cadeia de valor, em ordem:

```
[Onda 0]   app verde e publicável ─────► [Onda 0b] site público sem a IA morta visível
                 │
                 ▼
[Onda 2]   fiscal homologado DE GRAÇA ──► [Onda 3] piloto real (João Dourado/BA)
           (NotaaS, 5 CNPJs grátis)          valida o valor com quem paga
                 │                                │
                 ▼                                ▼
[Onda 4]   adesões pagam ──► emissão fiscal em produção por loja + cobrança Asaas + e-mail com marca
```

O dinheiro só entra na onda 4 — e só entra se as ondas 0 a 3 entregarem valor cobrável antes.
Nenhum serviço pago precisa ser ligado para chegar à onda 3.

## 3) Roadmap em ondas (reuso dos planos existentes — nada novo inventado)

| Onda | Itens | Custo | Valor destravado | Estado |
|---|---|---|---|---|
| 0 | T-055 P0 (15 specs) + T-053 (item Empresa) | ciclos de QA/Programador já em curso | E2E verde: destrava o PR do T-051 e a proteção T-052 | **em execução** |
| 0b | T-051 (PR da flag `WHATSAPP_ATIVO=false`) | ≈ 0 (código pronto desde 10/12) | o site publicado deixa de exibir uma IA que não roda | bloqueado até a onda 0 |
| 1 | T-055 P1 (fast-fail do CI) + P2-P9 (cobertura ≥90%) | ciclos de agentes; nenhum dinheiro externo | vermelho ≤15 min e verde ≤10 min; cobertura = seguro contra retrabalho em produção | P1 **pronto para aplicar** (`laudo-p1-pacote-ci-fastfail.md`); P1 só depois do sinal de P0 verde |
| 2 | T-048 onda 1 (P0-P7 homologação NotaaS) + T-037 (Ajuda/SAC) + T-056 no fim | R$ 0 externo (homologação grátis até 5 CNPJs); ciclos de agentes | **núcleo de valor**: nota fiscal conforme + suporte barato ao lojista | prioridade 1; `FISCAL_ATIVO=false` mantido |
| 3 | T-028 (piloto real em loja + ensaio de restauração) | tempo de implantação em loja | a métrica de valor real: loja operando sem bloqueio crítico | loja piloto ainda não cadastrada no Supabase (desbloqueio: dono) |
| 4 | emissão fiscal em produção por loja (checklist B) + T-034 (Asaas) + T-040 (Resend) | serviço pago por loja; domínio próprio; decisões do dono | receita: assinatura cobrada, produto completo | **só após adesões** (decisão do dono, 10/12) |

**Por que esta ordem:**

- **Onda 0 primeiro** porque tudo trava nela: com o E2E vermelho, o PR do T-051 não passa no check
  obrigatório e cada push de teste queima ~90 min de runner. É o menor esforço (1 linha de menu +
  specs já mapeados pela lista oficial) com o maior desbloqueio. Observação factual (12/12): o item
  "Empresa" já está presente na árvore de trabalho (`src/components/Layout.tsx:165`, sem commit);
  o T-053 segue aberto até o QA reexecutar os gates e o E2E verde comprovar.
- **Onda 1 é contenção de custo, não feature**: o pacote P1 já está preparado e validado em YAML;
  a cobertura ≥90% é o seguro que reduz bug em produção (bug de produção é o custo mais caro:
  corrige-se com lojista esperando). Corre por ROI sem bloquear a onda 2.
- **Onda 2 é o coração do valor a custo zero**: homologação fiscal grátis (NotaaS), matriz pesquisada
  por nós e validada pelo contador, cadastro por loja com defaults bloqueantes, `FISCAL_ATIVO=false`.
  O T-037 entra junto porque suporte barato no piloto economiza o bem mais escasso: ciclo de agente.
  O T-056 (E2E da fila NFC-e com flag true e emissor mockado) fecha a onda quando o fiscal chegar ao
  P4 — é a trava antes de qualquer piloto com emissão.
- **Onda 3 valida antes de cobrar**: piloto em João Dourado/BA (IBGE 2918357) com runbook
  (`PILOTO.md`, `MANUAL_TESTE.md`) e ensaio de restauração do Supabase de produção.
- **Onda 4 só com dinheiro entrando**: emissão em produção por loja (checklist B), cobrança Asaas
  (T-034) e e-mail com marca (T-040, exige domínio próprio — única compra pequena pendente do dono).

**Fora do roadmap (estacionados, com critério):** T-047/T-049 (IA parked, custo externo zero
verificado; reativação só pelos critérios registrados), T-035 (série/IMEI para eletrônicos,
pós-piloto com demanda real), T-054 (endurecimentos opcionais de release, decisão do dono).

## 4) Regras permanentes de custo-benefício (valem para todo item novo)

- **R1. Nada pago liga antes de adesões.** Decisão do dono (10/12/2026): produção fiscal, Asaas e
  qualquer serviço pago só depois de alguns clientes assinarem. Homologação e teste em ambiente
  grátis sempre podem.
- **R2. Free-tier primeiro.** Antes de propor serviço pago, esgotar o grátis (Pages grátis, Supabase,
  NotaaS homologação, runner público do GitHub). Compra nova entra no backlog com preço anotado e
  espera decisão do dono.
- **R3. Dois campos obrigatórios no item novo: CUSTO e VALOR.** Custo = o que consome (runner, ciclo
  de agente, serviço pago, atrito de processo). Valor = o que destrava na cadeia da seção 2. Item sem
  as duas linhas não entra na fila.
- **R4. CI vermelho é custo ativo.** Nenhum push sem gates verdes (proteção T-052); suíte vermelha
  tem prioridade sobre qualquer feature, porque queima runner e bloqueia todo o resto.
- **R5. Reuso antes de criar.** Se plano ou laudo existe, seguir nele; trabalho novo fora do backlog
  só depois de registrado aqui com CUSTO/VALOR (R3).
- **R6. Parked fica parked até seu critério.** Reabertura só pelo critério registrado no próprio
  ticket (T-047/T-049); remoção definitiva só com backup e ≥2 ciclos sem demanda real.
- **R7. Publicar cedo e grátis.** Build publicado vale mais que feature pronta invisível: a onda 0b
  (T-051) tem prioridade sobre qualquer feature nova enquanto o site estiver desatualizado.

## 5) Mapa custo × valor dos itens abertos

| Item | Onda | Custo | Valor | Veredito |
|---|---|---|---|---|
| T-053 | 0 | ~1 linha + 1 rodada de gates | destrava E2E verde, o PR do T-051 e a publicação | ROI altíssimo, em execução |
| T-055 | 0/1 | ciclos QA/Programador + runner | CI verde ≤10 min; cobertura ≥90% contra retrabalho | em execução (P0); P1 pronto |
| T-051 | 0b | ≈ 0 | site público coerente com o produto real | liberado após a onda 0 |
| T-048 (homologação) | 2 | ciclos de agentes; R$ 0 externo | nota fiscal: o recurso pelo qual a loja assina | núcleo do valor |
| T-037 | 2 | pequeno (tela + página estática) | suporte barato no piloto | falta só o contato real do dono |
| T-056 | 2 (fim) | variante de build E2E | trava de segurança antes de `FISCAL_ATIVO=true` | bloqueado até o P4 do fiscal |
| T-028 | 3 | implantação + ensaio de restauração | validação de valor com loja real | aguarda loja cadastrada (dono) |
| T-034 | 4 | API Asaas + ciclos | receita recorrente | deferred até adesões |
| T-040 | 4 | domínio próprio + chave Resend | marca nos e-mails | bloqueado por domínio |
| T-054 | fora | atrito de CI/rebase | endurecimento opcional de release | decisão do dono, sem pressa |
| T-035 | pós-piloto | migration + fluxos + testes | segmento eletrônicos (série/IMEI) | pós-piloto, com demanda real |
| T-047 / T-049 | fora | R$ 0 hoje (verificado) | R$ 0 comprovado | parked, com critérios |

Nenhum número acima é inventado: custos medidos vêm dos laudos citados; o que é projeção está
rotulado como estimativa nos laudos originais (ex.: verde ≤10 min é meta a medir no P0, o 6,9 min
histórico era outra config).

## 6) Anti-escopo (o que NÃO fazer agora)

- Não ligar `FISCAL_ATIVO` (trava do dono; produção de emissão só na onda 4, com checklist B).
- Não reverter nem "terminar" nada de IA (parked; custo de oportunidade, não de fatura).
- Não ativar sharding do CI (contingência com gatilho medido: verde >15 min em ≥2 rodadas).
- Não mexer na árvore de trabalho preexistente de `docs/`, `src/` e `worker/` (ciclo T-055 em curso).
- Não presumir CRT/CNPJ/inscrições da loja piloto (defaults bloqueantes até dados reais).

## 7) Como o time opera dentro deste plano

- Cada onda segue o handoff do canal: Arquiteto → Designer → Programador → QA; DevOps cuida do CI;
  o PO registra as decisões do dono; o gate mecânico (lint/test/test:e2e) decide aprovação.
- Este plano **não substitui** os planos dos tickets: a fonte de execução de cada onda é o plano
  próprio do item — `plano-testes-velocidade-cobertura.md` (T-055), `plano-navegacao-empresa.md`
  (T-053), `plano-fiscal-producao.md` (T-048), `PILOTO.md`/`MANUAL_TESTE.md` (T-028).
- A onda 0 em execução **não é interrompida** por este plano: ele sequencia o que vem ao redor.

## Fontes

- `memoria/estado.json` (backlog + plano_atual, leitura completa em 12/12/2026)
- `memoria/laudo-qa-suite.md` (custo do CI vermelho medido; 15 specs em 7 arquivos)
- `memoria/laudo-p1-pacote-ci-fastfail.md` (P1 pronto, não aplicado)
- `memoria/laudo-devops-custo-2026-12.md` (custo externo zero verificado)
- `memoria/analise-ia-2026-12.md` (park da IA; custo de oportunidade; decisões do dono 10/12)
- `memoria/plano-fiscal-producao.md` e T-048 (ondas da homologação; NotaaS grátis até 5 CNPJs)
- `memoria/plano-navegacao-empresa.md` e T-053 (correção de 1 linha)
- Árvore de trabalho em 12/12/2026: `git log` (HEAD `f00de32`) e `src/components/Layout.tsx:165`
  (item "Empresa" presente, sem commit)
