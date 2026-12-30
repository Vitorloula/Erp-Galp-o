-- =====================================================================
--  Modelo fiscal (T-064 — issue #46): cadastro fiscal exige endereço,
--  UF, código IBGE do município e CEP (8 dígitos).
--
--  A NotaaS devolve 422 endereco_uf/endereco_cep quando o projeto do
--  emitente nasce sem esses dados; a tela Empresa passa a cobrá-los no
--  cadastro fiscal da loja. Nada é presumido:
--
--    * lojas.cep nasce nula (texto, check de 8 dígitos, normalizada no
--      gatilho para só dígitos; vazio vira null).
--    * app.fiscal_cadastro_pendencias ganha a versão de 12 args com as
--      strings exatas da spec; as 8 strings atuais não mudam.
--    * fiscal_cadastro_loja expõe endereco, uf, cod_municipio_ibge e cep.
--    * lojas_fiscal_validar normaliza os campos novos e mantém o mesmo
--      erro/hint CADASTRO_FISCAL_PENDENTE e o bloqueio de produção.
--    * fiscal_snapshot_registrar só passa a chamar a versão de 12 args.
--    * fiscal_emissao_contexto(_loja) passa a devolver loja_cep para o
--      emissor-fiscal priorizar a coluna sobre o CEP do texto (fatia 1b).
--
--  Nada aqui emite documento nem altera FISCAL_ATIVO/ambiente.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Coluna lojas.cep (opcional; vazio = pendência)
-- ---------------------------------------------------------------------
alter table public.lojas
  add column cep text;

alter table public.lojas
  add constraint lojas_cep_check check (cep is null or cep ~ '^\d{8}$');

comment on column public.lojas.cep is
  'CEP da loja: 8 dígitos (sem máscara). Vazio = pendência: cadastro fiscal incompleto.';

grant update (cep) on public.lojas to authenticated;


-- ---------------------------------------------------------------------
-- 2. Pendências do cadastro fiscal (12 args; strings exatas da T-064)
-- ---------------------------------------------------------------------
create or replace function app.fiscal_cadastro_pendencias(
  p_cnpj                 text,
  p_ie                   text,
  p_im                   text,
  p_serie                smallint,
  p_certificado          text,
  p_crt                  smallint,
  p_regime_ibs_cbs       text,
  p_ambiente             text,
  p_endereco             text,
  p_uf                   text,
  p_ibge                 text,
  p_cep                  text
)
returns text[]
language plpgsql immutable security definer set search_path = '' as $$
declare
  v_cnpj     text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_ie       text := nullif(trim(coalesce(p_ie, '')), '');
  v_im       text := nullif(trim(coalesce(p_im, '')), '');
  v_cert     text := nullif(trim(coalesce(p_certificado, '')), '');
  v_reg      text := nullif(trim(coalesce(p_regime_ibs_cbs, '')), '');
  v_endereco text := nullif(trim(coalesce(p_endereco, '')), '');
  v_uf       text := upper(trim(coalesce(p_uf, '')));
  v_ibge     text := nullif(trim(coalesce(p_ibge, '')), '');
  v_cep      text := nullif(trim(coalesce(p_cep, '')), '');
  v_ufs      constant text[] := array[
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG',
    'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
  ];
  v_pend     text[] := '{}'::text[];
begin
  if v_cnpj = '' then
    v_pend := array_append(v_pend, 'Informe o CNPJ da loja.');
  elsif v_cnpj !~ '^\d{14}$' then
    v_pend := array_append(v_pend, 'CNPJ da loja inválido: informe os 14 dígitos.');
  end if;

  if v_ie is null then
    v_pend := array_append(v_pend, 'Informe a inscrição estadual da loja (ou ISENTO).');
  end if;

  if v_im is null then
    v_pend := array_append(v_pend, 'Informe a inscrição municipal da loja (ou ISENTO).');
  end if;

  if p_serie is null then
    v_pend := array_append(v_pend, 'Informe a série fiscal da loja.');
  end if;

  if v_cert is null then
    v_pend := array_append(v_pend, 'Informe o certificado A1 ou a procuração RFB.');
  end if;

  if p_crt is null then
    v_pend := array_append(v_pend, 'Informe o regime tributário (CRT) da loja.');
  end if;

  if v_reg is null then
    v_pend := array_append(v_pend, 'Informe o regime de IBS/CBS conforme a matriz do contador.');
  end if;

  if nullif(trim(coalesce(p_ambiente, '')), '') is null then
    v_pend := array_append(v_pend, 'Informe o ambiente fiscal da loja (homologação ou produção).');
  end if;

  if v_endereco is null then
    v_pend := array_append(v_pend, 'Informe o endereço da loja (rua, número, bairro, cidade).');
  end if;

  if v_uf = '' then
    v_pend := array_append(v_pend, 'Informe a UF da loja.');
  elsif not (v_uf = any (v_ufs)) then
    v_pend := array_append(v_pend, 'UF da loja inválida: use a sigla do estado (ex.: BA).');
  end if;

  if v_ibge is null then
    v_pend := array_append(v_pend, 'Informe o código IBGE do município da loja.');
  elsif v_ibge !~ '^\d{7}$' then
    v_pend := array_append(v_pend, 'Código IBGE inválido: são 7 dígitos do município.');
  end if;

  if v_cep is null then
    v_pend := array_append(v_pend, 'Informe o CEP da loja.');
  elsif v_cep !~ '^\d{8}$' then
    v_pend := array_append(v_pend, 'CEP da loja inválido: informe os 8 dígitos.');
  end if;

  return v_pend;
end $$;

comment on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text, text, text, text, text) is
  'Lista as pendências do cadastro fiscal da loja (inclui endereço, UF, código IBGE e CEP). Array vazio = completo; qualquer campo vazio mantém obrigações desligadas.';

