-- Desfaz o 10-servicos-avisos-responsavel.sql: volta a regra antiga dos avisos
-- e apaga as colunas de responsável (perde-se quem era responsável por cada aviso).

begin;

create or replace function public.avisos_guarda() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  quem text := coalesce((select nome from equipe where user_id = auth.uid()), 'Gestão');
begin
  if tg_op = 'INSERT' then
    new.por := quem; new.criado_em := now(); new.resolvido := false;
    new.resolvido_em := null; new.resolvido_por := null;
  else
    new.onde := old.onde; new.oque := old.oque; new.foto := old.foto;
    new.por := old.por; new.criado_em := old.criado_em;
    if new.resolvido and not old.resolvido then
      new.resolvido_em := now(); new.resolvido_por := quem;
    end if;
  end if;
  return new;
end $$;

alter table public.limpeza_avisos drop column if exists atribuido_por;
alter table public.limpeza_avisos drop column if exists atribuido_em;
alter table public.limpeza_avisos drop column if exists responsavel_nome;
alter table public.limpeza_avisos drop column if exists responsavel;

commit;
