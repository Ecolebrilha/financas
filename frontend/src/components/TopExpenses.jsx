import { useState } from 'react';
import { categoricalColor } from '../lib/colors';
import { formatCurrency, formatDateShort } from '../lib/format';
import { SegmentedControl } from './fields';

const ORDERS = [
  { value: 'desc', label: 'Maiores primeiro' },
  { value: 'asc', label: 'Menores primeiro' },
];

// Quantos aparecem antes do "Ver todos".
const LIMIT = 10;

function formatShare(share) {
  const percent = Math.round(share * 100);
  return percent < 1 ? 'menos de 1%' : `${percent}%`;
}

// Os gastos de uma pessoa no período, por valor, pra ela ver o que mais pesou.
// Parcela conta só o valor deste mês. Estorno não é gasto: fica fora da lista
// e da porcentagem, e é avisado à parte pra conta fechar com o total dela.
export default function TopExpenses({ expenses, onSelect }) {
  const [selectedId, setSelectedId] = useState(null);
  const [order, setOrder] = useState('desc');
  const [showAll, setShowAll] = useState(false);

  const spent = (expenses || []).filter((e) => e.amount > 0);
  const people = [...new Map(spent.map((e) => [e.personId, e.person])).values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  // Quem estava escolhido pode não ter gasto no mês pra onde você navegou.
  const person = people.find((p) => p.id === selectedId) || people.find((p) => p.isSelf) || people[0];
  if (!person) return <p className="text-sm text-muted py-2">Sem lançamentos neste mês.</p>;

  const items = spent.filter((e) => e.personId === person.id).sort((a, b) => (order === 'desc' ? b.amount - a.amount : a.amount - b.amount));
  const total = items.reduce((s, e) => s + e.amount, 0);
  const max = Math.max(...items.map((e) => e.amount));
  const refunds = expenses.filter((e) => e.personId === person.id && e.amount < 0).reduce((s, e) => s + e.amount, 0);
  const shown = showAll ? items : items.slice(0, LIMIT);
  const color = person.color || categoricalColor(people.indexOf(person));

  function choose(id) {
    setSelectedId(id);
    setShowAll(false);
  }

  return (
    <div>
      <div className="flex gap-1.5 overflow-x-auto pb-2 mb-1 -mx-1 px-1">
        {people.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={p.id === person.id}
            onClick={() => choose(p.id)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium border ${
              p.id === person.id ? 'bg-blue-600 text-white border-blue-600' : 'border-black/10 dark:border-white/15 text-ink2 dark:text-ink2dk'
            }`}
          >
            {p.icon ? `${p.icon} ` : ''}
            {p.name}
          </button>
        ))}
      </div>

      <SegmentedControl options={ORDERS} value={order} onChange={setOrder} />

      <p className="text-xs text-muted mt-3">
        {items.length} {items.length === 1 ? 'gasto' : 'gastos'}, {formatCurrency(total)} no total
        {refunds < 0 && ` (fora ${formatCurrency(-refunds)} de estorno)`}
      </p>

      <ul className="divide-y divide-black/5 dark:divide-white/10">
        {shown.map((e) => (
          <li key={e.id}>
            <button type="button" onClick={() => onSelect(e)} className="w-full py-2.5 text-left active:opacity-60">
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 flex items-baseline gap-1.5 font-medium">
                  <span className="truncate">{e.description}</span>
                  {e.installmentTotal > 1 && (
                    <span className="text-xs text-muted shrink-0">
                      {e.installmentNumber}/{e.installmentTotal}
                    </span>
                  )}
                </span>
                <span className="font-semibold tabular-nums shrink-0">{formatCurrency(e.amount)}</span>
              </span>
              <span className="block h-1.5 my-1.5 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                <span className="block h-full rounded-full" style={{ width: `${Math.max((e.amount / max) * 100, 1)}%`, backgroundColor: color }} />
              </span>
              <span className="flex justify-between gap-3 text-xs text-muted">
                <span className="truncate">
                  {formatDateShort(e.date)} · {e.category.name} · {e.paymentMethod.name}
                </span>
                <span className="shrink-0 tabular-nums">{formatShare(e.amount / total)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      {items.length > LIMIT && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 py-1 text-sm font-medium text-accent">
          {showAll ? `Mostrar só ${LIMIT}` : `Ver todos os ${items.length}`}
        </button>
      )}
    </div>
  );
}
