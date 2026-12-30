# Laudo QA — T-058: captcha Cloudflare Turnstile (validação independente de P1-P5)

**14/12/2026, QA ERP.** Validação pedida pelo Teste contra o plano
(`memoria/plano-captcha-turnstile.md`, seções 3-6), não só contra os testes do
Programador. Árvore: branch `feature/captcha-turnstile` (sem commits), HEAD
`2ba8475`, **`origin/saas` é ancestral do HEAD** (verificado com
`git merge-base --is-ancestor`); janela única, sem concorrência (portas 5180/5182
livres antes e depois). Logs em `C:/Users/vitor/AppData/Local/Temp/opencode/t058-qa/`.

## 1. Gates reexecutados pelo QA (sequência única)

| Gate | Resultado |
|---|---|
| `npm run lint` (`tsc -p .`) | **0 erros** (exit 0) |
| `npm test` | **784/784 em 31,5 s** (61 arquivos; inclui P4 e P5 novos) |
| `npm run test:cobertura` | **96,25% st / 90,52% br / 95,02% fn / 97,64% linhas** — thresholds 90/90/90/90, exit 0 |
| `npm run test:cobertura:pastas` | **exit 0, todas as pastas ≥85%** (piores: `src/pdv` branches 85,56%, `src/lib/admin` 86,21%, `src/components` branches 89,73%) |
| `npm run build` | verde (PWA generateSW, 26 entradas) |
| `npx tsc -p e2e` | **0 erros** |
| `npx playwright test e2e/acesso/conta.spec.ts --project=acesso --workers=1` | **8/8 em 52,7 s**, sem edição do spec |
| `npx playwright test --list` | **239 testes / 25 arquivos — contagem exata inalterada** |
| `npm run test:sql` | 378 verificações verdes (reexecutado pelo QA além da sequência pedida) |

## 2. Revisão contra o plano (§3, §4, §5, §6)

- **(a) Sem key o app fica igual a hoje (C1):** grep de `challenges.cloudflare.com`
  em `dist/index.html` + 28 chunks do bundle = **0 ocorrências** (o build substitui
  `VITE_TURNSTILE_SITE_KEY` por vazio e o código do widget sai morto); `.env` local
  **sem** variável TURNSTILE; `Turnstile.desligado.test.tsx` afirma `null` sem script;
  E2E de acesso 8/8 **sem editar spec**; contagem 239/25 intacta.
- **(b) Textos pt-BR exatos do §3, conferidos no código:** widget não carrega =
  "Não foi possível carregar a verificação de segurança. Verifique sua internet e tente
  novamente." + botão `btn btn-secundario` "Tentar de novo" que chama `resetar()`
  (`Turnstile.tsx:169-170`); expirou = "A verificação de segurança expirou. Ela foi
  renovada — confirme o quadro acima e tente novamente." com **reset automático** no
  `expired-callback` (`Turnstile.tsx:175` e `:110`); sem token = "Complete a verificação
  de segurança para continuar." com `aria-live="polite"` junto ao botão
  (`Login.tsx:149-151`); erro captcha do Supabase = "Falha na verificação de segurança.
  Tente novamente." (`src/lib/dados/cliente.ts:36`, regex `/captcha/i`).
- **(c) Botão e uso único do token:** `disabled={enviando || (TURNSTILE_ATIVO && !token)}`
  (`Login.tsx:145`); tela não trava (campos editáveis, spinner só no botão); **qualquer
  falha de submit** limpa o token e chama `resetar()` (`Login.tsx:58-64`); token
  mantido ao trocar de modo (decisão 2 do plano) e o fluxo pós-envio nasce sem token.
- **(d) Acessibilidade em markup:** `role="region"` + `aria-label="Verificação de
  segurança"` + `min-h-[72px]` reservada + `w-full` fluido (`Turnstile.tsx:177-179`);
  avisos via `Aviso`/`aria-live`; largura mínima do widget (300px) < 360px de viewport.
  A prova com o **widget real** e o celular 375px dependem do P6 com key real.
- **(e) Token só quando existe:** `sessao.ts:43/58/73-75` (spread condicional nas 3
  funções); `Login.tsx` só repassa `tokenAtivo` definido; supabase-js 2.117.2 só inclui
  `gotrue_meta_security` com token (fato 1 do plano).
- **(f) Cobertura e thresholds preservados** (números na seção 1).
- **P4:** `servidor-local/supabase-local.test.ts:151` — corpo com
  `gotrue_meta_security` **não muda nenhuma resposta** de `/signup`, `/token` e
  `/recover` (zero mudança de rota); verde na suíte.
