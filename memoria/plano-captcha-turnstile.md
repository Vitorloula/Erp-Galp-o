# Plano T-058 — Captcha Cloudflare Turnstile nas três ações da tela de login

**Pedido do dono (via Teste, 12/12/2026).** Proteger com Turnstile: **entrar**, **criar conta** e **recuperar senha**.
**Arquitetura já decidida (contexto do Teste, não repetido aqui):** CAPTCHA nativo do Supabase Auth (provider Cloudflare Turnstile) no projeto `erp_jd` (ref `vaihnxmwuouztvdojnyv`); cliente envia `captchaToken` nas opções; **secret só no dashboard do Supabase**; widget managed criado pelo Teste (hostnames `erp-galp-o.pages.dev` + `localhost`); site key pública em `VITE_TURNSTILE_SITE_KEY`.
**Branch de trabalho:** `feature/captcha-turnstile` a partir de `origin/saas` (f00de32); o PR #8 (T-051) não interfere — PR novo e separado.

## 0. Fatos verificados neste ciclo (não presumidos)

1. **Formato do fio (supabase-js 2.117.2 instalado):** o token vai no CORPO do pedido como `gotrue_meta_security: { captcha_token }` em `POST /auth/v1/signup`, `POST /auth/v1/token?grant_type=password` e `POST /auth/v1/recover` — confirmado em `node_modules/@supabase/auth-js/src/GoTrueClient.ts:1804-1805, 1990-1991, 2482-2491`. **Detalhe decisivo:** o campo só é incluído quando `captchaToken` foi passado — **sem site key, o corpo do pedido é byte a byte igual ao de hoje**.
2. **Servidor local já aceita o campo:** `servidor-local/auth.ts` lê só `email`/`password`/`data` do corpo e ignora campos extras (rotas `/signup` :147, `/token` :177, `/recover` :229). Logo o "ajuste mínimo" é **zero mudança de rota** + um teste provando isso (passo P4).
3. **Telas/alvo:** `src/pages/Login.tsx` — modos `'entrar' | 'criar' | 'recuperar'` no MESMO formulário (um único widget cobre os três); `src/contexto/Auth.tsx:44` (`entrar(email, senha)` precisa ganhar o token); `src/lib/dados/sessao.ts:39-67` (as três chamadas: `signInWithPassword`, `signUp`, `resetPasswordForEmail`).
4. **E2E:** `e2e/base.ts:55` (`entrarComo` grava a sessão, a maioria dos specs NÃO passa pela tela de login); quem usa a tela é `e2e/acesso/conta.spec.ts` (`entrar`/`criarConta`/`Esqueci minha senha`). Com `VITE_TURNSTILE_SITE_KEY` vazia (build local/CI, por design) o widget não renderiza → **nenhum spec Precisa mudar**.
5. **Padrão de teste existente:** `src/lib/dados/sessao.test.ts` já mocka `sb.auth.*` com `vi.spyOn` (contrato atual afirmado em :84, :97-101, :118 — esses asserts seguem verdes sem token); `servidor-local/supabase-local.test.ts` tem describes Auth prontos para o novo caso; `Aviso` tem toms `'info' | 'erro' | 'alerta'` (`src/components/ui.tsx:408`).

## 1. Passos pequenos e ordenados

