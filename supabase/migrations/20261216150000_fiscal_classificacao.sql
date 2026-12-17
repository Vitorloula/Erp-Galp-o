-- =====================================================================
--  Modelo fiscal (T-048 / P2 — §6.2 do plano): classificação versionada.
--
--  Substitui os números livres de produtos (ibs_aliquota/cbs_aliquota —
--  achado A-4) por uma classificação fiscal versionada, com vigência e
--  fonte, aprovada pelo contador/matriz:
--
--    NCM, CFOP, CST/CSOSN, origem, CST IBS/CBS, cClassTrib, vigência e
--    fonte. Também guarda o CRT e o regime de IBS/CBS a que a versão se
--    aplica.
--
--  Regras:
--    * Nenhum valor/CST/cClassTrib/alíquota é codificado ou presumido aqui.
--      A linha nasce com situacao = 'pendente' (campos vazios permitidos);
--      só é válida quando situacao = 'ativa' com todos os campos do
--      contador/matriz preenchidos e dentro da vigência.
--    * Versionada e imutável: alterar = inserir uma nova versão do mesmo
--      código (versão e vigência crescem; a versão nova vigente substitui
--      as anteriores para novos usos). Histórico nunca é sobrescrito.
--    * produtos.classificacao_fiscal_id aponta para a versão usada.
--      salvar_produto (edição) e importar_catalogo (importação) rejeitam
--      classificação inexistente, pendente, vencida, ainda não vigente,
--      substituída, de outra empresa ou com alíquota livre de IBS/CBS.
--    * Quem grava classificação é o dono da empresa (RLS + grant por
--      coluna); toda a equipe lê a classificação da própria empresa.
--    * public.fiscal_classificacao é a única fonte fiscal do catálogo;
--      produtos.ibs_aliquota/cbs_aliquota deixam de existir.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Tabela versionada (RLS: leitura da empresa, escrita só do dono)
-- ---------------------------------------------------------------------
create table public.fiscal_classificacao (
  empresa_id     uuid not null references public.empresas (id) on delete cascade,
  id             uuid not null default gen_random_uuid() primary key,
  codigo         text not null check (length(trim(codigo)) > 0),
  versao         integer not null check (versao >= 1),
  situacao       text not null default 'pendente' check (situacao in ('pendente', 'ativa')),
  crt            smallint check (crt in (1, 2, 3, 4)),
  regime_ibs_cbs text check (regime_ibs_cbs in ('simples_das', 'regular_opcao', 'regime_normal')),
  ncm            text,
  cfop           text,
  cst_csosn      text,
  origem         smallint check (origem between 0 and 8),
  cst_ibs_cbs    text,
  cclass_trib    text,
  vigente_de     date,
  vigente_ate    date,
  fonte          text,
  criado_em      timestamptz not null default now(),
  criado_por     uuid,
  unique (empresa_id, id),
  unique (empresa_id, codigo, versao),
  constraint fiscal_classificacao_vigencia_check
    check (vigente_ate is null or vigente_de is null or vigente_ate >= vigente_de),
  constraint fiscal_classificacao_ativa_completa_check check (
    situacao <> 'ativa' or (
      crt is not null
      and regime_ibs_cbs is not null
      and length(trim(coalesce(ncm, ''))) > 0
      and length(trim(coalesce(cfop, ''))) > 0
      and length(trim(coalesce(cst_csosn, ''))) > 0
      and origem is not null
      and length(trim(coalesce(cst_ibs_cbs, ''))) > 0
      and length(trim(coalesce(cclass_trib, ''))) > 0
      and vigente_de is not null
      and length(trim(coalesce(fonte, ''))) > 0
    )
  )
);
create index fiscal_classificacao_empresa_codigo_idx
  on public.fiscal_classificacao (empresa_id, codigo, versao desc);

comment on table public.fiscal_classificacao is
  'Classificação fiscal versionada (dados do contador/matriz: NCM, CFOP, CST/CSOSN, origem, CST IBS/CBS, cClassTrib, vigência, fonte). Sem valores presumidos.';
comment on column public.fiscal_classificacao.codigo is
  'Código da família da classificação (ex.: o código interno usado pelo contador). Versões da mesma família compartilham o código.';
