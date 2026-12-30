// Recursos opcionais do ERP.
//
// Flags de produto: mudar para true reativa a funcionalidade na interface.
// Mantém o banco e o código intactos enquanto desligado.
// Decisão do dono (10/12/2026): IA parked, sem remoção de código, telas ou tabelas.
// Ambiente auditado em 10/12/2026: 0 Workers na conta Cloudflare conectada ao MCP,
// LLM_API_KEY e META_ACCESS_TOKEN vazios em worker/.dev.vars, Edge Function admin-ia é stub.
// Nenhum uso ou custo observado nesse ambiente; gasto total externo NÃO verificado (outras
// contas Cloudflare, app/número na Meta e chaves em produção ficaram com o laudo do DevOps).
// Reativar só com os critérios dos tickets T-047 e T-049 em memoria/estado.json.
// T-061 (29/12/2026, pedido do dono): fluxo fiscal visível ao usuário final.
// A flag liga só a interface; a emissão real/produção continua bloqueada no
// servidor (emissor só homologação, gatilho CADASTRO_FISCAL_PENDENTE e chave
// NotaaS externa). Nenhuma outra camada é afetada por esta constante.
export const FISCAL_ATIVO = true
export const WHATSAPP_ATIVO = false