| # | Passo | Quem | Conteúdo |
|---|---|---|---|
| P0 | Criar o widget na Cloudflare | Teste | Managed; hostnames `erp-galp-o.pages.dev` (revalidar no painel se cobre os subdomínios de preview) e `localhost`; entregar a **site key** ao ciclo. Secret NÃO entra no repo. |
| P1 | Env + componente do widget | Programador | `VITE_TURNSTILE_SITE_KEY` em `.env.example` (vazia = desligado, comentário "chave pública"). Novo `src/components/Turnstile.tsx`: export `TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY ?? '').trim()` e `TURNSTILE_ATIVO = TURNSTILE_SITE_KEY !== ''`; sem key → componente renderiza `null` (sem script, sem container). Com key: injeta `https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit` (uma vez, guard por `window.turnstile`), `turnstile.render` com `{ sitekey, language: 'pt-BR', theme: 'auto', callback, 'error-callback', 'expired-callback', 'timeout-callback' }`; expõe `resetar()` (via ref ou callback registrado) para renovar o desafio. |
| P2 | Sessão leva o token | Programador | `sessao.ts`: `entrar(email, senha, captchaToken?)`, `criarConta(nome, email, senha, captchaToken?)`, `enviarLinkNovaSenha(email, captchaToken?)` — token opcional em `options` (supabase-js só inclui o campo quando existe, fato 1). Mapear erro: regex `/captcha/i` em `traduzirErro`/`criarConta` → mensagem do §3. `Auth.tsx`: `entrar(email, senha, captchaToken?)` repassa; parâmetro opcional = nenhum outro chamador muda. |
| P3 | Integrar nos três modos | Programador | `Login.tsx`: UMA instância do widget acima do botão principal (fora dos blocos por modo — o widget serve entrar/criar/recuperar); estado `token` no componente; botão `disabled={enviando \|\| (TURNSTILE_ATIVO && !token)}`; textos do §3; **em qualquer falha de submit** (credencial, rede, captcha) → `resetar()` + limpar token (o token é de uso único no Supabase); expiração → reset automático + aviso. Token é mantido ao trocar de modo (mesma página/hostname). |
| P4 | Prova no servidor local | Programador | **Zero mudança de rota esperada** (fato 2); adicionar caso em `servidor-local/supabase-local.test.ts`: `POST /signup`, `/token?grant_type=password` e `/recover` com `gotrue_meta_security` no corpo → respostas idênticas às de hoje (200/erros iguais). Se o teste revelar rejeição de campo extra (não deveria), ajustar só a leitura do corpo. |
| P5 | Unitários do widget/lógica | Programador | Novo `src/components/Turnstile.test.tsx` (jsdom + testing-library, mock de `window.turnstile`) + 3 casos novos em `sessao.test.ts` (§5). |
| P6 | QA manual com key real | QA | Build local com `VITE_TURNSTILE_SITE_KEY` no `.env`: os 3 fluxos com widget visível, envio do `captcha_token` observado na rede, a11y (§4), celular, e a prova de que **sem key o app fica igual a hoje** (critério C1). |
| P7 | Branch, PR, deploy | Programador + DevOps | `feature/captcha-turnstile` de `origin/saas` (f00de32); PR novo (checks `qualidade`+`e2e` do T-052 obrigatórios); merge; DevOps define `VITE_TURNSTILE_SITE_KEY` nas variáveis do Pages (produção E preview) → deploy automático pelo push na `saas`; **conferir o widget no ar e login funcionando antes de P8**. |
| P8 | Ligar o captcha no Supabase | Dono/DevOps (admin, fora do código) | Dashboard erp_jd → Authentication → Sign In/Providers → CAPTCHA (Cloudflare Turnstile) + **secret**. Depois retestar os 3 fluxos no app publicado (§6). Registrar a pendência cumprida em `memoria/`. |

**Ordem P7→P8 é obrigatória:** ligar o captcha no Supabase com o app publicado sem key quebra entrar/criar/recuperar para TODOS. A key sobe primeiro; o secret só depois, com o widget já resolvendo em produção.

## 2. Arquivos afetados

| Arquivo | Mudança |
|---|---|
| `src/components/Turnstile.tsx` | **novo** — widget + leitura da env + `resetar()` |
| `src/pages/Login.tsx` | widget nos 3 modos, estado do token, botão, textos pt-BR |
| `src/lib/dados/sessao.ts` | 3 funções + mapeamento de erro captcha |
| `src/contexto/Auth.tsx` | `entrar` ganha `captchaToken?` opcional |
| `.env.example` | `VITE_TURNSTILE_SITE_KEY=` com comentário de chave pública |
| `src/components/Turnstile.test.tsx` / `src/lib/dados/sessao.test.ts` / `servidor-local/supabase-local.test.ts` | testes (§5) |
| `worker/` | **intocado** (frente WhatsApp parked) |

