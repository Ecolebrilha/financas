const express = require('express');
const prisma = require('../db');
const { periodLabelForDate } = require('../utils/dates');
const { getBills } = require('../utils/bills');

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await getBills(req.query.month || periodLabelForDate(new Date())));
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
  res.status(201).json(created);
});

router.delete('/payments/:id', async (req, res) => {
  try {
    await prisma.invoicePayment.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch {
    res.status(404).json({ error: 'Pagamento não encontrado' });
  }
});

module.exports = router;
