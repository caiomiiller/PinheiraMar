// App da equipe de serviços gerais — pinheiramar.com.br/?servicos
//
// Feito para celular e para pessoas com dificuldade de memorizar sequências:
// botões grandes, frases curtas, uma coisa de cada vez. A equipe vê os
// apartamentos do dia, segue a ordem de limpeza (ou de vistoria), confere o
// kit, tira as fotos (opcionais) e envia para aprovação. A gestão libera quando o
// hóspede sai, aprova e planeia o dia.
//
// O que vem das reservas (sem dados pessoais, ver dadosServicos.js): saída
// hoje, check-in hoje e "check-out realizado" — quando a recepção marca o
// check-out no painel, o apartamento passa sozinho a "Pode começar".
// O que a gestão marca aqui: Vistoria, Saída/Check-in fora das reservas,
// recado do dia e a lista do kit.
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  sessaoAtual, aoMudarSessao, entrarEquipe, entrarGestao, sair, quemSou,
  carregarApartamentos, carregarDia, carregarLimpeza, carregarAvisos, carregarConfig,
  gravarLimpeza, novoAviso, resolverAviso, reabrirAviso, atribuirAviso, apagarAviso, gravarConfig, enviarFoto, linksFotos,
  apagarFotosAntigas, ouvirMudancas, equipeAPI, carregarNomesEquipe, carregarTarefas, marcarTarefa, DIAS_FOTOS,
} from '../../lib/dadosServicos';
import { MODO_DEMO } from '../../lib/config';
import { SIMBOLO_RESIDENCIAL } from '../../lib/constants';

/* ───────────── constantes ───────────── */
const FUSO = 'America/Sao_Paulo';
const hojeBR = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
const maisUmDia = (d) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
const modoTV = () => { try { return new URLSearchParams(window.location.search).get('servicos') === 'tv'; } catch { return false; } };
const hm = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' }) : '');

const RES = {
  pinheiramar: { n: 'PinheiraMar', c: '#d1301b' },
  novoimovel: { n: 'Caminho do Mar', c: '#2d7f9d' },
};
// símbolo da marca de cada residencial (galo do PinheiraMar, ondas do Caminho do Mar)
// sempre sobre fundo branco, como na marca — também no modo escuro
const Simbolo = ({ id, tam = 22, fundo = true }) => {
  if (!SIMBOLO_RESIDENCIAL[id]) return <i className="sv-dot" style={{ background: resInfo(id).c }} />;
  if (!fundo) return <img src={SIMBOLO_RESIDENCIAL[id]} alt="" aria-hidden="true" className="sv-simb" style={{ height: tam }} />;
  // quadrado branco com margem à volta: o galo (muito rosa) colado à borda fazia o fundo parecer rosado
  const caixa = tam + 8;
  return (
    <span className="sv-simb-bg" style={{ width: caixa, height: caixa }}>
      <img src={SIMBOLO_RESIDENCIAL[id]} alt="" aria-hidden="true" className="sv-simb" style={{ height: Math.round(tam * 0.78) }} />
    </span>
  );
};
const resInfo = (id) => RES[id] || { n: id || 'Residencial', c: '#5b6b7a' };
const nivelPiso = (p) => {
  const s = String(p || '').toLowerCase();
  if (s.includes('cobertura')) return 9;
  if (s.includes('térreo') || s.includes('terreo')) return 0;
  const m = s.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
};

const ST = {
  livre: { t: 'Sem troca', c: '#8a97a5' },
  sujo: { t: 'Esperando saída', c: '#d1301b' },
  liberado: { t: 'Pode começar', c: '#0b8a8a' },
  vistoria: { t: 'Vistoriar', c: '#7a4fd0' },
  limpando: { t: 'Em limpeza', c: '#c77700' },
  fotos: { t: 'Esperando aprovação', c: '#2f6fd6' },
  ajustar: { t: 'Ajustar', c: '#b4531a' },
  pronto: { t: 'Pronto', c: '#1f8a4c' },
};
const stTexto = (x) => (x.status === 'limpando' && x.tipo === 'vistoria' ? 'Vistoriando' : ST[x.status].t);

// [título, o que fazer, cor, atenção] — "atenção" é o cuidado que mais evita retrabalho
const PASSOS = [
  ['Ver o apartamento', 'Olhar tudo. Anotar objeto esquecido ou dano.', '#5b6b7a', 'Objeto esquecido vai para a caixa de achados.'],
  ['Lixo e roupa suja', 'Recolher no saco do apartamento. Deixar o saco na porta.', '#5b6b7a', 'Não descer ainda. Os sacos descem no fim do andar.'],
  ['Cama com roupa limpa', 'Tirar a roupa usada. Colocar o jogo limpo. Esticar e arrumar.', '#2f6fd6', 'A roupa limpa vem do jogo reserva.'],
  ['Pó de cima para baixo', 'Espelhos, móveis e superfícies.', '#2f6fd6', 'Pano azul.'],
  ['Banheiro', 'Encher o balde na pia. Vaso, pia e espelho, box, depois toalhas e reposição.', '#d1301b', 'Pano vermelho. Ralo sem cabelo.'],
  ['Cozinha', 'Pia, torneira, fogão, bancada, geladeira e mesa.', '#1f8a4c', 'Pano verde. Louças guardadas.'],
  ['Chão por último', 'Varrer ou aspirar. Passar pano do fundo para a porta.', '#c99400', 'Pano amarelo. O chão é sempre o último.'],
  ['Conferir e fechar', 'Ver cama, toalhas, cheiro e organização. Se puder, tire as fotos.', '#16324f', 'Só feche depois de conferir tudo.'],
];
const PASSOS_V = [
  ['Entrar e arejar', 'Abrir janelas. Sentir o cheiro. Ver se há mofo ou umidade.', '#5b6b7a', 'Mofo ou umidade? Avise a gestão.'],
  ['Poeira e insetos', 'Passar o dedo em móveis e prateleiras. Olhar cantos, janelas e ralos.', '#2f6fd6', ''],
  ['Camas', 'Roupa limpa e esticada. Sem manchas ou cabelos.', '#2f6fd6', ''],
  ['Banheiro', 'Vaso, pia e box limpos. Dar descarga e abrir torneiras. Papel e sabonete repostos.', '#d1301b', ''],
  ['Cozinha', 'Geladeira vazia e limpa. Pia seca. Louças guardadas.', '#1f8a4c', ''],
  ['Funcionamento', 'Luzes, ar-condicionado, TV e controles. Chuveiro esquenta.', '#c99400', 'Algo não funciona? Use o botão "Algo quebrou".'],
  ['Chão e conferência', 'Chão sem poeira. Tudo no lugar. Se puder, tire as fotos.', '#16324f', ''],
];
// Passo a passo da limpeza e da vistoria: a gestão edita no Guia (guardado em
// limpeza_config 'passos' e 'vistoria'); sem edição, valem os de cima.
const P_PADRAO = { limpeza: PASSOS, vistoria: PASSOS_V };
const lerPassos = (v, padrao) => {
  const l = Array.isArray(v?.itens) ? v.itens.filter(i => i && String(i.titulo || '').trim()) : [];
  return l.length ? l.map(i => [String(i.titulo).trim(), String(i.texto || '').trim(), i.cor || '#5b6b7a', String(i.atencao || '').trim()]) : padrao;
};
const passosConfig = (config) => ({ limpeza: lerPassos(config.passos, PASSOS), vistoria: lerPassos(config.vistoria, PASSOS_V) });
const passosDe = (x, P = P_PADRAO) => (x.tipo === 'vistoria' ? P.vistoria : P.limpeza);
// mantém o que já foi marcado quando a gestão muda o número de passos
const ajustar = (arr, n) => Array.from({ length: n }, (_, i) => (Array.isArray(arr) && arr[i] ? 1 : 0));
const CORES_PASSO = [['#5b6b7a', 'Cinza'], ['#2f6fd6', 'Azul'], ['#d1301b', 'Vermelho'], ['#1f8a4c', 'Verde'], ['#c99400', 'Amarelo'], ['#16324f', 'Marinho'], ['#7a4fd0', 'Roxo']];
const GUIA_PADRAO = [
  { titulo: 'Cor de cada pano', linhas: ['Vermelho · banheiro', 'Azul · quarto', 'Verde · cozinha', 'Amarelo · chão'] },
  { titulo: 'Regras de ouro', linhas: ['Sempre a mesma ordem. O passo a passo manda.', 'Começar pelo andar mais alto.', 'Nunca misturar produtos. Frasco sem rótulo não se usa.', 'Balde sobe vazio e enche na pia do apartamento.', 'Sacos de lixo e roupa ficam na porta e descem no fim do andar.', 'Objeto esquecido vai para a caixa de achados.', 'Corrimão sempre. Calçado antiderrapante e luvas.', 'Pronto só depois da aprovação da gestão.'] },
  { titulo: 'Sentiu dor, tontura ou caiu?', linhas: ['Pare na hora e avise a gestão. Ninguém fica sem atendimento.'] },
  { titulo: 'Quem procurar', linhas: ['Dúvida no passo a passo: gestão.', 'Material acabando: botão "Material acabando" no apartamento.', 'Algo quebrou ou manchou: botão no apartamento, com foto.', 'Dor, tontura ou queda: pare e avise a gestão na hora.'] },
  { titulo: 'Por que o chão é por último?', linhas: ['A poeira cai de cima. Se limpar o chão antes, ele suja de novo.'] },
  { titulo: 'Adicionar à tela do celular', linhas: ['No Chrome: menu ⋮ → "Adicionar à tela inicial".', 'No iPhone: botão compartilhar → "Adicionar à Tela de Início".', 'O app abre direto, sem digitar o endereço.'] },
];
const lerGuia = (v) => {
  const l = Array.isArray(v?.topicos) ? v.topicos.filter(t => t && String(t.titulo || '').trim()) : [];
  return l.length ? l.map(t => ({ titulo: String(t.titulo).trim(), linhas: (Array.isArray(t.linhas) ? t.linhas : []).map(String).filter(x => x.trim()) })) : GUIA_PADRAO;
};
// "Seu dia": blocos de horário, cada um com uma frase (cartão "Agora") e as tarefas
// do bloco (fora dos apartamentos) — a gestão edita no menu Tarefas
const DIA_PADRAO = [
  { inicio: '08:00', fim: '10:00', texto: 'Preparar o kit. Lavanderia do dia anterior e áreas comuns.', itens: ['Reunião da manhã (5 minutos)', 'Lavanderia do dia anterior', 'Corredores e escadas', 'Recepção', 'Área externa e lixeiras'] },
  { inicio: '10:00', fim: '14:00', texto: 'Hóspedes saem. Trocar os apartamentos, começando pelo andar mais alto.', itens: [] },
  { inicio: '14:00', fim: '17:00', texto: 'Lavanderia, reposição e preparar o dia seguinte.', itens: ['Roupa reserva pronta para os check-ins', 'Materiais devolvidos e guardados'] },
];
const okHora = (h) => /^\d{2}:\d{2}$/.test(h || '');
const porInicio = (a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0);
const textos = (l) => (Array.isArray(l) ? l.map(t => String(t).trim()).filter(Boolean) : []);
// cada tarefa: { t: texto, para: [logins] } — para vazio = todos
const tarefa = (x) => (typeof x === 'string' ? { t: x.trim(), para: [] }
  : { t: String(x?.t || '').trim(), para: Array.isArray(x?.para) ? [...new Set(x.para.map(String).filter(Boolean))] : [] });
const itensDe = (l) => (Array.isArray(l) ? l.map(tarefa).filter(x => x.t) : []);
// a pessoa vê as tarefas gerais e as dela; a gestão (login null) vê tudo
const vePara = (x, login) => login == null || !x.para.length || x.para.includes(login);
function lerDia(config) {
  const g = config.tarefas?.grupos;
  if (Array.isArray(g)) {
    const l = g.filter(x => okHora(x?.inicio) && okHora(x?.fim))
      .map(x => ({ inicio: x.inicio, fim: x.fim, texto: String(x.texto || '').trim(), itens: itensDe(x.itens) }))
      .filter(x => x.texto || x.itens.length).sort(porInicio);
    if (l.length) return l;
  }
  // formato antigo: horários em "agora" e tarefas soltas em "tarefas.itens"
  const faixas = (Array.isArray(config.agora?.faixas) ? config.agora.faixas : [])
    .filter(f => okHora(f?.inicio) && okHora(f?.fim) && String(f?.texto || '').trim())
    .map(f => ({ inicio: f.inicio, fim: f.fim, texto: String(f.texto).trim(), itens: [] })).sort(porInicio);
  const soltas = textos(config.tarefas?.itens);
  if (!faixas.length && !soltas.length) return diaPadrao();
  const base = faixas.length ? faixas : DIA_PADRAO.map(f => ({ ...f, itens: soltas.length ? [] : itensDe(f.itens) }));
  if (soltas.length) base[0] = { ...base[0], itens: itensDe(soltas) };
  return base;
}
const diaPadrao = () => DIA_PADRAO.map(g => ({ ...g, itens: itensDe(g.itens) }));
// nomes das pessoas citadas nas tarefas (gravados junto, para mostrar sem consultar a equipe)
const nomesDia = (config) => (config.tarefas?.pessoas && typeof config.tarefas.pessoas === 'object' ? config.tarefas.pessoas : {});
const tarefasDo = (dia, login) => [...new Set(dia.flatMap(g => g.itens.filter(x => vePara(x, login)).map(x => x.t)))];
const fraseDe = (g) => g.texto || g.itens.map(x => x.t).join(', ');
// cada pessoa tem uma cor (sempre a mesma, pela ordem alfabética do login)
const CORES_PESSOA = ['#c2185b', '#2f6fd6', '#1f8a4c', '#c77700', '#7a4fd0', '#0b8a8a', '#b4531a', '#5b6b7a'];
const corDe = (login, logins) => CORES_PESSOA[Math.max(0, [...logins].sort().indexOf(login)) % CORES_PESSOA.length];
const iniciais = (nome) => String(nome || '?').trim().charAt(0).toUpperCase();
// gestão: lista da equipe ativa [{ login, nome }] (null enquanto carrega)
function useEquipeAtiva(ativo) {
  const [pessoas, setPessoas] = useState(null);
  useEffect(() => {
    if (!ativo) return undefined;
    let vivo = true;
    equipeAPI({ acao: 'listar' })
      .then(r => { if (vivo) setPessoas(r.ok ? r.pessoas.filter(p => p.ativo).map(p => ({ login: p.login, nome: p.nome })) : []); })
      .catch(() => { if (vivo) setPessoas([]); });
    return () => { vivo = false; };
  }, [ativo]);
  return pessoas;
}
// filtro da gestão: Tudo · Gerais (tarefas de todos) · uma bolinha com a inicial de cada pessoa
// valor: '' = tudo, GERAIS = só as tarefas de todos, login = só as tarefas dessa pessoa
const GERAIS = '*';
const filtroTarefa = (valor) => (x) => !valor || (valor === GERAIS ? !x.para.length : x.para.includes(valor));
function ChipsPessoas({ pessoas, valor, mudar, logins }) {
  if (!pessoas || !pessoas.length) return null;
  return (
    <div className="sv-pchips" role="group" aria-label="Filtrar tarefas">
      <button className="sv-pchip" aria-pressed={!valor} onClick={() => mudar('')}>Tudo</button>
      <button className="sv-pchip" aria-pressed={valor === GERAIS} onClick={() => mudar(GERAIS)} title="Tarefas de todos">Gerais</button>
      {pessoas.map(p => (
        <button key={p.login} className="sv-pchip sv-pchip-ini" aria-pressed={valor === p.login} onClick={() => mudar(p.login)}
          title={p.nome} aria-label={'Tarefas de ' + p.nome}
          style={valor === p.login ? { borderColor: corDe(p.login, logins), background: 'var(--bg)' } : undefined}>
          <i style={{ background: corDe(p.login, logins) }}>{iniciais(p.nome)}</i>
        </button>
      ))}
    </div>
  );
}
const IcPessoa = () => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /><path d="M19 3v4M17 5h4" /></svg>;
const IcCima = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>;
const IcBaixo = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>;
const IcX = () => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>;
const horaBR = () => new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date());
const faixaAgora = (faixas, hhmm = horaBR()) => faixas.find(f => f.inicio <= hhmm && hhmm < f.fim) || null;
const hh = (t) => t.replace(/^0/, '').replace(':00', 'h').replace(':', 'h');
// ler em voz alta (voz do próprio celular, em português)
const podeFalar = typeof window !== 'undefined' && 'speechSynthesis' in window;
// velocidade da voz: escolhida no Guia e guardada em cada celular
const VELOCIDADES = [['Devagar', 0.9], ['Normal', 1.1], ['Rápido', 1.3]];
const VEL_CHAVE = 'pm_servicos_voz';
function lerVelocidade() {
  try { const v = Number(localStorage.getItem(VEL_CHAVE)); if (VELOCIDADES.some(([, x]) => x === v)) return v; } catch { /* sem armazenamento */ }
  return 1.1;
}
function falar(texto) {
  try {
    const s = window.speechSynthesis;
    s.cancel();
    const u = new SpeechSynthesisUtterance(texto);
    u.lang = 'pt-BR'; u.rate = lerVelocidade();
    const v = s.getVoices().find(x => /pt[-_]BR/i.test(x.lang));
    if (v) u.voice = v;
    s.speak(u);
  } catch { /* sem voz neste aparelho */ }
}
const Alto = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9v6h4l5 4V5L8 9z" /><path d="M16 8.5a5 5 0 010 7M18.5 6a8.5 8.5 0 010 12" />
  </svg>
);
const lerKit = (v) => (Array.isArray(v?.itens) && v.itens.length ? v.itens.map(String) : KIT_PADRAO);
const FOTOS = ['Quarto (cama)', 'Banheiro', 'Cozinha', 'Chão'];
const KIT_PADRAO = [
  'Panos das 4 cores (vermelho, azul, verde, amarelo)', 'Pano de pó', 'Esponja e escova do banheiro',
  'Frascos rotulados e já diluídos', 'Luvas', 'Sacos de lixo', 'Sacos de roupa (limpa e suja)',
  'Papel higiênico e sabonetes para reposição', 'Vassoura, rodo e balde vazio',
];
// camas como vêm do painel: [{ qtd, tipo: 'Casal' | 'Solteiro' | 'Beliche' | 'Sofá Cama' }]
const TIPOS_CAMA = [['casal', 'Casal'], ['solteiro', 'Solteiro'], ['beliche', 'Beliche'], ['sofa', 'Sofá-cama']];
const chaveCama = (t) => {
  const s = String(t || '').toLowerCase();
  if (s.includes('beliche')) return 'beliche';
  if (s.includes('sof')) return 'sofa';
  if (s.includes('solteiro')) return 'solteiro';
  return 'casal';
};
const somaCamas = (camas) => {
  const t = {};
  for (const c of camas || []) { const k = chaveCama(c.tipo); t[k] = (t[k] || 0) + (Number(c.qtd) || 1); }
  return t;
};

