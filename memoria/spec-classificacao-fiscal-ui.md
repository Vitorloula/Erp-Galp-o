# Spec de UI — T-066 (issue #47): Classificação fiscal versionada no app (matriz do contador)

**Item:** T-066 · **Ciclo:** autossuficiência do cliente (`memoria/plano-autossuficiencia-cliente.md`, 2/3) · **Base:** migration `20261216150000_fiscal_classificacao.sql` (tabela imutável/versionada; triggers e grants já prontos) + achado H-5 (NotaaS rejeita CFOP/CSOSN não numéricos).
**Entregável:** spec de telas de listagem/criação/edição-versionada + vínculo no produto. **Não implementar; sem commit; sem Doop.**
**Regra de ouro:** nenhum valor fiscal real codificado — o app só grava o que o dono/contador digitar (placeholders `DADO-CONTADOR-*` continuam nos fixtures; exemplos de UI usam os mesmos "Ex.:" já publicados no `ProdutoForm.tsx:462-470`).

---

## 1. Decisão de forma: onde vive e por quê

| Decisão | Justificativa |
|---|---|
| **Novo cartão "Classificação fiscal" na tela `/empresa`, dentro do grupo `Lojas e fiscal`** (`<section id="classificacoes" className="cartao p-4 scroll-mt-28">`, após o Cadastro fiscal) | O arquivo previsto no backlog é `EmpresaConfig.tsx`; classificação é dado de onboarding do contador, same audience do cadastro fiscal; a nav de âncoras do T-060 já comporta mais um cartão sem criar rota nova. |
| **Edição = SEMPRE "Nova versão"; não existe editar/apagar linha** | A tabela é imutável por design (`fiscal_classificacao_imutavel`: `Classificação fiscal é versionada: não pode ser alterada nem excluída. Registre uma nova versão.`). A UI espelha a regra em vez de descobrir o erro no salvamento. |
| **A UI só cria classificação COMPLETA e `ativa`** (não oferece rascunho) | `pendente` não pode ser editada depois (imutável) — rascunho pela UI seria armadilha. Registros `pendente` só nascem do caminho de testes/SQL do time (fixtures TESTE), nunca do app. |
| **Vínculo do produto por `classificacao_fiscal_id` na etapa Fiscal do `ProdutoForm`** | Coluna e grants já existem (migration:282-299); o campo já viaja no estado do form (`:81`) sem UI. |

## 2. Cartão "Classificação fiscal" (`/empresa`)

- `h2` **`Classificação fiscal`** (ícone `FileSpreadsheet`? — usar `Receipt`? decisão: `FileStack` de `lucide-react`, ícone+texto sempre) + `Nota`: `Famílias de códigos fiscais (NCM, CFOP, CSOSN e os códigos de IBS/CBS) aprovadas pelo contador. Cada mudança vira uma nova versão; as antigas nunca são apagadas.`
- **Cabeçalho com ação:** `Nova classificação` (`btn btn-secundario`, dono via `pode.gerenciarEmpresa && pode.gravavel`).
- **Lista:** uma linha por família (versão mais recente): `codigo` (mono, `text-slate/tinta`), chips `NCM {v}` · `CFOP {v}` · `CSOSN {v}` (só os preenchidos), `v{versao} · desde {formatarData(vigente_de)}` e, em `text-xs text-texto-2`, `fonte` truncada com título completo. Chip de estado: esmeralda `Ativa` (`CircleCheck`) ou âmbar `Pendente` (`OctagonAlert`, só para linhas SQL/fixtures — com `title` `Classificação incompleta criada por teste — não pode ser editada; cadastre a versão completa do contador.`).
- **Ações por linha (dono):** `Nova versão` (`btn-secundario px-3 py-1.5 text-sm`) + `Histórico` (`btn-fantasma text-sm`, abre modal da §5). Equipe (não-dono): linha consultável, ações ocultas + nota `Somente o dono cadastra classificações fiscais.`
- **Estados:**
  - Vazio: `Vazio icone` — título `Nenhuma classificação cadastrada`, texto `Cadastre com o contador a primeira família de códigos. Sem classificação, o IBS/CBS dos produtos fica pendente e nada no caixa trava.`, filho: botão `Nova classificação`.
  - Carregando: `Carregando texto="Carregando classificações…"`.
  - Erro de leitura: `Aviso tom="erro"` `Não foi possível carregar as classificações. Tente novamente.` + `btn-secundario` `Tentar de novo`.

