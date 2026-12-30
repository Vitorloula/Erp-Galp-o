# Guia de Testes — ERP Galpão

## 1. Estado atual (12/12/2026 — T-055 FECHADO E VALIDADO INDEPENDENTEMENTE, ambiente local)

| Comando | Exit | Resultado |
|---|---|---|
| `npm test` | 0 | **764/764 em 45,2 s** (meta <=60 s ok) |
| `npm run test:cobertura` | 0 | **96,2% st / 90,48% br / 95,02% fn / 97,58% linhas** — thresholds 90/90/90/90 passam; 1 flake jsdom em 3 rodadas (ressalva) |
| `npm run test:cobertura:pastas` | 0 | **todas as pastas >=85%** (piores: `pdv` branches 85,56%, `lib/admin` branches 86,21%) |
| `npm run lint` / `npm run build` | 0 | 0 erros / verde |
| **Suíte E2E completa 8 projetos (`--workers=1`)** | 0 | **236 passou / 0 falhou / 3 pulou em 12,7 min** — contagem exata 239/25, zero skips novos |

Laudo do ciclo: `memoria/laudo-p0-t055.md` — §8 (D-A/D-B), §9 (gate D-B
permanente), §10 (D7), §11 (gate verde), §12 (validação independente do
fechamento). Flake do `servidor-local` corrigido com o achado do DevOps
(banco único por execução + e-mails únicos por tentativa; prova
`--repeat-each=2` = 2/2 em 46 s).

Revalidação do **T-058 (captcha Turnstile)** em 14/12 (branch `feature/captcha-turnstile`,
P1-P5 sem commit, validação independente do QA): lint 0; `npm test` **784/784** em 31,5 s;
cobertura **96,25/90,52/95,02/97,64** com todas as pastas ≥85%; `test:sql` 378/378; build e
`tsc -p e2e` verdes; **bundle sem `challenges.cloudflare.com`** (sem key o app fica igual);
E2E de acesso 8/8 sem editar spec; contagem 239/25 intacta. **P6 (key real) bloqueado**: a
Cloudflare exige reautorização do dono — critérios de rede/widget real ficam pendentes.
Laudo: `memoria/laudo-qa-t058.md`.

Validação do **T-048 P1 (frente fiscal, A-1/A-2)** em 16/12 (working tree, sem
commit/push, reexecutada do zero pelo QA): lint 0; `npm test` **785/785** em 61
arquivos; `test:sql` **381/381**; build verde; `tsc -p e2e` 0; `vendas-fila.spec` +
`pdv.spec` nos 2 projetos com `--workers=1` = **20/20**. Escopo conferido: comentário
do MEI conforme Res. CGSN 195/2026 art. 106-C (`src/lib/nfce.ts`), `cliente_nao_pediu`
fora de `MOTIVOS_SEM_NOTA` (`src/lib/fiscal.ts`), migration nova
`20261216120000_fiscal_fechamento_pendencia.sql` (o `fechar_dia_fiscal` nunca converte
venda sem decisão em `sem_nota`: devolve a contagem de pendentes, mesma assinatura e
permissões), `FISCAL_ATIVO=false` intacto, `worker/` sem nenhuma mudança fiscal no
diff e nenhum `.env` commitado (só `.env.example` rastreado). Aprovação pelo gate
mecânico (todos os gates verdes).

Validação do **T-034 A1 (cobrança Asaas server-side)** em 16/12 (working tree, sem
commit/push, reexecutada do zero pelo QA): lint 0; `npm test` **803/803** em 62 arquivos;
`test:sql` **413/413**; build verde; `deno check` da Edge Function ok; testes da function
**18/18** (golden files). Escopo 5/5: `cobranca_eventos` com dedup e acesso revogado,
RPCs `SECURITY DEFINER` com `search_path` fixo, provas negativas (dono não altera a
própria assinatura nem chama RPCs server-side nem lê eventos), segredos só server-side
sem `VITE_*` (sem key: `nao_configurado` sem tocar no Asaas; key não vaza em
resposta/erro), cartão 400 explicativo com Pix/boleto ok, `FISCAL_ATIVO=false` intacto,
`worker/` e `.env` intocados. Flake pré-existente corrigido pelo QA durante o ciclo
(`equipe-empresa.test.tsx:408`: `getByLabelText` → `await findByLabelText`, mesma
asserção).

Validação do **T-048 P2 (modelo fiscal: cadastro por loja, classificação
versionada, snapshot)** em 16/12 (working tree, sem commit/push, reexecutada do
zero pelo QA): lint 0; `npm test` **805/805** em 62 arquivos; `test:sql`
**537/537** (+124 novas); build verde; `tsc -p e2e` 0; Playwright `navegacao` +
`equipe-empresa` + `produtos` + `importar` nos 2 projetos `--workers=1` =
**59 passou / 0 falhou / 1 pulado legítimo**. Escopo 5/5: campos novos nascem
nulos (defaults bloqueantes), produção bloqueada com pendência, classificação
versionada/imutável sem `ibs_aliquota`/`cbs_aliquota` (A-4), snapshot imutável e
idempotente, 9 funções `SECURITY DEFINER` com `search_path` fixo, fixtures por
CRT 1/2/3/4 + Simples-regime-regular, **nenhum valor fiscal real** (só
placeholders `DADO-CONTADOR-*`; números que aparecem são provas de rejeição ou
schema legado). Flake de fuso pré-existente corrigido pelo QA
(`whatsapp.test.ts`: helper `dia()` ancorado na meia-noite local, mesma base do
`resumoUso` — falhava só entre 21h00 e 24h00 locais). Achado registrado
(baixo impacto, WhatsApp desligado): `resumoUso` agrupa por dia UTC contra
baldes de meia-noite local — mensagem pós-21h conta no dia seguinte.

Implementação do **T-034 A2 (webhook da cobrança validado + revalidação na API +
prorrogação idempotente)** em 16/12 (working tree, sem commit/push, gates do
Programador; QA reexecuta do zero): lint 0; `npm test` **828/828** em 63 arquivos
(23 novos em `supabase/functions/webhook-cobranca/webhook-cobranca.test.ts` com
golden files); `test:sql` **598/598** (+59 verificações A2); build verde;
`deno check` ok. Migration `20261216170000_cobranca_webhook_prorrogacao.sql`:
`cobranca_pagamentos` (um por pagamento Asaas) e 6 RPCs `SECURITY DEFINER` com
`search_path` fixo só para `service_role` (`cobranca_pagamento_confirmar` prorroga
+1 mês e faz trial→ativa uma vez por pagamento; `cobranca_pagamento_estornar`
reverte e deixa `cancelada`/`ativa` conforme cobertura; `cobranca_pagamento_cancelar`,
`cobranca_assinatura_cancelar`, `cobranca_empresa_por_asaas`, `cobranca_evento_marcar`).
Edge Function `webhook-cobranca`: valida `asaas-access-token` contra
`ASAAS_WEBHOOK_TOKEN` (401 sem tocar no banco), dedup por
`cobranca_evento_registrar`, reconsulta `/v3/payments/{id}` ou
`/v3/subscriptions/{id}` antes de decidir, API fora/status inconclusivo vira
`pendente_conciliacao` (fila do A4), sem `ASAAS_API_KEY` responde
`nao_configurado`. Provas negativas: dono/visitante não executam as RPCs novas,
não leem/escrevem `cobranca_pagamentos` nem alteram `pago_ate`/status.
`FISCAL_ATIVO=false`, `worker/` e nenhum `.env` intocados; deploy real com
`--no-verify-jwt` documentado no README.

