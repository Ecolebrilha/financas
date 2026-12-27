const express = require('express');
const prisma = require('../db');
const { parseMonthParam, periodLabelForDate, shiftMonthKey, monthKey, localNow } = require('../utils/dates');
const { round2, sum, groupSumByEntity, groupSumByKey } = require('../utils/aggregate');
const { getOpenInstallmentGroups } = require('../utils/installments');
const { getCardInvoices } = require('../utils/cards');
const { getBills } = require('../utils/bills');
const { billingDateWhere, effectiveDate } = require('../utils/billing');
const { getPeriodData, buildWithdrawalAdvice } = require('../utils/periodData');
const { getCashOverview } = require('../utils/cashFlow');
const { getProjection } = require('../utils/projection');

const router = express.Router();

// Comparativo entre meses (para a página de histórico). Ex: /history?months=12
// Projeção com cenários hipotéticos (ex: assinar um carro) — não grava
// nada, só simula. Corpo: { months, scenarios: [...], extras: {...} }.
router.post('/projection', async (req, res) => {
  res.json(await getProjection(req.body || {}));
});

router.get('/history', async (req, res) => {
  const n = Math.min(Number(req.query.months) || 12, 36);
  const today = localNow();
  const months = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  // Uma consulta só pro intervalo inteiro, separada por mês em memória
  // (antes eram duas consultas por mês, uma depois da outra).
  const start = parseMonthParam(months[0]).start;
  const { end } = parseMonthParam(months[months.length - 1]);
  const [allExpenses, allIncomes] = await Promise.all([
    prisma.expense.findMany({ where: billingDateWhere(start, end), include: { category: true } }),
    prisma.income.findMany({ where: { date: { gte: start, lt: end } } }),
  ]);
  const results = months.map((m) => {
    const expenses = allExpenses.filter((e) => monthKey(effectiveDate(e)) === m);
    const incomes = allIncomes.filter((i) => monthKey(i.date) === m);
    return {
      month: m,
      totalExpenses: round2(sum(expenses, 'amount')),
      totalIncome: round2(sum(incomes, 'amount')),
      byCategory: groupSumByEntity(expenses, (e) => e.category, (e) => e.amount),
    };
  });
  res.json(results);
});

