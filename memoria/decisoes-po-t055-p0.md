# Decisões de produto do PO — T-055 P0 (seletores do Painel pós-redesign)

PO, 11/12/2026. Respostas às decisões §2 de `memoria/lista-seletores-t055.md` (Arquiteto).
Nenhuma alteração de código ou spec por este documento. Estado medido no build atual
(local do repo, `npx playwright test` com o fixture da empresa de exemplo, 11/12/2026).

## Foto medida do Painel hoje (base das asserções)

- Seção `aria-label="Produtos e disponibilidade"`: link **"Ver disponibilidade"** → `/estoque`; banner estático **"Produtos com saldo — 10 de 12 cadastrados"** (parágrafo, não botão); 4 tiles-botão com `span.text-xl`: **Para repor 0** → `/estoque?filtro=abaixo`, **Estoque zerado 2** → `?filtro=zerado`, **Vencem em 30 dias 3** → `?filtro=vencendo`, **Vencidos 2** → `?filtro=vencido`.
- `Atenção na loja`: exatamente **5** itens `data-atencao`, ordem `vencido, vencido, zerado, zerado, vencendo`; `nth(4)` = **Tiametoxam** (vencendo mais próximo); cada item é `Link` para `/produtos/{id}`. **Mancozebe está fora do corte** (vence em 18 dias, o Lambda-cialotrina em 25 também).
- `/estoque` sem filtro: **13** linhas `data-linha-estoque` (correto, chips: Todos 13 / Vencidos 2 / Zerados 2 / Vencem 3 / Repor 0 / Em dia 6). Linhas zeradas exibem **"Sem estoque"**.
- `[data-mov]` no Painel: **5** (specs antigos esperavam 8).

## D1 — "Produtos com saldo" fica banner estático (não volta a ser botão)

- Cobertura preservada sem nova feature: o **valor** é lido por texto (`getByText('Produtos com saldo')` + "10 de 12 cadastrados") e a **navegação** que o botão antigo fazia passa a ser asserção no link **"Ver disponibilidade"** → `/estoque` com 13 linhas.
- Rejeitado: criar filtro "com saldo" no estoque só para devolver o clique — é feature nova fora do escopo P0 e sem demanda de lojista (a lista completa já é o destino).
- Vale também para `equipe-empresa.spec:110/116/121`: ler o banner por texto; o número do contexto novo (empresa trocada) deve continuar sendo assertado no valor do banner.

## D2 — Cap de 5 na "Atenção na loja" é intencional e fica

Justificativa de produto: o card é um *triage* do dia, não o inventário; o resto é coberto pelos tiles e pelo link. O corte atual é estável (prioridade vencido > zerado > abaixo > vencendo; empate por validade), mas a posição de um produto específico **depende da data de execução** — por isso as specs não devem fixar nomes além do top derivável.

Asserções exigidas para o #6 (`painel-estoque.spec:7`):

1. `toHaveCount(5)` e ordem das situações `['vencido','vencido','zerado','zerado','vencendo']` + classes `linha-*` correspondentes (cores continuam valendo).
2. **Corte provado, não ignorado**: os tiles dizem que há mais (3 vencendo vs 1 no top-5; abaixo=0) — o 6º ausente fica demonstrado por essa consistência.
3. O 1º vencendo do top-5 (`nth(4)`) tem que ser **o mesmo lote** que aparece primeiro no `?filtro=vencendo` ordenado por validade — amarra o card ao estoque sem fixar 'Tiametoxam' por nome.
4. `data-mov` no Painel: atualizar a contagem esperada para a lista recente real (5 hoje), sem apagar a asserção.

## D3 — "item de atenção abre o produto" (#7): parametriza, não afrouxa

O destino coberto pela asserção é **"a atenção roteia para o produto certo"**, não o Mancozebe especificamente. Comportamento esperado:

1. Clicar o **1º item** de `data-atencao`; ler o nome exibido no card; assertar `h1` do produto com **esse mesmo nome** na página aberta. (Na data de hoje = Atrazina; a asserção independe da data.)
2. **Cobertura de roteamento por situação**: estender para um item de cada situação presente no top-5 (1 vencido + 1 zerado + 1 vencendo), cada um abrindo o seu `h1`.
3. A **rota do Mancozebe** (produto fora do corte) continua coberta na seção Estoque do mesmo arquivo, que já passa: busca `Buscar = 'manco'` → 1 linha → clique → `h1 'Mancozebe 800 WP'`. Reutilizar o padrão do teste 'clicar na linha abre o produto'. Nada se perde com o cap.

## D4 — Card "Resumo de hoje": região nomeada a11y + specs leem os rótulos novos

