-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 06 — app da equipe de serviços gerais (?servicos)
--                     (2026-12-06)
-- ═══════════════════════════════════════════════════════════════════════
--
-- POR QUE EXISTE
--   A equipe de limpeza passa a usar pinheiramar.com.br/?servicos para ver
--   os apartamentos do dia, seguir a ordem de limpeza, enviar fotos e
--   avisar problemas; a gestão aprova as fotos. Tudo isto fica em TABELAS
--   PRÓPRIAS, separadas da linha única `app_state` (reservas e painel):
--   a equipe grava várias vezes por minuto e não pode disputar gravações
--   com as reservas. Um erro da equipe nunca toca numa reserva.
--
-- O QUE FAZ
--   1. Tabela `equipe` (quem é da equipe: liga o login do Supabase Auth a
--      um nome) e as funções is_equipe() e pode_servicos().
--   2. Tabelas `limpeza` (um registo por apartamento e por dia — guarda o
--      histórico para os indicadores), `limpeza_avisos` e `limpeza_config`
--      (lista do kit e recado do dia).
--   3. Regras de acesso: a gestão (is_admin) e a equipe leem e gravam;
--      só a gestão apaga. Um gatilho impede a equipe de aprovar fotos,
--      liberar apartamentos ou mudar o planeamento.
--   4. servicos_dia(dia): da linha app_state entrega SÓ apartamento, saída
--      hoje, check-out realizado e check-in hoje — sem nomes, telefones ou
--      valores. servicos_apartamentos(): nome, residencial, piso e camas.
--   5. Bucket privado "limpeza-fotos" (5 MB, só imagens). As fotos com
--      mais de 15 dias são apagadas pelo próprio app quando a gestão o abre.
--   6. Liga as três tabelas ao tempo real do Supabase.
--
-- NÃO ALTERA nada do que já existe (app_state, admins, fotos-apartamentos).
-- Pode correr mais de uma vez. Corre numa transação: se algo falhar, nada
-- muda. Para desfazer: supabase/06-servicos-desfazer.sql
--
-- DEPOIS DE CORRER — criar as contas da equipe (uma por pessoa):
--   a) Supabase → Authentication → Users → "Add user" → "Create new user":
--        E-mail: <nome>@equipe.pinheiramar.com.br   (ex.: maria@equipe…)
--        Senha:  o PIN dessa pessoa (4 a 6 números)
--        Marcar "Auto Confirm User".
--      No app, a pessoa entra só com o nome (maria) e o PIN.
--   b) Registar o nome que aparece no app:
--        insert into equipe (user_id, nome)
--        select id, 'Maria' from auth.users
--        where email = 'maria@equipe.pinheiramar.com.br'
--        on conflict (user_id) do update set nome = excluded.nome, ativo = true;
--   Para tirar alguém da equipe: update equipe set ativo = false where nome = 'Maria';
--   Para trocar o PIN: apague a pessoa em Authentication → Users e crie de
--   novo com o PIN novo (passos a e b). O histórico de limpezas fica.
-- ═══════════════════════════════════════════════════════════════════════

begin;

-- ───────────── 1. equipe ─────────────
create table if not exists public.equipe (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  nome      text not null check (char_length(nome) between 1 and 40),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
alter table public.equipe enable row level security;
revoke all on table public.equipe from anon, authenticated;
grant select on table public.equipe to authenticated;
drop policy if exists "equipe: cada um ve o seu, gestao ve todos" on public.equipe;
create policy "equipe: cada um ve o seu, gestao ve todos" on public.equipe
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

create or replace function public.is_equipe() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from equipe where user_id = auth.uid() and ativo);
$$;

create or replace function public.pode_servicos() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_equipe();
$$;

revoke all on function public.is_equipe() from public, anon;
revoke all on function public.pode_servicos() from public, anon;
grant execute on function public.is_equipe() to authenticated;
grant execute on function public.pode_servicos() to authenticated;