router.get('/', async (req, res) => {
  // "Hoje" pro Painel é o período de FATURA em que a data atual cai (dia
  // 11 a dia 10), não o mês civil — senão, entre o dia 11 e o fim do
  // mês, o padrão abriria sempre na fatura que já fechou/venceu em vez
  // da que está em aberto.
  const todayKey = periodLabelForDate(localNow());
  const monthParam = req.query.month || todayKey;
  const isFuture = monthParam > todayKey;
  const excludesPaid = monthParam === todayKey;

  // Tudo que não depende de outra coisa sai em paralelo — inclusive os
  // períodos entre hoje e o mês pedido (usados no repasse do saque) e o
  // seguinte (usado na sugestão de saque), que ficam no cache.
  const between = [];
  if (isFuture) {
    for (let k = shiftMonthKey(todayKey, 1); k <= shiftMonthKey(monthParam, 1); k = shiftMonthKey(k, 1)) between.push(k);
  }
  const [data, cash, openInstallments, invoices, bills] = await Promise.all([
    getPeriodData(monthParam),
    isFuture || excludesPaid ? getCashOverview() : null,
    getOpenInstallmentGroups(),
    getCardInvoices(monthParam),
    getBills(monthParam),
    ...between.map((k) => getPeriodData(k)),
  ]);

  // Junta a cada cartão o pagamento da fatura ao banco/loja (Contas do mês),
  // pra aba Cartões não chamar de "vencido" o que já foi pago. Fica null nos
  // meses sem esse controle e em cartão sem fatura no período.
  const billByCard = new Map((bills.cards || []).map((b) => [b.id, b]));
  const cardInvoices = invoices.map((c) => {
    const b = billByCard.get(c.paymentMethod.id);
    const pick = (x) => (x ? { total: x.total, paid: x.paid, remaining: x.remaining, paidAt: x.paidAt, lateDays: x.lateDays } : null);
    const dues = c.dues.map((d) => ({ ...d, bill: pick(b?.dues.find((x) => x.originalDueDate.getTime() === d.originalDueDate.getTime())) }));
    return { ...c, dues, bill: pick(b) };
  });

  // Pra período futuro, o que passa de um mês pro outro não é o saldo por
  // competência: a dívida do mês anterior você sempre paga, então só pesa
  // no mês seguinte o repasse do saque no limite do cartão (opção
  // recomendada) que cobriu a falta. O ponto de partida é a falta REAL da
  // tela Caixa (dinheiro em conta + Flash), não o saldo por competência.
  let carryOver = 0;
  if (isFuture) {
    const dues = new Map();
    const schedule = (advice, fromKey) => {
      const { total, perInstallment, installments } = advice.options[advice.recommended];
      for (let n = 1; n <= installments; n += 1) {
        const key = shiftMonthKey(fromKey, n);
        dues.set(key, round2((dues.get(key) || 0) + (installments === 1 ? total : perInstallment)));
      }
    };
    if (cash.withdrawal) schedule(cash.withdrawal, todayKey);

    let cursor = shiftMonthKey(todayKey, 1);
    let guard = 0;
    while (cursor <= monthParam && guard < 36) {
      const due = dues.get(cursor) || 0;
      if (cursor === monthParam) {
        carryOver = round2(-due);
        break;
      }
      const cursorData = await getPeriodData(cursor);
      const after = round2(cursorData.balance - due);
      if (after < 0) schedule(await buildWithdrawalAdvice(round2(-after), cursor), cursor);
      cursor = shiftMonthKey(cursor, 1);
      guard += 1;
    }
  }
  // No período em aberto o saldo é o da tela Caixa (dinheiro de verdade:
  // o que já foi pago na hora já saiu do bolso, o saldo em conta entra no
  // lugar do salário já recebido), pra Painel e Caixa nunca discordarem.
  // O detalhe continua listando tudo, com a diferença em "cashAdjustment".
  const periodExpenses = round2((excludesPaid ? data.selfExpensesCard : data.selfExpenses) + data.abatements);
  const accrualBalance = excludesPaid ? round2(data.income - periodExpenses) : data.balance;
  const periodBalance = excludesPaid ? cash.result.finalWithOthers : data.balance;
  const cashAdjustment = excludesPaid ? round2(periodBalance - accrualBalance) : 0;
  const projectedBalance = round2(carryOver + data.balance);
  const headlineBalance = isFuture ? projectedBalance : periodBalance;

  // Quando o saldo fica negativo, sugere como sacar a diferença no limite
  // do cartão (ver buildWithdrawalAdvice).
  const cardWithdrawal = excludesPaid ? cash.withdrawal : headlineBalance < 0 ? await buildWithdrawalAdvice(round2(Math.abs(headlineBalance)), monthParam) : null;


  res.json({
    month: monthParam,
    period: { start: data.start, end: new Date(data.end.getTime() - 1) },
    totals: {
      expenses: periodExpenses,
      expensesImmediate: data.selfExpensesImmediate,
      expensesCard: data.selfExpensesCard,
      householdExpenses: data.householdExpenses,
      income: data.income,
      incomeRegular: data.incomeRegular,
      incomeFromOthers: data.incomeFromOthers,
      balance: periodBalance,
      paidExcluded: excludesPaid,
      abatements: data.abatements,
      cashAdjustment,
      cashAdjustmentDetail: excludesPaid
        ? {
            receivedIncomes: cash.reconciliation.receivedIncomes,
            receivedIncomesTotal: cash.reconciliation.receivedIncomesTotal,
            accountBalance: cash.account.balance,
            accountUpdatedAt: cash.account.updatedAt,
            flashCarry: cash.reconciliation.flashCarry,
            separateItems: cash.separate.items,
            separateTotal: cash.separate.total,
          }
        : null,
      isFuture,
      projectedBalance: isFuture ? projectedBalance : periodBalance,
      carryOver: isFuture ? carryOver : 0,
    },
    expenses: data.expenses,
    incomes: data.incomes,
    incomesForBalance: data.incomesForBalance,
    payments: data.payments,
    skippedPayments: data.skippedPayments,
    byPerson: groupSumByEntity(data.expenses, (e) => e.person, (e) => e.amount),
    owedByPerson: data.owedByPerson,
    byPaymentMethod: groupSumByEntity(data.expenses, (e) => e.paymentMethod, (e) => e.amount),
    byCategory: groupSumByEntity(data.expenses, (e) => e.category, (e) => e.amount),
    incomeByType: groupSumByKey(data.incomes, (i) => i.type, (i) => i.amount),
    recurringExpenses: data.expenses.filter((e) => e.recurringTemplateId).concat(data.skippedExpenses),
    recurringIncomes: data.incomes.filter((i) => i.recurringIncomeId).concat(data.skippedIncomes),
    openInstallments,
    cardInvoices,
    cardWithdrawal,
    expenseCount: data.expenses.length,
    incomeCount: data.incomes.length,
  });
});

module.exports = router;
