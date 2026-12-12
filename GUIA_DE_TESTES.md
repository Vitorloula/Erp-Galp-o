# Guia de Testes — ERP Galpão

## 1. Estado atual (12/12/2026 — GATE P0 do T-055 VERDE, ambiente local)

| Comando | Exit | Resultado |
|---|---|---|
| `npx tsc -p e2e --noEmit` | 0 | specs e helpers E2E (P0 + D7 + gate de troca de conta) |
| `npx playwright test --list` | 0 | **239 testes em 25 arquivos, 8 projetos** (contagem preservada) |
| Focados D7 (`vendas-fila`, 2 projetos, `--workers=1`) | 0 | **8/8 verde em 47,3 s** — aba fiscal oculta, abas Vendas/Caixas ok, venda concluída ×2 |
| Focados colateral (`resultado`, 2 projetos) | 0 | **10/10 verde** (as 5 falhas de 11/12 no celular eram do install concorrente) |
| `npm test` | 0 | **222/222 em 13,6 s** (P4/P6 somou ~60 testes) |
| `npm run test:cobertura` | 1 (de propósito) | baseline pós-P4/P6: lines 21,86 / st 21,66 / br 15,19 / fn 15,10% — thresholds 80/80/75/80 acima do baseline |
| `npm run test:cobertura:pastas` | 1 (de propósito) | piso 85% por pasta: `lib` 98,78% ✓; reprovadas por design: components/contexto/lib-admin/lib-dados/pages |
| **Suíte E2E completa 8 projetos (`--workers=1`)** | 0 | **236 passou / 0 falhou / 3 pulou em 11,1 min** — gate 239/25 FECHADO (§11 do laudo) |

Laudo da rodada: `memoria/laudo-p0-t055.md` — §8 (D-A/D-B revisados e provados),
§9 (gate D-B permanente no "Tempo real" estendido por acréscimo), §10 (D7
aplicada aos 4 testes do `vendas-fila`), §11 (gate verde final).

Gates da rodada anterior (T-053) seguem valendo: `navegacao.spec` 27+1 pulado,
`pdv.spec` 12/12; lint/vitest 162/162 e `test:sql` 378/378 inalterados (nenhuma
linha de produto editada pelo QA; única mudança de produto do ciclo: D4 a11y do
Programador em `Painel.tsx`, validada nos specs do Painel).

Rodada da flag (spec temporário do QA, executado e removido): `/whatsapp`, `/whatsapp/conectar`
e `/whatsapp/uso` redirecionam para o painel nos dois viewports; menu sem "Atendimento
WhatsApp"; nenhum teste do repo referencia a flag (reativar é virar 1 linha).

Laudo da última rodada (T-053, link "Empresa"): `memoria/laudo-navegacao-empresa-t053.md` —
diff de 1 linha confirmado, spec sem edição, gates verdes; a cadeia T-052 → T-051 depende do
commit/push desse diff.

O E2E completo roda no CI com **retries** e **2 workers**. Localmente, para investigar
falhas, use `--workers=1` e um projeto por vez:

```powershell
npx playwright test e2e/app/importar.spec.ts --project=app-computador --workers=1
```

## 2. Comandos obrigatórios (ordem)

```powershell
npm run lint
npm test
npm run test:sql
npm run build
npm run test:e2e:smoke   # fluxos principais
npm run test:e2e:ci      # CI, com retries
```

`npm run test:tudo` encadeia build + testes unitários + SQL + E2E.

## 3. Cobertura por área

### Regras puras (Vitest)

- `src/lib/regras.test.ts`: alertas de validade, FEFO, reposição, filtros e períodos.
- `src/lib/relatorio.test.ts` e `exportar/`: Excel/PDF e filtros do relatório.
- `src/lib/resultado.test.ts` (T-036): faturamento só de venda concluída, CMV por custo do
  snapshot, item sem custo fora do CMV e contabilizado no aviso, margem com faturamento 0 e
  agregação de dois itens do mesmo produto.
- `src/lib/importacao.test.ts`: CSV com `;`, vírgula e tab, aspas/quebra de linha,
  números brasileiros, datas, aliases de cabeçalho, duplicidade e modelo.
