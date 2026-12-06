-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 07 — ajustes do app da equipe (?servicos)   (2026-12-06)
-- ═══════════════════════════════════════════════════════════════════════
-- Correr DEPOIS de 06-servicos.sql. Pode correr mais de uma vez; corre numa
-- transação (se algo falhar, nada muda). Não toca em reservas nem no painel.
--
-- 1. CORREÇÃO da regra limpeza_guarda: a equipe não conseguia marcar passos
--    nem trocar fotos num apartamento em "Ajustar" (a regra exigia mudar o
--    estado em cada gravação). Agora pode manter o estado; mudar, só para
--    "limpando" ou "fotos". Aprovar, liberar e planear continuam só da gestão.
-- 2. servicos_dia() passa a devolver `hospedes_chegam` (adultos + crianças
--    das reservas com check-in no dia), para a TV e o app mostrarem
--    "Apto 207 · 6 hóspedes". Continua SEM nomes, telefones ou valores. Como
--    muda as colunas devolvidas, a função é apagada e criada de novo, com as
--    mesmas permissões.
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- ───────────── 1. regra da equipe ─────────────
create or replace function public.limpeza_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text;
begin
  select nome into quem from equipe where user_id = auth.uid();
  new.atualizado_em := now();
  new.atualizado_por := coalesce(quem, auth.jwt() ->> 'email');
  -- gestão, ou o editor SQL do Supabase (sem login: auth.uid() vazio — o
  -- público anónimo não chega aqui, não tem permissão na tabela)
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if not public.is_equipe() then
    raise exception 'sem acesso ao app de serviços';
  end if;
  if tg_op = 'UPDATE' then
    if old.status in ('livre', 'pronto') then
      raise exception 'este apartamento não está marcado para hoje ou já foi aprovado';
    end if;
    -- pode manter o estado (ex.: marcar passos em "ajustar"); mudar, só para
    -- "limpando" (começar) ou "fotos" (enviar para aprovação)
    if new.status is distinct from old.status and new.status not in ('limpando', 'fotos') then
      raise exception 'só a gestão pode marcar este estado (%)', new.status;
    end if;
    if old.tipo = 'limpeza' and new.tipo = 'vistoria' then
      raise exception 'só a gestão pode marcar vistoria';
    end if;
    new.checkin := old.checkin;
    new.liberado_em := old.liberado_em;
  else
    if new.status not in ('limpando', 'fotos') then
      raise exception 'só a gestão pode marcar este estado (%)', new.status;
    end if;
    new.liberado_em := null;
  end if;
  return new;
end $$;

-- ───────────── 2. hóspedes que chegam ─────────────

drop function if exists public.servicos_dia(date);

create function public.servicos_dia(p_dia date)
returns table (apto_id text, saida boolean, checkout_realizado boolean, checkin boolean, hospedes_chegam integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pode_servicos() then
    raise exception 'sem acesso ao app de serviços';
  end if;
  return query
  select r->>'apartamentoId',
         bool_or(r->>'checkOut' = p_dia::text),
         bool_or(r->>'checkOut' = p_dia::text and coalesce((r->>'checkoutRealizado')::boolean, false)),
         bool_or(r->>'checkIn' = p_dia::text),
         coalesce(sum(case when r->>'checkIn' = p_dia::text
                           then coalesce(nullif(r->>'adultos', '')::numeric, 0) + coalesce(nullif(r->>'criancas', '')::numeric, 0)
                      end), 0)::integer
  from app_state s, jsonb_array_elements(coalesce(s.data->'reservas', '[]'::jsonb)) r
  where s.id = 'main'
    and coalesce(r->>'status', '') not in ('cancelada', 'bloqueio')
    and not (r->>'status' = 'pendente' and r->>'expiraEm' is not null and (r->>'expiraEm')::timestamptz <= now())
    and (r->>'checkOut' = p_dia::text or r->>'checkIn' = p_dia::text)
    and r->>'apartamentoId' is not null
  group by r->>'apartamentoId';
end $$;

revoke all on function public.servicos_dia(date) from public, anon;
grant execute on function public.servicos_dia(date) to authenticated;

commit;