revoke execute on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text, text, text, text, text) from public, anon;
grant execute on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- 3. Visão do cadastro fiscal por loja (colunas novas ao final)
-- ---------------------------------------------------------------------
create or replace view public.fiscal_cadastro_loja
with (security_invoker = true) as
select l.empresa_id,
       l.id                              as loja_id,
       l.nome                            as loja_nome,
       l.cnpj,
       l.ie                              as inscricao_estadual,
       l.im                              as inscricao_municipal,
       l.ambiente_fiscal                 as ambiente,
       l.serie_fiscal                    as serie,
       l.certificado_ou_procuracao,
       l.crt,
       l.regime_ibs_cbs,
       x.pendencias,
       (coalesce(array_length(x.pendencias, 1), 0) = 0) as obrigacoes_ativas,
       case when coalesce(array_length(x.pendencias, 1), 0) = 0 then 'completo' else 'pendente' end as situacao,
       l.endereco,
       l.uf,
       l.cod_municipio_ibge,
       l.cep
  from public.lojas l
  cross join lateral (
    select app.fiscal_cadastro_pendencias(
             l.cnpj, l.ie, l.im, l.serie_fiscal, l.certificado_ou_procuracao,
             l.crt, l.regime_ibs_cbs, l.ambiente_fiscal,
             l.endereco, l.uf, l.cod_municipio_ibge, l.cep
           ) as pendencias
  ) x;

comment on view public.fiscal_cadastro_loja is
  'Cadastro fiscal por loja (visão sobre lojas, com RLS do invocador). obrigacoes_ativas só é true quando não há pendência alguma, incluindo endereço/UF/IBGE/CEP.';

revoke all on public.fiscal_cadastro_loja from public, anon, authenticated;
grant select on public.fiscal_cadastro_loja to authenticated;

-- Depois de a view passar a chamar a versão de 12 args, a versão antiga de
-- 8 args deixa de existir (todos os chamadores foram recriados abaixo).
drop function if exists app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text);