- `src/lib/paginacao.test.ts`: fatias, limites e lista vazia.
- `src/pdv/*.test.ts`: venda, sincronização idempotente e conflitos.

### Banco/RLS (PGlite)

`npm run test:sql` cobre, entre outros:

- isolamento entre empresas (matriz automática, inclusive `erros_cliente`);
- papéis dono/gerente/estoquista/caixa e convites;
- catálogo, estoque por lote, FEFO, histórico imutável e correções;
- importação de catálogo: linha inválida não derruba o arquivo, saldo inicial,
  categoria automática, ponto de pedido e bloqueio para caixa;
- monitoramento: insert pelo próprio usuário, leitura por dono/gerente e isolamento;
- **fila NFC-e**: o motivo do erro persiste na venda, o dono marca como resolvida (motivo
  gravado e erro limpo), status desconhecido é recusado pelo CHECK, `resolvida` exige motivo
  (≥ 3 caracteres), o **caixa não resolve** a fila, o **UPDATE direto na venda é negado**
  (`permission denied`) e outra empresa não altera nem vê a fila;
  - a escrita passa por `public.salvar_nfce` e `public.marcar_nfce_resolvida` (SECURITY DEFINER,
    com checagem de papel/empresa/loja/assinatura) — a tabela `vendas` **não** tem UPDATE para
    o app;
  - **venda cancelada**: não recebe emissão ("Esta venda está cancelada."), a tentativa não altera
    nada, não volta para a fila de emissão (`listarVendasPendentes` exige `status = 'concluida'`) e
    o cancelamento da **nota** continua permitido;
- **custo e lucro (T-036)**: o item da venda guarda o **custo do momento** (snapshot de
  `produtos.custo_ultimo`); produto sem custo fica `null`; mudar o custo depois **não** altera o
  item antigo;
- assinatura, expurgo e visitante sem login.

> **Lacuna conhecida (T-036):** o `test:sql` do ciclo cobre só 3 das 6 provas do laudo. As demais
> (snapshot imutável depois de mudar o custo, trigger `SECURITY DEFINER` com `search_path = ''`,
> item avulso, RLS multiempresa e a matriz de papéis no banco) foram verificadas pelo QA em script
> temporário — ver `memoria/laudo-custo-lucro.md` §2. Vale transformer em casos permanentes.

### Telas (Playwright)

- `e2e/app/produtos.spec.ts`: catálogo, detalhe de lotes, mínimo persistido. O cadastro é
  preenchido em **etapas** (`e2e/apoio/etapas.ts` → `etapaProduto`/`salvarProduto`):
  a ordem é lida do próprio app (`ol[aria-label="Etapas"]`) e o save acontece na
  **última etapa existente** (3 com `FISCAL_ATIVO=false`, 4 com a fiscal ativa) —
  o helper nunca fixa a lista (T-055 §3).
- `e2e/app/painel-estoque.spec.ts`: Painel pós-redesign (T-055, D1-D4) — banner
  "Produtos com saldo" lido no parágrafo inteiro ("10 de 12 cadastrados";
  `getByText` resolvia só o `<span>` interno), navegação assertada no link
  "Ver disponibilidade" **da seção** "Produtos e disponibilidade" (há dois no
  Painel), cap de 5 em "Atenção na loja" com ordem por situação e **cor no
  badge** (`#DC2626`/`#D97706` — as classes `linha-*` são da tabela do
  Estoque, não do card), o 1º vencendo do card amarrado ao `?filtro=vencendo`
  **ordenado por validade**, `[data-mov]` = lista de movimentações (5 hoje) e
  o card "Resumo de hoje" pela região nomeada (D4). Celular: atalhos da grade
  inferior escopados pelo vizinho "Escanear baixa" (o card "Ações rápidas" tem
  outro link "Entrada").
- `e2e/app/equipe-empresa.spec.ts`: troca de empresa (T-055, D1) — empresa nova
  (mercadinho) mostra **"0 de 1"**: o RPC `criar_empresa` chama
  `app.seed_segmento`, que semeia o produto "Diversos" (migration do PDV);
  volta à de exemplo lendo "10 de 12" no parágrafo do banner. "Tempo real":
  busca da 1ª aba deve sobreviver ao boot do app na 2ª aba (gate do defeito
  D-B; `toHaveCount(1)` antes dos textos).
