-- =====================================================================
--  Modelo fiscal (T-048 / P2 — §6.1 do plano): cadastro fiscal por loja.
--
--  Estende public.lojas com os dados fiscais da loja e expõe a visão
--  public.fiscal_cadastro_loja com as pendências explícitas.
--
--  Regra central (defaults bloqueantes):
--    * Nenhum dado fiscal é presumido. Campos novos nascem nulos e
--      lojas.crt continua sem default; lojas.ambiente_fiscal mantém o
--      default seguro 'homologacao' (nunca produção por omissão).
--    * Enquanto faltar qualquer campo obrigatório do cadastro, a visão
--      devolve obrigacoes_ativas = false, situacao = 'pendente' e a lista
--      de pendências em pt-BR. Nenhuma classificação/obrigação é ligada
--      por omissão.
--    * Ambiente 'producao' fica bloqueado enquanto houver pendência.
--    * A edição continua sendo só do dono da empresa (policy lojas_edicao
--      + grants por coluna); membros apenas consultam.
--    * certificado_ou_procuracao é apenas um indicador textual
--      ('certificado_a1' ou 'procuracao_rfb') — nenhum segredo, arquivo
--      ou senha de certificado é guardado aqui.
--
--  Nada aqui emite documento nem altera FISCAL_ATIVO.
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1. Colunas fiscais novas em lojas (todas opcionais: vazio = pendente)
-- ---------------------------------------------------------------------
alter table public.lojas
  add column im                       text,
  add column serie_fiscal             smallint,
  add column certificado_ou_procuracao text,
  add column regime_ibs_cbs           text;

alter table public.lojas
  add constraint lojas_serie_fiscal_check
    check (serie_fiscal is null or serie_fiscal between 1 and 999),
  add constraint lojas_certificado_ou_procuracao_check
    check (certificado_ou_procuracao is null or certificado_ou_procuracao in ('certificado_a1', 'procuracao_rfb')),
  add constraint lojas_regime_ibs_cbs_check
    check (regime_ibs_cbs is null or regime_ibs_cbs in ('simples_das', 'regular_opcao', 'regime_normal'));

comment on column public.lojas.im is
  'Inscrição municipal da loja (texto livre; pode ser ISENTO). Vazio = pendência: obrigações fiscais ficam desligadas.';
comment on column public.lojas.serie_fiscal is
  'Série fiscal da loja (1 a 999). Sem default: vazio = pendência explícita.';
comment on column public.lojas.certificado_ou_procuracao is
  'Indicador textual do meio de assinatura: certificado_a1 ou procuracao_rfb. Não guarda certificado, senha nem segredo.';
comment on column public.lojas.regime_ibs_cbs is
  'Regime de IBS/CBS informado pelo contador/matriz: simples_das, regular_opcao ou regime_normal. Sem default: vazio = pendência.';

-- O dono edita os campos fiscais da loja (a mesma policy lojas_edicao,
-- restrita ao papel dono e a empresa gravável, continua valendo).
grant update (im, serie_fiscal, certificado_ou_procuracao, regime_ibs_cbs)
  on public.lojas to authenticated;


-- ---------------------------------------------------------------------
-- 2. Pendências do cadastro fiscal (função pura, sem presumir nada)
-- ---------------------------------------------------------------------
/**
 * Lista o que falta no cadastro fiscal da loja, em pt-BR.
 * Devolve array vazio apenas quando o cadastro está completo. Qualquer
 * campo vazio mantém a loja pendente e as obrigações desligadas.
 */
create or replace function app.fiscal_cadastro_pendencias(
  p_cnpj                 text,
  p_ie                   text,
  p_im                   text,
  p_serie                smallint,
  p_certificado          text,
  p_crt                  smallint,
  p_regime_ibs_cbs       text,
  p_ambiente             text
)
returns text[]
language plpgsql immutable security definer set search_path = '' as $$
declare
  v_cnpj text := regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g');
  v_ie   text := nullif(trim(coalesce(p_ie, '')), '');
  v_im   text := nullif(trim(coalesce(p_im, '')), '');
  v_cert text := nullif(trim(coalesce(p_certificado, '')), '');
  v_reg  text := nullif(trim(coalesce(p_regime_ibs_cbs, '')), '');
  v_pend text[] := '{}'::text[];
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

  return v_pend;
end $$;

comment on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text) is
  'Lista as pendências do cadastro fiscal da loja. Array vazio = completo; qualquer campo vazio mantém obrigações desligadas.';

revoke execute on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text) from public, anon;
grant execute on function app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text) to authenticated;


-- ---------------------------------------------------------------------
-- 3. Visão do cadastro fiscal por loja (respeita a RLS de lojas)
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
       case when coalesce(array_length(x.pendencias, 1), 0) = 0 then 'completo' else 'pendente' end as situacao
  from public.lojas l
  cross join lateral (
    select app.fiscal_cadastro_pendencias(
             l.cnpj, l.ie, l.im, l.serie_fiscal, l.certificado_ou_procuracao,
             l.crt, l.regime_ibs_cbs, l.ambiente_fiscal
           ) as pendencias
  ) x;

comment on view public.fiscal_cadastro_loja is
  'Cadastro fiscal por loja (visão sobre lojas, com RLS do invocador). obrigacoes_ativas só é true quando não há pendência alguma.';

revoke all on public.fiscal_cadastro_loja from public, anon, authenticated;
grant select on public.fiscal_cadastro_loja to authenticated;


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
    new.crt, new.regime_ibs_cbs, new.ambiente_fiscal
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

-- =====================================================================
--  Reversão (manual, se necessário):
--    drop trigger if exists lojas_fiscal_validar on public.lojas;
--    drop function if exists app.lojas_fiscal_validar();
--    drop view if exists public.fiscal_cadastro_loja;
--    drop function if exists app.fiscal_cadastro_pendencias(text, text, text, smallint, text, smallint, text, text);
--    alter table public.lojas
--      drop constraint if exists lojas_serie_fiscal_check,
--      drop constraint if exists lojas_certificado_ou_procuracao_check,
--      drop constraint if exists lojas_regime_ibs_cbs_check,
--      drop column if exists regime_ibs_cbs,
--      drop column if exists certificado_ou_procuracao,
--      drop column if exists serie_fiscal,
--      drop column if exists im;
--  (Nenhum dado pré-existente é apagado por esta migration: só colunas
--   novas opcionais, função, visão e gatilho.)
-- =====================================================================
