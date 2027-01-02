const prisma = require('../db');
const { shiftMonthKey, invoicePeriodForMonthParam, periodLabelForDate, localNow } = require('./dates');
const { round2, sum, groupSumByEntity } = require('./aggregate');
const { materializePeriod } = require('./materialize');
const { getUsedCreditLimits, getDynamicCreditLimits, getFlashCarry } = require('./cards');
const { matchesInvoicePeriod } = require('./billing');
const { cached } = require('./cache');

// Taxa do saque do limite via Mercado Pago (1x ou 2x) — usada tanto na
// sugestão de saque quanto pra calcular quanto uma receita vinculada a
// um cartão (ver creditLimitIncomeType) realmente vale em dinheiro.
const WITHDRAWAL_FEE_RATES = { 1: 0.0357, 2: 0.0779 };

// Busca (e materializa recorrentes de) um período de fatura, retornando
// tudo que o Painel precisa pra aquele período especificamente — sem a
// parte de projeção/carry-over, que é responsabilidade de quem chama.
function getPeriodData(monthParam) {
  return cached(`period:${monthParam}:${periodLabelForDate(localNow())}`, () => computePeriodData(monthParam));
}

async function computePeriodData(monthParam) {
  const { start, end } = invoicePeriodForMonthParam(monthParam);
  await materializePeriod(monthParam);

  const [allExpenses, allIncomes, allPayments] = await Promise.all([
    // Não dá pra filtrar isso direto no banco por um único intervalo de
    // datas: cada cartão pode ter seu próprio dia de corte (ex: Riachuelo
    // vence dia 15), então o período de fatura de uma compra depende de
    // qual cartão ela é. Busca tudo e filtra em memória por
    // matchesInvoicePeriod — o volume de dados é pequeno o bastante pra
    // isso não ser um problema.
    prisma.expense.findMany({
      include: { person: true, paymentMethod: true, category: true },
      orderBy: { date: 'desc' },
    }),
    prisma.income.findMany({
      where: { date: { gte: start, lt: end } },
      include: { person: true },
      orderBy: { date: 'desc' },
    }),
    prisma.payment.findMany({
      // Vale a fatura escolhida no abatimento; sem ela, decide pela data.
      where: { OR: [{ month: monthParam }, { month: null, date: { gte: start, lt: end } }] },
      include: { person: true, recurringPayment: { select: { amount: true } } },
      orderBy: { date: 'desc' },
    }),
  ]);
  // Fixo pulado neste mês (valor zero, ver DELETE /expenses/:id) não entra em
  // nenhuma lista nem contagem — vai à parte, só pro Painel poder restaurar.
  const periodRows = allExpenses.filter((e) => matchesInvoicePeriod(e, monthParam));
  const expenses = periodRows.filter((e) => e.amount !== 0);
  const skippedExpenses = periodRows.filter((e) => e.amount === 0 && e.recurringTemplateId);
  const incomes = allIncomes.filter((i) => i.amount !== 0);
  const skippedIncomes = allIncomes.filter((i) => i.amount === 0 && i.recurringIncomeId);
  const payments = allPayments.filter((p) => p.amount !== 0);
  const skippedPayments = allPayments.filter((p) => p.amount === 0 && p.recurringPaymentId);

  const householdExpenses = round2(sum(expenses, 'amount'));
  // Saldo é sempre da sua parte: sua receita menos só os SEUS gastos — o
  // que as outras pessoas gastaram nos cartões compartilhados é cobrança
  // (ver Vencimento dos cartões), não dinheiro seu de fato.
  // Descontado em folha (consignado) não é dívida nem sai da conta.
  const selfPeriodExpenses = expenses.filter((e) => e.person?.isSelf && !e.payrollDeducted);
  const selfExpenses = round2(sum(selfPeriodExpenses, 'amount'));
  // Dentro dos SEUS gastos, separa o que já saiu de verdade do seu
  // bolso (Pix/Débito/Flash — pago na hora, não tem fatura; Flash é
  // saldo pré-pago, gasto na hora igual Pix) do que é dívida de cartão
  // de crédito que só vence depois. Pra fluxo de caixa, os dois contam
  // igual no saldo total, mas são coisas diferentes: um já foi, o outro
  // ainda precisa ter dinheiro guardado pra pagar na hora certa.
  const IMMEDIATE_TYPES = ['PIX', 'DEBIT_CARD', 'VOUCHER'];
  const selfExpensesImmediate = round2(
    sum(selfPeriodExpenses.filter((e) => IMMEDIATE_TYPES.includes(e.paymentMethod?.type)), 'amount'),
  );
  const selfExpensesCard = round2(selfExpenses - selfExpensesImmediate);
  // Receita não é só o que entra "de fora" (salário, Flash etc) — o que
  // as outras pessoas gastaram em Pix ou Flash também conta, porque elas
  // vão te devolver esse valor de qualquer jeito (ver "Gasto por
  // pessoa"). NÃO entra o que gastaram no cartão de crédito — essa é
  // fatura que você paga depois, não dinheiro que volta pra você como um
  // Pix. Isso é o TOTAL gasto delas em Pix/Flash, não só o que falta —
  // um abatimento (Payment) já recebido não soma de novo aqui, ele só
  // abate o "pendente" mostrado em Gasto por pessoa; a dívida inteira já
  // está contada na hora que o gasto dela é lançado, não quando ela paga.
  // Receita de um cartão tipo Flash (ver creditLimitIncomeType) não vale
  // o valor bruto depositado — vale quanto sobra de saldo nele AGORA,
  // líquido da taxa de saque em 1x (é assim que você de fato transforma
  // esse saldo em dinheiro: sacando na maquineta). incomesForBalance é
  // uma cópia ajustada só pra esse cálculo e pro "De onde vem esse
  // número" — a receita bruta real (`incomes`) continua intacta em
  // Receitas fixas/Mais → Receitas.
  // Texto vazio também é "sem ligação": o formulário de cartões gravava ''
  // e o limite de um cartão comum entrava na Caixa como se fosse saldo.
  const linkedCards = await prisma.paymentMethod.findMany({
    where: { AND: [{ creditLimitIncomeType: { not: null } }, { creditLimitIncomeType: { not: '' } }] },
  });
  let incomesForBalance = incomes;
  let linkedCardDetails = [];
  if (linkedCards.length > 0) {
    const [usedByCard, dynamicByCard, carryByCard] = await Promise.all([
      getUsedCreditLimits(linkedCards),
      getDynamicCreditLimits(linkedCards),
      getFlashCarry(linkedCards),
    ]);
    // Período atual: vale o saldo do Flash AGORA (é o que dá pra sacar de
    // verdade, ver Caixa). Qualquer outro período (futuro ou passado): vale
    // o que foi depositado NAQUELE período menos o que foi gasto no cartão
    // NAQUELE período — usar o saldo de hoje em todo mês contava errado.
    const isCurrentPeriod = monthParam === periodLabelForDate(localNow());
    linkedCardDetails = linkedCards.map((card) => {
      const onCard = expenses.filter((e) => e.paymentMethodId === card.id);
      const limit = isCurrentPeriod
        ? dynamicByCard.get(card.id) ?? card.creditLimit ?? 0
        : sum(incomes.filter((i) => i.type === card.creditLimitIncomeType), 'amount') || card.creditLimit || 0;
      const used = isCurrentPeriod ? usedByCard.get(card.id) ?? 0 : round2(sum(onCard, 'amount'));
      const available = Math.max(round2(limit - used), 0);
      return {
        cardId: card.id,
        cardName: card.name,
        incomeType: card.creditLimitIncomeType,
        limit: round2(limit),
        // Sobra do período anterior: fica fora do `limit` porque não é receita
        // deste período. Quem soma é a Caixa (ver getFlashBalance).
        carry: isCurrentPeriod && dynamicByCard.has(card.id) ? carryByCard.get(card.id) : 0,
        used,
        available,
        feeRate: WITHDRAWAL_FEE_RATES[1],
        netWithdrawable: round2(available * (1 - WITHDRAWAL_FEE_RATES[1])),
        // Fora do período atual, os SEUS gastos no Flash já entram em "seus
        // gastos" do período — então a receita do Flash precisa incluir
        // esse pedaço de volta, senão ele seria descontado duas vezes.
        selfSpent: isCurrentPeriod ? 0 : round2(sum(onCard.filter((e) => e.person?.isSelf && !e.payrollDeducted), 'amount')),
      };
    });
    const detailByType = new Map(linkedCardDetails.map((d) => [d.incomeType, d]));
    const counted = new Set();
    incomesForBalance = incomes.map((i) => {
      const detail = detailByType.get(i.type);
      if (!detail) return i;
      // Mais de uma receita do mesmo tipo no período: o valor ajustado vai
      // numa só, as outras ficam zeradas (já estão somadas no limite).
      if (counted.has(i.type)) return { ...i, amount: 0 };
      counted.add(i.type);
      return { ...i, amount: round2(detail.netWithdrawable + detail.selfSpent) };
    });
  }
  const incomeRegular = round2(sum(incomesForBalance, 'amount'));
  const OTHERS_RECEIVABLE_TYPES = ['PIX', 'VOUCHER'];
  const otherPeopleExpenses = expenses.filter(
    (e) => !e.person?.isSelf && OTHERS_RECEIVABLE_TYPES.includes(e.paymentMethod?.type),
  );
  const incomeFromOthers = round2(sum(otherPeopleExpenses, 'amount'));
  const owedByPerson = groupSumByEntity(otherPeopleExpenses, (e) => e.person, (e) => e.amount);
  const income = round2(incomeRegular + incomeFromOthers);
  // Abatimento é a outra pessoa te pagando MENOS na fatura (ex: parcela de
  // um empréstimo que você pegou com ela) — a fatura do dia 10 continua
  // cheia, então quem cobre essa diferença é você: entra como dívida sua.
  // Só vale do período atual pra frente: nos períodos já fechados, o
  // Abatimento foi usado pra registrar o acerto final das faturas (ex:
  // "pagamento final das despesas dos cartões"), não um "pagar menos", e
  // contar isso como dívida sua afundaria o histórico. Abatimento no seu
  // próprio nome nunca é dívida sua com você mesmo.
  const isClosedPeriod = monthParam < periodLabelForDate(localNow());
  const abatements = isClosedPeriod
    ? 0
    : round2(sum(payments.filter((p) => p.selfCovers && !p.person?.isSelf), 'amount'));

  return {
    start,
    end,
    expenses,
    skippedExpenses,
    skippedIncomes,
    skippedPayments,
    incomes,
    incomesForBalance,
    linkedCardDetails,
    payments,
    householdExpenses,
    selfExpenses,
    selfExpensesImmediate,
    selfExpensesCard,
    incomeRegular,
    incomeFromOthers,
    owedByPerson,
    income,
    abatements,
    balance: round2(income - selfExpenses - abatements),
  };
}

