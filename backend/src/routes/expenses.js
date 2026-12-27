const express = require('express');
const prisma = require('../db');
const { createExpenseWithInstallments, purchaseDateUpdates } = require('../utils/installments');
const { billingDateWhere, effectiveDate, matchesInvoicePeriod } = require('../utils/billing');
const { materializePeriod } = require('../utils/materialize');
const { getExpenseSuggestions } = require('../utils/suggestions');
const { addMonths, monthsBetween } = require('../utils/dates');

const router = express.Router();
const INCLUDE = { person: true, paymentMethod: true, category: true };

function parseDate(str) {
  return new Date(`${str}T00:00:00.000Z`);
}

router.get('/', async (req, res) => {
  const {
    month,
    period,
    personId,
    paymentMethodId,
    categoryId,
    from,
    to,
    installmentGroupId,
    recurringTemplateId,
    search,
  } = req.query;

  let where = {};
  if (period) {
    // Fatura (igual ao Painel): cada cartão tem o próprio dia de corte, então
    // busca uma janela folgada e filtra pela regra de cada cartão.
    if (!/^\d{4}-\d{2}$/.test(period)) return res.status(400).json({ error: 'period deve ser YYYY-MM' });
    await materializePeriod(period);
    const [y, m] = period.split('-').map(Number);
    where = billingDateWhere(new Date(Date.UTC(y, m - 3, 1)), new Date(Date.UTC(y, m + 1, 1)));
  } else if (month) {
    const [y, m] = month.split('-').map(Number);
    where = billingDateWhere(new Date(Date.UTC(y, m - 1, 1)), new Date(Date.UTC(y, m, 1)));
  } else if (from || to) {
    const gte = from ? parseDate(from) : new Date(0);
    const lt = to ? new Date(parseDate(to).getTime() + 24 * 60 * 60 * 1000) : new Date(8640000000000000);
    where = billingDateWhere(gte, lt);
  }
  if (personId) where.personId = personId;
  if (paymentMethodId) where.paymentMethodId = paymentMethodId;
  if (categoryId) where.categoryId = categoryId;
  if (installmentGroupId) where.installmentGroupId = installmentGroupId;
  if (recurringTemplateId) where.recurringTemplateId = recurringTemplateId;
  if (search) where.description = { contains: search, mode: 'insensitive' };
  where.amount = { not: 0 }; // fixo pulado no mês não é gasto

  const expenses = await prisma.expense.findMany({ where, include: INCLUDE, orderBy: { date: 'desc' } });
  res.json(period ? expenses.filter((e) => matchesInvoicePeriod(e, period)) : expenses);
});

// Preenchimento rápido da tela Lançar (gastos que se repetem, formas de
// pagamento e categorias mais usadas). Precisa vir antes de "/:id".
router.get('/suggestions', async (req, res) => {
  res.json(await getExpenseSuggestions());
});

// Últimos lançamentos feitos (pela ordem em que foram lançados, não pela
// data da compra), pra conferir o que acabou de entrar. Fixos gerados
// sozinhos ficam de fora; de um parcelamento aparece só a primeira linha.
router.get('/recent', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 30);
  const rows = await prisma.expense.findMany({
    where: { recurringTemplateId: null },
    include: INCLUDE,
    orderBy: [{ createdAt: 'desc' }, { installmentNumber: 'asc' }],
    take: limit * 30,
  });
  const seen = new Set();
  const recent = [];
  for (const row of rows) {
    if (row.installmentGroupId) {
      if (seen.has(row.installmentGroupId)) continue;
      seen.add(row.installmentGroupId);
    }
    recent.push(row);
    if (recent.length === limit) break;
  }
  res.json(recent);
});

router.get('/:id', async (req, res) => {
  const expense = await prisma.expense.findUnique({ where: { id: req.params.id }, include: INCLUDE });
  if (!expense) return res.status(404).json({ error: 'Gasto não encontrado' });
  res.json(expense);
});

