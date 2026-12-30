# Lista oficial de seletores — P0 do T-055 (15 testes vermelhos em 7 specs)

Arquiteto, 11/12/2026. **Documento de mapeamento**: nenhum código/spec foi editado por este documento; a edição é do QA (REGRAS_E2E, Regra 1/4: teste certo, seletor/estrutura envelhecida — asserções preservadas). Decisões de produto marcadas com **[PO]**.
Fontes: leitura direta do código no HEAD `f00de32` + laudo `memoria/laudo-qa-suite.md` §4 + reproduções do Teste (mensagem 11/12/2026).

## 0. Causas-raiz (3) — os 15 testes se agrupam nelas

**RC-1 — Redesign do Painel (commit `0a95517`, 23/11):** "Produtos com saldo" deixou de ser botão (virou banner estático em `Painel.tsx:519-529`); a lista "Atenção na loja" passou a incluir itens de reposição e foi **capada em 5 itens** (`Painel.tsx:210 .slice(0, 5)`); o card "Resultado de hoje" virou "Resumo de hoje" **sem região nomeada** e com rótulos trocados ('Faturamento bruto' → 'Vendas hoje', `Painel.tsx:283-291`; 'N vendas finalizadas' sem o sufixo 'hoje').

**RC-2 — `FISCAL_ATIVO=false` encurtou o wizard (afeta 10 dos 15):** `ProdutoForm.tsx:38-42` monta as etapas `[Dados, Preços, Estoque] + (FISCAL_ATIVO ? [Fiscal] : [])` — com a flag `false` (`src/lib/recursos.ts:11`) o wizard tem **3 etapas** e o botão da última é 'Salvar'. Mas `e2e/apoio/etapas.ts:6` ainda fixa `ORDEM_PRODUTO = ['Dados','Preços','Estoque','Fiscal']`: `salvarProduto()` persegue a etapa 4 inexistente e **trava no `etapas.ts:19` esperando 'Continuar' na etapa Estoque** (reproduzido pelo Teste). É exatamente o sintoma dos 4 casos de `produtos.spec` e dos casos de `resultado.spec` (o helper `cadastrarProduto` do spec usa `salvarProduto`, `resultado.spec.ts:4,25-28`).

**RC-3 — Duas causas a confirmar pelo trace (reproduzidas, raiz não fechada por leitura estática):** `equipe-empresa.spec:140` (13 elementos em `[data-linha-estoque]:visible`) e `relatorios.spec:89` (falha rápida ~2s). Suspeitas registradas abaixo com passo de verificação.

## 1. Mapeamento por spec (15 testes)

