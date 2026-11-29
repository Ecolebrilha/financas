import { useState } from 'react';
import { useAppData } from '../context/AppDataContext';
import PeriodPicker from '../components/PeriodPicker';
import BudgetCard from '../components/BudgetCard';
import ProjectionCard from '../components/ProjectionCard';
import { currentPeriodLabel } from '../lib/format';

// Planejamento à parte do Painel: teto de gastos por período e a projeção
// mês a mês (com os cenários do carro).
export default function Planning() {
  const { categories } = useAppData();
  const [month, setMonth] = useState(currentPeriodLabel());

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Planejamento</h1>
      <PeriodPicker month={month} onChange={setMonth} />
      <BudgetCard month={month} categories={categories} />
      <ProjectionCard />
    </div>
  );
}
