const prisma = require('../db');
const { clampDay, monthsBetween, parseMonthParam, periodLabelForDate, shiftMonthKey, PRIMARY_CYCLE_DAY } = require('./dates');
const { cached } = require('./cache');

// Parcela que cai na fatura `month` (só faz sentido com installmentTotal).
function installmentAt(template, month) {
  return template.installmentStart + monthsBetween(parseMonthParam(template.startMonth).start, parseMonthParam(month).start);
}

function isDue(template, month) {
  if (month < template.startMonth) return false;
  return !template.installmentTotal || installmentAt(template, month) <= template.installmentTotal;
}

function notesFor(template, month) {
  if (!template.installmentTotal) return template.description;
  return `parcela ${installmentAt(template, month)}/${template.installmentTotal} de ${template.description}`;
}

// O período vai do dia 11 ao dia 10: do 11 em diante, o dia pertence ao mês
// civil anterior ao da fatura.
function dateFor(template, month) {
  const { year, monthIndex } = parseMonthParam(template.dayOfMonth > PRIMARY_CYCLE_DAY ? shiftMonthKey(month, -1) : month);
  return new Date(Date.UTC(year, monthIndex, clampDay(year, monthIndex, template.dayOfMonth)));
}

// "parcela 2/24 de empréstimo" -> "emprestimo", pra reconhecer o mesmo
// abatimento lançado à mão, qualquer que seja a parcela.
function descriptionKey(notes) {
  return String(notes || '')
    .replace(/parcela\s+\d+\s*\/\s*\d+\s*(?:d[eoa]s?\s+)?/i, '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

const periodOfPayment = (payment) => payment.month || periodLabelForDate(payment.date);

// Garante um Payment de cada abatimento fixo ativo na fatura `month`.
// Idempotente: o par (recurringPaymentId, recurringMonth) é único no banco.
function materializeRecurringPayments(month) {
  return cached(`materialize:payment:${month}`, () => doMaterialize(month), 10 * 60 * 1000);
}

async function doMaterialize(month) {
  const templates = await prisma.recurringPayment.findMany({ where: { active: true } });
  const due = templates.filter((t) => isDue(t, month));
  if (due.length === 0) return 0;

  const existing = await prisma.payment.findMany({
    where: { recurringPaymentId: { in: due.map((t) => t.id) }, recurringMonth: month },
    select: { recurringPaymentId: true },
  });
  const done = new Set(existing.map((p) => p.recurringPaymentId));
  const rows = due
    .filter((t) => !done.has(t.id))
    .map((t) => ({
      personId: t.personId,
      amount: t.amount,
      date: dateFor(t, month),
      notes: notesFor(t, month),
      selfCovers: t.selfCovers,
      month,
      recurringPaymentId: t.id,
      recurringMonth: month,
    }));
  if (rows.length === 0) return 0;
  const { count } = await prisma.payment.createMany({ data: rows, skipDuplicates: true });
  return count;
}

module.exports = {
  installmentAt,
  isDue,
  notesFor,
  dateFor,
  descriptionKey,
  periodOfPayment,
  materializeRecurringPayments,
};