- Produto: adicionar `role="region"` + `aria-label="Resumo de hoje"` no card — corrige um buraco real de acessibilidade do redesign, não é favor a teste. É a **única mudança de produto** autorizada neste ciclo e vai em commit próprio, separado dos specs (padrão T-051).
- Specs (#13 e afins): passam a ler a região "Resumo de hoje" e os rótulos **como estão** ('Vendas hoje', 'Lucro bruto', 'Margem', 'Ticket médio'), sem reverter UI (Regra 4). Enquanto a região não existir no build, o spec localiza o card pelo `h2` "Resumo de hoje" — mesma asserção de conteúdo.
- Enquanto D4 não entrar, o gate E2E pode ficar vermelho só nisto: registrado, não é motivo para enfraquecer outras asserções.

## D5 — Cadastro rápido no movimento (#4): sem atalho agora

O fluxo continua o wizard completo (3 etapas com `FISCAL_ATIVO=false`); spec usa o helper de etapas. Atalho "salvar direto" seria feature nova — não está aprovado neste ciclo.

## D6 (11/12, rodada 2) — defeitos reais achados pelo QA: correções mínimas AUTORIZADAS no ciclo

Verificado por mim no código (não só no laudo): `ProdutoForm.tsx:213-217` salva apenas
`if (FISCAL_ATIVO && etapa === 'fiscal')` — com a flag falsa, o botão Salvar da última etapa
vira no-op; `App.tsx:108-112` reseta `ehSuperAdmin` pela identidade do objeto `usuario`, e
`sessao.ts:93` não filtra `SIGNED_IN` — o boot da 2ª aba remonta o app inteiro (~200 ms).

- **D-A (crítico) entra no ciclo.** Correção mínima: `enviar()` salva quando a etapa é a
  última existente (`ETAPAS_PRODUTO.at(-1)`), sem tocar em validações nem no caminho fiscal.
  Preserva o comportamento com `FISCAL_ATIVO=true` (fiscal continua sendo a última etapa) e
  não muda emissão. Sem custo de produção hoje: o site no ar roda `FISCAL_ATIVO=true`; mas o
  bug viajaria em qualquer push que levasse a flag — corrigir antes é obrigatório.
- **D-B (médio) entra no ciclo.** Correção mínima: não re-montar quando o `usuario.id` é o
  mesmo (guardar o último id; `SIGNED_IN` cross-tab do mesmo usuário não reseta o gate de
  super-admin). A checagem de super-admin continua rodando em login real (id novo).
- **Porte:** as duas cabem no P0 como correções de produto, cada uma em commit próprio,
  separado dos specs e do card de acessibilidade (padrão T-051). `FISCAL_ATIVO=false` intacto.
- **Gates extras exigidos do QA:** D-A — após salvar, o produto deve aparecer no estoque e na
  rota de edição (asserção além do toast); D-B — o spec "Tempo real" fica como está e é o
  gate; trocar de conta de verdade (id diferente) tem que continuar remontando, prova de que
  a trava de segurança do super-admin não foi afrouxada.

## D7 (11/12, rodada 3) — §8 da lista: fila NFC-e oculta com `FISCAL_ATIVO=false` → APROVADA a alternativa B

Medição própria antes de decidir:
- `Vendas.tsx:163/207`: a aba "Fila NFC-e" só existe com `FISCAL_ATIVO && emissorConfigurado`;
  com a flag falsa, ocultar é o COMPORTAMENTO CORRETO de produção, não defeito.
- `e2e/app/vendas-fila.spec.ts`: 4 testes; com `FISCAL_ATIVO=true` + emissor configurado o
  primeiro passo é emitir de verdade (botão emitir, `:12/:101`) — a variante A (build E2E com
  fiscal ativo) expõe a suíte a tentativa de emissão real em piloto; o caminho seguro exige
  emissor mockado, que já é o desenho do **P4 do plano de produção fiscal**
  (`memoria/plano-fiscal-producao.md:116`: "e2e novo da fila com emissor mockado").
- A lógica de dados da fila (gate de motivo, permissão dono/gerente, terminal 'resolvida')
  já é coberta por `test:sql` (`20261111090000_nfce_fila_gestao.sql`, 378 verificações) e o
  sincronizador tem teste unitário próprio (`src/pdv/sincronizador.test.ts`).

Decisão: **B agora**, com condições:
1. Os mesmos 4 testes são ADAPTADOS (nem removidos, nem duplicados): assertar que a aba
   "Fila NFC-e" NÃO existe com a flag falsa, que as abas restantes funcionam e que a
   venda/baixa segue concluída. Zero skips novos, contagem 239/25 preservada.
2. Cobertura de UI da fila NÃO fica órfã: fica rastreada como T-056 (dependência do P4 do
   plano fiscal), e a trava do T-048 ganha o critério: nenhum `FISCAL_ATIVO=true` vai a
   piloto sem o e2e da fila com emissor mockado verde na variante de build.
3. A variante A de build isolado só é desenhada quando o P4 chegar (com mock, sem emissor
   real), para não puxar risco de emissão para a janela do P0.
Registro: T-056 aberto no estado.json; §8 da lista do Arquiteto recebe a decisão.
