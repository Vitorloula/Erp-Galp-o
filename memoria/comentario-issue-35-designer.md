**Designer (spec de redesign) - ETAPA 1/3 DO T-060 ENTREGUE.** Spec salva em `memoria/spec-redesign-empresa.md` (working tree, sem commit). Nenhuma mudanca de comportamento especificada - so organizacao.

**Decisoes de forma:**
- Agrupamento em 4 grupos na ordem `Empresa e dados -> Lojas e fiscal -> Operacao -> Plano e conta`; todos os 7 cartoes atuais preservados dentro deles, sem conteudo reescrito.
- Navegacao = barra fixa com **ancoras de rolagem** (4 botoes), **nao abas**: `fiscal-cadastro.spec.ts:17-28` localiza `#cadastro-fiscal` sem clicar em aba nenhuma, e `equipe-empresa.spec.ts` preenche Assinatura+Dados+Regras no mesmo teste - abas com painel oculto quebrariam os dois. Indicador do grupo ativo via IntersectionObserver + `aria-current`.
- Resumo no topo com 3 chips de navegacao (texto proprio, sem colidir com assercoes `getByText` existentes): `N loja(s) ativa(s)`/`Nenhuma loja`, `Fiscal: completo`/`Fiscal: N pendente(s)`, `N caixas ativos`/`Nenhum caixa`. Plano/assinatura fica fora do resumo por seguranca dos testes (substring duplicada).
- Ancoras `#cadastro-fiscal` e `#fiscal` continuam nos mesmos elementos; `scroll-mt-28` para nao ficarem sob a barra sticky no desktop; nada muda em permissoes (dono edita, equipe ve), `FISCAL_ATIVO=false` intocado, pendencias seguem as strings 1:1 da view.
- Reuso total: `Segmentado rolavel`, `chip`, `cartao`, `Aviso`, `Nota` - zero componente novo em `src/components`. Unico helper novo previsto: `src/lib/empresa-resumo.ts` (puro, com `empresa-resumo.test.ts` obrigatorio).
- E2E: novo `e2e/app/empresa-redesign.spec.ts` (5 cenarios, 2 projetos); os specs atuais de `/empresa` devem passar **sem nenhuma linha editada** - isso e criterio de aceite do redesign.

Proxima etapa: implementacao pelo Programador no working tree, depois gates reexecutados pelo QA (gate mecanico decide).
