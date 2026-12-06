// Dados do APP DA EQUIPE (?servicos) — limpeza, vistoria, fotos e avisos.
//
// Porque é separado do painel (ver supabase/06-servicos.sql):
// • A equipe grava várias vezes por minuto. Se gravasse na linha única
//   `app_state` (reservas e painel), disputava versões com as reservas.
//   Por isso tem tabelas próprias: `limpeza` (um registo por apartamento e
//   por dia), `limpeza_avisos` e `limpeza_config`.
// • A equipe nunca lê `app_state`: as funções servicos_dia() e
//   servicos_apartamentos() entregam só apartamento, saída/check-in do dia,
//   check-out realizado, piso e camas — sem nomes, telefones nem valores.
// • Sessão própria (storageKey diferente do painel): a gestão pode estar
//   ligada nos dois ao mesmo tempo.
// • Login da equipe: nome + PIN de 4 a 6 números. Por baixo é um utilizador do
//   Supabase Auth com e-mail <nome>@equipe.pinheiramar.com.br.
//
// Modo demonstração (npm run dev sem Supabase, ou VITE_MODO_DEMO=1): tudo
// em memória, com os apartamentos e reservas da demonstração do site.
import { SUPABASE_URL, SUPABASE_ANON_KEY, MODO_DEMO } from './config';

export const DOMINIO_EQUIPE = 'equipe.pinheiramar.com.br';
export const BUCKET = 'limpeza-fotos';
export const DIAS_FOTOS = 15;

let cliente = null;
async function sb() {
  if (cliente) return cliente;
  const { createClient } = await import('@supabase/supabase-js');
  cliente = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'pinheiramar:sessao-servicos' },
  });
  return cliente;
}

// "Maria José" → "mariajose" (o que a pessoa escreve no campo Nome)
export const nomeParaLogin = (nome) => String(nome || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9._-]/g, '');

/* ───────────── demonstração ───────────── */
const demo = { sessao: null, linhas: {}, avisos: [], config: {}, fotos: {}, ouvintes: new Set() };
const avisarDemo = (tabela) => demo.ouvintes.forEach(cb => cb(tabela));

/* ───────────── sessão ───────────── */
export async function sessaoAtual() {
  if (MODO_DEMO) return demo.sessao;
  const { data } = await (await sb()).auth.getSession();
  return data?.session || null;
}

export async function aoMudarSessao(cb) {
  if (MODO_DEMO) return () => {};
  const { data } = (await sb()).auth.onAuthStateChange((_e, s) => cb(s));
  return () => data?.subscription?.unsubscribe();
}

async function entrarCom(email, senha) {
  if (MODO_DEMO) {
    demo.sessao = { user: { id: 'demo', email }, demo: true };
    return { ok: true, sessao: demo.sessao };
  }
  const { data, error } = await (await sb()).auth.signInWithPassword({ email, password: senha });
  if (error) return { ok: false, erro: /invalid|credentials/i.test(error.message || '') ? 'credenciais' : 'rede' };
  return { ok: true, sessao: data.session };
}

export function entrarEquipe(nome, pin) {
  const login = nomeParaLogin(nome);
  if (!login) return Promise.resolve({ ok: false, erro: 'nome' });
  if (!/^\d{4,6}$/.test(String(pin || ''))) return Promise.resolve({ ok: false, erro: 'pin' });
  return entrarCom(`${login}@${DOMINIO_EQUIPE}`, String(pin));
}

export function entrarGestao(email, senha) {
  return entrarCom(String(email || '').trim().toLowerCase(), senha);
}

export async function sair() {
  if (MODO_DEMO) { demo.sessao = null; return; }
  await (await sb()).auth.signOut().catch(() => {});
}

