-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 08 — guia editável no app da equipe (?servicos)  (2026-12-06)
-- ═══════════════════════════════════════════════════════════════════════
-- Correr DEPOIS de 06 e 07. A gestão passa a editar no app (aba Guia) o
-- passo a passo da limpeza e da vistoria, o kit e os tópicos do guia. Ficam
-- em limpeza_config com as chaves 'passos', 'vistoria' e 'guia' — esta
-- regra passa a aceitá-las. Não toca em reservas nem no painel.
-- Pode correr mais de uma vez; corre numa transação.
-- ═══════════════════════════════════════════════════════════════════════
begin;

alter table public.limpeza_config drop constraint if exists limpeza_config_chave_check;
alter table public.limpeza_config add constraint limpeza_config_chave_check
  check (chave in ('kit', 'recado', 'passos', 'vistoria', 'guia'));

commit;
