# Spec — Modo escuro + passe anti-genérico (identidade, fase 5)

- **Autor:** Designer · 30/12/2026. Designer não implementa; execução Programador, gate QA.
- **Depende de:** `memoria/identidade-visual.md` (fases 1–2: tokens e `ui.tsx`). Sem tokens nos componentes, dark mode é impossível (21 hex hardcoded + `text-white` ×25 travam o tema).
- **Guia vivo:** canvas [`ponto — identidade`](https://doop.design/c/ohD0ZUsPlJ), frames `06 Anatomia — celular (escuro)` + tokens com tema `escuro` + guideline `identidade-ponto`.
- **Ticket sugerido:** T-063 (o Arquiteto registra em `memoria/estado.json`).

## 1. Objetivo

Loja trabalha de manhã e de noite, no balcão e no depósito. O tema atual só existe em claro (`src/index.css:17 color-scheme: light`). Modo escuro: legível à noite, sem “preto com neon de painel hacker”, com a mesma marca (tinta quente + letreiro amarelo). Junto vem um passe anti-genérico na escrita e nos detalhes, para o app parar de parecer interface gerada por IA.

## 2. Mecanismo (Programador)

1. **Fonte da verdade:** `data-tema="claro|escuro"` no `<html>`. CSS define os tokens de cor em `:root[data-tema="claro"]` e `:root[data-tema="escuro"]` (Tailwind v4: mesmos nomes `--color-*`, valores trocados no bloco; componente **não** usa variante `dark:` espalhada — usa token).
2. **Preferência:** `ponto-tema` em `localStorage`, valores `auto|claro|escuro` (default `auto`). `auto` segue `prefers-color-scheme`. Anti-flash: script inline de 3 linhas no `<head>` do `index.html` aplica o atributo antes do primeiro paint (leitura síncrona de `memoria.ler`/`localStorage`, sem esperar o bundle).
3. **Nativo:** `color-scheme: light dark` no CSS por tema (inputs, selects, scrollbars, autofill do navegador). `<meta name="theme-color">` sincronizado via JS no troca-tema (claro `#FAFAF8`, escuro `#171512`); `manifest.webmanifest` mantém `background_color` claro (primeira tela) e ganha `theme_color` só se houver decisão futura — não quebrar PWA.
4. **Toggle (UI):** seção **Aparência** na tela `Mais` (`src/pages/Mais.tsx`), dentro de um `cartao` com `Segmentado` de 3 opções: `Automático` · `Claro` · `Escuro`, `aria-label="Tema da interface"`, itens ≥ 44 px, `aria-current` no ativo (padrão do Segmentado). Reflexo imediato, sem reload. (No desktop, também acessível via Mais; não criar segundo toggle na sidebar.)
5. **Sem persistência server-side** (tema é do aparelho, não da empresa).

## 3. Tokens do tema escuro (valores aprovados, AA calculado)

| Token | Claro | Escuro | Nota (escuro) |
|---|---|---|---|
| `--color-tinta` | `#171717` | `#F2EFE9` | chalk: texto forte **e** fundo do botão primário (inverte junto) |
| `--color-texto` | `#26251F` | `#F2EFE9` | sobre papel 15.9:1 ✓ |
| `--color-texto-2` | `#6B6B66` | `#A8A49B` | 6.7:1 ✓ |
| `--color-texto-3` | `#9A978E` | `#8A867C` | 4.6:1 ✓ placeholder/meta |
| `--color-papel` | `#FFFFFF` | `#201E1A` | cartão; 201E1A ≠ preto puro (halation) |
| `--color-chao` | `#F5F3EE` | `#171512` | fundo; marrom-quase-preto, não azul |
| `--color-borda` | `#E7E4DC` | `#35322C` | divisores |
| `--color-borda-forte` | `#D5D1C6` | `#686251` | contorno de campo: ~3:1 sobre chão (WCAG 1.4.11) |
| `--color-sinal` | `#F4C542` | `#F4C542` | fixo nos dois temas; 11.2:1 sobre papel |
| `--color-sinal-escura` | `#C79A1E` | `#F4C542` | ponto do logo em fundo escuro |
| `--color-marca` | `#16845B` | `#5FCB95` | verde legível 8.3:1, sem neon |
| `--color-marca-escura` | `#12543D` | `#86D9B0` | links/ação |
| `--color-sucesso-fundo` | `#EAF5EF` | `#24382E` | badges |
| `--color-alerta` / `-fundo` | `#B54708` / `#FDF3E0` | `#E8B65C` / `#38301D` | 8.9:1 ✓ |
| `--color-erro` / `-fundo` | `#B42318` / `#FDECEA` | `#F4837C` / `#3A2320` | 6.6:1 ✓ |
| `--color-info` / `-fundo` | `#175CD3` / `#ECF1FC` | `#9CC0F5` / `#22303F` | 8.9:1 ✓ |

Regras do tema:
- **Nunca** preto/branco puros; sombra no escuro = mais opacidade e blur (`0 12px 32px -8px rgba(0,0,0,.55)`), bordas ficam mais visíveis que no claro.
- Scrim do modal: `rgba(10,9,7,.72)` no escuro.
- `text-white`/`bg-white`/`bg-black` somem do código: substituir por `--color-papel`/`--color-tinta` conforme o par (evidências: 37× `bg-white`, 25× `text-white` em `src/**/*.tsx`).
- Badge tonal e anel de foco funcionam nos dois temas (ver `identidade-visual.md §2`).

## 4. Comportamento por componente (escuro)

| Componente | Escuro |
|---|---|
| Botão primário | fundo chalk `#F2EFE9`, texto `--color-papel`; hover 86% tinta + 14% chão |
| Botão perigo | tonal: fundo `--color-erro-fundo`, texto `--color-erro`, ring 42% erro; **sólido vermelho só no confirmar do modal** |
| FAB “Movimentar” (nav celular) | tile `--color-sinal` + ícone tinta (no claro é tile tinta + ícone sinal). O scanner vira a luz acesa do balcão à noite |
| Menu ativo (sidebar) | pill `--color-sinal` + texto `--color-tinta` — igual ao claro, é a marca |
| Segmentado / Chip | track `--color-chao`; knob/chip ativo chalk |
| Kpi | valor 24 px até 360 px de largura; abaixo disso 20 px para `R$ 1.248,90` não quebrar em 2 linhas |
| Aviso offline/assinatura | mesma estrutura, fundos `-fundo` do tema |
| Toast | fundo `--color-papel` + borda + sombra E2; sucesso/erro só mudam o ícone e o anel |
| Impressão/cupom e Excel/PDF | **sempre claros** (CSS `@media print` já força branco; exportações não têm tema) |
| Câmera do leitor | vídeo é escuro por natureza; overlay usa scrim, sem mudar o resto |
| Turnstile (captcha) | widget externo renderiza no tema claro do provedor; envolver em `bg-papel` para não “voar” no escuro — não controlar o tema interno dele |

## 5. Acessibilidade do tema

- Contraste AA (4.5:1 texto, 3:1 ícone/borda de campo) verificado por `getComputedStyle` no e2e (cenários §8), pares da tabela §3.
- Alternância é preferência, não tarefa crítica: sem `aria-live` na troca; o `Segmentado` já expõe `aria-current`.
- Sem transição de cor global (evita flash em máquinas lentas): transição só onde já existe (`transition .15s` nos componentes).
- `prefers-reduced-motion` segue valendo (`index.css:159`).
- Foco visível em ambos os temas: ring `--color-sinal` ≥ 3:1 contra papel dos dois temas ✓.

## 6. Passe anti-genérico (microcopy + detalhes) — mesmo ticket

Auditoria de 30/12 no código atual; itens com evidência `arquivo:linha`:

1. **Exclamação de assistente:** `BoasVindas.tsx:120` “Empresa de exemplo criada. Explore à vontade!” e o toast “Bom trabalho!” do fluxo criar empresa → viram “Empresa de exemplo criada. Os dados são fictícios, pode mexer.” / “Empresa Agro criada.” (frases secas, sem empolgação). **Testes assertam essas strings** (`fluxos-iniciais.test.tsx:215,233`) — atualizar no mesmo commit.
2. **Cupom “Obrigado pela preferência!”** (`pdv-paginas.test.tsx:318,349`): manter no cupom impresso (cortesia de balcão é humana); se aparecer em tela/toast, remover do de tela.
3. **Zero emoji na UI** (a UI hoje não tem; não introduzir) e ícone só lucide (verificado: sem outras libs).
4. **Hex soltos viram token** (D-002 reforçado): `#fff8dd` ×9, `#F3F4F6` ×4, `#6B7280` ×2, `#DC2626`, `#D97706`, `#826a1d`, `#4B5563`, `#FEF9C3`, `#FFFBEB`, `#FEF2F2` — cada um mapeado na tabela de `identidade-visual.md §2`; sem isso o dark não fecha.
5. **Formatação numérica humana:** datas “ter., 30/12”, dinheiro sempre 2 casas + `tabular-nums`, contagens em badge nunca `999+` sem filtro que mostre o restante.
6. **Hierarquia de rótulos:** `Mais opções` → `Mais`; `Abrir o caixa (PDV)` mantém “PDV” só no título do modal (jargão dentro de parênteses é cheiro de dev; na nav do celular “Caixa”).
7. **Estados vazios com saída:** todo `Vazio` tem um botão de ação (padrão já iniciado na Fila NFC-e); proibir “Nada por aqui” sem CTA.
8. **Nada de glassmorphism novo:** blur fica só na nav inferior (já existe) e no backdrop do modal.

## 7. Migração (continuação das fases da identidade)

- **Fase 5 (este ticket):** mecanismo (§2) + tokens escuros (§3) no `ui.tsx`/`index.css`/`Layout.tsx`; sem `dark:` espalhado.
- **Fase 6:** tela `Mais` ganha seção Aparência; `Login`/`BoasVindas` verificados no escuro (primeira impressão também à noite).
- **Fase 7:** microcopy §6 + limpeza de hex + `text-white`/`bg-white`.
- **Fase 8:** telas que ainda faltam da identidade (Painel → Vendas → Produtos/Estoque → Empresa → Serviços/Relatórios/Histórico/Mais) recebem o tema junto (herdam tokens; conferir manualmente KPIs e gráficos de `Relatorios.tsx` que pintam cor inline).
- PDV: entra por último na fase 8 (densidade de caixa não muda de tema em meio a uma venda; respeitar fila offline — o app continua funcional sem rede e sem tema resolvido).

## 8. `.spec.ts` afetados

- **Novo** `e2e/app/tema.spec.ts` (× 2 viewports):
  1. padrão `auto` respeita `prefers-color-scheme: dark` (emulação Playwright `colorScheme`);
  2. escolher “Escuro” em Mais → atributo no `<html>` + persiste após reload (sem flash: primeiro paint já escuro);
  3. contraste AA dos pares críticos no escuro (lido do computed style);
  4. FAB/CAB/topbar usam tokens (nenhum `bg-white`/`text-white` restante nos componentes do tema após fase 7);
  5. impressão do cupom continua clara (teste já cobre conteúdo; acrescentar checagem de `@media print` forçando fundo branco).
- **Atualizar no mesmo commit do microcopy:** `fluxos-iniciais.test.tsx`, `pdv-paginas.test.tsx` (somente strings).
- **Regressão sem edição esperada:** `navegacao`, `modais`, `empresa-redesign`, `lgpd`, `pdv`, `vendas-fila`, `equipe-*` — se algum spec ler classe de cor, trocar só a classe e registrar em `memoria/lista-seletores-t055.md`.

## 9. Critérios de aceite (QA)

- Gates completos do fluxo (lint, `npm test`, `test:sql`, build, `tsc -p e2e`, Playwright CI-like nos 2 viewports) verdes.
- Esquema: nenhuma tela com texto < 4.5:1 nos pares da §3; nenhum `prefers-reduced-motion` violado; alternar tema 20× rápido não pisca nem perde estado.
- Copom/exportações/impressão: inalterados no escuro.
- `git diff` dos `.spec.ts` fora da §8 = vazio (exceto strings do microcopy, com motivo).
- Laudo `memoria/laudo-qa-tema-escuro.md` com screenshots dos 2 temas (Painel, Vendas, Mais, PDV) nos 2 viewports.

## 10. Desvios do T-063 aceitos pelo Design (30/12/2026)

Revisados contra `src/index.css`, `src/lib/tema.ts`, `index.html` e `memoria/historico.md`. Todos aceitos; passam a valer como spec:

- **(a) `--color-sobre-sinal: #171717`** — token fixo nos dois temas para texto/ícone sobre o amarelo. Correto: giz sobre `#F4C542` = 1.4:1 (reprovaria AA); tinta sobre sinal = 11.0:1. Registrado na tabela de tokens de `identidade-visual.md` §3.
- **(b) `.seg-ativo`** (knob giz no escuro, `bg-papel` no claro) — fiel à §4; o assert antigo do claro continua válido.
- **(c) KPI `text-2xl` + `max-[359px]:text-xl`** — aceite; preserva o seletor `span.text-2xl` de `relatorios.spec` e mantém a hierarquia de tamanho.
- **(d) helper `oklchDaCor` em `painel-estoque.spec`** — aceite; só converte a leitura de cor computada, limites e asserções inalterados.
- **(e) toast no escuro papel + borda + sombra E2** — é exatamente o prescrito na §4; o "desvio" é só contra a implementação antiga.
- **(f) modal de pagamento do PDV com `p-2`** — aceite; densidade do caixa em pé vale mais que folga aqui, e o sheet (`rounded-t-camada` + `modal-scrim`) chegou.
- **(g) `min-h-11` na marca da topbar** — correção de a11y achada pelo próprio teste; registrada como obrigação: todo alvo de toque ≥ 44 px, inclusive os que parecem decorativos.
- **(h) Vazios de status positivo ou com ação no cabeçalho sem botão interno** — aceite e alinhado a "uma ação primária por tela". "Tudo em dia" não precisa de CTA; a ação já está no topo.

