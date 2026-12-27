import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import { IconAlert, IconChevronRight } from './icons';
import { STATUS } from '../lib/colors';
import { formatCurrency, shiftMonthKey, toInputDate, todayInput } from '../lib/format';

const DUE_SOON_DAYS = 7;
const STALE_BALANCE_DAYS = 3;

const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);

function dueText(days) {
  if (days < 0) return `venceu há ${-days} dia${days === -1 ? '' : 's'}`;
  if (days === 0) return 'vence hoje';
  if (days === 1) return 'vence amanhã';
  return `vence em ${days} dias`;
}

// O que pede uma ação sua agora, com atalho pra resolver. Só aparece no
// período atual e só quando há algo — em dia, não ocupa espaço.
export default function AttentionCard({ summary, bills, month, reloadKey }) {
  const { paymentMethods } = useAppData();
  const [budgets, setBudgets] = useState(null);
  const [priorBills, setPriorBills] = useState(null);
  const priorMonth = shiftMonthKey(month, -1);

  useEffect(() => {
    let stale = false;
    api.budgets
      .get(month)
      .then((b) => !stale && setBudgets(b))
      .catch(() => {});
    api.bills
      .get(priorMonth)
      .then((b) => !stale && setPriorBills(b))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [month, priorMonth, reloadKey]);

  const today = todayInput();
  const alerts = [];

  function addBills(cards, isDue, target) {
    for (const c of cards || []) {
      // Um aviso por vencimento (a Renner tem mais de um no mês).
      for (const due of c.dues || [c]) {
        const days = daysBetween(today, toInputDate(due.dueDate));
        if (due.remaining > 0 && isDue(days)) {
          alerts.push({
            key: `bill-${c.id}-${toInputDate(due.originalDueDate || due.dueDate)}`,
            urgent: days <= 2,
            text: `${c.name} ${dueText(days)}: falta ${formatCurrency(due.remaining)}`,
            ...target,
          });
        }
      }
    }
  }
  // No dia 11 o Painel já vira pra fatura seguinte, mas a anterior pode vencer
  // depois disso (vencimento mudado pro dia 12, cartão que vence dia 15).
  addBills(priorBills?.cards, (days) => days >= 0 && days <= DUE_SOON_DAYS, { to: `/dashboard?mes=${priorMonth}` });
  addBills(bills?.cards, (days) => days <= DUE_SOON_DAYS, { href: '#contas' });

  const account = summary.totals.cashAdjustmentDetail;
  if (account) {
    if (account.separateTotal > 0) {
      alerts.push({
        key: 'separate',
        text: `${formatCurrency(account.separateTotal)} separados pra pagar por fora`,
        to: '/caixa',
      });
    }
    const age = account.accountUpdatedAt ? Math.floor((Date.now() - Date.parse(account.accountUpdatedAt)) / 86400000) : null;
    if (age === null || age >= STALE_BALANCE_DAYS) {
      alerts.push({
        key: 'balance',
        text: age === null ? 'Informe quanto tem na conta pra o saldo ficar certo' : `Saldo em conta sem atualizar há ${age} dias`,
        to: '/caixa?atualizar=1',
      });
    }
  }

  for (const c of budgets?.categories || []) {
    if (!(c.limit > 0) || c.spent / c.limit < 0.85) continue;
    const over = c.spent > c.limit + 0.005;
    alerts.push({
      key: `budget-${c.categoryId}`,
      urgent: over,
      text: over
        ? `${c.name} passou do teto em ${formatCurrency(c.spent - c.limit)}`
        : `${c.name} perto do teto: restam ${formatCurrency(c.limit - c.spent)}`,
      to: '/planejamento',
    });
  }

  for (const pm of paymentMethods) {
    if (!pm.active || pm.creditLimit == null) continue;
    const limit = pm.effectiveCreditLimit ?? pm.creditLimit;
    const available = limit - (pm.usedLimit || 0);
    if (limit <= 0 || available / limit > 0.1) continue;
    alerts.push({
      key: `limit-${pm.id}`,
      urgent: available < 0,
      text: available < 0 ? `${pm.name} passou do limite em ${formatCurrency(-available)}` : `${pm.name} com só ${formatCurrency(available)} de limite`,
      to: '/dashboard?aba=cartoes',
    });
  }

  if (alerts.length === 0) return null;
  alerts.sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0));

  return (
    <section className="rounded-2xl border border-white/10 bg-surfacedk px-4 py-2" aria-label="Precisa da sua atenção">
      <ul className="divide-y divide-white/10">
        {alerts.map((a) => {
          const content = (
            <>
              <IconAlert width={18} height={18} className="shrink-0" style={{ color: a.urgent ? STATUS.critical : STATUS.warning }} />
              <span className="flex-1 text-sm">{a.text}</span>
              <IconChevronRight width={16} height={16} className="shrink-0 text-muted" />
            </>
          );
          const className = 'flex items-center gap-3 py-2.5';
          return (
            <li key={a.key}>
              {a.to ? (
                <Link to={a.to} className={className}>
                  {content}
                </Link>
              ) : (
                <a
                  href={a.href}
                  className={className}
                  onClick={(e) => {
                    e.preventDefault();
                    document.querySelector(a.href)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  {content}
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