- **P5:** `Turnstile.test.tsx` (10 casos: injeção única de `api.js`, render pt-BR/theme
  auto, token ao pai, expiração com renovação, erro/timeout com "Tentar de novo",
  `resetar()` via ref inclusive refazendo o widget, desmonte resiliente),
  `Turnstile.desligado.test.tsx` e `Login.captcha.test.tsx` (5 casos: botão travado até
  o token, falha limpa token + reset, token entre modos, cadastro sem repetir `entrar`
  com token gasto, nome validado antes de gastar token) — todos verdes.
- **Segredo fora do repo (C6 parcial):** `.env.example` só tem
  `VITE_TURNSTILE_SITE_KEY=` com comentário de chave pública; nenhum secret no repo.
  A parte "secret só no dashboard do Supabase" é verificável apenas no P8.

## 3. NÃO testado (pendente — sem aprovação implícita)

> **ATUALIZAÇÃO 15/12:** o P6 com a site key real foi concluído — ver seção 6.
> P7/P8 seguem pendentes (fora deste ciclo), conforme abaixo.

- **P6 com a site key real: BLOQUEADO (superação registrada em 15/12 na seção 6).** Relato do Teste (não verificado por mim): a
  Cloudflare exige **reautorização do dono** para criar/gerenciar o widget. Sem key real
  não foram executados: critério 2 (token `gotrue_meta_security` observado na rede nos
  3 fluxos), critério 3 (senha errada → desafio novo sem recarregar), critério 4
  (bloqueio da rota do challenges + "Tentar de novo") e a prova com widget real do
  critério 5 (a11y/celular 375px).
- **P7** (PR novo com checks do T-052, merge, `VITE_TURNSTILE_SITE_KEY` no Pages,
  widget confirmado no ar) e **P8** (ligar CAPTCHA no Supabase com o secret, pelo
  dono/DevOps) — ordem P7→P8 obrigatória, fora deste ciclo.
- **Observação do §6.1:** o plano pede o E2E de acesso "nos 2 contextos", mas por config
  (`playwright.config.ts:66`) o projeto `acesso` roda só no contexto computador — 8/8
  nesse único contexto; não existe segundo contexto para esse spec no repo, não é
  lacuna do ciclo.

## 4. Defeitos

- **Nenhum achado em P1-P5.** A falha determinística de `Auth.test.tsx` que o QA
  registrou hoje de manhã (laudo-p0-t055 §13: `entrar` com 2 argumentos vs o 3º
  `captchaToken` do WIP) foi corrigida pelo Programador — a suíte agora fecha
  784/784.

## 5. Higiene

- Nada commitado/pushed/deploy; **nenhum spec E2E editado**; nenhum código de produto
  alterado pelo QA nesta validação; `worker/` e `memoria/` preexistentes intactos
  (mudanças alheias em andamento preservadas).
- Logs: `C:/Users/vitor/AppData/Local/Temp/opencode/t058-qa/` (lint, unit, cobertura,
  pastas, build, tsc-e2e, e2e-acesso).

## 6. P6 — validação com a site key REAL (15/12/2026)

**Widget:** "ERP Galpao - login" (managed), hostnames `erp-galp-o.pages.dev` (cobre
previews, doc oficial — observação do §6.1 do plano fechada) e `localhost`. Site key
recebida do Teste, usada **só por variável de ambiente** (nunca escrita no repo; um
`.env.local` de diagnóstico foi criado e removido na sequência). Árvore: HEAD `551f63e`
(`feature/captcha-turnstile`, já pushed), janela única, portas 5180/5182 livres no
início e no fim. Evidências em `C:/Users/vitor/AppData/Local/Temp/opencode/t058-p6/`
(log `auth-post.log`, screenshots, resumos JSON, logs de build).

### 6.1 Método

Servidor local (`vite --mode servidor`, PGlite novo em Temp) com
`VITE_TURNSTILE_SITE_KEY` na env; proxy próprio na 5180 logando o corpo de todo
POST `/sb/auth/v1/(token|signup|recover)` — prova de rede sem DevTools e sem tocar
no repo.

### 6.2 Achado ambiental (não é defeito do produto)

O desafio managed **não resolveu em nenhum navegador automatizado** desta máquina
(Playwright headless Edge, Playwright headed Edge e Edge isolado via CDP: desafio
executa e falha com "Falha na verificação", PAT 401; `curl cloudflare.com/cdn-cgi/trace`
= `warp=on`, saída por IP da Cloudflare). No navegador embutido do OpenBot e no
navegador do dono o desafio **resolve sozinho em ~1 s**. Consequência prática: as
validações automatizadas com widget real devem usar o navegador embutido (ou mão
humana), não Playwright/CDP nesta máquina.

### 6.3 Critérios 2 e 3 — os 3 fluxos com token real na rede (log do proxy)

Executados pelo Teste no navegador embutido em `http://localhost:5180/painel`,
conferidos por mim no log do proxy (`auth-post.log`):