router.post('/', async (req, res) => {
  const body = req.body;
  if (!body.description || body.amount === undefined || !body.date || !body.personId || !body.paymentMethodId || !body.categoryId) {
    return res.status(400).json({
      error: 'description, amount, date, personId, paymentMethodId e categoryId são obrigatórios',
    });
  }
  const magnitude = Number(body.amount);
  if (!Number.isFinite(magnitude) || magnitude <= 0) {
    return res.status(400).json({ error: 'amount deve ser um número maior que zero' });
  }
  // Estorno é registrado como valor negativo: some naturalmente com o
  // resto da fatura/relatórios em vez de precisar de lógica separada em
  // cada soma (fatura do cartão, saldo do mês, gasto por categoria etc).
  const amount = body.isRefund ? -magnitude : magnitude;
  const date = parseDate(body.date);

  // Cartões com dueDateFollowsPurchase (ex: Renner) não têm fatura prevista
  // informada manualmente — a fatura real é sempre 1 mês depois da compra,
  // então já calcula e grava isso como billingDate na criação, pra toda a
  // lógica de período (billing.js/cards.js) usar sem saber dessa regra.
  let billingDate = body.billingDate ? parseDate(body.billingDate) : null;
  if (!billingDate) {
    const paymentMethod = await prisma.paymentMethod.findUnique({ where: { id: body.paymentMethodId } });
    if (paymentMethod?.dueDateFollowsPurchase) {
      billingDate = addMonths(date, 1);
    }
  }

  const data = {
    description: String(body.description).trim(),
    amount,
    date,
    personId: body.personId,
    paymentMethodId: body.paymentMethodId,
    categoryId: body.categoryId,
    notes: body.notes || null,
    billingDate,
    unpaid: !!body.unpaid,
    payrollDeducted: !!body.payrollDeducted,
  };

  try {
    const result = await createExpenseWithInstallments({
      ...data,
      installmentNumber: body.installmentNumber ? Number(body.installmentNumber) : null,
      installmentTotal: body.installmentTotal ? Number(body.installmentTotal) : null,
      generateFuture: !!body.generateFutureInstallments,
    });
    res.status(201).json(result);
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: 'Não foi possível criar o gasto' });
  }
});

