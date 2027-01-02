import { useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import { changedDueText, formatCurrency, formatDateShort, formatMonthShort, lateText, toInputDate } from '../lib/format';
import { categoricalColor, STATUS } from '../lib/colors';
import { IconCheck, IconChevronRight } from './icons';
import Modal from './Modal';
import ExpenseEditForm from './ExpenseEditForm';
import DueDateModal from './DueDateModal';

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
const SOON_DAYS = 7;

// "em 5 dias", "hoje", "venceu há 2 dias" e a cor da urgência.
function dueStatus(date) {
  const days = daysUntil(date);
  if (days < 0) return { text: days === -1 ? 'venceu ontem' : `venceu há ${-days} dias`, color: STATUS.critical };
  if (days === 0) return { text: 'hoje', color: STATUS.critical };
  return {
    text: days === 1 ? 'amanhã' : `em ${days} dias`,
    color: days <= 3 ? STATUS.critical : days <= SOON_DAYS ? STATUS.warning : undefined,
  };
}

// "Cartão Nubank" -> "Nubank": neste quadro quase tudo é cartão.
const shortName = (name) => name.replace(/^Cartão (?=[A-ZÀ-Ý])/, '');

const byPersonOrder = (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

// O que um cartão tem num vencimento pra quem está escolhido: tudo, em
// "Todos", ou só a parte da pessoa. Devolve null se não há compra dela. As
// pessoas ficam na ordem do cadastro, e não de quem deve mais: assim a lista
// não troca de lugar a cada compra marcada como quitada.
function dueView(card, due, personId) {
  const people = due.byPerson
    .filter((b) => personId === ALL_ID || b.person.id === personId)
    .sort((a, b) => byPersonOrder(a.person, b.person));
  if (people.length === 0) return null;
  return {
    key: `${card.id}:${toInputDate(due.originalDueDate || due.dueDate)}`,
    card,
    bill: due.bill,
    dueDate: due.dueDate,
    originalDueDate: due.originalDueDate,
    people,
    spent: sumOf(people, 'spent'),
    pending: sumOf(people, 'pending'),
  };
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

function benefitNotes({ card, spent }) {
  const limit = card.creditLimit;
  if (card.type !== 'VOUCHER' || limit == null) return [];
  const left = round2(limit - spent);
  const carry = card.creditLimitCarry;
  return [
    left < 0
      ? { text: `excedeu em ${formatCurrency(-left)}`, color: STATUS.critical }
      : { text: `sobram ${formatCurrency(left)} de ${formatCurrency(limit)}`, color: left <= limit * 0.15 ? STATUS.warning : STATUS.good },
    carry > 0 && { text: `com ${formatCurrency(carry)} do mês anterior` },
  ].filter(Boolean);
}

// Faturas que vencem no mesmo dia ficam juntas, da maior pra menor.
function groupByDueDate(views) {
  const groups = new Map();
  for (const v of views) {
    const date = toInputDate(v.dueDate);
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(v);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => ({ date, rows: rows.sort((a, b) => b.spent - a.spent), total: sumOf(rows, 'pending') }));
}

// Bolinha da pessoa: o ícone do cadastro ou a inicial, na cor dela.
function PersonDot({ person }) {
  const color = person.color || categoricalColor(person.sortOrder);
  return (
    <span
      title={person.name}
      className="inline-flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold leading-none text-white ring-2 ring-surface dark:ring-surfacedk shrink-0"
      style={{ backgroundColor: color }}
    >
      {person.icon || person.name.charAt(0).toUpperCase()}
    </span>
  );
}

const MAX_DOTS = 4;

function PeopleDots({ people }) {
  const shown = people.length > MAX_DOTS ? people.slice(0, MAX_DOTS - 1) : people;
  return (
    <span className="flex items-center -space-x-1 shrink-0" role="img" aria-label={people.map((b) => b.person.name).join(', ')}>
      {shown.map((b) => (
        <PersonDot key={b.person.id} person={b.person} />
      ))}
      {people.length > shown.length && <span className="pl-2 text-[11px] text-muted">+{people.length - shown.length}</span>}
    </span>
  );
}

// Uma compra: a caixinha quita; tocar no resto abre pra editar ou apagar.
function ItemRow({ item, onSettled, onEdit, showSettle }) {
  const showToast = useToast();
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

  return (
    <li className="flex items-center">
      {/* Estorno já desconta da fatura: não tem o que quitar. */}
      {showSettle && !isRefund && (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          className="shrink-0 p-2 -ml-2 disabled:opacity-50"
          aria-label={settled ? 'Marcar como pendente' : 'Marcar como quitado'}
        >
          <span
            className="w-5 h-5 rounded-md border flex items-center justify-center"
            style={{
              borderColor: settled ? STATUS.good : 'rgba(137,135,129,0.5)',
              backgroundColor: settled ? STATUS.good : 'transparent',
            }}
          >
            {settled && <IconCheck width={12} height={12} color="white" />}
          </span>
        </button>
      )}
      {showSettle && isRefund && <span className="w-7 shrink-0" />}
      <button type="button" onClick={() => onEdit(item)} className="flex-1 min-w-0 py-1.5 flex items-center gap-3 text-left active:opacity-60">
        <span className="flex-1 min-w-0">
          <span className={`block truncate text-sm ${settled ? 'line-through text-muted' : ''}`}>{item.description}</span>
          <span className="block text-xs text-muted">
            {formatDateShort(item.date)}
            {item.installmentTotal > 1 && ` · parcela ${item.installmentNumber} de ${item.installmentTotal}`}
            {isRefund && ' · estorno'}
          </span>
        </span>
        <span
          className={`text-sm tabular-nums shrink-0 ${settled ? 'text-muted line-through' : ''}`}
          style={isRefund ? { color: STATUS.good } : undefined}
        >
          {formatCurrency(item.amount)}
        </span>
      </button>
    </li>
  );
}

// As compras de um cartão, separadas por pessoa quando há mais de uma.
function Purchases({ people, showNames, showSettle, onSettled, onEdit }) {
  return (
    <div className="mt-1 mb-2 pt-2 border-t border-black/5 dark:border-white/10 space-y-3">
      {people.map((b) => (
        <div key={b.person.id}>
          {showNames && (
            <p className="flex items-center gap-2 text-xs">
              <PersonDot person={b.person} />
              <span className="flex-1 min-w-0 truncate font-semibold">{b.person.name}</span>
              <span className="text-muted tabular-nums shrink-0">
                {!showSettle
                  ? formatCurrency(b.spent)
                  : b.pending <= 0
                    ? '✓ tudo quitado'
                    : b.pending < b.spent
                      ? `falta ${formatCurrency(b.pending)} de ${formatCurrency(b.spent)}`
                      : `falta ${formatCurrency(b.pending)}`}
              </span>
            </p>
          )}
          <ul>
            {b.items.map((item) => (
              <ItemRow key={item.id} item={item} onSettled={onSettled} onEdit={onEdit} showSettle={showSettle} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// Um cartão numa linha; tocar mostra as compras. `tile` é o dia, quando a
// linha está sozinha na data; aí as pessoas vão embaixo do valor, pra sobrar
// espaço pro nome.
function CardRow({ view, amount, muted, tile, subtitle, notes = [], showPeople, showSettle = true, open, onToggle, onSettled, onEdit, onChangeDue }) {
  const changed = changedDueText(view);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={onToggle} className={`w-full flex items-center gap-3 text-left ${tile ? 'py-2.5' : 'py-2'}`}>
        {tile}
        <span className="flex-1 min-w-0">
          <span className={`line-clamp-2 text-sm font-medium ${muted ? 'text-ink2 dark:text-ink2dk' : ''}`}>{shortName(view.card.name)}</span>
          {subtitle}
          {changed && <span className="block text-xs text-muted">venc. {changed}</span>}
          {notes.map((n) => (
            <span key={n.text} className={`block text-xs ${n.color ? '' : 'text-muted'}`} style={{ color: n.color }}>
              {n.text}
            </span>
          ))}
        </span>
        {showPeople && !tile && <PeopleDots people={view.people} />}
        <span className="shrink-0 text-right tabular-nums">
          <span className={`block text-sm ${muted ? 'text-ink2 dark:text-ink2dk' : 'font-semibold'}`}>{formatCurrency(amount)}</span>
          {amount < view.spent && <span className="block text-xs text-muted">de {formatCurrency(view.spent)}</span>}
          {showPeople && tile && (
            <span className="mt-1 flex justify-end">
              <PeopleDots people={view.people} />
            </span>
          )}
        </span>
        <IconChevronRight width={14} height={14} className={`shrink-0 -ml-1 text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {/* Servidor na versão anterior não manda o vencimento original. */}
      {open && view.card.type === 'CREDIT_CARD' && view.originalDueDate && (
        <button type="button" onClick={() => onChangeDue(view)} className="py-1.5 text-sm font-medium text-accent">
          Mudar vencimento desta fatura
        </button>
      )}
      {open && (
        <Purchases people={view.people} showNames={showPeople} showSettle={showSettle} onSettled={onSettled} onEdit={onEdit} />
      )}
    </div>
  );
}

function DateTile({ date }) {
  return (
    <span className="w-11 h-11 shrink-0 rounded-xl bg-black/5 dark:bg-white/[0.07] flex flex-col items-center justify-center leading-none">
      <span className="text-base font-bold tabular-nums">{date.slice(8, 10)}</span>
      <span className="mt-0.5 text-[10px] font-medium uppercase text-muted">{formatMonthShort(date.slice(0, 7))}</span>
    </span>
  );
}

const BLOCK = 'rounded-xl bg-black/[0.03] dark:bg-white/[0.04] px-3';

// Tudo que vence num dia. Com um cartão só, o dia fica na própria linha.
function DueBlock({ group, row }) {
  const status = dueStatus(group.date);
  const statusLine = (
    <span className={`block text-xs ${status.color ? 'font-medium' : 'text-muted'}`} style={{ color: status.color }}>
      {status.text}
    </span>
  );
  const tile = <DateTile date={group.date} />;
  if (group.rows.length === 1) return <li className={BLOCK}>{row(group.rows[0], { tile, subtitle: statusLine })}</li>;
  return (
    <li className={BLOCK}>
      <div className="flex items-center gap-3 py-2.5">
        {tile}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium">{group.rows.length} faturas</span>
          {statusLine}
        </span>
        <span className="text-sm font-semibold tabular-nums pr-[22px]">{formatCurrency(group.total)}</span>
      </div>
      <div className="pb-1 border-t border-black/5 dark:border-white/10 divide-y divide-black/5 dark:divide-white/5">
        {group.rows.map((v) => row(v, {}))}
      </div>
    </li>
  );
}

function Section({ title, total, children }) {
  return (
    <div className="mt-4">
      <p className="flex justify-between gap-3 mb-1.5 px-3 text-xs font-semibold text-muted">
        <span>{title}</span>
        <span className="tabular-nums pr-[22px]">{formatCurrency(total)}</span>
      </p>
      <div className={`${BLOCK} divide-y divide-black/5 dark:divide-white/5`}>{children}</div>
    </div>
  );
}

// Vencimentos do mês e os de antes que ficaram sem quitar. Enquanto o servidor
// não manda `dues`/`priorDues` (versão anterior), vale a fatura inteira.
function duesOf(c) {
  const current = c.dues || [{ dueDate: c.nextDueDate, byPerson: c.byPerson, bill: c.bill }];
  return { current, prior: c.priorDues || [] };
}

// O que ficou sem quitar de faturas anteriores só entra na lista no período
// atual (`isCurrent`). Nos outros meses ele empurraria pra baixo as faturas do
// mês escolhido, então vira um aviso com atalho (`onGoToCurrent`).
export default function CardDueList({ cardInvoices, isCurrent, onGoToCurrent, onSettled }) {
  const showToast = useToast();
  const deleteExpense = useDeleteExpense();
  const [expanded, setExpanded] = useState(null);
  const [selectedId, setSelectedId] = useState(ALL_ID);
  const [editing, setEditing] = useState(null);
  const [changingDue, setChangingDue] = useState(null);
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

  async function handleDelete() {
    if (!(await deleteExpense(editing))) return;
    setEditing(null);
    onSettled();
  }

  // Só quem tem alguma compra aqui; quem estava escolhido pode não ter
  // nenhuma no mês pra onde você navegou.
  const allBuckets = cardInvoices.flatMap((c) => [...c.byPerson, ...(isCurrent ? duesOf(c).prior.flatMap((d) => d.byPerson) : [])]);
  const people = [...new Map(allBuckets.map((b) => [b.person.id, b.person])).values()].sort(byPersonOrder);
  const personId = people.some((p) => p.id === selectedId) ? selectedId : ALL_ID;
  const isAll = personId === ALL_ID;

  // Só cartão de crédito tem fatura a pagar. Pix e Flash já saíram na hora:
  // interessa quanto foi gasto (e, no Flash, quanto sobra).
  const isCredit = (c) => c.paymentMethod.type === 'CREDIT_CARD';
  const viewsOf = (cards, which) =>
    cards.flatMap((c) => duesOf(c)[which].map((d) => dueView(c.paymentMethod, d, personId))).filter(Boolean);
  const credit = cardInvoices.filter(isCredit);
  const invoices = viewsOf(credit, 'current');
  const prior = viewsOf(credit, 'prior').filter((v) => v.pending > 0);
  const instant = viewsOf(cardInvoices.filter((c) => !isCredit(c)), 'current');
  const isDone = (v) => v.pending <= 0 || isBillPaid(v);
  const due = [...(isCurrent ? prior : []), ...invoices.filter((v) => !isDone(v))];
  const priorTotal = isCurrent ? 0 : sumOf(prior, 'pending');
  const done = invoices.filter(isDone).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const empty = isAll ? cardInvoices.filter((c) => c.itemCount === 0) : [];
  const lateTotal = sumOf(due.filter((v) => daysUntil(v.dueDate) < 0), 'pending');
  const soonTotal = sumOf(due.filter((v) => daysUntil(v.dueDate) >= 0 && daysUntil(v.dueDate) <= SOON_DAYS), 'pending');

  const row = (view, props) => (
    <CardRow
      key={view.key}
      view={view}
      amount={view.pending}
      showPeople={isAll}
      open={expanded === view.key}
      onToggle={() => setExpanded(expanded === view.key ? null : view.key)}
      onSettled={onSettled}
      onEdit={setEditing}
      onChangeDue={setChangingDue}
      {...props}
    />
  );
  const dueRow = (view, props) =>
    row(view, { ...props, notes: isAll && view.bill?.paid > 0 ? [{ text: `pago ${formatCurrency(view.bill.paid)}`, color: STATUS.good }] : [] });

  return (
    <div>
      {people.length > 1 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {[{ id: ALL_ID, name: 'Todos' }, ...people].map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={p.id === personId}
              onClick={() => setSelectedId(p.id)}
              className={`shrink-0 flex items-center gap-1.5 rounded-full py-1.5 pr-3 text-sm font-medium border ${p.id === ALL_ID ? 'pl-3' : 'pl-1.5'} ${
                p.id === personId ? 'bg-blue-600 text-white border-blue-600' : 'border-black/10 dark:border-white/15 text-ink2 dark:text-ink2dk'
              }`}
            >
              {p.id !== ALL_ID && <PersonDot person={p} />}
              {p.name}
            </button>
          ))}
        </div>
      )}

      <div className="mb-3">
        <p className="text-xs text-muted">{isAll ? 'Falta pagar nas faturas' : `Falta pagar · ${people.find((p) => p.id === personId).name}`}</p>
        <p className="text-2xl font-bold tabular-nums">{formatCurrency(sumOf(due, 'pending'))}</p>
        {lateTotal > 0 && (
          <p className="text-xs font-medium" style={{ color: STATUS.critical }}>
            {formatCurrency(lateTotal)} já venceram
          </p>
        )}
        {soonTotal > 0 && (
          <p className="text-xs font-medium" style={{ color: STATUS.warning }}>
            {formatCurrency(soonTotal)} vencem em até {SOON_DAYS} dias
          </p>
        )}
      </div>

      {priorTotal > 0 && (
        <button type="button" onClick={onGoToCurrent} className="w-full mb-3 text-left text-xs text-muted">
          Fora deste total, há {formatCurrency(priorTotal)} de faturas anteriores sem quitar.{' '}
          <span className="font-medium text-accent">Ver no período atual</span>
        </button>
      )}

      {due.length > 0 ? (
        <ul className="space-y-2">
          {groupByDueDate(due).map((g) => (
            <DueBlock key={g.date} group={g} row={dueRow} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted py-2">Nenhuma fatura em aberto neste mês.</p>
      )}

      {done.length > 0 && (
        <Section title="Quitadas" total={sumOf(done, 'spent')}>
          {done.map((v) =>
            row(v, {
              amount: v.spent,
              muted: true,
              subtitle: <span className="block text-xs text-muted">vencimento {formatDateShort(v.dueDate)}</span>,
              notes: doneNotes(v),
            }),
          )}
        </Section>
      )}

      {instant.length > 0 && (
        <Section title="Já pago na hora, sem fatura" total={sumOf(instant, 'spent')}>
          {instant.map((v) =>
            row(v, { amount: v.spent, muted: true, showSettle: false, notes: isAll ? benefitNotes(v) : [] }),
          )}
        </Section>
      )}

      {empty.length > 0 && (
        <p className="mt-3 px-3 text-xs text-muted">Sem compras neste mês: {empty.map((c) => shortName(c.paymentMethod.name)).join(', ')}.</p>
      )}

      {changingDue && (
        <DueDateModal card={changingDue.card} due={changingDue} onClose={() => setChangingDue(null)} onSaved={onSettled} />
      )}

      {editing && (
        <Modal title="Editar gasto" onClose={() => setEditing(null)}>
          <ExpenseEditForm expense={editing} onSave={handleSave} onCancel={() => setEditing(null)} onDelete={handleDelete} saving={saving} />
        </Modal>
      )}
    </div>
  );
}
