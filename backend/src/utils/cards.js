const prisma = require('../db');
const {
  dueDateForPeriodLabel,
  monthKey,
  shiftMonthKey,
  PRIMARY_CYCLE_DAY,
  periodLabelForDate,
  invoicePeriodForMonthParam,
  localNow,
} = require('./dates');
const { round2 } = require('./aggregate');
const { cached } = require('./cache');
const { materializePeriod } = require('./materialize');
const { effectiveDate, periodLabelFor, dueDateFor, changedDueDate } = require('./billing');

// Separa os lançamentos de um cartão por pessoa: a lista de compras de cada
// uma, quanto gastou e quanto ainda falta quitar.
function groupByPerson(expenses) {
  const byPersonMap = new Map();
  for (const e of expenses) {
    const key = e.person.id;
    if (!byPersonMap.has(key)) byPersonMap.set(key, { person: e.person, items: [], spent: 0, settled: 0 });
    const bucket = byPersonMap.get(key);
    bucket.items.push({
      id: e.id,
      description: e.description,
      date: e.date,
      amount: e.amount,
      settledAt: e.settledAt,
      personId: e.personId,
      paymentMethodId: e.paymentMethodId,
      categoryId: e.categoryId,
      notes: e.notes,
      billingDate: e.billingDate,
      installmentNumber: e.installmentNumber,
      installmentTotal: e.installmentTotal,
      installmentGroupId: e.installmentGroupId,
      recurringTemplateId: e.recurringTemplateId,
      unpaid: e.unpaid,
      payrollDeducted: e.payrollDeducted,
    });
    bucket.spent += e.amount;
    if (e.settledAt) bucket.settled += e.amount;
  }

  return Array.from(byPersonMap.values())
    .map(({ person, items, spent, settled }) => ({
      person,
      items,
      spent: round2(spent),
      settled: round2(settled),
      pending: round2(Math.max(spent - settled, 0)),
    }))
    .sort((a, b) => b.pending - a.pending);
}