const vazio = (tipo = 'limpeza', P = P_PADRAO) => ({
  tipo, status: 'livre', passos: Array((tipo === 'vistoria' ? P.vistoria : P.limpeza).length).fill(0),
  fotos: ['', '', '', ''], checkin: null, resp: null, nota: null, inicio: null, fim: null, liberado_em: null,
});

// junta o que veio das reservas com o registo do dia (o registo manda)
function estadoEfetivo(linha, reserva, P = P_PADRAO) {
  const rv = reserva || {};
  if (linha) {
    let status = linha.status;
    if (status === 'sujo' && rv.checkout_realizado) status = 'liberado';
    const tipo = linha.tipo || 'limpeza';
    const passos = ajustar(linha.passos, (tipo === 'vistoria' ? P.vistoria : P.limpeza).length);
    const fotos = Array.isArray(linha.fotos) ? [0, 1, 2, 3].map(i => linha.fotos[i] || '') : ['', '', '', ''];
    return { ...vazio(tipo, P), ...linha, tipo, status, passos, fotos, checkin: linha.checkin ?? !!rv.checkin, existe: true, saidaPainel: !!rv.checkout_realizado };
  }
  if (rv.saida) return { ...vazio('limpeza', P), status: rv.checkout_realizado ? 'liberado' : 'sujo', checkin: !!rv.checkin, existe: false, saidaPainel: !!rv.checkout_realizado };
  return { ...vazio('limpeza', P), checkin: !!rv.checkin, existe: false };
}

// reduz a foto antes de enviar (celulares fazem fotos de 4–10 MB)
async function reduzirFoto(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((ok, falha) => c.toBlob(b => (b ? ok(b) : falha(new Error('foto'))), 'image/jpeg', 0.78));
}

// conferência do kit: só neste celular, por apartamento, recomeça cada dia
function lerKitOk(dia) {
  try { const k = JSON.parse(localStorage.getItem('pm_servicos_kit') || '{}'); return k.d === dia ? (k.v || {}) : {}; } catch { return {}; }
}
function gravarKitOk(dia, v) {
  try { localStorage.setItem('pm_servicos_kit', JSON.stringify({ d: dia, v })); } catch { /* ignora */ }
}

/* ───────────── ícones ───────────── */
const ICON = {
  hoje: <path d="M4 6h16M4 12h16M4 18h10" />,
  avisos: <><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" /></>,
  guia: <><path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z" /><path d="M5 17a3 3 0 013-3h11" /></>,
  planejar: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  tarefas: <><rect x="4" y="3.5" width="16" height="18" rx="2" /><path d="M8 9l1.6 1.6L12.5 8M8 15l1.6 1.6 2.9-2.6M14.5 9.5H17M14.5 15.5H17" /></>,
  equipe: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16.5 14.2c2.6.2 4.4 2 5 4.8" /></>,
};

/* ═══════════════════════ componente principal ═══════════════════════ */
export default function Servicos() {
  const [sessao, setSessao] = useState(undefined);   // undefined = a verificar
  const [quem, setQuem] = useState(null);
  const [erroAcesso, setErroAcesso] = useState('');

  useEffect(() => {
    document.title = 'PinheiraMar Equipe';
    const link = document.querySelector('link[rel="manifest"]');
    if (link) link.setAttribute('href', '/manifest-servicos.webmanifest');
    let parar = () => {};
    sessaoAtual().then(setSessao).catch(() => setSessao(null));
    aoMudarSessao(s => setSessao(s)).then(f => { parar = f; });
    return () => parar();
  }, []);

  useEffect(() => {
    if (!sessao) { setQuem(null); return; }
    let vivo = true;
    quemSou(sessao)
      .then(q => { if (vivo) { setQuem(q); setErroAcesso(q.papel ? '' : 'Esta conta não tem acesso ao app da equipe.'); } })
      .catch(() => { if (vivo) setErroAcesso('Sem conexão. Verifique a internet e tente de novo.'); });
    return () => { vivo = false; };
  }, [sessao]);

  const aoSair = async () => { await sair(); setSessao(null); setQuem(null); };

  return (
    <div className="sv">
      <style>{CSS}</style>
      {sessao === undefined ? <p className="sv-carregando">Carregando…</p>
        : !sessao ? <Login aoEntrar={setSessao} />
          : erroAcesso ? <div className="sv-main"><div className="sv-card"><b>{erroAcesso}</b></div><button className="sv-big" onClick={aoSair}>Sair</button></div>
            : !quem ? <p className="sv-carregando">Carregando…</p>
              : <App quem={quem} aoSair={aoSair} />}
    </div>
  );
}

/* ───────────── login ───────────── */
function Login({ aoEntrar }) {
  const [modo, setModo] = useState('equipe');
  const [nome, setNome] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [aEnviar, setAEnviar] = useState(false);

  const enviar = async (e) => {
    e.preventDefault();
    setErro(''); setAEnviar(true);
    const r = modo === 'equipe' ? await entrarEquipe(nome, pin) : await entrarGestao(email, senha);
    setAEnviar(false);
    if (r.ok) { aoEntrar(r.sessao); return; }
    setErro({
      nome: 'Escreva o seu nome de acesso.', pin: 'O PIN tem 6 números.',
      credenciais: modo === 'equipe' ? 'Nome ou PIN errado. Tente de novo.' : 'E-mail ou senha errados.',
    }[r.erro] || 'Sem conexão. Verifique a internet e tente de novo.');
  };

  return (
    <div className="sv-main sv-login">
      <div className="sv-logo sv-logo-g"><Ondas /></div>
      <h1>PinheiraMar Equipe</h1>
      <p className="sv-meta">Serviços gerais · Residencial PinheiraMar e Caminho do Mar</p>
      {MODO_DEMO && <div className="sv-demo">Demonstração: qualquer nome e PIN de 6 números entram. Para a gestão, qualquer e-mail.</div>}
      <form onSubmit={enviar} className="sv-card">
        {modo === 'equipe' ? (
          <>
            <label htmlFor="sv-nome">Seu nome de acesso</label>
            <input id="sv-nome" type="text" autoComplete="username" autoCapitalize="none" value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: maria" />
            <label htmlFor="sv-pin">PIN (6 números)</label>
            <input id="sv-pin" type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="••••••" className="sv-pin" />
          </>
        ) : (
          <>
            <label htmlFor="sv-email">E-mail do painel</label>
            <input id="sv-email" type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} />
            <label htmlFor="sv-senha">Senha</label>
            <input id="sv-senha" type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} />
          </>
        )}
        {erro && <p className="sv-alerta" role="alert">{erro}</p>}
        <button className="sv-big" disabled={aEnviar}>{aEnviar ? 'Entrando…' : 'Entrar'}</button>
        <p className="sv-meta">O celular lembra o login. Só precisa entrar uma vez.</p>
      </form>
      <button className="sv-link" onClick={() => { setModo(modo === 'equipe' ? 'gestao' : 'equipe'); setErro(''); }}>
        {modo === 'equipe' ? 'Sou da gestão' : 'Sou da equipe'}
      </button>
    </div>
  );
}

const Ondas = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <path d="M3 15c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1" /><path d="M3 19c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1" /><path d="M8 11l4-6 4 6" />
  </svg>
);

/* ───────────── app (depois do login) ───────────── */
function App({ quem, aoSair }) {
  const gestao = quem.papel === 'gestao';
  const [dia, setDia] = useState(hojeBR);
  const [aptos, setAptos] = useState([]);
  const [reservas, setReservas] = useState({});
  const [amanha, setAmanha] = useState({});
  const [tarefas, setTarefas] = useState({});
  const tv = useMemo(modoTV, []);
  const [linhas, setLinhas] = useState({});
  const [avisos, setAvisos] = useState([]);
  const [config, setConfig] = useState({});
  const [carregado, setCarregado] = useState(false);
  const [erroRede, setErroRede] = useState(false);
  const [tab, setTab] = useState('hoje');
  const [vistaDia, setVistaDia] = useState('agora');   // menu Tarefas: 'agora' ou 'dia'
  const [aptoAberto, setAptoAberto] = useState(null);
  const [toast, setToast] = useState('');
  const [confirmaSair, setConfirmaSair] = useState(false);
  const toastRef = useRef(null);

  const avisar = useCallback((t) => {
    setToast(t);
    clearTimeout(toastRef.current);
    toastRef.current = setTimeout(() => setToast(''), 2600);
  }, []);

  const recarregar = useCallback(async (o = {}) => {
    const d = o.dia || dia;
    try {
      const tarefas = [];
      if (o.tudo || o.aptos) tarefas.push(carregarApartamentos().then(setAptos));
      if (o.tudo || o.reservas) tarefas.push(carregarDia(d).then(setReservas), carregarDia(maisUmDia(d)).then(setAmanha));
      if (o.tudo || o.limpeza) tarefas.push(carregarLimpeza(d).then(setLinhas));
      if (o.tudo || o.avisos) tarefas.push(carregarAvisos().then(setAvisos));
      if (o.tudo || o.config) tarefas.push(carregarConfig().then(setConfig));
      if (o.tudo || o.tarefas) tarefas.push(carregarTarefas(d).then(setTarefas));
      await Promise.all(tarefas);
      setErroRede(false);
    } catch (e) {
      console.warn('[servicos]', e);
      setErroRede(true);
    }
  }, [dia]);

  // primeira carga, e de novo quando o dia muda (meia-noite em Brasília)
  useEffect(() => { recarregar({ tudo: true }).then(() => setCarregado(true)); }, [recarregar]);

  // tempo real: outra pessoa gravou
  useEffect(() => {
    let parar = () => {};
    // limpeza_config também traz o sinal "as reservas mudaram" (gatilho em app_state,
    // supabase/09): aí busca de novo o resumo do dia — check-out marcado no painel
    ouvirMudancas(t => recarregar({ limpeza: t === 'limpeza', avisos: t === 'limpeza_avisos', config: t === 'limpeza_config', reservas: t === 'limpeza_config', tarefas: t === 'limpeza_tarefas' }))
      .then(f => { parar = f; });
    return () => parar();
  }, [recarregar]);

  // reservas (check-out marcado no painel): a cada minuto e ao voltar ao app;
  // e confere se o dia mudou
  useEffect(() => {
    const passo = () => {
      const h = hojeBR();
      if (h !== dia) { setDia(h); return; }
      recarregar({ reservas: true, tarefas: true });
    };
    const id = setInterval(passo, 30000);
    const aoVoltar = () => { if (document.visibilityState === 'visible') { passo(); recarregar({ limpeza: true, avisos: true }); } };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', aoVoltar); };
  }, [dia, recarregar]);

  // a gestão apaga as fotos com mais de 15 dias, uma vez por sessão
  useEffect(() => {
    if (!gestao) return;
    apagarFotosAntigas(hojeBR()).catch(e => console.warn('[servicos] limpeza de fotos', e));
  }, [gestao]);

  const P = useMemo(() => passosConfig(config), [config]);
  const est = useCallback((id) => estadoEfetivo(linhas[id], reservas[id], P), [linhas, reservas, P]);

  // grava um apartamento: atualiza já na tela e depois no servidor
  const salvar = useCallback(async (aptoId, campos, msg) => {
    const atual = estadoEfetivo(linhas[aptoId], reservas[aptoId], P);
    const base = atual.existe ? {} : { tipo: atual.tipo, status: atual.status, passos: atual.passos, fotos: atual.fotos };
    const enviar = { ...base, ...campos };
    setLinhas(l => ({ ...l, [aptoId]: { ...(l[aptoId] || { dia, apto_id: aptoId }), ...enviar } }));
    try {
      await gravarLimpeza(dia, aptoId, enviar, atual.existe);
      if (msg) avisar(msg);
    } catch (e) {
      console.warn('[servicos] gravar', e);
      avisar('Não foi possível salvar. Tente de novo.');
      recarregar({ limpeza: true });
    }
  }, [linhas, reservas, dia, avisar, recarregar, P]);

  const abrir = (id) => { setAptoAberto(id); window.scrollTo(0, 0); };
  const abertos = avisos.filter(a => !a.resolvido).length;
  const meus = gestao ? 0 : avisos.filter(a => !a.resolvido && a.responsavel && a.responsavel === quem.login).length;   // avisos passados para esta pessoa
  const tabs = [['hoje', 'Hoje'], ['avisos', 'Avisos'], ['tarefas', 'Tarefas'], ['guia', 'Guia']].concat(gestao ? [['planejar', 'Planejar'], ['equipe', 'Equipe']] : []);
  const tarefaFeita = useCallback(async (t, feito) => {
    setTarefas(m => ({ ...m, [t]: { ...(m[t] || {}), tarefa: t, feito, por: quem.nome } }));
    try { await marcarTarefa(dia, t, feito); } catch { avisar('Não foi possível salvar. Tente de novo.'); recarregar({ tarefas: true }); }
  }, [dia, quem.nome, avisar, recarregar]);
  const abrirSeuDia = () => { setVistaDia('agora'); setTab('tarefas'); setAptoAberto(null); window.scrollTo(0, 0); };
  const ctx = { gestao, quem, dia, aptos, est, salvar, abrir, avisar, recarregar, config, avisos, reservas, amanha, P, tarefas, tarefaFeita, vistaDia, setVistaDia, abrirSeuDia };

  if (tv) return carregado ? <PainelTV ctx={ctx} erroRede={erroRede} /> : <p className="sv-carregando">Carregando…</p>;

  return (
    <>
      <header className="sv-top">
        <div className="sv-logo"><Ondas /></div>
        <div><h1>PinheiraMar Equipe</h1><small>{gestao ? 'Gestão' : 'Serviços gerais'}{MODO_DEMO ? ' · demonstração' : ''}</small></div>
        <button className="sv-who" onClick={() => setConfirmaSair(v => !v)}>{quem.nome}</button>
      </header>
      {confirmaSair && (
        <div className="sv-sair"><span>Sair desta conta?</span><button className="sv-sm" onClick={aoSair}>Sair</button><button className="sv-sm" onClick={() => setConfirmaSair(false)}>Cancelar</button></div>
      )}
      <main className="sv-main">
        {erroRede && <div className="sv-demo">Sem conexão com os dados. O que aparece pode estar desatualizado.</div>}
        {!carregado ? <p className="sv-meta">Carregando…</p>
          : aptoAberto ? <Apartamento ctx={ctx} id={aptoAberto} voltar={() => setAptoAberto(null)} />
            : tab === 'avisos' ? <Avisos ctx={ctx} />
              : tab === 'guia' ? <Guia ctx={ctx} />
                : tab === 'tarefas' ? <TarefasDia ctx={ctx} />
                : tab === 'planejar' && gestao ? <Planejar ctx={ctx} />
                  : tab === 'equipe' && gestao ? <Equipe avisar={avisar} config={config} avisos={avisos} recarregar={recarregar} />
                  : <Hoje ctx={ctx} />}
      </main>
      <nav className="sv-tabs">
        {tabs.map(([k, t]) => (
          <button key={k} aria-current={tab === k && !aptoAberto} onClick={() => { setTab(k); setAptoAberto(null); window.scrollTo(0, 0); }}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICON[k]}</svg>
            {t}{k === 'avisos' && abertos > 0 && <span className="sv-badge">{abertos}</span>}
            {k === 'tarefas' && meus > 0 && <span className="sv-badge">{meus}</span>}
          </button>
        ))}
      </nav>
      {toast && <div className="sv-toast" role="status">{toast}</div>}
    </>
  );
}

/* ───────────── cartão "Agora" e tarefas do dia ───────────── */
function CartaoAgora({ config }) {
  const [hora, setHora] = useState(horaBR);
  useEffect(() => { const t = setInterval(() => setHora(horaBR()), 30000); return () => clearInterval(t); }, []);
  const f = faixaAgora(lerDia(config), hora);
  if (!f) return null;
  return (
    <div className="sv-card sv-agora">
      <div><b>Agora · {hh(f.inicio)} às {hh(f.fim)}</b><span>{fraseDe(f)}</span></div>
      {podeFalar && <button className="sv-ouvir" onClick={() => falar(`Agora: ${fraseDe(f)}`)} aria-label="Ouvir"><Alto /></button>}
    </div>
  );
}

