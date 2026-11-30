-- PinheiraMar · desfaz 05-permissoes-funcoes.sql (volta ao estado anterior)
-- Só permissões/configuração das funções — não toca em dados.

grant execute on function public.is_admin() to anon;
grant execute on function public.gravar_app_state_ignorando_reducao(jsonb, bigint) to anon;

alter function public.safe_num(text) reset search_path;
alter function public.safe_ts(text) reset search_path;
alter function public.app_state_bloquear_reducao_suspeita() reset search_path;
alter function public.gravar_app_state_ignorando_reducao(jsonb, bigint) reset search_path;
