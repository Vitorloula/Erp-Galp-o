-- =====================================================================
--  Conferência fiscal (T-048 / P1 — achado A-2).
--
--  O fechamento do dia não converte mais vendas sem decisão em "sem nota".
--  Elas continuam com nfce_decisao = null e nfce_status 'pendente'/'erro'
--  (pendência explícita, visível na conferência do dia e no aviso de
--  fiscal_pendentes_anteriores). A função devolve quantas vendas seguem
--  pendentes de decisão, sem alterar nenhuma venda.
--
--  Mantém a mesma assinatura, os gates de papel e as permissões da
--  migration 20261123120000_fiscal_conferencia.sql.
-- =====================================================================

create or replace function public.fechar_dia_fiscal(
  p_empresa uuid,
  p_loja uuid,
  p_dia date default null
)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_fuso text;
  v_hoje date;
  v_qtd integer;
begin
  if p_empresa not in (select app.empresas_com_papel(array['dono', 'gerente'])) then
    raise exception 'Somente dono ou gerente fecha o dia fiscal.' using errcode = '42501';
  end if;
  if p_loja not in (select app.minhas_lojas()) then
    raise exception 'Sem permissão para fechar o dia desta loja.' using errcode = '42501';
  end if;
  if p_empresa not in (select app.empresas_gravaveis()) then
    raise exception 'Assinatura em atraso: o sistema está somente para consulta.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lojas l where l.id = p_loja and l.empresa_id = p_empresa) then
    raise exception 'Loja não encontrada.' using errcode = 'P0001';
  end if;

  select coalesce(fuso, 'America/Sao_Paulo') into v_fuso
    from public.empresas where id = p_empresa;
  v_hoje := (now() at time zone v_fuso)::date;

  if p_dia is not null and p_dia > v_hoje then
    raise exception 'Não é possível fechar um dia que ainda não chegou.' using errcode = 'P0001';
  end if;

  select count(*)::integer into v_qtd
    from public.vendas v
   where v.empresa_id = p_empresa
     and v.loja_id = p_loja
     and v.status = 'concluida'
     and v.nfce_decisao is null
     and v.nfce_status in ('pendente', 'erro')
     and (case when p_dia is null
               then (v.ocorrido_em at time zone v_fuso)::date < v_hoje
               else (v.ocorrido_em at time zone v_fuso)::date = p_dia
          end);
  return v_qtd;
end $$;

comment on function public.fechar_dia_fiscal(uuid, uuid, date) is
  'Confere o fechamento da conferência: devolve quantas vendas seguem sem decisão (pendência explícita). Nunca marca sem_nota automaticamente.';

revoke execute on function public.fechar_dia_fiscal(uuid, uuid, date) from public, anon;
grant execute on function public.fechar_dia_fiscal(uuid, uuid, date) to authenticated;
