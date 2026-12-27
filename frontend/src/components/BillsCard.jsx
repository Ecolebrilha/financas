import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import { useToast } from '../context/ToastContext';
import { useConfirm } from '../context/ConfirmContext';
import Card from './Card';
import Modal from './Modal';
import DueDateModal from './DueDateModal';
import { DateField, MoneyField, PrimaryButton, SelectField, TextField } from './fields';
import { STATUS } from '../lib/colors';
import { changedDueText, formatCurrency, formatDate, formatDateShort, formatDueDates, lateText, toInputDate, todayInput } from '../lib/format';

// Contas do mês: as faturas que vencem no período, o que já foi pago ao
// banco/loja e o que falta, de quem é cada parte, e quanto disso os
// outros ainda vão te mandar.

function Tile({ label, value, hint, color }) {
  return (
    <div className="rounded-xl bg-black/[0.03] dark:bg-white/5 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-lg font-bold tabular-nums" style={color ? { color } : undefined}>
        {value}
      </p>
      {hint && <p className="text-[11px] text-muted leading-snug">{hint}</p>}
    </div>
  );
}

function ProgressBar({ paid, total }) {
  const pct = total > 0 ? Math.min(paid / total, 1) * 100 : 0;
  return (
    <div className="h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden mt-1.5">
      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: STATUS.good }} />
    </div>
  );
}