-- ───────────── 2. limpeza (um registo por apartamento e por dia) ─────────────
create table if not exists public.limpeza (
  dia            date not null,
  apto_id        text not null check (char_length(apto_id) between 1 and 40),
  tipo           text not null default 'limpeza' check (tipo in ('limpeza', 'vistoria')),
  status         text not null default 'sujo'
                 check (status in ('livre', 'sujo', 'liberado', 'vistoria', 'limpando', 'fotos', 'ajustar', 'pronto')),
  passos         jsonb not null default '[]'::jsonb,
  fotos          jsonb not null default '["", "", "", ""]'::jsonb,
  checkin        boolean,          -- null = segue a reserva; true/false = marcado pela gestão
  resp           text check (char_length(resp) <= 40),
  nota           text check (char_length(nota) <= 400),
  inicio         timestamptz,
  fim            timestamptz,
  liberado_em    timestamptz,
  atualizado_em  timestamptz not null default now(),
  atualizado_por text,
  primary key (dia, apto_id)
);
alter table public.limpeza enable row level security;
revoke all on table public.limpeza from anon, authenticated;
grant select, insert, update, delete on table public.limpeza to authenticated;

drop policy if exists "limpeza: ler" on public.limpeza;
drop policy if exists "limpeza: criar" on public.limpeza;
drop policy if exists "limpeza: alterar" on public.limpeza;
drop policy if exists "limpeza: apagar" on public.limpeza;
create policy "limpeza: ler"     on public.limpeza for select to authenticated using (public.pode_servicos());
create policy "limpeza: criar"   on public.limpeza for insert to authenticated with check (public.pode_servicos());
create policy "limpeza: alterar" on public.limpeza for update to authenticated using (public.pode_servicos()) with check (public.pode_servicos());
create policy "limpeza: apagar"  on public.limpeza for delete to authenticated using (public.is_admin());

-- A equipe só começa, avança passos, envia fotos e corrige ajustes.
-- Aprovar, liberar, planear (saída/vistoria/check-in) é só da gestão.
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
  if new.status not in ('limpando', 'fotos') then
    raise exception 'só a gestão pode marcar este estado (%)', new.status;
  end if;
  if tg_op = 'UPDATE' then
    if old.status in ('livre', 'pronto') then
      raise exception 'este apartamento não está marcado para hoje ou já foi aprovado';
    end if;
    if old.tipo = 'limpeza' and new.tipo = 'vistoria' then
      raise exception 'só a gestão pode marcar vistoria';
    end if;
    new.checkin := old.checkin;
    new.liberado_em := old.liberado_em;
  else
    new.liberado_em := null;
  end if;
  return new;
end $$;

drop trigger if exists limpeza_guarda on public.limpeza;
create trigger limpeza_guarda before insert or update on public.limpeza
  for each row execute function public.limpeza_guarda();

-- ───────────── 3. avisos ─────────────
create table if not exists public.limpeza_avisos (
  id            uuid primary key default gen_random_uuid(),
  onde          text not null check (char_length(onde) between 1 and 80),
  oque          text not null check (char_length(oque) between 1 and 400),
  foto          text check (char_length(foto) <= 200),
  por           text,
  criado_em     timestamptz not null default now(),
  resolvido     boolean not null default false,
  resolvido_em  timestamptz,
  resolvido_por text
);
alter table public.limpeza_avisos enable row level security;
revoke all on table public.limpeza_avisos from anon, authenticated;
grant select, insert, update, delete on table public.limpeza_avisos to authenticated;

drop policy if exists "avisos: ler" on public.limpeza_avisos;
drop policy if exists "avisos: criar" on public.limpeza_avisos;
drop policy if exists "avisos: resolver" on public.limpeza_avisos;
drop policy if exists "avisos: apagar" on public.limpeza_avisos;
create policy "avisos: ler"      on public.limpeza_avisos for select to authenticated using (public.pode_servicos());
create policy "avisos: criar"    on public.limpeza_avisos for insert to authenticated with check (public.pode_servicos());
create policy "avisos: resolver" on public.limpeza_avisos for update to authenticated using (public.pode_servicos()) with check (public.pode_servicos());
create policy "avisos: apagar"   on public.limpeza_avisos for delete to authenticated using (public.is_admin());

create or replace function public.avisos_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text := coalesce((select nome from equipe where user_id = auth.uid()), 'Gestão');
begin
  if tg_op = 'INSERT' then
    new.por := quem; new.criado_em := now(); new.resolvido := false;
    new.resolvido_em := null; new.resolvido_por := null;
  else
    -- depois de criado, só se marca como resolvido
    new.onde := old.onde; new.oque := old.oque; new.foto := old.foto;
    new.por := old.por; new.criado_em := old.criado_em;
    if new.resolvido and not old.resolvido then
      new.resolvido_em := now(); new.resolvido_por := quem;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists avisos_guarda on public.limpeza_avisos;