comment on column public.fiscal_classificacao.situacao is
  'pendente (default bloqueante: não pode ser usada) ou ativa (completa, sujeita à vigência).';
comment on column public.fiscal_classificacao.vigente_ate is
  'Fim da vigência (inclusive). Nulo = sem data final, válida enquanto for a versão vigente da família.';
comment on column public.fiscal_classificacao.fonte is
  'Fonte da regra (matriz fiscal / orientação do contador). Obrigatória quando ativa.';

alter table public.fiscal_classificacao enable row level security;
revoke all on public.fiscal_classificacao from public, anon;
revoke insert, update, delete, truncate on public.fiscal_classificacao from authenticated;
grant select on public.fiscal_classificacao to authenticated;
grant insert (empresa_id, codigo, versao, situacao, crt, regime_ibs_cbs,
              ncm, cfop, cst_csosn, origem, cst_ibs_cbs, cclass_trib,
              vigente_de, vigente_ate, fonte)
  on public.fiscal_classificacao to authenticated;

create policy fiscal_classificacao_leitura on public.fiscal_classificacao
  for select to authenticated
  using (empresa_id in (select app.minhas_empresas()));
create policy fiscal_classificacao_cadastro on public.fiscal_classificacao
  for insert to authenticated
  with check (
    empresa_id in (select app.empresas_com_papel(array['dono']))
    and empresa_id in (select app.empresas_gravaveis())
  );


-- ---------------------------------------------------------------------
-- 2. Normalização, versionamento e imutabilidade
-- ---------------------------------------------------------------------
create or replace function app.fiscal_classificacao_antes()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_ultima_versao   integer;
  v_ultima_vigencia date;
begin
  new.codigo := trim(coalesce(new.codigo, ''));
  if new.codigo = '' then
    raise exception 'Informe o código da classificação fiscal.' using errcode = 'P0001';
  end if;

  new.situacao       := coalesce(nullif(trim(coalesce(new.situacao, '')), ''), 'pendente');
  new.regime_ibs_cbs := nullif(trim(coalesce(new.regime_ibs_cbs, '')), '');
  new.ncm            := nullif(trim(coalesce(new.ncm, '')), '');
  new.cfop           := nullif(trim(coalesce(new.cfop, '')), '');
  new.cst_csosn      := nullif(trim(coalesce(new.cst_csosn, '')), '');
  new.cst_ibs_cbs    := nullif(trim(coalesce(new.cst_ibs_cbs, '')), '');
  new.cclass_trib    := nullif(trim(coalesce(new.cclass_trib, '')), '');
  new.fonte          := nullif(trim(coalesce(new.fonte, '')), '');

  select coalesce(max(versao), 0), max(vigente_de)
    into v_ultima_versao, v_ultima_vigencia
    from public.fiscal_classificacao
   where empresa_id = new.empresa_id and codigo = new.codigo;

  if new.versao is null then
    new.versao := v_ultima_versao + 1;
  elsif new.versao <= v_ultima_versao then
    raise exception 'A nova versão da classificação fiscal deve ser maior que a última versão (%).', v_ultima_versao
      using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_VERSAO';
  end if;

  if new.vigente_de is not null and v_ultima_vigencia is not null and new.vigente_de < v_ultima_vigencia then
    raise exception 'A vigência da nova versão da classificação fiscal não pode começar antes da versão anterior.'
      using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_VERSAO';
  end if;

  new.criado_em  := now();
  new.criado_por := coalesce(auth.uid(), new.criado_por);
  return new;
end $$;

drop trigger if exists fiscal_classificacao_antes on public.fiscal_classificacao;
create trigger fiscal_classificacao_antes before insert on public.fiscal_classificacao
  for each row execute function app.fiscal_classificacao_antes();

create or replace function app.fiscal_classificacao_proteger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and current_user = 'postgres'
     and coalesce(current_setting('app.expurgo', true), '') = old.empresa_id::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'Classificação fiscal é versionada: não pode ser alterada nem excluída. Registre uma nova versão.'
    using errcode = 'P0001', hint = 'HISTORICO_IMUTAVEL';
end $$;

drop trigger if exists fiscal_classificacao_imutavel on public.fiscal_classificacao;
create trigger fiscal_classificacao_imutavel before update or delete on public.fiscal_classificacao
  for each row execute function app.fiscal_classificacao_proteger();
