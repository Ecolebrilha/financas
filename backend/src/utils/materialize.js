const { invoicePeriodForMonthParam, addMonths } = require('./dates');
const { materializeRecurringForMonth } = require('./recurring');
const { materializeRecurringIncomeForMonth } = require('./recurringIncome');

// Garante que os fixos (gastos e receitas) dos dois meses civis que um
// período de fatura cobre já existam, inclusive em períodos futuros. Quem lê
// lançamentos de um período precisa esperar isto antes de consultar o banco;
// senão a primeira visita ao mês sai sem os fixos (e fica assim no cache).
async function materializePeriod(monthParam) {
  const { year, monthIndex } = invoicePeriodForMonthParam(monthParam);
  const previous = addMonths(new Date(Date.UTC(year, monthIndex, 1)), -1);
  await Promise.all([
    materializeRecurringForMonth(year, monthIndex),
    materializeRecurringIncomeForMonth(year, monthIndex),
    materializeRecurringForMonth(previous.getUTCFullYear(), previous.getUTCMonth()),
    materializeRecurringIncomeForMonth(previous.getUTCFullYear(), previous.getUTCMonth()),
  ]);
}

module.exports = { materializePeriod };
