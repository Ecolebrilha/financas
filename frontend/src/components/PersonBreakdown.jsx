import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import { categoricalColor, STATUS } from '../lib/colors';
import { formatCurrency, formatDate, formatMonthLabel } from '../lib/format';
import { invoiceMonth } from '../lib/invoice';
import Modal from './Modal';
import ExpenseEditForm from './ExpenseEditForm';
import PaymentForm from './PaymentForm';
import { RecurringPaymentForm } from './RecurringPaymentManager';
import { IconEdit, IconCheck, IconPlus, IconRepeat, IconTrash } from './icons';

function SettleToggle({ expense, onChanged }) {
  const showToast = useToast();
  const [busy, setBusy] = useState(false);
  const settled = !!expense.settledAt;

  if (expense.amount < 0) {
    return (
      <span
        className="shrink-0 w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-bold"
        style={{ color: STATUS.good }}
        title="Estorno: já desconta da fatura, não precisa quitar"
      >
        −
      </span>
    );
  }

  async function toggle() {
    setBusy(true);
    try {
      await api.expenses.settle(expense.id, !settled);
      showToast(settled ? 'Marcado como pendente.' : `Quitado: ${expense.description}`);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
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
  );
}

// Tiles grandes em vez de barrinhas finas — o pedido foi "mais rápido de
// ver quem gastou quanto". O valor em destaque é o total gasto menos os
// abatimentos avulsos já registrados (Pix que a pessoa te mandou) — NÃO
// desconta compras marcadas como "quitado" no cartão, porque isso é
// controle por item de fatura (ver Vencimento dos cartões), separado de
// quanto a pessoa já te devolveu de fato. Tocar num tile expande a lista
// de gastos daquela pessoa, cada um editável e com caixinha de quitar
// (só afeta a fatura do cartão, não esse total), além dos abatimentos já
// registrados.
export default function PersonBreakdown({ data: spenders, expenses, payments, skippedPayments, month, onChanged }) {
  const showToast = useToast();
  const confirm = useConfirm();
  const deleteExpense = useDeleteExpense();
  const [expandedId, setExpandedId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [addingPayment, setAddingPayment] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [savingPayment, setSavingPayment] = useState(false);
  const [repeating, setRepeating] = useState(null);

  // Quem só tem abatimento (ex: fixo, num mês em que ainda não gastou) também
  // aparece, senão o crédito dela ficaria escondido.
  const data = [...(spenders || [])];
  for (const p of [...(payments || []), ...(skippedPayments || [])]) {
    if (!data.some((d) => d.id === p.personId)) data.push({ ...p.person, total: 0 });
  }

  if (data.length === 0) {
    return <p className="text-sm text-muted py-2">Sem lançamentos neste mês.</p>;
  }

  const paymentsByPerson = new Map();
  for (const p of payments || []) {
    paymentsByPerson.set(p.personId, (paymentsByPerson.get(p.personId) || 0) + p.amount);
  }

  const expandedPerson = data.find((d) => d.id === expandedId);
  const expandedExpenses = expandedId ? (expenses || []).filter((e) => e.personId === expandedId) : [];
  const expandedPayments = expandedId ? (payments || []).filter((p) => p.personId === expandedId) : [];
  const expandedSkipped = expandedId ? (skippedPayments || []).filter((p) => p.personId === expandedId) : [];

  async function handleSave(payload) {
    setSaving(true);
    try {
      await api.expenses.update(editing.id, payload);
      showToast('Gasto atualizado!');
      setEditing(null);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreatePayment(payload) {
    setSavingPayment(true);
    try {
      await api.payments.create({ personId: expandedId, ...payload });
      showToast(`Abatido da fatura de ${formatMonthLabel(payload.month).toLowerCase()}!`);
      setAddingPayment(false);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSavingPayment(false);
    }
  }

  async function handleUpdatePayment(payload) {
    setSavingPayment(true);
    try {
      await api.payments.update(editingPayment.id, payload);
      showToast('Abatimento atualizado!');
      setEditingPayment(null);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSavingPayment(false);
    }
  }

  async function handleRepeat(payload) {
    setSavingPayment(true);
    try {
      await api.recurringPayments.create(payload);
      showToast('Pronto: agora desconta sozinho todo mês.');
      setRepeating(null);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSavingPayment(false);
    }
  }

  async function handleDeletePayment(payment) {
    const isFixed = !!payment.recurringMonth;
    const ok = await confirm({
      title: isFixed ? 'Pular este abatimento fixo nesta fatura?' : 'Apagar este abatimento?',
      message: isFixed ? 'Nas próximas ele continua normal. Pra parar de vez, use Mais → Abatimentos fixos → Pausar.' : undefined,
      options: [{ value: true, label: isFixed ? 'Pular só esta fatura' : 'Apagar', danger: true }],
    });
    if (!ok) return;
    try {
      await api.payments.remove(payment.id);
      showToast(isFixed ? 'Pulado nesta fatura.' : 'Abatimento removido.');
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function handleDeleteExpense(expense) {
    if (await deleteExpense(expense)) onChanged?.();
  }

  async function handleSettleAll() {
    const pending = expandedExpenses.filter((e) => !e.settledAt && e.amount >= 0);
    if (pending.length === 0) return;
    const ok = await confirm({
      title: `Marcar tudo de ${expandedPerson.name} como pago?`,
      message: `${pending.length} gasto(s) deste período ficam riscados na fatura. Não muda o total que ela te deve.`,
      options: [{ value: true, label: 'Marcar como pago' }],
    });
    if (!ok) return;
    try {
      await Promise.all(pending.map((e) => api.expenses.settle(e.id, true)));
      showToast(`${pending.length} gasto(s) marcado(s) como pago.`);
      onChanged?.();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        {data.map((d, i) => {
          const rawPending = d.total - (paymentsByPerson.get(d.id) || 0);
          const pending = Math.round((rawPending + Number.EPSILON) * 100) / 100;
          const isCredit = pending < 0;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setExpandedId(expandedId === d.id ? null : d.id);
                setAddingPayment(false);
              }}
              className={`text-left rounded-xl p-3 transition-colors ${
                expandedId === d.id ? 'bg-black/10 dark:bg-white/20' : 'bg-black/5 dark:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                {d.icon ? (
                  <span className="text-sm leading-none shrink-0">{d.icon}</span>
                ) : (
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color || categoricalColor(i) }} />
                )}
                <span className="text-xs text-ink2 dark:text-ink2dk truncate">{d.name}</span>
              </div>
              <span className="text-lg font-bold tabular-nums" style={isCredit ? { color: STATUS.good } : undefined}>
                {isCredit ? `crédito ${formatCurrency(Math.abs(pending))}` : formatCurrency(pending)}
              </span>
              {!isCredit && pending < d.total && (
                <p className="text-[11px] text-muted tabular-nums">de {formatCurrency(d.total)} no total</p>
              )}
            </button>
          );
        })}
      </div>

      {expandedPerson && (
        <div className="mt-3 border-t border-black/5 dark:border-white/10 pt-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <p className="text-xs text-muted">
              {expandedExpenses.length} gasto(s) de {expandedPerson.name} neste período
            </p>
            {expandedExpenses.some((e) => !e.settledAt && e.amount >= 0) && (
              <button
                type="button"
                onClick={handleSettleAll}
                className="flex items-center gap-1 text-xs font-medium shrink-0"
                style={{ color: STATUS.good }}
              >
                <IconCheck width={12} height={12} /> Marcar tudo como pago
              </button>
            )}
          </div>

          {expandedPayments.length > 0 && (
            <ul className="space-y-1 mb-2">
              {expandedPayments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-1.5 pl-3 border-l-2" style={{ borderColor: STATUS.good }}>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium break-words" style={{ color: STATUS.good }}>
                      Abatimento{p.notes ? ` — ${p.notes}` : ''}
                    </p>
                    <p className="text-xs text-muted">
                      {formatDate(p.date)}
                      {p.recurringPaymentId ? ' · fixo' : ''}
                      {p.selfCovers === false ? ' · não entra nas suas dívidas' : ''}
                    </p>
                    {!p.recurringPaymentId && !p.person?.isSelf && (
                      <button type="button" onClick={() => setRepeating(p)} className="mt-0.5 flex items-center gap-1 text-xs font-medium text-accent">
                        <IconRepeat width={12} height={12} /> Repetir todo mês
                      </button>
                    )}
                  </div>
                  <span className="text-sm font-semibold tabular-nums shrink-0" style={{ color: STATUS.good }}>
                    -{formatCurrency(p.amount)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingPayment(p)}
                    className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-ink2 dark:text-ink2dk shrink-0"
                    aria-label="Editar abatimento"
                  >
                    <IconEdit width={14} height={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePayment(p)}
                    className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-criticaldk shrink-0"
                    aria-label="Remover abatimento"
                  >
                    <IconTrash width={14} height={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {expandedSkipped.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setEditingPayment({ ...p, amount: p.recurringPayment?.amount || '' })}
              className="w-full flex items-center gap-3 py-1.5 pl-3 mb-2 border-l-2 border-black/10 dark:border-white/15 text-left text-muted"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm truncate">Abatimento{p.notes ? ` — ${p.notes}` : ''}</span>
                <span className="block text-xs">Pulado nesta fatura. Toque pra trazer de volta.</span>
              </span>
            </button>
          ))}

          {addingPayment ? (
            <div className="rounded-xl bg-black/5 dark:bg-white/10 p-3 mb-2">
              <PaymentForm
                month={month}
                owed={Math.round((expandedPerson.total - (paymentsByPerson.get(expandedId) || 0)) * 100) / 100}
                onSubmit={handleCreatePayment}
                onCancel={() => setAddingPayment(false)}
                saving={savingPayment}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingPayment(true)}
              className="flex items-center gap-1 text-xs font-medium mb-2"
              style={{ color: STATUS.good }}
            >
              <IconPlus width={14} height={14} /> Registrar abatimento (valor avulso, sem quitar item específico)
            </button>
          )}

          <ul className="divide-y divide-black/5 dark:divide-white/10 max-h-80 overflow-y-auto overflow-x-hidden pr-3 -mr-3">
            {expandedExpenses.map((e) => (
              <li key={e.id} className="py-2 flex items-center gap-3">
                <SettleToggle expense={e} onChanged={onChanged} />
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-medium flex items-baseline gap-1.5 min-w-0 ${e.settledAt ? 'line-through text-muted' : ''}`}>
                    <span className="truncate min-w-0">{e.description}</span>
                    {e.installmentTotal && (
                      <span className="text-xs text-muted shrink-0">
                        ({e.installmentNumber}/{e.installmentTotal})
                      </span>
                    )}
                    {e.amount < 0 && <span className="text-[11px] font-medium shrink-0" style={{ color: STATUS.good }}>estorno</span>}
                  </p>
                  <p className="text-xs text-muted truncate">
                    {formatDate(e.date)} · {e.category?.name} · {e.paymentMethod?.name}
                    {e.billingDate ? ` · fatura ${invoiceMonth(e.paymentMethod, e).split('-').reverse().join('/')}` : ''}
                  </p>
                </div>
                <span
                  className={`text-sm font-semibold tabular-nums shrink-0 ${e.settledAt ? 'text-muted line-through' : ''}`}
                  style={e.amount < 0 ? { color: STATUS.good } : undefined}
                >
                  {formatCurrency(e.amount)}
                </span>
                <button
                  type="button"
                  onClick={() => setEditing(e)}
                  className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-ink2 dark:text-ink2dk shrink-0"
                  aria-label="Editar"
                >
                  <IconEdit width={15} height={15} />
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteExpense(e)}
                  className="p-1.5 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-criticaldk shrink-0"
                  aria-label="Excluir"
                >
                  <IconTrash width={15} height={15} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}

      {repeating && (
        <Modal title="Repetir todo mês" onClose={() => setRepeating(null)}>
          <RecurringPaymentForm payment={repeating} onSubmit={handleRepeat} onCancel={() => setRepeating(null)} saving={savingPayment} />
        </Modal>
      )}

      {editingPayment && (
        <Modal title="Editar abatimento" onClose={() => setEditingPayment(null)}>
          <PaymentForm
            initial={editingPayment}
            onSubmit={handleUpdatePayment}
            onCancel={() => setEditingPayment(null)}
            saving={savingPayment}
          />
        </Modal>
      )}
    </div>
  );
}
