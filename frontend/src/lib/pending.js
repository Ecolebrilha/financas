const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Quanto cada pessoa ainda te deve no período de um /summary (mesma conta de
// "Gasto por pessoa": tudo que gastou menos o que já mandou). Map id -> valor.
export function pendingByPersonFrom(summary) {
  const map = new Map((summary.byPerson || []).map((b) => [b.id, b.total]));
  for (const p of summary.payments || []) map.set(p.personId, (map.get(p.personId) || 0) - p.amount);
  for (const [id, value] of map) map.set(id, round2(value));
  return map;
}
