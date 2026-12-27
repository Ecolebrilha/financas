import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { useAppData } from '../../context/AppDataContext';
import { useToast } from '../../context/ToastContext';
import PersonPicker from '../PersonPicker';
import PaymentForm from '../PaymentForm';
import { currentPeriodLabel, formatCurrency, formatMonthLabel } from '../../lib/format';
import { pendingByPersonFrom } from '../../lib/pending';

// Atalho pro abatimento (alguém te mandou dinheiro), que antes só dava pra
// registrar entrando na pessoa pelo Painel.
export default function PaymentQuickForm() {
  const { activePeople } = useAppData();
  const showToast = useToast();
  const others = activePeople.filter((p) => !p.isSelf);
  const [personId, setPersonId] = useState('');
  // Fatura que está sendo paga: a atual, ou uma atrasada escolhida no form.
  const [month, setMonth] = useState(currentPeriodLabel);
  const [summary, setSummary] = useState(null);
  const monthRef = useRef(month);
  monthRef.current = month;
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  function load() {
    api.summary
      .get(month)
      .then((s) => s.month === monthRef.current && setSummary(s))
      .catch((e) => showToast(e.message, 'error'));
  }
  useEffect(() => {
    setSummary(null);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  const owed = summary ? pendingByPersonFrom(summary).get(personId) ?? 0 : null;
  const monthName = formatMonthLabel(month).toLowerCase();
  const person = others.find((p) => p.id === personId);

  async function undo(payment) {
    try {
      await api.payments.remove(payment.id);
      showToast('Pagamento desfeito.');
      load();
    } catch (e) {
      showToast(e.message, 'error');
    }
  }

  async function handleSubmit(data) {
    setSaving(true);
    try {
      const payment = await api.payments.create({ personId, ...data });
      showToast(`${person.name} te pagou ${formatCurrency(payment.amount)} da fatura de ${monthName}`, 'success', {
        label: 'Desfazer',
        onClick: () => undo(payment),
      });
      setFormKey((k) => k + 1);
      load();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Alguém te mandou dinheiro? Registre aqui e o valor é abatido do que a pessoa te deve.</p>
      <p className="text-sm text-muted -mt-2">
        É igual todo mês?{' '}
        <Link to="/config/abatimentos-fixos" className="font-medium text-accent">
          Cadastre um abatimento fixo
        </Link>
      </p>
      <PersonPicker label="Quem te pagou" people={others} value={personId} onChange={setPersonId} />
      {person && (
        <>
          <p className="text-sm">
            {owed === null
              ? 'Calculando quanto falta…'
              : owed > 0
                ? `${person.name} te deve ${formatCurrency(owed)} na fatura de ${monthName}.`
                : owed < 0
                  ? `${person.name} está com crédito de ${formatCurrency(-owed)} na fatura de ${monthName}.`
                  : `${person.name} não te deve nada na fatura de ${monthName}.`}
          </p>
          <PaymentForm
            key={`${personId}-${formKey}`}
            month={month}
            onMonthChange={setMonth}
            owed={owed}
            onSubmit={handleSubmit}
            saving={saving}
            submitLabel="Registrar pagamento"
          />
        </>
      )}
    </div>
  );
}
