import { formatDateShort, formatMonthLabel, toInputDate, toInputMonth } from './format';

const clampDay = (y, m, day) => Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());

// Vencimento da fatura em que um gasto cai — espelha
// backend/src/utils/billing.js. As datas são "YYYY-MM-DD"; `billingDate` é a
// data de cobrança do gasto, se ele tiver uma diferente da compra.
function invoiceDue(method, date, billingDate) {
  const [y, m, d] = (billingDate || date).split('-').map(Number);
  let due;
  if (method?.dueDateFollowsPurchase) {
    // Vence sempre no dia da compra; a data de cobrança só diz o mês.
    const purchaseDay = Number(date.slice(8, 10));
    const first = new Date(Date.UTC(y, m - 1 + (billingDate ? 0 : 1), 1));
    due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), clampDay(first.getUTCFullYear(), first.getUTCMonth(), purchaseDay)));
  } else {
    const dueDay = method?.dueDay || 10;
    const shift = d <= clampDay(y, m - 1, dueDay) ? 0 : 1;
    const first = new Date(Date.UTC(y, m - 1 + shift, 1));
    due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), clampDay(first.getUTCFullYear(), first.getUTCMonth(), dueDay)));
  }
  return due;
}

// Mês ("YYYY-MM") da fatura de um gasto já lançado.
export function invoiceMonth(method, expense) {
  const billingDate = expense.billingDate ? toInputDate(expense.billingDate) : null;
  return toInputMonth(invoiceDue(method, toInputDate(expense.date), billingDate));
}

// Aviso de em qual fatura a compra cai, na hora de lançar ou editar. A data é
// a que vale pra essa fatura, se você mudou o vencimento só dela.
export function invoiceHint(method, date, billingDate) {
  if (method?.type !== 'CREDIT_CARD' || !date) return null;
  const due = invoiceDue(method, date, billingDate);
  const change = method.dueDateChanges?.find((c) => toInputDate(c.originalDate) === toInputDate(due));
  return `Cai na fatura de ${formatMonthLabel(toInputMonth(due)).toLowerCase()} (vence ${formatDateShort(change?.dueDate || due)})`;
}
