# Spec de UI — T-037 (issue #24): Ajuda/SAC — tela Ajuda no app, página pública /ajuda.html e link no primeiro acesso

**Item:** T-037 · **Ciclo:** autossuficiência do cliente (`memoria/plano-autossuficiencia-cliente.md`, 3/3 — independente, entregue junto mas implementável em paralelo) · **Escopo base:** definido no backlog/issue #24 pelo Arquiteto.
**Entregável:** spec da central de ajuda (app + público) com FAQ ancorada nos docs reais e bloco de contato com placeholders. **Não implementar; sem commit; sem Doop.**
**Fontes da FAQ (verificadas hoje):** `PILOTO.md` (§4 rotina, §5 offline/sincronização, §8 backup/restauração, §9 incidentes), `MANUAL_TESTE.md` (§4 sincronização, §5 importação, §6 inventário por lote, §7 LGPD), `DOCUMENTACAO_ERP.md` (§3 funcionalidades, §5 colunas da importação, §6 operação/suporte, §9 limitações). **Nenhum contato inventado** — dados reais são pendência do dono.

---

## 1. Decisões de forma

| Decisão | Justificativa |
|---|---|
| **Nova rota `/ajuda` no app** (`src/pages/Ajuda.tsx`, dentro do `<Route element={<Layout />}>` de `App.tsx:75-98`, antes do `*`) + **item `Ajuda` na lista de módulos do `Mais.tsx`** (antes de `Empresa`, `icone={CircleHelp}`, texto `Problemas comuns resolvidos passo a passo e contato do suporte`) | Padrão dos demais módulos (`Item` do `Mais.tsx:14`); rota fica atrás de login (o FAQ cita telas internas). |
| **Página pública `public/ajuda.html`** estática, mesma caixa de estilo do `privacidade.html` (mesmo `<style>` :root/CSS, `lang="pt-BR"`, sem JS) | O briefing pede o padrão das páginas existentes; versão pública serve a quem ainda não tem conta (dono indica para o piloto). |
| **FAQ em acordeão nativo `<details>/<summary>`** | Teclado/leitor grátis, zero componente novo, funciona no HTML público sem script. |
| **Contato do suporte vive em `src/lib/contato.ts`** com strings vazias até o dono enviar; a UI nunca mostra botão de contato sem dado real | Regra: nada inventado; trocar placeholder é 1 linha de dado, sem redesign. |
| **Link no primeiro acesso** | Botão `btn-fantasma w-full` abaixo dos cards de ação do `BoasVindas.tsx` (fluxo externo `:136-145`), texto `Precisa de ajuda? Ver a central de ajuda` → `/ajuda.html` (`target="_blank" rel="noreferrer"`). |

## 2. Tela `/ajuda` (app)

Estrutura `max-w-xl space-y-5` + `Cabecalho titulo="Ajuda" subtitulo="Primeiro o guia rápido; se não resolver, fale com o suporte."`:

1. **Cartão "Problemas comuns"** (`section.cartao overflow-hidden`, `divide-y`): 7 itens `<details className="px-4 py-1">` com `<summary className="min-h-[44px] flex items-center gap-2 text-sm font-semibold text-tinta">` (ícone `lucide` por tema + pergunta). Perguntas e respostas **exatas** (conteúdo derivado dos docs citados, em linguagem simples):
   - `Aparelhos mostrando coisas diferentes (sincronização)` → 1) confirme que os dois estão na **mesma empresa e loja** (troca no topo/menu); 2) puxe a tela para atualizar ou recarregue a página; 3) confira a internet nos dois aparelhos. Venda feita sem internet no caixa entra na fila e **sobe sozinha** quando a conexão volta (PILOTO §5).
   - `Uma venda ou nota ficou pendente com erro na fila` → 1) abra **Conferência fiscal** (ou a fila de NFC-e) e **leia o motivo** escrito na linha; 2) falta dado do produto/loja → corrija no cadastro (links `/produtos`, `/empresa#cadastro-fiscal`); 3) use `Reemitir` quando o botão existir; 4) continuando, chame o suporte abaixo — **nenhuma venda se perde**.
   - `Como cadastrar todos os produtos de uma vez (importação)` → 1) em **Produtos → Importar**, baixe o modelo; 2) preencha nome, unidade e preço (as colunas aceitas estão na ajuda da própria tela); 3) corrija as linhas que aparecerem com erro — o restante entra normalmente (MANUAL §5).
   - `Convidar a equipe e definir o que cada um pode fazer` → 1) **Equipe → Convidar pessoa**; 2) escolha o papel (caixa, gerente…) e gere o **link do convite** (dá para mandar direto pelo WhatsApp); 3) quem abrir o link entra na empresa. Só o dono gerencia papéis (equipe-papeis).
   - `Controlar lote e validade` → 1) marque **Controlar lote e validade** no cadastro do produto; 2) registre a entrada com número de lote e validade (**Movimentar → Entrada**); 3) a baixa segue o lote que vence primeiro; os alertas aparecem no painel e em **Repor** (DOCUMENTACAO §3).
   - `A internet caiu no caixa` → o PDV **continua vendendo sem internet**; as vendas ficam marcadas e sincronizam sozinhas quando voltar; confira em **Divergências** o que precisa de sua atenção antes do fechamento (PILOTO §5/§6).
   - `Backup dos dados e restauração` → 1) cópia dos dados: **Empresa → Baixar dados (JSON)** (inclui catálogo, estoque, vendas — guarde com cuidado, tem dados pessoais, LGPD §7); 2) restauração completa é feita pelo fornecedor do sistema (procedure do piloto, PILOTO §8) — chame o suporte.
