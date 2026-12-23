import { api } from '../api/client';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../lib/format';

// Exclusão de gasto, igual em todas as telas. Parcela pergunta se é só ela
// ou ela e as próximas; gasto fixo é "pular este mês" (o backend zera o
// lançamento, porque o fixo seria gerado de novo). Devolve true se apagou.
export function useDeleteExpense() {
  const confirm = useConfirm();
  const showToast = useToast();

  return async function deleteExpense(expense) {
    const what = `${expense.description} · ${formatCurrency(expense.amount)}`;
    let choice;
    if (expense.installmentGroupId) {
      choice = await confirm({
        title: 'Apagar parcela?',
        message: `${what} (parcela ${expense.installmentNumber} de ${expense.installmentTotal})`,
        options: [
          { value: 'one', label: 'Só esta parcela', danger: true },
          { value: 'group', label: 'Esta e todas as próximas', danger: true },
        ],
      });
    } else if (expense.recurringTemplateId) {
      choice = await confirm({
        title: 'Pular este gasto fixo neste mês?',
        message: `${what}. Nos próximos meses ele continua normal. Pra parar de vez, use Mais → Gastos fixos → Pausar.`,
        options: [{ value: 'one', label: 'Pular só este mês', danger: true }],
      });
    } else {
      choice = await confirm({
        title: 'Apagar este gasto?',
        message: what,
        options: [{ value: 'one', label: 'Apagar', danger: true }],
      });
    }
    if (!choice) return false;
    try {
      await api.expenses.remove(expense.id, choice === 'group' ? { scope: 'group' } : undefined);
      showToast(expense.recurringTemplateId ? 'Pulado neste mês.' : choice === 'group' ? 'Parcelas apagadas.' : 'Gasto apagado.');
      return true;
    } catch (e) {
      showToast(e.message, 'error');
      return false;
    }
  };
}