// Sugere como cobrir `amountNeeded` sacando do limite do cartão via
// Mercado Pago (único jeito que você usa pra isso): a taxa de 1x é mais
// barata, mas se pagar tudo de uma vez deixaria o MÊS SEGUINTE também
// no vermelho, parcelar em 2x (mais caro no total, mas mais leve por
// mês) costuma ser a escolha certa — mesmo critério que você já usa na
// prática, só automatizado. `monthParam` é o período de referência; o
// "mês seguinte" é calculado a partir dele.
async function buildWithdrawalAdvice(amountNeeded, monthParam) {
  const fee1x = round2(amountNeeded * WITHDRAWAL_FEE_RATES[1]);
  const total1x = round2(amountNeeded + fee1x);
  const fee2x = round2(amountNeeded * WITHDRAWAL_FEE_RATES[2]);
  const total2x = round2(amountNeeded + fee2x);

  const nextMonthParam = shiftMonthKey(monthParam, 1);
  const nextMonthData = await getPeriodData(nextMonthParam);
  // Se o mês seguinte já fecha no vermelho, pagar o saque inteiro em 1x
  // só pioraria — por isso o teste é contra o saldo dele JÁ descontando
  // o repasse de cada opção.
  const nextMonthBalanceIf1x = round2(nextMonthData.balance - total1x);
  const nextMonthBalanceIf2x = round2(nextMonthData.balance - total2x / 2);
  // 1x sai mais barato no total — só vale parcelar em 2x quando pagar
  // tudo de uma vez pesaria demais no mês seguinte (deixaria ele no
  // vermelho), que é exatamente o critério que você já usa na prática.
  const recommended = nextMonthBalanceIf1x < 0 ? 2 : 1;

  return {
    amountNeeded,
    options: {
      1: { installments: 1, feeRate: WITHDRAWAL_FEE_RATES[1], fee: fee1x, total: total1x, perInstallment: total1x },
      2: { installments: 2, feeRate: WITHDRAWAL_FEE_RATES[2], fee: fee2x, total: total2x, perInstallment: round2(total2x / 2) },
    },
    nextMonth: nextMonthParam,
    nextMonthBalanceBeforeWithdrawal: nextMonthData.balance,
    nextMonthBalanceIf1x,
    nextMonthBalanceIf2x,
    recommended,
  };
}

module.exports = { WITHDRAWAL_FEE_RATES, getPeriodData, buildWithdrawalAdvice };
