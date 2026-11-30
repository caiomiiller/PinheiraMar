-- ═══════════════════════════════════════════════════════════════════════
-- PinheiraMar · 05 — permissões e search_path das funções  (2026-11-30)
-- ═══════════════════════════════════════════════════════════════════════
--
-- POR QUE EXISTE
--   O Supabase dá EXECUTE às funções novas diretamente aos papéis `anon` e
--   `authenticated`. O `revoke ... from public` dos scripts 01 e 02 não
--   tira essa permissão direta, por isso um visitante SEM sessão ainda
--   podia chamar is_admin() e gravar_app_state_ignorando_reducao() pela API
--   (sem efeito prático: a primeira devolve "falso" e a segunda recusa quem
--   não é admin — mas não devia ser possível). Os avisos do Supabase
--   (Security Advisor) apontam também as funções sem search_path fixo.
--
-- O QUE FAZ (só permissões e configuração das funções — NÃO TOCA EM DADOS)
--   1. Tira o EXECUTE do `anon` em is_admin() e em
--      gravar_app_state_ignorando_reducao(). O painel (sessão iniciada,
--      papel `authenticated`) continua a poder usar as duas; as políticas
--      de leitura pública das fotos não usam is_admin().
--   2. Fixa search_path = public em safe_num, safe_ts,
--      app_state_bloquear_reducao_suspeita e
--      gravar_app_state_ignorando_reducao (o corpo das funções não muda).
--
-- PARA DESFAZER: 05-permissoes-funcoes-desfazer.sql
-- ═══════════════════════════════════════════════════════════════════════

revoke execute on function public.is_admin() from anon;
revoke execute on function public.gravar_app_state_ignorando_reducao(jsonb, bigint) from anon;

alter function public.safe_num(text) set search_path = public;
alter function public.safe_ts(text) set search_path = public;
alter function public.app_state_bloquear_reducao_suspeita() set search_path = public;
alter function public.gravar_app_state_ignorando_reducao(jsonb, bigint) set search_path = public;