| # | POST | Resultado |
|---|---|---|
| 1 | `/auth/v1/signup` | **captcha_token real** (`1.uBtG9v…`, 709 chars); conta criada, boas-vindas aberta |
| 2 | `/auth/v1/recover` | **captcha_token real** (`1.XfBL6P…`, 730 chars); tela "Verifique seu e-mail" |
| 3 | `/auth/v1/token?grant_type=password` (senha errada) | **captcha_token real** (`1.JOEUR6…`); **400**, tela "E-mail ou senha incorretos.", quadro voltou a "Sucesso!" sem recarregar |
| 4 | `/auth/v1/token?grant_type=password` (senha certa) | **captcha_token real e DIFERENTE** (`1.rveYiM…`); **autenticou** e entrou no sistema |

**Token de uso único comprovado com key real:** os dois `/token` saíram com tokens
distintos (`1.JOEUR6…` → `1.rveYiM…`) após o reset da falha — critério 3 verde.
Nenhum token repetido entre tentativas (o que seria defeito).

### 6.4 Critérios 4 e 5 — falha do widget e a11y/celular (Playwright + Edge real)

- **C4 (bloqueio de `challenges.cloudflare.com`):** aviso pt-BR **exato** do §3 +
  botão "Tentar de novo"; tela viva (campos editáveis, botão apenas desabilitado, sem
  recarregar); após desbloquear, "Tentar de novo" **recarregou o script** (pedido novo
  à Cloudflare) e o widget re-renderizou (caixa 71px) sem reload.
- **C5 (a11y/celular):** `role="region"` + `aria-label="Verificação de segurança"`;
  altura reservada 72px (sem salto); "Complete a verificação…" em `aria-live="polite"`;
  **Tab alcança o widget** (cadeia de foco documentada em desktop e mobile 375px: e-mail
  → senha → 3 paradas dentro do widget → botão); **375px sem rolagem horizontal**
  (scrollWidth 375 = viewport); mensagem aria-live some quando o token chega.
- Detalhe técnico para specs futuras: o widget renderiza dentro de **shadow DOM
  fechado** — não há `iframe[src*=challenges…]` na árvore leve; a prova de renderização
  é a caixa do container ganhar altura (usada aqui) ou a árvore semântica do navegador.

### 6.5 Diagnóstico de integração com a key de teste (dummy)

Com `1x00000000000000000000AA` a mecânica completa rodou ponta a ponta (18/20
checagens; as 2 "falhas" são limitações do dummy, não do produto): tokens nos 3
endpoints, erro exato + reset + reabilitação, 3 modos com widget visível, bloqueio +
"Tentar de novo", a11y/celular. O dummy emite **token constante**, então a prova de
tokens distintos só é possível com key real (feita na seção 6.3).

### 6.6 Provas de bundle (C1) — com descoberta sobre o build

- **COM key** (envs de build `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` +
  `VITE_TURNSTILE_SITE_KEY`): Login completo no bundle com a **site key e
  `challenges.cloudflare.com` presentes** (`grep` em `dist/`).
- **SEM key:** **ZERO ocorrências de `challenges.cloudflare.com`** em todo `dist/`
  (26 chunks + index.html), Login completo presente — app igual ao de hoje.
- **Descoberta (não é defeito):** sem `VITE_SUPABASE_URL` no build, o minificador
  **elimina o app inteiro** (sobrevive só a tela "Sistema sem configuração", e o Login
  vai junto no tree-shake) — greps de bundle só são válidos com as envs de build
  configuradas, como CI/Pages fazem. Builds locais "verdes" podem parecer completos e
  não ser; registrar para futuros gates.

### 6.7 Observações (sem defeito)

- Boas-vindas saúda pelo **primeiro nome por design** (`BoasVindas.tsx:139`,
  `nome.split(' ')[0]`) — "QA Real" aparecer como "Bem-vindo, QA!" é comportamento
  esperado, não lacuna do T-058.
- Anexo ao perfil do driver de GUI nesta máquina exige autorização do dono
  (`--grant existing-profile`); não contornado, registrado como exigência de
  consentimento.

### 6.8 O que segue pendente (fora do P6)

- **P7:** PR com checks do T-052, merge, key nas envs do Pages e widget confirmado
  **no ar** no app publicado.
- **P8 (ordem obrigatória):** ligar o CAPTCHA no Supabase erp_jd com o secret e
  retestar os 3 fluxos no app publicado; scripts com service role não afetados.
- Revalidar com o desafio real apenas no navegador embutido ou navegador humano
  (seção 6.2).

### 6.9 Higiene do P6

- Key usada só em env de shell (e num `.env.local` gitignored **criado e removido**
  durante o diagnóstico do build); nada commitado/pushed; nenhum código de produto ou
  spec editado; banco PGlite de teste em Temp **removido** no encerramento; servidores
  (5182/5180/5190) e proxy encerrados; `dist/` deixado no estado "sem key" (igual ao
  de hoje).