drop trigger if exists fiscal_classificacao_sem_truncate on public.fiscal_classificacao;
create trigger fiscal_classificacao_sem_truncate before truncate on public.fiscal_classificacao
  for each statement execute function app.bloquear_truncate();

revoke execute on function app.fiscal_classificacao_antes() from public, anon, authenticated;
revoke execute on function app.fiscal_classificacao_proteger() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Validade (função única usada pelo cadastro de produto e snapshot)
-- ---------------------------------------------------------------------
/**
 * Pendências de uma classificação para uso hoje (opcionalmente confrontada
 * com o CRT e o regime de IBS/CBS da loja). Array vazio = válida para uso.
 * Nunca inventa dado: ausência, pendência, vigência ou regime divergente
 * entram como pendência explícita.
 */
create or replace function app.fiscal_classificacao_pendencias(
  p_empresa        uuid,
  p_classificacao  uuid,
  p_crt            smallint,
  p_regime_ibs_cbs text
)
returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v      public.fiscal_classificacao;
  v_atual public.fiscal_classificacao;
  v_pend text[] := '{}'::text[];
begin
  if p_empresa is null or p_classificacao is null then
    return array['Classificação fiscal não informada.'];
  end if;

  select * into v from public.fiscal_classificacao
   where empresa_id = p_empresa and id = p_classificacao;
  if not found then
    return array['Classificação fiscal não encontrada nesta empresa.'];
  end if;

  if v.situacao <> 'ativa' then
    v_pend := array_append(v_pend, 'Classificação fiscal pendente: preencha os dados do contador/matriz e marque como ativa.');
  else
    if v.vigente_de is null then
      v_pend := array_append(v_pend, 'Classificação fiscal sem data de início de vigência.');
    elsif v.vigente_de > current_date then
      v_pend := array_append(v_pend, format('Classificação fiscal ainda não vigente (início em %s).', to_char(v.vigente_de, 'DD/MM/YYYY')));
    end if;

    if v.vigente_ate is not null and v.vigente_ate < current_date then
      v_pend := array_append(v_pend, format('Classificação fiscal vencida em %s. Atualize a classificação aprovada pelo contador.', to_char(v.vigente_ate, 'DD/MM/YYYY')));
    end if;

    if v.vigente_de is not null and v.vigente_de <= current_date then
      select * into v_atual
        from public.fiscal_classificacao c
       where c.empresa_id = p_empresa
         and c.codigo = v.codigo
         and c.situacao = 'ativa'
         and c.vigente_de <= current_date
       order by c.versao desc
       limit 1;
      if found and v_atual.id <> v.id then
        v_pend := array_append(v_pend, format('Classificação fiscal substituída pela versão %s (%s). Use a versão vigente.', v_atual.versao, v_atual.codigo));
      end if;
    end if;
  end if;

  if p_crt is not null and v.crt is distinct from p_crt then
    v_pend := array_append(v_pend, format('Classificação fiscal não corresponde ao CRT da loja (classificação CRT %s, loja CRT %s).', coalesce(v.crt::text, '?'), p_crt));
  end if;

  if p_regime_ibs_cbs is not null and v.regime_ibs_cbs is distinct from p_regime_ibs_cbs then
    v_pend := array_append(v_pend, 'Classificação fiscal não corresponde ao regime de IBS/CBS da loja.');
  end if;

  return v_pend;
end $$;

/** Lança a primeira pendência se a classificação não puder ser usada agora. */
create or replace function app.fiscal_classificacao_validar(
  p_empresa       uuid,
  p_classificacao uuid
)
returns void
language plpgsql stable security definer set search_path = '' as $$
declare
  v_pend text[];
begin
  if p_empresa is null or p_classificacao is null then
    raise exception 'Classificação fiscal inválida: identificador não informado.'
      using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_INVALIDA';
  end if;

  v_pend := app.fiscal_classificacao_pendencias(p_empresa, p_classificacao, null::smallint, null::text);
  if coalesce(array_length(v_pend, 1), 0) > 0 then
    raise exception '%', v_pend[1]
      using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_INVALIDA';
  end if;
end $$;

