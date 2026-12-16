// POST /api/admin/equipe — gestão da equipe do app ?servicos, feita pela
// própria gestão (sem precisar abrir o Supabase): listar, adicionar pessoa,
// trocar PIN, corrigir o nome, ativar/desativar e excluir.
//
// Só quem está autenticado como admin pode chamar (server/auth.js — o mesmo
// login do painel). Precisa da SUPABASE_SERVICE_ROLE_KEY na Vercel (já usada
// pelas outras funções de gestão), porque criar contas e trocar senhas no
// Supabase Auth só se faz com essa chave.
//
// Cada pessoa da equipe é um utilizador do Supabase Auth com e-mail
// <login>@equipe.pinheiramar.com.br e senha = PIN de 6 números, mais uma
// linha na tabela `equipe` (supabase/06-servicos.sql). Desativar só muda
// `equipe.ativo`: as regras do banco cortam o acesso aos dados logo a seguir
// e o histórico de limpezas fica.
//
// Corpo: { acao: 'listar' }
//        { acao: 'criar', nome, pin }
//        { acao: 'ativo', userId, ativo }
//        { acao: 'pin', userId, pin }
//        { acao: 'nome', userId, nome }   (o nome de acesso não muda)
//        { acao: 'excluir', userId }      (apaga a conta; a linha em `equipe` sai em cascata)
import { verificarAdmin } from '../../server/auth.js';
import { clienteServidor, configServidor } from '../../server/estado.js';
import { responder, corpoJSON } from '../../server/http.js';

const DOMINIO = 'equipe.pinheiramar.com.br';
const pinOk = (p) => /^\d{6}$/.test(String(p || ''));
const loginDe = (nome) => String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9._-]/g, '');
const uuidOk = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''));

async function listar(sb) {
  const { data, error } = await sb.from('equipe').select('user_id, nome, ativo, criado_em').order('nome');
  if (error) throw error;
  const pessoas = [];
  for (const p of data || []) {
    const { data: u } = await sb.auth.admin.getUserById(p.user_id);
    const email = u?.user?.email || '';
    pessoas.push({
      userId: p.user_id, nome: p.nome, ativo: p.ativo, criadoEm: p.criado_em,
      login: email.endsWith('@' + DOMINIO) ? email.split('@')[0] : email,
      ultimoAcesso: u?.user?.last_sign_in_at || null,
    });
  }
  return pessoas;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return responder(res, 405, { ok: false, erro: 'metodo_nao_permitido' });
  const admin = await verificarAdmin(req);
  if (!admin?.email) return responder(res, admin?.erro === 'configuracao_pendente' ? 503 : 401, { ok: false, erro: admin?.erro || 'nao_autorizado' });
  if (!configServidor().temServiceRole) return responder(res, 503, { ok: false, erro: 'sem_service_role' });
  const corpo = corpoJSON(req);
  if (!corpo) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
  const sb = clienteServidor();

  try {
    if (corpo.acao === 'listar') {
      return responder(res, 200, { ok: true, pessoas: await listar(sb) });
    }

    if (corpo.acao === 'criar') {
      const nome = String(corpo.nome || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const login = loginDe(nome);
      if (!nome || !login) return responder(res, 400, { ok: false, erro: 'nome_invalido' });
      if (!pinOk(corpo.pin)) return responder(res, 400, { ok: false, erro: 'pin_invalido' });
      const { data, error } = await sb.auth.admin.createUser({ email: `${login}@${DOMINIO}`, password: String(corpo.pin), email_confirm: true });
      if (error) {
        if (/already|registered|exists/i.test(error.message || '')) return responder(res, 409, { ok: false, erro: 'login_existe', login });
        if (/password/i.test(error.message || '')) return responder(res, 400, { ok: false, erro: 'senha_recusada' });
        throw error;
      }
      const { error: e2 } = await sb.from('equipe').upsert({ user_id: data.user.id, nome, ativo: true });
      if (e2) { await sb.auth.admin.deleteUser(data.user.id).catch(() => {}); throw e2; }
      return responder(res, 200, { ok: true, login, pessoas: await listar(sb) });
    }

    if (corpo.acao === 'ativo') {
      if (!uuidOk(corpo.userId)) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
      const { error } = await sb.from('equipe').update({ ativo: !!corpo.ativo }).eq('user_id', corpo.userId);
      if (error) throw error;
      return responder(res, 200, { ok: true, pessoas: await listar(sb) });
    }

    if (corpo.acao === 'pin') {
      if (!uuidOk(corpo.userId)) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
      if (!pinOk(corpo.pin)) return responder(res, 400, { ok: false, erro: 'pin_invalido' });
      // só contas da equipe: nunca trocar a senha de um admin por aqui
      const { data: eq } = await sb.from('equipe').select('user_id').eq('user_id', corpo.userId).maybeSingle();
      if (!eq) return responder(res, 404, { ok: false, erro: 'nao_encontrado' });
      const { error } = await sb.auth.admin.updateUserById(corpo.userId, { password: String(corpo.pin) });
      if (error && /password/i.test(error.message || '')) return responder(res, 400, { ok: false, erro: 'senha_recusada' });
      if (error) throw error;
      return responder(res, 200, { ok: true, pessoas: await listar(sb) });
    }

    if (corpo.acao === 'nome') {
      if (!uuidOk(corpo.userId)) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
      const nome = String(corpo.nome || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      if (!nome) return responder(res, 400, { ok: false, erro: 'nome_invalido' });
      const { data, error } = await sb.from('equipe').update({ nome }).eq('user_id', corpo.userId).select('user_id');
      if (error) throw error;
      if (!data?.length) return responder(res, 404, { ok: false, erro: 'nao_encontrado' });
      return responder(res, 200, { ok: true, pessoas: await listar(sb) });
    }

    if (corpo.acao === 'excluir') {
      if (!uuidOk(corpo.userId)) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
      // só contas da equipe: nunca apagar um admin por aqui
      const { data: eq } = await sb.from('equipe').select('user_id').eq('user_id', corpo.userId).maybeSingle();
      if (!eq) return responder(res, 404, { ok: false, erro: 'nao_encontrado' });
      const { data: u } = await sb.auth.admin.getUserById(corpo.userId);
      if (!String(u?.user?.email || '').endsWith('@' + DOMINIO)) return responder(res, 400, { ok: false, erro: 'pedido_invalido' });
      const { error } = await sb.auth.admin.deleteUser(corpo.userId);
      if (error) throw error;
      // a cascata já apaga a linha; garante caso a FK não exista
      await sb.from('equipe').delete().eq('user_id', corpo.userId);
      return responder(res, 200, { ok: true, pessoas: await listar(sb) });
    }

    return responder(res, 400, { ok: false, erro: 'acao_desconhecida' });
  } catch (err) {
    console.error('[admin/equipe]', err?.message || err);
    return responder(res, 503, { ok: false, erro: 'servico_indisponivel' });
  }
}
