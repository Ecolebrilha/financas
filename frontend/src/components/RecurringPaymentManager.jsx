import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import Modal from './Modal';
import { TextField, NumberField, MoneyField, SelectField, PrimaryButton } from './fields';
import { IconEdit, IconPlus } from './icons';
import { STATUS } from '../lib/colors';
import { currentPeriodLabel, formatCurrency, formatMonthLabel, periodLabelForDate, shiftMonthKey, toInputDate } from '../lib/format';
import { parseInstallmentNotes } from '../lib/installmentNotes';

const monthsApart = (from, to) => {
  const [y1, m1] = from.split('-').map(Number);
  const [y2, m2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + m2 - m1;
};

function startOptions(include) {
  const keys = new Set([include]);
  for (let i = 0; i <= 6; i += 1) keys.add(shiftMonthKey(currentPeriodLabel(), i));
  return [...keys].sort();
}

// Valores iniciais: de um fixo já cadastrado, de um abatimento avulso que vai
// virar fixo (a partir da fatura atual, já na parcela certa) ou em branco.
function initialValues({ initial, payment }) {
  if (initial) {
    return {
      description: initial.description,
      amount: String(initial.amount),
      personId: initial.personId,
      dayOfMonth: String(initial.dayOfMonth),
      startMonth: initial.next?.month || initial.startMonth,
      hasInstallments: !!initial.installmentTotal,
      number: initial.installmentTotal ? String(initial.next?.installment ?? initial.installmentStart) : '',
      total: initial.installmentTotal ? String(initial.installmentTotal) : '',
      selfCovers: initial.selfCovers,
    };
  }
  const current = currentPeriodLabel();
  if (payment) {
    const { description, number, total } = parseInstallmentNotes(payment.notes);
    const paidMonth = payment.month || periodLabelForDate(toInputDate(payment.date));
    const startMonth = paidMonth > current ? paidMonth : current;
    const nextNumber = number && number + monthsApart(paidMonth, startMonth);
    return {
      description,
      amount: String(payment.amount),
      personId: payment.personId,
      dayOfMonth: String(Number(toInputDate(payment.date).slice(8, 10))),
      startMonth,
      hasInstallments: !!total,
      number: total ? String(Math.min(nextNumber, total)) : '',
      total: total ? String(total) : '',
      selfCovers: payment.selfCovers !== false,
    };
  }
  return {
    description: '',
    amount: '',
    personId: '',
    dayOfMonth: '10',
    startMonth: current,
    hasInstallments: false,
    number: '',
    total: '',
    selfCovers: true,
  };
}

export function RecurringPaymentForm({ initial, payment, onSubmit, onCancel, saving }) {
  const { activePeople, people } = useAppData();
  const [start] = useState(() => initialValues({ initial, payment }));
  const [form, setForm] = useState(start);
  const [options] = useState(() => startOptions(start.startMonth));
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const toggle = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.checked }));
  const choices = activePeople.filter((p) => !p.isSelf);
  const chosen = people.find((p) => p.id === start.personId);
  if (chosen && !choices.includes(chosen)) choices.push(chosen);

  const lastMonth =
    form.hasInstallments && Number(form.number) > 0 && Number(form.total) >= Number(form.number)
      ? shiftMonthKey(form.startMonth, Number(form.total) - Number(form.number))
      : null;

  function handleSubmit(e) {
    e.preventDefault();
    const data = {
      description: form.description.trim(),
      amount: Number(form.amount),
      personId: form.personId,
      dayOfMonth: Number(form.dayOfMonth),
      selfCovers: form.selfCovers,
      installmentTotal: form.hasInstallments ? Number(form.total) : null,
    };
    // Ao editar, a primeira fatura só vai junto se mudou: ela aparece aqui
    // como a próxima, e regravar isso apagaria o começo de verdade.
    const startChanged = ['startMonth', 'hasInstallments', 'number'].some((k) => form[k] !== start[k]);
    if (!initial || startChanged) {
      data.startMonth = form.startMonth;
      data.installmentStart = form.hasInstallments ? Number(form.number) : 1;
    }
    if (payment) data.fromPaymentId = payment.id;
    onSubmit(data);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <SelectField label="De quem é a dívida que diminui" value={form.personId} onChange={set('personId')} required>
        <option value="">Escolha a pessoa</option>
        {choices.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      <TextField label="Descrição" placeholder="Ex: aluguel, empréstimo" value={form.description} onChange={set('description')} required />
      <div className="grid grid-cols-2 gap-3">
        <MoneyField label="Valor por mês" min="0.01" value={form.amount} onChange={set('amount')} required />
        <NumberField label="Dia do mês" min="1" max="31" step="1" value={form.dayOfMonth} onChange={set('dayOfMonth')} required />
      </div>
      <SelectField label="A partir da fatura de" value={form.startMonth} onChange={set('startMonth')}>
        {options.map((m) => (
          <option key={m} value={m}>
            {formatMonthLabel(m)}
            {m === currentPeriodLabel() ? ' (atual)' : ''}
          </option>
        ))}
      </SelectField>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.hasInstallments} onChange={toggle('hasInstallments')} />
        <span>É parcelado, tem fim</span>
      </label>
      {form.hasInstallments && (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Parcela nessa fatura" min="1" max={form.total || undefined} step="1" value={form.number} onChange={set('number')} required />
            <NumberField label="Total de parcelas" min="1" step="1" value={form.total} onChange={set('total')} required />
          </div>
          {lastMonth && <p className="text-xs text-muted mt-1">A última é na fatura de {formatMonthLabel(lastMonth).toLowerCase()}, e depois para sozinho.</p>}
        </div>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={form.selfCovers} onChange={toggle('selfCovers')} />
        <span>
          Eu cubro essa diferença na fatura
          <span className="block text-xs text-muted">Desmarque se o valor foi repassado pra outra pessoa e não sai do seu bolso.</span>
        </span>
      </label>

      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 font-medium">
          Cancelar
        </button>
        <PrimaryButton className="flex-1" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </PrimaryButton>
      </div>
    </form>
  );
}

function describe(item) {
  const parts = [item.person.name];
  if (item.installmentTotal) parts.push(item.next ? `parcela ${item.next.installment}/${item.installmentTotal}` : 'todas as parcelas abatidas');
  if (item.active && item.next?.month > currentPeriodLabel()) parts.push(`começa em ${formatMonthLabel(item.next.month).toLowerCase()}`);
  parts.push(`todo dia ${item.dayOfMonth}`);
  return parts.join(' · ');
}

export default function RecurringPaymentManager() {
  const showToast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  function load() {
    api.recurringPayments
      .list({ includeInactive: true })
      .then(setItems)
      .catch((e) => showToast(e.message, 'error'))
      .finally(() => setLoading(false));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  async function save(action, message, close) {
    setSaving(true);
    try {
      await action();
      showToast(message);
      close?.();
      load();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  function toggleActive(item) {
    if (item.active) save(() => api.recurringPayments.remove(item.id), 'Pausado: não desconta mais da fatura atual em diante.');
    else save(() => api.recurringPayments.update(item.id, { active: true }), 'Reativado!');
  }

  if (loading) return <p className="text-sm text-muted py-2">Carregando…</p>;

  const monthly = items.filter((i) => i.active && i.next).reduce((s, i) => s + i.amount, 0);

  return (
    <div>
      <p className="text-xs text-muted mb-3">Descontam sozinhos, em toda fatura, do que a pessoa te deve.</p>
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="text-sm text-muted">{formatCurrency(monthly)} por mês</span>
        <button type="button" onClick={() => setCreating(true)} className="flex items-center gap-1 text-sm font-medium text-accent">
          <IconPlus width={16} height={16} /> Novo abatimento fixo
        </button>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted py-2">Nenhum abatimento fixo cadastrado.</p>
      ) : (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {items.map((item) => (
            <li key={item.id} className={`py-2.5 flex items-center justify-between gap-3 ${!item.active || !item.next ? 'opacity-50' : ''}`}>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{item.description}</p>
                <p className="text-xs text-muted">{describe(item)}</p>
              </div>
              <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: STATUS.good }}>
                -{formatCurrency(item.amount)}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                {(item.next || !item.active) && (
                  <button
                    type="button"
                    onClick={() => toggleActive(item)}
                    disabled={saving}
                    className="text-xs px-2 py-1 rounded-full border border-black/10 dark:border-white/15"
                  >
                    {item.active ? 'Pausar' : 'Reativar'}
                  </button>
                )}
                <button type="button" onClick={() => setEditing(item)} className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/10" aria-label="Editar">
                  <IconEdit width={16} height={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <Modal title="Novo abatimento fixo" onClose={() => setCreating(false)}>
          <RecurringPaymentForm
            onSubmit={(data) => save(() => api.recurringPayments.create(data), 'Abatimento fixo cadastrado!', () => setCreating(false))}
            onCancel={() => setCreating(false)}
            saving={saving}
          />
        </Modal>
      )}
      {editing && (
        <Modal title="Editar abatimento fixo" onClose={() => setEditing(null)}>
          <RecurringPaymentForm
            initial={editing}
            onSubmit={(data) => save(() => api.recurringPayments.update(editing.id, data), 'Atualizado!', () => setEditing(null))}
            onCancel={() => setEditing(null)}
            saving={saving}
          />
        </Modal>
      )}
    </div>
  );
}