- `e2e/app/servicos.spec.ts`: OS de ponta a ponta — recebimento em **3 etapas**
  (Cliente → Aparelho → Problema e prazo) com validação por etapa e dados preservados ao
  voltar (`continuarEtapa`/`voltarEtapa`), comprovante em 80 mm, total em centavos, pagamento
  com campo vazio e entrega com recibo. O histórico em linha tem teste próprio: etapa atual com
  `aria-current="step"`, detalhe expansível com data/autor e o diagnóstico preservado ao enviar
  o orçamento pelo CTA do topo.
- `e2e/app/modais.spec.ts`: valida que o cadastro de produto usa **etapas fixas**
  (`data-modal-subcabecalho`), que os dados não se perdem ao avançar/voltar e que o erro de
  validação foca o campo certo, além das medidas do modal em várias telas.
- `e2e/app/importar.spec.ts`: CSV com saldo inicial e erro por linha.
- `e2e/app/navegacao.spec.ts`: telas abrem sem erro, menu leva a todas elas e o menu
  lateral **recolhe/expande** (trilho de 76 px, `aria-expanded`, navegação por ícone,
  preferência preservada no recarregar). No celular o teste do menu lateral é pulado.
- `e2e/app/inventario.spec.ts`: contagem por lote, ajuste no lote correto e rascunho.
- `e2e/app/lgpd.spec.ts`: exportação JSON e páginas públicas.
- `e2e/app/estoque-repor.spec.ts`: chip, tabela e lista de compras iguais.
- `e2e/app/vendas-fila.spec.ts`: **fila NFC-e** (aba "Fila NFC-e" em Vendas) —
  1. venda feita no PDV aparece na fila como pendente (e o resumo "N pendentes · M com erro");
  2. venda com `nfce_status='erro'` mostra o badge "Nota com erro" e o detalhe do erro no modal;
  3. "Reemitir" com o emissor desligado avisa "Integração NFC-e não configurada" e **não** muda o
     status — o aviso aparece **também dentro do modal de detalhe**;
  4. "Marcar resolvida" com motivo tira a venda da fila, mostra a tela de vazio e o estado
     terminal "Nota resolvida" na lista normal de vendas.
  - Semeia pelo banco do teste (`supabase.servidor.sql`), filtrando por `empresa_id` **e** `numero`
    — sem o `empresa_id`, o seed atinge as vendas das outras empresas do worker.
- `e2e/app/resultado.spec.ts` (T-036): **custo e lucro** —
  1. produto com custo R$ 10 e preço R$ 20, vendido 2 un → o card "Resultado de hoje" do Painel
     mostra Faturamento R$ 40,00, Lucro R$ 20,00 e margem 50%;
  2. Relatórios no período: a aba "Lucro" (título "Resultado") mostra os mesmos KPIs e a linha do
     produto;
  3. produto sem custo: o aviso "Itens sem custo cadastrado neste período" aparece e o item fica
     fora do CMV;
  4. venda cancelada não entra no faturamento;
  5. o Excel baixado tem a planilha "Resultado" com os KPIs e a linha do produto.
  - A **matriz de perfis** (dono/gerente/estoquista/caixa), a conferência do PDF e o layout a
    390 px foram verificados pelo QA em spec temporária — ver `memoria/laudo-custo-lucro.md` §3.
- Demais projetos: PDV offline, câmera, PWA, acesso/convites e servidor local.

## 4. Como rodar um teste isolado

```powershell
npx vitest run src/lib/importacao.test.ts
npx vitest run -t "importação"
npm run test:sql
npx playwright test e2e/app/inventario.spec.ts --project=app-computador --workers=1
npx playwright test e2e/app/importar.spec.ts --project=app-celular --workers=1
npx playwright test e2e/app/vendas-fila.spec.ts --workers=1
npx playwright test e2e/app/resultado.spec.ts --workers=1
npx playwright test e2e/app/servicos.spec.ts --project=app-computador --workers=1
npx playwright test e2e/app/modais.spec.ts --project=app-computador --workers=1
```

Para ver o relatório: `npm run test:e2e:relatorio`.

