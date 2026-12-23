const { periodLabelForDate, shiftMonthKey, addMonths, localNow } = require('./dates');
const { round2, sum } = require('./aggregate');
const { getPeriodData, WITHDRAWAL_FEE_RATES } = require('./periodData');
const { getCashOverview } = require('./cashFlow');
const { getBudgetOverview } = require('./budget');

// Projeção mês a mês (período de fatura, dia 11 a 10) com e sem um cenário
// hipotético — nada aqui é gravado no banco. Segue a mesma regra do Painel:
// o período atual parte do resultado da Caixa, os futuros do saldo de cada
// período, e o que passa de um mês pro outro é só o repasse do saque no
// cartão (opção recomendada) que cobriu a falta.

const parseDay = (s) => new Date(`${s}T00:00:00.000Z`);
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

function addItem(map, key, label, amount) {
  if (!amount) return;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push({ label, amount: round2(amount) });
}

// Eventos que acontecem com ou sem o cenário (salário de aniversário,
// férias) — entram nas duas linhas.
function buildCommonItems(extras = {}) {
  const items = new Map();
  if (extras.birthdayDate && num(extras.birthdayAmount)) {
    addItem(items, periodLabelForDate(parseDay(extras.birthdayDate)), 'Salário de aniversário', num(extras.birthdayAmount));
  }
  if (extras.vacationMonth && num(extras.vacationAmount)) {
    // Férias são pagas até 2 dias antes de começar; "mês das férias" = dia 1
    // daquele mês, então cai no período que vence no dia 10 dele.
    addItem(items, periodLabelForDate(parseDay(`${extras.vacationMonth}-01`)), '1/3 de férias', num(extras.vacationAmount));
  }
  return items;
}

// Assinatura do carro: 1ª parcela na assinatura (com a ajuda da Sogra e o
// saque), a Esposa devolve a parte dela no período seguinte, e a partir da
// chegada do carro cada mensalidade pesa só a SUA parte (as outras te
// devolvem no mesmo mês) mais a sua gasolina.
function buildScenarioItems(s = {}) {
  const items = new Map();
  if (!s.signDate) return items;
  const signDate = parseDay(s.signDate);
  const signKey = periodLabelForDate(signDate);

  addItem(items, signKey, '1ª parcela da assinatura', -num(s.firstPayment));
  addItem(items, signKey, 'Sogra ajuda na 1ª parcela', num(s.sograNow));
  addItem(items, signKey, 'Saque no Mercado Pago', num(s.loanAmount));
  addItem(items, shiftMonthKey(signKey, 1), 'Esposa devolve a parte dela da 1ª parcela', num(s.esposaLater));

  const loanCount = Math.max(0, Math.round(num(s.loanCount)));
  if (s.loanFirstPeriod && loanCount) {
    for (let i = 0; i < loanCount; i += 1) {
      addItem(items, shiftMonthKey(s.loanFirstPeriod, i), `Parcela do saque ${i + 1}/${loanCount}`, -num(s.loanInstallment));
    }
  }

  const selfMonthly = round2(num(s.monthly) - num(s.sograShare) - num(s.esposaShare) + num(s.selfGas));
  const arrival = new Date(signDate.getTime() + num(s.arrivalDays, 47) * 86400000);
  const total = Math.max(1, Math.round(num(s.totalInstallments, 48)));
  for (let n = 2; n <= total; n += 1) {
    const date = addMonths(arrival, n - 2);
    addItem(items, periodLabelForDate(date), `Parcela ${n}/${total} (sua parte + gasolina)`, -selfMonthly);
  }
  return items;
}

const sumItems = (list = []) => round2(list.reduce((s, i) => s + i.amount, 0));

// Mesmo critério de buildWithdrawalAdvice: 1x é mais barato, mas se pagar
// tudo de uma vez deixaria o mês seguinte no vermelho, vai de 2x.
function recommendWithdrawal(amountNeeded, nextBalance) {
  const total1x = round2(amountNeeded * (1 + WITHDRAWAL_FEE_RATES[1]));
  const total2x = round2(amountNeeded * (1 + WITHDRAWAL_FEE_RATES[2]));
  const recommended = nextBalance - total1x < 0 ? 2 : 1;
  return {
    amountNeeded,
    installments: recommended,
    total: recommended === 1 ? total1x : total2x,
    perInstallment: recommended === 1 ? total1x : round2(total2x / 2),
  };
}