-- ---------------------------------------------------------------------
-- 4. Normalização e bloqueio de produção incompleta (gatilho em lojas)
-- ---------------------------------------------------------------------
create or replace function app.lojas_fiscal_validar()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_pend text[];
begin
  -- Normaliza o que chegou: texto vazio vira null (pendência, nunca valor presumido).
  new.cnpj := nullif(regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g'), '');
  new.ie   := nullif(trim(coalesce(new.ie, '')), '');
  new.im   := nullif(trim(coalesce(new.im, '')), '');
  new.certificado_ou_procuracao := nullif(trim(coalesce(new.certificado_ou_procuracao, '')), '');
  new.regime_ibs_cbs := nullif(trim(coalesce(new.regime_ibs_cbs, '')), '');
  new.endereco := nullif(trim(coalesce(new.endereco, '')), '');
  new.uf := nullif(upper(trim(coalesce(new.uf, ''))), '');
  new.cod_municipio_ibge := nullif(regexp_replace(coalesce(new.cod_municipio_ibge, ''), '\D', '', 'g'), '');
  new.cep := nullif(regexp_replace(coalesce(new.cep, ''), '\D', '', 'g'), '');

  if new.cnpj is not null and new.cnpj !~ '^\d{14}$' then
    raise exception 'CNPJ da loja inválido: informe os 14 dígitos.' using errcode = 'P0001';
  end if;

  if new.crt is not null and new.crt not in (1, 2, 3, 4) then
    raise exception 'Regime tributário (CRT) inválido: use 1, 2, 3 ou 4.' using errcode = 'P0001';
  end if;

  if new.serie_fiscal is not null and (new.serie_fiscal < 1 or new.serie_fiscal > 999) then
    raise exception 'Série fiscal inválida: informe um número de 1 a 999.' using errcode = 'P0001';
  end if;

  if new.certificado_ou_procuracao is not null
     and new.certificado_ou_procuracao not in ('certificado_a1', 'procuracao_rfb') then
    raise exception 'Indicador de certificado ou procuração inválido: use certificado_a1 ou procuracao_rfb.'
      using errcode = 'P0001';
  end if;

  if new.regime_ibs_cbs is not null
     and new.regime_ibs_cbs not in ('simples_das', 'regular_opcao', 'regime_normal') then
    raise exception 'Regime de IBS/CBS inválido: use simples_das, regular_opcao ou regime_normal.'
      using errcode = 'P0001';
  end if;

  if new.ambiente_fiscal is null or new.ambiente_fiscal not in ('homologacao', 'producao') then
    raise exception 'Ambiente fiscal inválido: use homologacao ou producao.' using errcode = 'P0001';
  end if;

  -- Defaults bloqueantes: produção só com o cadastro fiscal completo.
  v_pend := app.fiscal_cadastro_pendencias(
    new.cnpj, new.ie, new.im, new.serie_fiscal, new.certificado_ou_procuracao,
    new.crt, new.regime_ibs_cbs, new.ambiente_fiscal,
    new.endereco, new.uf, new.cod_municipio_ibge, new.cep
  );
  if new.ambiente_fiscal = 'producao' and coalesce(array_length(v_pend, 1), 0) > 0 then
    raise exception 'Ambiente de produção bloqueado: complete o cadastro fiscal da loja. Pendências: %',
      array_to_string(v_pend, ' ')
      using errcode = 'P0001', hint = 'CADASTRO_FISCAL_PENDENTE';
  end if;

  return new;
end $$;

drop trigger if exists lojas_fiscal_validar on public.lojas;
create trigger lojas_fiscal_validar before insert or update on public.lojas
  for each row execute function app.lojas_fiscal_validar();

revoke execute on function app.lojas_fiscal_validar() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. Snapshot fiscal: mesma função, chamando a pendências de 12 args
-- ---------------------------------------------------------------------
-- ---------------------------------------------------------------------
-- 3. Registrar snapshot de uma venda ou OS (SECURITY DEFINER, idempotente)
-- ---------------------------------------------------------------------
/**
 * Congela o snapshot fiscal de uma venda ou ordem de serviço: uma linha de
 * documento e uma linha por item. Repetir para o mesmo documento devolve 0
 * e não altera nem duplica nada. Devolve quantas linhas foram criadas.
 * p_regra_versao é a versão da matriz aprovada pelo contador (opcional;
 * vazio mantém a derivação pelas classificações válidas ou 'pendente').
 */
create or replace function public.fiscal_snapshot_registrar(
  p_empresa     uuid,
  p_origem      text,
  p_origem_id   uuid,
  p_regra_versao text default null
)
returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_usuario        uuid := (select auth.uid());
  -- Chamada server-side da integração (service_role) não tem usuário logado;
  -- usuários autenticados seguem os gates de papel, loja e assinatura.
  v_servidor       boolean := coalesce((select auth.role()), '') = 'service_role';
  v_origem         text := lower(trim(coalesce(p_origem, '')));
  v_venda          public.vendas;
  v_os             public.ordens_servico;
  v_loja           public.lojas;
  v_item           record;
  v_class          public.fiscal_classificacao;
  v_class_id       uuid;
  v_class_codigo   text;
  v_class_versao   integer;
  v_class_json     jsonb;
  v_class_valida   boolean;
  v_pend_cadastro  text[];
  v_pend_item      text[];
  v_pend_class     text[];
  v_pendencias_doc text[];
  v_obrig_cadastro boolean;
  v_tudo_ok        boolean := true;
  v_qtd            integer := 0;
  v_loja_id        uuid;
  v_agora          timestamptz := now();
  v_regra_item     text;
  v_regras_itens   text[] := '{}'::text[];
  v_regra_doc      text;
  v_cadastro       jsonb;
  v_doc            jsonb;
begin
  if v_origem not in ('venda', 'os') then
    raise exception 'Origem inválida para o snapshot fiscal: use venda ou os.' using errcode = 'P0001';
  end if;
  if p_empresa is null or p_origem_id is null then
    raise exception 'Informe a empresa e o documento do snapshot fiscal.' using errcode = 'P0001';
  end if;
  if not v_servidor and p_empresa not in (select app.empresas_com_papel(array['dono', 'gerente'])) then
    raise exception 'Somente dono ou gerente registra o snapshot fiscal.' using errcode = '42501';
  end if;
  if not v_servidor and p_empresa not in (select app.empresas_gravaveis()) then
    raise exception 'Assinatura em atraso: o sistema está somente para consulta.' using errcode = '42501';
  end if;

  if v_origem = 'venda' then
    select * into v_venda from public.vendas
     where empresa_id = p_empresa and id = p_origem_id
     for update;
    if not found then
      raise exception 'Venda não encontrada.' using errcode = 'P0001';
    end if;
    v_loja_id := v_venda.loja_id;
  else
    select * into v_os from public.ordens_servico
     where empresa_id = p_empresa and id = p_origem_id
     for update;
    if not found then
      raise exception 'Ordem de serviço não encontrada.' using errcode = 'P0001';
    end if;
    v_loja_id := v_os.loja_id;
  end if;

  if not v_servidor and v_loja_id not in (select app.minhas_lojas()) then
    raise exception 'Sem permissão para registrar o snapshot fiscal desta loja.' using errcode = '42501';
  end if;

  -- Idempotente: documento que já tem snapshot não é recriado nem alterado.
  if exists (
    select 1 from public.fiscal_snapshot s
     where s.empresa_id = p_empresa
       and s.nivel = 'documento'
       and ((v_origem = 'venda' and s.venda_id = p_origem_id)
         or (v_origem = 'os' and s.os_id = p_origem_id))
  ) then
    return 0;
  end if;

  select * into v_loja from public.lojas
   where empresa_id = p_empresa and id = v_loja_id;
  if not found then
    raise exception 'Loja não encontrada.' using errcode = 'P0001';
  end if;

  v_pend_cadastro := app.fiscal_cadastro_pendencias(
    v_loja.cnpj, v_loja.ie, v_loja.im, v_loja.serie_fiscal,
    v_loja.certificado_ou_procuracao, v_loja.crt, v_loja.regime_ibs_cbs, v_loja.ambiente_fiscal,
    v_loja.endereco, v_loja.uf, v_loja.cod_municipio_ibge, v_loja.cep
  );
  v_obrig_cadastro := coalesce(array_length(v_pend_cadastro, 1), 0) = 0;
  v_cadastro := jsonb_build_object(
    'cnpj', v_loja.cnpj,
    'inscricao_estadual', v_loja.ie,
    'inscricao_municipal', v_loja.im,
    'ambiente', v_loja.ambiente_fiscal,
    'serie', v_loja.serie_fiscal,
    'certificado_ou_procuracao', v_loja.certificado_ou_procuracao,
    'crt', v_loja.crt,
    'regime_ibs_cbs', v_loja.regime_ibs_cbs,
    'pendencias', to_jsonb(v_pend_cadastro),
    'obrigacoes_ativas', v_obrig_cadastro
  );
  v_pendencias_doc := v_pend_cadastro;

  -- Itens da venda ou da OS (unificado para congelar do mesmo jeito).
  for v_item in
    select i.id as item_id, i.ordem, i.produto_id, i.descricao, i.quantidade,
           i.total as valor_total, p.classificacao_fiscal_id
      from public.vendas_itens i
      left join public.produtos p on p.empresa_id = i.empresa_id and p.id = i.produto_id
     where v_origem = 'venda' and i.empresa_id = p_empresa and i.venda_id = p_origem_id
    union all
    select i.id, i.ordem, i.produto_id, i.descricao, i.quantidade,
           i.total, p.classificacao_fiscal_id
      from public.os_itens i
      left join public.produtos p on p.empresa_id = i.empresa_id and p.id = i.produto_id
     where v_origem = 'os' and i.empresa_id = p_empresa and i.os_id = p_origem_id
     order by 2, 3, 1
  loop
    v_pend_item := v_pend_cadastro;
    v_class_id := null;
    v_class_codigo := null;
    v_class_versao := null;
    v_class_json := null;
    v_class_valida := false;
    v_regra_item := 'pendente';

    if v_item.classificacao_fiscal_id is null then
      v_pend_item := array_append(v_pend_item, 'Produto sem classificação fiscal aprovada pelo contador/matriz.');
    else
      select * into v_class from public.fiscal_classificacao
       where empresa_id = p_empresa and id = v_item.classificacao_fiscal_id;
      if not found then
        v_pend_item := array_append(v_pend_item, 'Classificação fiscal não encontrada nesta empresa.');
      else
        v_class_id := v_class.id;
        v_class_codigo := v_class.codigo;
        v_class_versao := v_class.versao;
        v_class_json := jsonb_build_object(
          'id', v_class.id,
          'codigo', v_class.codigo,
          'versao', v_class.versao,
          'situacao', v_class.situacao,
          'crt', v_class.crt,
          'regime_ibs_cbs', v_class.regime_ibs_cbs,
          'ncm', v_class.ncm,
          'cfop', v_class.cfop,
          'cst_csosn', v_class.cst_csosn,
          'origem', v_class.origem,
          'cst_ibs_cbs', v_class.cst_ibs_cbs,
          'cclass_trib', v_class.cclass_trib,
          'vigente_de', v_class.vigente_de,
          'vigente_ate', v_class.vigente_ate,
          'fonte', v_class.fonte
        );
        v_pend_class := app.fiscal_classificacao_pendencias(
          p_empresa, v_item.classificacao_fiscal_id, v_loja.crt, v_loja.regime_ibs_cbs
        );
        if coalesce(array_length(v_pend_class, 1), 0) > 0 then
          v_pend_item := v_pend_item || v_pend_class;
        else
          v_class_valida := true;
          v_regra_item := v_class_codigo || '@v' || v_class_versao;
        end if;
      end if;
    end if;

    if coalesce(array_length(v_pend_item, 1), 0) > 0 then
      v_tudo_ok := false;
    end if;

    insert into public.fiscal_snapshot (
      empresa_id, origem, nivel, venda_id, os_id, item_venda_id, item_os_id, loja_id, ordem,
      produto_id, descricao, quantidade, valor_total,
      crt, regime_ibs_cbs, ambiente,
      classificacao_id, classificacao_codigo, classificacao_versao,
      regra_versao, obrigacoes_ativas, pendencias, conteudo, criado_em, criado_por
    ) values (
      p_empresa, v_origem, 'item',
      case when v_origem = 'venda' then p_origem_id end,
      case when v_origem = 'os' then p_origem_id end,
      case when v_origem = 'venda' then v_item.item_id end,
      case when v_origem = 'os' then v_item.item_id end,
      v_loja_id, v_item.ordem,
      v_item.produto_id, v_item.descricao, v_item.quantidade, v_item.valor_total,
      v_loja.crt, v_loja.regime_ibs_cbs, coalesce(v_loja.ambiente_fiscal, 'homologacao'),
      v_class_id, v_class_codigo, v_class_versao,
      v_regra_item,
      (coalesce(array_length(v_pend_item, 1), 0) = 0),
      v_pend_item,
      jsonb_build_object(
        'origem', v_origem,
        'documento_id', p_origem_id,
        'item_id', v_item.item_id,
        'produto_id', v_item.produto_id,
        'descricao', v_item.descricao,
        'quantidade', v_item.quantidade,
        'valor_total', v_item.valor_total,
        'loja_id', v_loja_id,
        'cadastro', v_cadastro,
        'classificacao', v_class_json,
        'classificacao_valida', v_class_valida
      ),
      v_agora, v_usuario
    );

    v_pendencias_doc := v_pendencias_doc || v_pend_item;
    if v_class_valida then
      v_regras_itens := array_append(v_regras_itens, v_regra_item);
    end if;
    v_qtd := v_qtd + 1;
  end loop;

  if v_qtd = 0 then
    v_tudo_ok := false;
    v_pendencias_doc := array_append(v_pendencias_doc, 'Sem itens para o snapshot fiscal.');
  end if;

  select coalesce(array_agg(distinct x order by x), '{}'::text[])
    into v_pendencias_doc
    from unnest(v_pendencias_doc) x;

  if nullif(trim(coalesce(p_regra_versao, '')), '') is not null then
    v_regra_doc := trim(p_regra_versao);
  elsif v_tudo_ok and coalesce(array_length(v_regras_itens, 1), 0) > 0 then
    select 'classificacoes:' || string_agg(distinct x, ',' order by x)
      into v_regra_doc
      from unnest(v_regras_itens) x;
  else
    v_regra_doc := 'pendente';
  end if;

  if v_origem = 'venda' then
    v_doc := jsonb_build_object(
      'origem', v_origem,
      'documento_id', p_origem_id,
      'numero', v_venda.numero,
      'loja_id', v_loja_id,
      'loja_nome', v_loja.nome,
      'ocorrido_em', v_venda.ocorrido_em,
      'status', v_venda.status,
      'total', v_venda.total,
      'cliente_cpf', v_venda.cliente_cpf,
      'itens', v_qtd,
      'cadastro', v_cadastro
    );
  else
    v_doc := jsonb_build_object(
      'origem', v_origem,
      'documento_id', p_origem_id,
      'numero', v_os.numero,
      'loja_id', v_loja_id,
      'loja_nome', v_loja.nome,
      'status', v_os.status,
      'cliente_nome', v_os.cliente_nome,
      'cliente_documento', v_os.cliente_documento,
      'valor_mao_de_obra', v_os.valor_mao_de_obra,
      'desconto', v_os.desconto,
      'entregue_em', v_os.entregue_em,
      'itens', v_qtd,
      'cadastro', v_cadastro
    );
  end if;

  insert into public.fiscal_snapshot (
    empresa_id, origem, nivel, venda_id, os_id, loja_id,
    crt, regime_ibs_cbs, ambiente,
    regra_versao, obrigacoes_ativas, pendencias, conteudo, criado_em, criado_por
  ) values (
    p_empresa, v_origem, 'documento',
    case when v_origem = 'venda' then p_origem_id end,
    case when v_origem = 'os' then p_origem_id end,
    v_loja_id,
    v_loja.crt, v_loja.regime_ibs_cbs, coalesce(v_loja.ambiente_fiscal, 'homologacao'),
    v_regra_doc,
    (v_tudo_ok and v_qtd > 0 and v_obrig_cadastro),
    v_pendencias_doc,
    v_doc,
    v_agora, v_usuario
  );

  return v_qtd + 1;
end $$;

comment on function public.fiscal_snapshot_registrar(uuid, text, uuid, text) is
  'Registra (idempotente) o snapshot fiscal imutável de uma venda ou OS: 1 linha de documento + 1 por item. Devolve linhas criadas (0 se já existia).';

revoke execute on function public.fiscal_snapshot_registrar(uuid, text, uuid, text) from public, anon;
grant execute on function public.fiscal_snapshot_registrar(uuid, text, uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.fiscal_snapshot_registrar(uuid, text, uuid, text) to service_role;
  end if;
end $$;


-- ---------------------------------------------------------------------
-- 6. Contexto do emissor lê lojas.cep (fatia 1b, decisão do Arquiteto)
-- ---------------------------------------------------------------------
create or replace function public.fiscal_emissao_contexto(
  p_origem    text,
  p_origem_id uuid
)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_origem   text := lower(trim(coalesce(p_origem, '')));
  v_servidor boolean := coalesce((select auth.role()), '') = 'service_role';
  v_venda    public.vendas%rowtype;
  v_os       public.ordens_servico%rowtype;
  v_empresa  uuid;
  v_loja     uuid;
  v_loja_row public.lojas%rowtype;
  v_emp_row  public.empresas%rowtype;
  v_cad      public.fiscal_cadastro_loja%rowtype;
begin
  if v_origem not in ('venda', 'os') then
    raise exception 'Origem inválida para emissão fiscal: use venda ou os.' using errcode = 'P0001';
  end if;
  if p_origem_id is null then
    raise exception 'Informe o documento da emissão fiscal.' using errcode = 'P0001';
  end if;

  if v_origem = 'venda' then
    select * into v_venda from public.vendas where id = p_origem_id;
    if not found then
      raise exception 'Venda não encontrada.' using errcode = 'P0001';
    end if;
    v_empresa := v_venda.empresa_id;
    v_loja := v_venda.loja_id;
  else
    select * into v_os from public.ordens_servico where id = p_origem_id;
    if not found then
      raise exception 'Ordem de serviço não encontrada.' using errcode = 'P0001';
    end if;
    v_empresa := v_os.empresa_id;
    v_loja := v_os.loja_id;
  end if;

  if not v_servidor then
    if v_empresa not in (select app.empresas_com_papel(array['dono', 'gerente']))
       or v_loja not in (select app.minhas_lojas()) then
      raise exception 'Sem permissão para emitir a nota fiscal deste documento.' using errcode = '42501';
    end if;
    if v_empresa not in (select app.empresas_gravaveis()) then
      raise exception 'Assinatura em atraso: o sistema está somente para consulta.' using errcode = '42501';
    end if;
  end if;

  select * into v_loja_row from public.lojas where empresa_id = v_empresa and id = v_loja;
  select * into v_emp_row from public.empresas where id = v_empresa;
  select * into v_cad from public.fiscal_cadastro_loja where empresa_id = v_empresa and loja_id = v_loja;

  return jsonb_build_object(
    'empresa_id', v_empresa,
    'loja_id', v_loja,
    'origem', v_origem,
    'origem_id', p_origem_id,
    'empresa_nome', v_emp_row.nome,
    'razao_social', coalesce(nullif(trim(coalesce(v_emp_row.razao_social, '')), ''), v_emp_row.nome),
    'loja_nome', v_loja_row.nome,
    'loja_endereco', v_loja_row.endereco,
    'loja_uf', v_loja_row.uf,
    'loja_cod_municipio_ibge', v_loja_row.cod_municipio_ibge,
    'loja_cep', v_loja_row.cep,
    'documento_numero', case when v_origem = 'venda' then v_venda.numero else v_os.numero end,
    'documento_status', case when v_origem = 'venda' then v_venda.status else v_os.status end,
    'nfce_status', case when v_origem = 'venda' then v_venda.nfce_status else null end,
    'cancelada', case when v_origem = 'venda' then (v_venda.status = 'cancelada') else (v_os.status = 'cancelada') end,
    'ja_emitida', case when v_origem = 'venda' then (v_venda.nfce_status in ('emitida', 'cancelada')) else false end,
    'cadastro', jsonb_build_object(
      'empresa_id', v_cad.empresa_id,
      'loja_id', v_cad.loja_id,
      'loja_nome', v_cad.loja_nome,
      'cnpj', v_cad.cnpj,
      'inscricao_estadual', v_cad.inscricao_estadual,
      'inscricao_municipal', v_cad.inscricao_municipal,
      'ambiente', v_cad.ambiente,
      'serie', v_cad.serie,
      'certificado_ou_procuracao', v_cad.certificado_ou_procuracao,
      'crt', v_cad.crt,
      'regime_ibs_cbs', v_cad.regime_ibs_cbs,
      'pendencias', to_jsonb(coalesce(v_cad.pendencias, '{}'::text[])),
      'obrigacoes_ativas', coalesce(v_cad.obrigacoes_ativas, false),
      'situacao', coalesce(v_cad.situacao, 'pendente')
    )
  );
end $$;

comment on function public.fiscal_emissao_contexto(text, uuid) is
  'Contexto autorizado de emissão por venda/OS (com cadastro fiscal da loja). Confere dono/gerente, loja e assinatura; service_role também pode chamar.';

create or replace function public.fiscal_emissao_contexto_loja(
  p_loja uuid
)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_servidor boolean := coalesce((select auth.role()), '') = 'service_role';
  v_loja_row public.lojas%rowtype;
  v_emp_row  public.empresas%rowtype;
  v_cad      public.fiscal_cadastro_loja%rowtype;
begin
  if p_loja is null then
    raise exception 'Informe a loja.' using errcode = 'P0001';
  end if;
  select * into v_loja_row from public.lojas where id = p_loja;
  if not found then
    raise exception 'Loja não encontrada.' using errcode = 'P0001';
  end if;
  if not v_servidor then
    if v_loja_row.empresa_id not in (select app.empresas_com_papel(array['dono', 'gerente']))
       or p_loja not in (select app.minhas_lojas()) then
      raise exception 'Sem permissão para acessar o cadastro fiscal desta loja.' using errcode = '42501';
    end if;
    if v_loja_row.empresa_id not in (select app.empresas_gravaveis()) then
      raise exception 'Assinatura em atraso: o sistema está somente para consulta.' using errcode = '42501';
    end if;
  end if;

  select * into v_emp_row from public.empresas where id = v_loja_row.empresa_id;
  select * into v_cad from public.fiscal_cadastro_loja where empresa_id = v_loja_row.empresa_id and loja_id = p_loja;

  return jsonb_build_object(
    'empresa_id', v_loja_row.empresa_id,
    'loja_id', v_loja_row.id,
    'empresa_nome', v_emp_row.nome,
    'razao_social', coalesce(nullif(trim(coalesce(v_emp_row.razao_social, '')), ''), v_emp_row.nome),
    'loja_nome', v_loja_row.nome,
    'loja_endereco', v_loja_row.endereco,
    'loja_uf', v_loja_row.uf,
    'loja_cod_municipio_ibge', v_loja_row.cod_municipio_ibge,
    'loja_cep', v_loja_row.cep,
    'cadastro_pendente', coalesce(v_cad.situacao <> 'completo', true),
    'pendencias', to_jsonb(coalesce(v_cad.pendencias, '{}'::text[]))
  );
end $$;

comment on function public.fiscal_emissao_contexto_loja(uuid) is
  'Contexto autorizado da loja para dryRun/fixture de homologação (não exige cadastro completo e nunca altera lojas). Confere dono/gerente, loja e assinatura.';

-- =====================================================================
--  Reversão (manual, se necessário):
--    recriar app.fiscal_cadastro_pendencias de 8 args e a view/gatilho/
--    snapshot/contexto como em 20261216140000, 20261216160000 e
--    20261216180000; depois:
--    alter table public.lojas
--      drop constraint if exists lojas_cep_check,
--      drop column if exists cep;
--  (Nenhum dado pré-existente é apagado além da coluna nova cep.)
-- =====================================================================
