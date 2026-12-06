-- ═══════════════════════════════════════════════════════════════════════
-- 10 · Serviços gerais: responsável pelos avisos
--
-- A gestão pode passar um aviso para uma pessoa da equipe. O aviso aparece
-- no "Seu dia" dessa pessoa até ser resolvido.
--
--   responsavel       login da pessoa (parte do e-mail antes de @)
--   responsavel_nome  nome mostrado no app (gravado junto, para não consultar a equipe)
--   atribuido_em / atribuido_por   quando e quem atribuiu
--
-- Só a gestão (is_admin) muda o responsável. A equipe continua podendo
-- apenas marcar como resolvido. Pode correr mais de uma vez.
-- Para desfazer: 10-servicos-avisos-responsavel-desfazer.sql
-- ═══════════════════════════════════════════════════════════════════════

begin;

alter table public.limpeza_avisos add column if not exists responsavel      text check (char_length(responsavel) <= 60);
alter table public.limpeza_avisos add column if not exists responsavel_nome text check (char_length(responsavel_nome) <= 40);
alter table public.limpeza_avisos add column if not exists atribuido_em     timestamptz;
alter table public.limpeza_avisos add column if not exists atribuido_por    text;

create or replace function public.avisos_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text := coalesce((select nome from equipe where user_id = auth.uid()), 'Gestão');
  gestao boolean := public.is_admin();
begin
  if tg_op = 'INSERT' then
    new.por := quem; new.criado_em := now(); new.resolvido := false;
    new.resolvido_em := null; new.resolvido_por := null;
    if not gestao or new.responsavel is null then
      new.responsavel := null; new.responsavel_nome := null; new.atribuido_em := null; new.atribuido_por := null;
    else
      new.atribuido_em := now(); new.atribuido_por := quem;
    end if;
  else
    -- depois de criado, só se marca como resolvido (e a gestão escolhe o responsável)
    new.onde := old.onde; new.oque := old.oque; new.foto := old.foto;
    new.por := old.por; new.criado_em := old.criado_em;
    if new.resolvido and not old.resolvido then
      new.resolvido_em := now(); new.resolvido_por := quem;
    end if;
    if not gestao then
      new.responsavel := old.responsavel; new.responsavel_nome := old.responsavel_nome;
      new.atribuido_em := old.atribuido_em; new.atribuido_por := old.atribuido_por;
    elsif new.responsavel is distinct from old.responsavel then
      if new.responsavel is null then new.responsavel_nome := null; end if;
      new.atribuido_em := case when new.responsavel is null then null else now() end;
      new.atribuido_por := case when new.responsavel is null then null else quem end;
    else
      new.atribuido_em := old.atribuido_em; new.atribuido_por := old.atribuido_por;
    end if;
  end if;
  return new;
end $$;

commit;

-- conferir:
--   select column_name from information_schema.columns
--   where table_name = 'limpeza_avisos' and column_name like 'respons%';
