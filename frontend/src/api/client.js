// Em produção (frontend e backend em domínios diferentes), aponte
// VITE_API_URL pra URL pública da API. Local, usa o proxy do Vite (/api).
const BASE = import.meta.env.VITE_API_URL || '/api';

const AUTH_KEY = 'financas_auth';

export function getAuthToken() {
  return localStorage.getItem(AUTH_KEY) || '';
}

export function setAuthToken(token) {
  localStorage.setItem(AUTH_KEY, token);
}

export function clearAuthToken() {
  localStorage.removeItem(AUTH_KEY);
}

// O servidor (plano free do Render) dorme sem uso e leva até ~1 min pra
// acordar. Quando um pedido passa de alguns segundos, avisa a tela (ver
// ServerStatus) em vez de deixar só um "Carregando…" sem explicação.
const SLOW_AFTER_MS = 4000;
let slowRequests = 0;

function notifySlow(delta) {
  slowRequests += delta;
  window.dispatchEvent(new CustomEvent('financas:slow', { detail: slowRequests > 0 }));
}

async function request(path, options = {}) {
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    notifySlow(1);
  }, SLOW_AFTER_MS);
  try {
    return await send(path, options);
  } catch (e) {
    // fetch rejeita com TypeError em inglês ("Failed to fetch") sem rede
    if (e instanceof TypeError) throw new Error('Sem conexão com o servidor. Confira a internet e tente de novo.');
    throw e;
  } finally {
    clearTimeout(timer);
    if (slow) notifySlow(-1);
  }
}

async function send(path, options) {
  const token = getAuthToken();
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });
  if (res.status === 401) {
    clearAuthToken();
    // Avisa a UI (ver AuthGate) que precisa pedir a senha de novo, sem
    // forçar recarregar a página nem acoplar esse módulo ao React.
    window.dispatchEvent(new Event('financas:unauthorized'));
    throw new Error('Senha incorreta ou expirada');
  }
  if (!res.ok) {
    let message = `Erro ${res.status}`;
    try {
      const body = await res.json();
      if (body.error) message = body.error;
    } catch {
      // resposta sem corpo JSON
    }
    throw new Error(message);
  }
  if (res.status === 204) return null;
  return res.json();
}

function qs(params = {}) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  if (!entries.length) return '';
  return `?${new URLSearchParams(entries).toString()}`;
}

export const api = {
  people: {
    list: (params) => request(`/people${qs(params)}`),
    create: (data) => request('/people', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/people/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/people/${id}`, { method: 'DELETE' }),
  },
  categories: {
    list: (params) => request(`/categories${qs(params)}`),
    create: (data) => request('/categories', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/categories/${id}`, { method: 'DELETE' }),
  },
  paymentMethods: {
    list: (params) => request(`/payment-methods${qs(params)}`),
    create: (data) => request('/payment-methods', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/payment-methods/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/payment-methods/${id}`, { method: 'DELETE' }),
    usedLimitDetail: (id) => request(`/payment-methods/${id}/used-limit-detail`),
  },
  expenses: {
    list: (params) => request(`/expenses${qs(params)}`),
    get: (id) => request(`/expenses/${id}`),
    recent: (limit) => request(`/expenses/recent${qs({ limit })}`),
    suggestions: () => request('/expenses/suggestions'),
    create: (data) => request('/expenses', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data, params) => request(`/expenses/${id}${qs(params)}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id, params) => request(`/expenses/${id}${qs(params)}`, { method: 'DELETE' }),
    settle: (id, settled) => request(`/expenses/${id}/settle`, { method: 'PUT', body: JSON.stringify({ settled }) }),
  },
  incomes: {
    list: (params) => request(`/incomes${qs(params)}`),
    create: (data) => request('/incomes', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/incomes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/incomes/${id}`, { method: 'DELETE' }),
  },
  recurring: {
    list: (params) => request(`/recurring${qs(params)}`),
    create: (data) => request('/recurring', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/recurring/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/recurring/${id}`, { method: 'DELETE' }),
    materialize: (month) => request('/recurring/materialize', { method: 'POST', body: JSON.stringify({ month }) }),
  },
  recurringIncomes: {
    list: (params) => request(`/recurring-incomes${qs(params)}`),
    create: (data) => request('/recurring-incomes', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/recurring-incomes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/recurring-incomes/${id}`, { method: 'DELETE' }),
    materialize: (month) => request('/recurring-incomes/materialize', { method: 'POST', body: JSON.stringify({ month }) }),
  },
  payments: {
    list: (params) => request(`/payments${qs(params)}`),
    create: (data) => request('/payments', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/payments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/payments/${id}`, { method: 'DELETE' }),
  },
  recurringPayments: {
    list: (params) => request(`/recurring-payments${qs(params)}`),
    create: (data) => request('/recurring-payments', { method: 'POST', body: JSON.stringify(data) }),
    update: (id, data) => request(`/recurring-payments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id) => request(`/recurring-payments/${id}`, { method: 'DELETE' }),
  },
  budgets: {
    get: (month) => request(`/budgets${qs({ month })}`),
    set: (categoryId, data) => request(`/budgets/${categoryId}`, { method: 'PUT', body: JSON.stringify(data) }),
  },
  bills: {
    get: (month) => request(`/bills${qs({ month })}`),
    pay: (data) => request('/bills/payments', { method: 'POST', body: JSON.stringify(data) }),
    setDueDate: (data) => request('/bills/due-date', { method: 'PUT', body: JSON.stringify(data) }),
    removePayment: (id) => request(`/bills/payments/${id}`, { method: 'DELETE' }),
  },
  cash: {
    get: () => request('/cash'),
    setBalance: (amount) => request('/cash/balance', { method: 'PUT', body: JSON.stringify({ amount }) }),
  },
  summary: {
    get: (month) => request(`/summary${qs({ month })}`),
    history: (months) => request(`/summary/history${qs({ months })}`),
    projection: (body) => request('/summary/projection', { method: 'POST', body: JSON.stringify(body) }),
  },
};