comment on function app.fiscal_classificacao_validar(uuid, uuid) is
  'Valida a classificação fiscal para uso hoje (ativa, vigente, versão corrente). Lança erro em pt-BR quando inválida.';

revoke execute on function app.fiscal_classificacao_pendencias(uuid, uuid, smallint, text) from public, anon, authenticated;
revoke execute on function app.fiscal_classificacao_validar(uuid, uuid) from public, anon;
grant execute on function app.fiscal_classificacao_validar(uuid, uuid) to authenticated;


-- ---------------------------------------------------------------------
-- 4. Produtos: referência à classificação e fim das alíquotas livres
-- ---------------------------------------------------------------------
alter table public.produtos
  add column classificacao_fiscal_id uuid,
  drop column ibs_aliquota,
  drop column cbs_aliquota;

alter table public.produtos
  add constraint produtos_classificacao_fiscal_fk
  foreign key (empresa_id, classificacao_fiscal_id)
  references public.fiscal_classificacao (empresa_id, id)
  on delete set null (classificacao_fiscal_id);

create index produtos_classificacao_fiscal_idx
  on public.produtos (empresa_id, classificacao_fiscal_id)
  where classificacao_fiscal_id is not null;

comment on column public.produtos.classificacao_fiscal_id is
  'Versão da classificação fiscal aprovada pelo contador/matriz usada no produto. Nulo = classificação pendente (obrigações desligadas).';

grant update (classificacao_fiscal_id) on public.produtos to authenticated;

create or replace function app.produtos_validar_classificacao()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.classificacao_fiscal_id is not null then
    perform app.fiscal_classificacao_validar(new.empresa_id, new.classificacao_fiscal_id);
  end if;
  return new;
end $$;

drop trigger if exists produtos_validar_classificacao on public.produtos;
create trigger produtos_validar_classificacao
  before insert or update of classificacao_fiscal_id on public.produtos
  for each row execute function app.produtos_validar_classificacao();