function TarefasDia({ ctx }) {
  const { config, tarefas, tarefaFeita, gestao, quem, vistaDia, setVistaDia } = ctx;
  const [editar, setEditar] = useState(false);
  const [pessoa, setPessoa] = useState('');   // gestão: ver como esta pessoa ('' = todas)
  const equipe = useEquipeAtiva(gestao);
  const [hora, setHora] = useState(horaBR);
  useEffect(() => { const t = setInterval(() => setHora(horaBR()), 30000); return () => clearInterval(t); }, []);
  const diaT = lerDia(config);
  const nomes = nomesDia(config);
  const login = gestao ? (pessoa || null) : (quem.login || '');
  // equipe: as suas e as de todos; gestão: o que o filtro escolher
  const ve = gestao ? filtroTarefa(pessoa) : (x) => vePara(x, login);
  const todas = [...new Set(diaT.flatMap(g => g.itens.filter(ve).map(x => x.t)))];
  const feitas = todas.filter(t => tarefas[t]?.feito).length;
  if (editar && gestao) return <EditorDia ctx={ctx} fechar={() => setEditar(false)} pessoa={pessoa} setPessoa={setPessoa} equipe={equipe} />;

  const atual = faixaAgora(diaT, hora);
  const proximo = atual ? null : diaT.find(g => g.inicio > hora) || null;
  const mostrar = vistaDia === 'dia' ? diaT : [atual || proximo].filter(Boolean);
  const vistos = new Set();   // a mesma tarefa só aparece uma vez no dia
  const nomesT = { ...nomes, ...Object.fromEntries((equipe || []).map(p => [p.login, p.nome])) };
  const logins = Object.keys(nomesT);
  const nomeDe = (l) => nomesT[l] || l;
  const minha = (x) => !gestao && x.para.includes(login);
  // avisos abertos com responsável: a pessoa vê os dela; a gestão vê todos (ou os da pessoa filtrada)
  const avisosP = pessoa === GERAIS && gestao ? [] : ctx.avisos.filter(v => !v.resolvido && v.responsavel && (login == null || v.responsavel === login));

  return (
    <>
      <div className="sv-head"><h2>Seu dia</h2><span className="sv-meta sv-ml">{feitas} de {todas.length} tarefas</span></div>
      {gestao && (
        <>
          <button className="sv-sm sv-ed-abrir" onClick={() => setEditar(true)}>{pessoa === GERAIS ? 'Editar tarefas gerais' : pessoa ? `Editar tarefas de ${nomeDe(pessoa)}` : 'Editar horários e tarefas'}</button>
          <ChipsPessoas pessoas={equipe} valor={pessoa} mudar={setPessoa} logins={logins} />
          {pessoa === GERAIS && <p className="sv-meta sv-filtro-info">Mostrando só as <b>tarefas gerais</b> (de todos).</p>}
          {pessoa && pessoa !== GERAIS && <p className="sv-meta sv-filtro-info">Mostrando só as tarefas de <b>{nomeDe(pessoa)}</b>. No celular dela/dele aparecem também as gerais.</p>}
        </>
      )}
      <div className="sv-bar"><i style={{ width: `${todas.length ? (feitas / todas.length) * 100 : 0}%` }} /></div>
      <div className="sv-chips sv-vel sv-vista" role="group" aria-label="Mostrar">
        <button className="sv-chip" aria-pressed={vistaDia === 'agora'} onClick={() => setVistaDia('agora')}>Agora</button>
        <button className="sv-chip" aria-pressed={vistaDia === 'dia'} onClick={() => setVistaDia('dia')}>Dia todo</button>
      </div>
      {avisosP.length > 0 && (
        <div className="sv-card sv-bloco sv-bloco-avisos">
          <div className="sv-bloco-top"><b className="sv-bloco-h">{gestao && !pessoa ? 'Avisos com responsável' : 'Avisos para resolver'}</b><span className="sv-bloco-tag sv-tag-aviso">{avisosP.length}</span></div>
          <ul className="sv-kit">{avisosP.map(v => (
            <li key={v.id}><button aria-pressed={false} onClick={() => resolverAviso(v.id).then(() => { ctx.recarregar({ avisos: true }); ctx.avisar('Aviso resolvido. Obrigado!'); }).catch(() => ctx.avisar('Não foi possível salvar'))}>
              <span className="sv-ck" />
              <span><b>{v.onde}</b> · {v.oque}
                {gestao && <span className="sv-avs sv-avs-in" title={v.responsavel_nome || v.responsavel}><i style={{ background: corDe(v.responsavel, logins.length ? logins : [v.responsavel]) }}>{iniciais(v.responsavel_nome || v.responsavel)}</i></span>}
                <span className="sv-d">Toque quando estiver resolvido</span>
              </span>
            </button></li>
          ))}</ul>
        </div>
      )}
      {mostrar.length === 0 && (
        <div className="sv-card"><b>Fora do horário de trabalho.</b>
          <p className="sv-meta">Toque em <b>Dia todo</b> para ver os horários e as tarefas.</p></div>
      )}
      {mostrar.map(g => {
        // as minhas primeiro, depois as gerais
        const itens = g.itens.filter(x => ve(x) && !vistos.has(x.t) && vistos.add(x.t))
          .sort((a, b) => minha(b) - minha(a));
        const ehAgora = g === atual;
        return (
          <div key={g.inicio + g.fim} className={'sv-card sv-bloco' + (ehAgora ? ' sv-bloco-agora' : '')}>
            <div className="sv-bloco-top">
              <b className="sv-bloco-h">{hh(g.inicio)}–{hh(g.fim)}</b>
              {ehAgora ? <span className="sv-bloco-tag">Agora</span> : g === proximo ? <span className="sv-bloco-tag sv-bloco-seg">A seguir</span> : null}
              {podeFalar && <button className="sv-ouvir sv-ml" onClick={() => falar(`Das ${hh(g.inicio)} às ${hh(g.fim)}. ${g.texto} ${itens.map(x => x.t).join('. ')}`)} aria-label="Ouvir"><Alto /></button>}
            </div>
            {g.texto && <p className="sv-bloco-txt">{g.texto}</p>}
            {itens.length > 0 && (
              <ul className="sv-kit">{itens.map(x => {
                const r = tarefas[x.t];
                return (
                  <li key={x.t}><button aria-pressed={!!r?.feito} onClick={() => tarefaFeita(x.t, !r?.feito)}>
                    <span className="sv-ck" />
                    <span>{x.t}
                      {minha(x) && <span className="sv-sua">Sua</span>}
                      {gestao && x.para.length > 0 && <span className="sv-avs sv-avs-in" title={x.para.map(nomeDe).join(', ')}>{x.para.map(l => <i key={l} style={{ background: corDe(l, logins) }} aria-label={nomeDe(l)}>{iniciais(nomeDe(l))}</i>)}</span>}
                      {r?.feito && r.por && <span className="sv-d">Feito por {r.por}</span>}
                    </span>
                  </button></li>
                );
              })}</ul>
            )}
          </div>
        );
      })}
      {todas.length > 0 && feitas === todas.length && <div className="sv-nota sv-nota-ok">Todas as tarefas do dia feitas. Obrigado!</div>}
    </>
  );
}

// a gestão monta os horários do dia, as tarefas de cada horário e quem faz cada uma
function EditorDia({ ctx, fechar, pessoa, setPessoa, equipe }) {
  const { config, avisar } = ctx;
  const copia = (l) => l.map(g => ({ ...g, itens: g.itens.map(x => ({ t: x.t, para: [...x.para] })) }));
  const [grupos, setGrupos] = useState(() => copia(lerDia(config)));
  const [ocupado, setOcupado] = useState(false);
  const pessoas = equipe;                          // equipe ativa: [{ login, nome }]
  const [aberto, setAberto] = useState('');       // "i-j" da tarefa com a escolha de pessoas aberta
  const nomes = { ...nomesDia(config), ...Object.fromEntries((pessoas || []).map(p => [p.login, p.nome])) };
  const ativos = new Set((pessoas || []).map(p => p.login));
  const logins = Object.keys(nomes);
  // com uma pessoa escolhida, o editor mostra só as tarefas dela e as novas já vão para ela
  const visivel = filtroTarefa(pessoa);
  const paraNova = () => (pessoa && pessoa !== GERAIS ? [pessoa] : []);
  const mover = (i, j, d) => mudaI(i, l => {
    const idx = l.map((x, k) => (visivel(x) ? k : -1)).filter(k => k >= 0);
    const pos = idx.indexOf(j), alvo = idx[pos + d];
    if (alvo === undefined) return l;
    const n = [...l]; [n[j], n[alvo]] = [n[alvo], n[j]]; return n;
  });
  const mudaG = (i, campo, v) => setGrupos(l => l.map((g, k) => (k === i ? { ...g, [campo]: v } : g)));
  const mudaI = (i, f) => setGrupos(l => l.map((g, k) => (k === i ? { ...g, itens: f(g.itens) } : g)));
  const mudaX = (i, j, f) => mudaI(i, l => l.map((x, k) => (k === j ? f(x) : x)));
  const alterna = (i, j, login) => mudaX(i, j, x => ({ ...x, para: login == null ? [] : x.para.includes(login) ? x.para.filter(l => l !== login) : [...x.para, login] }));

  const salvar = async () => {
    // a mesma tarefa em dois lugares vira uma só, com as pessoas somadas (vazio = todos)
    const vistas = new Map();
    const ok = grupos.map(g => {
      const itens = [];
      for (const x of g.itens) {
        const t = x.t.trim().slice(0, 80);
        if (!t) continue;
        if (vistas.has(t)) { const y = vistas.get(t); y.para = y.para.length && x.para.length ? [...new Set([...y.para, ...x.para])] : []; continue; }
        const y = { t, para: [...x.para] }; vistas.set(t, y); itens.push(y);
      }
      return { inicio: g.inicio, fim: g.fim, texto: g.texto.trim().slice(0, 140), itens: itens.slice(0, 25) };
    }).filter(g => g.texto || g.itens.length);
    if (!ok.length) { avisar('Preencha pelo menos um horário'); return; }
    if (ok.some(g => !okHora(g.inicio) || !okHora(g.fim) || g.inicio >= g.fim)) { avisar('Confira as horas: o início tem de ser antes do fim'); return; }
    ok.sort(porInicio);
    const choque = ok.find((g, i) => i > 0 && g.inicio < ok[i - 1].fim);
    if (choque) { avisar(`Horários sobrepostos perto das ${hh(choque.inicio)}`); return; }
    const usados = [...new Set(ok.flatMap(g => g.itens.flatMap(x => x.para)))];
    const grava = ok.map(g => ({ ...g, itens: g.itens.map(x => (x.para.length ? x : x.t)) }));
    setOcupado(true);
    try { await gravarConfig('tarefas', { grupos: grava, pessoas: Object.fromEntries(usados.map(l => [l, nomes[l] || l])) }); avisar('Seu dia salvo'); fechar(); }
    catch { avisar('Não foi possível salvar. Tente de novo.'); }
    finally { setOcupado(false); }
  };
  return (
    <>
      <div className="sv-head"><h2>Editar Seu dia</h2><button className="sv-sm sv-ml" onClick={fechar}>Cancelar</button></div>
      <p className="sv-meta">Cada horário tem uma frase curta (aparece no cartão "Agora" e na TV) e as tarefas desse horário, fora dos apartamentos. O ícone <IcPessoa /> de cada tarefa escolhe para quem é (sem ninguém = todos). Ao salvar, muda na hora no celular de todos.</p>
      <ChipsPessoas pessoas={pessoas} valor={pessoa} mudar={(v) => { setPessoa(v); setAberto(''); }} logins={logins} />
      {pessoa === GERAIS && <p className="sv-meta sv-filtro-info">Mostrando só as <b>tarefas gerais</b> (de todos). As novas tarefas também são de todos.</p>}
      {pessoa && pessoa !== GERAIS && <p className="sv-meta sv-filtro-info">Mostrando só as tarefas de <b>{nomes[pessoa] || pessoa}</b>. As novas tarefas já vão para esta pessoa.</p>}
      {grupos.map((g, i) => (
        <div key={i} className="sv-card sv-ed-grupo">
          <div className="sv-ed-acoes">
            <input type="time" value={g.inicio} onChange={e => mudaG(i, 'inicio', e.target.value)} aria-label={`Início do horário ${i + 1}`} />
            <span>às</span>
            <input type="time" value={g.fim} onChange={e => mudaG(i, 'fim', e.target.value)} aria-label={`Fim do horário ${i + 1}`} />
            <button className="sv-sm sv-rm sv-ml" onClick={() => setGrupos(l => l.filter((_, k) => k !== i))} disabled={grupos.length <= 1}>Remover horário</button>
          </div>
          <input type="text" maxLength={140} value={g.texto} onChange={e => mudaG(i, 'texto', e.target.value)} aria-label={`Frase do horário ${i + 1}`} placeholder="Frase curta: o que se faz neste horário" />
          <span className="sv-l0">Tarefas deste horário</span>
          {(() => {
            const vis = g.itens.map((x, j) => [x, j]).filter(([x]) => visivel(x));
            if (!vis.length) return <p className="sv-meta">{pessoa === GERAIS ? 'Nenhuma tarefa geral neste horário.' : pessoa ? 'Nenhuma tarefa desta pessoa neste horário.' : 'Sem tarefas neste horário.'}</p>;
            return vis.map(([x, j], pos) => {
              const k = `${i}-${j}`;
              const semDono = x.para.length > 0 && pessoas !== null && x.para.every(l => !ativos.has(l));
              return (
                <div key={j} className="sv-ed-tar">
                  <div className="sv-ed-item">
                    <input type="text" maxLength={80} value={x.t} onChange={e => mudaX(i, j, y => ({ ...y, t: e.target.value }))} aria-label={`Tarefa do horário ${i + 1}`} placeholder="Ex.: Varrer a calçada" />
                    <button className={'sv-ic sv-ic-p' + (semDono ? ' sv-ic-alerta' : '')} aria-expanded={aberto === k} onClick={() => setAberto(a2 => (a2 === k ? '' : k))}
                      aria-label={`Para quem: ${x.para.length ? x.para.map(l => nomes[l] || l).join(', ') : 'todos'}`} title={x.para.length ? x.para.map(l => nomes[l] || l).join(', ') : 'Para todos'}>
                      {x.para.length ? (
                        <span className="sv-avs">{x.para.slice(0, 2).map(l => <i key={l} style={{ background: corDe(l, logins) }}>{iniciais(nomes[l] || l)}</i>)}{x.para.length > 2 && <i className="sv-av-mais">+{x.para.length - 2}</i>}</span>
                      ) : <IcPessoa />}
                    </button>
                    <span className="sv-mov">
                      <button className="sv-ic" onClick={() => mover(i, j, -1)} disabled={pos === 0} aria-label="Subir"><IcCima /></button>
                      <button className="sv-ic" onClick={() => mover(i, j, 1)} disabled={pos === vis.length - 1} aria-label="Descer"><IcBaixo /></button>
                    </span>
                    <button className="sv-ic sv-rm" onClick={() => mudaI(i, l => l.filter((_, z) => z !== j))} aria-label="Remover tarefa"><IcX /></button>
                  </div>
                  {semDono && <span className="sv-para-alerta">Sem responsável ativo: escolha outra pessoa ou deixe para todos.</span>}
                  {aberto === k && (
                    <div className="sv-para-op" role="group" aria-label="Para quem é esta tarefa">
                      <button className="sv-pchip" aria-pressed={!x.para.length} onClick={() => alterna(i, j, null)}>Todos</button>
                      {(pessoas || []).map(p => (
                        <button key={p.login} className="sv-pchip" aria-pressed={x.para.includes(p.login)} onClick={() => alterna(i, j, p.login)}
                          style={x.para.includes(p.login) ? { background: corDe(p.login, logins), borderColor: corDe(p.login, logins), color: '#fff' } : undefined}>
                          <i style={{ background: corDe(p.login, logins) }}>{iniciais(p.nome)}</i>{p.nome}
                        </button>
                      ))}
                      {pessoas === null && <span className="sv-meta">Carregando a equipe…</span>}
                    </div>
                  )}
                </div>
              );
            });
          })()}
          <button className="sv-sm sv-ed-mais" onClick={() => mudaI(i, l => [...l, { t: '', para: paraNova() }])} disabled={g.itens.length >= 25}>{pessoa && pessoa !== GERAIS ? `+ Tarefa para ${nomes[pessoa] || pessoa}` : '+ Tarefa'}</button>
        </div>
      ))}
      <button className="sv-sm" onClick={() => setGrupos(l => { const u = l[l.length - 1]; return [...l, { inicio: u ? u.fim : '08:00', fim: u ? '18:00' : '10:00', texto: '', itens: [{ t: '', para: paraNova() }] }]; })} disabled={grupos.length >= 12}>+ Adicionar horário</button>
      <p className="sv-meta">Se mudar o texto de uma tarefa já marcada hoje, ela volta a aparecer como não feita. Uma tarefa para várias pessoas conta como feita quando qualquer uma delas marca.</p>
      <div className="sv-ed-salvar">
        <button className="sv-big" onClick={salvar} disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
        <button className="sv-link" onClick={() => setGrupos(diaPadrao())}>Voltar ao padrão</button>
      </div>
    </>
  );
}

// avisos de um toque, dentro do apartamento (o "onde" já vai preenchido)
const AVISOS_RAPIDOS = [['Objeto esquecido', 'Achei objeto esquecido'], ['Algo quebrou ou manchou', 'Algo quebrou ou manchou'], ['Material acabando', 'Material acabando']];
function AvisoRapido({ onde, dia, avisar, recarregar }) {
  const [tipo, setTipo] = useState(null);
  const [detalhe, setDetalhe] = useState('');
  const [foto, setFoto] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const links = useLinks([foto]);
  const aoFoto = async (file) => {
    if (!file) return;
    setOcupado(true);
    try { setFoto(await enviarFoto(`${dia}/aviso/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`, await reduzirFoto(file))); }
    catch { avisar('A foto não foi enviada. Tente de novo.'); } finally { setOcupado(false); }
  };
  const enviar = async () => {
    setOcupado(true);
    try {
      await novoAviso({ onde: onde.slice(0, 80), oque: (tipo + (detalhe.trim() ? ': ' + detalhe.trim() : '')).slice(0, 400), foto });
      avisar('Aviso enviado'); setTipo(null); setDetalhe(''); setFoto(null); recarregar({ avisos: true });
    } catch { avisar('Não foi possível enviar. Tente de novo.'); } finally { setOcupado(false); }
  };
  return (
    <div className="sv-card">
      <h3>Algo errado aqui?</h3>
      {!tipo ? (
        <div className="sv-rapidos">{AVISOS_RAPIDOS.map(([rot, txt]) => <button key={rot} className="sv-rapido" onClick={() => setTipo(txt)}>{rot}</button>)}</div>
      ) : (
        <>
          <p className="sv-p0"><b>{tipo}</b> · {onde}</p>
          <div className={'sv-foto sv-foto-larga' + (foto ? ' sv-tem' : '')}>
            {foto && links[foto] && <img src={links[foto]} alt="" />}
            <span>{ocupado && !foto ? 'Enviando…' : foto ? '✓ Foto pronta' : 'Tocar para tirar a foto'}</span>
            <input type="file" accept="image/*" capture="environment" disabled={ocupado} aria-label="Foto do aviso" onChange={e => { aoFoto(e.target.files[0]); e.target.value = ''; }} />
          </div>
          <input type="text" className="sv-mt" maxLength={200} value={detalhe} onChange={e => setDetalhe(e.target.value)} placeholder="Detalhe, se quiser (ex.: óculos na gaveta)" aria-label="Detalhe" />
          <button className="sv-big sv-r" disabled={ocupado} onClick={enviar}>Enviar aviso</button>
          <button className="sv-link" onClick={() => { setTipo(null); setDetalhe(''); setFoto(null); }}>Cancelar</button>
        </>
      )}
    </div>
  );
}

/* ───────────── Hoje ───────────── */
function Hoje({ ctx }) {
  const { gestao, aptos, est, salvar, abrir, config } = ctx;
  const [filtro, setFiltro] = useState('todos');
  const ordem = (a, b) => (a.residencial > b.residencial ? 1 : a.residencial < b.residencial ? -1 : 0) || nivelPiso(b.piso) - nivelPiso(a.piso) || a.ordem - b.ordem;
  const lista = aptos.map(a => ({ ...a, x: est(a.id) }));
  const n = (...s) => lista.filter(a => s.includes(a.x.status)).length;
  const visiveis = lista.filter(a => (filtro === 'todos' || a.residencial === filtro) && a.x.status !== 'livre').sort(ordem);
  const recado = config.recado && config.recado.dia === ctx.dia ? config.recado.texto : '';
  const residenciais = [...new Set(aptos.map(a => a.residencial))];

  return (
    <>
      {recado && <div className="sv-card sv-recado"><b>Recado da gestão</b>{recado}</div>}
      <CartaoAgora config={config} />
      <div className="sv-counts">
        {[['sujo', ['sujo'], 'Esperando saída'], ['liberado', ['liberado', 'vistoria'], 'Pode começar'], ['limpando', ['limpando', 'ajustar'], 'Fazendo'], ['fotos', ['fotos'], 'Para aprovar'], ['pronto', ['pronto'], 'Prontos']]
          .map(([k, s, t]) => <div key={k} style={{ background: ST[k].c }}><b>{n(...s)}</b><span>{t}</span></div>)}
      </div>

      {gestao ? (() => {
        const esp = lista.filter(a => a.x.status === 'sujo').sort(ordem);
        return esp.length > 0 && (
          <div className="sv-card sv-destaque">
            <h3>Esperando a saída do hóspede</h3>
            <p className="sv-meta">Toque em <b>Saiu</b> quando o hóspede sair (ou marque o check-out no painel).</p>
            {esp.map(a => (
              <div className="sv-linha" key={a.id}>
                <span><b>{a.nome}</b> <span className="sv-meta">{resInfo(a.residencial).n}</span>{a.x.checkin && <> <span className="sv-tag sv-tag-pr">Prioridade</span></>}</span>
                <button className="sv-tg sv-ok" onClick={() => salvar(a.id, { status: 'liberado', liberado_em: new Date().toISOString() }, 'Liberado para a equipe')}>Saiu</button>
              </div>
            ))}
          </div>
        );
      })() : null}

      <div className="sv-chips">
        <button className="sv-chip" aria-pressed={filtro === 'todos'} onClick={() => setFiltro('todos')}>Todos</button>
        {residenciais.map(r => (
          <button key={r} className="sv-chip sv-chip-simb" aria-pressed={filtro === r} onClick={() => setFiltro(r)} aria-label={resInfo(r).n} title={resInfo(r).n}><Simbolo id={r} tam={32} fundo={false} /></button>
        ))}
        <button className="sv-chip sv-chip-dia" onClick={ctx.abrirSeuDia} title="Horários e tarefas do dia">Seu dia</button>
      </div>
      {visiveis.length === 0 && (
        <div className="sv-card"><b>Nada marcado para hoje.</b>
          <p className="sv-meta">{gestao ? 'As saídas das reservas aparecem sozinhas. Use Planejar para marcar vistorias.' : 'Quando houver saídas ou vistorias, elas aparecem aqui. Enquanto isso, siga o Seu dia.'}</p></div>
      )}
      {/* como no Planejar: um grupo por residencial e uma linha por apartamento.
          Ordem: o que já está a ser feito, o que pode começar (prioridade primeiro), o resto; depois o andar mais alto */}
      {residenciais.filter(r => filtro === 'todos' || r === filtro).map(r => {
        const etapa = (a) => SECOES_HOJE.findIndex(([, sts]) => sts.includes(a.x.status));
        const l = visiveis.filter(a => a.residencial === r && !(gestao && a.x.status === 'sujo'))
          .sort((a, b) => etapa(a) - etapa(b) || (b.x.checkin ? 1 : 0) - (a.x.checkin ? 1 : 0) || ordem(a, b));
        if (!l.length) return null;
        return (
          <React.Fragment key={r}>
            <div className="sv-grp"><Simbolo id={r} tam={22} /><span>{resInfo(r).n}</span></div>
            {l.map(a => <LinhaApto key={a.id} a={a} abrir={abrir} P={ctx.P} />)}
          </React.Fragment>
        );
      })}
      {visiveis.length > 0 && <p className="sv-meta">Comece pelos de cima da lista.</p>}
    </>
  );
}

