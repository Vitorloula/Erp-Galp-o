# Identidade visual — ponto (ERP Galpão)

- **Status:** aprovada para implementação (Designer, 30/12/2026). Designer não implementa; execução em fases pelo Programador, gates pelo QA.
- **Modo escuro + passe anti-genérico:** spec própria em [`memoria/spec-modo-escuro.md`](spec-modo-escuro.md) (fases 5–8, tokens `escuro` com contraste AA calculado).
- **Guia no Doop:** canvas [`ponto — identidade (ERP Galpão)`](https://doop.design/c/ohD0ZUsPlJ) — frames `01 Marca`, `02 Cores e tipografia`, `03 Componentes`, `04 Anatomia — celular`, `05 Anatomia — desktop`, `06 Anatomia — celular (escuro)`; tokens do canvas = tokens abaixo (+ tema `escuro`); guideline `identidade-ponto` gravada no canvas.
- **Arquivos da marca:** `docs/marca/` (`icone.svg`, `icone-inverso.svg`, `icone-mono.svg`, `logotipo-horizontal.svg`, `logotipo-horizontal-claro.svg`, `preview.html`).

## 0. Resumo das decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Mood | **Sinalização de galpão** (papel kraft, tinta de carimbo, letreiro amarelo) | O app roda em loja física, no celular; aproveita o amarelo letreiro já definido como marca e sai do “template Tailwind” |
| Neutros | Quentes (`#F5F3EE`, `#E7E4DC`, tinta `#171717`) no lugar do slate | 794 usos de `slate-*` em `src/**/*.tsx` são a principal causa do “cara que não tem design” |
| Símbolo | Tile amarelo + **anel + quadrado arredondado** (a caixa) | Evolução do anel+ponto atual; anel = giro de estoque, quadrado = caixa no balcão; legível a 16 px |
| Logotipo | `ponto.` minúsculo, Inter 800, tracking −4,5%, ponto final amarelo | O nome é o símbolo; fácil de manter em HTML (`Marca` já renderiza texto) |
| Amarelo | Só em 3 funções: marca, item ativo do menu, anel de foco (regra 60/30/10) | Amarelo em tudo = aviso de obra |
| Verde `#16845B` | Apenas sucesso/semântica | Verde institucional competiria com a marca |

## 1. Marca e logo

1. Símbolo (viewBox 64): `rect 64 rx 16 #F4C542`; `circle r 15.5 stroke #171717 stroke-width 5`; `rect 13×13 x25.5 y25.5 rx 4.5 #171717`. Versões: positiva, negativa (tile `#171717`, anel/box `#F4C542`), monocromática (currentColor, sem tile).
2. Logotipo horizontal: símbolo 64 + `ponto.` (Inter 800, 46 px, tracking −1.8) + tagline `gestão de loja` (14/600, `--color-texto-2`). Sobre claro: texto tinta, ponto `#C79A1E`. Sobre tinta: texto branco, ponto `#F4C542`.
3. Uso: respiro mínimo ¼ do tile; tamanho mínimo 24 px (UI) / 16 px (favicon); nunca gradiente, sombra, rotação, deformação, amarelo como texto legível, verde no símbolo, foto/texto dentro do tile.
4. Implementação (Programador, fase 4): copiar `docs/marca/icone.svg` → `public/icone.svg` e `docs/marca/icone-inverso.svg` → `public/icone-inverso.svg` (este último para `manifest.webmanifest` se um dia houver tema escuro). O componente `Marca` (`src/components/Layout.tsx:76`) mantém texto em HTML: renderizar o ponto final com `text-sinal-escura`/`text-sinal`; **não alterar `NOME_SISTEMA`, `alt` nem `aria-label`** (e2e leem esses textos).

## 2. Cores (tokens Tailwind v4 em `src/index.css` `@theme`)

| Token | Valor | Papel | Contraste sobre papel |
|---|---|---|---|
| `--color-tinta` | `#171717` | Texto forte, botão primário, tile negativo | 16.9:1 ✓ |
| `--color-texto` | `#26251F` | Corpo | 13.7:1 ✓ |
| `--color-texto-2` | `#6B6B66` | Secundário, ajuda | 5.3:1 ✓ AA |
| `--color-texto-3` | `#9A978E` | Placeholder/meta (nunca essencial) | — |
| `--color-papel` | `#FFFFFF` | Cartões, campos, barras | — |
| `--color-chao` | `#F5F3EE` | Fundo de página (substitui `bg-white` do html) | — |
| `--color-borda` | `#E7E4DC` | Bordas/divisores (substitui `slate-200`) | — |
| `--color-borda-forte` | `#D5D1C6` | Tracks, hover de borda | — |
| `--color-sinal` | `#F4C542` | Marca, menu ativo, anel de foco | decorativo |
| `--color-sinal-escura` | `#C79A1E` | Detalhe amarelo pequeno sobre claro | — |
| `--color-sobre-sinal` | `#171717` | Texto/ícone sobre o amarelo (pill ativa, FAB). Fixo nos dois temas: no escuro o `--color-tinta` vira giz e giz sobre `#F4C542` dá 1.4:1, reprovaria AA. Giz #F2EFE9 sobre tinta #171717 = 15.9:1 ✓ | 11.0:1 ✓ |
| `--color-marca` / `-escura` | `#16845B` / `#12543D` | Sucesso; texto verde 7.2:1 ✓ | ✓ |
| `--color-sucesso-fundo` | `#EAF5EF` | Fundo badge/chip sucesso | — |
| `--color-alerta` / `-fundo` | `#B54708` / `#FDF3E0` | Vencendo, repor, pendência | 5.4:1 ✓ |
| `--color-erro` / `-fundo` | `#B42318` / `#FDECEA` | Erro, vencido, zerado; botão perigo sólido `#C0362C` | 6.0:1 ✓ |
| `--color-info` / `-fundo` | `#175CD3` / `#ECF1FC` | Informativo | 6.3:1 ✓ |

Raio: `--radius-botao 10px` · `--radius-cartao 14px` · `--radius-camada 20px` · pill `9999px`. Sombra: E0 sem sombra (borda); E1 cartões `0 1px 2px rgba(23,23,23,.06)`; E2 modais/popovers `0 12px 32px -8px rgba(23,23,23,.25)`.

**Mapa de migração (substituição 1:1 nos componentes; telas vêm depois):**

| Hoje | Vai para |
|---|---|
| `text-slate-900` / `slate-800` | `text-tinta` (títulos) · `text-texto` (corpo) |
| `text-slate-700` / `slate-600` / `slate-500` | `text-texto` (rotação) · `text-texto-2` |
| `text-slate-400` / placeholder | `text-texto-3` |
| `border-slate-200` / `slate-100` | `border-borda` |
| `bg-slate-50` / `bg-superficie` | `bg-chao` (pista de Segmentado, rodapé de seção) · `bg-papel` |
| `bg-slate-100` (ícone tonal) | `bg-chao` + `text-texto-2` |
| `bg-white` na página (`html`) | `bg-chao`; cartões ficam `bg-papel` |
| `bg-violet-100 text-violet-800` (AJUSTE/CORRECAO, `ui.tsx:122-125`) | `bg-info-fundo text-info` |
| `bg-sky-100 text-sky-800` (VENDA/TRANSF) | `bg-info-fundo text-info` |
| `bg-[#F3F4F6] text-[#4B5563]` (SAÍDA, `ui.tsx:121`) | `bg-chao text-texto-2` |
| `bg-[#fff8dd] text-[#826a1d]` (Kpi amarelo, `ui.tsx:297`) | `bg-alerta-fundo text-alerta` |
| `rounded-[9px]` (`index.css:41,61,71`; `Layout.tsx:79,186,228,244`) | `rounded-botao` (`rounded-[10px]` via token) |

## 3. Tipografia

Face única Inter (400/500/600/700; 800 só no logotipo). Escala: título de página 22/700/−0.02em · número KPI 24/700 tabular · seção 13/600 · corpo 14/1.55 · aux 11 · rótulo 10/600/+0.08em MAIÚSCULAS. Dinheiro, códigos, datas e contadores sempre `tabular-nums`. Sentença case pt-BR (“Vendas e caixa”), sem itálico em UI.

## 4. Componentes (regras por componente — `src/components/ui.tsx`)

| Componente | Regra nova (forma) | Reuso |
|---|---|---|
| `.btn` | `min-h-[44px]`, raio 10, gap 8, ícone 18 px; primário tinta; secundário `bg-papel border-borda text-texto` hover `border-borda-forte`; perigo `#C0362C`; fantasma inline; focus `ring-3 sinal offset-2` | todos (`index.css:40-59`) |
| `.campo` | h-44, borda `--borda`, foco borda tinta + ring `sinal/40`; rótulo 13/600 `--texto`; ajuda 12 `--texto-2`; erro 12 `--erro` + ícone; desabilitado `bg-chao text-texto-3` | formulários (`index.css:60-63`) |
| `Kpi` | raio cartao 14; rótulo 12 `--texto-2`; valor 24/700 tabular `--tinta`; ícone 28 raio 8 tonal; hover = **só** elevação E1 (sem `translate`) | `ui.tsx:277` |
| `Secao` | header: ícone 32 `bg-chao text-texto-2` + título 13/600 + descr 11 + ação link `--marca-escura`; corpo p-16; rodapé `bg-chao`; divisores `--borda` | `ui.tsx:372` |
| Badges (Situacao/Reposicao/Tipo) | pill, ícone+texto 12/600, fundo semântico novo; retirar violet/sky/arbitrary hex | `ui.tsx:53-139` |
| `Chip` | h-44, ativo tinta, inativo papel; contagem pill `tabular-nums` | `index.css:70-78` |
| `Segmentado` | track `bg-chao border-borda` raio 12, knob `bg-papel` sombra E1, item 40–44 h | `ui.tsx:315` |
| `Modal` | celular: sheet inferior raio topo 20 + safe-area; desktop: janela raio 20; backdrop `tinta/50` + blur; rodapé fixo, perigo por último; Esc devolve foco | `ui.tsx:150` |
| `Vazio` / `Carregando` | ícone 48 raio cartao `bg-chao text-texto-3`; título 14/600; frase 12; ação primária quando existir | `ui.tsx:31-51` |
| `Cabecalho` | título 22/700; contexto 12 `--texto-2` (data, caixa, filtros ativos) **sempre que a tela mostrar lista de itens** | `ui.tsx:356` |
| Layout | sidebar `bg-papel` + borda direita (chão atrás); ativo = pill `bg-sinal text-tinta 700`; PDV button tinta com ícone `text-sinal`; nav inferior: ativo = ícone+rotulo tinta + barra 18×3 `--sinal` sob o rótulo | `Layout.tsx:174-372` |
| Listas | linhas 56 px dentro de **um** cartão com `divide-y divide-borda`; nunca um `.cartao` por linha | Vendas, Histórico, Divergências |

## 5. Anatomia de tela (separação de conteúdo)

1. **Ordem fixa:** `Cabecalho` (título + contexto + ações) → tira de resumo (≤ 3 chips ou KPIs) → grupos `Secao`. Nenhum título solto fora de cartão.
2. **Ritmo:** gap 16 px mobile / 24 px desktop entre grupos; dentro do cartão o espaço é denso (linhas 56–64 px).
3. **Uma ação primária por tela**; exportar/filtrar ficam secundárias no cabeçalho.
4. **Filtros:** uma única faixa rolável (`rolagem-x`) abaixo do cabeçalho; nada de form de filtro empilhado.
5. **Estados dentro do grupo:** `Carregando`/`Vazio`/erro ocupam o corpo da seção, com “Tentar de novo” e CTA no primeiro uso.
6. **Desktop:** grid 12 col (conteúdo até 1600 px já no `Layout`); formulário limitado a ~640 px; tabela full width. **Celular:** 390 px sem rolagem horizontal; nav inferior fixa com FAB central (já existe).
7. **Aviso do topo** (offline/erro/assinatura): manter `Aviso` acima do conteúdo, mas com raio cartao e ícone 18 — nunca dois avisos empilhados (mostra o mais grave, os outros atrás de “Ver detalhes”).

## 6. Acessibilidade (inegociável)

- Alvo de toque ≥ 44×44 px (`.btn`, `.campo`, `Chip`, abas do `Segmentado`, fechar do modal, itens da nav).
- Foco visível: ring 3 px `--sinal` + offset; em fundo tinta, manter ring sinal (contraste 3:1 ✓).
- Cor nunca é o único canal: badge = ícone + texto (padrão atual, manter); linha vencida mantém borda interna (`inset 4px`) **mais** badge.
- Contraste AA dos pares novos: texto 13.7:1, texto-2 5.3:1, alerta 5.4:1, erro 6.0:1, verde escuro 7.2:1.
- `aria-label`, `aria-current`, `role=dialog` e `aria-live` **inalterados** (e2e dependem — ver trava §9).

## 7. Movimento

Durações 150 ms (hover/foco), 220 ms (modal), 280 ms (entrada de página); easing `cubic-bezier(.16,1,.3,1)`. Remover `hover:-translate-y-0.5` do `Kpi` (treme em tela de loja) e manter só a sombra. `prefers-reduced-motion` desliga tudo (já previsto em `index.css:159`).

## 8. Migração em fases (Programador)

1. **Tokens** — `src/index.css`: novo bloco `@theme` (manter `--color-marca*`, `--color-ponto`, `--color-letreiro` como aliases aos novos para não quebrar nada de uma vez). Sem mudança visual além do chão.
2. **`ui.tsx` + `index.css`** — componentes §4 (botão 44, raio, chips, segmentado, KPI, Secao, badges por token, modal sheet).
3. **Layout** — sidebar/chão, ativo amarelo, `Marca` com ponto amarelo, nav inferior com barra de ativo.
4. **Marca** — arquivos `docs/marca/*` para `public/` + `index.html`/manifest (nomes/alt inalterados).
5. **Telas por prioridade** — `Painel` → `Vendas` → `Produtos`/`Estoque` → `Empresa` (T-060 já agrupa; só re-tokenizar) → `Serviços`, `Relatorios`, `Histórico`, `Mais` → `Login`/`BoasVindas` (primeira impressão) → PDV (só tokens; densidade do caixa não muda) → `admin/`.
6. **Modo escuro** — fases 5–8 de `memoria/spec-modo-escuro.md` (mecanismo `data-tema`, seção Aparência no Mais, microcopy anti-genérico).
7. Cada fase com gates completos; **proibido** mexer em strings, `data-testid`, ids de âncora, `aria-label` e ordem de DOM que os specs usam.

## 9. Specs `.spec.ts` afetados

- **Novo** `e2e/app/identidade.spec.ts` (5 cenários × 2 viewports): alvos de toque ≥ 44 px em Vendas/Produtos/Painel; sem rolagem horizontal a 390 px nas 6 telas principais; anel de foco visível ao tabular (PDV → Empresa); `logo` renderiza com novo `icone.svg` (filtro `img[src="/icone.svg"]` em `Marca` — não trocar o src sem atualizar este spec); pares de contraste dos tokens via CSS computed.
- **Regressão esperada sem edição:** `navegacao.spec.ts`, `modais.spec.ts`, `empresa-redesign.spec.ts` (classe `bg-white/95` da nav sticky — se o spec ler classe, atualizar só a classe e registrar em `memoria/lista-seletores-t055.md`), `pdv.spec.ts`, `vendas-fila.spec.ts`, `fiscal-cadastro.spec.ts`, `equipe-papeis.spec.ts`, `lgpd.spec.ts`.
- **Critério de aceite (QA):** suites de texto/ids idênticas antes e depois (`git diff` vazio nos `.spec.ts`, exceto os listados acima com motivo); `identidade.spec.ts` verde; contraste e 44 px verificados no build; screenshots das 6 telas anexados ao laudo.

## 10. Dívida de design registrada no backlog

Itens `D-001`–`D-010` adicionados em `memoria/backlog-features.md` (seção “Dívida de design”), cada um com evidência `arquivo:linha`.

## 11. Modo escuro (resumo)

Mesmos tokens, valores por tema (`:root[data-tema=escuro]`); tinta ⇄ chalk; nunca preto/branco puros; amarelo fixo; bordas e sombras reforçadas; `color-scheme`, `meta theme-color` e anti-flash no `<head>`; toggle Automático/Claro/Escuro em Mais → Aparência; impressão e exportações sempre claras; FAB do scanner vira tile amarelo no escuro. Tabela completa de valores e cenários e2e: `memoria/spec-modo-escuro.md` §3–§5.

## 12. Voz e microcopy (anti-genérico)

Frases secas de balcão, sem exclamação de assistente; erro = fato + próxima ação; botão = verbo + objeto; zero emoji; lucide único; números pt-BR tabulares; estado vazio sempre com CTA; sem glassmorphism novo. Auditoria com evidências `arquivo:linha` e testes a atualizar no mesmo commit: `memoria/spec-modo-escuro.md` §6.
