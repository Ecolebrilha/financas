const prisma = require('../db');
const { clampDay, lastBusinessDayOfMonth, startOfMonth, endOfMonthExclusive } = require('./dates');
const { cached } = require('./cache');

// Mesma ideia de materializeRecurringForMonth (gastos fixos), mas pra
// receitas fixas (salário, Flash, etc). Idempotente: não duplica se já
// existe uma receita daquele template naquele mês.
async function materializeRecurringIncomeForMonth(year, monthIndex) {
  return cached(`materialize:income:${year}-${monthIndex}`, () => doMaterialize(year, monthIndex), 10 * 60 * 1000);
}

async function doMaterialize(year, monthIndex) {
  const templates = await prisma.recurringIncome.findMany({ where: { active: true } });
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

  const existing = await prisma.income.findMany({
    where: { recurringIncomeId: { in: due.map((t) => t.id) }, date: { gte: monthStart, lt: monthEnd } },
    select: { recurringIncomeId: true },
  });
  const done = new Set(existing.map((i) => i.recurringIncomeId));
  const rows = due
    .filter((t) => !done.has(t.id))
    .map((t) => ({
      description: t.description,
      amount: t.amount,
      date: t.lastBusinessDay
        ? lastBusinessDayOfMonth(year, monthIndex)
        : new Date(Date.UTC(year, monthIndex, clampDay(year, monthIndex, t.dayOfMonth || 1))),
      personId: t.personId,
      type: t.type,
      notes: t.notes,
      recurringIncomeId: t.id,
    }));
  if (rows.length > 0) await prisma.income.createMany({ data: rows });
  return rows.length;
}

module.exports = { materializeRecurringIncomeForMonth };