// etapas da tela Hoje: [cor, status, título, dica]
const SECOES_HOJE = [
  ['limpando', ['limpando', 'ajustar'], 'Fazendo agora', ''],
  ['liberado', ['liberado', 'vistoria'], 'Pode começar', 'Comece pelos de cima da lista.'],
  ['sujo', ['sujo'], 'Esperando o hóspede sair', ''],
  ['fotos', ['fotos'], 'Esperando aprovação', ''],
  ['pronto', ['pronto'], 'Prontos', ''],
];

function LinhaApto({ a, abrir, P: PP }) {
  const x = a.x, P = passosDe(x, PP), feitos = x.passos.filter(Boolean).length;
  const fazendo = x.status === 'limpando' || x.status === 'ajustar';
  const vist = x.status === 'vistoria' || (fazendo && x.tipo === 'vistoria');
  return (
    <button className={'sv-hl' + (x.status === 'pronto' ? ' sv-hl-ok' : '')} onClick={() => abrir(a.id)}>
      <span className="sv-hl-t">
        <b>{a.nome}</b>
        <span className="sv-hl-s">
          {a.piso} · <span style={{ color: ST[x.status].c, fontWeight: 800 }}>{vist && x.status === 'vistoria' ? 'Só vistoria' : stTexto(x)}</span>
          {fazendo && ` · ${x.resp || ''} · ${feitos} de ${P.length}`}
          {x.status === 'pronto' && x.fim && ` · ${hm(x.fim)}`}
          {x.checkin && x.status !== 'pronto' && <span className="sv-hl-pr"> · hóspede chega hoje</span>}
        </span>
      </span>
      <span className="sv-hl-seta" aria-hidden="true">›</span>
    </button>
  );
}

