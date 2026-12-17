-- =====================================================================
--  Modelo fiscal (T-048 / P2 — §6.3 do plano): snapshot fiscal imutável.
--
--  Guarda, no momento em que é pedido, uma cópia congelada da regra
--  aplicável a cada venda ou ordem de serviço:
--
--    * uma linha por documento (nivel = 'documento');
--    * uma linha por item (nivel = 'item'), com a classificação fiscal
--      usada (ou a ausência dela) e o cadastro fiscal da loja;
--    * versão da regra: versão da classificação (codigo@vN) no item e,
--      no documento, a versão informada da matriz (p_regra_versao) ou a
--      derivação das classificações válidas dos itens; sem matriz/regra
--      válida fica 'pendente' — nunca inventa versão.
--
--  Defaults bloqueantes: cadastro da loja incompleto, produto sem
--  classificação, classificação pendente/vencida/substituída, regime
--  divergente ou item sem produto entram como pendências explícitas e
--  obrigacoes_ativas = false. O snapshot é registrado mesmo assim para
--  não reescrever nem omitir o histórico; quem decide emitir é o fluxo
--  de emissão (P3/P4).
--
--  Histórico imutável: UPDATE/DELETE/TRUNCATE bloqueados por gatilho
--  (exceto o expurgo da plataforma), sem grants de escrita; a leitura
--  segue a RLS por empresa e loja (app.minhas_empresas/app.minhas_lojas).
--  A gravação passa só pela função SECURITY DEFINER com search_path fixo
--  public.fiscal_snapshot_registrar, idempotente por documento.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Tabela do snapshot (documento e itens)
-- ---------------------------------------------------------------------
create table public.fiscal_snapshot (
  empresa_id           uuid not null references public.empresas (id) on delete cascade,
  id                   uuid not null default gen_random_uuid() primary key,
  origem               text not null check (origem in ('venda', 'os')),
  nivel                text not null check (nivel in ('documento', 'item')),
  venda_id             uuid,
  os_id                uuid,
  item_venda_id        uuid,
  item_os_id           uuid,
  loja_id              uuid not null,
  ordem                smallint,
  produto_id           uuid,
  descricao            text,
  quantidade           numeric(14, 3),
  valor_total          numeric(14, 2),
  crt                  smallint check (crt is null or crt in (1, 2, 3, 4)),
  regime_ibs_cbs       text,
  ambiente             text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  classificacao_id     uuid,
  classificacao_codigo text,
  classificacao_versao integer,
  regra_versao         text not null check (length(trim(regra_versao)) > 0),
  obrigacoes_ativas    boolean not null default false,
  pendencias           text[] not null default '{}'::text[],
  conteudo             jsonb not null default '{}'::jsonb,
  criado_em            timestamptz not null default now(),
  criado_por           uuid,
  unique (empresa_id, id),
  foreign key (empresa_id, venda_id) references public.vendas (empresa_id, id) on delete cascade,
  foreign key (empresa_id, os_id) references public.ordens_servico (empresa_id, id) on delete cascade,
  foreign key (empresa_id, item_venda_id) references public.vendas_itens (empresa_id, id) on delete cascade,
  foreign key (empresa_id, item_os_id) references public.os_itens (empresa_id, id) on delete cascade,
  foreign key (empresa_id, loja_id) references public.lojas (empresa_id, id),
  constraint fiscal_snapshot_origem_coerente check (
    (origem = 'venda' and venda_id is not null and os_id is null and item_os_id is null)
    or (origem = 'os' and os_id is not null and venda_id is null and item_venda_id is null)
  ),
  constraint fiscal_snapshot_nivel_coerente check (
    (nivel = 'documento' and item_venda_id is null and item_os_id is null)
    or (nivel = 'item' and origem = 'venda' and item_venda_id is not null)
    or (nivel = 'item' and origem = 'os' and item_os_id is not null)
  )
);

create unique index fiscal_snapshot_doc_venda_uq
  on public.fiscal_snapshot (empresa_id, venda_id)
  where origem = 'venda' and nivel = 'documento';
create unique index fiscal_snapshot_doc_os_uq
  on public.fiscal_snapshot (empresa_id, os_id)
  where origem = 'os' and nivel = 'documento';
create unique index fiscal_snapshot_item_venda_uq
  on public.fiscal_snapshot (empresa_id, item_venda_id)
  where item_venda_id is not null;
create unique index fiscal_snapshot_item_os_uq
  on public.fiscal_snapshot (empresa_id, item_os_id)
  where item_os_id is not null;
create index fiscal_snapshot_empresa_idx on public.fiscal_snapshot (empresa_id, criado_em desc);

comment on table public.fiscal_snapshot is
  'Snapshot fiscal imutável por venda/OS (documento + itens), com versão da regra, cadastro da loja e pendências. Escrita só pela função fiscal_snapshot_registrar.';
comment on column public.fiscal_snapshot.regra_versao is
  'Versão da regra congelada: no item, codigo@vN da classificação válida (ou pendente); no documento, a versão da matriz informada ou derivada das classificações válidas (ou pendente).';
comment on column public.fiscal_snapshot.obrigacoes_ativas is
  'true somente quando o cadastro da loja está completo, há itens e todos têm classificação válida para o regime da loja.';
comment on column public.fiscal_snapshot.pendencias is
  'Pendências explícitas em pt-BR que mantêm as obrigações desligadas neste snapshot.';

alter table public.fiscal_snapshot enable row level security;
revoke all on public.fiscal_snapshot from public, anon;
revoke insert, update, delete, truncate on public.fiscal_snapshot from authenticated;
grant select on public.fiscal_snapshot to authenticated;

create policy fiscal_snapshot_leitura on public.fiscal_snapshot
  for select to authenticated
  using (
    empresa_id in (select app.minhas_empresas())
    and loja_id in (select app.minhas_lojas())
  );


-- ---------------------------------------------------------------------
-- 2. Imutabilidade do histórico
-- ---------------------------------------------------------------------
create or replace function app.fiscal_snapshot_proteger()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and current_user = 'postgres'
     and coalesce(current_setting('app.expurgo', true), '') = old.empresa_id::text then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'Snapshot fiscal é histórico imutável: não pode ser alterado nem excluído.'
    using errcode = 'P0001', hint = 'HISTORICO_IMUTAVEL';
end $$;

drop trigger if exists fiscal_snapshot_imutavel on public.fiscal_snapshot;
create trigger fiscal_snapshot_imutavel before update or delete on public.fiscal_snapshot
  for each row execute function app.fiscal_snapshot_proteger();
drop trigger if exists fiscal_snapshot_sem_truncate on public.fiscal_snapshot;
create trigger fiscal_snapshot_sem_truncate before truncate on public.fiscal_snapshot
  for each statement execute function app.bloquear_truncate();

revoke execute on function app.fiscal_snapshot_proteger() from public, anon, authenticated;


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
    v_loja.certificado_ou_procuracao, v_loja.crt, v_loja.regime_ibs_cbs, v_loja.ambiente_fiscal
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

-- =====================================================================
--  Reversão (manual, se necessário):
--    drop function if exists public.fiscal_snapshot_registrar(uuid, text, uuid, text);
--    drop trigger if exists fiscal_snapshot_sem_truncate on public.fiscal_snapshot;
--    drop trigger if exists fiscal_snapshot_imutavel on public.fiscal_snapshot;
--    drop function if exists app.fiscal_snapshot_proteger();
--    drop table if exists public.fiscal_snapshot;
--  (A tabela guarda só snapshots novos; nenhuma venda, OS ou produto é
--   alterado por esta migration ou pela reversão.)
-- =====================================================================
