const prisma = require('../db');
const { norm, CATEGORY_KEYWORDS } = require('../telegram/parse');
const { cached } = require('./cache');

const WINDOW_DAYS = 180;
const HALF_LIFE_DAYS = 30;
const MAX_SUGGESTIONS = 80;

// O que você mais lança, pra tela Lançar preencher sozinha: cada descrição
// já usada com a pessoa, a forma de pagamento, a categoria e o valor da
// última vez. O peso cai pela metade a cada 30 dias, então o que parou de
// aparecer vai saindo da frente sozinho.
function getExpenseSuggestions() {
  return cached('suggestions', computeSuggestions);
}

async function computeSuggestions() {
  const now = Date.now();
  const rows = await prisma.expense.findMany({
    where: { recurringTemplateId: null, amount: { gt: 0 }, createdAt: { gte: new Date(now - WINDOW_DAYS * 86400000) } },
    select: {
      description: true,
      amount: true,
      personId: true,
      paymentMethodId: true,
      categoryId: true,
      installmentGroupId: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  const groups = new Set();
  const byDescription = new Map();
  const methods = new Map();
  const categories = new Map();
  for (const row of rows) {
    // Um parcelamento em 12x é uma compra só, não doze.
    if (row.installmentGroupId) {
      if (groups.has(row.installmentGroupId)) continue;
      groups.add(row.installmentGroupId);
    }
    const weight = 0.5 ** ((now - row.createdAt.getTime()) / 86400000 / HALF_LIFE_DAYS);
    methods.set(row.paymentMethodId, (methods.get(row.paymentMethodId) || 0) + weight);
    categories.set(row.categoryId, (categories.get(row.categoryId) || 0) + weight);
    const key = norm(row.description).trim();
    if (!key) continue;
    const entry = byDescription.get(key);
    if (entry) {
      entry.score += weight;
      entry.count += 1;
    } else {
      byDescription.set(key, {
        description: row.description,
        lastAmount: row.amount,
        personId: row.personId,
        paymentMethodId: row.paymentMethodId,
        categoryId: row.categoryId,
        score: weight,
        count: 1,
      });
    }
  }

  const ranked = (map) => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return {
    items: [...byDescription.values()].sort((a, b) => b.score - a.score).slice(0, MAX_SUGGESTIONS),
    paymentMethodIds: ranked(methods),
    categoryIds: ranked(categories),
    // Mesmas palavras-chave do bot do Telegram, pra sugerir a categoria de
    // uma descrição que ainda não apareceu antes.
    categoryKeywords: CATEGORY_KEYWORDS,
  };
}

module.exports = { getExpenseSuggestions };
