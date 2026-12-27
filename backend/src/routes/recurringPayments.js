const express = require('express');
const prisma = require('../db');
const { localNow, periodLabelForDate } = require('../utils/dates');
const { installmentAt, isDue, notesFor, dateFor, descriptionKey, periodOfPayment } = require('../utils/recurringPayment');

const router = express.Router();
const INCLUDE = { person: true };

const currentPeriod = () => periodLabelForDate(localNow());
const isPositiveInt = (n) => Number.isInteger(n) && n > 0;

// Próxima fatura (a atual conta) em que ele ainda desconta, e a parcela dela.
// null = já terminou.
function withNext(template) {
  const current = currentPeriod();
  const month = template.startMonth > current ? template.startMonth : current;
  const next = isDue(template, month)
    ? { month, installment: template.installmentTotal ? installmentAt(template, month) : null }
    : null;
  return { ...template, next };
}

// Só os campos que vieram no corpo, já convertidos.
function readBody(body) {
  const data = {};
  if (body.description !== undefined) data.description = String(body.description).trim();
  if (body.personId !== undefined) data.personId = body.personId;
  if (body.amount !== undefined) data.amount = Number(body.amount);
  if (body.dayOfMonth !== undefined) data.dayOfMonth = Number(body.dayOfMonth);
  if (body.selfCovers !== undefined) data.selfCovers = !!body.selfCovers;
  if (body.startMonth !== undefined) data.startMonth = body.startMonth;
  if (body.installmentStart !== undefined) data.installmentStart = Number(body.installmentStart);
  if (body.installmentTotal !== undefined) data.installmentTotal = body.installmentTotal ? Number(body.installmentTotal) : null;
  if (body.active !== undefined) data.active = !!body.active;
  return data;
}

async function validate(t) {
  if (!t.description || !t.personId || t.amount === undefined || !t.startMonth) {
    return 'description, personId, amount e startMonth são obrigatórios';
  }
  if (!Number.isFinite(t.amount) || t.amount <= 0) return 'O valor precisa ser maior que zero';
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(t.startMonth)) return 'startMonth deve ser YYYY-MM';
  if (!isPositiveInt(t.dayOfMonth) || t.dayOfMonth > 31) return 'O dia do mês precisa ser de 1 a 31';
  if (!isPositiveInt(t.installmentStart)) return 'A parcela precisa ser 1 ou mais';
  if (t.installmentTotal !== null) {
    if (!isPositiveInt(t.installmentTotal)) return 'O total de parcelas precisa ser 1 ou mais';
    if (t.installmentStart > t.installmentTotal) return 'A parcela não pode ser maior que o total de parcelas';
  }
  const person = await prisma.person.findUnique({ where: { id: t.personId } });
  if (!person) return 'Pessoa não encontrada';
  if (person.isSelf) return 'O abatimento é de outra pessoa, não seu';
  return null;
}

router.get('/', async (req, res) => {
  const where = req.query.includeInactive === 'true' ? {} : { active: true };
  const items = await prisma.recurringPayment.findMany({ where, include: INCLUDE, orderBy: { description: 'asc' } });
  res.json(items.map(withNext));
});

// `fromPaymentId`: abatimento avulso que virou fixo. Ele, e qualquer outro
// igual já lançado à mão da primeira fatura em diante, passa a ser o do mês —
// senão a pessoa seria descontada duas vezes. Se o avulso é de uma fatura
// anterior à primeira, fica como está, só com a ligação ao molde (sem
// recurringMonth), pra tela não oferecer repetir de novo.
router.post('/', async (req, res) => {
  const data = { dayOfMonth: 10, selfCovers: true, installmentStart: 1, installmentTotal: null, ...readBody(req.body), active: true };
  const error = await validate(data);
  if (error) return res.status(400).json({ error });

  const { fromPaymentId } = req.body;
  const item = await prisma.$transaction(async (tx) => {
    const template = await tx.recurringPayment.create({ data, include: INCLUDE });
    const manual = await tx.payment.findMany({ where: { personId: template.personId, recurringPaymentId: null } });
    const key = descriptionKey(template.description);
    const matches = manual
      .filter((p) => p.id === fromPaymentId || (p.amount === template.amount && descriptionKey(p.notes) === key))
      .sort((a, b) => (b.id === fromPaymentId) - (a.id === fromPaymentId));
    const linked = new Set();
    for (const p of matches) {
      const month = periodOfPayment(p);
      if (linked.has(month) || !isDue(template, month)) continue;
      linked.add(month);
      await tx.payment.update({
        where: { id: p.id },
        data: {
          recurringPaymentId: template.id,
          recurringMonth: month,
          month,
          amount: template.amount,
          selfCovers: template.selfCovers,
          notes: notesFor(template, month),
        },
      });
    }
    if (fromPaymentId) {
      await tx.payment.updateMany({
        where: { id: fromPaymentId, personId: template.personId, recurringPaymentId: null },
        data: { recurringPaymentId: template.id },
      });
    }
    return template;
  });
  res.status(201).json(withNext(item));
});

