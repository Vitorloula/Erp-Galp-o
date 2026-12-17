-- =====================================================================
--  Assinatura / cobrança Asaas (T-034 — passo A2).
--
--  Webhook validado + revalidação na API + prorrogação idempotente:
--
--    public.cobranca_pagamentos → um registro por pagamento Asaas
--                               (asaas_pagamento_id único): cada pagamento
--                               prorroga pago_ate uma única vez, guarda o
--                               período concedido e o estorno/cancelamento.
--    public.cobranca_empresa_por_asaas → resolve a empresa pelos ids do
--                               Asaas já revalidados na API (server-side).
--    public.cobranca_evento_marcar → finaliza evento (ignorado, pendente
--                               de conciliação etc.), server-side.
--    public.cobranca_pagamento_confirmar → prorroga pago_ate em +1 mês e
--                               ativa (trial→ativa) de forma idempotente.
--    public.cobranca_pagamento_estornar → reverte a prorrogação e deixa o
--                               estado claro (cancelada se não houver
--                               cobertura paga futura; ativa se houver).
--    public.cobranca_pagamento_cancelar → cancelamento de cobrança não
--                               paga (não mexe em assinatura ativa).
--    public.cobranca_assinatura_cancelar → cancela a assinatura com
--                               estado claro ('cancelada').
--
--  Todas as RPCs novas são SECURITY DEFINER, search_path = '' e
--  executáveis apenas por service_role. Nenhum usuário autenticado
--  prorroga, estorna ou cancela a própria assinatura.
--
--  Critério da Frente H (auditoria): pagamento confirmado somente por
--  evento autenticado E reconsultado no Asaas; evento/pagamento repetido
--  não prorroga duas vezes; estorno/cancelamento revertem com estado claro.
-- =====================================================================

create table public.cobranca_pagamentos (
  id                     uuid primary key default gen_random_uuid(),
  asaas_pagamento_id     text not null unique check (length(trim(asaas_pagamento_id)) > 0),
  empresa_id             uuid not null references public.empresas (id) on delete cascade,
  asaas_assinatura_id    text,
  asaas_customer_id      text,
  status                 text not null default 'aplicado'
                           constraint cobranca_pagamentos_status_check
                           check (status in ('aplicado', 'estornado', 'cancelado')),
  valor                  numeric(10, 2),
  pago_em                date,
  evento_confirmacao_id  text,
  pago_ate_anterior      timestamptz,
  pago_ate_base          timestamptz,
  pago_ate_novo          timestamptz,
  evento_estorno_id      text,
  motivo                 text,
  aplicado_em            timestamptz not null default now(),
  revertido_em           timestamptz,
  atualizado_em          timestamptz not null default now(),
  constraint cobranca_pagamentos_aplicado_check
    check (status <> 'aplicado' or (pago_ate_base is not null and pago_ate_novo is not null))
);

create index cobranca_pagamentos_empresa_idx on public.cobranca_pagamentos (empresa_id);
create index cobranca_pagamentos_assinatura_idx on public.cobranca_pagamentos (asaas_assinatura_id);

comment on table public.cobranca_pagamentos is
  'Pagamentos do Asaas já aplicados/estornados/cancelados (um por asaas_pagamento_id); acesso somente server-side via RPCs.';
comment on column public.cobranca_pagamentos.status is
  'aplicado = prorrogou pago_ate; estornado = estorno confirmado (com ou sem prorrogação anterior); cancelado = cobrança excluída sem pagamento.';
comment on column public.cobranca_pagamentos.pago_ate_base is
  'Início do período concedido (maior entre pago_ate anterior e o instante da confirmação).';
comment on column public.cobranca_pagamentos.pago_ate_novo is
  'Fim do período concedido (+1 mês) no momento em que o pagamento foi aplicado.';
comment on column public.cobranca_pagamentos.evento_confirmacao_id is
  'Evento que confirmou o pagamento (nulo quando o estorno/cancelamento chegou sem prorrogação aplicada).';