2. **Cartão "Falar com o suporte"**: `h2` + corpo (§4).
3. **Cartão links públicos**: `Central de ajuda (para mandar para a equipe)` → `/ajuda.html` (mesmo formato dos links de privacidade/termos), + os dois existentes (`Política de Privacidade`, `Termos de Uso`)? — **NÃO**: os links de política/termos já estão no `Mais.tsx:92-95`; aqui só o link da versão pública (botões `btn-fantasma text-sm`).

## 3. Página pública `public/ajuda.html`

- Mesmo `<!doctype>`/`<style>` do `privacidade.html` (cores `--verde/--texto/--suave`, `.caixa`, `.voltar`, `footer`), `title` `Central de Ajuda — ERP Galpão`, `meta robots index,follow`.
- Conteúdo: `<h1>Central de Ajuda</h1>` + versão/data (`Atualizada em DD/MM/AAAA.`) + intro 1 parágrafo (`O que fazer quando algo trava no caixa, no estoque ou na nota. Se não resolver aqui, fale com o suporte.`) + as **mesmas 7 perguntas** em `<h2>` + passos `<ol>` (texto igual ao §2, removendo os links internos do app e trocando por "na tela ... do sistema") + **seção `Falar com o suporte`** (§4) + footer com links relativos `privacidade.html` / `termos.html` e `<a class="voltar" href="/">← Voltar ao sistema</a>` no topo.
- Sem JavaScript, sem imagem externa; acordeão também funciona (`<details>` nativo abre fecha sem JS).

## 4. Bloco de contato (app + pública) — placeholders marcados

`src/lib/contato.ts`:
```ts
// Dados reais: pendencia do dono (issue #24). NUNCA inventar contato.
export const SUPORTE = {
  whatsapp: '', // digitos com DDD quando o dono enviar, ex.: '71999999999'
  email: '',    // ex.: 'suporte@dominio.com'
}
```
- **Com campos vazios (estado de hoje):** `Aviso tom="info"` com o texto exato: `O contato do suporte do piloto ainda não foi cadastrado pelo dono. Enquanto isso, use o canal de suporte descrito na Política de Privacidade.` + **nenhum** link `wa.me`/`mailto` no DOM (nada de número fantasma). No `ajuda.html`, o mesmo parágrafo em `<p class="aviso">` adaptado (página pública cita a própria política) + comentário HTML `<!-- DONO: substituir placeholders antes de publicar -->`.
- **Com campos preenchidos:** `Falar no WhatsApp` (`btn btn-primario`, href `https://wa.me/<digits>?text=...` contextual `Preciso de ajuda com o ERP Galpão`, `target="_blank" rel="noreferrer"` + ícone `MessageCircle`) e `Enviar e-mail` (`btn-secundario`, `mailto:` + ícone `Mail`). Ambos com o valor visível no rótulo secundário (`text-xs text-texto-2` mostrando o número/e-mail reais para conferência visual).
- Trocar placeholder → dado: **uma edição**, sem tocar em telas.

## 5. Estados e acessibilidade

