-- =====================================================================
--  Emissor fiscal server-side (T-048 / P3 + P4 — issues #11 e #12).
--
--  Fecha o achado A-3: o cliente deixa de gravar resultado fiscal
--  (salvar_nfce é removida). A partir daqui:
--
--    * public.fiscal_credenciais → cofre de credenciais NotaaS por loja
--      (API key do projeto `ntaas_...`), sem grants para public/anon/
--      authenticated e sem grant direto nem para service_role: leitura e
--      escrita apenas por RPC SECURITY DEFINER com search_path fixo.
--    * public.fiscal_emissao → tentativa de emissão por venda/OS com
--      Idempotency-Key, hash do payload, invoiceId devolvido pela NotaaS
--      e estado explícito (enviando/pendente/emitida/erro/cancelada/
--      conflito). Serve de guarda de idempotência e de vínculo invoiceId
--      → documento; nunca presume dados fiscais.
--    * public.fiscal_eventos → webhooks recebidos com dedup pelo id de
--      entrega (X-Notaas-Delivery / deliveryId) e estado de processamento.
--
--  As RPCs de resultado e de cofre são executáveis só por service_role
--  (Edge Functions emissor-fiscal e webhook-notaas); as de contexto são
--  executadas com o JWT do usuário e conferem dono/gerente + loja +
--  assinatura gravável no banco (service_role também pode chamar para
--  rotinas server-side).
--
--  Nada aqui emite documento de produção nem altera FISCAL_ATIVO.
--  NOTAAS_ORG_API_KEY_DEV e o segredo do webhook vivem apenas em
--  Deno.env nas Edge Functions; nunca em tabela/cliente/log.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Cofre de credenciais por loja
-- ---------------------------------------------------------------------
create table public.fiscal_credenciais (
  empresa_id          uuid not null references public.empresas (id) on delete cascade,
  loja_id             uuid not null,
  provedor            text not null default 'notaas' check (provedor in ('notaas')),
  ambiente            text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  finalidade          text not null default 'loja' check (finalidade in ('loja', 'fixture_homologacao')),
  projeto_externo_id  text,
  api_key             text not null check (
    api_key like 'ntaas_%' and api_key not like 'ntaas_org_%' and length(api_key) >= 20
  ),
  ativo               boolean not null default true,
  criado_em           timestamptz not null default now(),
  atualizado_em       timestamptz not null default now(),
  primary key (empresa_id, loja_id, provedor, ambiente, finalidade),
  foreign key (empresa_id, loja_id) references public.lojas (empresa_id, id) on delete cascade
);

comment on table public.fiscal_credenciais is
  'Cofre server-side das API keys de projeto NotaaS (ntaas_...) por loja. Sem grants diretos; acesso só por RPC SECURITY DEFINER.';
comment on column public.fiscal_credenciais.api_key is
  'API key do projeto NotaaS da loja (ntaas_...). Nunca é token de organização (ntaas_org_...), nunca vai para o cliente/log/resposta.';
comment on column public.fiscal_credenciais.finalidade is
  'loja = credencial real do cadastro fiscal; fixture_homologacao = credencial de projeto de teste para dryRun, separada para nunca se misturar ao cadastro real.';

alter table public.fiscal_credenciais enable row level security;
revoke all on public.fiscal_credenciais from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 2. Tentativas de emissão (idempotência e vínculo invoiceId)
-- ---------------------------------------------------------------------
create table public.fiscal_emissao (
  id                uuid not null default gen_random_uuid() primary key,
  empresa_id        uuid not null references public.empresas (id) on delete cascade,
  loja_id           uuid not null,
  origem            text not null check (origem in ('venda', 'os')),
  origem_id         uuid not null,
  provedor          text not null default 'notaas' check (provedor in ('notaas')),
  ambiente          text not null default 'homologacao' check (ambiente in ('homologacao', 'producao')),
  idempotency_key   text not null check (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,255}$'),
  payload_hash      text not null check (length(trim(payload_hash)) > 0),
  payload           jsonb not null check (jsonb_typeof(payload) = 'object'),
  invoice_id        text,
  situacao          text not null default 'enviando'
                    check (situacao in ('enviando', 'pendente', 'emitida', 'erro', 'cancelada', 'conflito')),
  chave_acesso      text,
  protocolo         text,
  qrcode            text,
  mensagem          text,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  resolvido_em      timestamptz,
  unique (empresa_id, id),
  unique (empresa_id, loja_id, provedor, idempotency_key),
  foreign key (empresa_id, loja_id) references public.lojas (empresa_id, id) on delete cascade
);

create unique index fiscal_emissao_invoice_uq
  on public.fiscal_emissao (provedor, invoice_id)
  where invoice_id is not null;
create index fiscal_emissao_empresa_idx
  on public.fiscal_emissao (empresa_id, criado_em desc);
create index fiscal_emissao_origem_idx
  on public.fiscal_emissao (empresa_id, origem, origem_id);

comment on table public.fiscal_emissao is
  'Tentativas de emissão server-side por venda/OS: Idempotency-Key, hash do payload, invoiceId NotaaS e estado do resultado. Acesso só por RPC SECURITY DEFINER.';
comment on column public.fiscal_emissao.idempotency_key is
  'Chave de idempotência enviada à NotaaS (escopo por loja/projeto), para replay e conflito 409.';
comment on column public.fiscal_emissao.invoice_id is
  'invoiceId devolvido pela NotaaS (202) — guarda de vínculo para webhook/status; nunca aceita dado fiscal do cliente.';

alter table public.fiscal_emissao enable row level security;
revoke all on public.fiscal_emissao from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 3. Eventos de webhook (dedup por entrega)
-- ---------------------------------------------------------------------
create table public.fiscal_eventos (
  evento_id     text not null primary key check (length(trim(evento_id)) > 0),
  provedor      text not null default 'notaas' check (provedor in ('notaas')),
  tipo          text not null check (length(trim(tipo)) > 0),
  invoice_id    text,
  empresa_id    uuid references public.empresas (id) on delete cascade,
  payload       jsonb not null check (jsonb_typeof(payload) = 'object'),
  resultado     text,
  processado_em timestamptz,
  criado_em     timestamptz not null default now()
);

create index fiscal_eventos_empresa_idx
  on public.fiscal_eventos (empresa_id, criado_em desc);
create index fiscal_eventos_invoice_idx
  on public.fiscal_eventos (invoice_id);

comment on table public.fiscal_eventos is
  'Eventos de webhook NotaaS recebidos (dedup por deliveryId), com tipo, invoiceId, payload e resultado do processamento. Acesso só por RPC SECURITY DEFINER.';

alter table public.fiscal_eventos enable row level security;
revoke all on public.fiscal_eventos from public, anon, authenticated;


-- ---------------------------------------------------------------------
-- 4. RPCs do cofre (só service_role)
-- ---------------------------------------------------------------------
create or replace function public.fiscal_credencial_salvar(
  p_empresa            uuid,
  p_loja               uuid,
  p_ambiente           text,
  p_finalidade         text,
  p_projeto_externo_id text,
  p_api_key            text
)
returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_amb   text := coalesce(nullif(trim(coalesce(p_ambiente, '')), ''), 'homologacao');
  v_fim   text := coalesce(nullif(trim(coalesce(p_finalidade, '')), ''), 'loja');
  v_key   text := trim(coalesce(p_api_key, ''));
  v_proj  text := nullif(trim(coalesce(p_projeto_externo_id, '')), '');
begin
  if v_amb not in ('homologacao', 'producao') then
    raise exception 'Ambiente da credencial fiscal inválido: use homologacao ou producao.' using errcode = 'P0001';
  end if;
  if v_fim not in ('loja', 'fixture_homologacao') then
    raise exception 'Finalidade da credencial fiscal inválida: use loja ou fixture_homologacao.' using errcode = 'P0001';
  end if;
  if v_key !~ '^ntaas_[A-Za-z0-9_.-]{8,255}$' or v_key like 'ntaas_org_%' then
    raise exception 'Credencial NotaaS inválida: informe a API key do projeto (ntaas_...), nunca o token da organização.'
      using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.lojas l where l.empresa_id = p_empresa and l.id = p_loja) then
    raise exception 'Loja não encontrada nesta empresa.' using errcode = 'P0001';
  end if;

  insert into public.fiscal_credenciais (
    empresa_id, loja_id, provedor, ambiente, finalidade, projeto_externo_id, api_key, ativo, atualizado_em
  ) values (
    p_empresa, p_loja, 'notaas', v_amb, v_fim, v_proj, v_key, true, now()
  )
  on conflict (empresa_id, loja_id, provedor, ambiente, finalidade) do update
    set projeto_externo_id = excluded.projeto_externo_id,
        api_key = excluded.api_key,
        ativo = true,
        atualizado_em = now();
