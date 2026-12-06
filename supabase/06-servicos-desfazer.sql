-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 06 — DESFAZER o app da equipe de serviços gerais
-- ═══════════════════════════════════════════════════════════════════════
-- Tira as tabelas, funções, regras e o tempo real criados por
-- 06-servicos.sql. NÃO toca em app_state, admins nem nas reservas.
-- ATENÇÃO: apaga o histórico de limpezas e avisos.
-- O bucket "limpeza-fotos" só é apagado se estiver vazio (esvazie-o antes em
-- Storage → limpeza-fotos, se quiser mesmo apagá-lo).
-- As contas da equipe em Authentication → Users ficam; apague-as à mão.
-- ═══════════════════════════════════════════════════════════════════════
begin;

drop policy if exists "limpeza-fotos: ler" on storage.objects;
drop policy if exists "limpeza-fotos: enviar" on storage.objects;
drop policy if exists "limpeza-fotos: gestao apaga" on storage.objects;
delete from storage.buckets
  where id = 'limpeza-fotos'
    and not exists (select 1 from storage.objects where bucket_id = 'limpeza-fotos');

drop function if exists public.servicos_dia(date);
drop function if exists public.servicos_apartamentos();
drop table if exists public.limpeza_config;
drop table if exists public.limpeza_avisos;
drop table if exists public.limpeza;
drop function if exists public.avisos_guarda();
drop function if exists public.limpeza_guarda();
drop function if exists public.pode_servicos();
drop function if exists public.is_equipe();
drop table if exists public.equipe;

commit;
