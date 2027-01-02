import React, { useState, useMemo, useEffect } from 'react';
import { LayoutDashboard, CalendarDays, Wallet, Tag, CreditCard, Settings, Waves, Home, Receipt, FileText, Globe, ChevronDown, ChevronLeft, ChevronRight, Gift, Menu, X } from 'lucide-react';
import { C, F, R, temaPainel, SIMBOLO_RESIDENCIAL } from '../../lib/constants';
import { buildScoped, mergeScopedBack } from '../../lib/multiProperty';

import { Dashboard } from './Dashboard';
import { Financeiro } from './Financeiro';
import { Reservations } from './Reservations';
import { Apartments } from './Apartments';
import { CreditosView } from './Creditos';
import { Seasons } from './Seasons';
import { TaxasView } from './Taxas';
import { IdiomasView } from './Idiomas';
import { PoliticasView } from './Politicas';
import { SettingsView } from './Settings';
import { PaymentsView } from './Payments';
import { Manutencao } from './Manutencao';

// Menu em três grupos: o que se usa todo dia primeiro, a configuração por último.
export const GRUPOS = [
  { titulo: 'Dia a dia', itens: [
    { id: 'painel', label: 'Painel', icon: LayoutDashboard },
    { id: 'reservas', label: 'Reservas', icon: CalendarDays },
    { id: 'financeiro', label: 'Financeiro', icon: Wallet },
    { id: 'creditos', label: 'Créditos', icon: Gift },
  ] },
  { titulo: 'Apartamentos e preços', itens: [
    { id: 'apartamentos', label: 'Apartamentos', icon: Home },
    { id: 'temporadas', label: 'Temporadas e preços', icon: Tag },
    { id: 'taxas', label: 'Taxas', icon: Receipt },
  ] },
  { titulo: 'Configurações', itens: [
    { id: 'configuracoes', label: 'Dados do residencial', icon: Settings },
    { id: 'pagamentos', label: 'Pagamentos', icon: CreditCard },
    { id: 'politicas', label: 'Políticas', icon: FileText },
    { id: 'idiomas', label: 'Idiomas', icon: Globe },
  ] },
];
export const TABS = GRUPOS.flatMap(g => g.itens);
// No celular: barra inferior com os três mais usados + "Mais" (o resto, nos mesmos grupos).
const BARRA_CELULAR = ['painel', 'reservas', 'financeiro'];