end $$;

comment on function public.fiscal_credencial_salvar(uuid, uuid, text, text, text, text) is
  'Guarda a API key do projeto NotaaS de uma loja no cofre server-side. Só service_role.';

create or replace function public.fiscal_credencial_obter(
  p_empresa    uuid,
  p_loja       uuid,
  p_ambiente   text,
  p_finalidade text
)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_amb text := coalesce(nullif(trim(coalesce(p_ambiente, '')), ''), 'homologacao');
  v_fim text := coalesce(nullif(trim(coalesce(p_finalidade, '')), ''), 'loja');
  v_c   public.fiscal_credenciais%rowtype;
begin
  select * into v_c
    from public.fiscal_credenciais
   where empresa_id = p_empresa
     and loja_id = p_loja
     and provedor = 'notaas'
     and ambiente = v_amb
     and finalidade = v_fim
     and ativo;
  if not found then
    return null;
  end if;
  return jsonb_build_object(
    'empresa_id', v_c.empresa_id,
    'loja_id', v_c.loja_id,
    'ambiente', v_c.ambiente,
    'finalidade', v_c.finalidade,
    'projeto_externo_id', v_c.projeto_externo_id,
    'api_key', v_c.api_key
  );
end $$;

comment on function public.fiscal_credencial_obter(uuid, uuid, text, text) is
  'Devolve a credencial server-side da loja para a Edge Function. Só service_role; nunca exposta ao cliente.';