## 3. Modal "Nova classificação" / "Nova versão de {codigo}" (`Modal largura="max-w-lg"`)

Form por `fieldset`+`rotulo`/`campo`, grid `grid-cols-1 gap-3 sm:grid-cols-2`:

| Campo (coluna) | Rótulo exato | Controle / formato |
|---|---|---|
| codigo | `Código da família` | texto; **na "Nova versão" fica somente leitura** com `Nota` `Nova versão da família {codigo} — será a v{N+1}.` |
| crt | `CRT da classificação` | `select` com as opções `REGIMES` existentes + vazio (a divergência com a loja é pendência, não bloqueio) |
| regime_ibs_cbs | `Regime de IBS/CBS` | `select` `OPCOES_REGIME_IBS_CBS` existentes (obrigatório p/ ativa) |
| ncm | `NCM` | `inputMode="numeric" maxLength 8` + máscara-free (só dígitos) |
| cfop | `CFOP` | `inputMode="numeric" maxLength 4` |
| cst_csosn | `CST / CSOSN` | `inputMode="numeric" maxLength 3` |
| origem | `Origem da mercadoria` | `select` com as mesmas opções já publicadas: `0 — Nacional`, `1 — Importada` |
| cst_ibs_cbs | `CST de IBS/CBS` | texto (`maxLength 4`); `Nota` `Vem da matriz de transição do contador — não invente.` |
| cclass_trib | `cClassTrib` | texto (`maxLength 6`); mesma `Nota` |
| vigente_de | `Vigência a partir de` | `input type="date"` (obrigatório) |
| vigente_ate | `Vigência até (opcional)` | `input type="date"`; se preenchido, `>= vigente_de` |
| fonte | `Fonte da regra` | texto, placeholder `Ex.: Matriz fiscal do contador` (obrigatório) |

- Rodapé: `Cancelar` (`btn-secundario`) + `Salvar classificação` (`btn-primario`; na reedição, `Salvar nova versão`).
- **Confirmação do contador (gate visível):** checkbox obrigatório `Confirmo que esses códigos foram aprovados pelo contador (matriz/laudo).` — sem ele o botão fica `disabled` com `title`/`aria-describedby` `Marque a confirmação do contador para salvar.` (padrão "botão desabilitado sempre com motivo acessível").
- **Validação local (mensagens exatas, antes de qualquer insert):**
  - `Informe o código da classificação.` (idêntica ao gatilho :117)
  - `NCM deve ter 8 dígitos.` · `CFOP deve ter 4 dígitos.` · `CST/CSOSN deve ter 3 dígitos.` (achado H-5; só dígitos, senão a NotaaS rejeita na emissão)
  - `Informe a data de início da vigência.` · `A "vigência até" não pode ser antes do início.` (espelho do check :55)
  - `Informe a fonte da regra.` · `Preencha todos os códigos aprovados pelo contador (a classificação não pode ficar incompleta).` (lista os campos faltantes no `Aviso tom="erro"` do topo do form + foco no primeiro)
- **Gravação:** `INSERT` direto em `public.fiscal_classificacao` via `fiscal.criarClassificacao(dados)` (`{ situacao: 'ativa', versao omitida }` — o trigger calcula `v{max+1}`; RLS `fiscal_classificacao_cadastro` só deixa dono em empresa gravável). Erros do banco vão crus ao `Aviso tom="erro"` (as strings do trigger já são pt-BR: `A nova versão da classificação fiscal deve ser maior que a última versão (N).`, `A vigência da nova versão da classificação fiscal não pode começar antes da versão anterior.`, `Classificação fiscal é versionada: não pode ser alterada nem excluída. Registre uma nova versão.`).
- Sucesso: `toast.sucesso('Classificação fiscal criada.')` / `toast.sucesso('Nova versão registrada.')` + recarrega a lista (a linha nova aparece como `Ativa v{n}`).

