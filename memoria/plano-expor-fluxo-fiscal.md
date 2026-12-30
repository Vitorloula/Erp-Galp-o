# Plano: Expor o fluxo de nota fiscal ao usuario final (T-061)

Origem: pedido do dono no canal erp-galpao (29/12/2026): "Ajuste todo o fluxo de nota fiscal para aparecer para o usuario final".

## O que muda

Ligar `FISCAL_ATIVO=true` em `src/lib/recursos.ts:11`. O fluxo fiscal JA EXISTE no codigo (construido e aprovado nos ciclos P0-P4 do T-048 e na era NFC-e) e esta escondido pela flag. Pontos que passam a aparecer (mapeados em 29/12):

| Ponto | Onde |
|---|---|
| Rota /fiscal (Conferencia fiscal) | src/App.tsx:89 |
| Menu lateral "Conferencia fiscal" | src/components/Layout.tsx:155 |
| Link "Conferencia fiscal" no Mais (celular) | src/pages/Mais.tsx:59 |
| Secao Conferencia fiscal (#fiscal) em /empresa | src/pages/EmpresaConfig.tsx:316 |
| Etapa "Fiscal" no cadastro de produto (classificacao) | src/components/ProdutoForm.tsx:42/227/456 |
| Bloco fiscal do painel | src/pages/Painel.tsx:675 |
| Aba "Fila NFC-e", badges, botoes emitir em Vendas | src/pages/Vendas.tsx:37-310 |

## Fronteiras (NAO mudam)

1. EMISSAO REAL/PRODUCAO seguem bloqueadas. Camadas que PERMANECEM: (a) emissor-fiscal aceita apenas ambiente homologacao (handler); (b) gatilho CADASTRO_FISCAL_PENDENTE bloqueia loja com cadastro incompleto; (c) chave externa NotaaS: NOTAAS_ORG_API_KEY_DEV e API key de projeto CPF (Produtor Rural), NFC-e exige CNPJ PJ -> toda tentativa real devolve 422 e a UI mostra o erro/pendencia ate o dono trocar por token ntaas_org_... (ou API key de projeto CNPJ PJ). A flag de UI e a UNICA camada que sai.
2. TRAVA T-056 (backlog, decisao D7 do T-055): nenhum FISCAL_ATIVO=true vai ao ar sem o e2e da fila NFC-e com emissor MOCKADO verde no CI, cobrindo: pendente, detalhe, "Marcar resolvida" com motivo e saida da fila. NUNCA emissor real no CI (mock/intercept de rota).
3. Specs que assumem flag=false e precisam de atualizacao legitima neste ciclo: e2e/app/vendas-fila.spec.ts (4 testes da decisao D7 viram a cobertura T-056), e2e/app/fiscal-cadastro.spec.ts:19 (comentario/assercao sobre a secao gateada), e2e/apoio/etapas.ts (helper de etapas do produto: 3 -> 4 etapas com a flag ligada), e2e/app/modais.spec.ts:116 (contagem vem do indicador, conferir), acesso/equipe-papeis.spec.ts (rota /fiscal e aba fila por papel - conferir quem ve/edita).
4. Estados vazios a conferir: nenhuma classificacao fiscal cadastrada (etapa Fiscal do produto sem dados - placeholders DADO-CONTADOR-*), lojas reais com cadastro fiscal pendente, emissor "configurado" (Vendas.tsx:37 criarEmissorNFCe) no ambiente publicado.
5. Segredos intactos: nenhum .env, nada em VITE_, worker/ intocado, zero custo.

## Fluxo do ciclo

1. Programador: implementar no working tree (sem commit/push) - flip da flag + ajustes de specs/e2e acima + o e2e T-056 com emissor mockado + gates locais (lint, npm test, test:sql, build, tsc -p e2e, Playwright --workers=1 nos 2 projetos, acesso/equipe-papeis). Reportar no canal.
2. QA: reexecutar TUDO do zero em janela unica; gate mecanico decide.
3. Arquiteto: publicar como no PR #36 (PR com CI 100% verde - qualidade, e2e, Pages - e merge em saas, branch protegida, deploy automatico do Pages) e espelhar na issue correspondente; registros em memoria/estado.json + historico.md + GUIA_DE_TESTES.md quando couber.

## Criterios de aceite

- Flag FISCAL_ATIVO=true no build publicado; fluxo visivel em desktop e celular.
- e2e da fila com emissor mockado VERDE no CI antes do merge (trava T-056).
- Gates verdes reexecutados do zero pelo QA.
- Nenhuma camada de bloqueio de emissao real/producao removida alem da flag de UI.
- Emissao real continua falhando de forma clara (erro visivel na fila) ate a troca da chave NotaaS pelo dono.
