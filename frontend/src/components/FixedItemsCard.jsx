import Card from './Card';
import { IconPlus } from './icons';
import { formatCurrency, formatDateShort } from '../lib/format';

// Lista dos fixos já gerados no período (gastos ou receitas). Tocar edita só
// o deste mês; o que foi pulado aparece no fim, e tocar nele traz de volta.
export default function FixedItemsCard({ title, items, emptyLabel, describe, amountColor, onNew, onEdit }) {
  const total = items.reduce((s, i) => s + i.amount, 0);
  return (
    <Card
      title={title}
      action={
        <button type="button" onClick={onNew} className="flex items-center gap-1 text-sm font-medium text-accent">
          <IconPlus width={16} height={16} /> Adicionar
        </button>
      }
    >
      {items.length === 0 ? (
        <p className="text-sm text-muted py-2">{emptyLabel}</p>
      ) : (
        <>
          <ul className="divide-y divide-black/5 dark:divide-white/10 -mt-2">
            {items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => onEdit(i)}
                  className={`w-full py-3 flex items-center justify-between gap-3 text-left active:opacity-60 ${i.amount === 0 ? 'opacity-60' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-medium truncate">{i.description}</span>
                    <span className="block text-xs text-muted truncate">
                      {formatDateShort(i.date)}
                      {describe(i) ? ` · ${describe(i)}` : ''}
                    </span>
                  </span>
                  <span
                    className="text-sm font-semibold tabular-nums shrink-0"
                    style={amountColor && i.amount !== 0 ? { color: amountColor } : undefined}
                  >
                    {i.amount === 0 ? 'pulado' : formatCurrency(i.amount)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex justify-between border-t border-black/5 dark:border-white/10 pt-2 text-sm font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatCurrency(total)}</span>
          </div>
        </>
      )}
    </Card>
  );
}