function BillModal({ bill, month, onClose, onChanged }) {
  const showToast = useToast();
  const confirm = useConfirm();
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState('');
  const [personId, setPersonId] = useState('');
  const [date, setDate] = useState(todayInput());
  const [notes, setNotes] = useState('');
  const [changingDue, setChangingDue] = useState(null);
  const openDues = (bill.dues || []).filter((d) => d.remaining > 0);

  async function pay(payload, message) {
    setSaving(true);
    try {
      await api.bills.pay({ paymentMethodId: bill.id, month, ...payload });
      showToast(message);
      setAmount('');
      setNotes('');
      onChanged();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    const ok = await confirm({
      title: 'Apagar este pagamento?',
      message: 'As compras que ele quitou voltam a ficar pendentes.',
      options: [{ value: true, label: 'Apagar', danger: true }],
    });
    if (!ok) return;
    try {
      await api.bills.removePayment(id);
      showToast('Pagamento apagado.');
      onChanged();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  return (
    <Modal title={bill.name} onClose={onClose}>
      <ul className="mb-3 text-xs text-muted">
        {(bill.dues?.length > 0 ? bill.dues : [bill]).map((d) => (
          <li key={d.originalDueDate || d.dueDate} className="flex items-center justify-between gap-3">
            <span>
              Vence em {formatDate(d.dueDate)}
              {changedDueText(d) && ` (${changedDueText(d)})`}
              {bill.dues?.length > 1 && ` · ${d.remaining > 0 ? `falta ${formatCurrency(d.remaining)}` : 'pago'}`}
            </span>
            {/* Servidor na versão anterior não manda o vencimento original. */}
            {d.originalDueDate && (
              <button type="button" onClick={() => setChangingDue(d)} className="shrink-0 py-1.5 text-sm font-medium text-accent">
                Mudar vencimento
              </button>
            )}
          </li>
        ))}
      </ul>
      {changingDue && <DueDateModal card={bill} due={changingDue} onClose={() => setChangingDue(null)} onSaved={onChanged} />}
      <div className="grid grid-cols-3 gap-2 mb-4">
        <Tile label="Fatura" value={formatCurrency(bill.total)} />
        <Tile label="Já pago" value={formatCurrency(bill.paid)} color={bill.paid > 0 ? STATUS.good : undefined} />
        <Tile label="Falta" value={formatCurrency(bill.remaining)} color={bill.remaining > 0 ? STATUS.critical : STATUS.good} />
      </div>

      <h3 className="text-sm font-semibold mb-1">Parte de cada um</h3>
      <table className="w-full text-sm mb-4">
        <thead>
          <tr className="text-xs text-muted">
            <th className="text-left font-normal py-1">Pessoa</th>
            <th className="text-right font-normal">Parte</th>
            <th className="text-right font-normal">Pago</th>
            <th className="text-right font-normal">Falta</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-black/5 dark:divide-white/10">
          {bill.people.map((p) => (
            <tr key={p.personId}>
              <td className="py-1.5">{p.person.isSelf ? 'Você' : p.person.name}</td>
              <td className="text-right tabular-nums">{formatCurrency(p.share)}</td>
              <td className="text-right tabular-nums text-muted">{formatCurrency(p.paid)}</td>
              <td className="text-right tabular-nums font-medium" style={{ color: p.remaining > 0 ? undefined : STATUS.good }}>
                {p.remaining > 0 ? formatCurrency(p.remaining) : 'ok'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {bill.payments.length > 0 && (
        <>
          <h3 className="text-sm font-semibold mb-1">Pagamentos feitos</h3>
          <ul className="divide-y divide-black/5 dark:divide-white/10 mb-4">
            {bill.payments.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm">
                    {formatCurrency(p.amount)}{' '}
                    <span className="text-xs text-muted">· {p.person ? `parte de ${p.person.name}` : 'dividido entre todos'}</span>
                  </p>
                  <p className="text-xs text-muted">
                    {formatDate(p.date)}
                    {p.notes ? ` · ${p.notes}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => remove(p.id)} className="text-xs text-criticaldk shrink-0">
                  apagar
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {bill.remaining > 0 && (
        <div className="space-y-3">
          <PrimaryButton
            type="button"
            disabled={saving}
            onClick={() => pay({ date }, `${bill.name}: marcada como paga.`)}
          >
            Paguei tudo que falta ({formatCurrency(bill.remaining)})
          </PrimaryButton>
          {openDues.length > 1 && (
            <button
              type="button"
              disabled={saving}
              onClick={() => pay({ amount: openDues[0].remaining, date }, `${bill.name}: vencimento de ${formatDateShort(openDues[0].dueDate)} pago.`)}
              className="w-full rounded-xl border border-black/10 dark:border-white/15 py-3 text-sm font-semibold disabled:opacity-50"
            >
              Paguei só a de {formatDateShort(openDues[0].dueDate)} ({formatCurrency(openDues[0].remaining)})
            </button>
          )}

          <form
            className="space-y-3 rounded-xl border border-black/10 dark:border-white/10 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!(Number(amount) > 0)) return;
              pay({ amount: Number(amount), personId: personId || null, date, notes }, 'Pagamento registrado.');
            }}
          >
            <p className="text-sm font-semibold">Ou registre um pagamento parcial</p>
            <MoneyField label="Valor pago" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <SelectField label="Esse valor é a parte de quem?" value={personId} onChange={(e) => setPersonId(e.target.value)}>
              <option value="">Dividido entre todos (proporcional)</option>
              {bill.people.map((p) => (
                <option key={p.personId} value={p.personId}>
                  {p.person.isSelf ? 'Minha parte' : `Parte de ${p.person.name}`}
                </option>
              ))}
            </SelectField>
            <DateField label="Data do pagamento" value={date} onChange={(e) => setDate(e.target.value)} />
            <TextField label="Observação (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <PrimaryButton disabled={saving || !(Number(amount) > 0)}>Registrar pagamento</PrimaryButton>
          </form>
        </div>
      )}
    </Modal>
  );
}

// `onLoaded` devolve os dados pro Painel (avisos do topo); `onChanged` avisa
// que um pagamento mudou, porque ele também quita compras nos cartões.
export default function BillsCard({ month, reloadKey, onLoaded, onChanged }) {
  const [data, setData] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [showOthers, setShowOthers] = useState(false);

  const monthRef = useRef(month);
  monthRef.current = month;

  function load() {
    api.bills
      .get(month)
      .then((d) => {
        if (d.month !== monthRef.current) return;
        setData(d);
        onLoaded?.(d);
      })
      .catch(() => {});
  }

  useEffect(() => {
    setData(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, reloadKey]);

  if (!data || !data.tracked || data.cards.length === 0) return null;
  const { totals, cards, others } = data;
  const open = cards.find((c) => c.id === openId);
  const pocketPositive = totals.fromPocket > 0;

  return (
    <Card
      title="Contas do mês"
      action={
        <span className="text-xs font-medium" style={{ color: totals.remaining > 0 ? STATUS.critical : STATUS.good }}>
          {totals.remaining > 0 ? `falta ${formatCurrency(totals.remaining)}` : 'tudo pago'}
        </span>
      }
    >
      <p className="text-xs text-muted -mt-2 mb-3">Toque numa conta pra marcar como paga ou registrar um pagamento parcial.</p>

      <div className="grid grid-cols-2 gap-2">
        <Tile label="Falta pagar às lojas" value={formatCurrency(totals.remaining)} hint="soma do que falta em todas as faturas" />
        <Tile label="Sua parte que falta" value={formatCurrency(totals.selfRemaining)} hint="só as suas compras nessas faturas" />
        <button type="button" className="text-left" onClick={() => setShowOthers((v) => !v)}>
          <Tile
            label="Falta te mandarem"
            value={formatCurrency(totals.othersOwe)}
            hint={showOthers ? 'toque pra esconder' : 'toque pra ver quem'}
          />
        </button>
        <Tile
          label={pocketPositive ? 'Sai do seu bolso' : 'Sobra pra você'}
          value={formatCurrency(Math.abs(totals.fromPocket))}
          color={pocketPositive ? STATUS.warning : STATUS.good}
          hint="se todo mundo mandar o que deve"
        />
      </div>

      {showOthers && (
        <div className="mt-2 rounded-xl border border-black/10 dark:border-white/10 p-3 space-y-2">
          {others.map((p) => (
            <div key={p.id}>
              <div className="flex justify-between text-sm">
                <span className="font-medium">{p.name}</span>
                <span className="tabular-nums font-semibold">
                  {p.credit > 0 ? `crédito ${formatCurrency(p.credit)}` : formatCurrency(p.owes)}
                </span>
              </div>
              <p className="text-[11px] text-muted leading-snug">
                Gastou {formatCurrency(p.spent)} no período e já te mandou {formatCurrency(p.sent)}.
                {p.inBills > 0 && ` Desse total, ${formatCurrency(p.inBills)} é a parte de ${p.name} nas faturas que faltam pagar; o resto é o que você já adiantou (Pix, Flash, empréstimos…).`}
              </p>
            </div>
          ))}
        </div>
      )}

      <p className="text-xs text-muted mt-3 mb-1">
        Conta: falta pagar {formatCurrency(totals.remaining)} − falta te mandarem {formatCurrency(totals.othersOwe)} ={' '}
        {pocketPositive ? 'sai do seu bolso' : 'sobra'} {formatCurrency(Math.abs(totals.fromPocket))}.
      </p>

      <ul className="divide-y divide-black/5 dark:divide-white/10 mt-2">
        {cards.map((c) => (
          <li key={c.id}>
            <button type="button" className="w-full text-left py-2.5" onClick={() => setOpenId(c.id)}>
              <div className="flex items-baseline justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{c.name}</p>
                  <p className="text-xs text-muted">
                    vence {formatDueDates(c)} · fatura {formatCurrency(c.total)}
                    {c.paid > 0 && c.remaining > 0 && ` · pago ${formatCurrency(c.paid)}`}
                    {c.paidAt && c.remaining <= 0 && ` · paga em ${formatDateShort(c.paidAt)}`}
                  </p>
                  {c.remaining <= 0 && c.lateDays > 0 && (
                    <p className="text-xs font-medium" style={{ color: STATUS.serious }}>
                      {lateText(c.lateDays)}
                    </p>
                  )}
                  {c.remaining > 0 && toInputDate(c.dueDate) < todayInput() && (
                    <p className="text-xs font-medium" style={{ color: STATUS.critical }}>
                      vencida
                    </p>
                  )}
                </div>
                <span
                  className="text-sm font-semibold tabular-nums shrink-0"
                  style={{ color: c.remaining > 0 ? undefined : STATUS.good }}
                >
                  {c.remaining > 0 ? formatCurrency(c.remaining) : '✓ paga'}
                </span>
              </div>
              <ProgressBar paid={c.paid} total={c.total} />
            </button>
          </li>
        ))}
      </ul>

      {open && (
        <BillModal
          bill={open}
          month={month}
          onClose={() => setOpenId(null)}
          onChanged={() => {
            load();
            onChanged?.();
          }}
        />
      )}
    </Card>
  );
}
