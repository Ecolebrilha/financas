import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { IncomeForm } from '../IncomesManager';
import { formatCurrency } from '../../lib/format';

export default function IncomeQuickForm() {
  const showToast = useToast();
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  async function undo(income) {
    try {
      await api.incomes.remove(income.id);
      showToast('Receita desfeita.');
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function handleSubmit(data) {
    setSaving(true);
    try {
      const income = await api.incomes.create(data);
      showToast(`Receita lançada: ${income.description}, ${formatCurrency(income.amount)}`, 'success', {
        label: 'Desfazer',
        onClick: () => undo(income),
      });
      setFormKey((k) => k + 1);
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Pra dinheiro que entra de vez em quando. Salário e Flash já entram sozinhos pelas{' '}
        <Link to="/config/receitas-fixas" className="text-accent font-medium">
          receitas fixas
        </Link>
        .
      </p>
      <IncomeForm key={formKey} onSubmit={handleSubmit} saving={saving} submitLabel="Lançar receita" />
    </div>
  );
}
