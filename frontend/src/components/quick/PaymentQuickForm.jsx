import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { useAppData } from '../../context/AppDataContext';
import { useToast } from '../../context/ToastContext';
import PersonPicker from '../PersonPicker';
import PaymentForm from '../PaymentForm';
import { formatCurrency } from '../../lib/format';
import { pendingByPersonFrom } from '../../lib/pending';

// Atalho pro abatimento (alguém te mandou dinheiro), que antes só dava pra
// registrar entrando na pessoa pelo Painel.
export default function PaymentQuickForm() {
  const { activePeople } = useAppData();
  const showToast = useToast();
  const others = activePeople.filter((p) => !p.isSelf);
  const [personId, setPersonId] = useState('');
  const [summary, setSummary] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formKey, setFormKey] = useState(0);

  function load() {
    api.summary
      .get()
      .then(setSummary)
      .catch((e) => showToast(e.message, 'error'));
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, []);

  const owed = summary ? pendingByPersonFrom(summary).get(personId) ?? 0 : null;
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
      showToast(`${person.name} te pagou ${formatCurrency(payment.amount)}`, 'success', {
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
      <PersonPicker label="Quem te pagou" people={others} value={personId} onChange={setPersonId} />
      {person && (
        <>
          <p className="text-sm">
            {owed === null
              ? 'Calculando quanto falta…'
              : owed > 0
                ? `${person.name} te deve ${formatCurrency(owed)} neste período.`
                : owed < 0
                  ? `${person.name} está com crédito de ${formatCurrency(-owed)} neste período.`
                  : `${person.name} não te deve nada neste período.`}
          </p>
          <PaymentForm key={`${personId}-${formKey}`} owed={owed} onSubmit={handleSubmit} saving={saving} submitLabel="Registrar pagamento" />
        </>
      )}
    </div>
  );
}
