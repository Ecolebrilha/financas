const prisma = require('../db');
const { shiftMonthKey, invoicePeriodForMonthParam } = require('./dates');
const { round2, sum } = require('./aggregate');
const { matchesInvoicePeriod } = require('./billing');

// Teto de gastos: compara os SEUS gastos do dia a dia (avulsos) de cada
// categoria com o limite definido. Gasto fixo recorrente e parcela ficam
// de fora do teto — já são compromisso firmado — e aparecem como
// "compromissos" do período. Descontado em folha não entra em nada.

const isDaily = (e) => !e.recurringTemplateId && !(e.installmentTotal > 1);

function toItem(e) {
  return {
    id: e.id,
    description: e.description,
    amount: e.amount,
    date: e.date,
    paymentMethod: e.paymentMethod?.name ?? null,
    installmentNumber: e.installmentNumber,
    installmentTotal: e.installmentTotal,
  };
}

async function ownExpenses() {
  return prisma.expense.findMany({
    where: { person: { isSelf: true }, payrollDeducted: false },
    include: { paymentMethod: true, category: true },
    orderBy: { date: 'asc' },
  });
}

async function getBudgetOverview(monthParam) {
  const [budgets, categories, expenses, recurringIncomes] = await Promise.all([
    prisma.budget.findMany(),
    prisma.category.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    ownExpenses(),
    prisma.recurringIncome.findMany({ where: { active: true } }),
  ]);
  const { start, end } = invoicePeriodForMonthParam(monthParam);

  const inPeriod = expenses.filter((e) => matchesInvoicePeriod(e, monthParam));
  const daily = inPeriod.filter(isDaily);
  const fixed = inPeriod.filter((e) => e.recurringTemplateId);
  const installments = inPeriod.filter((e) => !e.recurringTemplateId && e.installmentTotal > 1);

  // Média dos 3 períodos anteriores — referência de quanto você costuma
  // gastar em cada categoria (só gastos do dia a dia).
  const historyKeys = [1, 2, 3].map((n) => shiftMonthKey(monthParam, -n));
  const historyByCategory = new Map();
  for (const key of historyKeys) {
    for (const e of expenses) {
      if (!isDaily(e) || !matchesInvoicePeriod(e, key)) continue;
      historyByCategory.set(e.categoryId, (historyByCategory.get(e.categoryId) || 0) + e.amount);
    }
  }

  const budgetByCategory = new Map(budgets.map((b) => [b.categoryId, b]));
  const rows = categories
    .map((c) => {
      const items = daily.filter((e) => e.categoryId === c.id);
      const budget = budgetByCategory.get(c.id);
      return {
        categoryId: c.id,
        name: c.name,
        icon: c.icon,
        color: c.color,
        limit: budget ? budget.monthlyLimit : null,
        notes: budget?.notes ?? null,
        spent: round2(sum(items, 'amount')),
        average: round2((historyByCategory.get(c.id) || 0) / historyKeys.length),
        items: items.map(toItem),
      };
    })
    .filter((r) => r.limit !== null || r.spent !== 0 || r.average !== 0);

  const budgeted = rows.filter((r) => r.limit !== null);
  const limitsTotal = round2(sum(budgeted, 'limit'));
  const fixedTotal = round2(sum(fixed, 'amount'));
  const installmentsTotal = round2(sum(installments, 'amount'));
  const incomeTotal = round2(sum(recurringIncomes, 'amount'));

  return {
    month: monthParam,
    period: { start, end: new Date(end.getTime() - 1) },
    income: {
      items: recurringIncomes.map((i) => ({ id: i.id, description: i.description, amount: i.amount })),
      total: incomeTotal,
    },
    commitments: {
      fixed: fixed.map(toItem),
      fixedTotal,
      installments: installments.map(toItem),
      installmentsTotal,
      total: round2(fixedTotal + installmentsTotal),
    },
    categories: rows,
    totals: {
      limits: limitsTotal,
      spentInBudgets: round2(sum(budgeted, 'spent')),
      spentOutsideBudgets: round2(sum(rows.filter((r) => r.limit === null), 'spent')),
      spent: round2(sum(rows, 'spent')),
    },
    // Quanto sobra da renda fixa depois dos compromissos e de TODOS os
    // tetos cheios — se for negativo, os tetos não cabem nesse período.
    slack: round2(incomeTotal - fixedTotal - installmentsTotal - limitsTotal),
  };
}

// Quanto já foi gasto (dia a dia) numa categoria no período — usado pelo
// bot do Telegram pra avisar como está o teto depois de lançar.
async function getCategoryStatus(categoryId, monthParam) {
  const budget = await prisma.budget.findUnique({ where: { categoryId } });
  if (!budget) return null;
  const expenses = await prisma.expense.findMany({
    where: { categoryId, person: { isSelf: true }, payrollDeducted: false, recurringTemplateId: null },
    include: { paymentMethod: true },
  });
  const spent = round2(sum(expenses.filter((e) => isDaily(e) && matchesInvoicePeriod(e, monthParam)), 'amount'));
  return { limit: budget.monthlyLimit, spent };
}

module.exports = { getBudgetOverview, getCategoryStatus };
