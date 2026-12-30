# Spec de redesign — T-060: Tela `/empresa` agrupada por tema (organização, não comportamento)

**Item:** T-060 · **Issue:** #35 · **Branch:** `saas` · **Origem:** dono, canal erp-galpao (seq 1008): "No modulo de empresa seria bom fazer redesign em que as informação fique mais agrupadas e organizadas".
**Entregável:** especificação de arquitetura da informação, hierarquia, navegação, resumo, estados, a11y e `.spec.ts` afetados. **Não implementar em `src/`, não commitar, não tocar no Doop.**
**Regras:** `agents/regras_projeto.md` (3: reuso de componentes) + `agents/REGRAS_E2E.md` (1: atualizar o que quebra) + `02-designer.md` (não alterar IDs/textos de teste sem avisar).

---

## Princípios que amarram o redesign

| # | Princípio | Por quê (evidência) |
|---|---|---|
| **P1** | **Reorganizar só**: nenhuma mudança de lógica fiscal/assinatura; `FISCAL_ATIVO=false` intocado (`recursos.ts:11`); todos os `id` existentes (`cf-*`, `fiscal-*`, `loja-*`, `form-cf`, `form-loja`, `form-caixa`), rótulos, avisos, toasts e bloqueios preservados. | O e2e fiscal-cadastro e as specs aprovadas dependem deles. |
| **P2** | **Navegação = rolagem por âncora, NÃO abas que escondem conteúdo.** Todas as seções continuam montadas no DOM sempre. | `fiscal-cadastro.spec.ts:17-28` faz `goto('/empresa')` e localiza `#cadastro-fiscal` **sem clicar em aba nenhuma**; abas com painel oculto quebrariam também `equipe-empresa.spec.ts` (preenche Assinatura→Dados→Regras no mesmo teste) e `lgpd.spec.ts`. |
| **P3** | **Regra anti-duplicação de texto:** o Resumo do topo **não pode reproduzir** nenhum texto que o e2e procura na página inteira — `Teste grátis (14 dias)`, `Em dia`, `Conferência fiscal`, `Cadastro completo`, `Cadastro incompleto (N)` e as strings de pendência da view — porque `page.getByText(...)` pega substring e a asserção ficaria ambígua (strict mode). Os chips novos do Resumo usam vocabulário próprio (§3). | `equipe-empresa.spec.ts:40-41`, `fiscal-cadastro.spec.ts:20,30`. |
| **P4** | Reuso: `cartao`, `btn`, `rotulo`, `campo`, `Aviso`, `Nota`, `Carregando`, `Segmentado` (`rolavel=true`, já existe), `chip`/`chip-inativo`, `Modal` (inalterado), ícones `lucide-react`. **Nenhum componente novo em `src/components`.** | Regra 3 do projeto. |

---

## 1. Arquitetura da informação (ordem final da página)

```text
┌ Cabecalho "Empresa" ────────────────────────────────┐
│ [Aviso global de erro da página — já existe]        │
│ ┌ Resumo (novo cartão) ──────────────────────────┐  │
│ │ chips: 2 lojas ativas · Fiscal: 1 pendente ·   │  │
│ │        3 caixas ativos                          │  │
│ └────────────────────────────────────────────────┘  │
│ Nav de grupos (Segmentado rolavel):                 │
│  [ Empresa | Lojas e fiscal | Operação | Plano e conta ]
│ ── Grupo "Empresa e dados"   [#grupo-empresa]       │
│ │    Dados da empresa                               │
│ ── Grupo "Lojas e fiscal"    [#grupo-lojas]         │
│ │    Lojas · Cadastro fiscal (#cadastro-fiscal)     │
│ │    Conferência fiscal (#fiscal, só c/ FISCAL_ATIVO)│
│ ── Grupo "Operação"          [#grupo-operacao]      │
│ │    Regras de operação e balança · Caixas (PDV)    │
│ ── Grupo "Plano e conta"     [#grupo-conta]         │
│      Assinatura · Privacidade e seus dados (só dono)│
└─────────────────────────────────────────────────────┘
```

| Grupo (rótulo da navegação) | Cartões dentro (ordem) | Id do grupo |
|---|---|---|
| `Empresa` | Dados da empresa | `grupo-empresa` |
| `Lojas e fiscal` | Lojas → **Cadastro fiscal da loja** (`id="cadastro-fiscal"` onde sempre esteve, no mesmo `<section>`) → **Conferência fiscal** (`id="fiscal"`, renderização continua gateada por `FISCAL_ATIVO`) | `grupo-lojas` |
| `Operação` | Regras de operação e balança → Caixas (PDV) | `grupo-operacao` |
| `Plano e conta` | Assinatura → Privacidade e seus dados (continua só com `pode.gerenciarEmpresa`) | `grupo-conta` |

