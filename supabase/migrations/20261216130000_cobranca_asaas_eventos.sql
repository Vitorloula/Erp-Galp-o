-- =====================================================================
--  Assinatura / cobrança Asaas (T-034 — passo A1).
--
--  Base server-side da cobrança, sem dados de cartão e sem ativar assinatura:
--
--    public.cobranca_eventos  → eventos/webhooks recebidos, com dedup por
--                               evento_id (unique) e vínculo opcional com a
--                               empresa. Só o servidor (service role) acessa.
--    public.cobranca_contexto → leitura autenticada pelo dono: dados da
--                               empresa/plano/assinatura para montar a cobrança.
--    public.cobranca_salvar_ids_asaas → grava asaas_customer_id e
--                               asaas_subscription_id (RPC server-side).
--    public.cobranca_evento_registrar → registra evento com dedup (RPC
--                               server-side), base do webhook do passo A2.
--
--  Criar assinatura no Asaas NÃO confirma pagamento nem muda status,
--  plano ou pago_ate: isso fica para o webhook validado do passo A2.
-- =====================================================================

create table public.cobranca_eventos (
  id                     uuid primary key default gen_random_uuid(),
  evento_id              text not null unique check (length(trim(evento_id)) > 0),
  empresa_id             uuid references public.empresas (id) on delete cascade,
  tipo                   text not null check (length(trim(tipo)) > 0),
  asaas_pagamento_id     text,
  asaas_assinatura_id    text,
  payload                jsonb not null default '{}'::jsonb,
  recebido_em            timestamptz not null default now(),
  processado_em          timestamptz,
  resultado              text
);

create index cobranca_eventos_empresa_idx on public.cobranca_eventos (empresa_id);
create index cobranca_eventos_assinatura_idx on public.cobranca_eventos (asaas_assinatura_id);

comment on table public.cobranca_eventos is
  'Eventos/webhooks de cobrança do Asaas com dedup por evento_id; acesso somente server-side (service role).';
comment on column public.cobranca_eventos.evento_id is
  'Identificador único do evento no Asaas (ex.: evt_...). Repetição é ignorada.';
comment on column public.cobranca_eventos.processado_em is
  'Quando o evento terminou de ser processado (nulo = pendente). Preenchido no fluxo do webhook (A2).';

alter table public.cobranca_eventos enable row level security;
revoke all on public.cobranca_eventos from public, anon, authenticated;