export function Admin({ data, update, initialResidencialId, onTema }) {
  const [tab, setTab] = useState('painel');
  const [residencialId, setResidencialId] = useState(initialResidencialId || data.residenciais[0].id);
  const residencial = data.residenciais.find(r => r.id === residencialId) || data.residenciais[0];
  const simbolo = SIMBOLO_RESIDENCIAL[residencial?.id];
  // cor predominante do painel conforme o residencial escolhido (ver
  // TEMA_PAINEL em constants.js); a barra do topo, que vive em
  // PainelGestao.jsx, recebe-a por onTema
  const tema = temaPainel(residencial.id);
  useEffect(() => { onTema?.(tema); }, [tema, onTema]);
  const [picker, setPicker] = useState(false);
  const [maisAberto, setMaisAberto] = useState(false); // folha "Mais" da barra inferior (celular)
  const irPara = (id) => { setTab(id); setMaisAberto(false); };
  // recolhe a barra lateral (só no desktop — no mobile ela já fica sempre
  // oculta) para dar mais largura ao painel de reservas mostrar mais dias
  // do mês sem rolagem horizontal
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // reserva pendente de abertura, vinda de um clique no Painel de controle
  // (ver Dashboard.jsx "Próximos check-ins/check-outs")
  const [pendingReservationId, setPendingReservationId] = useState(null);
  const openReservation = (id) => { setPendingReservationId(id); setTab('reservas'); };
  // "Ver todas" dos Próximos check-ins/check-outs do Painel: abre o calendário
  // das Reservas com o filtro "Entradas hoje" ou "Saídas hoje" ligado, no
  // residencial que estava aberto no Painel ({ tipo, residencialId })
  const [pendingFiltroHoje, setPendingFiltroHoje] = useState(null);
  const verMovimentoHoje = (tipo) => { setPendingFiltroHoje({ tipo, residencialId }); setTab('reservas'); };


  // `scoped` tem a mesma forma que o antigo `data` de um único imóvel
  // (settings/apartamentos/reservas já filtrados); `scopedUpdate` traduz
  // as alterações de volta para o store completo — ver src/lib/multiProperty.js
  const scoped = useMemo(() => buildScoped(data, residencialId), [data, residencialId]);
  const scopedUpdate = (arg, opts) => update(prev => {
    const prevScoped = buildScoped(prev, residencialId);
    const nextScoped = typeof arg === 'function' ? arg(prevScoped) : { ...prevScoped, ...arg };
    return mergeScopedBack(prev, residencialId, nextScoped);
  }, opts);

  return (
    <div style={{ display: 'flex', minHeight: '100vh', fontFamily: F.sans, color: C.ink, background: C.espuma }}>
      {/* sidebar (md+) */}
      <aside className="pm-sidebar" style={{ width: sidebarCollapsed ? 68 : 240, transition: 'width .16s ease', background: tema.fundo, color: tema.textoSec, flexShrink: 0, padding: '22px 14px', position: 'sticky', top: 0, height: '100vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 8px 10px', justifyContent: sidebarCollapsed ? 'center' : 'flex-start' }}>
          {/* símbolo do residencial escolhido, num quadrado SEMPRE branco (as
              ondas do Caminho do Mar sumiam sobre o fundo azul; no tema escuro
              o símbolo ficava irreconhecível sobre fundo escuro) */}
          {simbolo
            ? <div title={residencial.nome} style={{ width: 40, height: 40, borderRadius: R.campo, background: C.white, display: 'grid', placeItems: 'center', flexShrink: 0, padding: 5, boxSizing: 'border-box', boxShadow: '0 1px 3px rgba(0,0,0,.18)' }}>
                <img key={simbolo} src={simbolo} alt={residencial.nome} className="pm-pop" style={{ width: 30, height: 30, objectFit: 'contain', display: 'block' }} />
              </div>
            : <div style={{ width: 34, height: 34, borderRadius: R.campo, background: 'rgba(255,255,255,.14)', display: 'grid', placeItems: 'center', color: C.white, flexShrink: 0 }}><Waves size={19} /></div>}
          {!sidebarCollapsed && <div><div style={{ fontFamily: F.disp, fontSize: 17, color: C.white, lineHeight: 1 }}>Gestão</div><div style={{ fontSize: 10.5, letterSpacing: '.1em' }}>PAINEL</div></div>}
        </div>

        <div style={{ display: 'flex', justifyContent: sidebarCollapsed ? 'center' : 'flex-end', padding: '0 8px 18px' }}>
          <button onClick={() => setSidebarCollapsed(c => !c)} title={sidebarCollapsed ? 'Expandir menu' : 'Minimizar menu'}
            style={{ width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,.12)', border: 'none', color: 'rgba(255,255,255,.85)', cursor: 'pointer', flexShrink: 0 }}>
            {sidebarCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>

        {/* seletor de imóvel */}
        {!sidebarCollapsed && data.residenciais.length > 1 && (
          <div style={{ position: 'relative', margin: '0 8px 18px' }}>
            <button onClick={() => setPicker(p => !p)} style={{
              width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              padding: '9px 11px', background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.16)',
              borderRadius: R.cartao, color: C.white, cursor: 'pointer', fontSize: 12.5, fontWeight: 600, textAlign: 'left',
            }}>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{residencial.nome}</span>
              <ChevronDown size={14} style={{ flexShrink: 0 }} />
            </button>
            {picker && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 4, background: C.superficie, borderRadius: R.cartao, overflow: 'hidden', boxShadow: '0 10px 30px rgba(0,0,0,.28)', zIndex: 60 }}>
                {data.residenciais.map(r => (
                  <button key={r.id} onClick={() => { setResidencialId(r.id); setPicker(false); }}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px', border: 'none', background: r.id === residencialId ? C.espuma : C.superficie, color: C.ink, cursor: 'pointer', fontSize: 13, fontWeight: r.id === residencialId ? 700 : 500 }}>
                    {r.nome}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden' }}>
          {GRUPOS.map((g, gi) => (
            <div key={g.titulo} style={{ marginTop: gi ? 14 : 0 }}>
              {sidebarCollapsed
                ? (gi > 0 && <div aria-hidden style={{ height: 1, background: 'rgba(255,255,255,.16)', margin: '0 12px 12px' }} />)
                : <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: tema.titulo, padding: '0 14px 6px' }}>{g.titulo}</div>}
              {g.itens.map(t => {
                const on = tab === t.id;
                return (
                  <button key={t.id} onClick={() => setTab(t.id)} title={sidebarCollapsed ? t.label : undefined} aria-current={on ? 'page' : undefined} style={{
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: sidebarCollapsed ? 'center' : 'flex-start', gap: 11, padding: sidebarCollapsed ? '11px 0' : '10px 14px', marginBottom: 3,
                    background: on ? 'rgba(255,255,255,.13)' : 'transparent', color: on ? C.white : tema.textoSec,
                    border: 'none', borderRadius: R.cartao, cursor: 'pointer', fontSize: 14, fontWeight: on ? 600 : 500, textAlign: 'left',
                  }}><t.icon size={18} /> {!sidebarCollapsed && t.label}</button>
                );
              })}
            </div>
          ))}
        </div>
      </aside>

      <div style={{ flex: 1, minWidth: 0 }}>
        {/* seletor de imóvel — telemóvel (a sidebar com o seletor fica oculta abaixo de 760px) */}
        {data.residenciais.length > 1 && (
          <div className="pm-mobile-picker" style={{ display: 'none', position: 'relative', padding: '10px 14px', background: tema.topo }}>
            <button onClick={() => setPicker(p => !p)} style={{
              width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
              padding: '10px 12px', background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.16)',
              borderRadius: R.cartao, color: C.white, cursor: 'pointer', fontSize: 13.5, fontWeight: 600, textAlign: 'left',
            }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                {simbolo && (
                  <span style={{ width: 26, height: 26, borderRadius: 6, background: C.white, display: 'grid', placeItems: 'center', padding: 3, boxSizing: 'border-box', flexShrink: 0 }}>
                    <img src={simbolo} alt="" style={{ width: 20, height: 20, objectFit: 'contain', display: 'block' }} />
                  </span>
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{residencial.nome}</span>
              </span>
              <ChevronDown size={14} style={{ flexShrink: 0, transform: picker ? 'rotate(180deg)' : 'none' }} />
            </button>
            {picker && (
              <div style={{ position: 'absolute', top: 'calc(100% + 4px)', left: 14, right: 14, background: C.superficie, borderRadius: R.cartao, overflow: 'hidden', boxShadow: '0 10px 30px rgba(0,0,0,.28)', zIndex: 60 }}>
                {data.residenciais.map(r => (
                  <button key={r.id} onClick={() => { setResidencialId(r.id); setPicker(false); }}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '11px 12px', border: 'none', background: r.id === residencialId ? C.espuma : C.superficie, color: C.ink, cursor: 'pointer', fontSize: 13.5, fontWeight: r.id === residencialId ? 700 : 500 }}>
                    {r.nome}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {/* celular: barra inferior fixa com Painel, Reservas, Financeiro e "Mais"
            (antes eram os 11 itens numa fileira que rolava para o lado) */}
        <nav className="pm-tabbar" aria-label="Menu do painel" style={{ display: 'none', position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 70, background: tema.fundo, padding: '6px 6px calc(6px + env(safe-area-inset-bottom))', gap: 4, boxShadow: '0 -4px 18px rgba(10,20,30,.22)' }}>
          {[...TABS.filter(t => BARRA_CELULAR.includes(t.id)), { id: '__mais', label: 'Mais', icon: maisAberto ? X : Menu }].map(t => {
            const mais = t.id === '__mais';
            const on = mais ? (maisAberto || !BARRA_CELULAR.includes(tab)) : (tab === t.id && !maisAberto);
            return (
              <button key={t.id} onClick={() => (mais ? setMaisAberto(o => !o) : irPara(t.id))} aria-current={!mais && on ? 'page' : undefined} aria-expanded={mais ? maisAberto : undefined}
                style={{ flex: 1, minWidth: 0, minHeight: 52, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, borderRadius: R.cartao, border: 'none', cursor: 'pointer', background: on ? 'rgba(255,255,255,.16)' : 'transparent', color: C.white, fontFamily: F.sans, fontSize: 12, fontWeight: on ? 700 : 500 }}>
                <t.icon size={20} /> {t.label}
              </button>
            );
          })}
        </nav>
        {maisAberto && (
          <div className="pm-tabbar-mais" onClick={() => setMaisAberto(false)} style={{ position: 'fixed', inset: 0, zIndex: 65, background: 'rgba(10,20,30,.45)', display: 'flex', alignItems: 'flex-end' }}>
            <div role="dialog" aria-label="Mais opções do painel" onClick={e => e.stopPropagation()} style={{ width: '100%', maxHeight: '75vh', overflowY: 'auto', background: C.superficie, borderRadius: `${R.modal}px ${R.modal}px 0 0`, padding: '16px 14px calc(84px + env(safe-area-inset-bottom))' }}>
              {GRUPOS.map(g => {
                const itens = g.itens.filter(t => !BARRA_CELULAR.includes(t.id));
                if (!itens.length) return null;
                return (
                  <div key={g.titulo} style={{ marginBottom: 12 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: C.inkSoft, padding: '4px 10px 6px' }}>{g.titulo}</div>
                    {itens.map(t => (
                      <button key={t.id} onClick={() => irPara(t.id)} aria-current={tab === t.id ? 'page' : undefined}
                        style={{ width: '100%', minHeight: 50, display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', border: 'none', borderRadius: R.cartao, cursor: 'pointer', background: tab === t.id ? C.espuma : 'transparent', color: C.ink, fontFamily: F.sans, fontSize: 15.5, fontWeight: tab === t.id ? 700 : 500, textAlign: 'left' }}>
                        <t.icon size={20} /> {t.label}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {/* Reservas ganha a largura toda disponível (sem o limite de 1180px das
            outras abas) para aproveitar o espaço liberado ao minimizar o menu */}
        <main className="pm-admin-main" style={{ padding: 'clamp(18px, 3vw, 34px)', maxWidth: tab === 'reservas' ? 'none' : 1180, margin: '0 auto' }}>
          {/* key={residencialId}: ao trocar de residencial, as telas com
              formulário começam de novo com os dados do residencial escolhido
              (antes, "Salvar" em Configurações/Políticas podia gravar os dados
              do residencial anterior por cima do novo). */}
          {tab === 'painel' && <Dashboard key={residencialId} data={scoped} go={setTab} openReservation={openReservation} verMovimentoHoje={verMovimentoHoje} update={scopedUpdate} />}
          {/* Reservas é partilhado pelos dois residenciais (não usa o "recorte" do
              imóvel seleccionado) — o gestor regista/confirma reservas de qualquer
              imóvel neste mesmo ambiente, com uma etiqueta de cor a identificar a
              qual residencial cada apartamento pertence. Ver Reservations.jsx. */}
          {tab === 'reservas' && <Reservations data={data} update={update} openReservationId={pendingReservationId} onOpenedReservation={() => setPendingReservationId(null)} filtroHoje={pendingFiltroHoje} onFiltroHojeAplicado={() => setPendingFiltroHoje(null)} />}
          {tab === 'financeiro' && <Financeiro key={residencialId} data={scoped} go={setTab} />}
          {tab === 'apartamentos' && <Apartments key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'temporadas' && <Seasons key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'taxas' && <TaxasView key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'creditos' && <CreditosView key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'politicas' && <PoliticasView key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'idiomas' && <IdiomasView key={residencialId} data={scoped} update={scopedUpdate} />}
          {tab === 'configuracoes' && <SettingsView key={residencialId} data={scoped} update={scopedUpdate} />}
          {/* backup, restauração e sessões valem para o banco inteiro (os dois residenciais) */}
          {tab === 'configuracoes' && <Manutencao data={data} update={update} />}
          {tab === 'pagamentos' && <PaymentsView key={residencialId} data={scoped} update={scopedUpdate} />}
        </main>
      </div>
    </div>
  );
}

// O login do painel passou para PainelGestao.jsx (e-mail e senha do Supabase
// Auth, conferidos no servidor). O PIN fixo no código deixou de existir.