Implementação do **T-048 P2-UI (cadastro fiscal da loja em `/empresa`)** em
16/12 (working tree, sem commit/push, gates do Programador; QA reexecuta do
zero): lint 0; `npm test` **841/841** em 64 arquivos (+13: helper
`src/lib/fiscal-cadastro.ts` + 9 testes; `equipe-empresa.test.tsx` 18 casos);
`test:sql` **598/598**; build verde; `tsc -p e2e` 0 erros. Playwright
`--workers=1`: `fiscal-cadastro.spec.ts` novo (6 cenários, 12/12 nos 2
projetos) + `equipe-empresa.spec.ts` = **24/24**; regressão `navegacao` +
`modais` = **63 passou / 0 falhou / 1 pulado legítimo**; `acesso/equipe-papeis`
= **8/8**. Escopo: seção "Cadastro fiscal da loja" visível com
`FISCAL_ATIVO=false`; CNPJ/IE/IM/série/certificado-ou-procuracao/regime IBS-CBS
+ CRT/ambiente movidos para o cadastro (Conferência mantém política e linha
"Hoje"); CNPJ/IE fora do modal de loja (criar loja = nome+ativo); pendências
renderizadas exatamente como vêm da view `fiscal_cadastro_loja`; bloqueio de
produção em 2 camadas (UI + gatilho `CADASTRO_FISCAL_PENDENTE`); não-dono só
lê; sem campo de arquivo/senha de certificado; `regime_confirmado_em` acompanha
o CRT. Observação: o e2e pegou um bug real durante a implementação (loja nova
não recarregava a view) — corrigido recarregando a view quando a lista de
lojas muda. Emissão de nota em homologação NÃO executada: P3/P4 ainda não
existem, o projeto Supabase tem 0 Edge Functions implantadas e as lojas de
teste só têm placeholders `DADO-CONTADOR-*`.

Validação do **T-048 P2-UI (Cadastro fiscal da loja em /empresa)** em 16/12
(working tree, sem commit/push, reexecutada do zero pelo QA): lint 0; `npm test`
**841/841** em 64 arquivos; `test:sql` **598/598**; build verde; `tsc -p e2e` 0;
Playwright `fiscal-cadastro.spec.ts` + `equipe-empresa.spec.ts` (2 projetos,
`--workers=1`) = **24/24**; regressão `navegacao` + `modais` = **39 passou / 0
falhou / 1 pulado legítimo**; `acesso/equipe-papeis` = **8/8**. Escopo 6/6: seção
visível com `FISCAL_ATIVO=false` inalterado (entre Lojas e Conferência), campos
com rótulos exatos da spec (CNPJ/IE/IM/série/certificado/regime IBS-CBS) com CRT e
ambiente movidos para o cadastro (`regime_confirmado_em` acompanha), CNPJ/IE fora
do modal Editar loja (loja nova nasce nome+ativo), pendências renderizadas
exatamente como a view devolve com chips + `aria-live`, bloqueio de produção em 2
camadas (botão desabilitado com `aria-describedby` + gatilho
`CADASTRO_FISCAL_PENDENTE`), não-dono só visualiza, nenhum campo de
arquivo/senha de certificado, nenhum valor fiscal real, `worker/` e `.env`
intocados. A11y da spec conferida no código e no e2e (390px sem rolagem
horizontal, foco no campo após erro).

Validação do **T-048 P3/P4 (emissor server-side + NotaaS + webhook)** em 17/12
(working tree, sem commit/push, bateria de
`memoria/plano-testes-emissao-homologacao.md` reexecutada do zero): lint 0;
`npm test` **901/901** em 68 arquivos; `test:sql` **740/740** (+142); build e
`tsc -p e2e` verdes; `deno check` ok nas 2 functions; Playwright
`vendas-fila`+`pdv`+`servicos`+`equipe-empresa`+`navegacao` (2 projetos,
`--workers=1`) = **77 passou / 0 falhou / 1 pulado legítimo**. **3.1** golden
files (202/replay/409/422/dryRun/cancelamento/status/nao_configurado + timeout
em 2 níveis + canários de não-vazamento da chave); **3.2** negativas por papel
do cofre `fiscal_credenciais`/`fiscal_emissao`/`fiscal_eventos` (11 RPCs
`SECURITY DEFINER` com `search_path` fixo; CHECK recusa token org);
**3.3** lógica coberta por golden files + SQL (UI da fila segue no T-056,
decisão D7 pré-registrada); **A-3 fechado** (`salvar_nfce` fora do cliente).
**3.4 (homologação real): bloqueada externamente** — a chave
`NOTAAS_ORG_API_KEY_DEV` é de projeto CPF (Produtor Rural) e a NFC-e exige
emitente CNPJ PJ (HTTP 422 da própria NotaaS); zero notas, custo R$ 0.
Loja fixture **TESTE QA** preservada (CNPJ fixture 19131243000197, homologação);
produção bloqueada em 3 camadas (`FISCAL_ATIVO=false`, emissor 422 fora de
homologação, gatilho `CADASTRO_FISCAL_PENDENTE`). Zero flakes. Laudo:
`memoria/laudo-qa-p3-p4-t048.md`.

Gates da rodada anterior (T-053) seguem valendo: `navegacao.spec` 27+1 pulado,
`pdv.spec` 12/12; lint/vitest 162/162 e `test:sql` 378/378 inalterados (nenhuma
linha de produto editada pelo QA; única mudança de produto do ciclo: D4 a11y do
Programador em `Painel.tsx`, validada nos specs do Painel).

Implementação do **T-048 P3+P4 (emissor fiscal server-side + integração NotaaS + webhook)** em
16/12 (working tree, sem commit/push, gates do Programador; QA reexecuta a bateria e o gate
mecânico decide): lint 0; `npm test` **901/901** em 68 arquivos (+60 testes; 48 nas functions
novas + ajustes A-3 em `emissao.test.ts`/`vendas.test.ts`); `test:sql` **740/740** (+142
verificações, incluindo provas negativas do cofre/por papel e upgrade/rollback de P3/P4 sobre
schema anterior); build verde; `tsc -p e2e` 0; `deno check` das 2 functions ok; Playwright
`--workers=1` (2 projetos) `vendas-fila` + `pdv` + `servicos` + `equipe-empresa` + `navegacao`
= **77 passou / 0 falhou / 1 pulado legítimo** (4,3 min). Migration
`20261216180000_fiscal_emissor_credenciais.sql` aplicada no dev `erp_jd`
(`vaihnxmwuouztvdojnyv`) via `db push --remote --yes`: `fiscal_credenciais` (finalidade
loja/fixture_homologacao, API key nunca token org), `fiscal_emissao` (Idempotency-Key, hash,
invoiceId, estados) e `fiscal_eventos` (dedup), RLS sem grants diretos, 11 RPCs SECURITY DEFINER
`search_path=''`; `salvar_nfce` removida (A-3) e `salvarNFCe` saiu do cliente. Edge Functions
deployadas: `emissor-fiscal` (JWT exigido; 401 sem JWT; NFC-e via `/api/v1/nfe/emitir`,
`dry_run` normal e `dry_run_fixture`, Idempotency-Key, consulta de status antes de retry,
timeout sem reenvio, sem chave → `nao_configurado`) e `webhook-notaas` (`--no-verify-jwt`; sem
segredo → 200 `nao_configurado`; HMAC `X-Notaas-Signature` sobre corpo bruto em tempo
constante antes do banco; dedup por `X-Notaas-Delivery`/`deliveryId`; `nfce.issued/error/cancelled`
via `fiscal_resultado_registrar`). Loja de teste **TESTE QA** (empresa `3e15e82b...`, loja
`3974882b...`) preenchida no dev com dados de homologação autorizados (seq 703): CNPJ fixture
válido `19131243000197`, IE/IM `ISENTO`, série 1, certificado_a1 (só indicador), CRT 1,
`simples_das`, ambiente `homologacao` (substituíveis pelos dados reais na UI). **DryRun real
NFC-e bloqueado por configuração externa:** o segredo `NOTAAS_ORG_API_KEY_DEV` contém uma API
key de projeto (`ntaas_...`, não token de organização `ntaas_org_...`) cujo projeto está como
Produtor Rural CPF sem `inscricao_estadual`; `POST /api/v1/nfe/emitir` com `dryRun` responde 422
`Campos obrigatórios ausentes ou inválidos: inscricao_estadual (obrigatória para Produtor Rural
CPF — 2 a 14 dígitos). Atualize em Configurações → Dados da Empresa.` (NFC-e modelo 65 exige
emitente CNPJ PJ). Nenhum invoiceId, tentativa/credencial gravada no cofre, custo ou nota. Um
diagnóstico pontual em `/api/v1/emitir` (NFS-e) com fixture retornou HTTP 200 `dry_run:true`,
`ready_to_emit:false`, `certificate_configured:false`, warning de certificado ausente, sem
invoiceId (`dryRun` não enfileira) e sem custo; a rota de NFS-e não ficou no código desta fatia.
Pendências do dono/DevOps: trocar `NOTAAS_ORG_API_KEY_DEV` por token de organização com
escopos de projetos/API keys (ou API key de projeto CNPJ PJ já configurado), configurar
`NOTAAS_WEBHOOK_SECRET_DEV` + URL/eventos no Dashboard NotaaS, dados reais/classificações/matriz.
Sem segredo lido/exibido; `FISCAL_ATIVO=false`; `worker/` intocado; nenhum `.env`; issues
#11/#12 comentadas; sem commit/push.

