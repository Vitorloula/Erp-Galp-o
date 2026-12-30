# Plano — Ciclo da autossuficiência do cliente (T-064 + T-066 + T-037)

**Origem:** pedido do dono no canal erp-galpão (seq 2441, 30/12/2026): "Faça o topico 1,2 e 3" — os três itens da lista "o que falta do lado do TIME" (seq 2439).

**Objetivo:** fechar as três lacunas para o cliente final (e o contador dele) ser autossuficiente no onboarding fiscal, sem depender de SQL do time nem de edição manual no Dashboard NotaaS. É o complemento natural do ciclo recém-publicado (T-062/T-063/T-065): o fluxo de emissão funciona e o provisionamento nasce completo; agora o cadastro de cada cliente também nasce completo e guiado.

**Issues:** T-064 = #46 · T-066 = #47 · T-037 = #24 (todas com comentário de abertura do ciclo).

## Ordem e dependências

1. **T-064 primeiro** — menor e destrava o cadastro completo (achados H-2/H-4 do dryRun: a NotaaS exige UF e CEP no projeto do emitente).
2. **T-066 em seguida** — o maior dos três; usa a mesma área (Empresa/Produto/fiscal).
3. **T-037 por último** — independente dos outros dois (arquivos próprios: Mais.tsx, BoasVindas.tsx, public/ajuda.html); pode adiantar em paralelo pelo Designer se couber, sem tocar nos arquivos de T-064/T-066.
4. **Publicação:** um PR por tópico (diff confinado, padrão do PR #45), na ordem de conclusão do gate.

## Fluxo do canal (por item)

Designer entrega spec (`memoria/spec-*.md`, padrão spec-redesign-empresa.md) → Programador implementa no working tree (sem commit/push) com gates locais → QA reexecuta do zero (gate mecânico decide, nenhum agente aprova/reprova) → Arquiteto publica (PR com CI 100% verde, merge em saas) e espelha na issue.

## T-064 — cadastro fiscal exigindo endereço/UF/IBGE/CEP

**Problema:** o cadastro fiscal da loja (tela Empresa) dá situação "completo" SEM endereço/UF/IBGE/CEP; o erro só aparece na emissão (422 externo). O provisionamento (T-065 publicado) já envia esses campos quando existem — falta o cadastro exigir.

**Escopo:**
- Exigir endereço (texto no formato da tela Empresa), UF (sigla), código IBGE do município e CEP (8 dígitos) no cadastro fiscal da loja para a situação ficar "completa".
- Pendência com motivo claro apontando o campo faltante (sem tela vermelha no caixa; padrão atual da Conferência fiscal).
- Arquivos a definir na spec (tela Empresa/cadastro fiscal + validação do snapshot fiscal; view fiscal_cadastro_loja como fonte dos textos de pendência).

**Critérios:** loja sem endereço/UF/IBGE/CEP não chega ao emissor com cadastro completo; mensagem clara aponta o campo faltante; e2e cobrindo o caminho; gates verdes reexecutados do zero pelo QA.

**Fatia 1b (decisão do Arquiteto, 30/12/2026, sobre o alerta da spec §8):** micro-slice no `emissor-fiscal` para o CEP da coluna nova chegar à NotaaS — o contexto lê `lojas.cep` e `montarEnderecoNotaas` prioriza a coluna sobre o CEP extraído do texto (coluna vence; texto só quando a coluna estiver vazia; nada inventado, só 8 dígitos). Sem isso, o CEP exigido pela UI nunca chega ao provisionamento de lojas novas e o H-4 não fecha de verdade (o piloto real continuaria a tomar 422 endereco_cep). É a única exceção deste ciclo à fronteira "Edge Functions sem edição"; dry-run/homologação apenas; emissão real/produção seguem bloqueadas. Golden files do T-065 atualizados + casos novos (CEP na coluna, só no texto, ambos, nenhum).

## T-066 — UI de classificação fiscal (matriz do contador no app)

**Problema:** a etapa Fiscal do PRODUTO aceita NCM/CFOP/CST preenchíveis, mas a classificação versionada (tabela fiscal_classificacao, imutável, com vigência/fonte) só nasce por SQL — o time planta na mão. O cliente/contador não é autossuficiente.

**Escopo:**
- Tela de listagem/criação/edição-versionada de classificações (editar = nova versão; a migration 20261216150000 é imutável por design), com validação de formato: NCM 8 dígitos, CFOP numérico 4 dígitos, CSOSN 3 dígitos (achado H-5: o provedor rejeita valores não numéricos), mensagem clara.
- Vínculo do produto por classificacao_fiscal_id (campo já existe no ProdutoForm, nullable).
- Vigência e fonte visíveis; reaproveitamento entre produtos do mesmo tipo.
- Placeholders DADO-CONTADOR-* (nenhum valor fiscal codificado); importação de catálogo (que já valida classificação) reutiliza.
- Arquivos previstos no backlog: src/components/ProdutoForm.tsx, src/lib/fiscal.ts, src/lib/dados/fiscal.ts, src/pages/EmpresaConfig.tsx, e2e/app/fiscal-cadastro.spec.ts (confirmação é da spec + implementação).

**Critérios:** cliente/contador cria e versiona classificação pela UI sem SQL, com validação de formato e mensagem clara; produto vincula pela UI; classificação inválida/vencida rejeitada na edição e na importação; vigência e fonte visíveis; e2e cobrindo criação/vínculo/rejeição/reaproveitamento; gates verdes reexecutados do zero.

## T-037 — Ajuda/SAC

**Escopo (já definido no backlog, issue #24):**
- Tela Ajuda no app (aba Mais) + página pública /ajuda.html (padrão privacidade.html/termos.html) + link na tela de primeiro acesso (BoasVindas).
- FAQ "como resolver" ancorada nos docs reais (PILOTO.md, MANUAL_TESTE.md, DOCUMENTACAO_ERP.md): sincronização entre aparelhos, venda/NFC-e pendente ou com erro na fila, importação de catálogo, convite de equipe, lotes/validade, queda de rede no PDV, backup/restauração.
- Bloco de contato do suporte (WhatsApp + e-mail) com placeholders claramente marcados ATÉ o dono enviar os dados reais — nada de contato inventado.
- Arquivos: public/ajuda.html, src/pages/Mais.tsx, src/pages/BoasVindas.tsx, src/App.tsx.

**Critérios:** Ajuda acessível no app e sem login; FAQ ancorada nos docs reais; mobile-first, a11y e pt-BR; testes no padrão do repo (a página pública não exige e2e de app; segue o padrão das páginas públicas existentes).

## Fronteiras comuns aos três

- Edge Functions sem edição, EXCETO a fatia 1b do T-064 (decisão do Arquiteto 30/12/2026: `montarEnderecoNotaas` lê `lojas.cep` — sem isso o CEP não chega à NotaaS em lojas novas); migrations existentes preservadas (fiscal_classificacao imutável/versionada); o T-064 ganha migration nova (coluna `lojas.cep` + view/pendências 12 args + gatilho e snapshot recriados idênticos, só cobrando mais); worker/ e .env intocados.
- Nenhum segredo no cliente; nenhum valor fiscal real codificado (placeholders DADO-CONTADOR-*); nenhum contato inventado (placeholders marcados até o dono enviar).
- Emissão real/produção seguem bloqueadas (emissor só homologação, sem PATCH ambiente:1); zero custo.
- Permissões por papel preservadas (dono edita cadastro fiscal; equipe visualiza — padrão atual).
- Regra permanente do dono (16/12/2026): a cada etapa, memoria/estado.json (backlog + plano_atual; historico.md e GUIA_DE_TESTES.md quando couber) e comentário de progresso na issue correspondente; fechamento só com gate aprovado.

## Pendências externas (dono) relacionadas

- T-037: dados reais de contato do suporte (WhatsApp + e-mail) — placeholders até lá.
- T-066: matriz/classificações reais do contador — os placeholders DADO-CONTADOR-* só são trocados por dados reais vindos dele (regra: nenhum número fiscal inventado).
- (Já conhecidas, fora deste ciclo: certificado A1 e aceite explícito para a primeira NFC-e real.)
