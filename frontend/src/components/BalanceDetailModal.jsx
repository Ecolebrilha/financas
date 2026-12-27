import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import Modal from './Modal';
import { IconChevronRight } from './icons';
import { STATUS } from '../lib/colors';
import { currentBalance, periodBalance } from '../lib/balance';
import { formatCurrency, formatDateShort } from '../lib/format';

const GROUP_COLORS = { in: STATUS.good, out: STATUS.critical };

// Uma linha da conta. Com `items`, abre a lista de lançamentos embaixo.
function Row({ row }) {
  const [open, setOpen] = useState(false);
  const canOpen = row.items?.length > 0;
  const Tag = canOpen ? 'button' : 'div';

  return (
    <li>
      <Tag
        {...(canOpen ? { type: 'button', onClick: () => setOpen(!open), 'aria-expanded': open } : {})}
        className={`w-full py-2 flex items-center gap-2 text-left ${canOpen ? 'active:opacity-60' : ''}`}
      >
        <div className="min-w-0 flex-1">
          <p className="text-sm">{row.label}</p>
          <p className="text-xs text-muted">
            {row.hint}
            {row.to && (
              <Link to={row.to} className="ml-1.5 text-accent font-medium">
                {row.action}
              </Link>
            )}
          </p>
        </div>
        <span className="text-sm font-medium tabular-nums shrink-0">{formatCurrency(row.amount)}</span>
        <span className="w-4 shrink-0 text-muted">
          {canOpen && <IconChevronRight width={16} height={16} className={`transition-transform ${open ? 'rotate-90' : ''}`} />}
        </span>
      </Tag>
      {open && (
        <ul className="mb-2 ml-1 pl-3 pr-6 border-l-2 border-black/10 dark:border-white/10">
          {row.items.map((i) => (
            <li key={i.id} className="py-1 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs">{i.label}</p>
                <p className="text-xs text-muted">{i.hint}</p>
              </div>
              <span className="text-xs tabular-nums shrink-0">{formatCurrency(i.amount)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Rows({ rows }) {
  return (
    <ul className="divide-y divide-black/5 dark:divide-white/10">
      {rows.map((r) => (
        <Row key={r.key} row={r} />
      ))}
    </ul>
  );
}

function Breakdown({ data, isFuture }) {
  const missing = data.result < 0;
  const color = missing ? STATUS.critical : STATUS.good;
  const until = data.until ? ` até ${formatDateShort(data.until)}` : '';
  const verb = data.until || isFuture ? (missing ? 'Vai faltar' : 'Vai sobrar') : missing ? 'Faltou' : 'Sobrou';

  return (
    <>
      <p className="text-sm text-muted">
        {verb}
        {until}
      </p>
      <p className="text-3xl font-bold tabular-nums" style={{ color }}>
        {formatCurrency(Math.abs(data.result))}
      </p>
      <p className="text-xs text-muted mt-1 mb-4">Toque numa linha com seta pra ver cada lançamento.</p>

      {data.groups.map((g) => (
        <section key={g.key} className="mb-3 rounded-xl bg-black/5 dark:bg-white/5 px-3 pt-2.5 pb-1">
          <div className="flex items-baseline justify-between gap-3 pr-6">
            <h3 className="text-sm font-semibold">
              {g.sign && <span style={{ color: GROUP_COLORS[g.key] }}>{g.sign} </span>}
              {g.title}
            </h3>
            <span className="text-base font-bold tabular-nums" style={{ color: GROUP_COLORS[g.key] }}>
              {formatCurrency(g.total)}
            </span>
          </div>
          {g.rows.length > 0 ? <Rows rows={g.rows} /> : <p className="text-xs text-muted py-2">Nada neste período.</p>}
        </section>
      ))}

      <div className="px-3 pr-9 py-1 flex items-baseline justify-between gap-3">
        <span className="text-sm font-semibold">
          = {verb}
          {until}
        </span>
        <span className="text-base font-bold tabular-nums" style={{ color }}>
          {formatCurrency(Math.abs(data.result))}
        </span>
      </div>

      {data.aside.length > 0 && (
        <section className="mt-4 px-3 pt-3 border-t border-black/5 dark:border-white/10">
          <h3 className="text-xs font-semibold text-muted">Não entra nessa conta</h3>
          <Rows rows={data.aside} />
        </section>
      )}
    </>
  );
}

// Mostra a conta por trás do "Seu saldo do mês", de cima pra baixo. No período
// em aberto é a mesma conta da Caixa (tem hoje + vai entrar − vai sair); nos
// outros, o que entrou menos o que saiu.
export default function BalanceDetailModal({ onClose, incomes, expenses, owedByPerson, payments = [], totals }) {
  const { paymentMethods } = useAppData();
  const [cash, setCash] = useState(null);
  const [error, setError] = useState(null);
  const isCurrent = totals.paidExcluded;

  function loadCash() {
    setError(null);
    api.cash
      .get()
      .then(setCash)
      .catch((e) => setError(e.message));
  }

  useEffect(() => {
    if (isCurrent) loadCash();
  }, [isCurrent]);

  let data = null;
  if (!isCurrent) {
    const linkedTypes = paymentMethods.map((p) => p.creditLimitIncomeType).filter(Boolean);
    data = periodBalance({ incomes, expenses, owedByPerson, payments, totals, linkedTypes });
  } else if (cash) {
    data = currentBalance(cash, expenses);
  }

  return (
    <Modal title="De onde vem esse número" onClose={onClose}>
      {error && (
        <div className="text-center py-4 space-y-3">
          <p className="text-sm text-criticaldk">{error}</p>
          <button type="button" onClick={loadCash} className="rounded-xl bg-blue-600 text-white font-semibold px-5 py-2.5">
            Tentar de novo
          </button>
        </div>
      )}
      {!data && !error && <p className="text-sm text-muted py-4 text-center">Carregando…</p>}
      {data && <Breakdown data={data} isFuture={totals.isFuture} />}
    </Modal>
  );
}
