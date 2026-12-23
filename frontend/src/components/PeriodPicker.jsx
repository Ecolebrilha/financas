import { currentPeriodLabel, formatMonthLabel, formatPeriodRange, shiftMonthKey } from '../lib/format';
import { IconChevronLeft, IconChevronRight } from './icons';

// Navegador do Painel mensal: em vez de mês civil, mostra o período de
// fatura que o usuário realmente usa (dia 11 do mês anterior até dia 10
// do mês), calculado pelo backend e vindo pronto em `period`.
export default function PeriodPicker({ month, onChange, period }) {
  const current = currentPeriodLabel();
  return (
    <div className="flex items-center justify-between bg-surface dark:bg-surfacedk rounded-2xl border border-black/5 dark:border-white/10 px-2 py-2">
      <button
        type="button"
        aria-label="Período anterior"
        className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
        onClick={() => onChange(shiftMonthKey(month, -1))}
      >
        <IconChevronLeft />
      </button>
      <div className="text-center leading-tight">
        <span className="font-semibold block">{formatMonthLabel(month)}</span>
        <span className="text-xs text-muted">
          {period ? `fatura ${formatPeriodRange(period.start, period.end)}` : 'período da fatura (dia 11 a dia 10)'}
        </span>
        {month !== current && (
          <button type="button" onClick={() => onChange(current)} className="block mx-auto px-2 pt-1 text-xs font-medium text-accent">
            Voltar pro período atual
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Próximo período"
        className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
        onClick={() => onChange(shiftMonthKey(month, 1))}
      >
        <IconChevronRight />
      </button>
    </div>
  );
}
