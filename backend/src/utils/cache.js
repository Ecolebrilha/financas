// Cache em memória das contas pesadas do Painel (período, faturas, caixa).
// Qualquer gravação pela API (POST/PUT/PATCH/DELETE, inclusive o bot do
// Telegram) limpa tudo — ver middleware em app.js —, então o que fica em
// cache nunca está desatualizado em relação ao que foi salvo pelo app. O
// TTL curto cobre o que muda sozinho (a data de hoje, scripts rodando
// direto no banco).
const TTL_MS = 60 * 1000;
const store = new Map();

function clearCache() {
  store.clear();
}

// Guarda a PROMISE: duas chamadas iguais ao mesmo tempo (ex: o Painel e a
// pré-carga do mês vizinho) fazem o trabalho uma vez só.
function cached(key, fn, ttl = TTL_MS) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.promise;
  const promise = Promise.resolve().then(fn);
  store.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (store.get(key)?.promise === promise) store.delete(key);
  });
  return promise;
}

module.exports = { cached, clearCache };
