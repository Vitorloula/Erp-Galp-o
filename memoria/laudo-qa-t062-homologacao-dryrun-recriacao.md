# Laudo QA (adendo) — Recriação do cadastro de teste de homologação COM localização + dryRun re-executado

**Data:** 30/12/2026, 17:03–17:06 UTC · **QA:** execução direta no dev `erp_jd` · **Pedido do dono:** canal seq 2038 — *"Apague esse antigo e faça um mais atual que tenha a localização"* (resposta ao bloqueio de UF do laudo `memoria/laudo-qa-t062-homologacao-dryrun.md`).
**Autorização:** seq 703 (dados de homologação claramente marcados TESTE, fáceis de trocar) + pedido explícito do dono.

## 1. Resumo em uma linha

O cadastro de teste foi recriado com endereço/UF/IBGE e CNPJ fixture novo, e o provisionamento criou um projeto NotaaS **NOVO** — mas a premissa de que `codigoMunicipio` bastaria **caiu**: a NotaaS **não deriva a UF do código IBGE** e o projeto nasce "sem UF" para fins de emissão; o 422 de UF persiste no projeto novo (**achado H-3**). A correção é de código (`montarProjetoDaLoja` não envia `endereco`) ou 1 minuto do dono no Dashboard.

## 2. O que foi criado (tudo marcado TESTE)

| Peça | Valor |
|---|---|
| Loja nova | id `9c5f50b1-a876-466e-930f-210991363cff` · "TESTE QA HOMOLOGACAO 2 (fixture - Joao Dourado/BA)" · **ativa** |
| CNPJ fixture novo | `20251230000130` (20.251.230/0001-30, DVs válidos, raiz = data de hoje para marcar fixture) |
| Localização | endereço "TESTE - Rua Fixture Homologacao, 100, Centro, Joao Dourado/BA" · **UF BA** · **IBGE 2918357** |
| Cadastro fiscal | completo, zero pendências: CRT 1 / simples_das, IE/IM ISENTO, série 1, `certificado_a1` (indicador), ambiente homologação |
| Caixa/sessão | "Caixa TESTE 01" nº 1 + sessão aberta pelo usuário de teste |
| Venda nova | id `a92bc116-a7c4-4fa9-864b-99b1da886c43` · nº 1 · R$ 20,00 · 1× Glifosato 480 SL (fixture TESTE) · pagamento 01 · `nfce_decisao=emitir`, `nfce_status=pendente` |
| Snapshot fiscal | registrado LIMPO (documento + item, `pendencias=[]`, obrigações ativas) — congela o CNPJ novo |
| Classificação | a mesma `TESTE-CLASS-HOMOLOGACAO` (TESTE-NCM/TESTE-CFOP/TESTE-CST/origem 0), já ligada aos produtos |

## 3. Loja/projeto antigos ("apague esse antigo", sem hard-delete)

- **Loja antiga desativada e marcada:** `3974882b-…` renomeada para "Loja principal (SUBSTITUIDA - fixture sem endereco)" com `ativo=false`. Nenhum hard-delete: as vendas 01-000001/000002 e o snapshot antigo são histórico de teste e seguem no banco (a venda 01-000002 permanece congelada com o CNPJ antigo no snapshot, como previsto).
- **Projeto NotaaS antigo** (`2bebef9b-316e-4433-87eb-07572d024d80`, CNPJ 19131243000197) **permanece na organização** — o cliente NotaaS só faz GET/POST `/org/projects` (nunca delete) e ninguém lê o token. O dono pode apagá-lo no Dashboard quando quiser (Projects → delete, 1 clique), sem pressa e sem custo.
- As 2 credenciais antigas no cofre (loja + fixture, ambas da loja desativada) ficam inertes; a credencial nova é da loja nova.

## 4. Provisionamento e respostas exatas do dryRun

**Provisionamento (verde):** a 1ª chamada criou o projeto NotaaS **NOVO** para o CNPJ `20251230000130` (id NotaaS `0d3a7743-f3d9-4ad3-af8a-68ccd7ed5fb7`), criou a API key e gravou no cofre `fiscal_credenciais` (finalidade `loja`, loja nova). O `codigoMunicipio` 2918357 foi enviado na criação (`montarProjetoDaLoja`, emissao.ts:149-150).

| Hora (UTC) | Momento | HTTP | Corpo exato |
|---|---|---|---|
| ~17:04:23 | 1ª chamada (cria o projeto) | 502 | `{"status":"falha","erro":"Projeto não encontrado ou inativo."}` |
| 17:04:30 / 17:04:33 | retries (+6s/+10s) | 502 | idem |
| ~17:05:40 | após ~75s da criação | 422 | `{"status":"rejeitada","erro":"Projeto sem UF configurada. Configure o endereço em Configurações."}` |
| 17:06:10 | confirmação | 422 | idem — estável |

- **Nenhum invoiceId** (dryRun não enfileira), **zero tentativas** em `fiscal_emissao`, venda segue pendente sem `nfce_erro`, custo zero, nenhuma emissão real.
- **H-1 refinado:** projeto recém-criado leva até **~75s** para responder (502 transitório "Projeto não encontrado ou inativo."); depois disso as respostas são estáveis.

## 5. Achado H-3 (novo — refuta a premissa da mecânica)

- **A NotaaS não considera o projeto "com UF" quando ele é criado apenas com `codigoMunicipio`**: o projeto novo (criado via API com IBGE 2918357) nasce sem UF para fins de emissão e devolve o mesmo 422 do projeto antigo. O emissor **nunca atualiza** um projeto existente (só GET/POST `/org/projects`), então o 422 não se resolve sozinho.
- **Causa raiz no código:** `DadosProjetoNotaas` já suporta `endereco {logradouro, numero, complemento, bairro, cidade, uf, cep}` (notaas.ts:29-37) e o contexto de emissão já traz `loja_uf`/`loja_endereco` — mas `montarProjetoDaLoja` (emissao.ts:135-152) **não envia `endereco`**, só `codigoMunicipio`.
- **Correção (fatia do Programador, com gate):** montar o `endereco` no provisionamento (a loja nova já tem os dados no ERP). Isso faz os provisionamentos futuros nascerem completos — mas **não corrige** o projeto `0d3a7743` já criado (a NotaaS não é atualizada pelo emissor; ou o dono completa no Dashboard, ou provisiona-se CNPJ novo após a correção).

## 6. Dois caminhos para a próxima camada (certificado)

1. **Dono (1 minuto, destrava agora):** configurar o endereço/UF do projeto **NOVO** (CNPJ 20.251.230/0001-30, id `0d3a7743`) no Dashboard NotaaS (Configurações → Dados da Empresa/endereço). Depois disso o QA re-executa o dryRun e a próxima camada deve aparecer (`readyToEmit`/`certificate_configured` — provável certificado A1, como no diagnóstico NFS-e de 16/12).
2. **Time (correção estrutural, fatia de código):** `montarProjetoDaLoja` passar `endereco` (uf/cidade etc.) — resolve os provisionamentos futuros do piloto sem ninguém tocar no Dashboard.

## 7. Restrições cumpridas

DRY-RUN somente (nenhuma emissão real); sem PATCH ambiente:1 (loja nova em `homologacao`); nenhum segredo lido/impresso (cofre só em metadados, `api_key` jamais selecionada); custo zero; sem commit/push; nenhum arquivo de produto/spec editado (escrita somente em `memoria/` + dados de teste marcados TESTE no dev); senha da conta fixture redefinida via SQL/bcrypt (valor não registrado; procedimento repetível).
