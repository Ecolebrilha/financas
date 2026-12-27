import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { formatDateShort, formatWeekday, nextBusinessDay, toInputDate } from '../lib/format';
import Modal from './Modal';
import { DateField, PrimaryButton } from './fields';

// Muda o vencimento de uma fatura só. `due` traz a data que vale (`dueDate`)
// e a de sempre (`originalDueDate`), que identifica a fatura.
export default function DueDateModal({ card, due, onClose, onSaved }) {
  const showToast = useToast();
  const original = toInputDate(due.originalDueDate);
  const current = toInputDate(due.dueDate);
  const businessDay = nextBusinessDay(original);
  // Caiu no fim de semana e ainda não foi mudada: já sugere o próximo dia útil.
  const [date, setDate] = useState(current === original ? businessDay : current);
  const [saving, setSaving] = useState(false);

  async function save(dueDate) {
    setSaving(true);
    try {
      await api.bills.setDueDate({ paymentMethodId: card.id, originalDueDate: original, dueDate });
      showToast(`${card.name}: esta fatura vence em ${formatDateShort(dueDate)}.`);
      onClose();
      onSaved();
    } catch (e) {
      showToast(e.message, 'error');
      setSaving(false);
    }
  }

  return (
    <Modal title="Mudar vencimento" onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          save(date);
        }}
      >
        <p className="text-sm">
          {card.name}, fatura que {current === original ? 'vence' : 'venceria'} em {formatDateShort(original)} ({formatWeekday(original)}).
        </p>
        <div>
          <DateField label="Novo vencimento" value={date} onChange={(e) => setDate(e.target.value)} required />
          {date && (
            <p className="text-xs text-muted mt-1">
              {formatWeekday(date)}
              {date === businessDay && businessDay !== original && ', próximo dia útil (sem contar feriados)'}
            </p>
          )}
        </div>
        <p className="text-xs text-muted">Vale só pra esta fatura. As compras continuam nela, e as próximas vencem na data de sempre.</p>
        <PrimaryButton disabled={saving || !date || date === current}>Salvar</PrimaryButton>
        {current !== original && (
          <button
            type="button"
            disabled={saving}
            onClick={() => save(original)}
            className="w-full rounded-xl border border-black/10 dark:border-white/15 py-3 text-sm font-semibold disabled:opacity-50"
          >
            Voltar pra {formatDateShort(original)}
          </button>
        )}
      </form>
    </Modal>
  );
}
