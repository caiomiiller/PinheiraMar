-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 07 — painel de TV da equipe: número de hóspedes que chegam
--                     (2026-12-06)
-- ═══════════════════════════════════════════════════════════════════════
-- Acrescenta a servicos_dia() a coluna `hospedes_chegam` (adultos +
-- crianças das reservas com check-in no dia), para o painel de TV e o app
-- mostrarem "Apto 207 · 6 hóspedes". Continua SEM nomes, telefones ou
-- valores. Como muda as colunas devolvidas, a função é apagada e criada de
-- novo (com as mesmas permissões). Pode correr mais de uma vez.
-- Para desfazer: correr de novo a parte 5 de 06-servicos.sql.
-- ═══════════════════════════════════════════════════════════════════════
begin;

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