/* ───────────── Apartamento ───────────── */
function Apartamento({ ctx, id, voltar }) {
  const { gestao, quem, dia, aptos, est, salvar, avisar } = ctx;
  const a = aptos.find(z => z.id === id);
  const x = a ? est(id) : null;
  const [kitAberto, setKitAberto] = useState(false);
  const [kitOk, setKitOk] = useState(() => lerKitOk(dia));
  const [ajNota, setAjNota] = useState(false);
  const [nota, setNota] = useState('');
  const [ver, setVer] = useState(null);
  const [enviando, setEnviando] = useState(-1);
  const [nomes, setNomes] = useState([]);
  const [emNome, setEmNome] = useState('');
  const links = useLinks(x ? x.fotos : []);
  useEffect(() => {
    if (!gestao) return;
    let vivo = true;
    carregarNomesEquipe().then(l => { if (vivo) setNomes(l); }).catch(() => {});
    return () => { vivo = false; };
  }, [gestao]);
  const kitTxt = useMemo(() => lerKit(ctx.config.kit), [ctx.config.kit]);

  if (!a) return <><button className="sv-back" onClick={voltar}>← Voltar</button><div className="sv-card">Apartamento não encontrado.</div></>;
  const P = passosDe(x, ctx.P), vist = x.tipo === 'vistoria';
  const feitos = x.passos.filter(Boolean).length, nf = x.fotos.filter(Boolean).length;
  // a gestão também pode seguir o passo a passo e tirar as fotos — para quem
  // da equipe não tem celular (começa "em nome de" essa pessoa)
  const ed = ['limpando', 'ajustar'].includes(x.status);
  const camas = somaCamas(a.camas);
  const marcarKit = (i) => { const v = { ...kitOk, [id + ':' + i]: !kitOk[id + ':' + i] }; setKitOk(v); gravarKitOk(dia, v); };
  const okKit = kitTxt.filter((_, i) => kitOk[id + ':' + i]).length;

  const aoFoto = async (i, file) => {
    if (!file) return;
    setEnviando(i);
    try {
      const blob = await reduzirFoto(file);
      const caminho = await enviarFoto(`${dia}/apto/${id}-${i}-${Date.now()}.jpg`, blob);
      const fotos = [...x.fotos]; fotos[i] = caminho;
      await salvar(id, { fotos }, 'Foto salva');
    } catch (e) {
      console.warn('[servicos] foto', e);
      avisar('A foto não foi enviada. Tente de novo.');
    } finally { setEnviando(-1); }
  };

  const comHoras = (t) => (t ? hm(t) : '');
  const meta = [resInfo(a.residencial).n, a.piso, x.status !== 'livre' ? (vist ? 'vistoria' : 'limpeza completa') : '',
    x.liberado_em ? 'hóspede saiu ' + comHoras(x.liberado_em) : '', x.resp || '', x.inicio ? 'início ' + comHoras(x.inicio) : '',
    x.fim && x.inicio ? 'levou ' + Math.max(1, Math.round((new Date(x.fim) - new Date(x.inicio)) / 60000)) + ' min' : ''].filter(Boolean).join(' · ');

  const fotosVer = [0, 1, 2, 3].filter(i => x.fotos[i]);

  return (
    <>
      <button className="sv-back" onClick={voltar}>← Voltar</button>
      <div className="sv-head"><h2>{a.nome}</h2><span className="sv-pill" style={{ background: ST[x.status].c }}>{stTexto(x)}</span></div>
      <p className="sv-meta">{meta}</p>
      {x.checkin && <p><span className="sv-ci">Hóspede chega às 14h{ctx.reservas[id]?.hospedes_chegam ? ` · ${ctx.reservas[id].hospedes_chegam} hóspedes` : ''}</span></p>}

      {x.status === 'livre' ? <div className="sv-card">Nada marcado hoje.{gestao && ' Marque Saída ou Vistoria na aba Planejar.'}</div>
        : x.status === 'sujo' ? (gestao ? (
          <><div className="sv-card"><b>O hóspede ainda está no apartamento.</b><p className="sv-meta">Quando ele sair, libere para a equipe começar. Marcar o check-out no painel também libera.</p></div>
            <button className="sv-big sv-g" onClick={() => salvar(id, { status: 'liberado', liberado_em: new Date().toISOString() }, 'Liberado para a equipe')}>Hóspede saiu: liberar para limpeza</button></>
        ) : <div className="sv-card"><b>Aguarde.</b><p className="sv-meta">O hóspede ainda não saiu. Quando a gestão liberar, este apartamento aparece em "Pode começar".</p></div>)
          : (
            <>
              {x.status === 'ajustar' && x.nota && <div className="sv-nota">Ajustar: {x.nota}</div>}
              {gestao && ed && <div className="sv-nota sv-nota-ok">Você está registrando {vist ? 'a vistoria' : 'a limpeza'} em nome de <b>{x.resp || 'alguém da equipe'}</b>. Marque os passos e tire as fotos por aqui.</div>}
              {!vist && (
                <div className="sv-card">
                  <h3>Enxoval para levar</h3>
                  <div className="sv-camas">{TIPOS_CAMA.filter(([k]) => camas[k]).map(([k, t]) => <div key={k}><b>{camas[k]}</b><span>{t}</span></div>)}</div>
                  {!Object.keys(camas).length && <p className="sv-meta">Camas não cadastradas no painel.</p>}
                  {camas.beliche > 0 && <p className="sv-meta">Cada beliche tem 2 camas de solteiro: {camas.beliche * 2} camas.</p>}
                </div>
              )}
              {!vist && (
                <div className="sv-card">
                  <button className="sv-kitbtn" aria-expanded={kitAberto} onClick={() => setKitAberto(v => !v)}>
                    <span>Conferir o kit de limpeza</span><span className="sv-meta">{okKit} de {kitTxt.length}</span><span className="sv-seta">{kitAberto ? '▲' : '▼'}</span>
                  </button>
                  {kitAberto && (
                    <>
                      <div className="sv-bar"><i style={{ width: `${(okKit / kitTxt.length) * 100}%` }} /></div>
                      <ul className="sv-kit">{kitTxt.map((t, i) => (
                        <li key={i}><button aria-pressed={!!kitOk[id + ':' + i]} onClick={() => marcarKit(i)}><span className="sv-ck" />{t}</button></li>
                      ))}</ul>
                      <p className="sv-meta">{okKit === kitTxt.length ? 'Kit completo. Pode começar.' : `Falta conferir ${kitTxt.length - okKit} item(ns).`}</p>
                    </>
                  )}
                </div>
              )}

              {['liberado', 'vistoria'].includes(x.status) ? (gestao
                ? <>
                  <div className="sv-card">{vist ? 'Vistoria marcada. A equipe pode começar.' : `Liberado para limpeza${x.liberado_em ? ' às ' + hm(x.liberado_em) : ''}. Aguardando a equipe começar.`}</div>
                  <div className="sv-card">
                    <h3>Iniciar pela gestão</h3>
                    <p className="sv-meta">Para quem da equipe não tem celular: escolha quem está fazendo e siga o passo a passo e as fotos por aqui.</p>
                    <label htmlFor="sv-quem" className="sv-l0">Quem está fazendo</label>
                    <select id="sv-quem" className="sv-sel" value={emNome} onChange={e => setEmNome(e.target.value)}>
                      <option value="">Escolha…</option>
                      {nomes.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                    <button className="sv-big" disabled={!emNome} onClick={() => salvar(id, { status: 'limpando', resp: emNome, inicio: new Date().toISOString(), fim: null }, `Iniciado em nome de ${emNome}`)}>
                      {emNome ? `Iniciar ${vist ? 'vistoria' : 'limpeza'} em nome de ${emNome}` : 'Iniciar em nome de…'}
                    </button>
                  </div>
                </>
                : <>
                  {vist && <div className="sv-card"><b>Só vistoria</b><p className="sv-meta">Este apartamento já está limpo. Confira se está tudo em ordem para o próximo hóspede. Se encontrar sujeira, faça a limpeza completa.</p></div>}
                  <button className="sv-big" onClick={() => salvar(id, { status: 'limpando', resp: quem.nome, inicio: new Date().toISOString(), fim: null })}>{vist ? 'Comecei a vistoria' : 'Comecei este apartamento'}</button>
                </>) : (
                <>
                  <h3 className="sv-h3">{vist ? 'Passo a passo da vistoria' : 'Passo a passo'}</h3>
                  <div className="sv-bar"><i style={{ width: `${(feitos / P.length) * 100}%` }} /></div>
                  <ol className="sv-passos">{P.map(([t, d, c, at], i) => (
                    <li key={i}>
                      <button aria-pressed={!!x.passos[i]} disabled={!ed} onClick={() => { const p = [...x.passos]; p[i] = p[i] ? 0 : 1; salvar(id, { passos: p }); }}>
                        <span className="sv-num" style={{ background: c }}>{i + 1}</span>
                        <span><span className="sv-t">{t}</span><span className="sv-d">{d}</span>{at && <span className="sv-at">⚠ {at}</span>}</span>
                      </button>
                      {podeFalar && <button className="sv-ouvir" onClick={() => falar(`Passo ${i + 1}. ${t}. ${d}${at ? '. Atenção: ' + at : ''}`)} aria-label={`Ouvir o passo ${i + 1}`}><Alto /></button>}
                    </li>
                  ))}</ol>
                  {ed && <AvisoRapido onde={`${a.nome} / ${resInfo(a.residencial).n}`} dia={dia} avisar={avisar} recarregar={ctx.recarregar} />}
                  {ed && vist && <button className="sv-big sv-l" onClick={() => salvar(id, { tipo: 'limpeza', passos: Array(ctx.P.limpeza.length).fill(0) }, 'Agora é limpeza completa')}>Encontrei sujeira: fazer limpeza completa</button>}

                  <h3 className="sv-h3">Fotos finais <span className="sv-opc">(opcional)</span></h3>
                  {!ed && nf === 0 ? <p className="sv-meta">Nenhuma foto enviada.</p> : <div className="sv-fotos">{FOTOS.map((f, i) => {
                    const c = x.fotos[i], url = c && links[c];
                    return (
                      <div key={i} className={'sv-foto' + (c ? ' sv-tem' : '') + (c && !ed ? ' sv-zoom' : '')}
                        {...(c && !ed ? { role: 'button', tabIndex: 0, 'aria-label': 'Ampliar foto ' + f, onClick: () => setVer(i), onKeyDown: e => { if (e.key === 'Enter') setVer(i); } } : {})}>
                        {url && <img src={url} alt={f} />}
                        <span>{enviando === i ? 'Enviando…' : c ? (ed ? '✓ ' : '🔍 ') + f : <>{ed ? 'Tocar para fotografar' : 'Sem foto'}<br />{f}</>}</span>
                        {ed && <input type="file" accept="image/*" capture="environment" aria-label={'Foto ' + f} disabled={enviando !== -1} onChange={e => { aoFoto(i, e.target.files[0]); e.target.value = ''; }} />}
                      </div>
                    );
                  })}</div>}

                  {ed && (() => {
                    const falta = P.length - feitos;
                    return <>
                      {/* as fotos ajudam a gestão, mas não impedem o envio: só os passos são obrigatórios */}
                      <button className="sv-big sv-g" disabled={falta > 0} onClick={() => salvar(id, { status: 'fotos', fim: new Date().toISOString() }, 'Enviado para a gestão')}>Enviar para aprovação</button>
                      {falta > 0 && <p className="sv-meta">Falta{falta > 1 ? 'm' : ''} {falta} passo{falta > 1 ? 's' : ''}.</p>}
                      {falta === 0 && nf < 4 && <p className="sv-meta">As fotos não são obrigatórias, mas ajudam a gestão a aprovar mais rápido.</p>}
                    </>;
                  })()}
                  {!gestao && x.status === 'fotos' && <div className="sv-card">Enviado. Aguarde a resposta da gestão.</div>}
                  {gestao && x.status === 'fotos' && (
                    <>
                      <button className="sv-big sv-g" onClick={() => salvar(id, { status: 'pronto' }, 'Apartamento liberado')}>Aprovado</button>
                      {ajNota ? <>
                        <label htmlFor="sv-nota">O que precisa ajustar?</label>
                        <textarea id="sv-nota" rows={3} maxLength={400} value={nota} onChange={e => setNota(e.target.value)} placeholder="Ex.: toalha do banheiro dobrada em três" />
                        <button className="sv-big sv-o" onClick={() => { if (!nota.trim()) { avisar('Escreva o que ajustar'); return; } salvar(id, { status: 'ajustar', nota: nota.trim() }, 'Ajuste enviado'); setAjNota(false); setNota(''); }}>Enviar ajuste</button>
                        <button className="sv-big sv-l" onClick={() => setAjNota(false)}>Cancelar</button>
                      </> : <button className="sv-big sv-o" onClick={() => setAjNota(true)}>Ajustar</button>}
                    </>
                  )}
                  {gestao && x.status === 'pronto' && <button className="sv-big sv-l" onClick={() => salvar(id, { status: 'ajustar', nota: 'Reaberto pela gestão' })}>Reabrir para ajuste</button>}
                </>
              )}
            </>
          )}

      {ver != null && fotosVer.length > 0 && (
        <Visualizador
          titulo={a.nome} fotos={fotosVer.map(i => ({ nome: FOTOS[i], url: links[x.fotos[i]] }))}
          inicio={Math.max(0, fotosVer.indexOf(ver))} fechar={() => setVer(null)}
          acoes={gestao && x.status === 'fotos' ? {
            aprovar: () => { setVer(null); salvar(id, { status: 'pronto' }, 'Apartamento liberado'); },
            ajustar: () => { setVer(null); setAjNota(true); setTimeout(() => document.getElementById('sv-nota')?.focus(), 80); },
          } : null}
        />
      )}
    </>
  );
}

// links assinados das fotos (bucket privado), pedidos em lote
function useLinks(caminhos) {
  const [links, setLinks] = useState({});
  const chave = (caminhos || []).filter(Boolean).join('|');
  useEffect(() => {
    const falta = chave ? chave.split('|').filter(c => !links[c]) : [];
    if (!falta.length) return;
    let vivo = true;
    linksFotos(falta).then(m => { if (vivo) setLinks(l => ({ ...l, ...m })); }).catch(e => console.warn('[servicos] links', e));
    return () => { vivo = false; };
  }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  return links;
}

/* ───────────── foto em tela cheia ───────────── */
function Visualizador({ titulo, fotos, inicio, fechar, acoes }) {
  const [k, setK] = useState(inicio);
  const [zoom, setZoom] = useState(false);
  const toque = useRef(null);
  const ir = useCallback((d) => { setK(v => Math.min(fotos.length - 1, Math.max(0, v + d))); setZoom(false); }, [fotos.length]);
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') fechar(); else if (e.key === 'ArrowLeft') ir(-1); else if (e.key === 'ArrowRight') ir(1); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [fechar, ir]);
  const f = fotos[k];
  return (
    <div className="sv-lb" role="dialog" aria-label="Foto ampliada"
      onTouchStart={e => { if (!zoom) toque.current = e.touches[0].clientX; }}
      onTouchEnd={e => { if (toque.current == null) return; const d = e.changedTouches[0].clientX - toque.current; toque.current = null; if (Math.abs(d) > 50) ir(d < 0 ? 1 : -1); }}>
      <div className="sv-lbtop"><span><b>{titulo}</b> · {f.nome} · {k + 1} de {fotos.length}</span><button className="sv-lbx" onClick={fechar} aria-label="Fechar">✕</button></div>
      <div className={'sv-lbimg' + (zoom ? ' sv-z' : '')} onClick={() => setZoom(z => !z)}>{f.url ? <img src={f.url} alt={f.nome} /> : <span>Carregando…</span>}</div>
      <div className="sv-lbnav">
        <button onClick={() => ir(-1)} disabled={k === 0} aria-label="Foto anterior" className="sv-seta2">←</button>
        <button onClick={() => setZoom(z => !z)}>{zoom ? 'Ver inteira' : 'Ampliar'}</button>
        <button onClick={() => ir(1)} disabled={k === fotos.length - 1} aria-label="Próxima foto" className="sv-seta2">→</button>
      </div>
      {acoes && <div className="sv-lbok"><button className="sv-big sv-g" onClick={acoes.aprovar}>Aprovado</button><button className="sv-big sv-o" onClick={acoes.ajustar}>Ajustar</button></div>}
    </div>
  );
}

/* ───────────── Avisos ───────────── */
function Avisos({ ctx }) {
  const { avisos, dia, avisar, recarregar, gestao, quem } = ctx;
  const equipe = useEquipeAtiva(gestao);
  const [passar, setPassar] = useState(null);   // id do aviso com a escolha de pessoa aberta
  const [apagar, setApagar] = useState(null);   // id do aviso à espera da confirmação de exclusão
  const excluir = async (v) => {
    try { await apagarAviso(v.id, v.foto); setApagar(null); recarregar({ avisos: true }); avisar('Aviso excluído'); }
    catch { avisar('Não foi possível excluir. Tente de novo.'); }
  };
  const logins = (equipe || []).map(p => p.login);
  const atribuir = async (v, p) => {
    try {
      await atribuirAviso(v.id, p?.login || null, p?.nome);
      setPassar(null); recarregar({ avisos: true });
      avisar(p ? `${p.nome} é responsável por este aviso` : 'Aviso sem responsável');
    } catch { avisar('Não foi possível salvar. Rodou o script 10 no Supabase?'); }
  };
  const [onde, setOnde] = useState('');
  const [oque, setOque] = useState('');
  const [foto, setFoto] = useState(null);      // { caminho }
  const [enviando, setEnviando] = useState(false);
  const [novo, setNovo] = useState(false);     // formulário aberto pelo botão +
  const links = useLinks([foto?.caminho, ...avisos.map(a => a.foto)]);
  const fechar = () => { setNovo(false); setOnde(''); setOque(''); setFoto(null); };

  const aoFoto = async (file) => {
    if (!file) return;
    setEnviando(true);
    try {
      const blob = await reduzirFoto(file);
      const caminho = await enviarFoto(`${dia}/aviso/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`, blob);
      setFoto({ caminho });
    } catch { avisar('A foto não foi enviada. Tente de novo.'); } finally { setEnviando(false); }
  };
  const enviar = async () => {
    if (!onde.trim() || !oque.trim()) { avisar('Preencha onde e o que'); return; }
    try {
      await novoAviso({ onde: onde.trim().slice(0, 80), oque: oque.trim().slice(0, 400), foto: foto?.caminho });
      fechar(); avisar('Aviso enviado'); recarregar({ avisos: true });
    } catch { avisar('Não foi possível enviar. Tente de novo.'); }
  };
  const quando = (t) => new Date(t).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <>
      <div className="sv-head">
        <h2>Avisos</h2>
        {!novo && <button className="sv-mais sv-ml" onClick={() => setNovo(true)} aria-label="Novo aviso" title="Novo aviso">+</button>}
      </div>
      {novo && <div className="sv-card">
        <div className="sv-head sv-head-card"><h3>Novo aviso</h3><button className="sv-sm sv-ml" onClick={fechar}>Cancelar</button></div>
        <label htmlFor="sv-onde">Onde</label>
        <input id="sv-onde" type="text" maxLength={80} value={onde} onChange={e => setOnde(e.target.value)} placeholder="Ex.: Apto 207 / PinheiraMar" />
        <label htmlFor="sv-oque">O que aconteceu</label>
        <div className="sv-rapidos sv-rapidos-p">{['Material acabando', 'Algo quebrou ou manchou', 'Achei objeto esquecido', 'Problema na lavanderia'].map(t => (
          <button key={t} className="sv-rapido" aria-pressed={oque === t} onClick={() => setOque(t)}>{t}</button>
        ))}</div>
        <textarea id="sv-oque" rows={3} maxLength={400} value={oque} onChange={e => setOque(e.target.value)} placeholder="Ex.: pia com vazamento" />
        <label>Foto (se puder)</label>
        <div className={'sv-foto sv-foto-larga' + (foto ? ' sv-tem' : '')}>
          {foto && links[foto.caminho] && <img src={links[foto.caminho]} alt="" />}
          <span>{enviando ? 'Enviando…' : foto ? '✓ Foto pronta' : 'Tocar para fotografar'}</span>
          <input type="file" accept="image/*" capture="environment" aria-label="Foto do aviso" disabled={enviando} onChange={e => { aoFoto(e.target.files[0]); e.target.value = ''; }} />
        </div>
        <button className="sv-big sv-r" onClick={enviar} disabled={enviando}>Enviar aviso</button>
        <p className="sv-meta">Avisar cedo é sempre melhor. Nenhum aviso é incomodar.</p>
      </div>}
      {avisos.length === 0 && !novo && <p className="sv-meta">Nenhum aviso ainda. Toque no + para avisar.</p>}
      {avisos.map(v => (
        <div key={v.id} className={'sv-card sv-aviso' + (v.resolvido ? ' sv-feito' : '')}>
          <b>{v.onde}</b><p>{v.oque}</p>
          {v.foto && links[v.foto] && <img src={links[v.foto]} alt="Foto do aviso" />}
          {v.foto && !links[v.foto] && <p className="sv-meta">Foto apagada (mais de {DIAS_FOTOS} dias).</p>}
          <p className="sv-meta">{v.por} · {quando(v.criado_em)}{v.resolvido ? ` · resolvido${v.resolvido_por ? ' por ' + v.resolvido_por : ''}` : ''}</p>
          {v.responsavel && (
            <p className="sv-resp">
              <i style={{ background: corDe(v.responsavel, logins.length ? logins : [v.responsavel]) }}>{iniciais(v.responsavel_nome || v.responsavel)}</i>
              {!gestao && v.responsavel === quem.login ? <b>Para você resolver</b> : <span>Responsável: <b>{v.responsavel_nome || v.responsavel}</b></span>}
            </p>
          )}
          {!v.resolvido && (
            <div className="sv-ed-acoes">
              <button className="sv-sm" onClick={() => resolverAviso(v.id).then(() => recarregar({ avisos: true })).catch(() => avisar('Não foi possível salvar'))}>Marcar como resolvido</button>
              {gestao && <button className="sv-sm sv-passar" aria-expanded={passar === v.id} onClick={() => setPassar(x => (x === v.id ? null : v.id))}>
                <IcPessoa /> {v.responsavel ? 'Trocar responsável' : 'Passar para alguém'}
              </button>}
            </div>
          )}
          {v.resolvido && (gestao || v.resolvido_por === quem.nome || v.responsavel === quem.login) && (
            <button className="sv-sm sv-reabrir" onClick={() => reabrirAviso(v.id).then(() => { recarregar({ avisos: true }); avisar('Aviso reaberto'); }).catch(() => avisar('Não foi possível reabrir. Tente de novo.'))}>
              ↺ Reabrir aviso
            </button>
          )}
          {gestao && (apagar === v.id ? (
            <div className="sv-apagar">
              <span>Excluir este aviso de vez? Não dá para desfazer.</span>
              <div className="sv-ed-acoes">
                <button className="sv-sm sv-rm-forte" onClick={() => excluir(v)}>Sim, excluir</button>
                <button className="sv-sm" onClick={() => setApagar(null)}>Não</button>
              </div>
            </div>
          ) : (
            <button className="sv-link sv-excluir" onClick={() => { setApagar(v.id); setPassar(null); }}>Excluir aviso</button>
          ))}
          {gestao && passar === v.id && (
            <div className="sv-para-op sv-passar-op" role="group" aria-label="Quem vai resolver">
              {(equipe || []).map(p => (
                <button key={p.login} className="sv-pchip" aria-pressed={v.responsavel === p.login} onClick={() => atribuir(v, p)}
                  style={v.responsavel === p.login ? { background: corDe(p.login, logins), borderColor: corDe(p.login, logins), color: '#fff' } : undefined}>
                  <i style={{ background: corDe(p.login, logins) }}>{iniciais(p.nome)}</i>{p.nome}
                </button>
              ))}
              {v.responsavel && <button className="sv-pchip" onClick={() => atribuir(v, null)}>Ninguém</button>}
              {equipe === null && <span className="sv-meta">Carregando a equipe…</span>}
              {equipe && !equipe.length && <span className="sv-meta">Nenhuma pessoa ativa na equipe.</span>}
            </div>
          )}
        </div>
      ))}
    </>
  );
}

/* ───────────── Planejar (gestão) ───────────── */
function Planejar({ ctx }) {
  const { aptos, est, salvar, dia, config, avisar, reservas } = ctx;
  const recadoHoje = config.recado && config.recado.dia === dia ? config.recado.texto : '';
  const [recado, setRecado] = useState(recadoHoje);
  const lista = [...aptos].sort((a, b) => (a.residencial > b.residencial ? 1 : a.residencial < b.residencial ? -1 : 0) || a.ordem - b.ordem);

  const novo = (tipo, status) => ({ ...vazio(tipo, ctx.P), status, resp: null, nota: null, inicio: null, fim: null, liberado_em: null });
  const togSaida = (id) => {
    const x = est(id);
    if (x.status !== 'livre' && x.tipo === 'limpeza') salvar(id, { status: 'livre' });
    else { const { checkin, ...campos } = novo('limpeza', 'sujo'); void checkin; salvar(id, campos); }
  };
  const togVistoria = (id) => {
    const x = est(id);
    if (x.status !== 'livre' && x.tipo === 'vistoria') salvar(id, { status: 'livre', tipo: 'limpeza', passos: Array(ctx.P.limpeza.length).fill(0) });
    else { const { checkin, ...campos } = novo('vistoria', 'vistoria'); void checkin; salvar(id, campos); }
  };
  const togCheckin = (id) => salvar(id, { checkin: !est(id).checkin });

  let grupo = '';
  return (
    <>
      <h2>Planejar o dia</h2>
      <div className="sv-card">
        <label htmlFor="sv-recado" className="sv-l0">Recado para a equipe (só hoje)</label>
        <textarea id="sv-recado" rows={2} maxLength={200} value={recado} onChange={e => setRecado(e.target.value)} placeholder="Ex.: Prioridade hoje: 207 e 315, hóspedes chegam cedo" />
        <button className="sv-sm" onClick={() => gravarConfig('recado', { texto: recado.trim(), dia }).then(() => avisar('Recado salvo')).catch(() => avisar('Não foi possível salvar'))}>Salvar recado</button>
      </div>
      <p className="sv-meta"><b>Saída:</b> hóspede sai hoje, limpeza completa (as saídas das reservas já vêm marcadas). <b>Vistoria:</b> apartamento já limpo, só conferir antes de uma entrada. <b>Entrada:</b> hóspede chega às 14h.</p>
      {lista.map(a => {
        const x = est(a.id), rv = reservas[a.id] || {};
        const sugere = x.status === 'livre' && x.checkin;
        const cab = a.residencial !== grupo ? (grupo = a.residencial, <div className="sv-grp"><Simbolo id={a.residencial} tam={22} /><span>{resInfo(a.residencial).n}</span></div>) : null;
        return (
          <React.Fragment key={a.id}>{cab}
            <div className="sv-plan">
              <span><b>{a.nome}</b><span className="sv-meta sv-bloco">{a.piso}{rv.saida ? ' · saída na reserva' : ''}{sugere ? ' · sugestão: vistoria' : ''}</span></span>
              <button className="sv-tg" aria-pressed={x.status !== 'livre' && x.tipo === 'limpeza'} onClick={() => togSaida(a.id)}>Saída</button>
              <button className="sv-tg sv-vi" aria-pressed={x.status !== 'livre' && x.tipo === 'vistoria'} onClick={() => togVistoria(a.id)}>Vistoria</button>
              <button className="sv-tg sv-ci2" aria-pressed={!!x.checkin} onClick={() => togCheckin(a.id)}>Entrada</button>
            </div>
          </React.Fragment>
        );
      })}
      <p className="sv-meta">As fotos são apagadas sozinhas depois de {DIAS_FOTOS} dias.</p>
    </>
  );
}

/* ───────────── Equipe (gestão) ───────────── */
const ERROS_EQUIPE = {
  nome_invalido: 'Escreva o nome da pessoa.', pin_invalido: 'O PIN tem de ter 6 números.',
  login_existe: 'Já existe alguém com este nome de acesso. Use outro nome (ex.: maria.s).',
  senha_recusada: 'O Supabase recusou este PIN. Tente outros 6 números.',
  sem_service_role: 'Falta a chave de serviço do Supabase na Vercel (SUPABASE_SERVICE_ROLE_KEY).',
  nao_autorizado: 'Entre com o login do painel para gerir a equipe.',
  nao_encontrado: 'Esta pessoa já não existe. Atualize a página.',
  configuracao_pendente: 'Falta configurar o Supabase.',
};
const erroEquipe = (r) => ERROS_EQUIPE[r?.erro] || 'Sem conexão. Tente de novo.';

// tira um login das tarefas do Seu dia (as que eram só dele/dela passam para todos)
// e, se vier `nome`, só atualiza o nome mostrado. Devolve true se mudou alguma coisa.
async function ajustarTarefasDe(config, login, nome) {
  const t = config.tarefas || {};
  const g = t.grupos;
  if (nome != null) {
    if (!t.pessoas || !(login in t.pessoas)) return false;
    await gravarConfig('tarefas', { ...t, pessoas: { ...t.pessoas, [login]: nome } });
    return true;
  }
  const tem = Array.isArray(g) && g.some(x => (x.itens || []).some(y => Array.isArray(y?.para) && y.para.includes(login)));
  if (!tem) return false;
  const grupos = g.map(x => ({ ...x, itens: (x.itens || []).map(y => { if (!Array.isArray(y?.para)) return y; const para = y.para.filter(l => l !== login); return para.length ? { ...y, para } : y.t; }) }));
  const pessoas = { ...(t.pessoas || {}) }; delete pessoas[login];
  await gravarConfig('tarefas', { ...t, grupos, pessoas });
  return true;
}

function Equipe({ avisar, config, avisos, recarregar }) {
  const [pessoas, setPessoas] = useState(null);
  const [erro, setErro] = useState('');
  const [nome, setNome] = useState('');
  const [pin, setPin] = useState('');
  const [criada, setCriada] = useState(null);
  const [trocar, setTrocar] = useState(null);   // userId
  const [novoPin, setNovoPin] = useState('');
  const [renomear, setRenomear] = useState(null);   // userId
  const [novoNome, setNovoNome] = useState('');
  const [apagar, setApagar] = useState(null);       // userId à espera da confirmação
  const [ocupado, setOcupado] = useState(false);

  const chamar = useCallback(async (corpo, ok) => {
    setOcupado(true);
    const r = await equipeAPI(corpo);
    setOcupado(false);
    if (r.ok) { setPessoas(r.pessoas); setErro(''); if (ok) ok(r); } else setErro(erroEquipe(r));
    return r;
  }, []);
  useEffect(() => { chamar({ acao: 'listar' }); }, [chamar]);

  const login = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9._-]/g, '');
  const quando = (t) => (t ? new Date(t).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'nunca entrou');
  const tvUrl = `${window.location.origin}/?servicos=tv`;

  return (
    <>
      <h2>Equipe</h2>
      <p className="sv-meta">Quem entra no app com nome e PIN. Desativar corta o acesso na hora e dá para ativar de novo quando a pessoa voltar. Excluir apaga o acesso de vez (o histórico das limpezas fica). Corrigir o nome não muda o nome de acesso.</p>
      {erro && <p className="sv-alerta" role="alert">{erro}</p>}
      {pessoas === null && !erro && <p className="sv-meta">Carregando…</p>}
      {(pessoas || []).map(p => (
        <div key={p.userId} className={'sv-card sv-pessoa' + (p.ativo ? '' : ' sv-inativa')}>
          <div className="sv-pessoa-top">
            <span><b>{p.nome}</b><span className="sv-meta sv-bloco">Acesso: {p.login} · último acesso {quando(p.ultimoAcesso)}</span></span>
            <button className={'sv-tg' + (p.ativo ? ' sv-ok' : '')} disabled={ocupado} aria-pressed={p.ativo}
              onClick={() => chamar({ acao: 'ativo', userId: p.userId, ativo: !p.ativo }, async () => {
                if (!p.ativo) { avisar(`Acesso de ${p.nome} ativado`); return; }
                // as tarefas que eram só desta pessoa passam a ser de todos
                let mudou = false;
                try { mudou = await ajustarTarefasDe(config, p.login); } catch { /* fica para a gestão rever no editor */ }
                avisar(mudou ? `Acesso de ${p.nome} desativado. As tarefas que eram só desta pessoa passaram para todos.` : `Acesso de ${p.nome} desativado`);
              })}>
              {p.ativo ? 'Ativa' : 'Desativada'}
            </button>
          </div>
          {trocar === p.userId ? (
            <div className="sv-pinlinha">
              <input type="text" inputMode="numeric" maxLength={6} value={novoPin} onChange={e => setNovoPin(e.target.value.replace(/\D/g, ''))} placeholder="Novo PIN (6 números)" aria-label={'Novo PIN de ' + p.nome} />
              <button className="sv-sm" disabled={ocupado} onClick={() => chamar({ acao: 'pin', userId: p.userId, pin: novoPin }, () => { avisar('PIN trocado'); setTrocar(null); setNovoPin(''); })}>Salvar</button>
              <button className="sv-sm" onClick={() => { setTrocar(null); setNovoPin(''); }}>Cancelar</button>
            </div>
          ) : renomear === p.userId ? (
            <div className="sv-pinlinha">
              <input type="text" maxLength={40} value={novoNome} onChange={e => setNovoNome(e.target.value)} placeholder="Nome" aria-label={'Novo nome de ' + p.nome} autoFocus />
              <button className="sv-sm" disabled={ocupado || !novoNome.trim() || novoNome.trim() === p.nome} onClick={() => {
                const nome = novoNome.trim().replace(/\s+/g, ' ');
                chamar({ acao: 'nome', userId: p.userId, nome }, async () => {
                  setRenomear(null); setNovoNome('');
                  // o nome também aparece nas tarefas e nos avisos passados a esta pessoa
                  try { await ajustarTarefasDe(config, p.login, nome); } catch { /* ignora */ }
                  const deles = (avisos || []).filter(v => !v.resolvido && v.responsavel === p.login);
                  await Promise.all(deles.map(v => atribuirAviso(v.id, p.login, nome).catch(() => {})));
                  if (deles.length) recarregar({ avisos: true });
                  avisar(`Nome corrigido para ${nome}`);
                });
              }}>Salvar</button>
              <button className="sv-sm" onClick={() => { setRenomear(null); setNovoNome(''); }}>Cancelar</button>
            </div>
          ) : apagar === p.userId ? (
            <div className="sv-apagar">
              <span>Excluir o acesso de {p.nome} de vez? A pessoa deixa de entrar no app e some desta lista. O histórico das limpezas fica. Não dá para desfazer.</span>
              <div className="sv-ed-acoes">
                <button className="sv-sm sv-rm-forte" disabled={ocupado} onClick={() => chamar({ acao: 'excluir', userId: p.userId }, async () => {
                  setApagar(null);
                  // tarefas e avisos que eram desta pessoa passam para todos / ninguém
                  let mudou = false;
                  try { mudou = await ajustarTarefasDe(config, p.login); } catch { /* ignora */ }
                  const deles = (avisos || []).filter(v => !v.resolvido && v.responsavel === p.login);
                  await Promise.all(deles.map(v => atribuirAviso(v.id, null).catch(() => {})));
                  if (deles.length) recarregar({ avisos: true });
                  avisar(`Acesso de ${p.nome} excluído.` + (mudou || deles.length ? ' As tarefas e avisos dela/dele voltaram para todos.' : ''));
                })}>Sim, excluir</button>
                <button className="sv-sm" onClick={() => setApagar(null)}>Não</button>
              </div>
            </div>
          ) : (
            <div className="sv-ed-acoes sv-pessoa-acoes">
              <button className="sv-sm" onClick={() => { setTrocar(p.userId); setNovoPin(''); setRenomear(null); setApagar(null); }}>Trocar PIN</button>
              <button className="sv-sm" onClick={() => { setRenomear(p.userId); setNovoNome(p.nome); setTrocar(null); setApagar(null); }}>Corrigir nome</button>
              <button className="sv-link sv-excluir sv-ml" onClick={() => { setApagar(p.userId); setTrocar(null); setRenomear(null); }}>Excluir acesso</button>
            </div>
          )}
        </div>
      ))}

      <div className="sv-card">
        <h3>Adicionar pessoa</h3>
        <label htmlFor="sv-novo-nome" className="sv-l0">Nome</label>
        <input id="sv-novo-nome" type="text" maxLength={40} value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex.: Maria" />
        {login(nome) && <p className="sv-meta">Nome de acesso: <b>{login(nome)}</b></p>}
        <label htmlFor="sv-novo-pin">PIN (6 números)</label>
        <input id="sv-novo-pin" type="text" inputMode="numeric" maxLength={6} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="Ex.: 482913" />
        <button className="sv-big" disabled={ocupado} onClick={() => chamar({ acao: 'criar', nome, pin }, (r) => { setCriada({ nome: nome.trim(), login: r.login, pin }); setNome(''); setPin(''); avisar('Pessoa adicionada'); })}>Adicionar</button>
        {criada && <div className="sv-nota sv-nota-ok">Pronto. Passe para {criada.nome}: nome de acesso <b>{criada.login}</b> e PIN <b>{criada.pin}</b>.</div>}
      </div>

      <div className="sv-card">
        <h3>Painel para TV</h3>
        <p className="sv-meta">Abra este endereço no navegador da TV (ou num computador ligado a ela) e entre uma vez com uma conta da equipe. A tela atualiza sozinha e não apaga.</p>
        <p className="sv-tvurl">{tvUrl}</p>
        <a className="sv-big sv-l sv-a" href="/?servicos=tv">Abrir o painel da TV aqui</a>
      </div>
    </>
  );
}