create or replace function public.fiscal_credencial_remover(
  p_empresa    uuid,
  p_loja       uuid,
  p_ambiente   text,
  p_finalidade text
)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_amb text := coalesce(nullif(trim(coalesce(p_ambiente, '')), ''), 'homologacao');
  v_fim text := coalesce(nullif(trim(coalesce(p_finalidade, '')), ''), 'loja');
begin
  delete from public.fiscal_credenciais
   where empresa_id = p_empresa
     and loja_id = p_loja
     and provedor = 'notaas'
     and ambiente = v_amb
     and finalidade = v_fim;
  return found;
end $$;

comment on function public.fiscal_credencial_remover(uuid, uuid, text, text) is
  'Remove a credencial da loja do cofre (rotação/expurgo server-side). Só service_role.';


-- ---------------------------------------------------------------------
-- 5. Contexto de emissão (JWT do usuário ou service_role)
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
    'cadastro_pendente', coalesce(v_cad.situacao <> 'completo', true),
    'pendencias', to_jsonb(coalesce(v_cad.pendencias, '{}'::text[]))
  );
end $$;

comment on function public.fiscal_emissao_contexto_loja(uuid) is
  'Contexto autorizado da loja para dryRun/fixture de homologação (não exige cadastro completo e nunca altera lojas). Confere dono/gerente, loja e assinatura.';


-- ---------------------------------------------------------------------
-- 6. Snapshot para o payload NFC-e (só service_role)
-- ---------------------------------------------------------------------
create or replace function public.fiscal_emissao_snapshot(
  p_empresa   uuid,
  p_origem    text,
  p_origem_id uuid
)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_origem text := lower(trim(coalesce(p_origem, '')));
  v_doc    public.fiscal_snapshot%rowtype;
  v_itens  jsonb;
  v_pag    jsonb;
begin
  if v_origem not in ('venda', 'os') then
    raise exception 'Origem inválida para o snapshot de emissão: use venda ou os.' using errcode = 'P0001';
  end if;
  if p_empresa is null or p_origem_id is null then
    raise exception 'Informe a empresa e o documento do snapshot.' using errcode = 'P0001';
  end if;

  select * into v_doc
    from public.fiscal_snapshot s
   where s.empresa_id = p_empresa
     and s.origem = v_origem
     and s.nivel = 'documento'
     and ((v_origem = 'venda' and s.venda_id = p_origem_id)
       or (v_origem = 'os' and s.os_id = p_origem_id));
  if not found then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'ordem', s.ordem,
           'produto_id', s.produto_id,
           'descricao', s.descricao,
           'quantidade', s.quantidade,
           'valor_total', s.valor_total,
           'unidade', vi.unidade,
           'snapshot_obrigacoes_ativas', s.obrigacoes_ativas,
           'pendencias', to_jsonb(coalesce(s.pendencias, '{}'::text[])),
           'classificacao_codigo', s.classificacao_codigo,
           'classificacao_versao', s.classificacao_versao,
           'regra_versao', s.regra_versao,
           'classificacao', s.conteudo -> 'classificacao'
         ) order by s.ordem nulls last, s.id), '[]'::jsonb)
    into v_itens
    from public.fiscal_snapshot s
    left join public.vendas_itens vi
      on v_origem = 'venda' and vi.empresa_id = s.empresa_id and vi.id = s.item_venda_id
   where s.empresa_id = p_empresa
     and s.origem = v_origem
     and s.nivel = 'item'
     and ((v_origem = 'venda' and s.venda_id = p_origem_id)
       or (v_origem = 'os' and s.os_id = p_origem_id));

  if v_origem = 'venda' then
    select coalesce(jsonb_agg(jsonb_build_object(
             'forma', p.forma,
             'valor', p.valor
           ) order by p.forma, p.valor), '[]'::jsonb)
      into v_pag
      from public.vendas_pagamentos p
     where p.empresa_id = p_empresa and p.venda_id = p_origem_id;
  else
    v_pag := '[]'::jsonb;
  end if;

  return jsonb_build_object(
    'empresa_id', v_doc.empresa_id,
    'loja_id', v_doc.loja_id,
    'origem', v_doc.origem,
    'origem_id', coalesce(v_doc.venda_id, v_doc.os_id),
    'numero', v_doc.conteudo -> 'numero',
    'total', v_doc.conteudo -> 'total',
    'cliente_cpf', v_doc.conteudo -> 'cliente_cpf',
    'ocorrido_em', v_doc.conteudo -> 'ocorrido_em',
    'status', v_doc.conteudo -> 'status',
    'cadastro', v_doc.conteudo -> 'cadastro',
    'pendencias', to_jsonb(coalesce(v_doc.pendencias, '{}'::text[])),
    'obrigacoes_ativas', v_doc.obrigacoes_ativas,
    'regra_versao', v_doc.regra_versao,
    'itens', v_itens,
    'pagamentos', v_pag
  );
