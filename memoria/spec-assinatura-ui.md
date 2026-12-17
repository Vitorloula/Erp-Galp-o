# Spec de UI — T-034 (A0): Autosserviço de assinatura na tela `/empresa`

**Item:** T-034 (reaberto) · passo **A0** do plano · **Branch:** `saas`, HEAD `551f63e` · **Fonte de conteúdo:** `memoria/plano-assinatura-cobranca.md` (o plano define conteúdo e regras; esta spec define a forma).
**Entregável:** especificação de UI, estados, textos pt-BR exatos, a11y e `.spec.ts` afetados. **Não implementar em `src/`. Não tocar no Doop.**
**Regras:** `agents/regras_projeto.md` + `agents/openbot/02-designer.md`.

> **Preços:** defaults do seed (`20261008120000_base_multiempresa.sql:68-73`) — Essencial R$ 79,90 · Profissional R$ 149,90 · Rede R$ 299,90 — até o dono confirmar (seção 2 do plano). A UI **lê a tabela `planos`**: mudar preço é só dado, sem código e sem reescrever esta spec.
> **Fases:** A0 descreve a UI final. O botão de pagamento funciona de verdade a partir de A1/A2 (Edge Function + webhook); até lá a interface mostra o estado **"pagamento indisponível"** (seção 4.4), que substitui — sem quebrar — o "fale com o suporte" atual.

---

## Padrão visual (reutilizar, não criar novos)

Componentes de `src/components/ui.tsx`: `.cartao`, `.btn` (`btn-primario` / `btn-secundario` / `btn-fantasma` / `btn-perigo` em `src/index.css:51`), `.campo`, `.rotulo`, `Modal`, `Aviso`, `Nota`, `Carregando`, `Vazio`, `Kpi`, `Segmentado`, `chip`. Ícones: `lucide-react`.
Dados do card vêm do contexto `useAtiva()` — `empresa.status/trial_ate/pago_ate/estado/plano_nome/papel` (`src/lib/tipos.ts:41-46`). Datas com `formatarData` (`src/lib/formato.ts`) e valores com `formatarReais` (`src/pdv/venda.ts`).
Mobile-first (`sm`/`md`/`lg`), **sem rolagem horizontal em 390 px**, alvo de toque ≥ 44 px, safe-area (`pb-seguro`; o `Modal` já aplica), foco visível (`focus-visible` do design system), contraste WCAG AA, ícone nunca sozinho (sempre com rótulo/`aria-label`). Textos e estados existentes **não são alterados**: badges `Em dia` / `Em atraso (carência)` / `Vencida: somente consulta` / `Suspensa` / `Cancelada` (`EmpresaConfig.tsx:17-23`), linhas `Teste grátis até {data}` / `Pago até {data}` / `Conta cortesia, sem mensalidade.` (`:84-92`) e os banners do `Layout.tsx:89-111` (`Assinatura em atraso.` / `Assinatura vencida.` / `Assinatura cancelada.`) — os e2e dependem deles.

---

## 1. Card "Assinatura" (`src/pages/EmpresaConfig.tsx:79-97` — substitui o parágrafo "fale com o suporte")

Mantém o `<section className="cartao p-4">` com `h2` "Assinatura" (ícone `CreditCard`), plano, badge e validade como hoje. Mudanças:

1. **Linha de validade** ganha reforço por estado (mesma frase, `span.text-xs.text-slate-500` abaixo):
   - `ativa` + `status: trial`: `Renova em {formatarData(trial_ate)} — assine para não perder o prazo.`
   - `ativa` + `status: ativa`: `Renova todo dia {dia} de cada mês.` (dia de `pago_ate`)
   - `atrasada`: `Venceu em {data}. Regularize para voltar ao normal.`
   - `somente_leitura` / `suspensa` / `cancelada`: `Somente consulta. Nada foi apagado.`
2. **Botão de ação** (só `papel === 'dono'` e `status !== 'cortesia'`), único por estado, definido pelo helper `acaoAssinatura` (seção 6). Matriz (decisão do estado → rótulo → destino):

| Condição (ordem: `estado` primeiro) | Botão | Destino |
|---|---|---|
| `cortesia` | — (mantém "Conta cortesia, sem mensalidade.") | — |
| `papel !== 'dono'` | — + nota `Somente o dono gerencia a assinatura.` | — |
| `estado` ∈ atrasada / somente_leitura / suspensa / cancelada, `status: trial` | `btn btn-primario` **"Assinar plano"** | modal Planos (seção 2) |
| idem, `status` trial exceto acima | `btn btn-primario` **"Regularizar agora"** | modal Pagamento (seção 4), plano atual |
| `estado: ativa`, `status: trial` | `btn btn-primario` **"Assinar plano"** | modal Planos |
| `estado: ativa`, `status: ativa` | `btn btn-secundario` **"Trocar de plano"** | modal Planos |
| `status: cancelada` (dentro da validade) | `btn btn-primario` **"Reativar assinatura"** | modal Planos |

