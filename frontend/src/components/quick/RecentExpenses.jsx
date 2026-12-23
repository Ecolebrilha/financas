import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useDeleteExpense } from '../../hooks/useDeleteExpense';
import Card from '../Card';
import Modal from '../Modal';
import ExpenseEditForm from '../ExpenseEditForm';
import ExpenseRow from '../ExpenseRow';

// Os últimos lançamentos, na ordem em que entraram (daqui ou do Telegram):
// serve pra conferir se já lançou e corrigir na hora.
export default function RecentExpenses({ refreshKey }) {
  const showToast = useToast();
  const deleteExpense = useDeleteExpense();
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  function load() {
    // É só um apoio: se falhar, a tela de lançar continua funcionando.
    api.expenses
      .recent(5)
      .then(setItems)
      .catch(() => {});
  }
  useEffect(load, [refreshKey]);

  async function handleSave(data) {
    setSaving(true);
    try {
      await api.expenses.update(editing.id, data);
      showToast('Gasto atualizado!');
      setEditing(null);
      load();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!(await deleteExpense(editing))) return;
    setEditing(null);
    load();
  }

  if (items.length === 0) return null;
  return (
    <Card title="Últimos lançados">
      <ul className="divide-y divide-black/5 dark:divide-white/10 -my-1">
        {items.map((e) => (
          <ExpenseRow key={e.id} expense={e} onClick={() => setEditing(e)} showDate />
        ))}
      </ul>
      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onDelete={handleDelete} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}
    </Card>
  );
}
