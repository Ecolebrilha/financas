import { api } from '../api/client';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { formatCurrency } from '../lib/format';

// Mesma ideia do useDeleteExpense, pra receita. Devolve true se apagou.
export function useDeleteIncome() {
  const confirm = useConfirm();
  const showToast = useToast();

  return async function deleteIncome(income) {
    const isFixed = !!income.recurringIncomeId;
    const what = `${income.description} · ${formatCurrency(income.amount)}`;
    const ok = await confirm({
      title: isFixed ? 'Pular esta receita fixa neste mês?' : 'Apagar esta receita?',
      message: isFixed ? `${what}. Nos próximos meses ela continua normal. Pra parar de vez, use Mais → Receitas fixas → Pausar.` : what,
      options: [{ value: true, label: isFixed ? 'Pular só este mês' : 'Apagar', danger: true }],
    });
    if (!ok) return false;
    try {
      await api.incomes.remove(income.id);
      showToast(isFixed ? 'Pulada neste mês.' : 'Receita apagada.');
      return true;
    } catch (e) {
      showToast(e.message, 'error');
      return false;
    }
  };
}