alter table public.cobranca_pagamentos enable row level security;
revoke all on public.cobranca_pagamentos from public, anon, authenticated;

-- ------------------------------------------ resolve empresa pelos ids Asaas
create or replace function public.cobranca_empresa_por_asaas(
  p_assinatura_id text default null,
  p_customer_id text default null,
  p_external_reference text default null
)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_emp uuid;
  v_sub text := nullif(trim(coalesce(p_assinatura_id, '')), '');
  v_cus text := nullif(trim(coalesce(p_customer_id, '')), '');
  v_ext text := nullif(trim(coalesce(p_external_reference, '')), '');
begin
  if v_sub is not null then
    select a.empresa_id into v_emp
      from public.assinaturas a
     where a.asaas_subscription_id = v_sub
     limit 1;
    if found then
      return v_emp;
    end if;
  end if;

  if v_cus is not null then
    select a.empresa_id into v_emp
      from public.assinaturas a
     where a.asaas_customer_id = v_cus
     limit 1;
    if found then
      return v_emp;
    end if;
  end if;

  if v_ext is not null
     and v_ext ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select a.empresa_id into v_emp
      from public.assinaturas a
     where a.empresa_id = v_ext::uuid;
    if found then
      return v_emp;
    end if;
  end if;

  return null;
end $$;

-- --------------------------------------------- finaliza evento (server-side)
create or replace function public.cobranca_evento_marcar(
  p_evento_id text,
  p_resultado text,
  p_empresa uuid default null,
  p_processado boolean default false
)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento    text := trim(coalesce(p_evento_id, ''));
  v_resultado text := trim(coalesce(p_resultado, ''));
  v_linhas    integer;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if v_resultado = '' then
    raise exception 'Informe o resultado do evento.' using errcode = 'P0001';
  end if;

  update public.cobranca_eventos
     set empresa_id = coalesce(empresa_id, p_empresa),
         resultado = v_resultado,
         processado_em = case when p_processado then coalesce(processado_em, now()) else processado_em end
   where evento_id = v_evento;
  get diagnostics v_linhas = row_count;
  return v_linhas > 0;
end $$;

