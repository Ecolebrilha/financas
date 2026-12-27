import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/client';
import { useAppData } from '../context/AppDataContext';
import { useToast } from '../context/ToastContext';
import { useDeleteExpense } from '../hooks/useDeleteExpense';
import { useDeleteIncome } from '../hooks/useDeleteIncome';
import Card from '../components/Card';
import PeriodPicker from '../components/PeriodPicker';
import AttentionCard from '../components/AttentionCard';
import MonthOverview from '../components/MonthOverview';
import CardWithdrawalAdvice from '../components/CardWithdrawalAdvice';
import PersonBreakdown from '../components/PersonBreakdown';
import TopExpenses from '../components/TopExpenses';
import BarListChart from '../components/BarListChart';
import CardDueList from '../components/CardDueList';
import InstallmentsList from '../components/InstallmentsList';
import CreditLimits from '../components/CreditLimits';
import BillsCard from '../components/BillsCard';
import FixedItemsCard from '../components/FixedItemsCard';
import Modal from '../components/Modal';
import { SegmentedControl } from '../components/fields';
import { RecurringForm } from '../components/RecurringManager';
import { RecurringIncomeForm } from '../components/RecurringIncomeManager';
import { IncomeForm } from '../components/IncomesManager';
import ExpenseEditForm from '../components/ExpenseEditForm';
import { STATUS } from '../lib/colors';
import { currentPeriodLabel, formatCurrency, shiftMonthKey } from '../lib/format';

const TABS = [
  { value: 'resumo', label: 'Resumo' },
  { value: 'pessoas', label: 'Pessoas' },
  { value: 'cartoes', label: 'Cartões' },
  { value: 'detalhes', label: 'Detalhes' },
];

// Painéis já carregados (por período), pra trocar de mês mostrar na hora
// o que já foi visto — e atualizar por trás. Qualquer alteração feita no
// Painel limpa tudo (o saldo de um mês mexe nos seguintes).
const summaryCache = new Map();

