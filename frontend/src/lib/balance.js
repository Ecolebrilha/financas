import { formatCurrency, formatDate, formatDateShort, formatDueDates } from './format';

const IMMEDIATE_TYPES = ['PIX', 'DEBIT_CARD', 'VOUCHER'];
const RECEIVABLE_TYPES = ['PIX', 'VOUCHER'];

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const total = (items) => round2(items.reduce((s, i) => s + i.amount, 0));
const isImmediate = (e) => IMMEDIATE_TYPES.includes(e.paymentMethod?.type);
const byDate = (a, b) => new Date(b.date) - new Date(a.date);

// Hora exata (não é só um dia, como as datas dos lançamentos): usa o relógio
// do aparelho, senão das 21h em diante já mostraria o dia seguinte.
const dayOnDevice = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

const withInstallment = (e) => (e.installmentTotal > 1 ? `${e.description} (${e.installmentNumber}/${e.installmentTotal})` : e.description);

// `method`: nome do cartão/Pix, só quando a linha mistura mais de um.
function toItem(e, method) {
  return {
    id: e.id,
    label: withInstallment(e),
    hint: [formatDate(e.date), method].filter(Boolean).join(' · '),
    amount: e.amount,
  };
}

// Seus gastos do período que já saíram do bolso. O que está "separado pra
// pagar por fora" (unpaid) ainda não saiu, então fica de fora.
export function alreadyPaidExpenses(expenses) {
  return expenses.filter((e) => e.person?.isSelf && !e.payrollDeducted && isImmediate(e) && !(e.unpaid && e.paymentMethod.type !== 'VOUCHER'));
}

const payrollExpenses = (expenses) => expenses.filter((e) => e.person?.isSelf && e.payrollDeducted);

function payrollRow(expenses) {
  const items = payrollExpenses(expenses);
  return {
    key: 'payroll',
    label: 'Descontado em folha',
    hint: 'já vem descontado do salário',
    amount: total(items),
    items: items.map((e) => toItem(e, e.paymentMethod?.name)),
  };
}

const notEmpty = (rows) => rows.filter((r) => r.amount !== 0);

// Conta do período em aberto, igual à da Caixa: o que você tem hoje, mais o
// que vai entrar, menos o que vai sair. `cash` é a resposta de GET /cash e
// `expenses`, os gastos do período (só pra listar o que ficou de fora).
export function currentBalance(cash, expenses) {
  const { account, flash, separate, incoming, outgoing, reconciliation } = cash;

  const have = [
    {
      key: 'account',
      label: 'Na conta',
      hint: account.updatedAt ? `você informou em ${dayOnDevice(account.updatedAt)}` : 'ainda não informado',
      amount: account.balance,
      to: '/caixa?atualizar=1',
      action: 'Atualizar',
    },
    ...notEmpty(
      flash.cards.map((c) => ({ key: c.cardId, label: `${c.cardName} pra sacar`, hint: 'já sem a taxa de saque', amount: c.netWithdrawable })),
    ),
  ];

  const incomes = incoming.incomes.map((i) => ({
    key: i.id,
    label: i.description,
    hint: i.flash
      ? `${formatCurrency(i.flash.deposit)} em ${formatDateShort(i.date)}, menos ${
          i.flash.committed > 0 ? `${formatCurrency(i.flash.committed)} já comprometidos e ` : ''
        }a taxa de saque`
      : `cai em ${formatDateShort(i.date)}`,
    amount: i.amount,
  }));
  const others = incoming.others.people.map((p) => ({
    key: p.id,
    label: `${p.icon || '👤'} ${p.name} te deve`,
    hint: 'compras no Pix e no Flash',
    amount: p.pending,
    items: p.items.map((i) => toItem(i, i.paymentMethod)),
  }));

  // Só a sua parte de cada fatura; o descontado em folha não é dívida.
  const cards = outgoing.cards.map((c) => {
    const items = c.items.filter((i) => !i.payrollDeducted);
    return {
      key: c.id,
      label: c.name,
      hint: `sua parte, vence ${formatDueDates(c)}`,
      amount: total(items),
      items: items.map((i) => toItem(i)),
    };
  });
  const out = [
    ...cards,
    {
      key: 'other',
      label: 'Sem cartão definido',
      hint: 'gastos seus fora das faturas',
      amount: total(outgoing.otherItems),
      items: outgoing.otherItems.map((i) => toItem(i, i.paymentMethod)),
    },
    {
      key: 'abatements',
      label: 'Abatimentos dos outros',
      hint: 'eles pagam menos na fatura e você cobre',
      amount: outgoing.abatements.total,
      items: outgoing.abatements.items.map((i) => toItem(i, i.paymentMethod)),
    },
    {
      key: 'separate',
      label: 'Separado pra pagar por fora',
      hint: 'Pix que você ainda vai fazer',
      amount: separate.total,
      items: separate.items.map((i) => toItem(i, i.paymentMethod.name)),
    },
  ];

  const paid = alreadyPaidExpenses(expenses).sort(byDate);
  return {
    result: cash.result.finalWithOthers,
    until: cash.period.end,
    groups: [
      { key: 'have', title: 'Você tem hoje', total: cash.result.readyNow, rows: have },
      { key: 'in', sign: '+', title: 'Vai entrar', total: round2(incoming.incomesTotal + incoming.others.pending), rows: notEmpty([...incomes, ...others]) },
      { key: 'out', sign: '−', title: 'Vai sair', total: round2(outgoing.total + separate.total), rows: notEmpty(out) },
    ],
    aside: notEmpty([
      {
        key: 'paid',
        label: 'Já pago no Pix, débito ou Flash',
        hint: 'já saiu do seu dinheiro',
        amount: total(paid),
        items: paid.map((e) => toItem(e, e.paymentMethod?.name)),
      },
      {
        key: 'received',
        label: 'Já recebido',
        hint: 'já está dentro do saldo da conta',
        amount: reconciliation.receivedIncomesTotal,
        items: reconciliation.receivedIncomes.map((i) => toItem(i)),
      },
      payrollRow(expenses),
    ]),
  };
}