// { papel: 'gestao' | 'equipe' | null, nome }
export async function quemSou(sessao) {
  if (MODO_DEMO) {
    const e = sessao?.user?.email || '';
    if (e.endsWith('@' + DOMINIO_EQUIPE)) {
      const n = e.split('@')[0];
      return { papel: 'equipe', nome: n.charAt(0).toUpperCase() + n.slice(1) };
    }
    return { papel: 'gestao', nome: 'Gestão' };
  }
  const c = await sb();
  const uid = sessao?.user?.id;
  const { data: eq } = await c.from('equipe').select('nome, ativo').eq('user_id', uid).maybeSingle();
  if (eq?.ativo) return { papel: 'equipe', nome: eq.nome };
  const { data: adm, error } = await c.rpc('is_admin');
  if (error) throw error;
  return adm ? { papel: 'gestao', nome: 'Gestão' } : { papel: null, nome: '' };
}

/* ───────────── leitura ───────────── */
export async function carregarApartamentos() {
  if (MODO_DEMO) {
    const { lerDemo } = await import('./dadosPublico');
    const d = await lerDemo();
    return (d.apartamentos || []).filter(a => a.ativo !== false)
      .map((a, i) => ({ id: a.id, nome: a.nome, residencial: a.residencialId, piso: a.piso, camas: a.camas || [], ordem: i + 1 }));
  }
  const { data, error } = await (await sb()).rpc('servicos_apartamentos');
  if (error) throw error;
  return data || [];
}

// { [apto_id]: { saida, checkout_realizado, checkin } }
export async function carregarDia(dia) {
  let linhas;
  if (MODO_DEMO) {
    const { lerDemo } = await import('./dadosPublico');
    const d = await lerDemo();
    const m = {};
    for (const r of d.reservas || []) {
      if (!r.apartamentoId || r.status === 'cancelada' || r.status === 'bloqueio') continue;
      if (r.checkOut !== dia && r.checkIn !== dia) continue;
      const x = m[r.apartamentoId] || (m[r.apartamentoId] = { apto_id: r.apartamentoId, saida: false, checkout_realizado: false, checkin: false });
      if (r.checkOut === dia) { x.saida = true; if (r.checkoutRealizado) x.checkout_realizado = true; }
      if (r.checkIn === dia) x.checkin = true;
    }
    linhas = Object.values(m);
  } else {
    const { data, error } = await (await sb()).rpc('servicos_dia', { p_dia: dia });
    if (error) throw error;
    linhas = data || [];
  }
  return Object.fromEntries(linhas.map(l => [l.apto_id, l]));
}

// { [apto_id]: linha da tabela limpeza }
export async function carregarLimpeza(dia) {
  if (MODO_DEMO) return { ...(demo.linhas[dia] || {}) };
  const { data, error } = await (await sb()).from('limpeza').select('*').eq('dia', dia);
  if (error) throw error;
  return Object.fromEntries((data || []).map(l => [l.apto_id, l]));
}

export async function carregarAvisos() {
  if (MODO_DEMO) return [...demo.avisos];
  const { data, error } = await (await sb()).from('limpeza_avisos').select('*').order('criado_em', { ascending: false }).limit(50);
  if (error) throw error;
  return data || [];
}

export async function carregarConfig() {
  if (MODO_DEMO) return { ...demo.config };
  const { data, error } = await (await sb()).from('limpeza_config').select('chave, valor');
  if (error) throw error;
  return Object.fromEntries((data || []).map(l => [l.chave, l.valor]));
}

/* ───────────── gravação ───────────── */
export async function gravarLimpeza(dia, aptoId, campos) {
  if (MODO_DEMO) {
    const t = demo.linhas[dia] || (demo.linhas[dia] = {});
    t[aptoId] = { dia, apto_id: aptoId, ...(t[aptoId] || {}), ...campos, atualizado_em: new Date().toISOString() };
    avisarDemo('limpeza');
    return;
  }
  const { error } = await (await sb()).from('limpeza').upsert({ dia, apto_id: aptoId, ...campos }, { onConflict: 'dia,apto_id' });
  if (error) throw error;
}

