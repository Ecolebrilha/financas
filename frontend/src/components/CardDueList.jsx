import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import { formatCurrency, formatDate, formatDateShort, lateText } from '../lib/format';
import { STATUS } from '../lib/colors';
import { IconCheck, IconChevronRight, IconEdit, IconTrash } from './icons';
import Modal from './Modal';
import ExpenseEditForm from './ExpenseEditForm';

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function daysUntil(dateStr) {
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const due = new Date(dateStr);
  const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return Math.round((dueUtc - todayUtc) / 86400000);
}

// O que dizer de cada fatura: paga (e se foi com atraso), a vencer ou
// vencida. "Paga" vem do pagamento registrado em Contas do mês; sem ele, se
// todas as compras estão marcadas, diz só que foram quitadas — a data da
// marcação não é a data em que a fatura foi paga.
function invoiceBadge(c) {
  if (c.itemCount === 0) return { text: 'sem compras', color: STATUS.muted };
  const { bill } = c;
  if (bill?.paidAt && bill.remaining <= 0) {
    return {
      done: c.totalPending <= 0,
      text: `✓ paga em ${formatDateShort(bill.paidAt)}`,
      color: STATUS.good,
      note: bill.lateDays > 0 ? lateText(bill.lateDays) : null,
      noteColor: STATUS.serious,
    };
  }

  const days = daysUntil(c.nextDueDate);
  const partial = bill?.paid > 0 ? `${formatCurrency(bill.paid)} já pagos` : null;
  if (c.totalPending <= 0) {
    return {
      done: true,
      text: '✓ compras quitadas',
      color: STATUS.good,
      note: bill && days < 0 ? 'pagamento da fatura não registrado' : partial,
      noteColor: STATUS.warning,
    };
  }
  const due =
    days < 0
      ? { text: `vencida há ${-days} ${days === -1 ? 'dia' : 'dias'}`, color: STATUS.critical }
      : days === 0
        ? { text: 'vence hoje', color: STATUS.critical }
        : { text: `em ${days} ${days === 1 ? 'dia' : 'dias'}`, color: days <= 3 ? STATUS.critical : days <= 7 ? STATUS.warning : STATUS.good };
  return { ...due, note: partial, noteColor: STATUS.good };
}

const ALL_ID = '__all__';