router.put('/:id', async (req, res) => {
  const body = req.body;
  const existing = await prisma.expense.findUnique({ where: { id: req.params.id }, include: { paymentMethod: true } });
  if (!existing) return res.status(404).json({ error: 'Gasto não encontrado' });
  const data = {};
  if (body.description !== undefined) data.description = String(body.description).trim();
  if (body.amount !== undefined) {
    const magnitude = Math.abs(Number(body.amount));
    data.amount = body.isRefund ? -magnitude : magnitude;
  }
  if (body.date !== undefined) data.date = parseDate(body.date);
  if (body.personId !== undefined) data.personId = body.personId;
  if (body.paymentMethodId !== undefined) data.paymentMethodId = body.paymentMethodId;
  if (body.categoryId !== undefined) data.categoryId = body.categoryId;
  if (body.notes !== undefined) data.notes = body.notes || null;
  if (body.unpaid !== undefined) data.unpaid = !!body.unpaid;
  if (body.payrollDeducted !== undefined) data.payrollDeducted = !!body.payrollDeducted;
  if (body.billingDate !== undefined) {
    data.billingDate = body.billingDate ? parseDate(body.billingDate) : null;
  } else if (data.date !== undefined || data.paymentMethodId !== undefined) {
    // Nenhuma fatura prevista foi informada explicitamente, mas a data ou
    // o cartão mudaram — se o cartão (novo ou o já existente) for do tipo
    // dueDateFollowsPurchase, recalcula a billingDate automática em vez
    // de deixá-la desatualizada.
    const paymentMethodId = data.paymentMethodId ?? existing.paymentMethodId;
    const paymentMethod = await prisma.paymentMethod.findUnique({ where: { id: paymentMethodId } });
    if (paymentMethod?.dueDateFollowsPurchase) {
      if (!existing.installmentGroupId) {
        // Mantém a distância em meses que a compra já tinha: uma parcela solta
        // (ex: 3/5) ou uma fatura escolhida à mão não volta pro mês seguinte
        // à compra só porque o gasto foi editado.
        const months = existing.paymentMethod.dueDateFollowsPurchase ? monthsBetween(existing.date, effectiveDate(existing)) : 1;
        data.billingDate = addMonths(data.date ?? existing.date, Math.max(months, 1));
      } else if (!existing.paymentMethod.dueDateFollowsPurchase) {
        // Parcela: a data é a da compra, igual em todas, então o mês sai da
        // fatura em que ela já está — e só quando o cartão mudou de tipo.
        data.billingDate = addMonths(effectiveDate(existing), 1);
      }
    }
  }
  if (body.installmentNumber !== undefined) {
    data.installmentNumber = body.installmentNumber ? Number(body.installmentNumber) : null;
  }
  if (body.installmentTotal !== undefined) {
    data.installmentTotal = body.installmentTotal ? Number(body.installmentTotal) : null;
  }

  // Parcelamento é uma compra só: corrigir a data vale pra todas as parcelas.
  const newPurchaseDate =
    existing.installmentGroupId && data.date && data.date.getTime() !== existing.date.getTime() ? data.date : null;

  try {
    const groupUpdates = newPurchaseDate
      ? await purchaseDateUpdates(existing.installmentGroupId, newPurchaseDate, { recalcInvoices: !!body.recalcInvoices })
      : [];
    const saved = await prisma.$transaction([
      ...groupUpdates,
      prisma.expense.update({ where: { id: req.params.id }, data, include: INCLUDE }),
    ]);
    res.json(saved[saved.length - 1]);
  } catch (e) {
    res.status(404).json({ error: 'Gasto não encontrado' });
  }
});

// Marca/desmarca uma compra individual como quitada (ver Vencimento dos
// cartões no Painel) — o valor pendente do cartão pra aquela pessoa é
// sempre recalculado a partir disso, não é um número guardado à parte.
router.put('/:id/settle', async (req, res) => {
  const settled = !!req.body.settled;
  try {
    const expense = await prisma.expense.update({
      where: { id: req.params.id },
      data: { settledAt: settled ? new Date() : null },
      include: INCLUDE,
    });
    res.json(expense);
  } catch (e) {
    res.status(404).json({ error: 'Gasto não encontrado' });
  }
});

router.delete('/:id', async (req, res) => {
  // scope=group apaga esta parcela e todas as futuras do mesmo grupo
  const { scope } = req.query;
  try {
    const expense = await prisma.expense.findUnique({ where: { id: req.params.id }, include: { recurringTemplate: true } });
    if (!expense) return res.status(404).json({ error: 'Gasto não encontrado' });

    // Gasto fixo com o molde ainda ativo: apagar a linha não adianta, ela é
    // gerada de novo na próxima consulta. Zera o valor, e a linha zerada é a
    // marca de "pulado neste mês".
    if (expense.recurringTemplate?.active) {
      await prisma.expense.update({ where: { id: expense.id }, data: { amount: 0, settledAt: null, unpaid: false } });
      return res.status(204).end();
    }

    if (scope === 'group' && expense.installmentGroupId) {
      await prisma.expense.deleteMany({
        where: {
          installmentGroupId: expense.installmentGroupId,
          installmentNumber: { gte: expense.installmentNumber },
        },
      });
    } else {
      await prisma.expense.delete({ where: { id: req.params.id } });
    }
    res.status(204).end();
  } catch (e) {
    res.status(404).json({ error: 'Gasto não encontrado' });
  }
});

module.exports = router;
