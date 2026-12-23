import { useState } from 'react';
import { DateField, MoneyField, TextField } from './fields';
import { formatCurrency, toInputDate, todayInput } from '../lib/format';

// Abatimento: a pessoa adianta um valor sem estar quitando uma compra
// específica (ex: Pix avulso "toma aí 100 reais"). Só desconta do total
// pendente dela aqui — não risca nenhum gasto como pago.
//
// A data decide em qual período o abatimento entra (mesma lógica de
// fatura do resto do app) — por isso o padrão é "hoje" só quando hoje
// cai dentro do período que você está vendo no Painel; se você estiver
// olhando um período que já fechou, sugere o último dia dele, senão o
// abatimento parece "sumir" ao cair sozinho no período seguinte.
function defaultPaymentDate(period) {
  const today = todayInput();
  if (!period) return today;
  const start = toInputDate(period.start);
  const end = toInputDate(period.end);
  if (today >= start && today <= end) return today;
  return today < start ? start : end;
}

export default function PaymentForm({ initial, period, onSubmit, onCancel, saving, owed, submitLabel = 'Salvar' }) {
  const [amount, setAmount] = useState(initial ? String(initial.amount) : '');
  const [date, setDate] = useState(() => (initial ? toInputDate(initial.date) : defaultPaymentDate(period)));
  const [notes, setNotes] = useState(initial?.notes || '');
  const [selfCovers, setSelfCovers] = useState(initial ? initial.selfCovers !== false : true);

  function handleSubmit(e) {
    e.preventDefault();
    if (!amount) return;
    onSubmit({ amount: Number(amount), date, notes: notes || undefined, selfCovers });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <MoneyField label="Valor" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <DateField label="Data" value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      {owed > 0 && (
        <button type="button" onClick={() => setAmount(String(owed))} className="text-sm font-medium text-accent">
          Pagou tudo: usar {formatCurrency(owed)}
        </button>
      )}
      <p className="text-xs text-muted -mt-1">A data decide em qual período o abatimento entra.</p>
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