revoke execute on function app.produtos_validar_classificacao() from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 5. salvar_produto: grava a classificação e rejeita alíquota livre
--    (mesma assinatura e mesmas permissões; SECURITY INVOKER + RLS)
-- ---------------------------------------------------------------------
create or replace function public.salvar_produto(p_empresa uuid, p_id uuid, p_dados jsonb, p_codigos jsonb default '[]'::jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id        uuid := p_id;
  v_codigo    text;
  v_canonicos text[] := '{}';
  v_outro     text;
  v_tem_class boolean;
  v_class_txt text;
  v_class     uuid;
  c           jsonb;
begin
  -- Alíquotas livres de IBS/CBS não entram mais no catálogo (achado A-4).
  if nullif(trim(coalesce(p_dados ->> 'ibs_aliquota', '')), '') is not null
     or nullif(trim(coalesce(p_dados ->> 'cbs_aliquota', '')), '') is not null then
    raise exception 'Alíquota livre de IBS/CBS não é aceita: use a classificação fiscal versionada aprovada pelo contador.'
      using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_OBRIGATORIA';
  end if;

  v_tem_class := p_dados ? 'classificacao_fiscal_id';
  v_class_txt := nullif(trim(coalesce(p_dados ->> 'classificacao_fiscal_id', '')), '');
  v_class := null;
  if v_class_txt is not null then
    if v_class_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Classificação fiscal inválida: identificador fora do formato esperado.'
        using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_INVALIDA';
    end if;
    v_class := v_class_txt::uuid;
    perform app.fiscal_classificacao_validar(p_empresa, v_class);
  end if;

  if v_id is null then
    insert into public.produtos (empresa_id, codigo_interno, nome, categoria_id, unidade, conteudo_embalagem,
                                 preco_venda, custo_ultimo, rastreio, fabricante, observacao, ativo,
                                 pesavel, codigo_balanca, controla_estoque, garantia_meses,
                                 ncm, cfop, cst_csosn, origem, unidade_tributavel, cest, classificacao_fiscal_id)
    values (p_empresa, coalesce(p_dados ->> 'codigo_interno', ''), p_dados ->> 'nome', (p_dados ->> 'categoria_id')::uuid,
            p_dados ->> 'unidade', (p_dados ->> 'conteudo_embalagem')::numeric, (p_dados ->> 'preco_venda')::numeric,
            (p_dados ->> 'custo_ultimo')::numeric, coalesce(p_dados ->> 'rastreio', 'nenhum'), p_dados ->> 'fabricante',
            p_dados ->> 'observacao', coalesce((p_dados ->> 'ativo')::boolean, true),
            coalesce((p_dados ->> 'pesavel')::boolean, false), p_dados ->> 'codigo_balanca',
            coalesce((p_dados ->> 'controla_estoque')::boolean, true),
            nullif(p_dados ->> 'garantia_meses', '')::smallint,
            nullif(p_dados ->> 'ncm', ''), nullif(p_dados ->> 'cfop', ''), nullif(p_dados ->> 'cst_csosn', ''),
            (p_dados ->> 'origem')::smallint, nullif(p_dados ->> 'unidade_tributavel', ''), nullif(p_dados ->> 'cest', ''),
            v_class)
    returning id into v_id;
  else
    update public.produtos set
      codigo_interno     = coalesce(p_dados ->> 'codigo_interno', ''),
      nome               = p_dados ->> 'nome',
      categoria_id       = (p_dados ->> 'categoria_id')::uuid,
      unidade            = p_dados ->> 'unidade',
      conteudo_embalagem = (p_dados ->> 'conteudo_embalagem')::numeric,
      preco_venda        = (p_dados ->> 'preco_venda')::numeric,
      custo_ultimo       = (p_dados ->> 'custo_ultimo')::numeric,
      rastreio           = coalesce(p_dados ->> 'rastreio', 'nenhum'),
      fabricante         = p_dados ->> 'fabricante',
      observacao         = p_dados ->> 'observacao',
      ativo              = coalesce((p_dados ->> 'ativo')::boolean, true),
      pesavel            = coalesce((p_dados ->> 'pesavel')::boolean, false),
      codigo_balanca     = p_dados ->> 'codigo_balanca',
      controla_estoque   = coalesce((p_dados ->> 'controla_estoque')::boolean, true),
      garantia_meses     = nullif(p_dados ->> 'garantia_meses', '')::smallint,
      ncm                = nullif(p_dados ->> 'ncm', ''),
      cfop               = nullif(p_dados ->> 'cfop', ''),
      cst_csosn          = nullif(p_dados ->> 'cst_csosn', ''),
      origem             = (p_dados ->> 'origem')::smallint,
      unidade_tributavel = nullif(p_dados ->> 'unidade_tributavel', ''),
      cest               = nullif(p_dados ->> 'cest', ''),
      classificacao_fiscal_id = case when v_tem_class then v_class else classificacao_fiscal_id end
    where id = v_id and empresa_id = p_empresa;
    if not found then
      raise exception 'Produto não encontrado ou sem permissão para editá-lo.' using errcode = '42501';
    end if;
  end if;

  for c in select * from jsonb_array_elements(coalesce(p_codigos, '[]'::jsonb)) loop
    v_codigo := app.canonizar_codigo(coalesce(c ->> 'codigo', ''));
    continue when v_codigo = '' or v_codigo = any (v_canonicos);
    select p.nome into v_outro
    from public.produtos_codigos pc join public.produtos p on p.id = pc.produto_id
    where pc.empresa_id = p_empresa and pc.codigo = v_codigo and pc.produto_id <> v_id;
    if found then
      raise exception 'O código % já está cadastrado no produto "%".', c ->> 'codigo', v_outro
        using errcode = 'P0001', hint = 'CODIGO_DUPLICADO';
    end if;
    v_canonicos := v_canonicos || v_codigo;
    insert into public.produtos_codigos (empresa_id, produto_id, codigo, fator)
    values (p_empresa, v_id, v_codigo, coalesce((c ->> 'fator')::numeric, 1))
    on conflict (empresa_id, codigo) do update set fator = excluded.fator;
  end loop;

  delete from public.produtos_codigos
  where empresa_id = p_empresa and produto_id = v_id and not (codigo = any (v_canonicos));
  return v_id;
end $$;

revoke execute on function public.salvar_produto(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.salvar_produto(uuid, uuid, jsonb, jsonb) to authenticated;


-- ---------------------------------------------------------------------
-- 6. importar_catalogo: aceita a classificação por id ou código e
--    rejeita linha com classificação inválida/vencida ou alíquota livre
--    (mesma assinatura e mesmas permissões; SECURITY INVOKER + RLS)
-- ---------------------------------------------------------------------
create or replace function public.importar_catalogo(
  p_empresa uuid,
  p_loja uuid,
  p_linhas jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_linha          jsonb;
  v_produto        uuid;
  v_categoria      uuid;
  v_nome_cat       text;
  v_criados        int := 0;
  v_estoques       int := 0;
  v_erros          jsonb := '[]'::jsonb;
  v_linha_n        int;
  v_mensagem       text;
  v_quantidade     numeric;
  v_classificacao  uuid;
  v_class_txt      text;
  v_codigo_class   text;
begin
  if jsonb_typeof(coalesce(p_linhas, 'null'::jsonb)) <> 'array' then
    raise exception 'Arquivo de importacao invalido.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from app.empresas_com_papel(array['dono', 'gerente', 'estoquista']) x
    where x = p_empresa
  ) then
    raise exception 'Sem permissao para importar o catalogo.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from app.empresas_gravaveis() x where x = p_empresa
  ) then
    raise exception 'A assinatura esta somente para consulta.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.lojas
    where id = p_loja and empresa_id = p_empresa
  ) then
    raise exception 'Loja nao encontrada ou sem permissao.' using errcode = '42501';
  end if;

  for v_linha in select value from jsonb_array_elements(p_linhas) loop
    v_linha_n := coalesce((v_linha ->> 'linha')::int, 0);
    begin
      -- Alíquota livre de IBS/CBS não é aceita na importação (achado A-4).
      if nullif(trim(coalesce(v_linha ->> 'ibs_aliquota', '')), '') is not null
         or nullif(trim(coalesce(v_linha ->> 'cbs_aliquota', '')), '') is not null then
        raise exception 'Alíquota livre de IBS/CBS não é aceita: use a classificação fiscal versionada aprovada pelo contador.'
          using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_OBRIGATORIA';
      end if;

      -- Classificação fiscal opcional: por id (versão exata) ou por código
      -- (resolve a versão vigente hoje; a validação abaixo rejeita
      -- pendente, vencida, futura ou substituída).
      v_classificacao := null;
      v_class_txt := nullif(trim(coalesce(v_linha ->> 'classificacao_fiscal_id', '')), '');
      v_codigo_class := nullif(trim(coalesce(v_linha ->> 'classificacao_fiscal_codigo', '')), '');
      if v_class_txt is not null then
        if v_class_txt !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception 'Classificação fiscal inválida: identificador fora do formato esperado.'
            using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_INVALIDA';
        end if;
        v_classificacao := v_class_txt::uuid;
      elsif v_codigo_class is not null then
        select c.id into v_classificacao
          from public.fiscal_classificacao c
         where c.empresa_id = p_empresa
           and c.codigo = v_codigo_class
           and c.situacao = 'ativa'
           and c.vigente_de <= current_date
         order by c.versao desc
         limit 1;
        if v_classificacao is null then
          select c.id into v_classificacao
            from public.fiscal_classificacao c
           where c.empresa_id = p_empresa
             and c.codigo = v_codigo_class
           order by c.versao desc
           limit 1;
        end if;
        if v_classificacao is null then
          raise exception 'Classificação fiscal "%" não encontrada nesta empresa.', v_codigo_class
            using errcode = 'P0001', hint = 'CLASSIFICACAO_FISCAL_INVALIDA';
        end if;
      end if;

      v_nome_cat := nullif(trim(coalesce(v_linha ->> 'categoria', '')), '');
      v_categoria := null;
      if v_nome_cat is not null then
        select id into v_categoria
        from public.categorias
        where empresa_id = p_empresa and lower(nome) = lower(v_nome_cat)
        limit 1;

        if v_categoria is null then
          insert into public.categorias (empresa_id, nome)
          values (p_empresa, v_nome_cat)
          returning id into v_categoria;
        end if;
      end if;

      v_produto := public.salvar_produto(
        p_empresa,
        null,
        jsonb_build_object(
          'nome', trim(coalesce(v_linha ->> 'nome', '')),
          'codigo_interno', coalesce(v_linha ->> 'codigo_interno', ''),
          'categoria_id', v_categoria,
          'unidade', coalesce(nullif(v_linha ->> 'unidade', ''), 'un'),
          'conteudo_embalagem', nullif(v_linha ->> 'conteudo_embalagem', '')::numeric,
          'preco_venda', nullif(v_linha ->> 'preco_venda', '')::numeric,
          'fabricante', nullif(v_linha ->> 'fabricante', ''),
          'observacao', nullif(v_linha ->> 'observacao', ''),
          'ativo', true,
          'controla_estoque', coalesce((v_linha ->> 'controla_estoque')::boolean, true),
          'rastreio', coalesce(nullif(v_linha ->> 'rastreio', ''), 'nenhum'),
          'pesavel', false,
          'classificacao_fiscal_id', v_classificacao
        ),
        coalesce(v_linha -> 'codigos', '[]'::jsonb)
      );

      -- O RPC salvar_produto nao recebe o ponto de pedido em versoes antigas;
      -- grava aqui para o minimo viajar entre os aparelhos desde a importacao.
      update public.produtos
      set estoque_minimo = case
        when nullif(v_linha ->> 'estoque_minimo', '') is null then null
        when (v_linha ->> 'estoque_minimo')::numeric > 0 then (v_linha ->> 'estoque_minimo')::numeric
        else null
      end
      where id = v_produto and empresa_id = p_empresa;

      v_quantidade := coalesce(nullif(v_linha ->> 'quantidade', '')::numeric, 0);
      if v_quantidade < 0 then
        raise exception 'Quantidade inicial nao pode ser negativa.' using errcode = 'P0001';
      end if;

      if v_quantidade > 0 then
        perform public.registrar_entrada(
          p_loja,
          v_produto,
          coalesce(v_linha ->> 'lote', ''),
          nullif(v_linha ->> 'validade', '')::date,
          v_quantidade,
          nullif(v_linha ->> 'documento', ''),
          'Saldo inicial importado',
          gen_random_uuid()
        );
        v_estoques := v_estoques + 1;
      end if;

      -- Só conta depois de produto e saldo concluídos: a exceção desfaz as
      -- linhas gravadas, mas não desfaz variáveis PL/pgSQL.
      v_criados := v_criados + 1;
    exception when others then
      v_mensagem := sqlerrm;
      if jsonb_array_length(v_erros) < 200 then
        v_erros := v_erros || jsonb_build_array(jsonb_build_object(
          'linha', v_linha_n,
          'mensagem', v_mensagem
        ));
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'criados', v_criados,
    'estoques', v_estoques,
    'erros', v_erros
  );