## 3. Comportamento pt-BR quando o widget falha ou falta token (textos exatos)

- **Widget não carrega** (script/erro/timeout, incl. bloqueio por extensão): `<Aviso tom="erro">` com **"Não foi possível carregar a verificação de segurança. Verifique sua internet e tente novamente."** + botão `btn btn-secundario` **"Tentar de novo"** que chama `resetar()` (não recarrega a página).
- **Token expirou** (usuário demorou no formulário): `<Aviso tom="alerta">` com **"A verificação de segurança expirou. Ela foi renovada — confirme o quadro acima e tente novamente."** + `resetar()` automático.
- **Sem token com widget ativo** (botão desabilitado): texto pequeno junto ao botão, `aria-live="polite"`, **"Complete a verificação de segurança para continuar."**
- **Erro de captcha do Supabase** (regex `/captcha/i`): **"Falha na verificação de segurança. Tente novamente."** (o widget reseta junto).
- **Sem travar a tela:** campos continuam editáveis, troca de modo e links (Termos/Privacidade) seguem clicáveis, sem spinner infinito. Apenas o botão principal fica desabilitado enquanto `TURNSTILE_ATIVO && !token`. Sem site key, nada disso renderiza e o botão se comporta como hoje.

## 4. Acessibilidade e celular

- Container do widget: `role="region"` + `aria-label="Verificação de segurança"`, `w-full` e **altura mínima reserva (~72px) para o widget não empurrar o leiaute ao carregar** (sem salto de tela).
- `language: 'pt-BR'` no render (desafio e mensagens do iframe em português); o iframe do Turnstile tem título próprio dado pela Cloudflare.
- Foco: o widget é alcançável por Tab e devolve o foco após resolver (comportamento nativo do managed); mensagens de erro/expiração chegam pelo `Aviso`/`aria-live` do §3, sem roubar o foco.
- Alvo de toque: a área interativa é o próprio widget (≥ 44px de altura renderizada); celular: coluna única do `TelaCheia` preservada, **sem rolagem horizontal** (o widget é fluido, largura mínima 300px < 360px de viewport).

## 5. Testes

**Unitários (mock de `window.turnstile`, sem rede):**
1. `Turnstile.test.tsx` — sem site key: renderiza `null`, nenhum script injetado, nenhum token; com key: injeta `api.js` uma única vez e chama `render` com `sitekey` e `language: 'pt-BR'`; `callback` entrega token ao pai; `expired-callback`/`error-callback` limpam token e mostram os textos do §3; `resetar()` chama `turnstile.reset`; script que nunca carrega → aviso de erro sem throw.
2. `sessao.test.ts` — casos novos: `entrar`/`criarConta`/`enviarLinkNovaSenha` **com** `captchaToken` afirmam `options.captchaToken` em `signInWithPassword`/`signUp`/`resetPasswordForEmail`; **sem** token afirmam o contrato atual (asserts existentes :84/:97-101/:118 seguem intocados); erro `/captcha/i` traduzido.

**Servidor local:** caso novo em `supabase-local.test.ts` (P4) — corpo com `gotrue_meta_security` não muda nenhuma resposta. O guard `inesperadas` do E2E continua verde (nenhuma rota nova).

**Playwright:** **nenhum spec editado.** Os afetados-por-proximidade (rodam pela tela de login) são `e2e/acesso/conta.spec.ts` e os que usam `testeSemLogin` com UI de login (`equipe-papeis.spec.ts`, `mercadinho.spec.ts`) — todos ficam idênticos porque o CI/build local não tem site key. Spec novo OPCIONAL (widget falsificado via `route` stub de `challenges.cloudflare.com` + `addInitScript`) é decisão do QA sob REGRAS_E2E, não parte do aceite.