- A **ordem dos cartões dentro do grupo** preserva a relação de uso (Lojas antes do cadastro fiscal da loja selecionada).
- Ordem de Assinatura muda (era 1º, vira último grupo) — é troca de posição de `<section>`, sem tocar em conteúdo nenhum; nenhum teste depende de ordem (asserções por texto/label).

## 2. Navegação por grupos (novo, sem abas)

- `Segmentado rolavel` (prop já existe em `ui.tsx:320`) com 4 opções: `Empresa`, `Lojas e fiscal`, `Operação`, `Plano e conta`. `valor` = grupo ativo; `aoMudar` rola até o grupo (não monta/desmonta nada).
- Cada grupo é `<section id="grupo-…" aria-labelledby="grupo-…-titulo" tabIndex={-1} className="scroll-mt-28">` com um rótulo visível pequeno (`p` com `id="grupo-…-titulo"`), estilo `text-xs font-semibold uppercase tracking-wide text-slate-500` — **não é heading** (os `h2` dos cartões continuam os únicos headings da página, papel/hierarquia de headings inalterados).
- Botão ativo recebe `aria-current="true"` (o `Segmentado` já marca o selecionado visualmente; o programaador adiciona `aria-current` no botão selecionado — mudança acessória, nenhum teste atual usa `aria-current` na tela).
- **Indicador de posição**: `IntersectionObserver` nos 4 grupos atualiza o botão ativo conforme o scroll (padrão skip-link/spy). Sem IO disponível: indicador fica no primeiro grupo e todos os botões continuam funcionando.
- Clicar no botão: `scrollIntoView` com `behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'` + `focus()` no grupo (`tabIndex={-1}` + `outline-none` visível só do anel do design system quando focado por teclado) — o leitor de tela anuncia a região; `Esc` não é necessário (não é modal).
- **Fixação**: em `lg:` a barra é `lg:sticky lg:top-4 z-30` com fundo `bg-white/95 backdrop-blur`; em celular fica estática no topo do conteúdo (evita sobrepor a barra do Layout e o `semRolagemHorizontal`/âncoras). `scroll-mt-28` garante que `#cadastro-fiscal`/`#fiscal` não fiquem escondidos sob a barra sticky no desktop (o `scrollIntoViewIfNeeded` do e2e já funciona em qualquer largura).
- Nav fica sempre montada (mesmo com dados carregando) — não some nem desloca o layout quando os fetchs resolvem.

## 3. Resumo no topo (novo cartão, texto derivado, zero lógica nova)

Um `section.cartao p-3` antes da navegação, `aria-label="Resumo da empresa"`, com chips `chip chip-inativo` (estilo existente) **que são botões de navegação** (mesmo comportamento do §2, `aria-label="Ir para {grupo}"`), cada um com ícone `lucide` + texto:

| Chip (fonte) | Texto exato | Ícone | Vai para |
|---|---|---|---|
| Lojas (`todasLojas`) | `N lojas ativas` (singular `1 loja ativa`) · `Nenhuma loja` | `Store` | `grupo-lojas` |
| Fiscal (`cadastros` da view) | só com ≥1 loja ativa: `Fiscal: completo` (verde, `CircleCheck`) · `Fiscal: N pendentes` (âmbar, `OctagonAlert`; singular `Fiscal: 1 pendente`; N = lojas ativas com `situacao === 'pendente'`) | `ShieldCheck` | `grupo-lojas` |
| Caixas (`caixas`) | `N caixas ativos` (singular `1 caixa ativo`) · `Nenhum caixa` | `Monitor` | `grupo-operacao` |

- **Vazio/carregando**: enquanto a fonte não resolve, o chip mostra o rótulo com valor `—` (`2 lojas ativas` → `—`); sem banner extra (a página já tem `Carregando`/erro por seção).
- Assinatura/plano **não** entra no Resumo (regra P3; o grupo `Plano e conta` é o último e o cartão existe desde hoje com todos os textos).
- Chips nunca são cor-sozinha: ícone + texto sempre.
- **Sem erros duplicados**: o chip fiscal reflete `cadastros`; a lista de pendências continua sendo a do cartão (fonte única = strings da view `fiscal_cadastro_loja`, intocável).

## 4. Hierarquia visual consistente entre cartões (padrão-âncora, só CSS/markup)