3. **Link "Ver faturas e 2ª via"** (`btn btn-fantasma text-sm`): visível apenas quando a consulta de cobrança (seção 5) reportar boleto ou cobrança pendente do mês; antes de A1 fica **oculto** (nunca desabilitado — evita beco sem saída).
4. Fim da frase antiga de suporte; ela só reaparece no estado "pagamento indisponível" (seção 4.4). A promessa `Seus dados nunca são apagados por atraso.` continua presente (agora via item 1).

---

## 2. Modal "Escolher seu plano" (novo, `Modal largura="max-w-2xl"`)

- Abre pelo botão da seção 1; fecha por `X`/Esc/fundo (padrão `Modal`).
- Nota fixa abaixo do título: `Cobrança mensal por empresa. Você pode trocar ou cancelar quando quiser.`
- Conteúdo: um `.cartao` por plano público (query `planos where publico order by ordem`, seção 5), `grid grid-cols-1 gap-3 sm:grid-cols-3`; cartão atual com borda `ring-2 ring-marca` **e** chip `Plano atual` (cor nunca é o único sinal):
  - Nome (`Essencial` / `Profissional` / `Rede`), preço `{formatarReais(preco_mensal)}` + `span.text-xs` `/mês`, e as linhas de limite vindas de `formatarLimites` (seção 6) — ex. Essencial: `1 loja`, `3 pessoas`, `até 2.000 produtos`, `2 caixas`; Rede: `10 lojas`, `50 pessoas`, `Produtos ilimitados`, `30 caixas`.
  - Botão do cartão: `Escolher Essencial` / `Mudar para Profissional` (primário) — `Plano atual` desabilita o botão (`aria-disabled`, texto `Este é o seu plano`).
  - **Recursos técnicos (`recursos` jsonb) não são exibidos**: a UI não promete o que o A6 ainda não aplica (achado A-S1 do plano).
- Rodapé: `Manter assinatura`? Não — rodapé tem apenas `Cancelar` (`btn-secundario`) e, quando há assinatura ativa/cancelável, o link discreto `Não quero mais a assinatura` → confirmação da seção 4.5.
- Ao escolher: o modal vira **passo de confirmação** (`Segmentado` não; conteúdo único): título `Confirmar plano`, texto `Essencial — R$ 79,90 por mês. Cobrança mensal por empresa, você pode trocar ou cancelar depois.` + botões `Voltar` (`btn-secundario`) e `Ir para o pagamento` (`btn-primario`) → modal Pagamento com o plano escolhido.

---

## 3. Modal "Ativar assinatura" / "Pagar assinatura" (novo, `Modal largura="max-w-md"`)

Título muda pela intenção (`aria-label` fixo para teste): `Ativar assinatura` (trial/reativação) ou `Pagar assinatura` (regularizar/atrasada).

- Cabeçalho: `Plano {nome} — {formatarReais(preço)} por mês`.
- **Forma de pagamento** — `fieldset` com `legend` `Como você quer pagar?` e 3 cartões-rádio nativos (`input type="radio"` + `label`), um por linha (390 px sem rolagem), ícone `lucide` + título + ajuda:
  - **Pix** (`QrCode`): `Aprovação quase imediata depois do pagamento.`
  - **Boleto** (`Barcode`): `Vence em dias úteis. A liberação pode levar até 2 dias úteis.`
  - **Cartão de crédito** (`CreditCard`): `Abre a página segura de pagamento. Renova todo mês automaticamente.`
- Botão primário `Pagar {valor}` / `Gerar boleto` / `Pagar no cartão` desabilitado até escolher a forma. Nunca há campo de cartão no ERP (tokenização é no Asaas — regra 6 do plano).

---

## 4. Estados do modal Pagamento (todos com texto exato)