export default function Dashboard() {
  const { paymentMethods, activePeople, reload: reloadAppData } = useAppData();
  const showToast = useToast();
  const navigate = useNavigate();
  const deleteExpense = useDeleteExpense();
  const deleteIncome = useDeleteIncome();

  // Aba e período ficam no endereço: recarregar, voltar ou mandar o link
  // reabre exatamente onde estava.
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get('aba')) ? params.get('aba') : 'resumo';
  const currentMonth = currentPeriodLabel();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('mes') || '') ? params.get('mes') : currentMonth;

  function go({ nextTab = tab, nextMonth = month }) {
    const next = {};
    if (nextTab !== 'resumo') next.aba = nextTab;
    if (nextMonth !== currentMonth) next.mes = nextMonth;
    setParams(next, { replace: true });
  }

  const [summary, setSummary] = useState(null);
  const [bills, setBills] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Editar/excluir aqui mexe só no lançamento JÁ MATERIALIZADO deste mês
  // (o que você vê na tela) — não no template recorrente, já que o valor
  // de muita receita/gasto "fixo" varia de mês a mês (ex: "Salário
  // (restante)"), então editar aqui não deveria mudar o padrão dos
  // próximos meses. Pra mexer no template em si (dia do mês, valor
  // padrão etc), use Mais → Receitas/Gastos fixos.
  const [editingIncome, setEditingIncome] = useState(null);
  const [editingExpense, setEditingExpense] = useState(null);
  const [creatingRecurringIncome, setCreatingRecurringIncome] = useState(false);
  const [creatingRecurringExpense, setCreatingRecurringExpense] = useState(false);
  const [saving, setSaving] = useState(false);

  const monthRef = useRef(month);
  monthRef.current = month;
  const [reloadKey, setReloadKey] = useState(0);

  function fetchMonth(m) {
    return api.summary.get(m).then((data) => {
      summaryCache.set(m, data);
      if (monthRef.current === m) setSummary(data);
      return data;
    });
  }

  // Pré-carrega o mês anterior e o seguinte, pra próxima troca ser instantânea.
  function prefetchNeighbors(m) {
    for (const k of [shiftMonthKey(m, 1), shiftMonthKey(m, -1)]) {
      if (!summaryCache.has(k)) fetchMonth(k).catch(() => {});
    }
  }

  function show(m) {
    setSummary(summaryCache.get(m) || null);
    setError(null);
    setLoading(true);
    fetchMonth(m)
      .then(() => prefetchNeighbors(m))
      .catch((e) => {
        if (monthRef.current === m) setError(e.message);
      })
      .finally(() => {
        if (monthRef.current === m) setLoading(false);
      });
  }

  // Depois de qualquer alteração: o cache de todos os meses fica velho, mas o
  // que está na tela continua até o novo chegar (sem piscar "Carregando").
  function load() {
    const shown = summaryCache.get(month);
    summaryCache.clear();
    if (shown) summaryCache.set(month, shown);
    setReloadKey((k) => k + 1);
    show(month);
    // paymentMethods (usado em "Limites de crédito") vem do AppDataContext,
    // carregado só uma vez quando o app abre — sem isso, o usedLimit
    // mostrado aqui fica desatualizado assim que você lança/edita um
    // gasto em qualquer lugar (inclusive fora do Painel), até recarregar
    // a página inteira.
    reloadAppData();
  }

  useEffect(() => {
    setBills(null);
    show(month);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);
  // Ao abrir o Painel, atualiza os limites dos cartões (podem ter mudado
  // por lançamentos feitos em outras telas). As chaves importam: devolver a
  // promise do reload daqui fazia o React tentar "limpar" o efeito com ela ao
  // sair do Painel, e o app inteiro ficava em branco.
  useEffect(() => {
    reloadAppData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalPending = summary
    ? summary.cardInvoices.reduce((s, c) => s + (c.totalPending || 0) + (c.priorPendingTotal || 0), 0)
    : 0;

  // Roda uma gravação com o mesmo cuidado de sempre: trava o botão, avisa,
  // fecha a janela e atualiza o Painel.
  async function save(action, message, close) {
    setSaving(true);
    try {
      await action();
      showToast(message);
      close();
      load();
    } catch (e) {
      showToast(e.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(remove, item, close) {
    if (!(await remove(item))) return;
    close();
    load();
  }

  const openExpenses = (filter) => navigate(`/gastos?${new URLSearchParams({ ver: 'fatura', mes: month, ...filter })}`);

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Painel</h1>
      <PeriodPicker month={month} onChange={(m) => go({ nextMonth: m })} period={summary?.period} />
      <SegmentedControl options={TABS} value={tab} onChange={(t) => go({ nextTab: t })} />

      {error && (
        <div className="text-center py-6 space-y-3">
          <p className="text-sm text-criticaldk">{error}</p>
          <button type="button" onClick={load} className="rounded-xl bg-blue-600 text-white font-semibold px-5 py-2.5">
            Tentar de novo
          </button>
        </div>
      )}
      {loading && !summary && <p className="text-muted text-center py-10">Carregando…</p>}

      {summary && tab === 'resumo' && (
        <>
          {month === currentMonth && <AttentionCard summary={summary} bills={bills} month={month} reloadKey={reloadKey} />}
          <Card>
            <MonthOverview
              expenses={summary.totals.expenses}
              expensesImmediate={summary.totals.expensesImmediate}
              expensesCard={summary.totals.expensesCard}
              householdExpenses={summary.totals.householdExpenses}
              income={summary.totals.income}
              incomeRegular={summary.totals.incomeRegular}
              incomeFromOthers={summary.totals.incomeFromOthers}
              balance={summary.totals.balance}
              isFuture={summary.totals.isFuture}
              paidExcluded={summary.totals.paidExcluded}
              cashAdjustment={summary.totals.cashAdjustment}
              cashAdjustmentDetail={summary.totals.cashAdjustmentDetail}
              abatements={summary.totals.abatements}
              paymentsList={summary.payments}
              projectedBalance={summary.totals.projectedBalance}
              carryOver={summary.totals.carryOver}
              incomesList={summary.incomesForBalance}
              expensesList={summary.expenses}
              owedByPerson={summary.owedByPerson}
            />
            <CardWithdrawalAdvice data={summary.cardWithdrawal} />
          </Card>

          <div id="contas" className="scroll-mt-4">
            <BillsCard month={month} reloadKey={reloadKey} onLoaded={setBills} onChanged={load} />
          </div>
        </>
      )}

      {summary && tab === 'pessoas' && (
        <>
          <Card
            title="Quanto cada um deve"
            action={
              <Link to={`/extrato?mes=${month}`} className="text-sm font-medium text-accent">
                Enviar extrato
              </Link>
            }
          >
            <PersonBreakdown
              data={summary.byPerson}
              expenses={summary.expenses}
              payments={summary.payments}
              month={month}
              onChanged={load}
            />
          </Card>

          <Card title="O que mais pesou">
            <p className="text-xs text-muted -mt-2 mb-2">Os gastos de cada pessoa nesta fatura, por valor. Toque num gasto pra editar.</p>
            <TopExpenses expenses={summary.expenses} onSelect={setEditingExpense} />
          </Card>
        </>
      )}

      {summary && tab === 'cartoes' && (
        <>
          <Card
            title="Vencimento dos cartões"
            action={
              totalPending > 0 && (
                <span className="text-xs font-medium" style={{ color: STATUS.critical }}>
                  {formatCurrency(totalPending)} pendente
                </span>
              )
            }
          >
            <p className="text-xs text-muted -mt-2 mb-2">Escolha a pessoa e toque num cartão pra ver e quitar as compras dela.</p>
            <CardDueList cardInvoices={summary.cardInvoices} people={activePeople} onSettled={load} />
          </Card>

          <Card title="Limites de crédito">
            <p className="text-xs text-muted -mt-2 mb-2">Conta a fatura em aberto e as parcelas futuras já lançadas.</p>
            <CreditLimits paymentMethods={paymentMethods} onChanged={load} />
          </Card>

          <Card title="Parcelas em aberto">
            <p className="text-xs text-muted -mt-2 mb-1">Todas as parcelas futuras, de qualquer mês.</p>
            <InstallmentsList items={summary.openInstallments} onChanged={load} />
          </Card>
        </>
      )}

      {summary && tab === 'detalhes' && (
        <>
          <Card title="Gasto por categoria">
            <p className="text-xs text-muted -mt-2 mb-1">Da casa toda. Toque pra ver os gastos.</p>
            <BarListChart data={summary.byCategory} onSelect={(c) => openExpenses({ categoria: c.id })} />
          </Card>

          <Card title="Gasto por forma de pagamento">
            <BarListChart data={summary.byPaymentMethod} onSelect={(m) => openExpenses({ cartao: m.id })} />
          </Card>

          <FixedItemsCard
            title="Receitas fixas do mês"
            items={summary.recurringIncomes}
            emptyLabel="Nenhuma receita fixa neste período."
            describe={(i) => i.person?.name}
            amountColor={STATUS.good}
            onNew={() => setCreatingRecurringIncome(true)}
            onEdit={setEditingIncome}
          />

          <FixedItemsCard
            title="Gastos fixos do mês"
            items={summary.recurringExpenses}
            emptyLabel="Nenhum gasto fixo neste período."
            describe={(e) => `${e.person.name} · ${e.paymentMethod.name}`}
            onNew={() => setCreatingRecurringExpense(true)}
            onEdit={setEditingExpense}
          />
        </>
      )}

      {editingIncome && (
        <Modal title="Receita deste mês" onClose={() => setEditingIncome(null)}>
          <IncomeForm
            initial={editingIncome}
            onSubmit={(data) => save(() => api.incomes.update(editingIncome.id, data), 'Receita atualizada!', () => setEditingIncome(null))}
            onCancel={() => setEditingIncome(null)}
            onDelete={editingIncome.amount !== 0 ? () => handleDelete(deleteIncome, editingIncome, () => setEditingIncome(null)) : undefined}
            saving={saving}
          />
        </Modal>
      )}

      {editingExpense && (
        <Modal title="Gasto deste mês" onClose={() => setEditingExpense(null)}>
          <ExpenseEditForm
            expense={editingExpense}
            onSave={(data) => save(() => api.expenses.update(editingExpense.id, data), 'Gasto atualizado!', () => setEditingExpense(null))}
            onCancel={() => setEditingExpense(null)}
            onDelete={editingExpense.amount !== 0 ? () => handleDelete(deleteExpense, editingExpense, () => setEditingExpense(null)) : undefined}
            saving={saving}
          />
        </Modal>
      )}

      {creatingRecurringIncome && (
        <Modal title="Nova receita fixa" onClose={() => setCreatingRecurringIncome(false)}>
          <RecurringIncomeForm
            onSubmit={(data) => save(() => api.recurringIncomes.create(data), 'Receita fixa cadastrada!', () => setCreatingRecurringIncome(false))}
            onCancel={() => setCreatingRecurringIncome(false)}
            saving={saving}
          />
        </Modal>
      )}

      {creatingRecurringExpense && (
        <Modal title="Novo gasto fixo" onClose={() => setCreatingRecurringExpense(false)}>
          <RecurringForm
            onSubmit={(data) => save(() => api.recurring.create(data), 'Gasto fixo cadastrado!', () => setCreatingRecurringExpense(false))}
            onCancel={() => setCreatingRecurringExpense(false)}
            saving={saving}
          />
        </Modal>
      )}
    </div>
  );
}