Anatomia única para os 7 cartões: **cabeçalho** (`h2` com `mb-3` uniforme, ícone `size-5 text-marca` + título) → **estado/descrição** (linha `Nota`/chips quando houver) → **conteúdo** → **ação** (botão primário do cartão; ações por linha de lista continuam à direita da linha). Ajustes finos permitidos: padronizar `mb-3` (hoje há `mb-1`/`mb-2`/`mb-3`) e mover `Nova loja` para o mesmo padrão visual já usado hoje (`btn btn-secundario` no cabeçalho — já está, manter). **Decisão: NÃO converter os cartões para o componente `Secao`** — ele muda o tamanho tipográfico dos títulos (13px) e reescreveria markup aprovado na P2-UI (chips, aria-live, avisos) sem ganho para o pedido; a consistência vem do padrão acima, com zero risco de teste.

## 5. Fluxo de dados (refator para o Resumo; mesmas queries)

- A página (`EmpresaConfig`) passa a ser dona de 2 fetches que hoje vivem em componentes filhos, chamando **as mesmas funções, 1 vez**: `fiscal.cadastroLoja(empresaId)` (era `CadastroFiscalLoja:492-505`) e `dadosVendas.listarCaixas(empresaId)` (era `Caixas:904-907`). Estado + `recarregar` descem por props (`cadastros`, `erroCarga`, `recarregarCadastros`, `caixas`, `recarregarCaixas`); os filhos mantêm as chamadas de recarga pós-salvo via props.
- `carregar()` do cadastro continua disparado quando `todasLojas` muda (comportamento aprovado na P2-UI: loja nova aparece na view sem F5).
- Resumo: helper puro **`src/lib/empresa-resumo.ts`** — `chipsResumo({ lojas, cadastros, caixas }) → { id, rotulo, tom, alvo }[]` com exatamente os textos do §3 (plural pt-BR incluído). **Teste obrigatório no mesmo commit** (`empresa-resumo.test.ts`): sem lojas → `Nenhuma loja`; 1 loja com pendência → `Fiscal: 1 pendente`; 2 pendentes → `Fiscal: 2 pendentes`; todas completas → `Fiscal: completo`; fontes `null` → chips com `—`; caixas: contar **só `c.ativo === true`** (o chip diz `ativos`; o cartão exibe ativos e inativos), zero → `Nenhum caixa`.
- Nenhuma query nova, nenhum endpoint novo, nenhuma mudança em `salvarLoja`/`salvarConfigFiscal`/RLS.

## 6. Permissões e leitura (inalteradas)

- Dono: edita tudo como hoje (`pode.gerenciarEmpresa`, `pode.gravavel` nos formulários).
- Equipe não-dona: mesmas notas atuais (`Somente o dono altera os dados da empresa.`, `Somente o dono preenche o cadastro fiscal da loja.`, `Somente o dono altera a configuração fiscal.`) + `fieldset disabled`. O Resumo e a navegação são iguais para todos (só derivam o que a pessoa já pode ver).
- Sem loja ativa: grupo `Lojas e fiscal` mostra os cartões nos estados vazios atuais (`Cadastre uma loja ativa para preencher o cadastro fiscal.` etc.); `Conferência fiscal` segue invisível com a flag `false`; nenhum grupo vazio some.

## 7. Estados da página

1. **Carregando dados** (lojas/view/caixas pendurados): nav + resumo renderizam com `—`; cartões nos estados `Carregando` próprios (já existentes, texto inalterado).
2. **Erro**: `Aviso tom="erro"` global da página (:85) e `Não foi possível carregar o cadastro fiscal. Tente novamente.` + `Tentar de novo` do cartão (já existentes). Resumo degrada para `—` (não inventa número).
3. **Sem lojas** (empresa recém-criada): Resumo `Nenhuma loja`; fluxo de criação pelo cartão Lojas como hoje.
4. **Não-dono / somente leitura**: campos desabilitados + notas (§6); chips do Resumo continuam navegáveis (leitura).

## 8. A11y