-- ------------------------------------------------ confirma pagamento (+1 mês)
create or replace function public.cobranca_pagamento_confirmar(
  p_evento_id text,
  p_empresa uuid,
  p_asaas_pagamento_id text,
  p_asaas_assinatura_id text default null,
  p_asaas_customer_id text default null,
  p_valor numeric default null,
  p_pago_em date default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento    text := trim(coalesce(p_evento_id, ''));
  v_pag_id    text := trim(coalesce(p_asaas_pagamento_id, ''));
  v_sub       text := nullif(trim(coalesce(p_asaas_assinatura_id, '')), '');
  v_cus       text := nullif(trim(coalesce(p_asaas_customer_id, '')), '');
  v_assin     public.assinaturas;
  v_pag       public.cobranca_pagamentos;
  v_base      timestamptz;
  v_novo      timestamptz;
  v_resultado text;
  v_linhas    integer;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if p_empresa is null then
    raise exception 'Informe a empresa.' using errcode = 'P0001';
  end if;
  if v_pag_id = '' then
    raise exception 'Informe o id do pagamento no Asaas.' using errcode = 'P0001';
  end if;
  if p_valor is not null and p_valor < 0 then
    raise exception 'Valor do pagamento inválido.' using errcode = 'P0001';
  end if;

  perform 1 from public.cobranca_eventos where evento_id = v_evento;
  if not found then
    raise exception 'Evento não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_assin from public.assinaturas where empresa_id = p_empresa for update;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
  if v_sub is not null and v_assin.asaas_subscription_id is not null
     and v_assin.asaas_subscription_id <> v_sub then
    raise exception 'Assinatura do Asaas não confere com a empresa.' using errcode = 'P0001';
  end if;

  if v_assin.status = 'cortesia' then
    v_resultado := 'conta_cortesia';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  select * into v_pag from public.cobranca_pagamentos where asaas_pagamento_id = v_pag_id;
  if found then
    if v_pag.empresa_id <> p_empresa then
      raise exception 'Pagamento pertence a outra empresa.' using errcode = 'P0001';
    end if;
    -- Mesmo pagamento já conhecido: nunca prorroga de novo (idempotência por pagamento).
    v_resultado := case v_pag.status
      when 'aplicado' then 'ja_aplicado'
      when 'estornado' then 'pagamento_estornado'
      else 'pagamento_cancelado'
    end;
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  -- Próximo período: +1 mês a partir do maior entre pago_ate e agora.
  -- (Em atraso, conta de agora em diante; nunca encurta período já pago.)
  v_base := greatest(coalesce(v_assin.pago_ate, now()), now());
  v_novo := v_base + interval '1 month';

  insert into public.cobranca_pagamentos (
    asaas_pagamento_id, empresa_id, asaas_assinatura_id, asaas_customer_id,
    status, valor, pago_em, evento_confirmacao_id,
    pago_ate_anterior, pago_ate_base, pago_ate_novo
  ) values (
    v_pag_id, p_empresa, v_sub, v_cus,
    'aplicado', p_valor, p_pago_em, v_evento,
    v_assin.pago_ate, v_base, v_novo
  )
  on conflict (asaas_pagamento_id) do nothing;
  get diagnostics v_linhas = row_count;
  if v_linhas = 0 then
    -- Corrida: outro processo aplicou o mesmo pagamento primeiro.
    v_resultado := 'ja_aplicado';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  update public.assinaturas
     set status = 'ativa',
         pago_ate = v_novo,
         asaas_subscription_id = coalesce(asaas_subscription_id, v_sub),
         asaas_customer_id = coalesce(asaas_customer_id, v_cus),
         atualizado_em = now()
   where empresa_id = p_empresa;

  v_resultado := 'prorrogado';
  update public.cobranca_eventos
     set empresa_id = coalesce(empresa_id, p_empresa),
         processado_em = coalesce(processado_em, now()),
         resultado = case when processado_em is null then v_resultado else resultado end
   where evento_id = v_evento;

  return jsonb_build_object(
    'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', true,
    'status_anterior', v_assin.status, 'status', 'ativa',
    'pago_ate_anterior', v_assin.pago_ate, 'pago_ate', v_novo,
    'asaas_pagamento_id', v_pag_id, 'asaas_assinatura_id', v_sub
  );
end $$;

-- --------------------------------------------------- estorno (reverte período)
create or replace function public.cobranca_pagamento_estornar(
  p_evento_id text,
  p_empresa uuid,
  p_asaas_pagamento_id text,
  p_asaas_assinatura_id text default null,
  p_motivo text default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento     text := trim(coalesce(p_evento_id, ''));
  v_pag_id     text := trim(coalesce(p_asaas_pagamento_id, ''));
  v_sub        text := nullif(trim(coalesce(p_asaas_assinatura_id, '')), '');
  v_motivo     text := nullif(trim(coalesce(p_motivo, '')), '');
  v_assin      public.assinaturas;
  v_pag        public.cobranca_pagamentos;
  v_restante   public.cobranca_pagamentos;
  v_baseline   timestamptz;
  v_pago       timestamptz;
  v_resultado  text;
  v_status     text;
  v_linhas     integer;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if p_empresa is null then
    raise exception 'Informe a empresa.' using errcode = 'P0001';
  end if;
  if v_pag_id = '' then
    raise exception 'Informe o id do pagamento no Asaas.' using errcode = 'P0001';
  end if;

  perform 1 from public.cobranca_eventos where evento_id = v_evento;
  if not found then
    raise exception 'Evento não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_assin from public.assinaturas where empresa_id = p_empresa for update;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
  if v_sub is not null and v_assin.asaas_subscription_id is not null
     and v_assin.asaas_subscription_id <> v_sub then
    raise exception 'Assinatura do Asaas não confere com a empresa.' using errcode = 'P0001';
  end if;

  if v_assin.status = 'cortesia' then
    v_resultado := 'conta_cortesia';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  select * into v_pag from public.cobranca_pagamentos where asaas_pagamento_id = v_pag_id for update;

  if found and v_pag.empresa_id <> p_empresa then
    raise exception 'Pagamento pertence a outra empresa.' using errcode = 'P0001';
  end if;

  if found and v_pag.status = 'estornado' then
    -- Estorno repetido (mesmo pagamento, outro evento): nada muda.
    v_resultado := 'estorno_ja_aplicado';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  if not found then
    -- Estorno sem prorrogação aplicada (ex.: chegou antes da confirmação):
    -- fica registrado como estornado para que o mesmo pagamento nunca prorrogue.
    insert into public.cobranca_pagamentos (
      asaas_pagamento_id, empresa_id, asaas_assinatura_id, status,
      evento_estorno_id, motivo, revertido_em
    ) values (
      v_pag_id, p_empresa, v_sub, 'estornado',
      v_evento, coalesce(v_motivo, 'estorno_sem_aplicacao'), now()
    )
    on conflict (asaas_pagamento_id) do nothing;
    get diagnostics v_linhas = row_count;
    v_resultado := case when v_linhas > 0 then 'estorno_registrado' else 'estorno_ja_aplicado' end;
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  if v_pag.status = 'cancelado' then
    -- Cobrança cancelada sem pagamento: só registra o estorno, sem tocar na assinatura.
    update public.cobranca_pagamentos
       set status = 'estornado',
           evento_estorno_id = v_evento,
           motivo = coalesce(v_motivo, motivo),
           revertido_em = now(),
           atualizado_em = now()
     where id = v_pag.id;
    v_resultado := 'estorno_registrado';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  -- status 'aplicado': recalcula o pago_ate como se o pagamento estornado nunca
  -- tivesse existido (linha de base + pagamentos aplicados em ordem de aplicação).
  select p.pago_ate_anterior into v_baseline
    from public.cobranca_pagamentos p
   where p.empresa_id = p_empresa
     and p.evento_confirmacao_id is not null
   order by p.aplicado_em, p.id
   limit 1;

  v_pago := v_baseline;
  for v_restante in
    select p.*
      from public.cobranca_pagamentos p
     where p.empresa_id = p_empresa
       and p.status = 'aplicado'
       and p.asaas_pagamento_id <> v_pag_id
     order by p.aplicado_em, p.id
  loop
    v_pago := greatest(coalesce(v_pago, v_restante.aplicado_em), v_restante.aplicado_em) + interval '1 month';
  end loop;

  v_status := case when v_pago is not null and v_pago > now() then 'ativa' else 'cancelada' end;

  update public.assinaturas
     set pago_ate = v_pago,
         status = v_status,
         atualizado_em = now()
   where empresa_id = p_empresa;

  update public.cobranca_pagamentos
     set status = 'estornado',
         evento_estorno_id = v_evento,
         motivo = coalesce(v_motivo, motivo),
         revertido_em = now(),
         atualizado_em = now()
   where id = v_pag.id;

  v_resultado := 'estorno_aplicado';
  update public.cobranca_eventos
     set empresa_id = coalesce(empresa_id, p_empresa),
         processado_em = coalesce(processado_em, now()),
         resultado = case when processado_em is null then v_resultado else resultado end
   where evento_id = v_evento;

  return jsonb_build_object(
    'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', true,
    'status_anterior', v_assin.status, 'status', v_status,
    'pago_ate_anterior', v_assin.pago_ate, 'pago_ate', v_pago,
    'asaas_pagamento_id', v_pag_id
  );
end $$;

-- ------------------------------------------- cancelamento de cobrança (não paga)
create or replace function public.cobranca_pagamento_cancelar(
  p_evento_id text,
  p_empresa uuid,
  p_asaas_pagamento_id text,
  p_asaas_assinatura_id text default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento    text := trim(coalesce(p_evento_id, ''));
  v_pag_id    text := trim(coalesce(p_asaas_pagamento_id, ''));
  v_sub       text := nullif(trim(coalesce(p_asaas_assinatura_id, '')), '');
  v_assin     public.assinaturas;
  v_pag       public.cobranca_pagamentos;
  v_resultado text;
  v_linhas    integer;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if p_empresa is null then
    raise exception 'Informe a empresa.' using errcode = 'P0001';
  end if;
  if v_pag_id = '' then
    raise exception 'Informe o id do pagamento no Asaas.' using errcode = 'P0001';
  end if;

  perform 1 from public.cobranca_eventos where evento_id = v_evento;
  if not found then
    raise exception 'Evento não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_assin from public.assinaturas where empresa_id = p_empresa for update;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
  if v_sub is not null and v_assin.asaas_subscription_id is not null
     and v_assin.asaas_subscription_id <> v_sub then
    raise exception 'Assinatura do Asaas não confere com a empresa.' using errcode = 'P0001';
  end if;

  if v_assin.status = 'cortesia' then
    v_resultado := 'conta_cortesia';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
      'asaas_pagamento_id', v_pag_id
    );
  end if;

  select * into v_pag from public.cobranca_pagamentos where asaas_pagamento_id = v_pag_id for update;

  if found and v_pag.empresa_id <> p_empresa then
    raise exception 'Pagamento pertence a outra empresa.' using errcode = 'P0001';
  end if;

  if found then
    v_resultado := case v_pag.status
      when 'cancelado' then 'cancelamento_ja_registrado'
      when 'estornado' then 'pagamento_estornado'
      else 'cancelamento_ignorado_pagamento_aplicado'
    end;
  else
    insert into public.cobranca_pagamentos (
      asaas_pagamento_id, empresa_id, asaas_assinatura_id, status, motivo
    ) values (
      v_pag_id, p_empresa, v_sub, 'cancelado', 'cobranca_cancelada'
    )
    on conflict (asaas_pagamento_id) do nothing;
    get diagnostics v_linhas = row_count;
    v_resultado := case when v_linhas > 0 then 'cobranca_cancelada' else 'cancelamento_ja_registrado' end;
  end if;

  update public.cobranca_eventos
     set empresa_id = coalesce(empresa_id, p_empresa),
         processado_em = coalesce(processado_em, now()),
         resultado = case when processado_em is null then v_resultado else resultado end
   where evento_id = v_evento;

  return jsonb_build_object(
    'resultado', v_resultado, 'empresa_id', p_empresa,
    'alterado', false,
    'status', v_assin.status, 'status_anterior', v_assin.status,
    'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
    'asaas_pagamento_id', v_pag_id
  );
end $$;

-- ------------------------------------------- cancelamento da assinatura
create or replace function public.cobranca_assinatura_cancelar(
  p_evento_id text,
  p_empresa uuid,
  p_asaas_assinatura_id text default null,
  p_motivo text default null
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_evento    text := trim(coalesce(p_evento_id, ''));
  v_sub       text := nullif(trim(coalesce(p_asaas_assinatura_id, '')), '');
  v_motivo    text := nullif(trim(coalesce(p_motivo, '')), '');
  v_assin     public.assinaturas;
  v_resultado text;
begin
  if v_evento = '' then
    raise exception 'Informe o id do evento.' using errcode = 'P0001';
  end if;
  if p_empresa is null then
    raise exception 'Informe a empresa.' using errcode = 'P0001';
  end if;

  perform 1 from public.cobranca_eventos where evento_id = v_evento;
  if not found then
    raise exception 'Evento não encontrado.' using errcode = 'P0001';
  end if;

  select * into v_assin from public.assinaturas where empresa_id = p_empresa for update;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0001';
  end if;
  if v_sub is not null and v_assin.asaas_subscription_id is not null
     and v_assin.asaas_subscription_id <> v_sub then
    raise exception 'Assinatura do Asaas não confere com a empresa.' using errcode = 'P0001';
  end if;

  if v_assin.status = 'cortesia' then
    v_resultado := 'conta_cortesia';
    update public.cobranca_eventos
       set empresa_id = coalesce(empresa_id, p_empresa),
           processado_em = coalesce(processado_em, now()),
           resultado = case when processado_em is null then v_resultado else resultado end
     where evento_id = v_evento;
    return jsonb_build_object(
      'resultado', v_resultado, 'empresa_id', p_empresa, 'alterado', false,
      'status', v_assin.status, 'status_anterior', v_assin.status,
      'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate
    );
  end if;

  if v_assin.status = 'cancelada' then
    v_resultado := 'cancelamento_ja_aplicado';
  else
    update public.assinaturas
       set status = 'cancelada',
           atualizado_em = now()
     where empresa_id = p_empresa;
    v_resultado := 'assinatura_cancelada';
  end if;

  update public.cobranca_eventos
     set empresa_id = coalesce(empresa_id, p_empresa),
         processado_em = coalesce(processado_em, now()),
         resultado = case when processado_em is null then v_resultado else resultado end
   where evento_id = v_evento;

  return jsonb_build_object(
    'resultado', v_resultado, 'empresa_id', p_empresa,
    'alterado', v_resultado = 'assinatura_cancelada',
    'status_anterior', v_assin.status,
    'status', 'cancelada',
    'pago_ate', v_assin.pago_ate, 'pago_ate_anterior', v_assin.pago_ate,
    'motivo', v_motivo
  );
end $$;

comment on function public.cobranca_empresa_por_asaas(text, text, text) is
  'Server-side: resolve a empresa pela assinatura/cliente/referência externa do Asaas (já revalidados na API).';
comment on function public.cobranca_evento_marcar(text, text, uuid, boolean) is
  'Server-side: grava resultado do evento e, se p_processado, marca processado_em; devolve false se o evento não existe.';
comment on function public.cobranca_pagamento_confirmar(text, uuid, text, text, text, numeric, date) is
  'Server-side: confirma pagamento revalidado, prorroga pago_ate em +1 mês e ativa (trial→ativa) uma única vez por pagamento.';
comment on function public.cobranca_pagamento_estornar(text, uuid, text, text, text) is
  'Server-side: estorna pagamento revalidado, reverte a prorrogação e deixa status cancelada (ou ativa se houver outro período pago).';
comment on function public.cobranca_pagamento_cancelar(text, uuid, text, text) is
  'Server-side: registra cobrança cancelada (não paga) sem alterar a assinatura.';
comment on function public.cobranca_assinatura_cancelar(text, uuid, text, text) is
  'Server-side: cancela a assinatura (status cancelada) de forma idempotente.';

-- ---------------------------------------------------------------- permissões
revoke execute on function public.cobranca_empresa_por_asaas(text, text, text) from public, anon, authenticated;
revoke execute on function public.cobranca_evento_marcar(text, text, uuid, boolean) from public, anon, authenticated;
revoke execute on function public.cobranca_pagamento_confirmar(text, uuid, text, text, text, numeric, date) from public, anon, authenticated;
revoke execute on function public.cobranca_pagamento_estornar(text, uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.cobranca_pagamento_cancelar(text, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.cobranca_assinatura_cancelar(text, uuid, text, text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.cobranca_empresa_por_asaas(text, text, text) to service_role;
    grant execute on function public.cobranca_evento_marcar(text, text, uuid, boolean) to service_role;
    grant execute on function public.cobranca_pagamento_confirmar(text, uuid, text, text, text, numeric, date) to service_role;
    grant execute on function public.cobranca_pagamento_estornar(text, uuid, text, text, text) to service_role;
    grant execute on function public.cobranca_pagamento_cancelar(text, uuid, text, text) to service_role;
    grant execute on function public.cobranca_assinatura_cancelar(text, uuid, text, text) to service_role;
  end if;
end $$;
