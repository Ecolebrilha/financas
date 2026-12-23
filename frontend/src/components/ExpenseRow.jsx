import { STATUS } from '../lib/colors';
import { formatCurrency, formatDateShort } from '../lib/format';

// Linha de gasto tocável: a linha inteira abre a edição (que também tem o
// apagar), em vez de dois ícones pequenos disputando espaço com o texto.
export default function ExpenseRow({ expense: e, onClick, showDate = false }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="w-full py-3 flex items-center gap-3 text-left active:opacity-60">
        <span
          className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-base"
          style={{ backgroundColor: `${e.person.color || '#64748b'}33` }}
          title={e.person.name}
        >
          {e.person.icon || e.person.name.charAt(0)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-sm font-medium flex items-baseline gap-1.5">
            <span className="truncate">{e.description}</span>
            {e.installmentTotal > 1 && (
              <span className="text-xs text-muted shrink-0">
                {e.installmentNumber}/{e.installmentTotal}
              </span>
            )}
            {e.recurringTemplateId && <span className="text-xs text-muted shrink-0">fixo</span>}
            {e.amount < 0 && (
              <span className="text-xs shrink-0" style={{ color: STATUS.good }}>
                estorno
              </span>
            )}
            {e.unpaid && (
              <span className="text-xs shrink-0" style={{ color: STATUS.warning }}>
                a pagar
              </span>
            )}
          </span>
          <span className="block text-xs text-muted truncate">
            {showDate && `${formatDateShort(e.date)} · `}
            {e.paymentMethod.name} · {e.category.name}
          </span>
        </span>
        <span className="text-sm font-semibold tabular-nums shrink-0" style={e.amount < 0 ? { color: STATUS.good } : undefined}>
          {formatCurrency(e.amount)}
        </span>
      </button>
    </li>
  );
}
