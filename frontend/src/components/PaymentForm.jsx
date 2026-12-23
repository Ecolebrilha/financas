import { useState } from 'react';
import { DateField, MoneyField, SelectField, TextField } from './fields';
import { currentPeriodLabel, formatCurrency, formatMonthLabel, periodLabelForDate, shiftMonthKey, toInputDate, todayInput } from '../lib/format';

// Abatimento: a pessoa adianta um valor sem estar quitando uma compra
// específica (ex: Pix avulso "toma aí 100 reais"). Só desconta do total
// pendente dela aqui — não risca nenhum gasto como pago.
//
// A fatura é escolhida à parte da data: dá pra pagar em 20/12 uma fatura que
// venceu em 10/12. O padrão é o período que você está vendo (`month`); ao
// editar um abatimento antigo, sem fatura gravada, é o que a data indicar.
function monthOptions(...include) {
  const current = currentPeriodLabel();
  const keys = new Set(include);
  for (let i = -6; i <= 2; i += 1) keys.add(shiftMonthKey(current, i));
  return [...keys].sort().reverse();
}

export default function PaymentForm({ initial, month, onMonthChange, onSubmit, onCancel, saving, owed, submitLabel = 'Salvar' }) {
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [date, setDate] = useState(() => (initial ? toInputDate(initial.date) : todayInput()));
  const [invoice, setInvoice] = useState(
    () => (initial ? initial.month || periodLabelForDate(toInputDate(initial.date)) : month) || currentPeriodLabel(),
  );
  const [notes, setNotes] = useState(initial?.notes || '');
  const [selfCovers, setSelfCovers] = useState(initial ? initial.selfCovers !== false : true);
  const [options] = useState(() => monthOptions(invoice));

  function handleSubmit(e) {
    e.preventDefault();
    if (!amount) return;
    onSubmit({ amount: Number(amount), date, month: invoice, notes: notes || undefined, selfCovers });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <MoneyField label="Valor" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <DateField label="Pago em" value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      <SelectField
        label="Abater da fatura de"
        value={invoice}
        onChange={(e) => {
          setInvoice(e.target.value);
          onMonthChange?.(e.target.value);
        }}
      >
        {options.map((m) => (
          <option key={m} value={m}>
            {formatMonthLabel(m)}
            {m === currentPeriodLabel() ? ' (atual)' : ''}
          </option>
        ))}
      </SelectField>
      {/* O valor devido é o da fatura aberta na tela; em outra, não vale. */}
      {owed > 0 && (onMonthChange || invoice === month) && (
        <button type="button" onClick={() => setAmount(String(owed))} className="text-sm font-medium text-accent">
          Pagou tudo dessa fatura: usar {formatCurrency(owed)}
        </button>
      )}
      <TextField label="Observação (opcional)" placeholder="Ex: Pix adiantado" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={selfCovers} onChange={(e) => setSelfCovers(e.target.checked)} />
        <span>
          Eu cubro essa diferença na fatura
          <span className="block text-xs text-muted">Desmarque se o valor foi repassado pra outra pessoa e não sai do seu bolso.</span>
        </span>
      </label>
      <div className="flex gap-2 pt-1">
        {onCancel && (
          <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 font-medium">
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="flex-1 rounded-xl bg-blue-600 text-white font-semibold py-3 disabled:opacity-50"
        >
          {saving ? 'Salvando…' : submitLabel}
        </button>
      </div>
    </form>
  );
}