end $$;

revoke execute on function public.importar_catalogo(uuid, uuid, jsonb) from public, anon;
grant execute on function public.importar_catalogo(uuid, uuid, jsonb) to authenticated;

-- =====================================================================
--  Reversão (manual, se necessário):
--    -- Recriar ibs_aliquota/cbs_aliquota (sem dados: os números livres
--    -- foram retirados do modelo) e remover o vínculo com a classificação.
--    alter table public.produtos drop constraint if exists produtos_classificacao_fiscal_fk;
--    alter table public.produtos drop column if exists classificacao_fiscal_id;
--    alter table public.produtos
--      add column ibs_aliquota numeric(6, 2) check (ibs_aliquota is null or (ibs_aliquota >= 0 and ibs_aliquota <= 100)),
--      add column cbs_aliquota numeric(6, 2) check (cbs_aliquota is null or (cbs_aliquota >= 0 and cbs_aliquota <= 100));
--    grant update (estoque_minimo, ibs_aliquota, cbs_aliquota) on public.produtos to authenticated;
--    drop trigger if exists produtos_validar_classificacao on public.produtos;
--    -- Restaurar as versões anteriores de salvar_produto (20261115080000)
--    -- e importar_catalogo (20261027090000) conforme os arquivos originais;
--    drop function if exists app.produtos_validar_classificacao();
--    drop function if exists app.fiscal_classificacao_validar(uuid, uuid);
--    drop function if exists app.fiscal_classificacao_pendencias(uuid, uuid, smallint, text);
--    drop table if exists public.fiscal_classificacao;
--  (O histórico de classificações é imutável de propósito: a reversão
--   remove a estrutura nova e não altera dados de outras tabelas.)
-- =====================================================================
