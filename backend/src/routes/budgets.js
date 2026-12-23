const express = require('express');
const prisma = require('../db');
const { periodLabelForDate, localNow } = require('../utils/dates');
const { round2 } = require('../utils/aggregate');
const { getBudgetOverview } = require('../utils/budget');

const router = express.Router();

router.get('/', async (req, res) => {
  res.json(await getBudgetOverview(req.query.month || periodLabelForDate(localNow())));
});

// Define (ou troca) o teto de uma categoria. monthlyLimit vazio/null
// remove o teto.
router.put('/:categoryId', async (req, res) => {
  const { categoryId } = req.params;
  const raw = req.body.monthlyLimit;
  if (raw === null || raw === '' || raw === undefined) {
    await prisma.budget.deleteMany({ where: { categoryId } });
    return res.status(204).end();
  }
  const monthlyLimit = Number(raw);
  if (!Number.isFinite(monthlyLimit) || monthlyLimit < 0) {
    return res.status(400).json({ error: 'monthlyLimit deve ser um número maior ou igual a zero' });
  }
  const notes = req.body.notes ? String(req.body.notes).trim() : null;
  const budget = await prisma.budget.upsert({
    where: { categoryId },
    update: { monthlyLimit: round2(monthlyLimit), notes },
    create: { categoryId, monthlyLimit: round2(monthlyLimit), notes },
  });
  res.json(budget);
});

module.exports = router;