## 5. Checklist de PR

- [ ] `npm run lint` verde.
- [ ] `npm test` verde.
- [ ] `npm run test:sql` verde (se tocou migrations/regras).
- [ ] `npm run build` verde.
- [ ] Playwright direcionado do fluxo alterado, com `--workers=1`.
- [ ] Nenhuma migration repetida/renomeada; `grant execute` revogado de `anon` quando
      a função é autenticada.
- [ ] `grant update` novo conferido com o gate de papel: quem escreve direto no banco
      tem o mesmo papel que a tela permite (ver `memoria/laudo-qa-fila-nfce.md`, D-2).
- [ ] Funções `SECURITY DEFINER` novas conferem papel **e** estado do registro (venda cancelada,
      nota já resolvida), não só empresa/loja.
- [ ] Seed de teste filtra por `empresa_id` (o banco é compartilhado por worker).
- [ ] Números em pt-BR **em todo lugar**, inclusive nos exports (vírgula decimal): a margem com
      casa decimal saía com ponto no Painel, no Excel e no PDF — passar **`formatarNumero`** em
      qualquer número exibido (ver `memoria/laudo-custo-lucro.md`, D-1).
- [ ] Caso com **casa decimal** no teste, não só com inteiro: margem de 50% não evidencia erro de
      separador decimal (o spec do repo usa 50%; o QA testou 66,7% por script próprio).
- [ ] Tela que mostra dinheiro (lucro, margem, faturamento): conferir **quem** enxerga, perfil por
      perfil — o caixa enxerga hoje, e a decisão é do dono do produto (ver o mesmo laudo, §3).
- [ ] Textos e estados de erro em português; sem `console.log` esquecido.
- [ ] Documentação (`README.md`, `DOCUMENTACAO_ERP.md`, `PILOTO.md`) e
      `memoria/estado.json` atualizados quando o comportamento mudar.

## 6. Dívidas conhecidas

- **D-A (crítico, T-055, Programador): o wizard de produto não salva com
  `FISCAL_ATIVO=false`** — `ProdutoForm.tsx` `enviar()` só salva na etapa
  `fiscal`; com a flag desligada a última etapa é Estoque e o botão "Salvar"
  vira no-op (sem toast, sem erro, diálogo aberto). Flag commitada em
  `52cb279` (24/11) na saas: o cadastro/edição de produto está quebrado no
  HEAD publicado e, se o deploy segue a branch, no site. Bloqueia 10 specs
  (produtos ×4, resultado ×5, movimentar:179) × 2 projetos. Prova e correção
  sugerida: `memoria/laudo-p0-t055.md` §3.
- **D-B (médio, T-055, Programador/PO): abrir o app numa 2ª aba reinicia a
  1ª** — o efeito `[usuario]` em `Rotas` (`App.tsx`) zera `ehSuperAdmin` a
  cada evento de sessão cross-tab do supabase-js e desmonta o app inteiro por
  ~200 ms; o que o operador digitou (buscas, formulários) se perde. Regressão
  dos commits super-admin de 18/11. Bloqueia "Tempo real" ×2 projetos. Prova:
  mesmo laudo, §2.
- **`navegacao.spec.ts:51` vermelho no HEAD publicado (`f00de32`) desde 24/11**: o item
  "Empresa" saiu do menu lateral no commit `52cb279`. **Corrigido no ambiente local pelo
  T-053** (1 linha em `src/components/Layout.tsx`; navegacao verde 27+1 no QA de 10/12) —
  enquanto o commit/push da cadeia não subir, o workflow "Testes" segue vermelho no GitHub
  e a proteção de branch do T-052 bloqueia qualquer push, inclusive o commit isolado da
  flag (T-051). Prova: `memoria/laudo-navegacao-empresa-t053.md`.
- Suíte E2E completa instável com workers padrão; usar retries no CI e `--workers=1`
  ao depurar.
- Sem `@testing-library`: componentes são validados por Playwright, não por teste
  unitário de render.
- Restauração do Supabase de produção ainda não ensaiada.
- Emissão real de NFC-e ainda não existe (emissor é stub): os caminhos
  `erro → emitida` e `erro → erro` não são cobertos de ponta a ponta.
