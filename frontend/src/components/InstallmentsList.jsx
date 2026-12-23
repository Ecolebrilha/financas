import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import Modal from './Modal';
import ExpenseEditForm from './ExpenseEditForm';
import { formatCurrency, formatMonthLabel } from '../lib/format';

export default function InstallmentsList({ items, onChanged }) {
  const showToast = useToast();
  const deleteExpense = useDeleteExpense();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  if (!items || items.length === 0) {
    return <p className="text-sm text-muted py-2">Nenhuma parcela em aberto.</p>;
  }

  async function openEdit(group) {
    try {
      const expense = await api.expenses.get(group.nextExpenseId);
      setEditing(expense);
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function handleSave(payload) {
    setSaving(true);
    try {
      await api.expenses.update(editing.id, payload);
      showToast('Parcela atualizada!');
      setEditing(null);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!(await deleteExpense(editing))) return;
    setEditing(null);
    onChanged?.();
  }

  return (
    <>
      <ul className="divide-y divide-black/5 dark:divide-white/10">
        {items.map((g) => (
          <li key={g.installmentGroupId}>
            <button type="button" onClick={() => openEdit(g)} className="w-full py-3 flex items-center justify-between gap-3 text-left active:opacity-60">
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{g.description}</span>
                <span className="block text-xs text-muted">
                  {g.person.name} · {g.paymentMethod.name} · {g.installmentsPaid + 1}/{g.installmentTotal}
                </span>
              </span>
              <span className="text-right shrink-0">
                <span className="block text-sm font-semibold tabular-nums">{formatCurrency(g.remainingAmount)}</span>
                <span className="block text-xs text-muted">até {formatMonthLabel(g.finalDate.slice(0, 7)).toLowerCase()}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {editing && (
        <Modal title="Próxima parcela" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onDelete={handleDelete} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}
    </>
  );
}
