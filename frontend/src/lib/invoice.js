import { formatDateShort, formatMonthLabel } from './format';

const clampDay = (y, m, day) => Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());

// Em qual fatura uma compra cai — espelha backend/src/utils/billing.js, só
// pra avisar na hora de lançar. `date` é "YYYY-MM-DD"; `billingMonth`
// ("YYYY-MM") é a "fatura prevista" escolhida à mão, se houver.
export function invoiceHint(method, date, billingMonth) {
  if (method?.type !== 'CREDIT_CARD' || !date) return null;
  const [y, m, d] = (billingMonth ? `${billingMonth}-01` : date).split('-').map(Number);
  let due;
  if (method.dueDateFollowsPurchase) {
    const shift = billingMonth ? 0 : 1;
    const first = new Date(Date.UTC(y, m - 1 + shift, 1));
    due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), clampDay(first.getUTCFullYear(), first.getUTCMonth(), d)));
  } else {
    const dueDay = method.dueDay || 10;
    const shift = d <= clampDay(y, m - 1, dueDay) ? 0 : 1;
    const first = new Date(Date.UTC(y, m - 1 + shift, 1));
    due = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), clampDay(first.getUTCFullYear(), first.getUTCMonth(), dueDay)));
  }
  return `Cai na fatura de ${formatMonthLabel(due.toISOString().slice(0, 7)).toLowerCase()} (vence ${formatDateShort(due)})`;
}
