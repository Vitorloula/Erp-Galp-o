# Laudo QA — DryRun de homologação com o token de organização novo (passo 1 da sequência 3.4, T-048/T-062)

**Data:** 30/12/2026, 16:26–16:30 UTC · **QA:** execução direta no dev `erp_jd` (`vaihnxmwuouztvdojnyv`) · **Disparo:** dono atualizou `NOTAAS_ORG_API_KEY_DEV` às 16:20 UTC (valor não lido por ninguém; só nome/data confirmados).
**Plano:** `memoria/plano-testes-emissao-homologacao.md` §3.4 passo 1 (dryRun, custo zero, sem certificado, sem nota). **Laudo base do procedimento:** `memoria/laudo-qa-p3-p4-t048.md`.
**Adendo 30/12 17:06 UTC (recriação do cadastro com localização, pedido do dono seq 2038):** ver `memoria/laudo-qa-t062-homologacao-dryrun-recriacao.md` — loja nova com UF/IBGE e CNPJ `20251230000130` provisionou projeto NotaaS novo, mas a NotaaS **não deriva UF do codigoMunicipio** (achado H-3) e o 422 de UF persiste; correção é `montarProjetoDaLoja` enviar `endereco` (código) ou o dono completar o endereço do projeto novo no Dashboard.

## 1. Resumo em uma linha

O token de organização novo **autenticou na NotaaS e resolveu o 422 de emitente CPF**; o dryRun agora avança até a própria NotaaS e para numa **nova pendência externa**: **422 "Projeto sem UF configurada. Configure o endereço em Configurações."** — determinístico, do projeto do emitente (não do payload TESTE).

## 2. Procedimento executado (mesmo caminho do app)

- **Usuário:** JWT da conta fixture `teste-qa@example.com` (dono da empresa TESTE QA), obtido por `POST /auth/v1/token` (senha da conta fixture redefinida via SQL/bcrypt; valor não registrado em nenhum arquivo/chat; procedimento repetível).
- **Venda:** 01-000002 da loja TESTE QA (id `01a1d714-6921-7e01-9812-c328768fc982`): R$ 20,00, 1× Glifosato 480 SL (unidade L), pagamento forma 01, `nfce_decisao=emitir`, `nfce_status=pendente` na fila.
- **Classificação fixture (autorização seq 703, tudo marcado TESTE):** `fiscal_classificacao` "TESTE-CLASS-HOMOLOGACAO" v1 ativa, vigente desde 29/12/2026, CRT 1 / simples_das (casando com a loja), NCM `TESTE-NCM`, CFOP `TESTE-CFOP`, CST/CSOSN `TESTE-CST`, origem 0; `produtos.classificacao_fiscal_id` ligado aos 2 produtos da empresa; `produtos.ncm/cfop/cst_csosn/origem` plantados com os mesmos valores TESTE (padrão do e2e).
- **Snapshot fiscal:** registrado limpo pela Edge Function (níveis documento + item, `pendencias=[]`, `obrigacoes_ativas=true`).
- **Invocação:** `POST /functions/v1/emissor-fiscal` com `Authorization: Bearer <JWT>` e corpo `{acao:'emitir', origem:'venda', origem_id, dry_run:true}`.

## 3. Respostas exatas (4 invocações)

| # | Hora (UTC) | Chamada | HTTP | Corpo exato |
|---|---|---|---|---|
| 1 | 16:28 | venda dryRun (1ª) | 502 | `{"status":"falha","erro":"Projeto não encontrado ou inativo."}` |
| 2 | 16:29 | venda dryRun (2ª) | 422 | `{"status":"rejeitada","erro":"Projeto sem UF configurada. Configure o endereço em Configurações."}` |
| 3 | 16:29 | `dry_run_fixture` (payload NCM 84713012/CFOP 5102 válidos) | 422 | idem, idêntico |
| 4 | 16:29 | venda dryRun (3ª) | 422 | idem, idêntico |

- **#1 é transitório:** foi a primeira chamada logo após o provisionamento (API key de projeto recém-criada); as seguintes passam da resolução do projeto e param na UF. Provável propagação da chave na NotaaS.
- **#3 isola a causa:** o fixture usa NCM/CFOP de formato válido e devolve o MESMO 422 → o bloqueio é do **projeto do emitente** (sem UF/endereço), não da classificação TESTE.

## 4. O que cada camada provou

- **Autenticação NotaaS com o token novo: VERDE.** A Edge Function listou `/org/projects` (com a chave antiga de projeto esse endpoint era recusado), achou o projeto do CNPJ `19131243000197` (id NotaaS `2bebef9b-316e-4433-87eb-07572d024d80`), criou API key de projeto e gravou a credencial no cofre `fiscal_credenciais` (finalidade `loja`, ambiente `homologacao`). Depois do fixture, o cofre tem também a linha `fixture_homologacao` apontando ao mesmo projeto.
- **422 anterior (CPF/Produtor Rural sem IE): RESOLVIDO.** A NFC-e agora é submetida como emitente CNPJ PJ; a NotaaS parou de pedir `inscricao_estadual` para Produtor Rural CPF.
- **JWT/permissões do usuário: VERDE.** Caminho inteiro com o JWT do dono da empresa teste (contexto, loja, assinatura gravável, snapshot, cofre, emissão) — o mesmo caminho que o app chama.
- **Snapshot fiscal: VERDE** com a fixture TESTE (zero pendências).
- **Schema/readyToEmit: PARCIAL.** A validação da NotaaS para no emitente sem UF; `readyToEmit`/`certificateConfigured` ainda não foram revelados (o bloqueio vem antes). Próxima camada provável: certificado A1 (o diagnóstico NFS-e de 16/12 mostrou `ready_to_emit:false`, `certificate_configured:false`).

