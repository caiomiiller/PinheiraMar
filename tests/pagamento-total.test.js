import { describe, it, expect } from 'vitest';
import { configPagamentoTotal, valorPagamento } from '../src/lib/precos.js';
import { validarPedido, montarReservas } from '../src/lib/reservas.js';
import { aplicarDesfechoPagamento } from '../api/mp-webhook.js';
import { montarPreferencia } from '../server/mercadopago.js';
import { parametrosEmail } from '../server/email.js';
import { estado, reserva, HOJE, AGORA } from './fixtures.js';

const pedido = (extra = {}) => ({
  itens: [{ apartamentoId: 'a1', hospedes: 2 }], checkIn: '2027-01-10', checkOut: '2027-01-13',
  hospede: { nome: 'Ana Souza', email: 'ana@exemplo.com', telefone: '(48) 99999-0000' }, ...extra,
});
const opts = { agora: AGORA, hoje: HOJE };
const montar = (e, p) => montarReservas(e, p, validarPedido(e, p, opts), { agoraISO: new Date(AGORA).toISOString(), hoje: HOJE });
const comResidencial = (campos) => { const e = estado(); e.residenciais = e.residenciais.map(r => ({ ...r, ...campos })); return e; };
const soma = (r) => r.precoTabela + r.extras.reduce((s, x) => s + x.qtd * x.preco, 0);

describe('configuração do pagamento total', () => {
  it('por omissão: desligado, sem desconto, 12 parcelas', () => {
    expect(configPagamentoTotal({})).toEqual({ ativo: false, descontoPct: 0, parcelasMax: 12 });
    expect(configPagamentoTotal({ pagamentoTotalAtivo: true }).ativo).toBe(true);
    expect(configPagamentoTotal({ descontoPagamentoTotalPct: 90 }).descontoPct).toBe(50);
  });
  it('valorPagamento: sinal, total e total com desconto', () => {
    const orc = { total: 1000, sinal: 500 };
    expect(valorPagamento(orc, 'sinal')).toEqual({ modo: 'sinal', valor: 500, desconto: 0, totalFinal: 1000 });
    expect(valorPagamento(orc, 'total')).toEqual({ modo: 'total', valor: 1000, desconto: 0, totalFinal: 1000 });
    expect(valorPagamento(orc, 'total', 5)).toEqual({ modo: 'total', valor: 950, desconto: 50, totalFinal: 950 });
  });
});

describe('montarReservas com o valor total', () => {
  it('sem escolha: igual a antes (sinal, sem modoPagamento)', () => {
    const m = montar(estado(), pedido());
    expect(m.modoPagamento).toBe('sinal');
    expect(m.reservas[0].modoPagamento).toBeUndefined();
    expect(m.sinal).toBeLessThan(m.total);
  });
  it('total: cobra o total agora e marca a reserva', () => {
    const m = montar(comResidencial({ pagamentoTotalAtivo: true }), pedido({ modoPagamento: 'total' }));
    expect(m.modoPagamento).toBe('total');
    expect(m.sinal).toBe(m.total);
    expect(m.reservas[0].modoPagamento).toBe('total');
    expect(m.reservas[0].sinal).toBe(m.total);
  });
  it('total com desconto: linha negativa nos extras, repartida na reserva conjunta', () => {
    const e = comResidencial({ pagamentoTotalAtivo: true, descontoPagamentoTotalPct: 5 });
    const base = montar(e, pedido({ itens: [{ apartamentoId: 'a1', hospedes: 4 }, { apartamentoId: 'a2', hospedes: 3 }] }));
    const m = montar(e, pedido({ itens: [{ apartamentoId: 'a1', hospedes: 4 }, { apartamentoId: 'a2', hospedes: 3 }], modoPagamento: 'total' }));
    const [r1, r2] = m.reservas;
    expect(m.desconto).toBe(Math.round(base.total * 5) / 100);
    expect(m.total).toBe(Math.round((base.total - m.desconto) * 100) / 100);
    expect(Math.round((r1.total + r2.total) * 100) / 100).toBe(m.total);
    expect(r1.extras.some(x => x.tipo === 'desconto' && x.preco < 0)).toBe(true);
    // a soma dos extras continua a dar o total de cada metade (o painel conta assim)
    expect(soma(r1)).toBeCloseTo(r1.total, 2);
    expect(soma(r2)).toBeCloseTo(r2.total, 2);
    expect(r1.sinal).toBe(m.total);
  });
  it('residencial sem a opção (padrão): fica no sinal mesmo que o pedido diga total', () => {
    const m = montar(estado(), pedido({ modoPagamento: 'total' }));
    expect(m.modoPagamento).toBe('sinal');
    expect(m.sinal).toBeLessThan(m.total);
  });
});

describe('webhook e Mercado Pago', () => {
  const grupoTotal = () => [reserva({ id: 't1', status: 'pendente', sinal: 1200, total: 1200, modoPagamento: 'total', mpValorCobrado: 1200, pagamentoRef: 't1', expiraEm: '2026-11-20T15:30:00Z' })];
  it('pagou o total: fica Confirmado e regista "(total)"', () => {
    const d = aplicarDesfechoPagamento(grupoTotal(), 't1', { id: 7, status: 'approved', transaction_amount: 1200 }, '2026-11-20T15:10:00.000Z');
    expect(d.reservas[0].status).toBe('confirmado');
    expect(d.reservas[0].valorPago).toBe(1200);
    expect(d.reservas[0].registrosPagamento.at(-1).descricao).toMatch(/\(total\)/);
  });
  it('pagou menos no modo total: não confirma', () => {
    const d = aplicarDesfechoPagamento(grupoTotal(), 't1', { id: 7, status: 'approved', transaction_amount: 600 }, '2026-11-20T15:10:00.000Z');
    expect(d.divergente).toBe(true);
    expect(d.reservas[0].status).toBe('pendente');
  });
  it('parcelas só quando pedidas', () => {
    const base = { reservaId: 'x', valor: 100, base: 'https://site' };
    expect(montarPreferencia(base).payment_methods.installments).toBeUndefined();
    expect(montarPreferencia({ ...base, parcelas: 12 }).payment_methods.installments).toBe(12);
  });
  it('e-mail: total pago diz que não há nada a pagar no check-in', () => {
    const r = reserva({ status: 'confirmado', total: 1200, sinal: 1200, valorPago: 1200, modoPagamento: 'total' });
    const p = parametrosEmail([{ reserva: r, apt: { nome: 'Apto 1' } }], { nome: 'Residencial Teste', sinalPct: 50 });
    expect(p.rotulo_sinal).toBe('Pago (valor total)');
    expect(p.mensagem).toMatch(/Não há nada a pagar no check-in/);
    expect(p.restante_fmt).toMatch(/0,00/);
  });
});