export async function novoAviso({ onde, oque, foto }) {
  if (MODO_DEMO) {
    demo.avisos.unshift({ id: 'd' + Date.now(), onde, oque, foto: foto || null, por: demo.sessao?.user?.email?.split('@')[0] || 'Gestão', criado_em: new Date().toISOString(), resolvido: false });
    avisarDemo('limpeza_avisos');
    return;
  }
  const { error } = await (await sb()).from('limpeza_avisos').insert({ onde, oque, foto: foto || null });
  if (error) throw error;
}

export async function resolverAviso(id) {
  if (MODO_DEMO) {
    const a = demo.avisos.find(x => x.id === id);
    if (a) { a.resolvido = true; a.resolvido_em = new Date().toISOString(); }
    avisarDemo('limpeza_avisos');
    return;
  }
  const { error } = await (await sb()).from('limpeza_avisos').update({ resolvido: true }).eq('id', id);
  if (error) throw error;
}

export async function gravarConfig(chave, valor) {
  if (MODO_DEMO) { demo.config[chave] = valor; avisarDemo('limpeza_config'); return; }
  const { error } = await (await sb()).from('limpeza_config').upsert({ chave, valor, atualizado_em: new Date().toISOString() });
  if (error) throw error;
}

/* ───────────── fotos (bucket privado, links assinados) ───────────── */
export async function enviarFoto(caminho, blob) {
  if (MODO_DEMO) { demo.fotos[caminho] = URL.createObjectURL(blob); return caminho; }
  const { error } = await (await sb()).storage.from(BUCKET).upload(caminho, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return caminho;
}

// { [caminho]: url } válidos por 1 hora
export async function linksFotos(caminhos) {
  const lista = [...new Set(caminhos.filter(Boolean))];
  if (!lista.length) return {};
  if (MODO_DEMO) return Object.fromEntries(lista.map(c => [c, demo.fotos[c] || '']));
  const { data, error } = await (await sb()).storage.from(BUCKET).createSignedUrls(lista, 3600);
  if (error) throw error;
  return Object.fromEntries((data || []).filter(d => d.signedUrl).map(d => [d.path, d.signedUrl]));
}

// Apaga as pastas de dias com mais de DIAS_FOTOS dias. Corre quando a gestão
// abre o app (só a gestão pode apagar). Pastas: <AAAA-MM-DD>/apto e /aviso.
export async function apagarFotosAntigas(hoje) {
  if (MODO_DEMO) return 0;
  const c = await sb();
  const limite = new Date(hoje + 'T12:00:00Z');
  limite.setUTCDate(limite.getUTCDate() - DIAS_FOTOS);
  const corte = limite.toISOString().slice(0, 10);
  const { data: pastas, error } = await c.storage.from(BUCKET).list('', { limit: 1000 });
  if (error) throw error;
  let apagadas = 0;
  for (const p of pastas || []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.name) || p.name >= corte) continue;
    for (const sub of ['apto', 'aviso']) {
      const pasta = `${p.name}/${sub}`;
      const { data: arq } = await c.storage.from(BUCKET).list(pasta, { limit: 1000 });
      const caminhos = (arq || []).filter(a => a.id).map(a => `${pasta}/${a.name}`);
      if (caminhos.length) {
        const { error: e2 } = await c.storage.from(BUCKET).remove(caminhos);
        if (!e2) apagadas += caminhos.length;
      }
    }
  }
  return apagadas;
}

/* ───────────── tempo real ───────────── */
// cb(tabela) quando outra pessoa grava. Devolve a função para parar.
export async function ouvirMudancas(cb) {
  if (MODO_DEMO) { demo.ouvintes.add(cb); return () => demo.ouvintes.delete(cb); }
  const c = await sb();
  const canal = c.channel('servicos-' + Math.random().toString(36).slice(2));
  for (const t of ['limpeza', 'limpeza_avisos', 'limpeza_config']) {
    canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => cb(t));
  }
  canal.subscribe();
  return () => { c.removeChannel(canal); };
}
