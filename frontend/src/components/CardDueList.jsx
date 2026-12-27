import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import { formatCurrency, formatDate, formatDateShort, lateText, toInputDate } from '../lib/format';
import { STATUS } from '../lib/colors';
import { IconCheck, IconChevronRight, IconEdit, IconTrash } from './icons';
import Modal from './Modal';
import ExpenseEditForm from './ExpenseEditForm';

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const sumOf = (rows, field) => round2(rows.reduce((s, r) => s + r[field], 0));

function daysUntil(dateStr) {
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const due = new Date(dateStr);
  const dueUtc = Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate());
  return Math.round((dueUtc - todayUtc) / 86400000);
}

const ALL_ID = '__all__';

const daysText = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

// "em 5 dias", "hoje", "há 2 dias" — e a cor de quão perto está.
function dueStatus(date) {
  const days = daysUntil(date);
  if (days < 0) return { text: `há ${daysText(-days)}`, color: STATUS.critical };
  if (days === 0) return { text: 'hoje', color: STATUS.critical };
  return { text: `em ${daysText(days)}`, color: days <= 3 ? STATUS.critical : days <= 7 ? STATUS.warning : STATUS.good };
}

const byPersonOrder = (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

// Ordem do cadastro, e não de quem deve mais: assim a lista não troca de lugar
// a cada compra marcada como quitada.
function bucketsFor(byPerson, personId) {
  return byPerson.filter((b) => personId === ALL_ID || b.person.id === personId).sort((a, b) => byPersonOrder(a.person, b.person));
}

// O que cada cartão tem pra quem está escolhido: a fatura inteira em "Todos",
// ou só a parte da pessoa. Devolve null se não há compra dela nesse cartão.
function invoiceView(c, personId) {
  const isAll = personId === ALL_ID;
  const people = bucketsFor(c.byPerson, personId);
  if (people.length === 0) return null;
  const items = people.flatMap((b) => b.items);
  const open = items.filter((i) => !i.settledAt);
  // Cartão em que cada compra vence num dia (ex: Renner): o vencimento da
  // fatura é o da compra mais próxima, que pode ser de outra pessoa.
  const dueDate =
    !isAll && c.paymentMethod.dueDateFollowsPurchase
      ? (open.length ? open : items).map((i) => i.billingDate || i.date).sort()[0]
      : c.nextDueDate;
  return {
    card: c.paymentMethod,
    bill: c.bill,
    people,
    dueDate,
    spent: isAll ? c.openInvoiceTotal : people[0].spent,
    pending: isAll ? c.totalPending : people[0].pending,
  };
}

// Compras de faturas anteriores que ficaram sem quitar.
function priorView(c, personId) {
  const people = bucketsFor(c.priorByPerson || [], personId);
  const pending = personId === ALL_ID ? c.priorPendingTotal : people[0]?.pending || 0;
  return pending > 0 ? { card: c.paymentMethod, people, pending } : null;
}

const isBillPaid = (v) => !!v.bill?.paidAt && v.bill.remaining <= 0;

// "Paga" vem do pagamento registrado em Contas do mês; sem ele, se todas as
// compras estão marcadas, diz só que foram quitadas — a data da marcação não
// é a data em que a fatura foi paga.
function doneNotes(v) {
  if (isBillPaid(v)) {
    return [
      { text: `✓ paga em ${formatDateShort(v.bill.paidAt)}`, color: STATUS.good },
      v.bill.lateDays > 0 && { text: lateText(v.bill.lateDays), color: STATUS.serious },
      v.pending > 0 && { text: `${formatCurrency(v.pending)} em compras sem quitar`, color: STATUS.warning },
    ].filter(Boolean);
  }
  return [
    { text: '✓ compras quitadas', color: STATUS.good },
    v.bill && daysUntil(v.dueDate) < 0 && { text: 'pagamento da fatura não registrado', color: STATUS.warning },
  ].filter(Boolean);
}

// Faturas que vencem no mesmo dia ficam juntas, da maior pra menor.
function groupByDueDate(views) {
  const groups = new Map();
  for (const v of views) {
    const key = toInputDate(v.dueDate);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => ({ date, rows: rows.sort((a, b) => b.spent - a.spent), total: sumOf(rows, 'pending') }));
}

function ItemRow({ item, onSettled, onEdit, showSettle }) {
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
        <p className="text-xs text-muted">{formatDate(item.date)}</p>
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

// Um cartão: nome e valor numa linha, e as compras (por pessoa) ao tocar.
// `wide` desfaz o recuo da coluna de datas, pra lista de compras não espremer.
function CardRow({ view, amount, strongAmount = true, notes = [], amountNote, showPeople, showSettle = true, wide, open, onToggle, onSettled, onEdit }) {
  const { card, people } = view;
  const canOpen = people.length > 0;
  return (
    <div>
      <button type="button" aria-expanded={canOpen ? open : undefined} onClick={canOpen ? onToggle : undefined} className="w-full py-2 text-left">
        <span className="flex items-baseline justify-between gap-3 text-sm">
          <span className="font-medium truncate min-w-0">{card.name}</span>
          <span className="shrink-0 flex items-center gap-1">
            <span className={`tabular-nums ${strongAmount ? 'font-semibold' : 'text-ink2 dark:text-ink2dk'}`}>{formatCurrency(amount)}</span>
            <IconChevronRight
              width={14}
              height={14}
              className={`text-muted transition-transform ${open ? 'rotate-90' : ''} ${canOpen ? '' : 'invisible'}`}
            />
          </span>
        </span>
        {(showPeople || amountNote) && (
          <span className="flex justify-between gap-3 text-xs text-muted">
            <span className="truncate min-w-0">{showPeople && people.map((b) => b.person.name).join(', ')}</span>
            {amountNote && <span className="shrink-0 tabular-nums pr-[18px]">{amountNote}</span>}
          </span>
        )}
        {notes.map((n) => (
          <span key={n.text} className="block text-xs font-medium" style={{ color: n.color }}>
            {n.text}
          </span>
        ))}
      </button>

      {open && canOpen && (
        <div className={`pb-2 space-y-2 ${wide ? '-ml-[4.5rem]' : ''}`}>
          {people.map((b) => (
            <div key={b.person.id}>
              <p className="text-xs text-muted">
                <span className="font-semibold text-ink2 dark:text-ink2dk">{b.person.name}</span>
                {' · '}
                {!showSettle
                  ? formatCurrency(b.spent)
                  : b.pending <= 0
                    ? `tudo quitado (${formatCurrency(b.spent)})`
                    : b.pending < b.spent
                      ? `falta ${formatCurrency(b.pending)} de ${formatCurrency(b.spent)}`
                      : `falta ${formatCurrency(b.pending)}`}
              </p>
              <ul>
                {b.items.map((item) => (
                  <ItemRow key={item.id} item={item} onSettled={onSettled} onEdit={onEdit} showSettle={showSettle} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Uma data da agenda: o dia à esquerda e, à direita, o que vence nele.
function DueGroup({ title, status, children }) {
  return (
    <li className="flex py-1">
      <div className="w-[4.5rem] shrink-0 py-2">
        <p className="text-sm font-semibold tabular-nums">{title}</p>
        <p className="text-xs font-medium" style={{ color: status.color }}>
          {status.text}
        </p>
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </li>
  );
}

function Section({ title, total, children }) {
  return (
    <div className="mt-3 pt-3 border-t border-black/5 dark:border-white/10">
      <p className="flex justify-between gap-3 text-xs font-semibold text-muted">
        <span>{title}</span>
        <span className="tabular-nums pr-[18px]">{formatCurrency(total)}</span>
      </p>
      {children}
    </div>
  );
}

function benefitNote(view) {
  const limit = view.card.creditLimit;
  if (view.card.type !== 'VOUCHER' || limit == null) return null;
  const left = round2(limit - view.spent);
  if (left < 0) return { text: `excedeu em ${formatCurrency(-left)}`, color: STATUS.critical };
  return { text: `sobram ${formatCurrency(left)} de ${formatCurrency(limit)}`, color: left <= limit * 0.15 ? STATUS.warning : STATUS.good };
}

export default function CardDueList({ cardInvoices, onSettled }) {
  const showToast = useToast();
  const [expanded, setExpanded] = useState(null);
  const [selectedId, setSelectedId] = useState(ALL_ID);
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

  // Só quem tem alguma compra aqui; quem estava escolhido pode não ter
  // nenhuma no mês pra onde você navegou.
  const people = [
    ...new Map(cardInvoices.flatMap((c) => [...c.byPerson, ...(c.priorByPerson || [])]).map((b) => [b.person.id, b.person])).values(),
  ].sort(byPersonOrder);
  const personId = people.some((p) => p.id === selectedId) ? selectedId : ALL_ID;
  const isAll = personId === ALL_ID;

  // Só cartão de crédito tem fatura a pagar. Pix e Flash já saíram na hora:
  // interessa quanto foi gasto (e, no Flash, quanto sobra).
  const isCredit = (c) => c.paymentMethod.type === 'CREDIT_CARD';
  const viewsOf = (cards) => cards.map((c) => invoiceView(c, personId)).filter(Boolean);
  const invoices = viewsOf(cardInvoices.filter(isCredit));
  const instant = viewsOf(cardInvoices.filter((c) => !isCredit(c)));
  const late = cardInvoices.map((c) => priorView(c, personId)).filter(Boolean);
  const isDone = (v) => v.pending <= 0 || isBillPaid(v);
  const due = invoices.filter((v) => !isDone(v));
  const done = invoices.filter(isDone).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const empty = isAll ? cardInvoices.filter((c) => c.itemCount === 0) : [];
  const lateTotal = sumOf(late, 'pending');

  const rowProps = (section, view) => {
    const key = `${section}:${view.card.id}`;
    return {
      view,
      showPeople: isAll,
      open: expanded === key,
      onToggle: () => setExpanded(expanded === key ? null : key),
      onSettled,
      onEdit: setEditing,
    };
  };

  return (
    <div>
      {people.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-1 -mx-1 px-1">
          {[{ id: ALL_ID, name: 'Todos' }, ...people].map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === personId}
              onClick={() => setSelectedId(p.id)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium border ${
                p.id === personId ? 'bg-blue-600 text-white border-blue-600' : 'border-black/10 dark:border-white/15 text-ink2 dark:text-ink2dk'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <div className="py-1">
        <p className="text-xs text-muted">{isAll ? 'Falta pagar nas faturas' : `Falta pagar · ${people.find((p) => p.id === personId).name}`}</p>
        <p className="text-2xl font-bold tabular-nums">{formatCurrency(sumOf(due, 'pending') + lateTotal)}</p>
      </div>

      {due.length + late.length > 0 ? (
        <ul className="divide-y divide-black/5 dark:divide-white/10">
          {late.length > 0 && (
            <DueGroup title="Atrasado" status={{ text: 'faturas anteriores', color: STATUS.critical }}>
              {late.map((v) => (
                <CardRow key={v.card.id} {...rowProps('late', v)} amount={v.pending} wide />
              ))}
            </DueGroup>
          )}
          {groupByDueDate(due).map((g) => (
            <DueGroup key={g.date} title={formatDateShort(g.date)} status={dueStatus(g.date)}>
              {g.rows.length > 1 && (
                <p className="flex justify-between gap-3 pt-2 pb-1 text-xs font-semibold text-muted">
                  <span>{g.rows.length} faturas</span>
                  <span className="tabular-nums pr-[18px]">{formatCurrency(g.total)}</span>
                </p>
              )}
              {g.rows.map((v) => (
                <CardRow
                  key={v.card.id}
                  {...rowProps('due', v)}
                  amount={v.pending}
                  amountNote={v.pending < v.spent ? `de ${formatCurrency(v.spent)}` : null}
                  notes={isAll && v.bill?.paid > 0 ? [{ text: `${formatCurrency(v.bill.paid)} já pagos`, color: STATUS.good }] : []}
                  wide
                />
              ))}
            </DueGroup>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted py-2">Nenhuma fatura em aberto neste mês.</p>
      )}

      {done.length > 0 && (
        <Section title="Quitadas" total={sumOf(done, 'spent')}>
          {done.map((v) => (
            <CardRow key={v.card.id} {...rowProps('done', v)} amount={v.spent} strongAmount={false} notes={doneNotes(v)} />
          ))}
        </Section>
      )}

      {instant.length > 0 && (
        <Section title="Já pago na hora, sem fatura" total={sumOf(instant, 'spent')}>
          {instant.map((v) => (
            <CardRow
              key={v.card.id}
              {...rowProps('instant', v)}
              amount={v.spent}
              strongAmount={false}
              notes={isAll ? [benefitNote(v)].filter(Boolean) : []}
              showSettle={false}
            />
          ))}
        </Section>
      )}

      {empty.length > 0 && <p className="mt-3 text-xs text-muted">Sem compras neste mês: {empty.map((c) => c.paymentMethod.name).join(', ')}.</p>}

      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onCancel={() => setEditing(null)} saving={saving} />
        </Modal>
      )}
    </div>
  );
}