Implementação do **T-060 (redesign da tela `/empresa`: 4 grupos por âncora + resumo com 3 chips)** em
29/12 (working tree, sem commit/push, gates do Programador; QA reexecuta do zero): lint 0;
`npm test` **909/909** em 69 arquivos (+8 em `src/lib/empresa-resumo.test.ts`); `test:sql`
**740/740**; build e `tsc -p e2e` verdes; Playwright `--workers=1` (2 projetos):
`empresa-redesign.spec.ts` novo (5 cenários, **10/10**) + `fiscal-cadastro` + `equipe-empresa` +
`navegacao` + `modais` + `lgpd` = **77 passou / 0 falhou / 1 pulado legítimo** (4,7 min);
`acesso/equipe-papeis` = **8/8** (56,3 s). Escopo: `EmpresaConfig.tsx` com 4 grupos por âncora
(`#grupo-empresa` → `#grupo-lojas` com `#cadastro-fiscal`/`#fiscal` → `#grupo-operacao` →
`#grupo-conta`), nav `Segmentado` rolável com `IntersectionObserver`, `aria-current`, foco na
região e sticky só no desktop; resumo no topo com 3 chips-botão (lojas, fiscal, caixas; `—` até
resolver; sem plano/assinatura); helper puro `src/lib/empresa-resumo.ts` + teste; fetches de
cadastros e caixas içados para `EmpresaConfig` (mesmas queries, 1x cada); `Segmentado` ganhou
`aria-current` em `src/components/ui.tsx`. Preservados: 30 ids antigos (só 8 ids de grupo novos),
textos, pendências 1:1 da view, permissões, bloqueios e `FISCAL_ATIVO=false`; `worker/` e `.env`
intocados. `fiscal-cadastro.spec.ts`, `equipe-empresa.spec.ts` e `equipe-empresa.test.tsx`
passaram **sem edição**. Observação do e2e: `criar_empresa` sempre cria "Loja principal" + "Caixa 01";
o cenário "Nenhuma loja → 1 loja ativa" desativa a única loja via SQL entre o boot e a ida para
`/empresa` (sem reload) e depois cria "Filial A" pelo fluxo existente.

Validação independente do **QA (T-060, 29/12)** — gates reexecutados do zero em janela
única, `--workers=1`, 2 projetos, **zero flakes**: lint 0; `npm test` **909/909** (69 arquivos,
26,7 s); `test:sql` **740/740**; build e `tsc -p e2e` verdes; Playwright (mesma bateria do
Programador) = **77 passou / 0 falhou / 1 pulado legítimo** (3,3 min), `empresa-redesign`
**10/10** na primeira tentativa; `equipe-papeis` **8/8**. Escopo **7/7 conforme** a spec:
grupos/cartões intactos (script provou que toda linha de texto removida do diff existe
idêntica no arquivo — movidas, não reescritas); âncoras `#cadastro-fiscal`/`#fiscal` nos
mesmos elementos com link direto posicionando (e2e); resumo com textos exatos e `—`;
**critério de aceite com `git diff` vazio** em `fiscal-cadastro.spec.ts`,
`equipe-empresa.spec.ts`, `navegacao`, `modais`, `lgpd`, `equipe-papeis` e
`equipe-empresa.test.tsx` (todos verdes sem uma linha editada; T-060 tocou só 5 arquivos);
30 ids antigos + pendências 1:1 da view + permissões/bloqueios; a11y completa e 390px sem
rolagem horizontal; `FISCAL_ATIVO=false`, `worker/`, `.env` e custo intactos. Observação do
e2e validada: o SQL desativa a loja **antes** de `/empresa` montar, então `Nenhuma loja` é
estado real de banco; a reação sem reload é o comportamento aprovado na P2-UI. **Gate
mecânico: aprovado** (gates verdes + escopo 7/7). Laudo:
`memoria/laudo-qa-t060-redesign-empresa.md`.

Rodada da flag (spec temporário do QA, executado e removido): `/whatsapp`, `/whatsapp/conectar`
e `/whatsapp/uso` redirecionam para o painel nos dois viewports; menu sem "Atendimento
WhatsApp"; nenhum teste do repo referencia a flag (reativar é virar 1 linha).

Implementação do **T-061 (expor o fluxo fiscal ao usuário final: `FISCAL_ATIVO=true` + e2e T-056
da fila NFC-e)** em 30/12 (working tree, sem commit/push, gates do Programador; QA reexecuta do
zero): `src/lib/recursos.ts` com `FISCAL_ATIVO=true` e `WHATSAPP_ATIVO=false`. **8 pontos
conferidos** no build real: rota `/fiscal`, menu lateral "Conferência fiscal", link no "Mais" do
celular, seção `#fiscal` em `/empresa`, etapa Fiscal do produto (4 etapas, opcional), bloco fiscal
do Painel, aba "Fila NFC-e" + badges + ações em Vendas e o emissor configurado
(`criarEmissorNFCe()` segue stub `configurado=false`: botão global "Emitir notas pendentes" não
aparece e "Reemitir" avisa "Integração NFC-e não configurada", sem rede). Estados vazios e
permissões cobertos: loja nova mostra "Regime não configurado" em `#fiscal` e "Cadastro incompleto
(7)"; produto sem classificação fiscal (placeholders `DADO-CONTADOR-*` no banco de teste) salva
com a etapa Fiscal vazia; `/fiscal` e a Fila NFC-e aparecem para todos os papéis, com
decisão/gestão só para dono/gerente (caixa e estoquista consultam; gerente decide e resolve).
Ajuste de produto em `src/pages/EmpresaConfig.tsx`: com o bloco `#fiscal` assíncrono, o salto por
âncora podia mudar de altura no meio da rolagem e o indicador caía em "Operação"; um
`ResizeObserver` realinha o destino armado por 2 s (interação manual cancela).
`e2e/app/empresa-redesign.spec.ts` e `equipe-empresa.spec.ts` passaram **sem edição**. E2E T-056
(`e2e/app/vendas-fila.spec.ts`, 6 cenários x 2 projetos = **12/12**): venda do PDV → Conferência
fiscal ("Emitir") → fila como "Nota pendente"; fila vazia + abas Vendas/Caixas; venda com erro
mostra badge e motivo no detalhe; "Reemitir" com emissor desligado avisa e não muda o status;
"Marcar resolvida" com motivo tira a venda da fila e grava `nfce_status`/`nfce_resolucao`; segunda
venda e numeração. Guarda de rota bloqueia NotaaS/Edge Function de emissão e o `afterEach` exige
**zero chamadas** (nunca emissor real no CI). Specs atualizadas: `fiscal-cadastro` (`#fiscal`
visível), `apoio/etapas.ts`, `modais` e `movimentar` (4 etapas), `navegacao` (`/fiscal` nas telas,
menu desktop e "Mais"), `painel-estoque` (bloco fiscal) e `acesso/equipe-papeis` (`/fiscal` e fila
por papel). Unitários: `recursos.test.ts` e `formularios.test.tsx` (4 etapas + teste novo da etapa
Fiscal) = **910/910** em 69 arquivos. Gates do Programador: lint 0; `npm test` 910/910 (36,1 s);
`test:sql` **740/740**; build verde (PWA 26 entradas); `tsc -p e2e` 0; Playwright completo no modo
CI (`--workers=1 --retries=1 --timeout=60000 --max-failures=3`): **265 passou / 0 falhou / 3
pulados legítimos** em 14,0 min, zero retries; `acesso/equipe-papeis` **9/9**. Antes: 258 passou /
3 pulados (261); depois: 265/3 (268). Fronteiras intactas: Edge Functions
`emissor-fiscal`/`webhook-notaas`, gatilho `CADASTRO_FISCAL_PENDENTE`, `worker/` e `.env` sem
mudança; zero custo. Issue #38 comentada pelo Arquiteto.

