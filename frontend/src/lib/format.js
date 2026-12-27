export function formatCurrency(value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

export function formatCurrencyCompact(value) {
  const abs = Math.abs(value || 0);
  const short = (n) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(n);
  if (abs >= 1_000_000) return `${short(value / 1_000_000)} mi`;
  if (abs >= 1_000) return `${short(value / 1_000)} mil`;
  return short(Math.round(value || 0));
}

// "2026-08" -> "Agosto de 2026"
export function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 1));
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatMonthShort(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, 1));
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(date);
  return label.replace('.', '');
}

export function formatDate(isoOrDate) {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(date);
}

// 5 -> "5 dias depois do vencimento"
export function lateText(days) {
  return `${days} ${days === 1 ? 'dia' : 'dias'} depois do vencimento`;
}

export function formatDateShort(isoOrDate) {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(date);
}

// "2027-01-10" (ou ISO) -> "domingo"
export function formatWeekday(isoOrDate) {
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', timeZone: 'UTC' }).format(new Date(isoOrDate));
}

// "2027-01-10" (domingo) -> "2027-01-11". Dia de semana volta igual; não
// considera feriados.
export function nextBusinessDay(dateInput) {
  const date = new Date(dateInput);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1);
  return toInputDate(date);
}

// Vencimento mudado só nesta fatura? Devolve "era 10/01", ou null.
export function changedDueText({ dueDate, originalDueDate }) {
  if (!originalDueDate || toInputDate(dueDate) === toInputDate(originalDueDate)) return null;
  return `era ${formatDateShort(originalDueDate)}`;
}

// "11/01 e 24/01": os vencimentos de uma fatura (`dueDates` ou `dues`, quando
// há mais de um; senão, só o `dueDate`).
export function formatDueDates({ dueDate, dueDates, dues }) {
  const all = dueDates || dues?.map((d) => d.dueDate) || [];
  // Dois vencimentos podem cair no mesmo dia, se um deles foi mudado.
  return new Intl.ListFormat('pt-BR').format([...new Set((all.length > 0 ? all : [dueDate]).map(formatDateShort))]);
}

// Date -> "YYYY-MM-DD" (pra inputs type=date, sempre em UTC)
export function toInputDate(isoOrDate) {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return date.toISOString().slice(0, 10);
}

// Hoje no relógio do aparelho ("YYYY-MM-DD"), com deslocamento opcional em
// dias. toInputDate(new Date()) usa UTC: das 21h em diante, no Brasil, já
// devolve o dia seguinte.
export function todayInput(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// "25,90", "1.234,56", "25.9", "R$ 40" -> número (ou null se não der pra
// entender). Com vírgula, ponto é separador de milhar; sem vírgula, um ponto
// seguido de 3 dígitos também é ("1.500" = mil e quinhentos).
export function parseMoney(text) {
  let t = String(text ?? '').replace(/r\$|\s/gi, '').replace('−', '-');
  if (!t) return null;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : null;
}

// 1234.5 -> "1.234,50" (sem o R$, pra dentro dos campos de valor)
export function formatMoneyInput(value) {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

// Texto sem acento e em minúsculas, pra comparar busca ("acai" acha "Açaí").
export function normalizeText(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// "2026-12-23" (ou ISO) -> "Hoje", "Ontem" ou "seg, 21 de dez"
export function formatDayHeading(isoOrDate) {
  const key = toInputDate(isoOrDate);
  if (key === todayInput()) return 'Hoje';
  if (key === todayInput(-1)) return 'Ontem';
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(new Date(`${key}T00:00:00.000Z`))
    .replace(/\./g, '');
}

// Date -> "YYYY-MM" (pra inputs type=month, sempre em UTC)
export function toInputMonth(isoOrDate) {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return date.toISOString().slice(0, 7);
}

export function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// "Hoje" em termos de período de fatura (dia 11 a dia 10, no relógio do
// aparelho — mesma regra do backend, que usa o horário do Brasil), pra abrir o Painel
// sempre na fatura que está em aberto, não na que já fechou.
export function currentPeriodLabel(cutoffDay = 10) {
  return periodLabelForDate(todayInput(), cutoffDay);
}

// Período de fatura em que uma data ("YYYY-MM-DD") cai naturalmente.
export function periodLabelForDate(dateInput, cutoffDay = 10) {
  const monthKey = dateInput.slice(0, 7);
  return Number(dateInput.slice(8, 10)) <= cutoffDay ? monthKey : shiftMonthKey(monthKey, 1);
}

// "2026-07-11T00:00:00.000Z", "2026-08-10T23:59:59.999Z" -> "11 jul – 10 ago de 2026"
export function formatPeriodRange(startIso, endIso) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const dayMonth = (d) => {
    const day = String(d.getUTCDate()).padStart(2, '0');
    const month = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }).format(d).replace('.', '');
    return `${day} ${month}`;
  };
  return `${dayMonth(start)} – ${dayMonth(end)} de ${end.getUTCFullYear()}`;
}

export function shiftMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}