## 4. Vínculo no produto (`ProdutoForm.tsx`, etapa Fiscal `:456-493`)

- **Novo campo no topo da etapa** (antes do grid NCM/CFOP):
  - `label.rotulo` `Classificação fiscal (IBS/CBS)` + `select` (`id="p-classificacao"`): opções = versão corrente **usável hoje** de cada família (situacao `ativa`, `vigente_de <= hoje <= vigente_ate|∞`, maior `versao` por codigo — cálculo local, §6), rótulo `NCM {ncm} · v{versao} · desde {formatarData}` + opção vazia `Nenhuma (IBS/CBS fica pendente)`.
  - Selecionada: linha de resumo com chips `NCM`/`CFOP`/`CSOSN`/`CST IBS-CBS`/`cClassTrib` da classificação + botão `Copiar códigos para o produto` (`btn-fantasma text-sm text-marca-escura`) que preenche os inputs `p-ncm`/`p-cfop`/`p-cst`/`p-origem` (ação explícita, nunca automática — o usuário pode ajustar antes de salvar).
  - Sem famílias usáveis: `Nota` `Nenhuma classificação completa ainda. Peça ao dono para cadastrar em Empresa → Classificação fiscal.` (link `/empresa#classificacoes` só para dono/gerente).
  - `classificacao_fiscal_id` já vai no `salvar_produto` (`catalogo.ts:110`); rejeições do trigger `produtos_validar_classificacao` aparecem como hoje em `Aviso`/toast, com as strings do banco (ex. `Classificação fiscal vencida em DD/MM/AAAA. Atualize a classificação aprovada pelo contador.`).
- **Reaproveitamento:** a mesma família/versão pode ser ligada a N produtos; o cartão lista usos: na linha da família, `text-xs` `{n} produto(s)` (join local pela lista de produtos já em memória? NÃO — dados novos: `fiscal.usosClassificacao(empresaId)` faz `select classificacao_fiscal_id from produtos where empresa_id = ... and classificacao_fiscal_id is not null` — uma query a mais no cartão, sem endpoint novo). Se n=0 na "Nova versão", `Nota` de aviso: `Nenhum produto usa esta família ainda — os produtos passam a usar a versão nova quando você re-vincular.`
- O texto atual `:489-491` (IBS/CBS não são número livre…) permanece; ganha acréscimo: `Vincule a classificação do contador para ligar o IBS/CBS.`

## 5. Modal "Histórico de {codigo}"

Lista todas as versões da família (`select` já permitido), mais recente primeiro: `v{versao}` + chip de estado (Ativa/Pendente/`Vencida em DD/MM/AAAA` computado da vigência) + `vigente_de/atê` + fonte + `criado_em` (`formatarData`). Rodapé `Nota`: `Versões nunca são alteradas ou apagadas. Para mudar, registre uma nova versão.` + botão `Nova versão` (dono). Sem nenhum botão de editar/excluir (a imutabilidade é visível, não escondida).

## 6. Helper puro + camada de dados

- `src/lib/fiscal-classificacao.ts` (novo): `OPCOES_ORIGEM_CLASSIFICACAO = [{valor:0,rotulo:'0 — Nacional'},{valor:1,rotulo:'1 — Importada'}]`, `errosClassificacaoLocal(form)` (mensagens do §3, fonte única para UI+teste), `versaoCorrente(rows, hoje)` (regenera a regra de "usável hoje" espelhando `app.fiscal_classificacao_pendencias`), `classificacaoResumo(row)` (chips do §4). **`fiscal-classificacao.test.ts` obrigatório no mesmo commit** (casos: NCM/CFOP/CSOSN errados, vigente_ate<vigente_de, escolha da versão corrente entre v1/v2 com vigências, pendente excluída).
- `src/lib/dados/fiscal.ts`: `listarClassificacoes(empresaId)` (select das colunas da tabela, order `codigo, versao desc`), `criarClassificacao(dados)`, `usosClassificacao(empresaId)`; tipos `FiscalClassificacao` em `lib/tipos.ts`.
- `src/lib/dados/catalogo.ts` e `ProdutoForm`: nenhum campo removido; select do §4 preenche `dados.classificacao_fiscal_id`.