Validação independente do **QA (T-061, 30/12)** — gates reexecutados do zero em janela
única, **zero flakes**: lint 0; `npm test` **910/910** (69 arquivos, 26,1 s); `test:sql`
**740/740**; build e `tsc -p e2e` verdes; Playwright **completo no modo CI**
(`--workers=1 --retries=1 --timeout=60000 --max-failures=3`) = **265 passou / 0 falhou /
3 pulados legítimos** em 11,8 min, **zero retries**, contra o build de produção nos 2
viewports. Por spec: `vendas-fila` **12**, `empresa-redesign` **10**, `fiscal-cadastro`
**12**, `equipe-empresa` **12**, `navegacao` **30**, `modais` **12**, `lgpd` **4**,
`painel-estoque` **18**, `equipe-papeis` **9**. Escopo **7/7 conforme**: flag e 8 pontos
no build real; fronteiras com `git diff` **vazio** nas Edge Functions, migrations (gatilho)
e `worker/`; trava T-056 confirmada (guarda de rota + `afterEach` com zero chamadas; "Marcar
resolvida" grava `nfce_status`/`nfce_resolucao` conferido por SQL); permissões por papel
(caixa/estoquista só consultam, gerente decide e resolve); regressão T-060 verde **sem
edição** com o `ResizeObserver` conferido; specs editadas com motivo documentado, nenhuma
asserção afrouxada; etapa Fiscal opcional sem classificação. Emissão real segue não
existindo no app (stub desligado, D-9) e bloqueada no servidor. **Gate mecânico: aprovado.**
Laudo: `memoria/laudo-qa-t061-expor-fluxo-fiscal.md`.

Implementação do **T-062 (wire UI → Edge Function `emissor-fiscal`: emissão em homologação pelo
app)** em 30/12 (working tree, sem commit/push, gates do Programador; QA reexecuta do zero):
`src/lib/nfce.ts` — `criarEmissorNFCe()` real: `configurado` = Supabase configurado + sessão
salva em `galpao-sessao` (chave exportada em `src/lib/dados/cliente.ts`; mantém D-9, botão
global só com emissor configurado); `emitir()`/`cancelar()` chamam `sb.functions.invoke('emissor-fiscal')`
com o JWT da sessão (timeout 30 s); o cliente envia só `{acao:'emitir', origem:'venda', origem_id}`
(o servidor monta o payload pelo snapshot do banco e grava o resultado; nenhum segredo no
cliente); `mapearRespostaEmissao` (emitida com chave/QR, pendente 202, nao_configurado,
rejeitada com motivo + pendências, cancelada) e `mapearErroEmissor` (401 sessão expirada, 403 sem
permissão, timeout, rede, relay, motivo/pendências do corpo); `cancelar()` explica que o
cancelamento ainda não existe no `emissor-fiscal` desta etapa (400 "ação não disponível").
`src/lib/dados/vendas.ts` traz `nfce_chave`/`nfce_qrcode` na fila. `src/pages/Vendas.tsx`: botão
global "Emitir notas pendentes" só para dono/gerente com assinatura gravável
(`pode.cancelarVenda && pode.gravavel`) e emissor configurado; resumo separa emitidas / em
processamento (pendente) / com erro, trata emissor não configurado e fila vazia, e chama
`recarregar()` após emitir. `src/components/FilaNFCe.tsx`: "Reemitir" trata `pendente` (toast
"enviada ao emissor" + aviso aguardando SEFAZ) e `nao_configurado`; o detalhe mostra `Chave:` e o
link "Consultar nota (QR Code)" quando o servidor já gravou. **Permissões por papel** preservadas:
caixa/estoquista seguem sem nenhum botão de gestão (botão global também gateado por
papel/assinatura; `acesso/equipe-papeis.spec.ts` ganhou 3 asserções do botão global: caixa não
vê, estoquista não vê, gerente vê; **9/9**). Unitários novos (**+20**): `nfce.test.ts`
(mapeamento de respostas/erros, sessão, chamada só com a origem da venda, cancelamento),
`operacao.test.tsx` (reemitir 202 e chave/QR no detalhe) e `operacoes.test.tsx` (botão global por
papel/assinatura, resumo, fila vazia, emissor desligado). **E2E `vendas-fila.spec.ts` reescrito
(9 cenários x 2 projetos = 18/18)**: a rota `**/functions/v1/emissor-fiscal` é respondida
**localmente** com `page.route(...).fulfill(...)` (registrada depois da guarda: no Playwright as
rotas de página rodam em ordem reversa e o mock vence para a URL exata); **trava T-056 mantida**:
a guarda continua bloqueando e registrando `notaas.com.br` e qualquer `/functions/v1/` fora do
mock, o `afterEach` exige **zero chamadas reais**, e cada cenário com emissor confere URL
`emissor-fiscal`, `Authorization: Bearer <JWT de 3 partes>` (nunca a chave anon), corpo exato
`{acao:'emitir', origem:'venda', origem_id}` e ausência de `ntaas|api_key|service_role|secret`
no corpo. Cenários: pendente após decisão na Conferência (sem rede); "Emitir notas pendentes" no
202 (resumo "0 nota(s) emitida(s), 1 em processamento, 0 com erro."); fila vazia + abas
Vendas/Caixas; erro com badge e motivo no detalhe; Reemitir pela linha com sucesso (chave/QR no
detalhe; o mock replica o efeito do servidor gravando `nfce_status`/`nfce_chave`/`nfce_qrcode`
por SQL); Reemitir pelo detalhe com rejeição (motivo gravado, "Nota com erro"); Reemitir com
pré-requisito pendente 422 (motivo + pendências, segue pendente); "Marcar resolvida" com motivo
(grava `nfce_status`/`nfce_resolucao` conferido por SQL; não chama emissor); segunda
venda/numeração. **Fixture TESTE de homologação** (dado, via SQL no banco local do e2e, nada
hardcoded no app): `{ncm:'TESTE-NCM', cfop:'TESTE-CFOP', cst_csosn:'TESTE-CST', origem:0}` nos
produtos da empresa do teste + `lojas.crt=1` (a venda só fica "Pronta" com NCM/CFOP; matriz do
contador segue pendência do dono). Gates do Programador: lint 0; `npm test` **930/930** em 69
arquivos (27,21 s); `test:sql` **740/740**; build verde (PWA 26 entradas, 1109,23 KiB);
`tsc -p e2e` 0; Playwright completo no modo CI
(`--workers=1 --retries=1 --timeout=60000 --max-failures=3`, 8 projetos, 2 viewports, contra o
build de produção): **274 testes = 271 passou / 0 falhou / 3 pulados legítimos** em 12,0 min,
**zero retries e zero flakes**. Por spec relevante: `vendas-fila` **18**, `equipe-papeis` **9**,
`empresa-redesign` **10** (sem edição), `equipe-empresa` **12** (sem edição), `fiscal-cadastro`
**12** (sem edição). Antes: 265/0/3 (268); depois: 271/0/3 (274) = +6 (3 cenários novos de
`vendas-fila` x 2 projetos). Fronteiras intactas: `git status`/`diff` vazio em
`supabase/functions/` (`emissor-fiscal`/`webhook-notaas` sem edição), `supabase/migrations/`
(gatilho `CADASTRO_FISCAL_PENDENTE` intocado) e `worker/`; nenhum `.env` tocado;
`WHATSAPP_ATIVO=false` e `FISCAL_ATIVO=true` como estavam em `src/lib/recursos.ts`; zero custo;
emissão real/produção seguem bloqueadas por design (emissor só homologação, sem PATCH
`ambiente:1`). Arquivos do T-062: `src/lib/nfce.ts`, `src/lib/nfce.test.ts`,
`src/lib/dados/cliente.ts`, `src/lib/dados/vendas.ts`, `src/pages/Vendas.tsx`,
`src/components/FilaNFCe.tsx`, `src/components/operacao.test.tsx`, `src/pages/operacoes.test.tsx`,
`e2e/app/vendas-fila.spec.ts`, `e2e/acesso/equipe-papeis.spec.ts`, `memoria/estado.json`,
`memoria/historico.md` e este guia. O working tree também contém arquivos de outros agentes fora
do T-062 (Designer, Segurança, plano do Arquiteto e o rascunho antigo `check.mjs`), que não
devem entrar no PR do ciclo.

Implementação do **T-065 (provisionamento NotaaS envia endereço/UF na criação do projeto — achado H-3)** em 30/12 (working tree, sem commit/push; QA reexecuta do zero): formato do campo `endereco` conferido na doc oficial da Org API (`https://docs.notaas.com.br/org-api`, `POST /org/projects`: `endereco.{logradouro, numero, complemento, bairro, cidade, uf, cep}`; `uf` sigla, `cep` só dígitos). `emissao.ts` ganhou `montarEnderecoNotaas(contexto)`: converte o texto livre `lojas.endereco` (convenção "Rua, número, bairro, cidade", com "Cidade/UF" ou "Cidade - UF" e CEP opcional) + coluna `uf` no bloco `endereco`; cada campo só entra quando extraído sem ambiguidade e nada é inventado (cidade não sai do IBGE, UF só sigla válida, CEP só 8 dígitos; campo faltante fica fora do payload; sem endereço/UF o campo `endereco` não é enviado). `montarProjetoDaLoja` passa a incluir `endereco` no payload de criação do projeto. Testes novos: golden files `golden-projeto-notaas-com-endereco.json` e `golden-projeto-notaas-sem-endereco.json` (padrão cobrança-asaas/webhook-cobranca); casos do texto da loja de homologação ("TESTE - Rua Fixture Homologacao, 100, Centro, Joao Dourado/BA" -> logradouro/numero/bairro/cidade/uf BA, sem cep), só UF, sem UF (não deriva do IBGE), "Natal" não vira AL, complemento/CEP, UF inválida; `notaas.test.ts` confere o corpo exato do `POST /org/projects` com e sem endereço; `emissor-fiscal.test.ts` confere o payload entregue ao cliente no provisionamento e a ausência de `endereco` quando a loja não tem dados. Gates do Programador (execução limpa): lint 0; `npm test` **947/947** em 70 arquivos (30,0 s; 1ª rodada com 1 flake em `src/pages/pdv-paginas.test.tsx:905`, arquivo isolado 42/42 e suíte completa reexecutada verde); `test:sql` **740/740**; build verde (PWA 27 entradas, 1112,61 KiB); `tsc -p e2e` 0; `deno check` ok (index/handler/notaas/banco/emissao); Playwright completo modo CI (`--workers=1 --retries=1 --timeout=60000`, 8 projetos, 2 viewports, build de produção): **296 testes = 293 passou / 0 falhou / 3 pulados em 12,7 min, EXIT=0, zero retries/flakes** (294 do produto = 291/0/3 + 2 do arquivo temporário pré-existente `e2e/app/zz-capturas-qa.spec.ts` do QA, que não entra no PR). Fronteiras: só `supabase/functions/emissor-fiscal/` (emissao.ts, testes, 2 fixtures) + registros; sem commit/push; sem emissão real; sem PATCH `ambiente:1`; nenhum segredo lido. Limitação: o cliente NotaaS só faz GET/POST `/org/projects` (nunca atualiza projeto existente), então o projeto `0d3a7743` já criado não é corrigido — o QA provisiona CNPJ fixture novo após o gate para provar que o 422 de UF sumiu.

**Ciclo T-065 fechado pelo QA (30/12, 17:37–18:47 UTC; laudo `memoria/laudo-qa-t062-homologacao-dryrun-recriacao-t065.md`):** gates reexecutados do zero em janela única — lint 0; `npm test` **947/947** (70 arquivos, de primeira, zero flakes); `test:sql` **740/740**; build PWA 27 entradas; `tsc -p e2e` 0; `deno check` ok; Playwright modo CI **293/0/3 (296 testes, 12,4 min, EXIT=0, zero flakes**; inclui 2 do spec temporário untracked `zz-capturas-qa.spec.ts` do QA, **fora do PR**). Escopo conferido (diff confinado, asserções só ganham, fronteiras intactas). Deploy de homologação da function consertada no dev `erp_jd` (v8, registrado, sem commit/push). DryRun com CNPJs fixture novos (lojas TESTE 3/4, raiz 30122600): **422 "Projeto sem UF configurada" EXTINTO** (projetos novos `20c4e03b`/`e035e107` nasceram com endereço/UF; 502 transitório ~80 s na 1ª chamada, H-1); camadas reveladas: **CEP obrigatório** (H-4, NotaaS exige `endereco_cep` 8 dígitos — T-064 deve exigir CEP no cadastro) → **classificação de formato válido** (H-5, `TESTE-*` passa no ERP mas a NotaaS exige CFOP numérico/CSOSN 3 dígitos; fixture `TESTE-CLASS-HOMOLOGACAO-VALIDA` criada) → **200 dry_run SUCCESS** com `ready_to_emit:false`/`certificate_configured:false` → **única camada restante para emissão real = certificado A1** (pendência do dono). Webhook do dono validado: secret confirmado (valor nunca lido — assinatura calculada in-process por function temporária de QA, deletada em seguida); evento assinado **200 processado** (resultado gravado via `fiscal_resultado_registrar` em alvo descartável); dedup **200 duplicado**; falsificado/ausente **401 antes do banco**; alvo expurgado pelo caminho oficial (0 emissões, 0 eventos no fim).

Laudo da última rodada (T-053, link "Empresa"): `memoria/laudo-navegacao-empresa-t053.md` —
diff de 1 linha confirmado, spec sem edição, gates verdes; a cadeia T-052 → T-051 depende do
commit/push desse diff.

Implementação do ciclo da autossuficiência do cliente (T-064 + fatia 1b + T-066 + T-037) em 30/12 (working tree, sem commit/push, gates do Programador; QA reexecuta do zero): **T-064** (issue #46) — cadastro fiscal da loja exige endereço/UF/IBGE/CEP (migration nova `20261230120000_fiscal_cadastro_endereco_cep.sql`: `lojas.cep` com check de 8 dígitos, grant e normalização no gatilho; `app.fiscal_cadastro_pendencias` de 12 args com as 8 mensagens novas exatas; view `fiscal_cadastro_loja` com os 4 campos em `security_invoker`; gatilho `CADASTRO_FISCAL_PENDENTE` e snapshot preservados); tela Empresa com bloco de localização, máscara `formatarCep` e validação local; **fatia 1b** — `emissor-fiscal/emissao.ts` prioriza a coluna `lojas.cep` (só 8 dígitos) sobre o CEP do texto do endereço, com golden files e casos novos. **T-066** (issue #47) — cartão Classificação fiscal em `/empresa` (`#classificacoes`), Nova classificação/Nova versão (registro completo ativo, código travado, confirmação do contador, validação local NCM 8/CFOP 4/CSOSN 3), Histórico somente leitura e vínculo no ProdutoForm (select de versões usáveis + "Copiar códigos para o produto"), sem migration nova. **T-037** (issue #24) — rota `/ajuda` com FAQ de 7 perguntas em `<details>`, item em Mais, `public/ajuda.html` sem JS e link no BoasVindas; `src/lib/contato.ts` vazio: nenhum `wa.me`/`mailto:` no DOM. **E2E novos/atualizados:** `e2e/app/classificacao.spec.ts` novo (6 cenários × 2 projetos = 12 testes), `e2e/app/ajuda.spec.ts` novo (2 cenários × 2 projetos = 4 testes), `e2e/app/paginas-publicas.spec.ts` novo (1 cenário × 2 projetos = 2 testes); `e2e/app/fiscal-cadastro.spec.ts` atualizado (Regra 1): loja nova passa de **7 para 11 pendências**, helper preenche os 4 campos novos, cenário novo de **CEP inválido** (foco no campo, nenhuma chamada ao banco) — 6 → 7 cenários × 2 projetos = 14 testes; nenhuma asserção afrouxada. **Unidade:** `src/lib/fiscal-classificacao.test.ts`, `src/lib/fiscal-cadastro.test.ts`, `src/lib/dados/fiscal.test.ts`, `src/pages/equipe-empresa.test.tsx`, `src/components/formularios.test.tsx`, `src/pages/fluxos-iniciais.test.tsx`, `supabase/functions/emissor-fiscal/emissao.test.ts` e `emissor-fiscal.test.ts`. **SQL:** `test:sql` +9 verificações da migration nova (coluna/check/grant, 12 args, mensagens exatas, normalização, produção bloqueada com hint, upgrade da loja legada, contexto `loja_cep`, snapshot). **Gates finais:** lint 0; `npm test` **968/968 em 71 arquivos (29,47 s)**; `test:sql` **749/749**; build verde (PWA 28 entradas, 1118,64 KiB); `tsc -p e2e` 0; `deno check` exit 0; Playwright completo modo CI (CI=1, `--workers=1 --retries=1 --timeout=60000 --max-failures=3`, 8 projetos, build de produção): **316 testes = 313 passou / 0 falhou / 3 pulados em 14,6 min, EXIT=0, zero retries/flakes (inclui 2 testes do arquivo temporário untracked e2e/app/zz-capturas-qa.spec.ts do QA, fora do PR; produto = 311 passou / 0 falhou / 3 pulados = 314 testes)** (log `gate-e2e-full2.log`); recorte direcionado anterior 12/12 em 53,5 s após corrigir as 2 falhas de `classificacao.spec.ts:88`. Retries/flakes: zero no log (0 linhas de retry/flaky; os 3 pulados são os mesmos legítimos de sempre). Fronteiras intactas: sem commit/push; migrations existentes preservadas; única edição de Edge Function = fatia 1b autorizada; `worker/`, `.env`, `FISCAL_ATIVO`, `WHATSAPP_ATIVO` intocados; nenhum segredo; emissão real/produção bloqueadas.

**GATE DO QA — ciclo da autossuficiência (30/12, reexecução do zero, laudo `memoria/laudo-qa-autossuficiencia-t064-t066-t037.md`):** lint 0; `npm test` **971/971 em 71 arquivos (31,84 s)** — delta 968→971 reconciliado no laudo com evidência (3 testes da camada de dados do T-066 em `src/lib/dados/fiscal.test.ts` acrescentados às 17:04, após as rodadas 968 do Programador de 16:57/17:02; mesmos 71 arquivos, nenhum arquivo de produto mudou depois das 17:04); `test:sql` **749/749**; build verde (PWA 28 entradas, 1118,64 KiB); `tsc -p e2e` 0; `deno check` 0; Playwright completo modo CI destacado até o fim: **316 testes = 313 passou / 0 falhou / 3 pulados em 13,7 min, veredito `passed`/`failedTests: []` do próprio Playwright (≙ EXIT=0), zero flakes** (2 testes do `zz-capturas-qa.spec.ts` do QA fora do PR; produto = 311/0/3 = 314; specs do ciclo 32/32). Nota de execução: a suíte da sessão anterior sobreviveu ao encerramento e foi anulada (3 falhas/78 não rodaram = artefato da limpeza de servidores órfãos 5180/5182, não defeito de produto); a rodada válida rodou 17:45–17:58 com as portas livres, disparada via `Start-Process`. Escopo 4/4 conforme às specs (T-064 + fatia 1b, T-066, T-037, fronteiras; golden do T-065 já continha o CEP e o payload da coluna é idêntico, provado por `toEqual`; imutabilidade da classificação sem UPDATE/DELETE; zero `wa.me`/`mailto:` no DOM; flags/worker/migrations intactos; dryRun opcional não executado — payload já provado pelos golden files). **GATE MECÂNICO: APROVADO — todos os gates verdes na reexecução independente + escopo conforme.** Próximo: Arquiteto espelha o laudo nas issues #46/#47/#24 e publica um PR por tópico.

O E2E completo roda no CI com **retries** e **2 workers**. Localmente, para investigar
falhas, use `--workers=1` e um projeto por vez:

```powershell
npx playwright test e2e/app/importar.spec.ts --project=app-computador --workers=1
```

## 2. Comandos obrigatórios (ordem)

```powershell
npm run lint
npm test
npm run test:sql
npm run build
npm run test:e2e:smoke   # fluxos principais
npm run test:e2e:ci      # CI, com retries
```

`npm run test:tudo` encadeia build + testes unitários + SQL + E2E.

## 2.1 Emissão fiscal em homologação (T-048, P3–P5) — plano de testes do QA

O dono registrou `NOTAAS_ORG_API_KEY_DEV` nos secrets do Supabase e pediu o teste
de emissão para a loja de teste. **Verificado em 16/12: a emissão ainda não pode
rodar** — o emissor (P3/P4) não existe, as migrations fiscais não estão aplicadas
no dev e a loja de teste não tem dados fiscais (a UI do cadastro fiscal está em
implementação). A bateria completa que o QA executa quando cada peça chegar —
golden files (autorizada, rejeitada, duplicada, timeout, cancelamento), provas
SQL do cofre `fiscal_credenciais`, e2e com emissor mockado, sequência real de
homologação começando pelo `dryRun` (dispensa certificado, custo zero) e os gates
por passo — está definida em `memoria/plano-testes-emissao-homologacao.md`.
Baseline de cobertura pós-P2 (sem regressão): 96,27 st / 90,62 br / 95,12 fn /
97,68 lin, todas as pastas ≥85.

## 3. Cobertura por área

### Regras puras (Vitest)

- `src/lib/regras.test.ts`: alertas de validade, FEFO, reposição, filtros e períodos.
- `src/lib/relatorio.test.ts` e `exportar/`: Excel/PDF e filtros do relatório.
- `src/lib/resultado.test.ts` (T-036): faturamento só de venda concluída, CMV por custo do
  snapshot, item sem custo fora do CMV e contabilizado no aviso, margem com faturamento 0 e
  agregação de dois itens do mesmo produto.
- `src/lib/importacao.test.ts`: CSV com `;`, vírgula e tab, aspas/quebra de linha,
  números brasileiros, datas, aliases de cabeçalho, duplicidade e modelo.
- `src/lib/paginacao.test.ts`: fatias, limites e lista vazia.
- `src/pdv/*.test.ts`: venda, sincronização idempotente e conflitos.

### Banco/RLS (PGlite)

`npm run test:sql` cobre, entre outros:

- isolamento entre empresas (matriz automática, inclusive `erros_cliente`);
- papéis dono/gerente/estoquista/caixa e convites;
- catálogo, estoque por lote, FEFO, histórico imutável e correções;
- importação de catálogo: linha inválida não derruba o arquivo, saldo inicial,
  categoria automática, ponto de pedido e bloqueio para caixa;
- monitoramento: insert pelo próprio usuário, leitura por dono/gerente e isolamento;
- **fila NFC-e**: o motivo do erro persiste na venda, o dono marca como resolvida (motivo
  gravado e erro limpo), status desconhecido é recusado pelo CHECK, `resolvida` exige motivo
  (≥ 3 caracteres), o **caixa não resolve** a fila, o **UPDATE direto na venda é negado**
  (`permission denied`) e outra empresa não altera nem vê a fila;
  - a escrita passa por `public.salvar_nfce` e `public.marcar_nfce_resolvida` (SECURITY DEFINER,
    com checagem de papel/empresa/loja/assinatura) — a tabela `vendas` **não** tem UPDATE para
    o app;
  - **venda cancelada**: não recebe emissão ("Esta venda está cancelada."), a tentativa não altera
    nada, não volta para a fila de emissão (`listarVendasPendentes` exige `status = 'concluida'`) e
    o cancelamento da **nota** continua permitido;
- **custo e lucro (T-036)**: o item da venda guarda o **custo do momento** (snapshot de
  `produtos.custo_ultimo`); produto sem custo fica `null`; mudar o custo depois **não** altera o
  item antigo;
- assinatura, expurgo e visitante sem login.

> **Lacuna conhecida (T-036):** o `test:sql` do ciclo cobre só 3 das 6 provas do laudo. As demais
> (snapshot imutável depois de mudar o custo, trigger `SECURITY DEFINER` com `search_path = ''`,
> item avulso, RLS multiempresa e a matriz de papéis no banco) foram verificadas pelo QA em script
> temporário — ver `memoria/laudo-custo-lucro.md` §2. Vale transformer em casos permanentes.

### Login e captcha (T-058 — Cloudflare Turnstile)

- `src/components/Turnstile.test.tsx`: com site key, injeta o `api.js` **uma única vez** e chama
  `render` com `sitekey`/`language: 'pt-BR'`/`theme: 'auto'`; o token chega ao pai pelo callback;
  **expiração limpa o token e renova o desafio sozinha** com o aviso exato; erro/timeout mostram
  "Tentar de novo" sem travar; `resetar()` da ref chama `turnstile.reset` (e refaz o widget se a
  API reclamar); desmonte não quebra. Script que nunca carrega → aviso, sem throw.
- `src/components/Turnstile.desligado.test.tsx`: **sem `VITE_TURNSTILE_SITE_KEY` o componente
  renderiza `null` e não injeta script** — o login fica idêntico ao de antes (CI sem key por
  design; nenhum spec E2E precisou mudar).
- `src/pages/Login.captcha.test.tsx`: botão desabilitado até o token existir; **qualquer falha de
  submit limpa o token e chama `resetar()`** (token de uso único); token mantido ao trocar de
  modo e usado na recuperação; cadastro sem confirmação de e-mail não repete `entrar()` com
  token já gasto; nome validado antes de gastar o token.
- `src/lib/dados/sessao.test.ts`: com `captchaToken` afirma `options.captchaToken` nas 3 chamadas
  (`signInWithPassword`/`signUp`/`resetPasswordForEmail`); **sem token o contrato antigo segue
  intacto**; erro `/captcha/i` traduzido.
- `servidor-local/supabase-local.test.ts`: corpo com `gotrue_meta_security` **não muda nenhuma
  resposta** de `/signup`, `/token` e `/recover` — zero mudança de rota no servidor local (P4).
- **P6 com a site key real (15/12, QA + Teste, laudo §6):** os 4 POSTs de autenticação
  saíram com `captcha_token` real observado na rede (`signup`, `recover` e os dois
  `token` — este com **tokens distintos** entre a tentativa de senha errada (400) e a
  certa, provando o reset de uso único); bloqueio de `challenges.cloudflare.com` mostra
  o aviso exato + "Tentar de novo" que recarrega o widget sem reload; a11y completa
  (região rotulada, `aria-live`, altura 72px, Tab até o widget, 375px sem rolagem
  horizontal); **bundle sem key = zero** `challenges.cloudflare.com`, **com key =**
  script + key presentes. Vigias para o futuro: o desafio real **não resolve em
  Playwright/CDP nesta máquina** (WARP ativo — validar com widget real no navegador
  embutido ou humano), e o widget renderiza em **shadow DOM fechado** (locator de
  `iframe[src*=challenges…]` nunca acha; usar a altura da caixa). Build local sem
  `VITE_SUPABASE_URL` **poda o app inteiro** no minificador (só a tela "Sistema sem
  configuração" sobrevive) — greps de bundle exigem as envs de build configuradas.

### Telas (Playwright)

- `e2e/app/produtos.spec.ts`: catálogo, detalhe de lotes, mínimo persistido. O cadastro é
  preenchido em **etapas** (`e2e/apoio/etapas.ts` → `etapaProduto`/`salvarProduto`):
  a ordem é lida do próprio app (`ol[aria-label="Etapas"]`) e o save acontece na
  **última etapa existente** (3 com `FISCAL_ATIVO=false`, 4 com a fiscal ativa) —
  o helper nunca fixa a lista (T-055 §3).
- `e2e/app/painel-estoque.spec.ts`: Painel pós-redesign (T-055, D1-D4) — banner
  "Produtos com saldo" lido no parágrafo inteiro ("10 de 12 cadastrados";
  `getByText` resolvia só o `<span>` interno), navegação assertada no link
  "Ver disponibilidade" **da seção** "Produtos e disponibilidade" (há dois no
  Painel), cap de 5 em "Atenção na loja" com ordem por situação e **cor no
  badge** (`#DC2626`/`#D97706` — as classes `linha-*` são da tabela do
  Estoque, não do card), o 1º vencendo do card amarrado ao `?filtro=vencendo`
  **ordenado por validade**, `[data-mov]` = lista de movimentações (5 hoje) e
  o card "Resumo de hoje" pela região nomeada (D4). Celular: atalhos da grade
  inferior escopados pelo vizinho "Escanear baixa" (o card "Ações rápidas" tem
  outro link "Entrada").
- `e2e/app/equipe-empresa.spec.ts`: troca de empresa (T-055, D1) — empresa nova
  (mercadinho) mostra **"0 de 1"**: o RPC `criar_empresa` chama
  `app.seed_segmento`, que semeia o produto "Diversos" (migration do PDV);
  volta à de exemplo lendo "10 de 12" no parágrafo do banner. "Tempo real":
  busca da 1ª aba deve sobreviver ao boot do app na 2ª aba (gate do defeito
  D-B; `toHaveCount(1)` antes dos textos).
- `e2e/app/servicos.spec.ts`: OS de ponta a ponta — recebimento em **3 etapas**
  (Cliente → Aparelho → Problema e prazo) com validação por etapa e dados preservados ao
  voltar (`continuarEtapa`/`voltarEtapa`), comprovante em 80 mm, total em centavos, pagamento
  com campo vazio e entrega com recibo. O histórico em linha tem teste próprio: etapa atual com
  `aria-current="step"`, detalhe expansível com data/autor e o diagnóstico preservado ao enviar
  o orçamento pelo CTA do topo.
- `e2e/app/modais.spec.ts`: valida que o cadastro de produto usa **etapas fixas**
  (`data-modal-subcabecalho`), que os dados não se perdem ao avançar/voltar e que o erro de
  validação foca o campo certo, além das medidas do modal em várias telas.
- `e2e/app/importar.spec.ts`: CSV com saldo inicial e erro por linha.
- `e2e/app/navegacao.spec.ts`: telas abrem sem erro, menu leva a todas elas e o menu
  lateral **recolhe/expande** (trilho de 76 px, `aria-expanded`, navegação por ícone,
  preferência preservada no recarregar). No celular o teste do menu lateral é pulado.
- `e2e/app/inventario.spec.ts`: contagem por lote, ajuste no lote correto e rascunho.
- `e2e/app/lgpd.spec.ts`: exportação JSON e páginas públicas.
- `e2e/app/estoque-repor.spec.ts`: chip, tabela e lista de compras iguais.
- `e2e/app/vendas-fila.spec.ts`: **fila NFC-e** (aba "Fila NFC-e" em Vendas) —
  1. venda feita no PDV aparece na fila como pendente (e o resumo "N pendentes · M com erro");
  2. venda com `nfce_status='erro'` mostra o badge "Nota com erro" e o detalhe do erro no modal;
  3. "Reemitir" com o emissor desligado avisa "Integração NFC-e não configurada" e **não** muda o
     status — o aviso aparece **também dentro do modal de detalhe**;
  4. "Marcar resolvida" com motivo tira a venda da fila, mostra a tela de vazio e o estado
     terminal "Nota resolvida" na lista normal de vendas.
  - Semeia pelo banco do teste (`supabase.servidor.sql`), filtrando por `empresa_id` **e** `numero`
    — sem o `empresa_id`, o seed atinge as vendas das outras empresas do worker.
- `e2e/app/resultado.spec.ts` (T-036): **custo e lucro** —
  1. produto com custo R$ 10 e preço R$ 20, vendido 2 un → o card "Resultado de hoje" do Painel
     mostra Faturamento R$ 40,00, Lucro R$ 20,00 e margem 50%;
  2. Relatórios no período: a aba "Lucro" (título "Resultado") mostra os mesmos KPIs e a linha do
     produto;
  3. produto sem custo: o aviso "Itens sem custo cadastrado neste período" aparece e o item fica
     fora do CMV;
  4. venda cancelada não entra no faturamento;
  5. o Excel baixado tem a planilha "Resultado" com os KPIs e a linha do produto.
  - A **matriz de perfis** (dono/gerente/estoquista/caixa), a conferência do PDF e o layout a
    390 px foram verificados pelo QA em spec temporária — ver `memoria/laudo-custo-lucro.md` §3.
- Demais projetos: PDV offline, câmera, PWA, acesso/convites e servidor local.

## 4. Como rodar um teste isolado

```powershell
npx vitest run src/lib/importacao.test.ts
npx vitest run -t "importação"
npm run test:sql
npx playwright test e2e/app/inventario.spec.ts --project=app-computador --workers=1
npx playwright test e2e/app/importar.spec.ts --project=app-celular --workers=1
npx playwright test e2e/app/vendas-fila.spec.ts --workers=1
npx playwright test e2e/app/resultado.spec.ts --workers=1
npx playwright test e2e/app/servicos.spec.ts --project=app-computador --workers=1
npx playwright test e2e/app/modais.spec.ts --project=app-computador --workers=1
```

Para ver o relatório: `npm run test:e2e:relatorio`.

## 5. Checklist de PR

- [ ] `npm run lint` verde.
- [ ] `npm test` verde.
- [ ] `npm run test:sql` verde (se tocou migrations/regras).
- [ ] `npm run build` verde.
- [ ] Playwright direcionado do fluxo alterado, com `--workers=1`.
- [ ] Nenhuma migration repetida/renomeada; `grant execute` revogado de `anon` quando
      a função é autenticada.
- [ ] `grant update` novo conferido com o gate de papel: quem escreve direto no banco
      tem o mesmo papel que a tela permite (ver `memoria/laudo-qa-fila-nfce.md`, D-2).
- [ ] Funções `SECURITY DEFINER` novas conferem papel **e** estado do registro (venda cancelada,
      nota já resolvida), não só empresa/loja.
- [ ] Seed de teste filtra por `empresa_id` (o banco é compartilhado por worker).
- [ ] Números em pt-BR **em todo lugar**, inclusive nos exports (vírgula decimal): a margem com
      casa decimal saía com ponto no Painel, no Excel e no PDF — passar **`formatarNumero`** em
      qualquer número exibido (ver `memoria/laudo-custo-lucro.md`, D-1).
- [ ] Caso com **casa decimal** no teste, não só com inteiro: margem de 50% não evidencia erro de
      separador decimal (o spec do repo usa 50%; o QA testou 66,7% por script próprio).
- [ ] Tela que mostra dinheiro (lucro, margem, faturamento): conferir **quem** enxerga, perfil por
      perfil — o caixa enxerga hoje, e a decisão é do dono do produto (ver o mesmo laudo, §3).
- [ ] Textos e estados de erro em português; sem `console.log` esquecido.
- [ ] Documentação (`README.md`, `DOCUMENTACAO_ERP.md`, `PILOTO.md`) e
      `memoria/estado.json` atualizados quando o comportamento mudar.

## 6. Dívidas conhecidas

- **D-A (crítico, T-055, Programador): o wizard de produto não salva com
  `FISCAL_ATIVO=false`** — `ProdutoForm.tsx` `enviar()` só salva na etapa
  `fiscal`; com a flag desligada a última etapa é Estoque e o botão "Salvar"
  vira no-op (sem toast, sem erro, diálogo aberto). Flag commitada em
  `52cb279` (24/11) na saas: o cadastro/edição de produto está quebrado no
  HEAD publicado e, se o deploy segue a branch, no site. Bloqueia 10 specs
  (produtos ×4, resultado ×5, movimentar:179) × 2 projetos. Prova e correção
  sugerida: `memoria/laudo-p0-t055.md` §3.
- **D-B (médio, T-055, Programador/PO): abrir o app numa 2ª aba reinicia a
  1ª** — o efeito `[usuario]` em `Rotas` (`App.tsx`) zera `ehSuperAdmin` a
  cada evento de sessão cross-tab do supabase-js e desmonta o app inteiro por
  ~200 ms; o que o operador digitou (buscas, formulários) se perde. Regressão
  dos commits super-admin de 18/11. Bloqueia "Tempo real" ×2 projetos. Prova:
  mesmo laudo, §2.
- **`navegacao.spec.ts:51` vermelho no HEAD publicado (`f00de32`) desde 24/11**: o item
  "Empresa" saiu do menu lateral no commit `52cb279`. **Corrigido no ambiente local pelo
  T-053** (1 linha em `src/components/Layout.tsx`; navegacao verde 27+1 no QA de 10/12) —
  enquanto o commit/push da cadeia não subir, o workflow "Testes" segue vermelho no GitHub
  e a proteção de branch do T-052 bloqueia qualquer push, inclusive o commit isolado da
  flag (T-051). Prova: `memoria/laudo-navegacao-empresa-t053.md`.
- Suíte E2E completa instável com workers padrão; usar retries no CI e `--workers=1`
  ao depurar.
- Sem `@testing-library`: componentes são validados por Playwright, não por teste
  unitário de render.
- Restauração do Supabase de produção ainda não ensaiada.
- Emissão real de NFC-e ainda não existe (emissor é stub): os caminhos
  `erro → emitida` e `erro → erro` não são cobertos de ponta a ponta.