- Nav: `<nav aria-label="Seções da empresa">` envolvendo o `Segmentado`; botão ativo com `aria-current="true"`; ordem de tab = ordem visual.
- Grupos: `region` rotulada (`aria-labelledby` no rótulo visível do §2) + `tabIndex={-1}` para receber foco após o salto (padrão skip-link; o anúncio move o ponto de leitura para o grupo de destino).
- Chips do Resumo: `<button>` com `aria-label="Ir para {grupo}"` (o texto visível curto não bastaria para quem usa leitor).
- Foco visível herdado (`focus-visible:ring-letreiro`); alvos ≥ 44 px (botões do `Segmentado` já têm `py-2 px-3`; o `chip` recebe `min-h-[44px]` em telas de toque — checar em QA 390 px); ícones sempre com texto; contraste AA com as cores atuais.
- `prefers-reduced-motion` respeitado no scroll (§2); `scroll-mt` evita título escondido sob a barra sticky (WCAG 2.4.3 foco sem conteúdo cortado).
- 390 px sem rolagem horizontal (nav `rolavel` rola **por dentro**, `rolagem-x` do componente; o documento não estoura — asserção `semRolagemHorizontal` nos cenários novos).

## 9. `.spec.ts` afetados

**Novo:** `e2e/app/empresa-redesign.spec.ts` — 5 cenários (2 projetos):
1. `/empresa`: nav com os 4 botões (`Empresa`, `Lojas e fiscal`, `Operação`, `Plano e conta`) e os 4 grupos no DOM (`#grupo-empresa`, `#grupo-lojas`, `#grupo-operacao`, `#grupo-conta`); primeiro grupo com `aria-current="true"`.
2. Clique em `Plano e conta` → heading `Assinatura` fica visível no viewport (`toBeInViewport`) e o botão correspondente ganha `aria-current` (usar `expect.poll` p/ IO).
3. Resumo: empresa nova → chip `Nenhuma loja`; criar `Filial A` pelo fluxo existente → chip vira `1 loja ativa` + aparece `Fiscal: 1 pendente` (sem recarregar a página).
4. Não-dono: entra em `/empresa`, vê a nav funcional e os chips, e os campos dos cartões desabilitados (regressão do padrão atual, agora com a âncora `#cadastro-fiscal` alcançável pelo grupo `Lojas e fiscal`).
5. Celular 390 px: `semRolagemHorizontal(page)` com a nav presente; tocar `Operação` rola até `Caixas (PDV)`.

**Sem edição (devem passar como estão — a prova de que o redesign é só organização):**
- `e2e/app/fiscal-cadastro.spec.ts` (usa `#cadastro-fiscal`, `#fiscal` implícito, rótulos e `scrollIntoViewIfNeeded` — tudo preservado).
- `e2e/app/equipe-empresa.spec.ts` (fluxo Assinatura→Dados→Regras; quebra de ordem NÃO afeta `page.getByText`/`getByLabel`), `lgpd.spec.ts`, `navegacao.spec.ts`, `modais.spec.ts`, `e2e/acesso/equipe-papeis.spec.ts`.
- Se qualquer um desses falhar por duplicação de texto ou foco, é violação de P3/P1: arrumar a UI, não o teste (Regra 4 do E2E).

**Unidade (vitest):** novo `src/lib/empresa-resumo.ts` + `empresa-resumo.test.ts` (§5); `src/pages/equipe-empresa.test.tsx` — ajustar **só** o que a mudança de dono de estado exigir (queries agora no pai); as asserções por `getByLabelText`/role continuam; nenhum texto de produto muda.

## 10. Critérios de aceitação (verificáveis pelo QA)

1. Todas as seções continuam **sempre montadas** (clicar na nav não esconde nada; `#cadastro-fiscal` e `#fiscal` resolvem direto por URL: `goto('/empresa#cadastro-fiscal')` posiciona no cartão com título visível).
2. `fiscal-cadastro.spec.ts`, `equipe-empresa.spec.ts`, `navegacao.spec.ts`, `modais.spec.ts`, `lgpd.spec.ts` e `equipe-papeis.spec.ts` passam **sem uma linha editada**; `empresa-redesign.spec.ts` novo verde nos 2 projetos (`--workers=1`).
3. Resumo bate com os cartões (mesma contagem de lojas ativas/pendências fiscais/caixas ativos) e respeita P3 (nenhum texto seu colide com as asserções de página inteira).
4. `FISCAL_ATIVO=false` intocado; nenhum `id` existente renomeado; textos das pendências ainda vêm 1:1 da view; dono edita, equipe só vê.
5. A11y dos itens §8 verificada em 390 px e no computador; `npm run lint`, `npm test`, `npm run test:sql` (não toca banco, mas roda), `npm run build` verdes.

**Fora do escopo desta spec:** qualquer mudança de comportamento fiscal/assinatura (A3, A6, T-056), remanejar campos entre os cartões (a divisão atual já foi aprovada), conversão para abas (descartada em P2 com evidência), redesign de outras telas, Doop, custo.