## 7. Estados, a11y e mobile 390 px

- Estados cobertos: vazio/carregando/erro do cartão, form `Salvando...`, erro do banco cru, sucesso por toast; não-dono vê lista sem ações + nota (§2).
- A11y: todos os inputs com `rotulo`+`htmlFor`; checkbox obrigatório com `aria-describedby` no botão desabilitado; `Modal` existente (foco/Esc/portal); chips com ícone+texto; erros em `Aviso tom="erro"` + foco no primeiro campo inválido; selects nativos; link `/empresa#classificacoes` usa `scroll-mt-28` do padrão da rede; `aria-live="polite"` na área do resumo da classificação selecionada no produto.
- 390 px: grid `grid-cols-1`, chips quebram linha (`flex-wrap`), data `type="date"` encaixa (`sm:max-w-[14rem]` padrão do repo); lista do cartão com `min-w-0`+truncate; **zero rolagem horizontal**.

## 8. `.spec.ts` / testes afetados

- **Novo:** `e2e/app/classificacao.spec.ts` (2 projetos): 1) cartão vazio + criar família completa → `Classificação fiscal criada.` + linha `Ativa v1`; 2) NCM `12345` → `NCM deve ter 8 dígitos.` sem INSERT na rede (asserção `supabase.chamadas`); 3) `Nova versão` → modal com código travado `v2`, salvar → `Nova versão registrada.`, histórico com 2 linhas, linha do cartão mostra `v2`; 4) produto: etapa Fiscal → seleciona a família → `Copiar códigos para o produto` preenche os inputs → salvar produto envia `classificacao_fiscal_id`; 5) classificação vencida não aparece no select e `salvar_produto` com id vencido (via SQL de apoio) → erro do banco exibido; 6) 390 px `semRolagemHorizontal`.
- **Atualizar:** `e2e/app/produtos.spec.ts`/unidade `formularios.test.tsx`/`produtos-estoque.test.tsx` apenas se asserções do modal ProdutoForm mudarem (nada é removido). **Regressão:** `fiscal-cadastro.spec.ts` (mesmo grupo da tela), `empresa-redesign.spec.ts` (novo cartão no fluxo de âncoras — sem editar, só conferir), `importar.spec.ts` (validação de classificação já existe; nenhum texto muda).
- **`test:sql`:** nenhuma migration nova neste item (tabela/gatilhos aprovados no P2); se o Designer de gate pedir, prova negativa de que `UPDATE/DELETE` da UI falha — já coberto no P2 (537→740 verificações), então **sem acréscimo obrigatório**.
- **Unidade:** `fiscal-classificacao.test.ts` novo; `equipe-empresa.test.tsx`/`produtos` casos do cartão e do select.

## 9. Critérios de aceitação (QA)

1. Contador/dono cria e versiona classificação **100% pela UI, sem SQL**; toda criação é INSERT (nenhum UPDATE/DELETE é tentado pela UI — provável nos logs `supabase.chamadas`).
2. Formatos exigidos com mensagens exatas do §3 (NCM 8, CFOP 4, CSOSN 3, só dígitos); classificação incompleta não é gravada como rascunho.
3. Produto vincula pela UI; vencida/substituída/pendente nunca aparece como opção; erros do `salvar_produto` usam as strings do banco.
4. Vigência e fonte visíveis no cartão, no modal e no histórico; imutabilidade explicada em uma linha.
5. `FISCAL_ATIVO` e as flags intocadas; nenhum número fiscal real de produção codificado (os únicos "ex." são os placeholders já publicados); gates completos verdes.

**Fora do escopo:** biblioteca de sugestões por segmento (decisão futura do PO/arquitetura), edição de IBS/CBS por número livre (proibido), alíquotas (não existem na tabela), importação de planilha de classificação (a importação de catálogo já aceita `classificacao_fiscal_codigo|_id` — sem UI nova aqui), expurgo/limpeza de fixtures.