-- ------------------------------------------------- contexto (dono, leitura)
create or replace function public.cobranca_contexto(
  p_empresa uuid,
  p_plano_id text
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_usuario    uuid := (select auth.uid());
  v_empresa    public.empresas;
  v_assinatura public.assinaturas;
  v_plano      public.planos;
  v_email      text;
begin
  if v_usuario is null
     or p_empresa not in (select app.empresas_com_papel(array['dono'])) then
    raise exception 'Somente o dono gerencia a assinatura.' using errcode = '42501';
  end if;

  select * into v_empresa from public.empresas where id = p_empresa;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = 'P0001';
  end if;

  select * into v_assinatura from public.assinaturas where empresa_id = p_empresa;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
  if v_assinatura.status = 'cortesia' then
    raise exception 'Conta cortesia não tem cobrança.' using errcode = 'P0001';
  end if;

  select * into v_plano from public.planos where id = p_plano_id;
  if not found or not v_plano.publico then
    raise exception 'Plano não disponível para assinatura.' using errcode = 'P0001';
  end if;

  select email into v_email from public.perfis where id = v_usuario;

  return jsonb_build_object(
    'empresa', jsonb_build_object(
      'id', v_empresa.id,
      'nome', v_empresa.nome,
      'razao_social', v_empresa.razao_social,
      'documento', v_empresa.documento
    ),
    'assinatura', jsonb_build_object(
      'plano_id', v_assinatura.plano_id,
      'status', v_assinatura.status,
      'trial_ate', v_assinatura.trial_ate,
      'pago_ate', v_assinatura.pago_ate,
      'asaas_customer_id', v_assinatura.asaas_customer_id,
      'asaas_subscription_id', v_assinatura.asaas_subscription_id
    ),
    'plano', jsonb_build_object(
      'id', v_plano.id,
      'nome', v_plano.nome,
      'preco_mensal', v_plano.preco_mensal
    ),
    'contato_email', v_email
  );
end $$;

-- ------------------------------------------- ids Asaas (somente servidor)
create or replace function public.cobranca_salvar_ids_asaas(
  p_empresa uuid,
  p_customer_id text default null,
  p_subscription_id text default null
)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_customer     text := nullif(trim(coalesce(p_customer_id, '')), '');
  v_subscription text := nullif(trim(coalesce(p_subscription_id, '')), '');
begin
  if p_empresa is null then
    raise exception 'Informe a empresa.' using errcode = 'P0001';
  end if;
  if v_customer is null and v_subscription is null then
    raise exception 'Informe ao menos um identificador do Asaas.' using errcode = 'P0001';
  end if;
  if v_customer is not null and length(v_customer) < 3 then
    raise exception 'Identificador de cliente do Asaas inválido.' using errcode = 'P0001';
  end if;
  if v_subscription is not null and length(v_subscription) < 3 then
    raise exception 'Identificador de assinatura do Asaas inválido.' using errcode = 'P0001';
  end if;

  update public.assinaturas
     set asaas_customer_id = coalesce(v_customer, asaas_customer_id),
         asaas_subscription_id = coalesce(v_subscription, asaas_subscription_id),
         atualizado_em = now()
   where empresa_id = p_empresa;

  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
end $$;

-- ------------------------------------------ eventos (somente servidor, A2)
create or replace function public.cobranca_evento_registrar(
  p_evento_id text,
  p_tipo text,
  p_empresa uuid default null,
  p_asaas_pagamento_id text default null,
  p_asaas_assinatura_id text default null,
  p_payload jsonb default '{}'::jsonb
)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento text := trim(coalesce(p_evento_id, ''));
  v_tipo   text := trim(coalesce(p_tipo, ''));
  v_linhas integer;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if v_tipo = '' then
    raise exception 'Informe o tipo do evento.' using errcode = 'P0001';
  end if;
  if p_payload is not null and jsonb_typeof(p_payload) <> 'object' then
    raise exception 'Payload do evento inválido.' using errcode = 'P0001';
  end if;

  insert into public.cobranca_eventos (
    evento_id, empresa_id, tipo, asaas_pagamento_id, asaas_assinatura_id, payload
  ) values (
    v_evento,
    p_empresa,
    v_tipo,
    nullif(trim(coalesce(p_asaas_pagamento_id, '')), ''),
    nullif(trim(coalesce(p_asaas_assinatura_id, '')), ''),
    coalesce(p_payload, '{}'::jsonb)
  )
  on conflict (evento_id) do nothing;

  get diagnostics v_linhas = row_count;
  return v_linhas > 0;
end $$;

comment on function public.cobranca_salvar_ids_asaas(uuid, text, text) is
  'Server-side: grava asaas_customer_id/asaas_subscription_id sem alterar plano, status ou datas.';
comment on function public.cobranca_evento_registrar(text, text, uuid, text, text, jsonb) is
  'Server-side: registra evento de cobrança com dedup por evento_id; devolve true se inseriu, false se repetido.';

revoke execute on function public.cobranca_contexto(uuid, text) from public, anon;
grant execute on function public.cobranca_contexto(uuid, text) to authenticated;

revoke execute on function public.cobranca_salvar_ids_asaas(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.cobranca_evento_registrar(text, text, uuid, text, text, jsonb) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.cobranca_salvar_ids_asaas(uuid, text, text) to service_role;
    grant execute on function public.cobranca_evento_registrar(text, text, uuid, text, text, jsonb) to service_role;
  end if;
end $$;