/* ───────────── Painel de TV (?servicos=tv) ───────────── */
const ORDEM_TV = { limpando: 0, ajustar: 0, liberado: 1, vistoria: 1, sujo: 2, fotos: 3 };

function PainelTV({ ctx, erroRede }) {
  const { aptos, est, config, dia, amanha, gestao } = ctx;
  const [editar, setEditar] = useState(null);   // gestão: apartamento aberto para mudar estado/responsável
  const equipe = useEquipeAtiva(gestao);
  const [agora, setAgora] = useState(() => new Date());
  const [cheia, setCheia] = useState(false);
  // botões "Tela cheia" e "Sair": só aparecem ao mexer o rato ou tocar na tela
  const [botoes, setBotoes] = useState(true);
  const tBotoes = useRef(null);
  const mostrarBotoes = useCallback(() => {
    setBotoes(true); clearTimeout(tBotoes.current);
    tBotoes.current = setTimeout(() => setBotoes(false), 5000);
  }, []);
  useEffect(() => { mostrarBotoes(); return () => clearTimeout(tBotoes.current); }, [mostrarBotoes]);

  useEffect(() => { const t = setInterval(() => setAgora(new Date()), 15000); return () => clearInterval(t); }, []);
  // manter a tela acesa (onde o navegador permite)
  useEffect(() => {
    let trava = null;
    const pedir = async () => { try { trava = await navigator.wakeLock?.request('screen'); } catch { /* sem suporte */ } };
    const aoVoltar = () => { if (document.visibilityState === 'visible') pedir(); };
    pedir();
    document.addEventListener('visibilitychange', aoVoltar);
    const fs = () => setCheia(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', fs);
    return () => { document.removeEventListener('visibilitychange', aoVoltar); document.removeEventListener('fullscreenchange', fs); trava?.release?.().catch?.(() => {}); };
  }, []);

  const lista = aptos.map(a => ({ ...a, x: est(a.id) }));
  const n = (...s) => lista.filter(a => s.includes(a.x.status)).length;
  const residenciais = [...new Set(aptos.map(a => a.residencial))];
  const recado = config.recado && config.recado.dia === dia ? config.recado.texto : '';
  const data0 = agora.toLocaleDateString('pt-BR', { timeZone: FUSO, weekday: 'long', day: 'numeric', month: 'long' });
  const data = data0.charAt(0).toUpperCase() + data0.slice(1);
  // fila de cada residencial: só o que tem limpeza ou vistoria hoje.
  // Primeiro os que recebem hóspedes hoje (saída e entrada no mesmo dia), depois os outros;
  // dentro de cada grupo: o que está em andamento, o que já pode começar, o que espera a saída.
  // Os prontos vão para o fim, apagados.
  const numero = (a) => { const m = String(a.nome || '').match(/\d+/); return m ? Number(m[0]) : 0; };
  const fila = (r) => lista.filter(a => a.residencial === r && a.x.status !== 'livre').sort((a, b) =>
    (a.x.status === 'pronto') - (b.x.status === 'pronto')
    || (b.x.checkin ? 1 : 0) - (a.x.checkin ? 1 : 0)
    || (ORDEM_TV[a.x.status] ?? 9) - (ORDEM_TV[b.x.status] ?? 9)
    || numero(b) - numero(a) || a.ordem - b.ordem);
  // amanhã: só os que terão saída (precisam de limpeza); prioridade se também chegam hóspedes
  const filaAmanha = (r) => aptos.filter(a => a.residencial === r && amanha[a.id]?.saida)
    .map(a => ({ ...a, prio: !!amanha[a.id]?.checkin }))
    .sort((a, b) => (b.prio - a.prio) || numero(b) - numero(a) || a.ordem - b.ordem);

  return (
    <div className="tv" onMouseMove={mostrarBotoes} onTouchStart={mostrarBotoes}>
      <header className="tv-top">
        <div className="sv-logo"><Ondas /></div>
        <div className="tv-tit"><h1>Serviços de hoje</h1><span>{data}</span></div>
        <div className="tv-counts">
          {[['sujo', ['sujo'], 'Esperando saída'], ['liberado', ['liberado', 'vistoria'], 'Pode começar'], ['limpando', ['limpando', 'ajustar'], 'Fazendo'], ['fotos', ['fotos'], 'Para aprovar'], ['pronto', ['pronto'], 'Prontos']]
            .map(([k, s, t]) => <div key={k} style={{ background: ST[k].c }}><b>{n(...s)}</b><span>{t}</span></div>)}
        </div>
        <div className="tv-hora">{agora.toLocaleTimeString('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })}</div>
      </header>
      {(() => {
        const f = faixaAgora(lerDia(config), agora.toLocaleTimeString('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
        if (!recado && !erroRede && !f) return null;
        return (
          <div className={'tv-recado' + (erroRede ? ' tv-erro' : '')}>
            {erroRede ? 'Sem conexão com os dados — pode estar desatualizado.' : <>
              {f && <span className="tv-agora"><b>Agora ({hh(f.inicio)}–{hh(f.fim)}):</b> {fraseDe(f)}</span>}
              {recado && <span><b>Recado da gestão:</b> {recado}</span>}
            </>}
          </div>
        );
      })()}

      <main className="tv-main" style={{ gridTemplateColumns: `repeat(${Math.max(residenciais.length, 1)}, minmax(0,1fr))` }}>
        {residenciais.map(r => {
          const lst = fila(r);
          let pos = 0;
          return (
            <section key={r} className="tv-res">
              <h2><Simbolo id={r} tam={34} /><span>{resInfo(r).n}</span></h2>
              {lst.length ? (
                <div className="tv-grid">
                  {lst.map(a => {
                    const x = a.x, P = passosDe(x, ctx.P), feitos = x.passos.filter(Boolean).length, cor = ST[x.status].c;
                    const pronto = x.status === 'pronto';
                    if (!pronto) pos += 1;
                    return (
                      <div key={a.id} className={'tv-apt' + (pronto ? ' tv-ok' : '') + (gestao ? ' tv-apt-ed' : '')} style={{ borderColor: cor, background: pronto ? undefined : cor + '26' }}
                        {...(gestao ? { role: 'button', tabIndex: 0, title: 'Mudar estado ou responsável', onClick: () => setEditar(a.id), onKeyDown: e => { if (e.key === 'Enter') setEditar(a.id); } } : {})}>
                        <div className="tv-apt-top">
                          <span className="tv-pos" style={{ background: pronto ? ST.pronto.c : cor }}>{pronto ? '✓' : pos}</span>
                          <b>{a.nome}</b>
                        </div>
                        <div className="tv-piso"><span>{a.piso}</span>{x.checkin && !pronto && <span className="tv-prio">Prioridade</span>}</div>
                        <div className="tv-st" style={{ color: cor }}>{stTexto(x)}</div>
                        {x.status === 'limpando' && <div className="tv-bar"><i style={{ width: `${(feitos / P.length) * 100}%`, background: cor }} /></div>}
                        <div className="tv-info">
                          {x.status === 'limpando' ? `${feitos}/${P.length} · ${x.resp || ''}` : pronto && x.fim ? `Pronto ${hm(x.fim)}${x.resp ? ' · ' + x.resp : ''}` : x.status === 'liberado' && x.liberado_em ? `Saiu ${hm(x.liberado_em)}` : x.resp || ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : <p className="tv-vazio">Nada para limpar hoje.</p>}
            </section>
          );
        })}
      </main>

      {gestao && editar && <TvEditar ctx={ctx} a={aptos.find(a => a.id === editar)} equipe={equipe} fechar={() => setEditar(null)} />}

      <footer className="tv-amanha" style={{ gridTemplateColumns: `repeat(${Math.max(residenciais.length, 1)}, minmax(0,1fr))` }}>
        {residenciais.map(r => {
          const am = filaAmanha(r);
          return (
            <section key={r} className="tv-am-col">
              <h3>Amanhã <Simbolo id={r} tam={20} /></h3>
              {am.length ? (
                <div className="tv-amgrid">
                  {am.map((a, i) => (
                    <div key={a.id} className={'tv-am' + (a.prio ? ' tv-am-p' : '')}>
                      <span className="tv-am-n">{i + 1}</span><b>{a.nome}</b>
                      {a.prio && <span className="tv-prio">Prioridade</span>}
                    </div>
                  ))}
                </div>
              ) : <p className="tv-vazio">Nada previsto.</p>}
            </section>
          );
        })}
      </footer>

      <div className={'tv-rodape' + (botoes ? ' tv-ver' : '')}>
        {!cheia && <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}>Tela cheia</button>}
        <a href="/?servicos">Sair do modo TV</a>
      </div>
    </div>
  );
}

// gestão, no painel da TV: toca no apartamento, escolhe quem está fazendo e o estado.
// Serve para quando a equipe ainda não usa o app no celular.
const ESTADOS_TV = [
  ['sujo', 'Esperando saída'],
  ['liberado', 'Pode começar'],
  ['limpando', 'Em limpeza'],
  ['fotos', 'Para aprovar'],
  ['pronto', 'Pronto'],
];
function TvEditar({ ctx, a, equipe, fechar }) {
  const { est, salvar } = ctx;
  const x = a ? est(a.id) : null;
  const [resp, setResp] = useState(x?.resp || '');
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') fechar(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [fechar]);
  if (!a || !x) return null;
  const agoraISO = () => new Date().toISOString();
  const vist = x.tipo === 'vistoria';
  const atual = x.status === 'vistoria' ? 'liberado' : x.status === 'ajustar' ? 'limpando' : x.status;
  const mudar = (k) => {
    if (k === 'limpando' && !resp) return;
    const r = resp || null;
    const campos = {
      sujo: { status: 'sujo', liberado_em: null, resp: r, inicio: null, fim: null },
      liberado: { status: vist ? 'vistoria' : 'liberado', liberado_em: x.liberado_em || agoraISO(), resp: r, inicio: null, fim: null },
      limpando: { status: 'limpando', resp: r, inicio: x.inicio || agoraISO(), fim: null },
      fotos: { status: 'fotos', resp: r, inicio: x.inicio || agoraISO(), fim: agoraISO() },
      pronto: { status: 'pronto', resp: r, inicio: x.inicio || agoraISO(), fim: x.fim || agoraISO() },
    }[k];
    salvar(a.id, campos, `${a.nome}: ${ESTADOS_TV.find(e => e[0] === k)[1]}${r ? ' · ' + r : ''}`);
    fechar();
  };
  const trocarPessoa = (nome) => {
    setResp(nome);
    // se já está em andamento, a troca de pessoa grava logo
    if (['limpando', 'ajustar', 'fotos', 'pronto'].includes(x.status)) salvar(a.id, { resp: nome || null }, nome ? `${a.nome}: ${nome}` : `${a.nome}: sem responsável`);
  };
  return (
    <div className="tv-modal" role="dialog" aria-modal="true" aria-label={`Mudar ${a.nome}`} onClick={fechar}>
      <div className="tv-modal-c" onClick={e => e.stopPropagation()}>
        <div className="tv-modal-top">
          <Simbolo id={a.residencial} tam={40} />
          <div><h2>{a.nome}</h2><span>{resInfo(a.residencial).n} · {a.piso}{vist ? ' · vistoria' : ''}{x.checkin ? ' · hóspede chega hoje' : ''}</span></div>
          <button className="tv-modal-x" onClick={fechar} aria-label="Fechar">✕</button>
        </div>
        <h3>1. Quem está fazendo?</h3>
        <div className="tv-modal-pessoas">
          {equipe === null && <span className="tv-vazio">Carregando a equipe…</span>}
          {(equipe || []).map(p => (
            <button key={p.login} aria-pressed={resp === p.nome} onClick={() => trocarPessoa(resp === p.nome ? '' : p.nome)}>{p.nome}</button>
          ))}
        </div>
        <h3>2. Como está?</h3>
        <div className="tv-modal-estados">
          {ESTADOS_TV.map(([k, t]) => {
            const c = ST[k].c, sel = atual === k, bloq = k === 'limpando' && !resp;
            return (
              <button key={k} aria-pressed={sel} disabled={bloq} onClick={() => mudar(k)} style={{ borderColor: c, background: sel ? c : 'transparent', color: sel ? '#fff' : c }}>
                {k === 'limpando' && vist ? 'Em vistoria' : t}
                {bloq && <small>escolha a pessoa</small>}
              </button>
            );
          })}
        </div>
        <p className="tv-modal-dica">Toque no estado para gravar. Muda na hora na TV e no celular de todos.</p>
      </div>
    </div>
  );
}

/* ───────────── Guia (todos leem; a gestão edita) ───────────── */
const COR_PALAVRA = { vermelho: '#d1301b', azul: '#2f6fd6', verde: '#1f8a4c', amarelo: '#a87b00', roxo: '#7a4fd0', laranja: '#c77700', cinza: '#5b6b7a', preto: '#14212e', rosa: '#c2185b', branco: '#8a97a5' };
const corDaLinha = (t) => COR_PALAVRA[String(t).trim().split(/[\s·:,-]/)[0].toLowerCase()] || null;

function Topico({ t }) {
  const coloridas = t.linhas.length > 1 && t.linhas.every(corDaLinha);
  return (
    <div className="sv-card"><h3>{t.titulo}</h3>
      {coloridas ? <div className="sv-cores">{t.linhas.map((l, i) => <div key={i} style={{ background: corDaLinha(l) }}>{l}</div>)}</div>
        : t.linhas.length > 1 ? <ul className="sv-regras">{t.linhas.map((l, i) => <li key={i}>{l}</li>)}</ul>
          : <p className="sv-p0">{t.linhas[0]}</p>}
    </div>
  );
}

function ListaPassos({ titulo, P }) {
  return (
    <div className="sv-card"><h3>{titulo}</h3>
      <ol className="sv-ordem">{P.map(([t, d, c, at], i) => (
        <li key={i}><span className="sv-num sv-num-p" style={{ background: c }}>{i + 1}</span><span><b>{t}</b>{d && <span className="sv-d">{d}</span>}{at && <span className="sv-at">⚠ {at}</span>}</span></li>
      ))}</ol>
    </div>
  );
}

function VelocidadeVoz() {
  const [vel, setVel] = useState(lerVelocidade);
  if (!podeFalar) return null;
  const escolher = (v) => {
    setVel(v);
    try { localStorage.setItem(VEL_CHAVE, String(v)); } catch { /* sem armazenamento */ }
    falar('Assim vou ler os passos.');
  };
  return (
    <div className="sv-card">
      <h3>Velocidade da voz</h3>
      <div className="sv-chips sv-vel" role="group" aria-label="Velocidade da voz">
        {VELOCIDADES.map(([n, v]) => <button key={v} className="sv-chip" aria-pressed={vel === v} onClick={() => escolher(v)}>{n}</button>)}
      </div>
      <p className="sv-meta">Toque para ouvir. Vale só para este celular.</p>
    </div>
  );
}

function Guia({ ctx }) {
  const { gestao, config, P } = ctx;
  const [editar, setEditar] = useState(false);
  const guia = lerGuia(config.guia), kit = lerKit(config.kit);
  if (editar && gestao) return <EditorGuia ctx={ctx} fechar={() => setEditar(false)} />;
  return (
    <>
      <div className="sv-head"><h2>Guia rápido</h2>{gestao && <button className="sv-sm sv-ml" onClick={() => setEditar(true)}>Editar o guia</button>}</div>
      <VelocidadeVoz />
      <ListaPassos titulo="Passo a passo" P={P.limpeza} />
      <ListaPassos titulo="Passo a passo da vistoria" P={P.vistoria} />
      <div className="sv-card"><h3>Kit de limpeza</h3><ul className="sv-regras">{kit.map((k, i) => <li key={i}>{k}</li>)}</ul></div>
      {guia.map((t, i) => <Topico key={i} t={t} />)}
    </>
  );
}

// editor de uma lista de passos (título, descrição, cor; subir, descer, remover)
function EditorPassos({ titulo, inicial, padrao, salvar }) {
  const para = (P) => P.map(([t, d, c, at]) => ({ titulo: t, texto: d, cor: c, atencao: at || '' }));
  const [itens, setItens] = useState(() => para(inicial));
  const muda = (i, campo, v) => setItens(l => l.map((x, k) => (k === i ? { ...x, [campo]: v } : x)));
  const move = (i, d) => setItens(l => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  return (
    <div className="sv-card">
      <h3>{titulo}</h3>
      {itens.map((x, i) => (
        <div key={i} className="sv-ed">
          <div className="sv-ed-top">
            <span className="sv-num sv-num-p" style={{ background: x.cor }}>{i + 1}</span>
            <input type="text" maxLength={60} value={x.titulo} onChange={e => muda(i, 'titulo', e.target.value)} aria-label={`Título do passo ${i + 1}`} placeholder="Título do passo" />
          </div>
          <textarea rows={2} maxLength={200} value={x.texto} onChange={e => muda(i, 'texto', e.target.value)} aria-label={`Descrição do passo ${i + 1}`} placeholder="Descrição (o que fazer)" />
          <input type="text" maxLength={120} value={x.atencao} onChange={e => muda(i, 'atencao', e.target.value)} aria-label={`Atenção do passo ${i + 1}`} placeholder="⚠ Atenção (opcional): o cuidado mais importante" />
          <div className="sv-ed-acoes">
            <select value={x.cor} onChange={e => muda(i, 'cor', e.target.value)} aria-label={`Cor do passo ${i + 1}`}>
              {CORES_PASSO.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </select>
            <button className="sv-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">↑</button>
            <button className="sv-sm" onClick={() => move(i, 1)} disabled={i === itens.length - 1} aria-label="Descer">↓</button>
            <button className="sv-sm sv-rm" onClick={() => setItens(l => l.filter((_, k) => k !== i))} disabled={itens.length <= 1}>Remover</button>
          </div>
        </div>
      ))}
      <button className="sv-sm" onClick={() => setItens(l => [...l, { titulo: '', texto: '', cor: '#5b6b7a', atencao: '' }])} disabled={itens.length >= 20}>+ Adicionar passo</button>
      <div className="sv-ed-salvar">
        <button className="sv-big" onClick={() => salvar({ itens: itens.filter(x => x.titulo.trim()).map(x => ({ titulo: x.titulo.trim(), texto: x.texto.trim(), cor: x.cor, atencao: x.atencao.trim() })) })}>Salvar {titulo.toLowerCase()}</button>
        <button className="sv-link" onClick={() => setItens(para(padrao))}>Voltar ao padrão</button>
      </div>
    </div>
  );
}

function EditorGuia({ ctx, fechar }) {
  const { config, P, avisar } = ctx;
  const [kit, setKit] = useState(() => lerKit(config.kit).join('\n'));
  const [topicos, setTopicos] = useState(() => lerGuia(config.guia).map(t => ({ titulo: t.titulo, texto: t.linhas.join('\n') })));
  const gravar = (chave, valor, msg) => gravarConfig(chave, valor).then(() => avisar(msg)).catch(() => avisar('Não foi possível salvar. Rodou os scripts 08 e 09 no Supabase?'));
  const mudaT = (i, campo, v) => setTopicos(l => l.map((x, k) => (k === i ? { ...x, [campo]: v } : x)));
  const moveT = (i, d) => setTopicos(l => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });

  return (
    <>
      <div className="sv-head"><h2>Editar o guia</h2><button className="sv-sm sv-ml" onClick={fechar}>Concluir</button></div>
      <p className="sv-meta">O que salvar aqui aparece na hora para toda a equipe: no Guia e dentro de cada apartamento. Se mudar o número de passos durante o dia, o que já foi marcado fica guardado.</p>

      <EditorPassos titulo="Passo a passo" inicial={P.limpeza} padrao={PASSOS} salvar={v => gravar('passos', v, 'Passo a passo salvo')} />
      <EditorPassos titulo="Passo a passo da vistoria" inicial={P.vistoria} padrao={PASSOS_V} salvar={v => gravar('vistoria', v, 'Passo a passo da vistoria salvo')} />

      <div className="sv-card">
        <h3>Kit de limpeza</h3>
        <label htmlFor="sv-kit" className="sv-l0">Um item por linha</label>
        <textarea id="sv-kit" rows={9} value={kit} onChange={e => setKit(e.target.value)} />
        <div className="sv-ed-salvar">
          <button className="sv-big" onClick={() => gravar('kit', { itens: kit.split('\n').map(t => t.trim()).filter(Boolean).slice(0, 30) }, 'Lista do kit salva')}>Salvar kit de limpeza</button>
          <button className="sv-link" onClick={() => setKit(KIT_PADRAO.join('\n'))}>Voltar ao padrão</button>
        </div>
      </div>

      <div className="sv-card">
        <h3>Tópicos do guia</h3>
        <p className="sv-meta">Cada tópico vira um cartão. Uma linha por item. Se todas as linhas começarem por uma cor (ex.: "Vermelho · banheiro"), o cartão aparece colorido.</p>
        {topicos.map((t, i) => (
          <div key={i} className="sv-ed">
            <input type="text" maxLength={60} value={t.titulo} onChange={e => mudaT(i, 'titulo', e.target.value)} aria-label={`Título do tópico ${i + 1}`} placeholder="Título do tópico" />
            <textarea rows={4} maxLength={1200} value={t.texto} onChange={e => mudaT(i, 'texto', e.target.value)} aria-label={`Itens do tópico ${i + 1}`} placeholder="Um item por linha" />
            <div className="sv-ed-acoes">
              <button className="sv-sm" onClick={() => moveT(i, -1)} disabled={i === 0} aria-label="Subir">↑</button>
              <button className="sv-sm" onClick={() => moveT(i, 1)} disabled={i === topicos.length - 1} aria-label="Descer">↓</button>
              <button className="sv-sm sv-rm" onClick={() => setTopicos(l => l.filter((_, k) => k !== i))}>Remover tópico</button>
            </div>
          </div>
        ))}
        <button className="sv-sm" onClick={() => setTopicos(l => [...l, { titulo: '', texto: '' }])} disabled={topicos.length >= 20}>+ Adicionar tópico</button>
        <div className="sv-ed-salvar">
          <button className="sv-big" onClick={() => gravar('guia', { topicos: topicos.filter(t => t.titulo.trim()).map(t => ({ titulo: t.titulo.trim(), linhas: t.texto.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 30) })) }, 'Tópicos do guia salvos')}>Salvar tópicos</button>
          <button className="sv-link" onClick={() => setTopicos(GUIA_PADRAO.map(t => ({ titulo: t.titulo, texto: t.linhas.join('\n') })))}>Voltar ao padrão</button>
        </div>
      </div>
    </>
  );
}

/* ───────────── estilos ───────────── */
const CSS = `
.sv{--bg:#ffffff;--card:#f5f7f9;--ink:#14212e;--mut:#5b6b7a;--line:#e2e7ec;--navy:#16324f;--ok:#1f8a4c;--warn:#c77700;
  background:var(--bg);color:var(--ink);font:16px/1.5 Montserrat,system-ui,sans-serif;min-height:100vh}
@media (prefers-color-scheme:dark){.sv{--bg:#0f1720;--card:#18222d;--ink:#eef2f6;--mut:#9fb0c0;--line:#273443;--navy:#9cc2e6}}
.sv *{box-sizing:border-box;min-width:0}
:where(.sv) :where(button,input,textarea){font:inherit;color:inherit}
:where(.sv) :where(button){cursor:pointer}
.sv :focus-visible{outline:3px solid #2d7f9d;outline-offset:2px}
.sv-carregando{text-align:center;padding:40px;color:var(--mut)}
.sv-top{position:sticky;top:0;z-index:5;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 16px;display:flex;align-items:center;gap:10px}
.sv-logo{width:36px;height:36px;border-radius:50%;background:#16324f;display:grid;place-items:center;flex:none}
.sv-logo-g{width:64px;height:64px;margin:20px auto 8px}
.sv-top h1{font-size:17px;margin:0;line-height:1.15;font-weight:800;color:var(--navy)}
.sv-top small{display:block;color:var(--mut);font-size:13px;font-weight:600}
.sv-who{margin-left:auto;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 14px;font-size:14px;font-weight:700;min-height:44px}
.sv-sair{display:flex;gap:8px;align-items:center;justify-content:flex-end;padding:8px 16px;background:var(--card);border-bottom:1px solid var(--line);font-weight:700}
.sv-main{max-width:560px;margin:0 auto;padding:14px 16px calc(100px + env(safe-area-inset-bottom))}
.sv-login{text-align:center}.sv-login h1{font-size:26px;color:var(--navy);margin:4px 0}.sv-login form{text-align:left;margin-top:16px}
.sv-pin{letter-spacing:.4em;font-size:22px!important;text-align:center}
.sv-link{border:0;background:none;color:var(--navy);font-weight:800;text-decoration:underline;padding:12px;min-height:44px}
.sv-demo{background:#fff4d6;color:#4a3b06;border-radius:12px;padding:10px 14px;font-size:14px;margin-bottom:12px}
.sv-tabs{position:fixed;bottom:0;left:0;right:0;z-index:6;background:var(--bg);border-top:1px solid var(--line);display:flex;justify-content:center;padding-bottom:env(safe-area-inset-bottom)}
.sv-tabs button{flex:1;max-width:140px;border:0;background:none;padding:10px 2px 12px;font-size:12px;font-weight:700;color:var(--mut);display:flex;flex-direction:column;align-items:center;gap:3px;position:relative}
.sv-tabs button[aria-current=true]{color:var(--navy)}
.sv-tabs svg{width:24px;height:24px}
.sv-badge{position:absolute;top:6px;left:calc(50% + 6px);background:#d1301b;color:#fff;border-radius:999px;font-size:11px;padding:1px 6px}
.sv h2{font-size:24px;line-height:1.1;margin:6px 0 12px;color:var(--navy);font-weight:800}
.sv h3{font-size:17px;margin:0 0 8px;font-weight:800}
.sv-h3{margin-top:20px!important}
.sv-card{background:var(--card);border-radius:16px;padding:14px;margin-bottom:12px}
.sv-recado{border-left:6px solid var(--navy)}.sv-recado b{display:block;font-size:13px;color:var(--mut)}
.sv-destaque{border:2px solid var(--line)}
.sv-counts{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-bottom:12px}
.sv-counts div{border-radius:14px;padding:10px 4px;text-align:center;color:#fff}
.sv-counts b{display:block;font-size:24px;line-height:1}
.sv-counts span{font-size:10.5px;font-weight:700;line-height:1.2;display:block;margin-top:4px}
.sv-chips{display:flex;gap:8px;overflow-x:auto;margin-bottom:10px;padding-bottom:2px}
.sv-chip{box-sizing:border-box;height:46px;padding:0 6px;border:2px solid var(--line);background:var(--bg);border-radius:999px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden}
.sv-chip[aria-pressed=true]{background:var(--navy);color:var(--bg);border-color:var(--navy)}
.sv-simb{width:auto;display:block;flex:none;object-fit:contain}
.sv-grp>span:last-child{font-weight:800;color:var(--mut);margin-left:2px}
.sv-simb-bg{display:inline-flex;align-items:center;justify-content:center;background:#fff;border-radius:8px;box-sizing:border-box;flex:none;box-shadow:0 0 0 1px rgba(0,0,0,.06)}
.sv-chip-simb,.sv-chip-simb[aria-pressed=true]{background:#fff}
.sv-chip-simb[aria-pressed=true]{border-color:var(--navy);box-shadow:0 0 0 2px var(--navy)}
.sv-ed-abrir{margin:0 0 10px}
.sv-vista{margin:10px 0 12px}
.sv-chip-dia{background:var(--card);border-color:var(--navy);color:var(--ink)}
.sv-bloco-top{display:flex;align-items:center;gap:10px}
.sv-bloco-h{font-size:20px;font-weight:800}
.sv-bloco-tag{background:#0b8a8a;color:#fff;border-radius:99px;padding:3px 10px;font-size:13px;font-weight:800}
.sv-bloco-seg{background:var(--line);color:var(--ink)}
.sv-bloco-txt{margin:6px 0 4px;color:var(--mut);font-weight:600;line-height:1.35}
.sv-bloco-agora{border:2px solid #0b8a8a}
.sv-ed-grupo{display:flex;flex-direction:column;gap:8px}
.sv-ed-item{display:flex;gap:6px;align-items:center}.sv-ed-item input{flex:1;min-width:0}.sv-ed-item .sv-sm{margin-top:0;min-width:44px;padding:0 10px}
.sv-ed-mais{align-self:flex-start}
.sv-ed-tar{display:flex;flex-direction:column;gap:6px;padding:4px 0 8px;border-bottom:1px dashed var(--line)}
.sv-ed-item{display:flex;gap:6px;align-items:center}.sv-ed-item input{flex:1;min-width:0}
.sv-ic{flex:none;width:44px;height:48px;display:grid;place-items:center;border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:10px;padding:0}
.sv-ic:disabled{opacity:.3}.sv-ic.sv-rm{color:#d1301b;width:40px}
.sv-ed-item input{padding-left:10px;padding-right:8px}
.sv-ic-p{width:48px}.sv-ic-p[aria-expanded=true]{border-color:var(--navy);border-width:2px}
.sv-ic-alerta{border-color:#d1301b;border-width:2px}
.sv-mov{flex:none;display:flex;flex-direction:column;gap:2px}.sv-mov .sv-ic{width:36px;height:23px;border-radius:7px}
.sv-avs{display:flex}.sv-avs i,.sv-pchip i{display:inline-grid;place-items:center;width:24px;height:24px;border-radius:50%;color:#fff;font-style:normal;font-weight:800;font-size:12px;border:2px solid var(--bg)}
.sv-avs i+i{margin-left:-8px}.sv-av-mais{background:#5b6b7a}
.sv-para-alerta{color:#d1301b;font-size:13px;font-weight:700}
.sv-para-op{display:flex;flex-wrap:wrap;gap:6px}
.sv-pchips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px}
.sv-pchip{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:4px 12px 4px 6px;border:2px solid var(--line);border-radius:999px;background:var(--bg);color:var(--ink);font-weight:800;font-size:14px}
.sv-pchip:first-child:not(:has(i)),.sv-pchip:not(:has(i)){padding-left:12px}
.sv-pchip-ini{padding:4px;min-width:44px;justify-content:center}.sv-pchip-ini i{width:32px;height:32px;font-size:15px}
.sv-pchip-ini[aria-pressed=true]{border-width:3px;box-shadow:0 0 0 2px var(--bg) inset}
.sv-avs-in{display:inline-flex;vertical-align:middle;margin-left:8px}.sv-avs-in i{width:24px;height:24px}
.sv-pessoa-acoes{margin-top:8px;align-items:center}
.sv-pchip[aria-pressed=true]{background:var(--navy);border-color:var(--navy);color:var(--bg)}.sv-pchip[aria-pressed=true] i{border-color:transparent}
.sv-resp{display:flex;align-items:center;gap:8px;margin:6px 0 0;font-size:14px}
.sv-resp i,.sv-passar-op i{display:inline-grid;place-items:center;width:26px;height:26px;border-radius:50%;color:#fff;font-style:normal;font-weight:800;font-size:12px}
.sv-passar{display:inline-flex;align-items:center;gap:6px}
.sv-passar-op{margin-top:8px}
.sv-reabrir{opacity:1}
.sv-excluir{color:#d1301b;margin-top:6px;padding:6px 0;min-height:36px}
.sv-apagar{margin-top:8px;padding:10px;border:2px solid #d1301b;border-radius:12px;font-weight:700}
.sv-rm-forte{background:#d1301b!important;color:#fff!important;border-color:#d1301b!important}
.sv-bloco-avisos{border:2px solid #d1301b}.sv-tag-aviso{background:#d1301b}
.sv-filtro-info{background:var(--card);border-radius:10px;padding:8px 10px}
.sv-donos{display:flex;flex-wrap:wrap;gap:4px;margin-top:2px}.sv-donos span{color:#fff;border-radius:99px;padding:1px 8px;font-size:12px;font-weight:800}
.sv-sua{display:inline-block;margin-left:8px;background:#0b8a8a;color:#fff;border-radius:99px;padding:1px 8px;font-size:12px;font-weight:800;vertical-align:middle}

.sv-mais{width:52px;height:52px;border-radius:50%;border:0;background:var(--navy);color:var(--bg);font-size:32px;font-weight:600;line-height:1;display:grid;place-items:center;padding:0 0 3px;box-shadow:0 2px 8px rgba(0,0,0,.25)}
.sv-head-card{margin-bottom:6px}.sv-head-card h3{margin:0}
.sv-chips{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;overflow:visible}
.sv-vel{grid-template-columns:repeat(3,minmax(0,1fr));margin:8px 0 6px}
.sv-hl{width:100%;display:flex;align-items:center;gap:10px;border:0;border-bottom:1px solid var(--line);background:none;color:var(--ink);padding:10px 2px;min-height:58px;text-align:left}
.sv-hl-t{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.3}
.sv-hl-t b{font-size:18px;font-weight:800}
.sv-hl-s{font-size:14px;color:var(--mut)}
.sv-hl-pr{color:#d1301b;font-weight:800}
.sv-hl-seta{font-size:26px;line-height:1;color:var(--mut);flex:none}
.sv-hl-ok{opacity:.55}
.sv-opc{font-weight:600;font-size:.8em;color:var(--mut)}
.sv-tag{flex:none;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:800;color:#fff;white-space:nowrap}
.sv-tag-pr{background:#d1301b}.sv-tag-vi{background:#7a4fd0}.sv-tag-aj{background:#b4531a}
.sv-apt{width:100%;display:flex;align-items:center;gap:12px;border:1px solid var(--line);background:var(--bg);border-radius:14px;padding:12px;margin-bottom:8px;text-align:left;min-height:64px}
.sv-n{font-size:18px;font-weight:800;width:92px;flex:none}
.sv-i{flex:1;font-size:13px;color:var(--mut);line-height:1.3}
.sv-pill{flex:none;border-radius:999px;padding:6px 10px;font-size:12px;font-weight:800;color:#fff;white-space:nowrap}
.sv-ci{display:inline-block;background:#d1301b;color:#fff;border-radius:6px;padding:1px 6px;font-size:11px;font-weight:800;margin-top:3px}
.sv-linha{display:flex;align-items:center;gap:10px;justify-content:space-between;padding:8px 0;border-top:1px solid var(--line)}
.sv-back{border:0;background:none;color:var(--navy);font-weight:800;padding:8px 0;min-height:44px}
.sv-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.sv-head h2{margin:0}
.sv-camas{display:grid;grid-template-columns:repeat(auto-fit,minmax(72px,1fr));gap:8px;margin:8px 0}
.sv-camas div{background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:10px 6px;text-align:center}
.sv-camas b{display:block;font-size:28px;line-height:1;color:var(--navy)}.sv-camas span{font-size:13px;font-weight:700}
.sv-kitbtn{width:100%;display:flex;align-items:center;gap:10px;border:0;background:none;padding:4px 0;font-weight:800;font-size:16px;text-align:left;min-height:48px}
.sv-kitbtn span:first-child{flex:1}.sv-seta{font-size:14px;color:var(--mut)}
.sv-kit{list-style:none;padding:0;margin:0}
.sv-kit button{width:100%;display:flex;gap:12px;align-items:center;border:0;border-bottom:1px solid var(--line);background:none;padding:10px 2px;text-align:left;font-weight:600;min-height:48px}
.sv-ck{width:26px;height:26px;border-radius:8px;border:2px solid var(--mut);flex:none;display:grid;place-items:center}
.sv-kit button[aria-pressed=true] .sv-ck{background:var(--ok);border-color:var(--ok)}
.sv-kit button[aria-pressed=true] .sv-ck::after{content:"";width:7px;height:13px;border:solid #fff;border-width:0 3px 3px 0;transform:rotate(45deg) translate(-1px,-2px)}
.sv-kit button[aria-pressed=true]{color:var(--mut)}
.sv-bar{height:10px;border-radius:99px;background:var(--line);overflow:hidden;margin:6px 0 14px}
.sv-bar i{display:block;height:100%;background:var(--ok);transition:width .3s}
.sv-passos{list-style:none;padding:0;margin:0}
.sv-passos li{display:flex;gap:8px;align-items:stretch;margin-bottom:8px}.sv-passos li>button:first-child{flex:1;margin-bottom:0}
.sv-passos .sv-ouvir{width:52px;min-height:0;padding:0;margin:0;justify-content:center}
.sv-ouvir{flex:none;width:52px;min-height:52px;border:2px solid var(--line);background:var(--bg);border-radius:14px;display:grid;place-items:center;color:var(--navy)}
.sv-at{display:block;font-size:13px;font-weight:700;color:#b4531a;margin-top:3px;line-height:1.35}
.sv-agora{display:flex;gap:10px;align-items:center;border-left:6px solid #0b8a8a}.sv-agora>div{flex:1}.sv-agora b{display:block;font-size:13px;color:#0b8a8a}.sv-agora span{font-weight:700;font-size:16px}
.sv-rapidos{display:grid;grid-template-columns:1fr;gap:8px}.sv-rapidos-p{grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:8px}
.sv-rapido{border:2px solid var(--line);background:var(--bg);border-radius:12px;padding:12px;font-weight:800;font-size:15px;min-height:52px;text-align:left}
.sv-rapido[aria-pressed=true]{border-color:#d1301b;color:#d1301b}
.sv-mt{margin-top:10px}
.sv-dia{list-style:none;margin:0;padding:0}.sv-dia li{display:grid;grid-template-columns:96px minmax(0,1fr);gap:8px;padding:6px 0;border-bottom:1px solid var(--line)}
.sv-ed-acoes input[type=time]{min-height:44px;border:1px solid var(--line);border-radius:10px;padding:0 8px;background:var(--bg);color:var(--ink);font:inherit}
.sv-passos button{width:100%;display:flex;gap:12px;align-items:center;border:2px solid var(--line);background:var(--bg);border-radius:14px;padding:12px;margin-bottom:8px;text-align:left;min-height:68px}
.sv-passos button:disabled{cursor:default}
.sv-num{width:40px;height:40px;border-radius:50%;flex:none;display:grid;place-items:center;font-weight:800;font-size:18px;color:#fff}
.sv-num-p{width:30px;height:30px;font-size:15px}
.sv-t{font-weight:800;display:block}.sv-d{font-size:13px;color:var(--mut);display:block;line-height:1.35}
.sv-passos button[aria-pressed=true]{border-color:var(--ok);background:rgba(31,138,76,.08)}
.sv-passos button[aria-pressed=true] .sv-num{background:var(--ok)!important}
.sv-passos button[aria-pressed=true] .sv-t{text-decoration:line-through;text-decoration-thickness:2px}
.sv-fotos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.sv-foto{position:relative;aspect-ratio:4/3;border:2px dashed var(--line);border-radius:14px;display:grid;place-items:center;text-align:center;font-size:13px;font-weight:700;color:var(--mut);overflow:hidden;background:var(--bg)}
.sv-foto-larga{aspect-ratio:3/1}
.sv-foto img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.sv-foto input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.sv-foto span{position:relative;z-index:1;padding:6px}
.sv-foto.sv-tem span{position:absolute;left:6px;bottom:6px;background:var(--ok);color:#fff;border-radius:8px;padding:2px 8px}
.sv-zoom{cursor:zoom-in;border-style:solid}
.sv-big{width:100%;border:0;border-radius:14px;padding:16px;font-size:17px;font-weight:800;color:var(--bg);background:var(--navy);margin-top:12px;min-height:56px}
.sv-g,.sv-o,.sv-r{color:#fff!important}.sv-g{background:var(--ok)}.sv-o{background:var(--warn)}.sv-r{background:#d1301b}
.sv-l{background:var(--card);color:var(--ink)!important;border:1px solid var(--line)}
.sv-big:disabled{opacity:.45;cursor:not-allowed}
.sv-nota{background:rgba(199,119,0,.12);border-left:6px solid var(--warn);border-radius:12px;padding:12px;margin:10px 0;font-weight:600}
.sv textarea,.sv input[type=text],.sv input[type=email],.sv input[type=password]{width:100%;border:1px solid var(--line);border-radius:12px;padding:12px;font-size:16px;background:var(--bg)}
.sv label{font-weight:800;font-size:14px;display:block;margin:12px 0 6px}.sv-l0{margin-top:0!important}
.sv-meta{font-size:13px;color:var(--mut)}.sv-bloco{display:block}
.sv-alerta{color:#d1301b;font-weight:700;font-size:14px;margin:10px 0 0}
.sv-aviso{border-left:6px solid #d1301b}.sv-aviso.sv-feito{border-left-color:var(--ok);opacity:.75}.sv-aviso p{margin:4px 0}
.sv-aviso img{width:100%;max-height:220px;object-fit:contain;border-radius:10px;background:#000;margin-top:6px}
.sv-sm{border:1px solid var(--line);background:var(--bg);border-radius:10px;padding:8px 12px;font-weight:700;font-size:14px;min-height:44px;margin-top:8px}
.sv-plan{display:grid;grid-template-columns:minmax(0,1fr) auto auto auto;gap:6px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)}
.sv-tg{border:2px solid var(--line);background:var(--bg);border-radius:10px;padding:8px;font-weight:800;font-size:13px;min-height:44px}
.sv-tg[aria-pressed=true]{background:var(--navy);color:var(--bg);border-color:var(--navy)}
.sv-tg.sv-vi[aria-pressed=true]{background:#7a4fd0;border-color:#7a4fd0;color:#fff}
.sv-tg.sv-ci2[aria-pressed=true]{background:#d1301b;border-color:#d1301b;color:#fff}
.sv-tg.sv-ok{background:var(--ok);border-color:var(--ok);color:#fff;padding:8px 18px}
.sv-ordem{list-style:none;padding:0;margin:0}.sv-ordem li{margin-bottom:8px;display:flex;gap:10px;align-items:center;font-weight:700}
.sv-cores{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.sv-cores div{border-radius:12px;padding:12px;color:#fff;font-weight:800}
.sv-regras{margin:0;padding-left:20px}.sv-regras li{margin-bottom:6px}
.sv-ordem li{align-items:flex-start}.sv-ordem li>span:last-child{padding-top:3px}
.sv-p0{margin:0}.sv-ml{margin-left:auto;margin-top:0}
.sv-ed{border-top:1px solid var(--line);padding:12px 0;display:flex;flex-direction:column;gap:8px}
.sv-ed-top{display:flex;gap:10px;align-items:center}.sv-ed-top input{flex:1}
.sv-ed-acoes{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.sv-ed-acoes .sv-sm{margin-top:0}
.sv-ed-acoes select{min-height:44px;border:1px solid var(--line);border-radius:10px;padding:0 10px;background:var(--bg);color:var(--ink);font:inherit;font-size:14px}
.sv-rm{color:#d1301b}
.sv-sel{width:100%;min-height:48px;border:1px solid var(--line);border-radius:12px;padding:0 12px;background:var(--bg);color:var(--ink);font:inherit;font-size:16px}
.sv-ed-salvar{display:flex;flex-direction:column;align-items:center}
.sv-toast{position:fixed;left:50%;bottom:calc(86px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--ink);color:var(--bg);padding:10px 16px;border-radius:999px;font-weight:700;font-size:14px;z-index:30;max-width:90vw;text-align:center}
.sv-lb{position:fixed;inset:0;z-index:40;background:#000;color:#fff;display:flex;flex-direction:column;padding-bottom:env(safe-area-inset-bottom)}
.sv-lbtop{display:flex;align-items:center;gap:10px;padding:10px 14px;font-size:15px}.sv-lbtop span{flex:1}
.sv-lbx{width:48px;height:48px;border-radius:50%;border:0;background:#222;color:#fff;font-size:20px}
.sv-lbimg{flex:1;overflow:auto;display:grid;place-items:center;cursor:zoom-in;min-height:0}
.sv-lbimg img{max-width:100%;max-height:100%;object-fit:contain;display:block}
.sv-lbimg.sv-z{place-items:start;cursor:zoom-out}.sv-lbimg.sv-z img{max-width:none;max-height:none;width:220%}
.sv-lbnav{display:flex;gap:10px;justify-content:center;padding:10px}
.sv-lbnav button{min-width:64px;min-height:48px;border-radius:12px;border:0;background:#222;color:#fff;font-weight:800;font-size:16px;padding:0 16px}
.sv-lbnav .sv-seta2{font-size:24px}.sv-lbnav button:disabled{opacity:.3}
.sv-lbok{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:0 14px 12px}.sv-lbok .sv-big{margin-top:0}
.sv-pessoa-top{display:flex;align-items:center;gap:10px;justify-content:space-between}
.sv-inativa{opacity:.6}
.sv-pinlinha{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}.sv-pinlinha input{flex:1;min-width:150px}.sv-pinlinha .sv-sm{margin-top:0}
.sv-nota-ok{background:rgba(31,138,76,.12);border-left-color:var(--ok)}
.sv-tvurl{font-weight:800;word-break:break-all;background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:10px}
.sv-a{display:block;text-align:center;text-decoration:none;box-sizing:border-box}
.tv{--tbg:#0c141c;--tcard:#16212c;--tink:#f1f5f9;--tmut:#9fb0c0;position:fixed;inset:0;background:var(--tbg);color:var(--tink);display:grid;
  grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto;grid-template-areas:"top" "rec" "main" "am";
  font:clamp(14px,1.05vw,26px)/1.35 Montserrat,system-ui,sans-serif;overflow:hidden;cursor:default}
.tv-top{grid-area:top;display:flex;align-items:center;gap:1.2vw;padding:1vw 1.6vw;border-bottom:1px solid #223041}
.tv .sv-logo{width:clamp(36px,3vw,72px);height:clamp(36px,3vw,72px)}
.tv-tit h1{margin:0;font-size:clamp(20px,1.9vw,48px);line-height:1.05;font-weight:800}.tv-tit span{color:var(--tmut)}
.tv-counts{display:flex;gap:.6vw;margin-left:auto}
.tv-counts div{border-radius:.8vw;padding:.4vw 1vw;text-align:center;color:#fff;min-width:6vw}
.tv-counts b{display:block;font-size:clamp(20px,2.2vw,56px);line-height:1}.tv-counts span{font-size:.72em;font-weight:700}
.tv-hora{font-size:clamp(28px,3.4vw,90px);font-weight:800;font-variant-numeric:tabular-nums;margin-left:1vw}
.tv-recado{grid-area:rec;background:#1d3a55;padding:.6vw 1.6vw;font-size:1.15em}.tv-erro{background:#7a2a14}
.tv-main{grid-area:main;overflow:auto;padding:1.2vw 1.6vw;display:grid;gap:2vw;align-items:start;align-content:start}
.tv-res+.tv-res{border-left:1px solid #223041;padding-left:2vw}
.tv-vazio{color:var(--tmut);font-size:1.2em;margin:.6vw 0}
.tv-pos{flex:none;display:grid;place-items:center;width:1.7em;height:1.7em;border-radius:50%;color:#fff;font-weight:800;font-size:1.05em}
.tv-piso{display:flex;align-items:center;gap:.5vw;min-height:1.6em}
.tv-apt-top b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-prio{margin-left:auto;background:#d1301b;color:#fff;border-radius:99px;padding:.15em .7em;font-size:.95em;font-weight:800;white-space:nowrap}
.tv-ok{opacity:.45}
.tv-amanha{grid-area:am;display:grid;gap:2vw;padding:1vw 1.6vw 1.2vw;border-top:1px solid #223041;background:#0f1922}
.tv-am-col+.tv-am-col{border-left:1px solid #223041;padding-left:2vw}
.tv-amanha h3{display:flex;align-items:center;gap:.6vw;margin:0 0 .6vw;font-size:1.1em;color:var(--tmut);text-transform:uppercase;letter-spacing:.06em}
.tv-amgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(clamp(190px,14.5vw,340px),1fr));gap:.6vw}
.tv-am{display:flex;align-items:center;gap:.5vw;background:var(--tcard);border-radius:.7vw;padding:.45vw .7vw;border-left:.3vw solid #3a4a5c}
.tv-am b{font-size:1.05em;white-space:nowrap}
.tv-am .tv-prio{font-size:.72em;flex:none}
.tv-am-p{border-left-color:#d1301b}.tv-am-p .tv-am-n{background:#d1301b}
.tv-am-n{flex:none;display:grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;background:#3a4a5c;color:#fff;font-weight:800;font-size:.85em}
.tv-res h2{display:flex;align-items:center;gap:.8vw;font-size:1.5em;margin:0 0 .9vw;color:var(--tink)}
.tv-res h2 i{width:.8em;height:.8em;border-radius:50%}
.tv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(clamp(160px,13vw,340px),1fr));gap:.9vw}
.tv-apt-ed{cursor:pointer;transition:transform .12s}.tv-apt-ed:hover{transform:scale(1.02);box-shadow:0 0 0 .2vw #fff3}
.tv-modal{position:fixed;inset:0;background:#000b;display:grid;place-items:center;z-index:50;padding:2vw}
.tv-modal-c{background:#13202c;color:var(--tink);border-radius:1.4vw;padding:1.8vw 2.2vw;width:min(92vw,980px);max-height:92vh;overflow:auto;box-shadow:0 1vw 3vw #0009}
.tv-modal-top{display:flex;align-items:center;gap:1vw}.tv-modal-top h2{margin:0;font-size:2.2em}.tv-modal-top span{color:var(--tmut);font-size:1em}
.tv-modal-x{margin-left:auto;align-self:flex-start;background:none;border:0;color:var(--tmut);font-size:2em;cursor:pointer;min-width:48px;min-height:48px}
.tv-modal-c h3{margin:1.4vw 0 .6vw;font-size:1.25em;color:var(--tmut)}
.tv-modal-pessoas,.tv-modal-estados{display:flex;flex-wrap:wrap;gap:.8vw}
.tv-modal-pessoas button{min-height:64px;min-width:140px;padding:.6vw 1.4vw;border-radius:999px;border:3px solid #3a4a5c;background:transparent;color:var(--tink);font:inherit;font-size:1.25em;font-weight:800;cursor:pointer}
.tv-modal-pessoas button[aria-pressed=true]{background:#fff;color:#13202c;border-color:#fff}
.tv-modal-estados button{flex:1 1 30%;min-height:84px;border-radius:1vw;border:3px solid;font:inherit;font-size:1.3em;font-weight:800;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px}
.tv-modal-estados button:disabled{opacity:.45;cursor:not-allowed}.tv-modal-estados small{font-size:.6em;font-weight:700}
.tv-modal-dica{color:var(--tmut);margin:1.2vw 0 0;font-size:.95em}
@media (max-width:900px){.tv-modal-c{padding:16px;border-radius:16px}.tv-modal-estados button{flex-basis:45%}}
.tv-apt{background:var(--tcard);border-radius:.9vw;padding:.7vw .8vw;border-left:.45vw solid;min-height:7vw;display:flex;flex-direction:column;gap:.15vw}
.tv-apt-top{display:flex;align-items:center;gap:.6vw}.tv-apt-top b{font-size:1.45em;line-height:1.1}
.tv .sv-ci{font-size:.75em;padding:.1em .4em}
.tv-piso{color:var(--tmut);font-size:.8em}
.tv-st{font-weight:800;font-size:1.05em}
.tv-bar{height:.45vw;min-height:5px;border-radius:99px;background:#2a3846;overflow:hidden}.tv-bar i{display:block;height:100%}
.tv-info{color:var(--tmut);font-size:.82em;margin-top:auto}
.tv-recado{display:flex;flex-wrap:wrap;gap:.5vw 2.4vw;align-items:center}
.tv-recado:not(.tv-erro){background:#c62828;color:#fff;font-size:1.35em;font-weight:600;border-top:3px solid #ff8a80;border-bottom:3px solid #ff8a80}
.tv-recado:not(.tv-erro) b{display:inline-block;background:#fff;color:#c62828;padding:.1em .55em;border-radius:.4em;margin-right:.4em;font-weight:800}
.tv-recado.tv-erro{background:#8a4b00}
.tv-rodape{position:fixed;right:1vw;bottom:1vw;display:flex;gap:.6vw;opacity:0;pointer-events:none;transition:opacity .3s}.tv-rodape.tv-ver{opacity:1;pointer-events:auto}
.tv-rodape button,.tv-rodape a{background:#223041;color:#fff;border:0;border-radius:8px;padding:8px 12px;font-size:13px;font-weight:700;text-decoration:none}
.tv-amanha .tv-vazio{font-size:1em}
@media (max-width:900px){.tv-amanha{grid-template-columns:1fr!important;gap:14px;padding:12px}.tv-am-col+.tv-am-col{border-left:0;padding-left:0}.tv-amgrid{gap:6px}.tv-am{gap:6px;padding:6px 8px;border-radius:10px;border-left-width:4px}}
@media (max-width:900px){.tv{position:static;min-height:100vh;grid-template-columns:1fr;grid-template-areas:"top" "rec" "main" "am";overflow:visible;font-size:15px}
  .tv-top{flex-wrap:wrap;padding:12px}.tv-counts{order:3;width:100%;margin:0}.tv-counts div{flex:1;min-width:0;padding:6px 2px;border-radius:10px}
  .tv-hora{margin-left:auto}.tv-main{padding:12px;overflow:visible;grid-template-columns:1fr!important;gap:20px}.tv-res+.tv-res{border-left:0;padding-left:0}
  .tv-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}.tv-apt{border-radius:12px;padding:10px;border-left-width:6px;min-height:0}
  .tv-res h2{gap:8px;margin-bottom:8px}.tv-rodape{position:static;padding:12px;opacity:1;pointer-events:auto}}
@media (prefers-reduced-motion:reduce){.sv *{transition:none!important;animation:none!important}}
`;