## 5. Nova pendência externa (dono) — a que o dryRun revelou

1. **Configurar o endereço/UF do projeto NotaaS do CNPJ 19131243000197** (id `2bebef9b-316e-4433-87eb-07572d024d80`) no Dashboard NotaaS (Configurações → Dados da Empresa/endereço). A NotaaS rejeita qualquer emissão — mesmo dryRun — com o 422 acima até isso estar preenchido.
2. **Complemento ERP:** a loja TESTE QA está **sem endereço/UF/IBGE** no ERP (`lojas.endereco/uf/cod_municipio_ibge` null). O provisionamento (`montarProjetoDaLoja`) só envia município IBGE quando preenchido — e como o projeto **já existia** na org (achado por CNPJ), o emissor não o atualiza: a correção direta é no Dashboard. Preencher o endereço da loja na tela Empresa deixaria futuros provisionamentos completos.
3. Pendências já conhecidas que seguem: certificado A1/procuração (para emissão real), `NOTAAS_WEBHOOK_SECRET_DEV` + URL no Dashboard (resultado automático na fila), matriz/classificações reais do contador.

## 6. Estado do banco após o teste (verificado)

- `fiscal_credenciais`: 2 linhas (loja + fixture_homologacao), ambas projeto `2bebef9b-…`, ambiente homologacao, ativas (só metadados consultados; `api_key` jamais selecionada).
- `fiscal_emissao`: **0 tentativas** (dryRun não cria tentativa nem grava resultado).
- Venda 01-000002: segue `pendente`/`emitir`, sem `nfce_erro`, sem chave — exatamente como antes (nenhuma emissão real).
- **invoiceId: nenhum** (dryRun não enfileira nota; custo zero).
- Loja segue `ambiente_fiscal=homologacao` (nenhum PATCH ambiente:1).

## 7. Preparação de dados de teste executada no dev (tudo marcado TESTE, fácil de trocar)

- Classificação fixture plantada e ligada aos 2 produtos (Glifosato + Adubo).
- Snapshot da 1ª tentativa (congelado com pendência "Produto sem classificação fiscal aprovada pelo contador/matriz") **expurgado pelo caminho oficial do schema** (postgres + `set local app.expurgo`) e re-registrado limpo pela invocação seguinte. Motivo: o snapshot é histórico imutável e idempotente por documento; sem expurgo a venda 2 ficaria presa ao snapshot pendente para sempre.
- `assinaturas.trial_ate` da empresa fixture estendido para 2027-01-29 (o caminho com JWT do usuário exige assinatura gravável; o trial vencia 27/11 e o estado era `suspensa`).
- Senha da conta fixture `teste-qa@example.com` redefinida via SQL (bcrypt `crypt/gen_salt`); valor não registrado; redefinir da mesma forma quando precisar entrar de novo.
- **Nota para a emissão real:** o snapshot da venda 2 está congelado com a classificação TESTE (imutável por design). Quando a matriz real do contador entrar, usar uma venda nova para gerar snapshot novo.

## 8. Achados

- **H-1 (transitório):** 1ª chamada pós-provisionamento devolveu 502 "Projeto não encontrado ou inativo."; retry resolve. Se reaparecer, tratar com um único retry (o emissor já consulta status antes de reemitir; dryRun não tem risco).
- **H-2 (lacuna de cadastro, para Produto/Arquiteto):** o cadastro fiscal da loja dá `situacao=completo` **sem endereço/UF/IBGE**, mas a NotaaS exige UF do emitente. Avaliar exigir endereço/UF (e IBGE) no cadastro fiscal da loja antes da emissão real, ou documentar que essa configuração vive no Dashboard NotaaS.

## 9. Restrições cumpridas

DRY-RUN somente (nenhuma emissão real, nem em homologação); sem PATCH ambiente:1; nenhum segredo lido, impresso ou colado (cofre consultado só em metadados); custo zero; nenhum arquivo de produto/spec do repo editado (escrita somente em `memoria/` + dados de teste no banco dev); sem commit/push.

## 10. Próximos passos

1. Dono configura UF/endereço do projeto no Dashboard NotaaS.
2. QA re-executa este dryRun (passo 1): espera-se revelar `readyToEmit`/`certificate_configured` (provável próximo bloqueio: certificado A1).
3. Emissão real de homologação (passo 2 da sequência 3.4) segue **AGUARDANDO aceite explícito do dono + certificado**.
4. Webhook (`NOTAAS_WEBHOOK_SECRET_DEV` + URL no Dashboard) segue pendência do dono para o resultado automático na fila.
