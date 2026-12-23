import { useSearchParams } from 'react-router-dom';
import { useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import { SegmentedControl } from '../components/fields';
import ExpenseQuickForm from '../components/quick/ExpenseQuickForm';
import IncomeQuickForm from '../components/quick/IncomeQuickForm';
import PaymentQuickForm from '../components/quick/PaymentQuickForm';
import RecentExpenses from '../components/quick/RecentExpenses';

const KINDS = [
  { value: 'gasto', label: 'Gasto' },
  { value: 'receita', label: 'Receita' },
  { value: 'recebi', label: 'Me pagaram' },
];

// Tudo que entra no app é lançado daqui: gasto, receita ou o dinheiro que
// alguém te mandou. `?tipo=receita` e `?tipo=recebi` abrem direto na aba.
export default function QuickAdd() {
  const { loading, error, people, reload } = useAppData();
  const [params, setParams] = useSearchParams();
  const kind = KINDS.some((k) => k.value === params.get('tipo')) ? params.get('tipo') : 'gasto';
  const [refreshKey, setRefreshKey] = useState(0);

  if (loading) return <p className="text-muted text-center py-10">Carregando…</p>;
  if (error && people.length === 0) {
    return (
      <div className="text-center py-16 space-y-3">
        <p className="text-sm">{error}</p>
        <button type="button" onClick={reload} className="rounded-xl bg-blue-600 text-white font-semibold px-5 py-2.5">
          Tentar de novo
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Lançar</h1>
      <SegmentedControl options={KINDS} value={kind} onChange={(v) => setParams(v === 'gasto' ? {} : { tipo: v }, { replace: true })} />
      {kind === 'gasto' && (
        <>
          <ExpenseQuickForm onSaved={() => setRefreshKey((k) => k + 1)} />
          <RecentExpenses refreshKey={refreshKey} />
        </>
      )}
      {kind === 'receita' && <IncomeQuickForm />}
      {kind === 'recebi' && <PaymentQuickForm />}
    </div>
  );
}