| # | Teste (spec:linha) | Seletor/ação que falha | Marcação atual (fonte) | Classificação | Correção recomendada (asserção preservada) |
|---|---|---|---|---|---|
| 1 | `equipe-empresa.spec:110` cadastrar outra empresa e trocar | `getByRole('button', {name: /Produtos com saldo/})` :116 e :121 | Banner estático `<p>` "Produtos com saldo" + "N de M cadastrados" (`Painel.tsx:524-526`); não é botão | Seletor envelhecido **[PO]** | Ler o banner por texto (`getByText('Produtos com saldo')` + valor `0`/`10 de 12`) OU o PO devolve navegação ao banner (ver §2.1) |
| 2 | `equipe-empresa.spec:140` lançamento em uma aba aparece na outra | `[data-linha-estoque]:visible` resolve 13 (espera 1 com '35') | `Estoque.tsx:394/:432` mantém `data-linha-estoque`; busca 'Óleo' não reduziu a tempo (ou parou de filtrar) | **RC-3: confirmar** | Trocar `toContainText('35')` imediato por `await expect(linhasEstoque(page)).toHaveCount(1)` antes (REGRAS_E2E Regra 6/debounce); se a busca NÃO filtra mais, é bug real de produto → Programador |
| 3 | `modais.spec:72` etapas fixas | geometria/etapas do modal (~15s/tentativa; 5 casos em cascata, serial) | `Passos` agora renderiza 3 etapas (flag) e o modal seguiu igual | RC-2 (+verificar geometria) | Consertar o helper (§3) e revalidar; se a geometria falhar por causa do rodapé, classificar por Regra 8 |
| 4 | `movimentar.spec:178` código não cadastrado oferece cadastro rápido | `dialogo.getByRole('button', {name: 'Salvar'})` na 1ª etapa (:184) | `BuscaProduto.tsx:134` abre o MESMO `ProdutoForm`; na 1ª etapa o primário é 'Continuar', 'Salvar' só na última (`ProdutoForm.tsx:225-231`) | Spec pré-wizard (T-042 não ajustou movimentar) **[PO-lite]** | Spec usa `salvarProduto(dialogo)` do helper (caminha até a última etapa existente); **[PO]** decidir se o cadastro rápido deve atalhar (salvar direto) — hoje o wizard exige as 3 etapas |
| 5 | `painel-estoque.spec:7` mostra indicadores e lista | `getByRole('button', {name: /Produtos com saldo/})` :9 | Banner estático (RC-1) | Seletor envelhecido **[PO]** | Idem #1 |
| 6 | `painel-estoque.spec:7` (continuação) | `[data-atencao]` espera 7 itens + ordem + `nth(4)` Tiametoxam :15-22 | Lista agora = lotes + reposição, **capada em 5** (`Painel.tsx:177-210`) | Seletor envelhecido **[PO]** | Asserções adaptadas ao cap: `toHaveCount(5)`; ordem preservada nos 5 primeiros (2 vencidos + 2 zerados + 1º vencendo); `nth(4)` segue sendo 'Tiametoxam' se for o vencendo mais próximo — QA confere pelo trace; opcionalmente asserir o corte (6º ausente) e o link "Ver disponibilidade" |
| 7 | `painel-estoque.spec:46` item de atenção abre o produto | `[data-atencao]` filter 'Mancozebe' → não encontrado | Mancozebe caiu FORA do `.slice(0, 5)` (posição além do corte) | Seletor envelhecido **[PO]** | Clicar um item DENTRO do top-5 (ex.: o 1º vencido) — a asserção (item abre o produto, heading visível) fica idêntica; **[PO]** confirma que o cap em 5 é intencional |
| 8 | `produtos.spec:18` cadastro com código automático | `salvarProduto(d)` → `etapas.ts:19` espera 'Continuar' na etapa Estoque | RC-2: 3 etapas, 'Fiscal' não existe | Helper desatualizado | Consertar `etapas.ts` (§3): ordem dinâmica sem 'Fiscal' |
| 9 | `produtos.spec:51` código repetido | idem (`salvarProduto` :60) | RC-2 | Helper | Idem |
| 10 | `produtos.spec:87` dono edita o cadastro | idem | RC-2 | Helper | Idem |
| 11 | `produtos.spec:99` produto inativado some | idem | RC-2 | Helper | Idem |
| 12 | `relatorios.spec:89` baixa PDF e escolhe seções | falha rápida ~2s | Rótulos das 6 seções INTACTOS (`Relatorios.tsx:38-43`); suspeita: strict-mode em 'Baixar PDF'/'Baixar Excel' ou regressão dos commits de PDF (`ecdbbbb`, `dccaa06`, pós-0a95517) | **RC-3: confirmar** | QA abre o trace da run vermelha e classifica pela Regra 8 antes de editar |
| 13 | `resultado.spec:48` Painel mostra faturamento/lucro/margem | `getByRole('region', {name: 'Resultado de hoje'})` | Card "Resumo de hoje" sem região nomeada; 'Vendas hoje' no lugar de 'Faturamento bruto' (`Painel.tsx:283-330`) | Seletor envelhecido **[PO]** | Ver §2.3 (região nomeada OU spec lê o card novo) |
| 14 | `resultado.spec:62` Relatórios KPIs e linha do produto | `cadastrarProduto` → `salvarProduto` → `etapas.ts:19` | RC-2 | Helper | Consertar `etapas.ts`; resto do teste não depende do Painel |
| 15 | `resultado.spec:80` sem custo + :93 venda cancelada | idem | RC-2 | Helper | Idem |

## 2. Decisões que exigem o PO (nada editado antes delas)