// Leva a edição pros abatimentos já gerados da fatura atual em diante (os
// anteriores ficam como histórico). Só mexe no que mudou no molde, pra não
// desfazer um ajuste feito à mão num mês; o pulado continua pulado.
async function syncGenerated(tx, before, after) {
  const rows = await tx.payment.findMany({ where: { recurringPaymentId: after.id, recurringMonth: { gte: currentPeriod() } } });
  for (const row of rows) {
    const month = row.recurringMonth;
    if (!isDue(after, month)) {
      await tx.payment.delete({ where: { id: row.id } });
      continue;
    }
    const data = {};
    if (before.personId !== after.personId) data.personId = after.personId;
    if (before.selfCovers !== after.selfCovers) data.selfCovers = after.selfCovers;
    if (before.amount !== after.amount && row.amount !== 0) data.amount = after.amount;
    if (before.dayOfMonth !== after.dayOfMonth) data.date = dateFor(after, month);
    if (notesFor(before, month) !== notesFor(after, month)) data.notes = notesFor(after, month);
    if (Object.keys(data).length > 0) await tx.payment.update({ where: { id: row.id }, data });
  }
}

// Volta a valer da fatura atual, sem lançar os meses em que ficou pausado, e
// segue da parcela seguinte à última lançada.
async function resumeFields(template) {
  const current = currentPeriod();
  if (template.startMonth >= current) return {};
  const last = await prisma.payment.findFirst({
    where: { recurringPaymentId: template.id, recurringMonth: { lt: current, gte: template.startMonth } },
    orderBy: { recurringMonth: 'desc' },
  });
  return { startMonth: current, installmentStart: last ? installmentAt(template, last.recurringMonth) + 1 : template.installmentStart };
}

router.put('/:id', async (req, res) => {
  const before = await prisma.recurringPayment.findUnique({ where: { id: req.params.id } });
  if (!before) return res.status(404).json({ error: 'Abatimento fixo não encontrado' });

  const data = readBody(req.body);
  if (data.active && !before.active) {
    const resumed = await resumeFields(before);
    if (before.installmentTotal && resumed.installmentStart > before.installmentTotal) {
      return res.status(400).json({ error: 'Todas as parcelas já foram abatidas' });
    }
    Object.assign(data, { ...resumed, ...data });
  }
  const error = await validate({ ...before, ...data });
  if (error) return res.status(400).json({ error });

  const item = await prisma.$transaction(async (tx) => {
    const after = await tx.recurringPayment.update({ where: { id: before.id }, data, include: INCLUDE });
    await syncGenerated(tx, before, after);
    return after;
  });
  res.json(withNext(item));
});

// Pausar: some da fatura atual em diante, como nos gastos e receitas fixos.
router.delete('/:id', async (req, res) => {
  const existing = await prisma.recurringPayment.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ error: 'Abatimento fixo não encontrado' });
  const [item] = await prisma.$transaction([
    prisma.recurringPayment.update({ where: { id: existing.id }, data: { active: false }, include: INCLUDE }),
    prisma.payment.deleteMany({ where: { recurringPaymentId: existing.id, recurringMonth: { gte: currentPeriod() } } }),
  ]);
  res.json(withNext(item));
});

module.exports = router;