// Conta de um período fechado ou futuro: o que entra menos o que sai. No
// futuro ainda soma `carryOver`, o repasse do saque que cobriu o mês anterior.
// `linkedTypes`: tipos de receita que caem num cartão (ex: Flash).
export function periodBalance({ incomes, expenses, owedByPerson, payments, totals, linkedTypes }) {
  const { isFuture, carryOver = 0 } = totals;
  const own = expenses.filter((e) => e.person?.isSelf && !e.payrollDeducted);

  const incomeRows = incomes.map((i) => ({
    key: i.id,
    label: i.description,
    hint: linkedTypes.includes(i.type) ? 'sem a taxa e o que os outros usaram' : `${isFuture ? 'cai' : 'caiu'} em ${formatDateShort(i.date)}`,
    amount: i.amount,
  }));
  const others = owedByPerson.map((p) => {
    const items = expenses.filter((e) => e.person?.id === p.id && RECEIVABLE_TYPES.includes(e.paymentMethod?.type));
    return {
      key: p.id,
      label: `${p.icon || '👤'} ${p.name}`,
      hint: 'Pix e Flash, volta pra você',
      amount: p.total,
      items: items.sort(byDate).map((e) => toItem(e, e.paymentMethod?.name)),
    };
  });

  const immediate = own.filter(isImmediate).sort(byDate);
  const byCard = new Map();
  for (const e of own.filter((x) => !isImmediate(x)).sort(byDate)) {
    const key = e.paymentMethodId;
    if (!byCard.has(key)) byCard.set(key, { name: e.paymentMethod?.name, items: [] });
    byCard.get(key).items.push(e);
  }
  const cards = [...byCard].map(([key, c]) => ({
    key,
    label: c.name,
    hint: 'sua parte da fatura',
    amount: total(c.items),
    items: c.items.map((e) => toItem(e)),
  }));
  const covered = payments.filter((p) => p.selfCovers !== false && !p.person?.isSelf);
  const out = [
    {
      key: 'immediate',
      label: 'Pix, débito e Flash',
      hint: 'pago na hora',
      amount: total(immediate),
      items: immediate.map((e) => toItem(e, e.paymentMethod?.name)),
    },
    ...cards.sort((a, b) => b.amount - a.amount),
    {
      key: 'abatements',
      label: 'Abatimentos dos outros',
      hint: 'eles pagam menos na fatura e você cobre',
      amount: totals.abatements,
      items: covered.map((p) => toItem({ ...p, description: p.notes ? `Abatimento — ${p.notes}` : 'Abatimento' }, p.person?.name)),
    },
    { key: 'carry', label: 'Saque no cartão', hint: 'pra cobrir a falta do mês anterior', amount: -carryOver },
  ];

  return {
    result: isFuture ? totals.projectedBalance : totals.balance,
    until: null,
    groups: [
      { key: 'in', title: isFuture ? 'Vai entrar' : 'Entrou', total: totals.income, rows: notEmpty([...incomeRows, ...others]) },
      { key: 'out', sign: '−', title: isFuture ? 'Vai sair' : 'Saiu', total: round2(totals.expenses - carryOver), rows: notEmpty(out) },
    ],
    aside: notEmpty([payrollRow(expenses)]),
  };
}