function ItemRow({ item, onSettled, personName, onEdit, showSettle }) {
  const showToast = useToast();
  const deleteExpense = useDeleteExpense();
  const [busy, setBusy] = useState(false);
  const settled = !!item.settledAt;
  const isRefund = item.amount < 0;

  async function toggle() {
    setBusy(true);
    try {
      await api.expenses.settle(item.id, !settled);
      showToast(settled ? 'Marcado como pendente.' : `Quitado: ${item.description} · ${formatCurrency(item.amount)}`);
      onSettled();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (await deleteExpense(item)) onSettled();
  }

  return (
    <li className="flex items-center gap-3 py-2 pl-3 border-l-2 border-black/10 dark:border-white/10">
      {isRefund ? (
        <span
          className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold"
          style={{ color: STATUS.good }}
          title="Estorno: já desconta da fatura, não precisa quitar"
        >
          −
        </span>
      ) : showSettle ? (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className="shrink-0 w-5 h-5 rounded-md border flex items-center justify-center disabled:opacity-50"
          style={{
            borderColor: settled ? STATUS.good : 'rgba(137,135,129,0.5)',
            backgroundColor: settled ? STATUS.good : 'transparent',
          }}
          aria-label={settled ? 'Marcar como pendente' : 'Marcar como quitado'}
        >
          {settled && <IconCheck width={12} height={12} color="white" />}
        </button>
      ) : (
        <span className="shrink-0 w-5 h-5" />
      )}
      <div className="min-w-0 flex-1">
        <p className={`text-sm flex items-baseline gap-1.5 min-w-0 ${settled ? 'line-through text-muted' : ''}`}>
          <span className="truncate min-w-0">{item.description}</span>
          {item.installmentTotal && (
            <span className="text-xs text-muted shrink-0">
              ({item.installmentNumber}/{item.installmentTotal})
            </span>
          )}
          {isRefund && <span className="text-[11px] font-medium shrink-0" style={{ color: STATUS.good }}>estorno</span>}
        </p>
        <p className="text-xs text-muted">
          {personName && `${personName} · `}
          {formatDate(item.date)}
        </p>
      </div>
      <span
        className={`text-sm font-medium tabular-nums shrink-0 ${settled ? 'text-muted line-through' : ''}`}
        style={isRefund ? { color: STATUS.good } : undefined}
      >
        {formatCurrency(item.amount)}
      </span>
      <button
        type="button"
        onClick={() => onEdit(item)}
        className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-ink2 dark:text-ink2dk shrink-0"
        aria-label="Editar"
      >
        <IconEdit width={15} height={15} />
      </button>
      <button
        type="button"
        onClick={handleDelete}
        className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-criticaldk shrink-0"
        aria-label="Excluir"
      >
        <IconTrash width={15} height={15} />
      </button>
    </li>
  );
}

export default function CardDueList({ cardInvoices, people, onSettled }) {
  const showToast = useToast();
  const [expanded, setExpanded] = useState(null);
  const [showEmpty, setShowEmpty] = useState(false);
  const defaultPersonId = people?.find((p) => p.isSelf)?.id || people?.[0]?.id || null;
  const [selectedPersonId, setSelectedPersonId] = useState(defaultPersonId);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);

  if (!cardInvoices || cardInvoices.length === 0) {
    return <p className="text-sm text-muted py-2">Nenhum cartão de crédito cadastrado.</p>;
  }

  async function handleSave(payload) {
    setSaving(true);
    try {
      await api.expenses.update(editing.id, payload);
      showToast('Gasto atualizado!');
      setEditing(null);
      onSettled();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  const activePersonId = selectedPersonId || defaultPersonId;
  // Cartão sem compra no período e sem nada atrasado só ocupa espaço.
  const hasSomething = (c) => c.itemCount > 0 || c.priorPendingTotal > 0;
  const sorted = cardInvoices.filter((c) => showEmpty || hasSomething(c)).sort((a, b) => new Date(a.nextDueDate) - new Date(b.nextDueDate));
  const emptyCount = cardInvoices.filter((c) => !hasSomething(c)).length;

  return (
    <div>
      {people && people.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-1 -mx-1 px-1">
          <button
            type="button"
            onClick={() => setSelectedPersonId(ALL_ID)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium border ${
              activePersonId === ALL_ID
                ? 'bg-blue-600 text-white border-blue-600'
                : 'border-black/10 dark:border-white/15 text-ink2 dark:text-ink2dk'
            }`}
          >
            Todos
          </button>
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPersonId(p.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium border ${
                activePersonId === p.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'border-black/10 dark:border-white/15 text-ink2 dark:text-ink2dk'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <ul className="divide-y divide-black/5 dark:divide-white/10">
        {sorted.map((c) => {
          // Só cartão de crédito de verdade tem "dívida" (fatura que
          // alguém precisa te pagar de volta). Pix já sai pago na hora —
          // não tem o que quitar, só interessa o total gasto. Flash é o
          // crédito do benefício (750): interessa quanto sobra dele, não
          // "quem deve".
          const isDebt = c.paymentMethod.type === 'CREDIT_CARD';
          const isBenefit = c.paymentMethod.type === 'VOUCHER' && c.paymentMethod.creditLimit != null;
          const benefitAvailable = isBenefit ? round2(c.paymentMethod.creditLimit - c.openInvoiceTotal) : null;

          const badge = isDebt ? invoiceBadge(c) : null;

          const isOpen = expanded === c.paymentMethod.id;
          const isAll = activePersonId === ALL_ID;
          const personBucket = isAll
            ? {
                items: c.byPerson
                  .flatMap((row) => row.items.map((item) => ({ ...item, personName: row.person.name })))
                  .sort((a, b) => new Date(b.date) - new Date(a.date)),
                spent: c.openInvoiceTotal,
                pending: c.totalPending,
              }
            : c.byPerson.find((row) => row.person.id === activePersonId);
          const hasAnyBreakdown = c.byPerson && c.byPerson.length > 0;

          return (
            <li key={c.paymentMethod.id} className="py-2.5">
              <button
                type="button"
                className="w-full flex items-center justify-between gap-3 text-left"
                onClick={() => hasAnyBreakdown && setExpanded(isOpen ? null : c.paymentMethod.id)}
              >
                <div className="min-w-0 flex items-center gap-1">
                  {hasAnyBreakdown && (
                    <IconChevronRight width={14} height={14} className={`shrink-0 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{c.paymentMethod.name}</p>
                    <p className="text-xs text-muted">{isDebt ? `Vence ${formatDate(c.nextDueDate)}` : 'Sem fatura — já sai pago na hora'}</p>
                    {isDebt && c.priorPendingTotal > 0 && (
                      <p className="text-xs font-medium mt-0.5" style={{ color: STATUS.critical }}>
                        + {formatCurrency(c.priorPendingTotal)} de fatura(s) anterior(es)
                      </p>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0 max-w-[55%]">
                  {isDebt ? (
                    <>
                      <p className={`text-sm font-semibold tabular-nums ${badge.done ? 'text-ink2 dark:text-ink2dk' : ''}`}>
                        {formatCurrency(badge.done ? c.openInvoiceTotal : c.totalPending)}
                      </p>
                      {!badge.done && c.totalPending < c.openInvoiceTotal && (
                        <p className="text-xs text-muted tabular-nums">de {formatCurrency(c.openInvoiceTotal)} no total</p>
                      )}
                      <p className="text-xs font-medium" style={{ color: badge.color }}>
                        {badge.text}
                      </p>
                      {badge.note && (
                        <p className="text-xs font-medium" style={{ color: badge.noteColor }}>
                          {badge.note}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold tabular-nums">{formatCurrency(c.openInvoiceTotal)}</p>
                      <p className="text-[11px] text-muted">gasto no período</p>
                      {isBenefit && (
                        <p
                          className="text-xs font-medium"
                          style={{
                            color:
                              benefitAvailable < 0
                                ? STATUS.critical
                                : benefitAvailable <= c.paymentMethod.creditLimit * 0.15
                                  ? STATUS.warning
                                  : STATUS.good,
                          }}
                        >
                          {benefitAvailable < 0
                            ? `excedeu em ${formatCurrency(Math.abs(benefitAvailable))}`
                            : `sobram ${formatCurrency(benefitAvailable)} de ${formatCurrency(c.paymentMethod.creditLimit)}`}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </button>

              {isOpen && (
                <div className="mt-2">
                  {!personBucket || personBucket.items.length === 0 ? (
                    <p className="text-xs text-muted pl-3 py-1">
                      {isAll ? 'Sem gastos nessa fatura.' : 'Sem gastos dessa pessoa nessa fatura.'}
                    </p>
                  ) : (
                    <>
                      <p className="text-xs text-muted pl-3 mb-1">
                        {isDebt
                          ? personBucket.pending > 0
                            ? `falta quitar ${formatCurrency(personBucket.pending)} de ${formatCurrency(personBucket.spent)}`
                            : `tudo quitado (${formatCurrency(personBucket.spent)})`
                          : `${formatCurrency(personBucket.spent)} no período`}
                      </p>
                      <ul className="space-y-1">
                        {personBucket.items.map((item) => (
                          <ItemRow
                            key={item.id}
                            item={item}
                            onSettled={onSettled}
                            personName={isAll ? item.personName : null}
                            onEdit={setEditing}
                            showSettle={isDebt}
                          />
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {emptyCount > 0 && (
        <button type="button" onClick={() => setShowEmpty((v) => !v)} className="mt-2 py-1 text-sm font-medium text-accent">
          {showEmpty ? 'Esconder os sem compras' : `Mostrar ${emptyCount} sem compras neste período`}
        </button>
      )}

      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}
    </div>
  );
}
