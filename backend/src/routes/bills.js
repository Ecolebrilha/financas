const express = require('express');
const prisma = require('../db');
const { periodLabelForDate, localNow } = require('../utils/dates');
const { getBills } = require('../utils/bills');
const { getCardInvoices } = require('../utils/cards');
const { clearCache } = require('../utils/cache');

// Quando a fatura (ou a parte de uma pessoa, ou um dos vencimentos) fica paga, marca as
// compras correspondentes como quitadas no Vencimento dos cartões. Usa o
// horário do pagamento como settledAt, pra desfazer só essas se o
// pagamento for apagado.
async function syncSettled(month, paymentMethodId, stamp) {
  clearCache();
  const bills = await getBills(month);
  const card = bills.cards?.find((c) => c.id === paymentMethodId);
  if (!card) return;
  const paidPeople = new Set(card.people.filter((p) => p.remaining <= 0.009).map((p) => p.personId));
  const invoice = (await getCardInvoices(month)).find((c) => c.paymentMethod.id === paymentMethodId);
  const isPaid = (due, personId) =>
    paidPeople.has(personId) ||
    card.dues.some(
      (d) => d.originalDueDate.getTime() === due.originalDueDate.getTime() && d.people.some((p) => p.personId === personId && p.remaining <= 0.009),
    );
  const ids = (invoice?.dues || [])
    .flatMap((due) => due.byPerson.filter((b) => isPaid(due, b.person.id)))
    .flatMap((b) => b.items)
    .filter((i) => !i.settledAt && !i.payrollDeducted)
    .map((i) => i.id);
  if (ids.length) await prisma.expense.updateMany({ where: { id: { in: ids } }, data: { settledAt: stamp } });
}

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await getBills(req.query.month || periodLabelForDate(localNow())));
});

// Registra um pagamento de fatura. Sem `amount` = quita o que falta.
router.post('/payments', async (req, res) => {
  const { paymentMethodId, month, personId, notes, date } = req.body || {};
  if (!paymentMethodId || !/^\d{4}-\d{2}$/.test(month || '')) {
    return res.status(400).json({ error: 'paymentMethodId e month (YYYY-MM) são obrigatórios' });
  }
  let amount = Number(req.body.amount);
  if (!req.body.amount) {
    const bills = await getBills(month);
    const card = bills.cards?.find((c) => c.id === paymentMethodId);
    amount = card?.remaining || 0;
  }
  if (!(amount > 0)) return res.status(400).json({ error: 'Valor inválido' });
  const created = await prisma.invoicePayment.create({
    data: {
      paymentMethodId,
      month,
      amount: Math.round(amount * 100) / 100,
      personId: personId || null,
      notes: notes || null,
      date: date ? new Date(date) : new Date(),
    },
  });
  await syncSettled(month, paymentMethodId, created.date);
  res.status(201).json(created);
});

router.delete('/payments/:id', async (req, res) => {
  try {
    const removed = await prisma.invoicePayment.delete({ where: { id: req.params.id } });
    await prisma.expense.updateMany({
      where: { paymentMethodId: removed.paymentMethodId, settledAt: removed.date },
      data: { settledAt: null },
    });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: 'Pagamento não encontrado' });
  }
});

const DAY_MS = 24 * 60 * 60 * 1000;
// Folga pra feriado emendado ou acordo com o banco, sem deixar passar um ano
// ou mês digitado errado.
const MAX_SHIFT_DAYS = 31;

// "YYYY-MM-DD" -> Date (dia civil em UTC), ou null se a data não existe.
function parseDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text || '')) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text) ? date : null;
}

// Muda o vencimento de uma fatura só (ver DueDateChange no schema). Mandar de
// volta a data original desfaz.
router.put('/due-date', async (req, res) => {
  const { paymentMethodId } = req.body || {};
  const originalDate = parseDay(req.body?.originalDueDate);
  const dueDate = parseDay(req.body?.dueDate);
  if (!paymentMethodId || !originalDate || !dueDate) {
    return res.status(400).json({ error: 'paymentMethodId, originalDueDate e dueDate (YYYY-MM-DD) são obrigatórios' });
  }
  if (Math.abs(dueDate - originalDate) > MAX_SHIFT_DAYS * DAY_MS) {
    return res.status(400).json({ error: `O novo vencimento precisa ficar a até ${MAX_SHIFT_DAYS} dias do original` });
  }
  const card = await prisma.paymentMethod.findUnique({ where: { id: paymentMethodId } });
  if (card?.type !== 'CREDIT_CARD') return res.status(404).json({ error: 'Cartão não encontrado' });

  if (dueDate.getTime() === originalDate.getTime()) {
    await prisma.dueDateChange.deleteMany({ where: { paymentMethodId, originalDate } });
  } else {
    await prisma.dueDateChange.upsert({
      where: { paymentMethodId_originalDate: { paymentMethodId, originalDate } },
      create: { paymentMethodId, originalDate, dueDate },
      update: { dueDate },
    });
  }
  res.json({ paymentMethodId, originalDueDate: originalDate, dueDate });
});

module.exports = router;
