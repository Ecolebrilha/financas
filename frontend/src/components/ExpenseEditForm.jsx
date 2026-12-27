import { useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { TextField, NumberField, MoneyField, DateField, MonthField, TextAreaField, SelectField, PrimaryButton } from './fields';
import PersonPicker from './PersonPicker';
import { shiftMonthKey, toInputDate } from '../lib/format';
import { invoiceHint, invoiceMonth } from '../lib/invoice';

// Itens ativos + o atual do gasto, mesmo que ele tenha sido inativado
// depois (senão o select mostraria outro nome no lugar).
const withCurrent = (all, id) => all.filter((x) => x.active || x.id === id);

export default function ExpenseEditForm({ expense, onSave, onCancel, onDelete, saving }) {
  const { people, categories, paymentMethods } = useAppData();
  const initialDate = toInputDate(expense.date);
  const initialBilling = expense.billingDate
    ? invoiceMonth(paymentMethods.find((pm) => pm.id === expense.paymentMethodId), expense)
    : '';
  const [form, setForm] = useState({
    description: expense.description,
    amount: String(Math.abs(expense.amount)),
    isRefund: expense.amount < 0,
    date: initialDate,
    recalcInvoices: false,
    personId: expense.personId,
    paymentMethodId: expense.paymentMethodId,
    categoryId: expense.categoryId,
    notes: expense.notes || '',
    installmentNumber: expense.installmentNumber || '',
    installmentTotal: expense.installmentTotal || '',
    billingDate: initialBilling,
    unpaid: !!expense.unpaid,
    payrollDeducted: !!expense.payrollDeducted,
  });
  // O que é raro fica recolhido, a não ser que este gasto já use algo dali.
  const [showMore, setShowMore] = useState(
    !!((expense.billingDate && !expense.installmentGroupId) || expense.notes || expense.unpaid || expense.payrollDeducted || expense.amount < 0),
  );

  // Só Pix/Débito faz sentido como "ainda não paguei" (cartão já vira fatura,
  // Flash já saiu do saldo na hora). Também só manda o campo se o objeto
  // editado veio com ele — algumas listas montam o gasto sem esse campo, e
  // mandar false por padrão desmarcaria sem querer.
  const selectedMethod = paymentMethods.find((pm) => pm.id === form.paymentMethodId);
  const canMarkUnpaid = selectedMethod?.type === 'PIX' || selectedMethod?.type === 'DEBIT_CARD';

  // Parcelamento é uma compra só: a data vale pra todas as parcelas, e cada uma
  // continua na fatura em que está, a não ser que a pessoa peça pra recalcular.
  const groupDateChanged = !!expense.installmentGroupId && form.date !== initialDate;
  // Data de cobrança pro aviso da fatura (a completa, se a fatura não mudou).
  function hintBillingDate() {
    if (form.billingDate !== initialBilling) return form.billingDate ? `${form.billingDate}-01` : '';
    // Fora de parcelamento, em cartão que segue a data da compra: a fatura anda
    // junto com a data, na mesma distância em meses (1, se o cartão mudou).
    if (selectedMethod?.dueDateFollowsPurchase && !expense.installmentGroupId) {
      if (!expense.billingDate || form.paymentMethodId !== expense.paymentMethodId || !form.date) return '';
      const monthNumber = (key) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
      const months = Math.max(monthNumber(toInputDate(expense.billingDate)) - monthNumber(initialDate), 1);
      return `${shiftMonthKey(form.date.slice(0, 7), months)}-01`;
    }
    if (expense.billingDate) return toInputDate(expense.billingDate);
    return groupDateChanged ? initialDate : '';
  }

  const set = (field) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [field]: value }));
  };

  function handleSubmit(e) {
    e.preventDefault();
    onSave({
      description: form.description.trim(),
      amount: Number(form.amount),
      isRefund: form.isRefund,
      date: form.date,
      personId: form.personId,
      paymentMethodId: form.paymentMethodId,
      categoryId: form.categoryId,
      notes: form.notes || null,
      installmentNumber: form.installmentNumber ? Number(form.installmentNumber) : null,
      installmentTotal: form.installmentTotal ? Number(form.installmentTotal) : null,
      // Só manda se mudou: o mês não guarda o dia, e nos cartões que vencem 1
      // mês após a compra (ex: Renner) reenviar trocaria o vencimento pro dia 1.
      ...(form.billingDate !== initialBilling ? { billingDate: form.billingDate ? `${form.billingDate}-01` : null } : {}),
      ...(groupDateChanged && form.recalcInvoices ? { recalcInvoices: true } : {}),
      ...(expense.unpaid !== undefined ? { unpaid: canMarkUnpaid && form.unpaid } : {}),
      ...(expense.payrollDeducted !== undefined ? { payrollDeducted: form.payrollDeducted } : {}),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <TextField label="Descrição" value={form.description} onChange={set('description')} required />
      <div className="grid grid-cols-2 gap-3">
        <MoneyField label="Valor" min="0.01" value={form.amount} onChange={set('amount')} required />
        <DateField label={expense.installmentGroupId ? 'Data da compra' : 'Data'} value={form.date} onChange={set('date')} required />
      </div>
      <PersonPicker
        people={withCurrent(people, expense.personId)}
        value={form.personId}
        onChange={(id) => setForm((f) => ({ ...f, personId: id }))}
        allowNew
      />
      <div>
        <SelectField label="Pago com" value={form.paymentMethodId} onChange={set('paymentMethodId')} required>
          {withCurrent(paymentMethods, expense.paymentMethodId).map((pm) => (
            <option key={pm.id} value={pm.id}>
              {pm.name}
            </option>
          ))}
        </SelectField>
        {!(groupDateChanged && form.recalcInvoices) && (
          <p className="text-xs text-muted mt-1">{invoiceHint(selectedMethod, form.date, hintBillingDate())}</p>
        )}
      </div>
      <SelectField label="Categoria" value={form.categoryId} onChange={set('categoryId')} required>
        {withCurrent(categories, expense.categoryId).map((c) => (
          <option key={c.id} value={c.id}>
            {c.icon ? `${c.icon} ` : ''}
            {c.name}
          </option>
        ))}
      </SelectField>
      {expense.installmentGroupId && (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Parcela atual" min="1" step="1" value={form.installmentNumber} onChange={set('installmentNumber')} />
            <NumberField label="Total de parcelas" min="1" step="1" value={form.installmentTotal} onChange={set('installmentTotal')} />
          </div>
          <p className="text-xs text-muted mt-1">A data da compra vale pra todas as parcelas. O resto muda só nesta.</p>
          {groupDateChanged && (
            <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk mt-2">
              <input type="checkbox" checked={form.recalcInvoices} onChange={set('recalcInvoices')} className="h-4 w-4 mt-0.5" />
              <span>
                Recalcular também as faturas
                <span className="block text-xs text-muted">Desmarcado, cada parcela continua na fatura em que já está.</span>
              </span>
            </label>
          )}
        </div>
      )}

      <button type="button" onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} className="text-sm font-medium text-accent py-1">
        {showMore ? 'Menos opções' : 'Mais opções (observação, fatura, estorno…)'}
      </button>
      {showMore && (
        <div className="space-y-3">
          <TextAreaField label="Observações" value={form.notes} onChange={set('notes')} />
          <div>
            <MonthField label="Fatura prevista para" value={form.billingDate} onChange={set('billingDate')} />
            <p className="text-xs text-muted mt-1">Só se a cobrança for cair num mês bem diferente da compra.</p>
          </div>
          <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk">
            <input type="checkbox" checked={form.isRefund} onChange={set('isRefund')} className="h-4 w-4 mt-0.5" />
            É um estorno (desconta da fatura em vez de somar)
          </label>
          {canMarkUnpaid && expense.unpaid !== undefined && (
            <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk">
              <input type="checkbox" checked={form.unpaid} onChange={set('unpaid')} className="h-4 w-4 mt-0.5" />
              <span>
                Ainda não paguei esse valor
                <span className="block text-xs text-muted">Fica separado na Caixa até você marcar como pago.</span>
              </span>
            </label>
          )}
          {expense.payrollDeducted !== undefined && (
            <label className="flex items-start gap-2 text-sm text-ink2 dark:text-ink2dk">
              <input type="checkbox" checked={form.payrollDeducted} onChange={set('payrollDeducted')} className="h-4 w-4 mt-0.5" />
              <span>
                Descontado em folha (ex: consignado)
                <span className="block text-xs text-muted">Continua listado, mas não é dívida e não entra em nenhum total.</span>
              </span>
            </label>
          )}
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-black/10 dark:border-white/15 py-3 font-medium">
          Cancelar
        </button>
        <PrimaryButton className="flex-1" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </PrimaryButton>
      </div>
      {onDelete && (
        <button type="button" onClick={onDelete} className="w-full py-2 text-sm font-medium text-criticaldk">
          {expense.recurringTemplateId ? 'Pular este gasto neste mês' : 'Apagar este gasto'}
        </button>
      )}
    </form>
  );
}