end $$;

comment on function public.fiscal_emissao_snapshot(uuid, text, uuid) is
  'Lê o snapshot fiscal congelado do documento + unidade/pagamentos da venda para montar o payload NFC-e. Só service_role.';


-- ---------------------------------------------------------------------
-- 7. Controle de tentativas de emissão (só service_role)
-- ---------------------------------------------------------------------
create or replace function public.fiscal_emissao_iniciar(
  p_empresa         uuid,
  p_loja            uuid,
  p_origem          text,
  p_origem_id       uuid,
  p_idempotency_key text,
  p_payload_hash    text,
  p_payload         jsonb,
  p_ambiente        text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_origem  text := lower(trim(coalesce(p_origem, '')));
  v_key     text := trim(coalesce(p_idempotency_key, ''));
  v_hash    text := trim(coalesce(p_payload_hash, ''));
  v_amb     text := coalesce(nullif(trim(coalesce(p_ambiente, '')), ''), 'homologacao');
  v_venda   public.vendas%rowtype;
  v_os      public.ordens_servico%rowtype;
  v_exist   public.fiscal_emissao%rowtype;
  v_nova    public.fiscal_emissao%rowtype;
begin
  if v_origem not in ('venda', 'os') then
    raise exception 'Origem inválida para emissão fiscal: use venda ou os.' using errcode = 'P0001';
  end if;
  if p_empresa is null or p_loja is null or p_origem_id is null then
    raise exception 'Informe a empresa, a loja e o documento da emissão.' using errcode = 'P0001';
  end if;
  if v_key !~ '^[A-Za-z0-9_.:-]{8,255}$' then
    raise exception 'Idempotency-Key inválida: use de 8 a 255 caracteres entre letras, números, ponto, dois-pontos, hífen ou sublinhado.'
      using errcode = 'P0001';
  end if;
  if v_hash = '' then
    raise exception 'Informe o hash do payload da emissão.' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload da emissão inválido.' using errcode = 'P0001';
  end if;
  if v_amb not in ('homologacao', 'producao') then
    raise exception 'Ambiente da emissão inválido: use homologacao ou producao.' using errcode = 'P0001';
  end if;

  if v_origem = 'venda' then
    select * into v_venda
      from public.vendas
     where empresa_id = p_empresa and loja_id = p_loja and id = p_origem_id;
    if not found then
      raise exception 'Venda não encontrada nesta empresa e loja.' using errcode = 'P0001';
    end if;
    if v_venda.status = 'cancelada' then
      return jsonb_build_object('acao', 'documento_cancelado');
    end if;
    if v_venda.nfce_status in ('emitida', 'cancelada') then
      return jsonb_build_object('acao', 'ja_emitida', 'situacao', v_venda.nfce_status);
    end if;
  else
    select * into v_os
      from public.ordens_servico
     where empresa_id = p_empresa and loja_id = p_loja and id = p_origem_id;
    if not found then
      raise exception 'Ordem de serviço não encontrada nesta empresa e loja.' using errcode = 'P0001';
    end if;
    if v_os.status = 'cancelada' then
      return jsonb_build_object('acao', 'documento_cancelado');
    end if;
  end if;

  select * into v_exist
    from public.fiscal_emissao
   where empresa_id = p_empresa
     and loja_id = p_loja
     and provedor = 'notaas'
     and idempotency_key = v_key
     for update;

  if found then
    if v_exist.payload_hash <> v_hash or v_exist.origem <> v_origem or v_exist.origem_id <> p_origem_id then
      return jsonb_build_object(
        'acao', 'conflito', 'id', v_exist.id, 'situacao', v_exist.situacao, 'invoice_id', v_exist.invoice_id,
        'mensagem', 'Idempotency-Key já usada com outro conteúdo para esta loja.'
      );
    end if;
    return jsonb_build_object(
      'acao', 'existente', 'id', v_exist.id, 'situacao', v_exist.situacao, 'invoice_id', v_exist.invoice_id,
      'chave_acesso', v_exist.chave_acesso, 'protocolo', v_exist.protocolo, 'qrcode', v_exist.qrcode,
      'mensagem', v_exist.mensagem, 'origem', v_exist.origem, 'origem_id', v_exist.origem_id
    );
  end if;

  begin
    insert into public.fiscal_emissao (
      empresa_id, loja_id, origem, origem_id, provedor, ambiente, idempotency_key, payload_hash, payload, situacao
    ) values (
      p_empresa, p_loja, v_origem, p_origem_id, 'notaas', v_amb, v_key, v_hash, p_payload, 'enviando'
    )
    returning * into v_nova;

    return jsonb_build_object('acao', 'nova', 'id', v_nova.id, 'situacao', v_nova.situacao);
  exception when unique_violation then
    select * into v_exist
      from public.fiscal_emissao
     where empresa_id = p_empresa
       and loja_id = p_loja
       and provedor = 'notaas'
       and idempotency_key = v_key
       for update;
    if v_exist.payload_hash <> v_hash or v_exist.origem <> v_origem or v_exist.origem_id <> p_origem_id then
      return jsonb_build_object(
        'acao', 'conflito', 'id', v_exist.id, 'situacao', v_exist.situacao, 'invoice_id', v_exist.invoice_id,
        'mensagem', 'Idempotency-Key já usada com outro conteúdo para esta loja.'
      );
    end if;
    return jsonb_build_object(
      'acao', 'existente', 'id', v_exist.id, 'situacao', v_exist.situacao, 'invoice_id', v_exist.invoice_id,
      'chave_acesso', v_exist.chave_acesso, 'protocolo', v_exist.protocolo, 'qrcode', v_exist.qrcode,
      'mensagem', v_exist.mensagem, 'origem', v_exist.origem, 'origem_id', v_exist.origem_id
    );
  end;
end $$;

comment on function public.fiscal_emissao_iniciar(uuid, uuid, text, uuid, text, text, jsonb, text) is
  'Reserva (ou devolve) a tentativa de emissão pela Idempotency-Key: nova, existente ou conflito de payload. Só service_role.';

create or replace function public.fiscal_emissao_guardar_invoice(
  p_empresa         uuid,
  p_loja            uuid,
  p_idempotency_key text,
  p_invoice_id      text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_key     text := trim(coalesce(p_idempotency_key, ''));
  v_invoice text := trim(coalesce(p_invoice_id, ''));
  v_em      public.fiscal_emissao%rowtype;
begin
  if v_invoice = '' or length(v_invoice) > 200 then
    raise exception 'invoiceId inválido.' using errcode = 'P0001';
  end if;
  select * into v_em
    from public.fiscal_emissao
   where empresa_id = p_empresa
     and loja_id = p_loja
     and provedor = 'notaas'
     and idempotency_key = v_key
     for update;
  if not found then
    raise exception 'Tentativa de emissão não encontrada.' using errcode = 'P0001';
  end if;
  if v_em.invoice_id is not null then
    if v_em.invoice_id = v_invoice then
      return jsonb_build_object('id', v_em.id, 'situacao', v_em.situacao, 'invoice_id', v_em.invoice_id);
    end if;
    raise exception 'Tentativa de emissão já está vinculada a outra nota.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.fiscal_emissao e
     where e.provedor = 'notaas' and e.invoice_id = v_invoice and e.id <> v_em.id
  ) then
    raise exception 'invoiceId já vinculado a outra emissão.' using errcode = 'P0001';
  end if;

  update public.fiscal_emissao
     set invoice_id = v_invoice,
         situacao = case when situacao = 'enviando' then 'pendente' else situacao end,
         atualizado_em = now()
   where id = v_em.id
  returning * into v_em;

  return jsonb_build_object('id', v_em.id, 'situacao', v_em.situacao, 'invoice_id', v_em.invoice_id);
end $$;

comment on function public.fiscal_emissao_guardar_invoice(uuid, uuid, text, text) is
  'Vincula o invoiceId (202 da NotaaS) à tentativa, uma única vez por chave; idempotente para o mesmo invoiceId. Só service_role.';

create or replace function public.fiscal_emissao_marcar(
  p_empresa         uuid,
  p_loja            uuid,
  p_idempotency_key text,
  p_situacao        text,
  p_mensagem        text
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_key  text := trim(coalesce(p_idempotency_key, ''));
  v_sit  text := lower(trim(coalesce(p_situacao, '')));
  v_msg  text := nullif(trim(coalesce(p_mensagem, '')), '');
  v_em   public.fiscal_emissao%rowtype;
begin
  if v_sit not in ('enviando', 'erro', 'conflito') then
    raise exception 'Situação de marcação inválida: use enviando, erro ou conflito.' using errcode = 'P0001';
  end if;
  if v_sit = 'erro' and v_msg is null then
    raise exception 'Informe o motivo do erro da emissão.' using errcode = 'P0001';
  end if;
  select * into v_em
    from public.fiscal_emissao
   where empresa_id = p_empresa
     and loja_id = p_loja
     and provedor = 'notaas'
     and idempotency_key = v_key
     for update;
  if not found then
    raise exception 'Tentativa de emissão não encontrada.' using errcode = 'P0001';
  end if;
  if v_em.invoice_id is not null then
    raise exception 'Tentativa já tem invoiceId: registre o resultado pelo webhook/status.' using errcode = 'P0001';
  end if;

  update public.fiscal_emissao
     set situacao = v_sit,
         mensagem = v_msg,
         resolvido_em = case when v_sit = 'erro' then now() else resolvido_em end,
         atualizado_em = now()
   where id = v_em.id;

  if v_sit = 'erro' and v_em.origem = 'venda' then
    update public.vendas
       set nfce_status = 'erro',
           nfce_erro = v_msg,
           nfce_chave = null,
           nfce_qrcode = null
     where empresa_id = v_em.empresa_id
       and id = v_em.origem_id
       and status <> 'cancelada'
       and nfce_status not in ('emitida', 'cancelada');
  end if;

  return jsonb_build_object('id', v_em.id, 'situacao', v_sit, 'mensagem', v_msg);
end $$;

comment on function public.fiscal_emissao_marcar(uuid, uuid, text, text, text) is
  'Marca tentativa sem invoiceId (envio incerto, conflito ou rejeição síncrona antes do invoiceId). Nunca altera nota já emitida/cancelada. Só service_role.';


-- ---------------------------------------------------------------------
-- 8. Webhook: dedup e resultado fiscal (só service_role)
-- ---------------------------------------------------------------------
create or replace function public.fiscal_evento_registrar(
  p_evento_id  text,
  p_tipo       text,
  p_invoice_id text default null,
  p_payload    jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento text := trim(coalesce(p_evento_id, ''));
  v_tipo   text := trim(coalesce(p_tipo, ''));
  v_inv    text := nullif(trim(coalesce(p_invoice_id, '')), '');
  v_ins    text;
  v_res    text;
  v_proc   timestamptz;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if v_tipo = '' then
    raise exception 'Informe o tipo do evento.' using errcode = 'P0001';
  end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload do evento inválido.' using errcode = 'P0001';
  end if;

  insert into public.fiscal_eventos (evento_id, provedor, tipo, invoice_id, payload)
  values (v_evento, 'notaas', v_tipo, v_inv, p_payload)
  on conflict (evento_id) do nothing
  returning evento_id into v_ins;

  if v_ins is not null then
    return jsonb_build_object('novo', true, 'processado', false, 'resultado', null);
  end if;

  select resultado, processado_em into v_res, v_proc
    from public.fiscal_eventos
   where evento_id = v_evento;
  return jsonb_build_object('novo', false, 'processado', v_proc is not null, 'resultado', v_res);
end $$;

comment on function public.fiscal_evento_registrar(text, text, text, jsonb) is
  'Registra o evento de webhook com dedup por evento_id. Devolve novo/processado/resultado. Só service_role.';

create or replace function public.fiscal_resultado_registrar(
  p_evento_id  text,
  p_invoice_id text,
  p_status     text,
  p_chave      text default null,
  p_protocolo  text default null,
  p_qrcode     text default null,
  p_mensagem   text default null
)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_tem_evento boolean := nullif(trim(coalesce(p_evento_id, '')), '') is not null;
  v_evento     public.fiscal_eventos%rowtype;
  v_em         public.fiscal_emissao%rowtype;
  v_venda      public.vendas%rowtype;
  v_invoice    text := trim(coalesce(p_invoice_id, ''));
  v_status     text := lower(trim(coalesce(p_status, '')));
  v_chave      text := nullif(trim(coalesce(p_chave, '')), '');
  v_protocolo  text := nullif(trim(coalesce(p_protocolo, '')), '');
  v_qrcode     text := nullif(trim(coalesce(p_qrcode, '')), '');
  v_mensagem   text := nullif(trim(coalesce(p_mensagem, '')), '');
  v_resultado  text;
  v_situacao   text;
  v_nfce_status text;
  v_empresa    uuid;
  v_loja       uuid;
  v_origem     text;
  v_origem_id  uuid;
begin
  if v_status not in ('emitida', 'erro', 'cancelada') then
    raise exception 'Status do resultado fiscal inválido: use emitida, erro ou cancelada.' using errcode = 'P0001';
  end if;
  if v_invoice = '' or length(v_invoice) > 200 then
    raise exception 'Informe o invoiceId do resultado fiscal.' using errcode = 'P0001';
  end if;

  if v_tem_evento then
    select * into v_evento from public.fiscal_eventos where evento_id = trim(p_evento_id) for update;
    if not found then
      raise exception 'Evento não encontrado.' using errcode = 'P0001';
    end if;
    if v_evento.processado_em is not null then
      return jsonb_build_object(
        'resultado', 'evento_ja_processado',
        'evento_id', v_evento.evento_id,
        'empresa_id', v_evento.empresa_id,
        'invoice_id', v_evento.invoice_id
      );
    end if;
  end if;

  select * into v_em
    from public.fiscal_emissao
   where provedor = 'notaas' and invoice_id = v_invoice
   for update;
  if not found then
    if v_tem_evento then
      update public.fiscal_eventos
         set resultado = 'invoice_nao_encontrada', processado_em = now()
       where evento_id = v_evento.evento_id;
    end if;
    return jsonb_build_object(
      'resultado', 'invoice_nao_encontrada',
      'evento_id', nullif(trim(coalesce(p_evento_id, '')), ''),
      'invoice_id', v_invoice
    );
  end if;

  v_empresa := v_em.empresa_id;
  v_loja := v_em.loja_id;
  v_origem := v_em.origem;
  v_origem_id := v_em.origem_id;
  v_situacao := v_em.situacao;

  if v_origem = 'venda' then
    select * into v_venda
      from public.vendas
     where empresa_id = v_empresa and id = v_origem_id
     for update;
    if not found then
      raise exception 'Venda da emissão não encontrada.' using errcode = 'P0001';
    end if;
    v_nfce_status := v_venda.nfce_status;
  else
    v_nfce_status := null;
    perform 1
      from public.ordens_servico
     where empresa_id = v_empresa and id = v_origem_id
     for update;
    if not found then
      raise exception 'Ordem de serviço da emissão não encontrada.' using errcode = 'P0001';
    end if;
  end if;

  if v_origem = 'venda' and v_venda.status = 'cancelada' and v_status <> 'cancelada' then
    v_resultado := 'ignorado_estado';

  elsif v_status = 'emitida' then
    if v_chave is null or v_chave !~ '^\d{44}$' then
      raise exception 'Evento de emissão sem chave de acesso válida (44 dígitos).' using errcode = 'P0001';
    end if;
    if v_protocolo is null then
      raise exception 'Evento de emissão sem protocolo.' using errcode = 'P0001';
    end if;
    if v_qrcode is null then
      raise exception 'Evento de emissão sem QR Code.' using errcode = 'P0001';
    end if;

    if v_em.situacao = 'cancelada' then
      v_resultado := 'ignorado_estado';
      v_situacao := v_em.situacao;
    elsif v_em.situacao = 'emitida' and v_em.chave_acesso = v_chave then
      v_resultado := 'ja_aplicado';
      v_situacao := 'emitida';
    elsif v_origem = 'venda' and v_nfce_status = 'emitida' and v_venda.nfce_chave is distinct from v_chave then
      -- Nunca sobrescreve uma nota já autorizada por outra chave.
      v_resultado := 'ignorado_estado';
      v_situacao := v_em.situacao;
    else
      if v_origem = 'venda' then
        update public.vendas
           set nfce_status = 'emitida',
               nfce_chave = v_chave,
               nfce_qrcode = v_qrcode,
               nfce_erro = null,
               nfce_decisao = 'emitir'
         where id = v_venda.id;
      end if;
      update public.fiscal_emissao
         set situacao = 'emitida',
             chave_acesso = v_chave,
             protocolo = v_protocolo,
             qrcode = v_qrcode,
             mensagem = null,
             resolvido_em = now(),
             atualizado_em = now()
       where id = v_em.id;
      v_resultado := 'emitida';
      v_situacao := 'emitida';
    end if;

  elsif v_status = 'erro' then
    if v_mensagem is null then
      raise exception 'Evento de rejeição sem motivo.' using errcode = 'P0001';
    end if;
    if v_em.situacao in ('emitida', 'cancelada')
       or (v_origem = 'venda' and v_nfce_status in ('emitida', 'cancelada')) then
      v_resultado := 'ignorado_estado';
      v_situacao := v_em.situacao;
    elsif v_em.situacao = 'erro' and v_em.mensagem = v_mensagem then
      v_resultado := 'ja_aplicado';
      v_situacao := 'erro';
    else
      if v_origem = 'venda' then
        update public.vendas
           set nfce_status = 'erro',
               nfce_erro = v_mensagem,
               nfce_chave = null,
               nfce_qrcode = null
         where id = v_venda.id;
      end if;
      update public.fiscal_emissao
         set situacao = 'erro',
             chave_acesso = v_chave,
             protocolo = null,
             qrcode = null,
             mensagem = v_mensagem,
             resolvido_em = now(),
             atualizado_em = now()
       where id = v_em.id;
      v_resultado := 'erro';
      v_situacao := 'erro';
    end if;

  else -- cancelada
    if v_em.situacao = 'cancelada' then
      v_resultado := 'ja_aplicado';
      v_situacao := 'cancelada';
    elsif v_em.situacao <> 'emitida'
          and not (v_origem = 'venda' and v_nfce_status = 'emitida') then
      v_resultado := 'ignorado_estado';
      v_situacao := v_em.situacao;
    else
      if v_origem = 'venda' then
        update public.vendas
           set nfce_status = 'cancelada',
               nfce_chave = coalesce(v_venda.nfce_chave, v_chave),
               nfce_erro = null
         where id = v_venda.id;
      end if;
      update public.fiscal_emissao
         set situacao = 'cancelada',
             chave_acesso = coalesce(chave_acesso, v_chave),
             protocolo = coalesce(v_protocolo, protocolo),
             mensagem = coalesce(v_mensagem, mensagem),
             resolvido_em = now(),
             atualizado_em = now()
       where id = v_em.id;
      v_resultado := 'cancelada';
      v_situacao := 'cancelada';
    end if;
  end if;

  if v_tem_evento then
    update public.fiscal_eventos
       set resultado = v_resultado,
           empresa_id = v_empresa,
           processado_em = now()
     where evento_id = v_evento.evento_id;
  end if;

  return jsonb_build_object(
    'resultado', v_resultado,
    'evento_id', nullif(trim(coalesce(p_evento_id, '')), ''),
    'invoice_id', v_invoice,
    'empresa_id', v_empresa,
    'loja_id', v_loja,
    'origem', v_origem,
    'origem_id', v_origem_id,
    'situacao', v_situacao
  );
end $$;

comment on function public.fiscal_resultado_registrar(text, text, text, text, text, text, text) is
  'Aplica o resultado fiscal (emitida/erro/cancelada) pelo invoiceId guardado, via webhook/status server-side; idempotente e nunca sobrescreve nota autorizada. Só service_role.';


-- ---------------------------------------------------------------------
-- 9. Achado A-3: cliente não grava mais resultado fiscal
-- ---------------------------------------------------------------------
drop function if exists public.salvar_nfce(uuid, text, text, text, text);


-- ---------------------------------------------------------------------
-- 10. Privilégios: funções de cofre/resultado só service_role
-- ---------------------------------------------------------------------
revoke execute on function public.fiscal_credencial_salvar(uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.fiscal_credencial_obter(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.fiscal_credencial_remover(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.fiscal_emissao_snapshot(uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public.fiscal_emissao_iniciar(uuid, uuid, text, uuid, text, text, jsonb, text) from public, anon, authenticated;
revoke execute on function public.fiscal_emissao_guardar_invoice(uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.fiscal_emissao_marcar(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.fiscal_evento_registrar(text, text, text, jsonb) from public, anon, authenticated;
revoke execute on function public.fiscal_resultado_registrar(text, text, text, text, text, text, text) from public, anon, authenticated;

revoke execute on function public.fiscal_emissao_contexto(text, uuid) from public, anon;
grant execute on function public.fiscal_emissao_contexto(text, uuid) to authenticated;
revoke execute on function public.fiscal_emissao_contexto_loja(uuid) from public, anon;
grant execute on function public.fiscal_emissao_contexto_loja(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on public.fiscal_credenciais, public.fiscal_emissao, public.fiscal_eventos from service_role;
    grant execute on function public.fiscal_credencial_salvar(uuid, uuid, text, text, text, text) to service_role;
    grant execute on function public.fiscal_credencial_obter(uuid, uuid, text, text) to service_role;
    grant execute on function public.fiscal_credencial_remover(uuid, uuid, text, text) to service_role;
    grant execute on function public.fiscal_emissao_contexto(text, uuid) to service_role;
    grant execute on function public.fiscal_emissao_contexto_loja(uuid) to service_role;
    grant execute on function public.fiscal_emissao_snapshot(uuid, text, uuid) to service_role;
    grant execute on function public.fiscal_emissao_iniciar(uuid, uuid, text, uuid, text, text, jsonb, text) to service_role;
    grant execute on function public.fiscal_emissao_guardar_invoice(uuid, uuid, text, text) to service_role;
    grant execute on function public.fiscal_emissao_marcar(uuid, uuid, text, text, text) to service_role;
    grant execute on function public.fiscal_evento_registrar(text, text, text, jsonb) to service_role;
    grant execute on function public.fiscal_resultado_registrar(text, text, text, text, text, text, text) to service_role;
  end if;
end $$;

-- =====================================================================
--  Reversão (manual, se necessário):
--    create or replace function public.salvar_nfce(...) ... (migração 20261123120000);
--    drop function if exists public.fiscal_resultado_registrar(text, text, text, text, text, text, text);
--    drop function if exists public.fiscal_evento_registrar(text, text, text, jsonb);
--    drop function if exists public.fiscal_emissao_marcar(uuid, uuid, text, text, text);
--    drop function if exists public.fiscal_emissao_guardar_invoice(uuid, uuid, text, text);
--    drop function if exists public.fiscal_emissao_iniciar(uuid, uuid, text, uuid, text, text, jsonb, text);
--    drop function if exists public.fiscal_emissao_snapshot(uuid, text, uuid);
--    drop function if exists public.fiscal_emissao_contexto_loja(uuid);
--    drop function if exists public.fiscal_emissao_contexto(text, uuid);
--    drop function if exists public.fiscal_credencial_remover(uuid, uuid, text, text);
--    drop function if exists public.fiscal_credencial_obter(uuid, uuid, text, text);
--    drop function if exists public.fiscal_credencial_salvar(uuid, uuid, text, text, text, text);
--    drop table if exists public.fiscal_eventos;
--    drop table if exists public.fiscal_emissao;
--    drop table if exists public.fiscal_credenciais;
--  (O histórico de emissões/eventos é novo desta migration; nenhuma venda,
--   loja ou classificação existente é alterada pela reversão.)
-- =====================================================================
