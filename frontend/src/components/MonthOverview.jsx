import { useState } from 'react';
import { formatCurrency } from '../lib/format';
import { STATUS } from '../lib/colors';
import BalanceDetailModal from './BalanceDetailModal';

// Mesmo padrão "tanque" das outras seções: a barra ilustra quanto da
// receita já foi consumida pelos gastos. Enche em verde enquanto sobra
// margem, passa a laranja perto de zerar, e vira uma barra cheia em
// vermelho quando os gastos já passaram da receita (saldo negativo) — em
// vez de simplesmente sumir, o que deixaria o estouro menos visível.
//
// `expenses`/`balance` são sempre a SUA parte (só os gastos da pessoa
// marcada como "você" em Mais → Pessoas) — o que a família gasta nos
// cartões compartilhados é cobrança, não sai do seu bolso de fato.
// `householdExpenses` (o total de todo mundo) fica só como contexto.
//
// Em períodos futuros, o número em destaque vira uma SIMULAÇÃO: soma o
// saldo (ou dívida) acumulado desde hoje — vindo de despesas fixas e
// parcelas já lançadas em cada período no meio do caminho — com a
// receita/gasto previstos do próprio período.
export default function MonthOverview({
  expenses,
  expensesImmediate,
  expensesCard,
  householdExpenses,
  income,
  incomeRegular,
  incomeFromOthers,
  balance,
  isFuture,
  paidExcluded,
  cashAdjustment,
  cashAdjustmentDetail,
  abatements,
  paymentsList,
  projectedBalance,
  carryOver,
  incomesList,
  expensesList,
  owedByPerson,
}) {
  const [showDetail, setShowDetail] = useState(false);
  const headline = isFuture ? projectedBalance : balance;
  const isNegative = headline < 0;
  const canShowDetail = incomesList != null && expensesList != null;

  let fillWidth;
  let color;
  if (income <= 0) {
    fillWidth = expenses > 0 ? 100 : 0;
    color = expenses > 0 ? STATUS.critical : STATUS.good;
  } else {
    const percentSpent = (expenses / income) * 100;
    if (percentSpent > 100) {
      fillWidth = 100;
      color = STATUS.critical;
    } else {
      fillWidth = Math.max(percentSpent, 0);
      color = percentSpent >= 85 ? STATUS.warning : STATUS.good;
    }
  }

  const lines = [
    [`Já pago em Pix, débito ou Flash${paidExcluded ? ' (fora da conta)' : ''}`, expensesImmediate],
    ['Seu cartão a vencer', expensesCard],
    ['Abatimentos dos outros, que você cobre na fatura', abatements],
    ['Salário e outras receitas', incomeRegular],
    ['A receber dos outros (Pix/Flash)', incomeFromOthers],
  ].filter(([, value]) => value > 0);

  return (
    <div>
      <button
        type="button"
        onClick={() => canShowDetail && setShowDetail(true)}
        disabled={!canShowDetail}
        className="w-full flex items-baseline justify-between mb-2 text-left"
      >
        <span className="text-sm text-muted">
          {isFuture ? 'Simulação de saldo' : 'Seu saldo do mês'}
          {canShowDetail && <span className="block text-xs text-accent">Ver detalhes</span>}
        </span>
        <span className="text-3xl font-bold tabular-nums" style={{ color: isNegative ? STATUS.critical : STATUS.good }}>
          {formatCurrency(headline)}
        </span>
      </button>
      {isFuture && (
        <p className="text-xs text-muted -mt-1 mb-2">
          {formatCurrency(balance)} deste período {carryOver !== 0 && (carryOver < 0 ? '− ' : '+ ')}
          {carryOver !== 0 && `${formatCurrency(Math.abs(carryOver))} ${carryOver < 0 ? 'do saque no cartão a pagar' : 'de sobra'} do mês anterior`}
        </p>
      )}
      <div className="h-3 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
        <div className="h-full rounded-full" style={{ width: `${fillWidth}%`, backgroundColor: color }} />
      </div>
      <div className="flex items-center justify-between mt-1.5 text-xs font-medium">
        <span style={{ color: STATUS.critical }}>Seus gastos {formatCurrency(expenses)}</span>
        <span style={{ color: STATUS.good }}>Receita {formatCurrency(income)}</span>
      </div>
      <dl className="mt-3 space-y-1 text-xs text-muted">
        {lines.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt>{label}</dt>
            <dd className="tabular-nums shrink-0">{formatCurrency(value)}</dd>
          </div>
        ))}
      </dl>
      {isNegative && (
        <p className="text-xs mt-2" style={{ color: STATUS.critical }}>
          {isFuture
            ? `Projeção fica ${formatCurrency(Math.abs(headline))} negativa`
            : `Você gastou ${formatCurrency(Math.abs(balance))} a mais do que recebeu neste mês`}
          {' — pra cobrir, precisaria puxar '}
          {formatCurrency(Math.abs(headline))}
          {' do limite do cartão.'}
        </p>
      )}
      {isFuture && (
        <p className="text-xs mt-2 text-muted">
          Simulação baseada em despesas fixas e parcelas já lançadas até esse período — gastos avulsos ainda não contam.
        </p>
      )}
      {householdExpenses > expenses && (
        <p className="text-xs text-muted mt-2 pt-2 border-t border-black/5 dark:border-white/10">
          Gasto da casa toda no período: {formatCurrency(householdExpenses)}, contando o que os outros vão te pagar.
        </p>
      )}
      {showDetail && canShowDetail && (
        <BalanceDetailModal
          onClose={() => setShowDetail(false)}
          incomes={incomesList}
          expenses={expensesList}
          owedByPerson={owedByPerson}
          payments={paymentsList}
          totals={{ income, incomeRegular, incomeFromOthers, expenses, expensesImmediate, expensesCard, balance, paidExcluded, cashAdjustment, cashAdjustmentDetail, abatements }}
        />
      )}
    </div>
  );
}