1. **"Produtos com saldo"** (`Painel.tsx:519-529`): permanece banner estático (specs leem o texto "N de M cadastrados") **ou** volta a ser clicável (link para `/estoque`; hoje não existe filtro "com saldo" — criaria um novo filtro de produto). Recomendação do Arquiteto: manter estático e adaptar os 3 pontos de leitura (#1, #5) — menor custo, sem nova feature.
2. **Cap de 5 itens na lista "Atenção na loja"** (`Painel.tsx:210`): confirmar que o corte é intencional (o card tem scroll `max-h-[240px]` e o link "Ver disponibilidade" cobre o resto). Com o cap confirmado, #6/#7 se adaptam preservando asserções (conta 5, ordem, item clicável dentro do top-5).
3. **"Resultado de hoje" → "Resumo de hoje"**: (a) restaurar região nomeada no card (`role="region"` + `aria-label="Resumo de hoje"` — pequena mudança de produto, boa para a11y) e o spec passa a usar o nome novo; ou (b) card sem região e o spec localiza pelo `h2` "Resumo de hoje". Recomendação: (a). Os rótulos internos ('Vendas hoje', 'Lucro bruto', 'Margem', 'Ticket médio', 'N vendas finalizadas') devem ser lidos pelo spec como estão — sem reverter UI por causa de teste (Regra 4).
4. **Cadastro rápido a partir da movimentação** (#4): o fluxo hoje abre o wizard completo; se o PO quiser atalho "salvar direto", é feature nova — enquanto isso o spec segue o wizard via helper.

## 3. Correção estrutural de teste (QA) — vale para 10 dos 15

`e2e/apoio/etapas.ts` deve **derivar a ordem das etapas do próprio app** em vez de fixar 4: ler os rótulos do indicador (`[aria-current="step"]` já existe por etapa; o container `ol[aria-label="Etapas"]` lista as existentes) e parar na ÚLTIMA etapa real — `salvarProduto()` clica 'Salvar' nela. Com isso `produtos.spec` ×4, `resultado.spec` ×3, `modais.spec` e `movimentar.spec:178` voltam a andar sem NENHUMA asserção alterada. Este é ajuste de teste à realidade do produto (flag removeu a etapa 'Fiscal' legitimamente — Regra 4), não enfraquecimento.

## 4. Onde adicionar seletores estáveis (mínimo necessário)

- `[data-atencao]`, `data-situacao`, `[data-mov]`, `[data-linha-estoque]` — **continuam existindo** no código: nenhum novo `data-testid` é necessário para o P0.
- Recomendado (a11y + estabilidade futura): região nomeada no card "Resumo de hoje" (§2.3-a) e `aria-labelledby` nas seções do Painel; helpers por tela continuam em `e2e/apoio/` (padrão `etapas.ts`).
- Nenhum `first()` às cegas: onde a lista tem N itens, asserir a contagem antes de interagir (o #2 é o exemplo).

## 5. Verificações que o QA faz na execução (fechar RC-3)

1. `equipe-empresa.spec:140`: rodar com `--timeout=20000` e ver no trace se a busca 'Óleo' reduziu a lista (timing) ou não filtra (bug real de produto → Programador, Regra 8).
2. `relatorios.spec:89`: trace da run vermelha; conferir strict-mode em 'Baixar PDF' vs regressão dos commits de PDF (`ecdbbbb`, `dccaa06`).
3. `modais.spec:72`: após o conserto do helper, revalidar a geometria do modal (a janela/rodapé não mudaram no commit do Painel, mas o Passos com 3 itens pode alterar alturas).

## 6. Sequência de execução do P0 (QA)

1. [PO] as 4 decisões do §2 (rápidas; 1 e 2 travam 5 testes).
2. [QA] conserto do `etapas.ts` (§3) → desbloqueia 10 testes sem tocar asserções.
3. [QA] adaptação dos seletores do Painel (#1/#5/#6/#7/#13) conforme as decisões do PO.
4. [QA] traces dos RC-3 (#2, #12) e classificação Regra 8.
5. [QA] rodada completa `--workers=1` com 0 falha + job CI verde (gate do P0 do plano).

## T-063 — identidade visual + modo escuro (30/12/2026, Programador)

Ajustes mínimos em specs existentes, todos por mudança de token/microcopy da spec (nenhum assert removido ou afrouxado):

- e2e/acesso/conta.spec.ts:96,112 — strings de toast do passe anti-genérico (spec-modo-escuro §6.1): "Empresa Agro Santa Rita criada." e "Empresa de exemplo criada. Os dados são fictícios, pode mexer."
- e2e/app/empresa-redesign.spec.ts:49 e e2e/app/equipe-empresa.spec.ts:116 — mesma string de toast sem "Bom trabalho!".
- e2e/app/navegacao.spec.ts:14 — título de /mais passou de "Mais opções" para "Mais" (§6.6).
- e2e/app/painel-estoque.spec.ts:38-39 — badges de atenção agora usam tokens semânticos: classe /text-erro/ (era /#DC2626/) e /text-alerta/ (era /#D97706/).
- e2e/app/painel-estoque.spec.ts:104 — Segmentado ativo usa /bg-papel/ (era /bg-white/).
- src/components/operacao.test.tsx:412 — Marca clara usa a classe .marca-clara (era .text-white).
- src/pages/fiscal.test.tsx:106 — helper valorKpi aceita span.text-xl ou span.text-2xl (Kpi responsivo: 20 px abaixo de 360 px, 24 px a partir de 360 px, spec-modo-escuro §4).
- Novos: e2e/app/identidade.spec.ts (5 cenários) e e2e/app/tema.spec.ts (5 cenários).
- e2e/app/painel-estoque.spec.ts (helper oklchDaCor) — a conferência de cor das linhas do Estoque aceita rgb(...) além de oklch(...), porque os tokens hex da identidade são serializados em rgb pelo navegador; croma/matiz e limites (<40 vermelho; 60–110 amarelo) inalterados.
- src/pages/fiscal.test.tsx:106 e e2e/app/relatorios.spec.ts:19 — Kpi mantém a classe text-2xl (com override max-[359px]:text-xl) para o valor de 24 px e o seletor span.text-2xl existente.
