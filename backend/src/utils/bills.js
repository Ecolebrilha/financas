const prisma = require('../db');
const { round2, sum } = require('./aggregate');
const { getCardInvoices } = require('./cards');
const { getPeriodData } = require('./periodData');

// Contas do mês: as faturas que vencem no período, quanto delas já foi
// pago ao banco/loja (InvoicePayment) e quanto ainda falta — dividido por
// pessoa —, comparado com o que os outros ainda têm que te mandar.
// O controle começa em dezembro/2026; antes disso tudo já foi acertado.
const TRACKING_START = '2026-12';

// Distribui os pagamentos de uma fatura entre as partes de cada pessoa:
// primeiro o que foi pago em nome de alguém (até a parte dele), e o resto
// (ou o que foi pago sem dono) na proporção do que cada um ainda deve.
function allocate(shares, payments) {
  const paid = new Map(shares.map((s) => [s.personId, 0]));
  let pool = 0;
  for (const p of payments) {
    const share = shares.find((s) => s.personId === p.personId);
    if (!share) {
      pool += p.amount;
      continue;
    }
    const room = share.share - paid.get(share.personId);
    const used = Math.min(room, p.amount);
    paid.set(share.personId, paid.get(share.personId) + used);
    pool += p.amount - used;
  }
  const open = shares.map((s) => ({ id: s.personId, rest: Math.max(s.share - paid.get(s.personId), 0) }));
  const openTotal = sum(open, 'rest');
  if (pool > 0 && openTotal > 0) {
    const factor = Math.min(pool / openTotal, 1);
    for (const o of open) paid.set(o.id, paid.get(o.id) + o.rest * factor);
  }
  return paid;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const dayOf = (date) => Math.floor(new Date(date).getTime() / DAY_MS);

// Quando a fatura terminou de ser paga (o pagamento que completou o total) e
// quantos dias isso foi depois do vencimento. `payments` vem por data.
function settlementOf(payments, total, dueDate) {
  let sumSoFar = 0;
  const last = payments.find((p) => {
    sumSoFar += p.amount;
    return sumSoFar >= total - 0.009;
  });
  if (!last || !(total > 0)) return { paidAt: null, lateDays: 0 };
  return { paidAt: last.date, lateDays: Math.max(dayOf(last.date) - dayOf(dueDate), 0) };
}

async function getBills(monthParam) {
  if (monthParam < TRACKING_START) return { month: monthParam, tracked: false, trackingStart: TRACKING_START };

  const [cardInvoices, data, invoicePayments, people] = await Promise.all([
    getCardInvoices(monthParam),
    getPeriodData(monthParam),
    prisma.invoicePayment.findMany({ where: { month: monthParam }, include: { person: true }, orderBy: { date: 'asc' } }),
    prisma.person.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
  ]);

  const cards = cardInvoices
    .filter((c) => c.paymentMethod.type === 'CREDIT_CARD' && c.openInvoiceTotal > 0)
    .map((c) => {
      const shares = c.byPerson
        .map((b) => ({
          personId: b.person.id,
          person: { id: b.person.id, name: b.person.name, isSelf: b.person.isSelf },
          share: round2(sum(b.items.filter((i) => !i.payrollDeducted), 'amount')),
        }))
        .filter((s) => s.share > 0);
      const total = round2(sum(shares, 'share'));
      const payments = invoicePayments.filter((p) => p.paymentMethodId === c.paymentMethod.id);
      const paidMap = allocate(shares, payments);
      const peopleRows = shares
        .map((s) => {
          const paid = round2(paidMap.get(s.personId));
          return { ...s, paid, remaining: round2(Math.max(s.share - paid, 0)) };
        })
        .sort((a, b) => (b.person.isSelf ? 1 : 0) - (a.person.isSelf ? 1 : 0) || b.share - a.share);
      const paid = round2(Math.min(sum(payments, 'amount'), total));
      return {
        id: c.paymentMethod.id,
        name: c.paymentMethod.name,
        dueDate: c.nextDueDate,
        total,
        paid,
        remaining: round2(Math.max(total - paid, 0)),
        ...settlementOf(payments, total, c.nextDueDate),
        people: peopleRows,
        payments: payments.map((p) => ({
          id: p.id,
          amount: p.amount,
          date: p.date,
          notes: p.notes,
          person: p.person ? { id: p.person.id, name: p.person.name } : null,
        })),
      };
    })
    .sort((a, b) => (a.remaining > 0 ? 0 : 1) - (b.remaining > 0 ? 0 : 1) || new Date(a.dueDate) - new Date(b.dueDate));

  // Quanto falta pagar de cada pessoa, somando todas as faturas.
  const remainingByPerson = new Map();
  for (const c of cards) {
    for (const p of c.people) remainingByPerson.set(p.personId, (remainingByPerson.get(p.personId) || 0) + p.remaining);
  }

  // O que cada um ainda tem que te mandar — mesma conta do "Gasto por
  // pessoa": tudo que gastou no período (qualquer forma de pagamento) menos
  // o que já te mandou no período.
  const others = people
    .filter((p) => !p.isSelf)
    .map((p) => {
      const spent = round2(sum(data.expenses.filter((e) => e.personId === p.id), 'amount'));
      const sent = round2(sum(data.payments.filter((x) => x.personId === p.id), 'amount'));
      const owes = round2(spent - sent);
      return {
        id: p.id,
        name: p.name,
        spent,
        sent,
        owes: Math.max(owes, 0),
        credit: owes < 0 ? round2(-owes) : 0,
        inBills: round2(remainingByPerson.get(p.id) || 0),
      };
    })
    .filter((p) => p.spent || p.sent || p.inBills);

  const self = people.find((p) => p.isSelf);
  const totalRemaining = round2(sum(cards, 'remaining'));
  const othersOwe = round2(sum(others, 'owes'));

  return {
    month: monthParam,
    tracked: true,
    cards,
    others,
    totals: {
      total: round2(sum(cards, 'total')),
      paid: round2(sum(cards, 'paid')),
      remaining: totalRemaining,
      selfRemaining: round2((self && remainingByPerson.get(self.id)) || 0),
      othersOwe,
      // Se todo mundo mandar o que deve, quanto das faturas sai do seu
      // dinheiro (negativo = sobra).
      fromPocket: round2(totalRemaining - othersOwe),
    },
  };
}

module.exports = { getBills, TRACKING_START };
