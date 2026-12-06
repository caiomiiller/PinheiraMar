-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 09 — app da equipe: aviso imediato das reservas e
--                     tarefas do dia   (2026-12-06)
-- ═══════════════════════════════════════════════════════════════════════
-- Correr DEPOIS de 06, 07 e 08. Pode correr mais de uma vez; corre numa
-- transação (se algo falhar, nada muda).
--
-- 1. AVISO IMEDIATO DAS RESERVAS. A equipe não lê app_state (dados pessoais),
--    por isso o tempo real do Supabase não lhe avisava quando a recepção
--    marcava "check-out realizado" no painel — o app só conferia a cada
--    minuto. Agora um gatilho, quando as reservas mudam, grava em
--    limpeza_config (chave 'sinal') só a hora da mudança, SEM dados; o app
--    ouve essa tabela em tempo real e busca de novo o resumo do dia.
--    O gatilho nunca impede a gravação das reservas: qualquer erro nele é
--    ignorado.
-- 2. TAREFAS DO DIA (áreas comuns, lavanderia, roupa reserva…): tabela
--    limpeza_tarefas, um registo por tarefa e por dia. A lista de tarefas e
--    o cartão "Agora" (horários do dia) são editados pela gestão no Guia
--    (limpeza_config 'tarefas' e 'agora').
-- ═══════════════════════════════════════════════════════════════════════
begin;

-- ───────────── chaves aceites em limpeza_config ─────────────
alter table public.limpeza_config drop constraint if exists limpeza_config_chave_check;
alter table public.limpeza_config add constraint limpeza_config_chave_check
  check (chave in ('kit', 'recado', 'passos', 'vistoria', 'guia', 'tarefas', 'agora', 'sinal'));

-- ───────────── 1. sinal "as reservas mudaram" ─────────────
create or replace function public.servicos_sinal_reservas() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into limpeza_config (chave, valor, atualizado_em)
    values ('sinal', jsonb_build_object('reservas', now()), now())
    on conflict (chave) do update set valor = excluded.valor, atualizado_em = excluded.atualizado_em;
  exception when others then
    null;   -- nunca atrapalhar a gravação das reservas
  end;
  return null;
end $$;
revoke all on function public.servicos_sinal_reservas() from public, anon, authenticated;

drop trigger if exists servicos_sinal on public.app_state;
create trigger servicos_sinal
  after update on public.app_state
  for each row
  when (new.id = 'main' and old.data -> 'reservas' is distinct from new.data -> 'reservas')
  execute function public.servicos_sinal_reservas();

-- ───────────── 2. tarefas do dia ─────────────
create table if not exists public.limpeza_tarefas (
  dia        date not null,
  tarefa     text not null check (char_length(tarefa) between 1 and 80),
  feito      boolean not null default true,
  por        text,
  em         timestamptz not null default now(),
  primary key (dia, tarefa)
);
alter table public.limpeza_tarefas enable row level security;
revoke all on table public.limpeza_tarefas from anon, authenticated;
grant select, insert, update, delete on table public.limpeza_tarefas to authenticated;

drop policy if exists "tarefas: ler" on public.limpeza_tarefas;
drop policy if exists "tarefas: criar" on public.limpeza_tarefas;
drop policy if exists "tarefas: alterar" on public.limpeza_tarefas;
drop policy if exists "tarefas: apagar" on public.limpeza_tarefas;
create policy "tarefas: ler"     on public.limpeza_tarefas for select to authenticated using (public.pode_servicos());
create policy "tarefas: criar"   on public.limpeza_tarefas for insert to authenticated with check (public.pode_servicos());
create policy "tarefas: alterar" on public.limpeza_tarefas for update to authenticated using (public.pode_servicos()) with check (public.pode_servicos());
create policy "tarefas: apagar"  on public.limpeza_tarefas for delete to authenticated using (public.pode_servicos());

create or replace function public.tarefas_quem() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.por := coalesce((select nome from equipe where user_id = auth.uid()), 'Gestão');
  new.em := now();
  return new;
end $$;
drop trigger if exists tarefas_quem on public.limpeza_tarefas;
create trigger tarefas_quem before insert or update on public.limpeza_tarefas
  for each row execute function public.tarefas_quem();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'limpeza_tarefas') then
    alter publication supabase_realtime add table public.limpeza_tarefas;
  end if;
end $$;

commit;