- **App:** página estática (sem fetch) → sem loading/erro próprios; se a rota for acessada direto, renderiza igual (não depende de `pode` — conteúdo igual para todos os papéis; é material de ajuda). Contato: dois estados (§4). `ajuda.html`: mesma regra dos dois textos.
- **A11y:** `<summary>` tem foco visível padrão do browser + `cursor-pointer`; perguntas começam com o problema ("Aparelhos mostrando…"), não com jargão; links externos com texto descritivo (sem "clique aqui"), `rel="noreferrer"`; contraste AA herdado das classes `text-tinta/text-texto-2` e do CSS público (`#0f172a/#475569` sobre branco, já usados na política — verificado nos laudos de a11y da P2-UI); alvos ≥ 44 px (`min-h-[44px]` nos summaries e botões).
- **Mobile 390 px:** `max-w-xl` centraliza; `<ol>` com `pl-5`; nada de linha com mais de 2 botões inline (`flex-wrap`); link `wa.me` abre app do WhatsApp naturalmente. Teste `semRolagemHorizontal` no cenário 390 do e2e.

## 6. Arquivos tocados (confirmação do plano)

`public/ajuda.html` (novo) · `src/pages/Ajuda.tsx` (novo) · `src/lib/contato.ts` (novo) · `src/App.tsx` (rota `/ajuda` + import) · `src/pages/Mais.tsx` (novo `<Item>` antes de `Empresa`) · `src/pages/BoasVindas.tsx` (link `Central de Ajuda` no fluxo externo `:136-145`, abaixo dos cards e acima do `Sair`). Nenhum teste atual toca esses textos — asserções novas cobrem a presença (abaixo).

## 7. `.spec.ts` / testes afetados

- **Novo:** `e2e/app/ajuda.spec.ts`: 1) `/mais` → item `Ajuda` → `/ajuda` com `heading 'Ajuda'` e as 7 `<summary>` (contar via `toHaveCount(7)` — Regra 2 usa `toHaveCount`, não `.count()`); 2) abrir `Aparelhos mostrando` e ver `mesma empresa e loja`; bloco de suporte mostra exatamente `O contato do suporte do piloto ainda não foi cadastrado pelo dono...` (placeholder) e **zero** links `wa.me|mailto:` no documento; 3) 390 px `semRolagemHorizontal`.
- **Público:** adicionar ao projeto `acesso` um teste leve (`e2e/acesso/conta.spec.ts` não é o lugar — usar `page.goto('/ajuda.html')` num spec `e2e/app/paginas-publicas.spec.ts` novo): título `Central de Ajuda — ERP Galpão`, h1, aviso de contato, links relativos privacidade/termos presentes; sem login. (O plano diz que página pública segue o padrão das existentes — hoje não têm e2e; registrar no `GUIA_DE_TESTES.md` se o gate decidir manter sem teste automático. **Decisão de spec:** criar o spec novo, custa 10 linhas.)
- **Unidade:** `src/pages/fluxos-iniciais.test.tsx` (já renderiza `<Mais />` — novo caso: item `Ajuda` visível e linka `/ajuda`); `src/pages/boas-vindas`? Se existir harness do `BoasVindas` externo, asserting o `link 'Central de Ajuda'`; senão fica coberto pelo e2e do item 1 do fluxo de conta novo.
- **Regressão:** `navegacao.spec.ts` (menu/links no `/mais`), `pwa` specs não tocadas.

## 8. Critérios de aceitação (QA)

1. `Ajuda` acessível de `/mais` e do primeiro acesso **sem login** (página pública), com as 7 perguntas exatas do §2 e resposta ≥ 3 passos.
2. Nenhum contato inventado em lugar nenhum: com `SUPORTE` vazio não existe link `wa.me`/`mailto` no DOM (prova e2e); o aviso do placeholder aparece literal; preenchendo as duas strings, os botões aparecem e apontam para os valores digitados.
3. FAQ bate com os docs citados (nada prometido que o app não faça — conferido contra PILOTO/MANUAL/DOCUMENTACAO).
4. `/ajuda.html` carrega sem JS e sem rede (mesma caixa do `privacidade.html`), `lang="pt-BR"`, a11y de headings sequencial (`h1→h2→summary`).
5. Gates completos + os 3 e2es novos verdes; nada de `.env`, `worker/`, Edge Function ou migration tocado.

**Fora do escopo:** chatbot/IA na ajuda (parked), busca de artigos, vídeo/tour, categorias por papel, tradução, contato real (pendência do dono), mudança de qualquer comportamento de PDV/fiscal/assinatura.
