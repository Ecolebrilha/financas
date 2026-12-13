const prisma = require('../db');
const { clampDay, startOfMonth, endOfMonthExclusive } = require('./dates');
const { cached } = require('./cache');

// Garante que os gastos fixos/recorrentes ativos tenham uma linha de Expense
// gerada para o mês (year/monthIndex) informado. Idempotente: não duplica se
// já existe um lançamento daquele template naquele mês.
async function materializeRecurringForMonth(year, monthIndex) {
  // Uma vez por mês civil até a próxima gravação (ver utils/cache.js) —
  // e chamadas simultâneas pro mesmo mês esperam a mesma execução, sem
  // risco de criar o mesmo fixo duas vezes.
  return cached(`materialize:expense:${year}-${monthIndex}`, () => doMaterialize(year, monthIndex), 10 * 60 * 1000);
}

async function doMaterialize(year, monthIndex) {
  const templates = await prisma.recurringExpense.findMany({ where: { active: true } });
  const monthStart = startOfMonth(year, monthIndex);
  const monthEnd = endOfMonthExclusive(year, monthIndex);
  const targetYm = year * 12 + monthIndex;

  const due = templates.filter((t) => {
    const start = new Date(t.startDate);
    if (targetYm < start.getUTCFullYear() * 12 + start.getUTCMonth()) return false;
    if (t.endDate) {
      const end = new Date(t.endDate);
      if (targetYm > end.getUTCFullYear() * 12 + end.getUTCMonth()) return false;
    }
    return true;
  });
  if (due.length === 0) return 0;

  // Uma consulta só pra saber quais já existem no mês (antes era uma por
  // template, uma depois da outra — o grosso da demora do Painel).
  const existing = await prisma.expense.findMany({
    where: { recurringTemplateId: { in: due.map((t) => t.id) }, date: { gte: monthStart, lt: monthEnd } },
    select: { recurringTemplateId: true },
  });
  const done = new Set(existing.map((e) => e.recurringTemplateId));
  const rows = due
    .filter((t) => !done.has(t.id))
    .map((t) => ({
      description: t.description,
      amount: t.amount,
      date: new Date(Date.UTC(year, monthIndex, clampDay(year, monthIndex, t.dayOfMonth || 1))),
      personId: t.personId,
      paymentMethodId: t.paymentMethodId,
      categoryId: t.categoryId,
      notes: t.notes,
      recurringTemplateId: t.id,
    }));
  if (rows.length > 0) await prisma.expense.createMany({ data: rows });
  return rows.length;
}

module.exports = { materializeRecurringForMonth };
