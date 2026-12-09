import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { C, F } from '../../lib/constants';
import { Card, PageHead, Btn, Field, TextInput, Select, NumberInput } from '../../components/ui';

export function SettingsView({ data, update }) {
  const [s, setS] = useState(data.settings);
  const [mudados, setMudados] = useState({}); // só os campos alterados neste ecrã
  const [saved, setSaved] = useState(false);
  const set = (k, v) => { setS(p => ({ ...p, [k]: v })); setMudados(m => ({ ...m, [k]: v })); setSaved(false); };
  // grava só o que foi alterado aqui — o resto das configurações do
  // residencial (idiomas, políticas, textos do site…) fica como está no banco
  const onSave = () => {
    const alterados = mudados;
    update(prev => ({ ...prev, settings: { ...prev.settings, ...alterados } }))
      .then(() => { setMudados({}); setSaved(true); })
      .catch(() => {});
  };
  return (
    <div>
      <PageHead title="Configurações gerais" sub="Dados do residencial usados no site e nas reservas"
        action={<Btn variant="primary" icon={saved ? Check : undefined} onClick={onSave}>{saved ? 'Salvo' : 'Salvar'}</Btn>} />
      <Card style={{ padding: 22, marginBottom: 16 }}>
        <h3 style={{ fontFamily: F.disp, fontSize: 19, margin: '0 0 16px' }}>Informações de negócio</h3>
        <div className="pm-dash-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Field label="Nome da propriedade" required><TextInput value={s.nome} onChange={e => set('nome', e.target.value)} /></Field>
          <Field label="Tipo"><Select value={s.tipo} onChange={e => set('tipo', e.target.value)}>{['Apartamento', 'Pousada', 'Hotel', 'Casa'].map(o => <option key={o}>{o}</option>)}</Select></Field>
          <Field label="Email de contato" required><TextInput value={s.email} onChange={e => set('email', e.target.value)} /></Field>
          <Field label="Telefone" required><TextInput value={s.telefone} onChange={e => set('telefone', e.target.value)} /></Field>
        </div>
      </Card>
      <Card style={{ padding: 22, marginBottom: 16 }}>
        <h3 style={{ fontFamily: F.disp, fontSize: 19, margin: '0 0 16px' }}>Endereço</h3>
        <div style={{ display: 'grid', gap: 14 }}>
          <Field label="Cidade, Estado, País"><TextInput value={s.cidade} onChange={e => set('cidade', e.target.value)} /></Field>
          <div className="pm-dash-grid" style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <Field label="Endereço"><TextInput value={s.endereco} onChange={e => set('endereco', e.target.value)} /></Field>
            <Field label="Código postal (CEP)"><TextInput value={s.cep} onChange={e => set('cep', e.target.value)} /></Field>
          </div>
        </div>
      </Card>
      <Card style={{ padding: 22 }}>
        <h3 style={{ fontFamily: F.disp, fontSize: 19, margin: '0 0 16px' }}>Configurações regionais e reservas</h3>
        <div className="pm-dash-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Field label="Fuso horário"><TextInput value={s.fuso} onChange={e => set('fuso', e.target.value)} /></Field>
          <Field label="Moeda"><Select value={s.moeda} onChange={e => set('moeda', e.target.value)}>{['Real Brasileiro (R$)', 'Euro (€)', 'Dólar (US$)'].map(o => <option key={o}>{o}</option>)}</Select></Field>
          <Field label="Hora de check-in" hint="Entrada a partir desta hora."><TextInput value={s.checkInHora} onChange={e => set('checkInHora', e.target.value)} /></Field>
          <Field label="Hora de check-out" hint="Saída até esta hora — permite turnover no mesmo dia."><TextInput value={s.checkOutHora} onChange={e => set('checkOutHora', e.target.value)} /></Field>
          <Field label="Sinal exigido (% do total)"><NumberInput min={0} max={100} value={s.sinalPct} onChange={e => set('sinalPct', Number(e.target.value))} /></Field>
        </div>
        {/* Pagamento do valor total — opção do hóspede ao reservar no site
            (lib/precos.js configPagamentoTotal). Desconto fica a 0 até se
            decidir oferecer; parcelas = o que o site anuncia (juros do cliente). */}
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: `1px solid ${C.line}` }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14.5, fontWeight: 600, color: C.ink, cursor: 'pointer' }}>
            <input type="checkbox" checked={s.pagamentoTotalAtivo === true} onChange={e => set('pagamentoTotalAtivo', e.target.checked)} style={{ width: 18, height: 18 }} />
            Permitir que o hóspede pague o valor total ao reservar
          </label>
          <div style={{ fontSize: 12.5, color: C.inkSoft, margin: '4px 0 0 28px' }}>Desligado por padrão. Enquanto estiver ligado, todos os hóspedes deste residencial veem a opção no site.</div>
          {s.pagamentoTotalAtivo === true && (
            <div className="pm-dash-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginTop: 14 }}>
              <Field label="Desconto para pagamento total (%)" hint="0 = sem desconto. Aparece ao hóspede só se for maior que 0.">
                <NumberInput min={0} max={50} value={s.descontoPagamentoTotalPct ?? 0} onChange={e => set('descontoPagamentoTotalPct', Math.min(50, Math.max(0, Number(e.target.value) || 0)))} />
              </Field>
              <Field label="Parcelas no cartão (pagamento total)" hint="Anunciado no site como “em até Nx”. Juros por conta do cliente.">
                <NumberInput min={1} max={24} value={s.parcelasMax ?? 12} onChange={e => set('parcelasMax', Math.min(24, Math.max(1, Math.floor(Number(e.target.value) || 12))))} />
              </Field>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

/* ── Payments ── */
