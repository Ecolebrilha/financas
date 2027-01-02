const { round2, sum } = require('./aggregate');
const { effectiveDate } = require('./billing');

// Saldo do Flash (cartão ligado a uma receita, ver creditLimitIncomeType)
// separado em duas partes: o que está no cartão AGORA e o que ainda vai cair
// neste período. O depósito vem no último dia útil, no meio do período (dia
// 11 a dia 10): antes dele, o dinheiro que existe é a sobra do período
// anterior, não o depósito que ainda não chegou.
//
// `detail` é o item de linkedCardDetails do período atual e `current`, o
// getPeriodData dele.
function getFlashBalance(detail, current, now) {
  const net = (value) => round2(value * (1 - detail.feeRate));
  const deposits = current.incomes.filter((i) => i.type === detail.incomeType);
  const upcoming = deposits.filter((i) => new Date(i.date) > now);
  const onCard = current.expenses.filter((e) => e.paymentMethodId === detail.cardId);
  // O resto de `used` são gastos já lançados com data futura (ex: feira fixa).
  const spent = round2(sum(onCard.filter((e) => effectiveDate(e) <= now), 'amount'));
  const spentLater = round2(detail.used - spent);
  const upcomingTotal = round2(sum(upcoming, 'amount'));

  // O saldo de agora sai do que já caiu neste período (ou do limite fixo do
  // cadastro, se não há receita lançada) mais a sobra do anterior.
  const deposited = round2(detail.limit - upcomingTotal);
  const base = round2(deposited + detail.carry);

  // Gasto além do que havia no cartão sai do próximo depósito, pra nada sumir
  // da conta do fim do período.
  const balance = round2(base - spent);
  const available = Math.max(balance, 0);
  // Sem depósito pela frente, o que já está programado sai do saldo de agora.
  const later = upcoming.length > 0 ? 0 : spentLater;
  const availableNow = Math.max(round2(available - later), 0);
  const arriving = upcoming.length > 0 ? Math.max(round2(upcomingTotal - spentLater + Math.min(balance, 0)), 0) : 0;

  return {
    ...detail,
    deposited,
    spent,
    scheduled: later,
    available: availableNow,
    netWithdrawable: net(availableNow),
    arriving: {
      deposit: upcomingTotal,
      date: upcoming.length > 0 ? upcoming.map((i) => i.date).sort((a, b) => a - b)[0] : null,
      committed: round2(upcomingTotal - arriving),
      available: arriving,
      netWithdrawable: net(arriving),
    },
  };
}

module.exports = { getFlashBalance };