## 6. Critérios de aceite verificáveis pelo QA

1. **Sem site key o app funciona igual a hoje:** build sem `VITE_TURNSTILE_SITE_KEY` → tela de login sem iframe/script `challenges.cloudflare.com` (grep no bundle); E2E `e2e/acesso/conta.spec.ts` verde nos 2 contextos **sem edição do spec**; contagem de testes inalterada.
2. **Com captcha, os três fluxos enviam o token:** build local com a site key real → `POST /auth/v1/token`, `/signup` e `/recover` saem com `gotrue_meta_security.captcha_token` nos três modos (observado na rede do navegador), login/criação/recuperação concluídos com o desafio resolvido.
3. **Token de uso único renovado:** tentativa com senha errada mostra "E-mail ou senha incorretos." **e** o widget apresenta desafio novo (reset) sem recarregar a página; segunda tentativa com a senha certa entra.
4. **Falhas do widget (§3):** desconectando a rede do challenges.cloudflare (bloqueio de rota) aparece o aviso exato com "Tentar de novo" funcionando; tela nunca trava (campos editáveis, sem spinner infinito).
5. **Acessibilidade/celular (§4):** widget anunciado por rótulo em pt-BR, foco por Tab, mensagens em `aria-live`, viewport 375px sem rolagem horizontal.
6. **Segredo fora do repo:** grep no repo/bundle acha só a site key; o **secret** existe apenas no dashboard do Supabase (aplicado em P8, pelo dono/DevOps).
7. **Servidor local:** teste do P4 verde; `npm test`, `npm run lint`, `npm run build`, `tsc -p e2e` e o E2E de acesso verdes reexecutados pelo QA.
8. **Ordem de ativação cumprida:** key no ar (P7) CONFIRMADA com login funcionando no app publicado antes de ligar o captcha no Supabase (P8); após P8, os 3 fluxos retestados no app publicado. Scripts internos com service role (`npm run piloto`) verificados como não afetados (não passam pelo fluxo de captcha).
9. **Higiene:** `worker/` e `memoria/` preexistente intocados além dos arquivos deste ciclo; branch a partir de `origin/saas` (f00de32); nenhum commit/push neste ciclo de planejamento.

## 7. Riscos e vigias

- **Ativar captcha antes do app enviar token = login quebrado para todos** → ordem P7→P8 obrigatória (critério 8).
- **CI nunca recebe site key** (senão os specs esperam um desafio que não vem) → key vazia em CI por design; vigia: nenhum `VITE_TURNSTILE_SITE_KEY` no workflow.
- **Previews do Pages**: o Teste registra que `erp-galp-o.pages.dev` cobre os subdomínios de preview — **revalidar no painel da Cloudflare na P0** antes de contar com previews.
- **Captcha vale para o projeto Supabase inteiro**: qualquer outro cliente auth (worker, scripts) que use as rotas públicas passa a exigir token; verificado que os fluxos internos usam service role (P8/critério 8).
- **Adblock/extensões** podem bloquear o script → error-callback + "Tentar de novo" (§3), sem lock da tela.

## 8. Decisões em aberto (para o PO/dono, se quiser mudar)

1. **Mantê-lo bloqueante**: o plano desabilita o botão enquanto o widget ativo não tem token (recomendado: o Supabase rejeitaria mesmo assim, com mensagem pior). Alternativa: deixar enviar e traduzir o erro do servidor. Recomendo a primeira.
2. **Token entre modos**: mantido ao trocar entrar/criar/recuperar (menos fricção); reset só em falha/expiração.
3. **Spec E2E novo com widget falsificado**: opcional, decisão do QA sob REGRAS_E2E.

Pendência administrativa registrada (fora do código): **dono/DevOps ligam o CAPTCHA no Supabase erp_jd com o secret em P8**, após o deploy com a site key no ar (P7).