1. **Carregando (criando cobrança):** `Carregando texto="Gerando a cobrança…"`. Botão vira `Enviando…` (`disabled`).
2. **Pix — sucesso:** QR `img alt="QR Code Pix para pagar a assinatura"` + `rotulo` `Pix copia e cola` + `input className="campo" readonly` + botão `Copiar código` (`aria-label="Copiar código Pix"`); nota `Aguarde a confirmação — assim que o pagamento cair, a assinatura ativa sozinha.`
3. **Boleto — sucesso:** botão `Abrir boleto` (`btn btn-secundario`, link devolvido pelo Asaas, `target="_blank" rel="noreferrer"`) + copia-e-cola igual ao Pix + nota `Pagamento processado em até 2 dias úteis.`
4. **Cartão — sucesso:** botão `Continuar no pagamento seguro` (`btn btn-primario`, link do Asaas, `_blank`/`noreferrer`) + nota `O {NOME_SISTEMA} não vê nem guarda o número do seu cartão.`
5. **Aguardando confirmação:** `role="status"` com `Estamos conferindo o pagamento…` + botão `Verificar agora` (`btn btn-fantasma`, reconsulta a API — nunca só o webhook, regra 2 do plano). Confirmação: `toast.sucesso('Pagamento confirmado. Assinatura ativa.')` + `recarregar()` (banner do Layout some, badge vira `Em dia`).
6. **Erro de rede/servidor:** `Aviso tom="erro"` com mensagem do servidor + botão `Tentar novamente`; o foco vai ao aviso.
7. **Pagamento indisponível (stub `cobranca.ts` → `nao_configurado`, e qualquer falha de configuração):** `Aviso tom="info"`: `O pagamento online ainda não está disponível nesta conta. Para assinar, trocar de plano ou pedir a segunda via, fale com o suporte do piloto. Seus dados nunca são apagados por atraso.` — é o único lugar onde "suporte" sobrevive.
8. **2ª via (linha própria dentro do estado boleto):** com boleto vencido/pendente: botão `Gerar 2ª via do boleto` → o ERP **reconsulta o link no Asaas** (regra 4 do plano), nunca gera boleto próprio. Texto: `Boleto vencido em {formatarData}. Gere uma 2ª via atualizada.`

### 4.5 Confirmação de cancelamento (modal `Cancelar assinatura`)

Abrido por `Não quero mais a assinatura`. Corpo: `Sua assinatura continua ativa até {formatarData(pago_ate)}.` + nota `Depois disso o sistema fica somente para consulta: nada é apagado. Você recupera tudo assinando de novo.` Rodapé: `Manter assinatura` (`btn-secundario`) + `Cancelar assinatura` (`btn-perigo`). Sucesso: `toast.sucesso('Assinatura cancelada.')`; o card passa a mostrar badge `Cancelada` + CTA `Reativar assinatura`.

---

## 5. Camada de dados (contexto para a UI; implementação em A1/A3, não aqui)

- `empresas.listarPlanos()`: `select id, nome, preco_mensal, limites from public.planos where publico order by ordem` — RLS já permite (`planos_leitura`, base:798). Sem novos componentes para isso.
- Ações de cobrança: chamada à Edge Function `cobranca-asaas` (A1) com `acao: 'criar' | 'status' | 'reconsultar_2a_via' | 'cancelar'`; o usuário **nunca** edita assinatura/estado financeiro direto (regra 5 do plano — prova SQL negativa a cargo de A1).
- Estado do card vem de `useAtiva()`; nada novo é necessário enquanto a function não existe (stub devolve `nao_configurado`).

---

## 6. Helper puro `src/lib/assinatura.ts` (define o que a UI mostra)

- `formatarLimites(limites)` → `string[]` nas 4 linhas exatas: `{n} loja(s)` · `{n} pessoas` · `até {n} produtos` ou `Produtos ilimitados` (chave ausente) · `{n} caixa(s)` (números via `Intl` pt-BR).
- `acaoAssinatura({ papel, status, estado })` → `{ rotulo, destino } | null` seguindo a matriz da seção 1 (fonte única do botão, para UI e teste).
- `textoValidade({ status, estado, trial_ate, pago_ate })` → linha extra da seção 1 ou `''`.

**Teste puro obrigatório** (Regra 6 do projeto): `src/lib/assinatura.test.ts` — trial ativa (CTA `Assinar plano`); atrasada não-trial (`Regularizar agora`); somente_leitura (`Regularizar agora`); cortesia e não-dono → `null`; cancelada dentro da validade (`Reativar assinatura`); `formatarLimites` com produto ausente → `Produtos ilimitados`; formatação pt-BR de preço/quantidade.

---

## 7. A11y