// Separa os lançamentos de um cartão por dia de vencimento, do mais próximo ao
// mais distante. Estorno não vence sozinho: em cartão com um vencimento por
// compra, vai junto da maior compra da mesma pessoa naquele mês.
// `originalDueDate` identifica o vencimento; `dueDate` é a data que vale, que
// você pode ter mudado só nessa fatura.
function splitByDue(expenses, card) {
  const dueOf = (e) => dueDateFor(e, card).getTime();
  const groups = new Map();
  for (const e of expenses) {
    let key = dueOf(e);
    if (e.amount < 0 && card.dueDateFollowsPurchase) {
      const month = monthKey(new Date(key));
      const purchases = expenses.filter((x) => x.amount > 0 && x.personId === e.personId && monthKey(new Date(dueOf(x))) === month);
      if (purchases.length > 0) key = dueOf(purchases.reduce((max, x) => (x.amount > max.amount ? x : max)));
    }
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  return [...groups.entries()]
    .map(([time, rows]) => {
      const byPerson = groupByPerson(rows);
      const originalDueDate = new Date(time);
      return {
        dueDate: changedDueDate(originalDueDate, card),
        originalDueDate,
        total: round2(rows.reduce((s, e) => s + e.amount, 0)),
        pending: round2(byPerson.reduce((s, p) => s + p.pending, 0)),
        byPerson,
      };
    })
    .sort((a, b) => a.dueDate - b.dueDate || a.originalDueDate - b.originalDueDate);
}

// Para cada cartão de crédito ativo (e também Pix/Flash, que não têm
// fatura de verdade mas funcionam do mesmo jeito pra fins de "quem deve
// quanto"), calcula o vencimento e a lista de compras do período
// selecionado no Painel (monthParam) — com a lista individual de cada
// pessoa (settledAt marca se aquela compra específica já foi quitada).
// Pix/Flash não têm dia de vencimento cadastrado, então usam o ciclo
// padrão da casa (dia 10) só pra agrupar no mesmo período que os outros
// cartões.
//
// Além das compras do próprio período, soma à parte (sem misturar) o
// quanto ainda está pendente de faturas ANTERIORES a esse período — pra
// não fazer uma dívida antiga sumir só porque você navegou pro mês
// seguinte, mas também sem inflar o total do período atual com ela.
// priorDues traz essas compras separadas por vencimento e por pessoa (a fatura
// anterior de um cartão que vence depois do dia 10 pode nem ter vencido ainda).
function getCardInvoices(monthParam) {
  return cached(`cards:${monthParam}:${periodLabelForDate(localNow())}`, () => computeCardInvoices(monthParam));
}

async function computeCardInvoices(monthParam) {
  await materializePeriod(monthParam);
  const cards = await prisma.paymentMethod.findMany({
    where: { type: { in: ['CREDIT_CARD', 'PIX', 'VOUCHER'] }, active: true },
    include: { dueDateChanges: true },
    orderBy: { sortOrder: 'asc' },
  });
  // Mesma troca de creditLimit fixo pelo dinâmico (ver getEffectiveCreditLimits)
  // feita em GET /payment-methods — precisa de novo aqui porque esta
  // função busca os cartões direto do banco, sem passar por lá.
  // Todos os lançamentos de todos os cartões numa consulta só (antes era
  // uma por cartão, em sequência).
  const [dynamicLimits, allExpenses] = await Promise.all([
    getEffectiveCreditLimits(cards, monthParam),
    prisma.expense.findMany({
      // valor zero = gasto fixo pulado no mês (ver DELETE /expenses/:id)
      where: { paymentMethodId: { in: cards.map((c) => c.id) }, amount: { not: 0 } },
      include: { person: true },
      orderBy: { date: 'desc' },
    }),
  ]);
  const expensesByCard = new Map(cards.map((c) => [c.id, []]));
  for (const e of allExpenses) expensesByCard.get(e.paymentMethodId)?.push(e);

  const results = [];
  for (const card of cards) {
    const dueDay = card.dueDay || PRIMARY_CYCLE_DAY;
    const isCredit = card.type === 'CREDIT_CARD';

    const expenses = expensesByCard.get(card.id);

    const matching = [];
    const priorPending = [];
    for (const e of expenses) {
      const label = periodLabelFor(effectiveDate(e), card);
      if (label === monthParam) {
        matching.push(e);
      } else if (isCredit && label < monthParam && !e.settledAt) {
        priorPending.push(e);
      }
    }
    const total = matching.reduce((s, e) => s + e.amount, 0);

    // Vencimento fixo (a maioria): um só no período. Com
    // dueDateFollowsPurchase (ex: Renner) há um por dia de compra, e quem
    // guia o alarme é o mais próximo ainda pendente.
    const dues = splitByDue(matching, card);
    const nextDue = card.dueDateFollowsPurchase && (dues.find((d) => d.pending > 0) || dues[0]);
    const due = nextDue ? nextDue.dueDate : changedDueDate(dueDateForPeriodLabel(monthParam, dueDay), card);

    const byPerson = groupByPerson(matching);
    const effectiveCard = dynamicLimits.has(card.id) ? { ...card, creditLimit: dynamicLimits.get(card.id).limit, creditLimitCarry: dynamicLimits.get(card.id).carry } : card;

    results.push({
      paymentMethod: effectiveCard,
      nextDueDate: due,
      openInvoiceTotal: round2(total),
      itemCount: matching.length,
      totalPending: round2(byPerson.reduce((s, p) => s + p.pending, 0)),
      priorPendingTotal: round2(priorPending.reduce((s, e) => s + e.amount, 0)),
      priorDues: splitByDue(priorPending, card),
      byPerson,
      dues,
    });
  }
  return results;
}

// Uma parcela "de verdade" (compra parcelada) — essas sempre travam o
// limite com antecedência, são compromisso firmado.
function isRealInstallment(e) {
  return !!e.installmentTotal && e.installmentTotal > 1;
}

// Entre os lançamentos de fatura FUTURA (ainda não é a que está em
// aberto), decide quais realmente "travam" o limite com antecedência:
// - parcela de verdade: sempre conta, é compromisso firmado;
// - avulso sem template recorrente: sempre conta — só existe numa
//   fatura futura porque alguém decidiu isso explicitamente (fatura
//   prevista manual), nunca por efeito colateral de navegação;
// - gasto fixo recorrente (recurringTemplateId): NUNCA conta enquanto
//   for futuro, nem a ocorrência mais próxima — por mais certo que seja
//   que vai vir (é uma assinatura, vai cobrar todo mês mesmo), contar
//   antes da data certa dá uma sensação de limite mais apertado do que
//   realmente está agora, comparando valor que ainda não é real contra
//   o limite de hoje. Só passa a contar quando virar a fatura atual de
//   verdade (o ciclo normal do Painel materializa isso na hora certa).
function filterFutureEntries(entries) {
  return entries.filter(({ expense: e }) => isRealInstallment(e) || !e.recurringTemplateId);
}

// Alguns cartões têm um valor fixo mensal (ex: anuidade diferenciada) já
// embutido dentro do valor normal de outros lançamentos (dividido junto
// numa parcela, por exemplo) em vez de ser um lançamento à parte — pra
// não contar esse pedaço no limite, desconta limitMonthlyDeduction do
// cartão uma vez pra cada período (fatura atual + futuras) que estiver
// entrando na conta, já que o valor embutido se repete em cada um deles.
function deductionFor(card, countedEntries) {
  if (!card.limitMonthlyDeduction) return 0;
  const periods = new Set(countedEntries.map(({ periodLabel }) => periodLabel));
  return round2(card.limitMonthlyDeduction * periods.size);
}

// Quanto do limite de cada cartão está ocupado AGORA, calculado a partir
// dos próprios lançamentos em vez de mantido manualmente: soma a fatura
// do período atual (ainda em aberto, nem venceu) inteira, mais o que já
// é compromisso firmado em faturas futuras (ver filterFutureEntries).
// Não entra fatura já vencida: a premissa do app é que ela já foi paga
// com a receita do mês, liberando o limite de novo (não usa settledAt
// pra essa conta — aquele campo é sobre a pessoa ter te pago de volta,
// não sobre você ter pago o banco).
async function getUsedCreditLimits(cards) {
  const cardIds = cards.map((c) => c.id);
  if (cardIds.length === 0) return new Map();
  // "Hoje" aqui também é o período de fatura (dia 11 a dia 10) em que a
  // data atual cai, não o mês civil — mesma correção aplicada no Painel.
  const today = periodLabelForDate(localNow());
  const cardsById = new Map(cards.map((c) => [c.id, c]));
  const expenses = await prisma.expense.findMany({ where: { paymentMethodId: { in: cardIds } } });

  const used = new Map(cardIds.map((id) => [id, 0]));
  for (const id of cardIds) {
    const card = cardsById.get(id);
    const own = expenses
      .filter((e) => e.paymentMethodId === id)
      .map((e) => ({ expense: e, periodLabel: periodLabelFor(effectiveDate(e), card) }));
    const current = own.filter(({ periodLabel }) => periodLabel === today);
    const future = filterFutureEntries(own.filter(({ periodLabel }) => periodLabel > today));
    const counted = [...current, ...future];
    const total = counted.reduce((s, { expense: e }) => s + e.amount, 0) - deductionFor(card, counted);
    used.set(id, round2(total));
  }
  return used;
}

// Mesma regra de getUsedCreditLimits, mas devolve a lista item a item em
// vez de só o total — usado pra mostrar "o que está prendendo esse
// limite" quando a pessoa toca no cartão em Limites de crédito.
async function getUsedLimitDetail(cardId) {
  const card = await prisma.paymentMethod.findUnique({ where: { id: cardId } });
  if (!card) return null;
  const today = periodLabelForDate(localNow());
  const expenses = await prisma.expense.findMany({
    where: { paymentMethodId: cardId, amount: { not: 0 } },
    include: { person: true },
    orderBy: { date: 'asc' },
  });

  const entries = expenses.map((e) => ({ expense: e, periodLabel: periodLabelFor(effectiveDate(e), card) }));
  const current = entries.filter(({ periodLabel }) => periodLabel === today);
  const future = filterFutureEntries(entries.filter(({ periodLabel }) => periodLabel > today));
  const counted = [...current, ...future];
  const deduction = deductionFor(card, counted);

  const items = counted
    .map(({ expense: e, periodLabel }) => ({
      id: e.id,
      description: e.description,
      amount: e.amount,
      date: e.date,
      person: e.person,
      periodLabel,
      installmentNumber: e.installmentNumber,
      installmentTotal: e.installmentTotal,
      // Resto só pra permitir editar/apagar o lançamento direto desta
      // tela (ver ExpenseEditForm) sem precisar buscar de novo.
      personId: e.personId,
      paymentMethodId: e.paymentMethodId,
      categoryId: e.categoryId,
      notes: e.notes,
      billingDate: e.billingDate,
      installmentGroupId: e.installmentGroupId,
      recurringTemplateId: e.recurringTemplateId,
      unpaid: e.unpaid,
      payrollDeducted: e.payrollDeducted,
    }))
    .sort((a, b) => a.periodLabel.localeCompare(b.periodLabel) || new Date(a.date) - new Date(b.date));

  return {
    paymentMethod: card,
    items,
    deduction,
    total: round2(items.reduce((s, i) => s + i.amount, 0) - deduction),
  };
}

// Pra cartões com creditLimitIncomeType preenchido (ex: Flash/VA-VR
// ligado à receita fixa "Benefício"), o limite efetivo não é o
// creditLimit fixo cadastrado — é quanto essa receita realmente
// depositou no período pedido (o atual, por padrão). Devolve só os cartões
// que têm essa ligação; quem não tem fica de fora do Map (o chamador usa o
// creditLimit fixo como fallback). A sobra do período anterior vem à parte,
// ver getFlashCarry.
async function getDynamicCreditLimits(cards, monthParam = periodLabelForDate(localNow())) {
  const linked = cards.filter((c) => c.creditLimitIncomeType);
  if (linked.length === 0) return new Map();
  const { start, end } = invoicePeriodForMonthParam(monthParam);
  const types = [...new Set(linked.map((c) => c.creditLimitIncomeType))];
  const incomes = await prisma.income.findMany({ where: { type: { in: types }, date: { gte: start, lt: end } } });

  const sumByType = new Map();
  for (const i of incomes) sumByType.set(i.type, (sumByType.get(i.type) || 0) + i.amount);

  const result = new Map();
  for (const c of linked) {
    const total = sumByType.get(c.creditLimitIncomeType);
    if (total !== undefined) result.set(c.id, round2(total));
  }
  return result;
}

// Primeiro período que recebe a sobra do anterior. Antes dele a sobra era
// lançada à mão, junto no valor da receita: somar de novo contaria em dobro.
const FLASH_CARRY_START = '2027-01';

// Quanto sobrou no cartão (Flash) ao fim do período anterior a `monthParam`:
// depósitos menos gastos, somando período a período desde o começo. Saldo de
// cartão pré-pago não fica negativo. Período futuro não recebe sobra: o
// anterior ainda não fechou e o saldo de hoje já conta no período atual.
async function getFlashCarry(cards, monthParam = periodLabelForDate(localNow())) {
  const linked = cards.filter((c) => c.creditLimitIncomeType);
  const carry = new Map(linked.map((c) => [c.id, 0]));
  if (linked.length === 0 || monthParam < FLASH_CARRY_START || monthParam > periodLabelForDate(localNow())) return carry;

  await materializePeriod(shiftMonthKey(monthParam, -1));
  const first = shiftMonthKey(FLASH_CARRY_START, -1);
  const [incomes, expenses] = await Promise.all([
    prisma.income.findMany({
      where: {
        type: { in: [...new Set(linked.map((c) => c.creditLimitIncomeType))] },
        date: { gte: invoicePeriodForMonthParam(first).start, lt: invoicePeriodForMonthParam(monthParam).start },
      },
    }),
    prisma.expense.findMany({ where: { paymentMethodId: { in: linked.map((c) => c.id) } } }),
  ]);
  for (const card of linked) {
    let left = 0;
    for (let period = first; period < monthParam; period = shiftMonthKey(period, 1)) {
      const deposited = incomes
        .filter((i) => i.type === card.creditLimitIncomeType && periodLabelForDate(i.date) === period)
        .reduce((s, i) => s + i.amount, 0);
      const spent = expenses
        .filter((e) => e.paymentMethodId === card.id && periodLabelFor(effectiveDate(e), card) === period)
        .reduce((s, e) => s + e.amount, 0);
      left = Math.max(round2(left + deposited - spent), 0);
    }
    carry.set(card.id, left);
  }
  return carry;
}

// Limite que as telas mostram: o depósito do período mais a sobra do
// anterior. `carry` vai junto pra tela explicar de onde vem a soma.
async function getEffectiveCreditLimits(cards, monthParam) {
  const [deposits, carries] = await Promise.all([getDynamicCreditLimits(cards, monthParam), getFlashCarry(cards, monthParam)]);
  return new Map([...deposits].map(([id, deposit]) => [id, { limit: round2(deposit + carries.get(id)), carry: carries.get(id) }]));
}

module.exports = {
  getCardInvoices,
  getUsedCreditLimits,
  getUsedLimitDetail,
  getDynamicCreditLimits,
  getFlashCarry,
  getEffectiveCreditLimits,
};