function chain(keys, baseByKey, itemsByKey, baseLinesByKey = new Map()) {
  const dues = new Map();
  return keys.map((key, idx) => {
    const items = itemsByKey(key);
    const delta = sumItems(items);
    const due = dues.get(key) || 0;
    const result = round2(baseByKey.get(key) + delta - due);
    let withdrawal = null;
    if (result < 0) {
      const nextKey = keys[idx + 1];
      const nextBase = nextKey ? baseByKey.get(nextKey) + sumItems(itemsByKey(nextKey)) - (dues.get(nextKey) || 0) : 0;
      withdrawal = recommendWithdrawal(round2(-result), nextBase);
      for (let n = 1; n <= withdrawal.installments; n += 1) {
        const k = shiftMonthKey(key, n);
        dues.set(k, round2((dues.get(k) || 0) + withdrawal.perInstallment));
      }
    }
    return {
      month: key,
      base: baseByKey.get(key),
      baseLines: baseLinesByKey.get(key) || [],
      items,
      delta,
      carriedWithdrawal: due,
      result,
      withdrawal,
    };
  });
}

// Saldo base de cada período (sem cenário nenhum). Calcular isso é lento
// (cada período futuro é montado do zero), então guarda por 5 minutos:
// mexer nos valores do cenário recalcula na hora.
const BASE_TTL_MS = 5 * 60 * 1000;
let baseCache = null;

async function getBaseBalances(keys, todayKey) {
  const cacheKey = keys.join(',');
  if (baseCache && baseCache.key === cacheKey && Date.now() - baseCache.at < BASE_TTL_MS) return baseCache.map;
  const cash = await getCashOverview();
  const map = new Map([[todayKey, cash.result.finalWithOthers]]);
  // De onde vem o saldo base de cada período, pra tela mostrar a conta.
  const baseLines = new Map([
    [
      todayKey,
      [
        { label: 'Dinheiro pronto agora (conta + Flash sacável)', amount: cash.result.readyNow },
        { label: 'Separado pra pagar por fora', amount: -cash.separate.total },
        { label: 'Ainda vai entrar (salário + o que os outros te devem)', amount: round2(cash.incoming.incomesTotal + cash.incoming.others.pending) },
        { label: 'Ainda vai sair (sua parte das faturas + abatimentos)', amount: -cash.outgoing.total },
      ].filter((l) => l.amount),
    ],
  ]);
  // Período futuro ainda não tem os gastos do dia a dia lançados (lanches
  // etc.): desconta o que falta pra completar cada teto — os fixos já
  // lançados (feira, ração…) já estão dentro do saldo do período.
  const budgetGaps = new Map();
  for (const key of keys.slice(1)) {
    const d = await getPeriodData(key);
    map.set(key, d.balance);
    const own = d.expenses.filter((e) => e.person?.isSelf && !e.payrollDeducted);
    const installments = round2(sum(own.filter((e) => e.installmentTotal > 1), 'amount'));
    const fixed = round2(sum(own.filter((e) => e.recurringTemplateId && !(e.installmentTotal > 1)), 'amount'));
    const others = round2(d.selfExpenses - installments - fixed);
    baseLines.set(
      key,
      [
        { label: 'Salário + Flash do período', amount: d.incomeRegular },
        { label: 'Reembolsos dos outros (Pix/Flash deles, ex: Meu Tudo)', amount: d.incomeFromOthers },
        { label: 'Parcelas do período', amount: -installments },
        { label: 'Gastos fixos já lançados (feira, ração, assinaturas…)', amount: -fixed },
        { label: 'Outros gastos já lançados', amount: -others },
        { label: 'Abatimentos que você cobre', amount: -d.abatements },
      ].filter((l) => l.amount),
    );
    const budget = await getBudgetOverview(key);
    budgetGaps.set(
      key,
      budget.categories
        .filter((c) => c.limit !== null && c.limit - c.spent > 0.005)
        .map((c) => ({ name: c.name, gap: round2(c.limit - c.spent) })),
    );
  }
  baseCache = { key: cacheKey, at: Date.now(), map, budgetGaps, baseLines };
  return map;
}

// `scenarios`: lista de cenários (ex: um por carro), cada um com `name`.
async function getProjection({ months = 8, scenarios = [], extras } = {}) {
  const count = Math.min(Math.max(Math.round(num(months, 8)), 2), 18);
  const todayKey = periodLabelForDate(localNow());
  const keys = Array.from({ length: count }, (_, i) => shiftMonthKey(todayKey, i));

  const baseByKey = await getBaseBalances(keys, todayKey);
  const common = buildCommonItems(extras);
  for (const [key, gaps] of baseCache.budgetGaps) {
    for (const g of gaps) addItem(common, key, `Ainda vai gastar em ${g.name} (resto do teto)`, -g.gap);
  }
  const commonFor = (key) => [...(common.get(key) || [])];

  return {
    months: keys,
    calculatedAt: new Date(baseCache.at),
    baseline: chain(keys, baseByKey, commonFor, baseCache.baseLines),
    scenarios: scenarios.slice(0, 4).map((s, i) => {
      const items = buildScenarioItems(s);
      return {
        name: String(s.name || `Cenário ${i + 1}`),
        rows: chain(keys, baseByKey, (key) => [...commonFor(key), ...(items.get(key) || [])], baseCache.baseLines),
      };
    }),
  };
}

module.exports = { getProjection, buildScenarioItems, buildCommonItems };
