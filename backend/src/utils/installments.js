const crypto = require('crypto');
const prisma = require('../db');
const { addMonths, monthsBetween, sameDay, startOfMonth, localNow } = require('./dates');
const { effectiveDate } = require('./billing');
const { cached } = require('./cache');

// Cria um gasto único, ou, se for parcelado com geração automática marcada,
// cria uma linha por parcela (mês a mês) compartilhando installmentGroupId.
// Todas guardam a data real da compra; o que anda mês a mês é a billingDate.
async function createExpenseWithInstallments(data) {
  const { installmentTotal, installmentNumber, generateFuture, date, billingDate, ...rest } = data;

  const total = installmentTotal || null;
  const startNumber = installmentNumber || (total ? 1 : null);

  if (!total || total <= 1 || !generateFuture) {
    return prisma.expense.create({
      data: {
        ...rest,
        date,
        billingDate: billingDate || null,
        installmentTotal: total,
        installmentNumber: startNumber,
      },
    });
  }

  const groupId = crypto.randomUUID();
  const rows = [];
  for (let n = startNumber; n <= total; n++) {
    const monthsAhead = n - startNumber;
    rows.push({
      ...rest,
      date,
      // A fatura prevista informada (ou, sem ela, a data da compra) vale só
      // pra parcela atual; as futuras seguem a progressão mensal, senão
      // todas cairiam empilhadas na fatura da primeira.
      billingDate: monthsAhead > 0 ? addMonths(billingDate || date, monthsAhead) : billingDate || null,
      installmentGroupId: groupId,
      installmentNumber: n,
      installmentTotal: total,
    });
  }
  await prisma.expense.createMany({ data: rows });
  return prisma.expense.findMany({
    where: { installmentGroupId: groupId },
    orderBy: { installmentNumber: 'asc' },
    include: { person: true, paymentMethod: true, category: true },
  });
}

// Corrige a data da compra em todas as parcelas do grupo. Por padrão cada
// parcela continua na fatura em que já está. Com `recalcInvoices` (a compra foi
// lançada no dia errado), as faturas acompanham a data nova, mantendo a
// distância em meses; fatura prevista escolhida à mão (dia 1) não se mexe.
// Devolve as gravações, pra quem chama rodar numa transação só.
async function purchaseDateUpdates(installmentGroupId, date, { recalcInvoices = false } = {}) {
  const rows = await prisma.expense.findMany({ where: { installmentGroupId }, orderBy: { installmentNumber: 'asc' } });
  const oldDate = rows[0].date;
  return rows.map((row) => {
    let billingDate = effectiveDate(row);
    const chosenByHand = row.billingDate?.getUTCDate() === 1 && oldDate.getUTCDate() !== 1;
    if (recalcInvoices && !chosenByHand) billingDate = addMonths(date, monthsBetween(oldDate, billingDate));
    return prisma.expense.update({ where: { id: row.id }, data: { date, billingDate: sameDay(billingDate, date) ? null : billingDate } });
  });
}

// Lista, por grupo de parcelamento, quanto ainda falta pagar (parcelas com
// fatura no mês atual ou em meses futuros) e quando termina.
function getOpenInstallmentGroups(referenceDate) {
  if (referenceDate) return computeOpenInstallmentGroups(referenceDate);
  const now = localNow();
  return cached(`installments:${now.getUTCFullYear()}-${now.getUTCMonth()}`, () => computeOpenInstallmentGroups(now));
}

async function computeOpenInstallmentGroups(referenceDate = localNow()) {
  const refStart = startOfMonth(referenceDate.getUTCFullYear(), referenceDate.getUTCMonth());

  const rows = await prisma.expense.findMany({
    where: { installmentGroupId: { not: null } },
    include: { person: true, paymentMethod: true, category: true },
    orderBy: [{ installmentGroupId: 'asc' }, { installmentNumber: 'asc' }],
  });

  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.installmentGroupId)) groups.set(row.installmentGroupId, []);
    groups.get(row.installmentGroupId).push(row);
  }

  const result = [];
  for (const [groupId, items] of groups) {
    const remaining = items.filter((i) => effectiveDate(i) >= refStart);
    if (remaining.length === 0) continue;
    const last = items[items.length - 1];
    const first = items[0];
    result.push({
      installmentGroupId: groupId,
      // Parcela mais próxima ainda em aberto — usada pra editar/apagar
      // o grupo a partir dela (mesma regra de "apaga esta e as futuras"
      // já usada no resto do app).
      nextExpenseId: remaining[0].id,
      description: first.description,
      person: first.person,
      paymentMethod: first.paymentMethod,
      category: first.category,
      installmentTotal: first.installmentTotal,
      installmentAmount: first.amount,
      installmentsPaid: first.installmentTotal - remaining.length,
      installmentsRemaining: remaining.length,
      remainingAmount: Math.round((remaining.reduce((s, i) => s + i.amount, 0) + Number.EPSILON) * 100) / 100,
      finalDate: effectiveDate(last),
    });
  }

  return result.sort((a, b) => new Date(a.finalDate) - new Date(b.finalDate));
}

module.exports = { createExpenseWithInstallments, purchaseDateUpdates, getOpenInstallmentGroups };