create trigger avisos_guarda before insert or update on public.limpeza_avisos
  for each row execute function public.avisos_guarda();

-- ───────────── 4. configuração (lista do kit, recado do dia) ─────────────
create table if not exists public.limpeza_config (
  chave         text primary key check (chave in ('kit', 'recado')),
  valor         jsonb not null,
  atualizado_em timestamptz not null default now()
);
alter table public.limpeza_config enable row level security;
revoke all on table public.limpeza_config from anon, authenticated;
grant select, insert, update on table public.limpeza_config to authenticated;

drop policy if exists "config: ler" on public.limpeza_config;
drop policy if exists "config: gestao cria" on public.limpeza_config;
drop policy if exists "config: gestao altera" on public.limpeza_config;
create policy "config: ler"           on public.limpeza_config for select to authenticated using (public.pode_servicos());
create policy "config: gestao cria"   on public.limpeza_config for insert to authenticated with check (public.is_admin());
create policy "config: gestao altera" on public.limpeza_config for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ───────────── 5. leitura das reservas e dos apartamentos (sem dados pessoais) ─────────────
create or replace function public.servicos_dia(p_dia date)
returns table (apto_id text, saida boolean, checkout_realizado boolean, checkin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pode_servicos() then
    raise exception 'sem acesso ao app de serviços';
  end if;
  return query
  select r->>'apartamentoId',
         bool_or(r->>'checkOut' = p_dia::text),
         bool_or(r->>'checkOut' = p_dia::text and coalesce((r->>'checkoutRealizado')::boolean, false)),
         bool_or(r->>'checkIn' = p_dia::text)
  from app_state s, jsonb_array_elements(coalesce(s.data->'reservas', '[]'::jsonb)) r
  where s.id = 'main'
    and coalesce(r->>'status', '') not in ('cancelada', 'bloqueio')
    and not (r->>'status' = 'pendente' and r->>'expiraEm' is not null and (r->>'expiraEm')::timestamptz <= now())
    and (r->>'checkOut' = p_dia::text or r->>'checkIn' = p_dia::text)
    and r->>'apartamentoId' is not null
  group by r->>'apartamentoId';
end $$;

create or replace function public.servicos_apartamentos()
returns table (id text, nome text, residencial text, piso text, camas jsonb, ordem integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.pode_servicos() then
    raise exception 'sem acesso ao app de serviços';
  end if;
  return query
  select a->>'id', a->>'nome', a->>'residencialId', a->>'piso',
         coalesce(a->'camas', '[]'::jsonb), o::integer
  from app_state s, jsonb_array_elements(coalesce(s.data->'apartamentos', '[]'::jsonb)) with ordinality as t(a, o)
  where s.id = 'main' and coalesce((a->>'ativo')::boolean, true);
end $$;

revoke all on function public.servicos_dia(date) from public, anon;
revoke all on function public.servicos_apartamentos() from public, anon;
grant execute on function public.servicos_dia(date) to authenticated;
grant execute on function public.servicos_apartamentos() to authenticated;

-- ───────────── 6. fotos (bucket privado) ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('limpeza-fotos', 'limpeza-fotos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set
  public = false, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "limpeza-fotos: ler" on storage.objects;
drop policy if exists "limpeza-fotos: enviar" on storage.objects;
drop policy if exists "limpeza-fotos: gestao apaga" on storage.objects;
create policy "limpeza-fotos: ler" on storage.objects for select to authenticated
  using (bucket_id = 'limpeza-fotos' and public.pode_servicos());
create policy "limpeza-fotos: enviar" on storage.objects for insert to authenticated
  with check (bucket_id = 'limpeza-fotos' and public.pode_servicos());
create policy "limpeza-fotos: gestao apaga" on storage.objects for delete to authenticated
  using (bucket_id = 'limpeza-fotos' and public.is_admin());

-- ───────────── 7. tempo real ─────────────
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['limpeza', 'limpeza_avisos', 'limpeza_config'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

commit;

-- Conferir depois:
--   select tablename from pg_publication_tables where pubname = 'supabase_realtime';
--   select id, public, file_size_limit from storage.buckets where id = 'limpeza-fotos';
--   select nome, ativo from equipe;