- `Modal` existente já dá `role="dialog"`, `aria-modal`, `aria-labelledby`, armadilha de foco, Esc e retorno de foco — reaproveitar sem reimplementar.
- Radios de pagamento: `fieldset`/`legend` nativos; seleção também por teclado/arrows; cartão do plano é conteúdo, não botão-ícone.
- `role="status"` na área de "Estamos conferindo o pagamento…" e no resultado da 2ª via (leitor anuncia sem mover o foco).
- Badge de estado continua com texto + cor (nunca só cor); `Plano atual` com chip textual.
- `aria-label` em todo botão de ícone (`Fechar` já vem do `Modal`); QR com `alt` descritivo; copia-e-cola tem `rotulo` visível (`Pix copia e cola` / `Código do boleto`).
- Links externos (`Abrir boleto`, `Continuar no pagamento seguro`) abrem em aba nova com texto visível (sem "clique aqui").
- Foco visível herdado de `.btn`/`.campo`; alvo ≥ 44 px; 390 px sem rolagem horizontal (`grid-cols-1`); `pb-seguro` já aplicado pelo rodapé do `Modal`; sem emoji; contraste AA (paleta slate/emerald existente).
- Erro: `Aviso tom="erro"` no topo do conteúdo do modal + foco no aviso; texto do botão vira estado (`Enviando…` + `disabled`), nunca só spinner.

---

## 8. `.spec.ts` afetados

**Novo:** `e2e/app/assinatura.spec.ts` (6 cenários):
1. Trial no `/empresa`: card mostra `Teste grátis (14 dias)` + `Em dia` + botão `Assinar plano`; clique abre `Escolher seu plano` com `Essencial`, `R$ 79,90`, `Profissional`, `Rede` (lidos do seed).
2. Escolher plano → passo `Confirmar plano` → `Ir para o pagamento` → modal com `Pix`, `Boleto`, `Cartão de crédito`; com cobrança desligada aparece exatamente `O pagamento online ainda não está disponível nesta conta.`
3. Não-dono (caixa/operador via convite): nenhum botão de assinatura; nota `Somente o dono gerencia a assinatura.`
4. `servidor.sql` atrasa `trial_ate` (padrão `e2e/acesso/equipe-papeis.spec.ts:130`): badge `Em atraso (carência)` + botão `Regularizar agora` + linha `Venceu em …`.
5. Dono cancela (`Trocar de plano` → `Não quero mais a assinatura` → `Cancelar assinatura` no rodapé): toast `Assinatura cancelada.` + badge `Cancelada` + CTA `Reativar assinatura`.
6. Celular 390 px: `semRolagemHorizontal(page)` nos dois modais abertos (cenários 1 e 2) + alvos de toque nos radios.

**Regressão (Regra 1 do E2E):**
- `e2e/app/equipe-empresa.spec.ts:38-61`: manter as asserções `Teste grátis (14 dias)` e `Em dia` (textos não mudam) e **acrescentar** `getByRole('button', { name: 'Assinar plano' })`.
- `e2e/acesso/equipe-papeis.spec.ts:130-149`: banners do Layout não mudam — rodar sem edição.
- `e2e/app/navegacao.spec.ts`: `semRolagemHorizontal` no `/empresa` com o novo card.
- `e2e/app/modais.spec.ts`: nenhum novo caso aqui — o foco/Escape dos modais novos já é coberto pelo padrão `Modal` e pelo cenário 6 de `assinatura.spec.ts`.

**Unidade (vitest):** `src/lib/assinatura.test.ts` (novo, seção 6); `src/pages/equipe-empresa.test.tsx` — atualizar o caso `:279` (atrasada) para a matriz nova e adicionar CTA por estado + não-dono.

---

## 9. Critérios de aceitação (QA)

1. `/empresa` não contém mais a frase `fale com o suporte` fora do estado "pagamento indisponível" (seção 4.4); o CTA do card corresponde exatamente à matriz da seção 1 para `trial/ativa/atrasada/somente_leitura/cancelada/cortesia/não-dono` (`assinatura.spec.ts` c1–c5).
2. Modal de planos mostra os 3 planos públicos com preços do seed formatados `R$ 79,90/mês` etc., e linhas de limite exatamente como `formatarLimites` (mudança de preço no seed reflete na UI sem tocar em código) (c1).
3. Fluxo de pagamento exibe os estados loading → forma → resultado/indisponível com os textos exatos; cartão nunca tem campo no ERP (c2).
4. A11y: navegação por teclado nos radios e nos modais, `role="status"` no acompanhamento, QR com `alt` (c2, c6).
5. 390 px sem rolagem horizontal, toque ≥ 44 px (c6); `npm run lint`, `npm test` e `npm run test:sql` verdes; `equipe-empresa.spec.ts`, `equipe-papeis.spec.ts` e `navegacao.spec.ts` sem regressão.

**Fora do escopo desta spec:** aplicação dos `limites` dos planos (A6), Edge Function/webhook/reconciliação (A1–A5), chave de produção e confirmação de preços (A7), cobrança por loja (a assinatura é por empresa), tela de super admin (`AdminEmpresa.tsx`, já existe), emissão fiscal (T-048), frames no Doop.
