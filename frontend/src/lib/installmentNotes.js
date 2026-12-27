// "parcela 2/24 de empréstimo" -> { description: 'empréstimo', number: 2, total: 24 }
export function parseInstallmentNotes(notes) {
  const text = String(notes || '').trim();
  const found = text.match(/parcela\s+(\d+)\s*\/\s*(\d+)\s*(?:d[eoa]s?\s+)?/i);
  const number = Number(found?.[1]);
  const total = Number(found?.[2]);
  if (!found || number < 1 || number > total) return { description: text, number: null, total: null };
  return { description: text.replace(found[0], '').trim(), number, total };
}
