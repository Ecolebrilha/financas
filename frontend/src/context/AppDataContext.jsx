import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';

const AppDataContext = createContext(null);

// Última lista de pessoas/categorias/cartões, guardada no aparelho: o app
// abre já pronto pra lançar, mesmo com o servidor ainda acordando, e
// atualiza por trás quando a resposta chega.
const CACHE_KEY = 'financas_app_data_v1';

function readCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (saved && ['people', 'categories', 'paymentMethods'].every((k) => Array.isArray(saved[k]))) return saved;
  } catch {
    // sem localStorage ou conteúdo inválido: carrega do servidor
  }
  return null;
}

function writeCache(data) {
  try {
    if (data) localStorage.setItem(CACHE_KEY, JSON.stringify(data));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // aba anônima etc: só não lembra entre visitas
  }
}

export function AppDataProvider({ children }) {
  const [initial] = useState(readCache);
  const [people, setPeople] = useState(initial?.people || []);
  const [categories, setCategories] = useState(initial?.categories || []);
  const [paymentMethods, setPaymentMethods] = useState(initial?.paymentMethods || []);
  // Só a primeira carga (sem nada guardado) segura a tela.
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setError(null);
    try {
      const [p, c, pm] = await Promise.all([
        api.people.list({ includeInactive: true }),
        api.categories.list({ includeInactive: true }),
        api.paymentMethods.list({ includeInactive: true }),
      ]);
      setPeople(p);
      setCategories(c);
      setPaymentMethods(pm);
      writeCache({ people: p, categories: c, paymentMethods: pm });
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const forget = () => writeCache(null);
    window.addEventListener('financas:unauthorized', forget);
    return () => window.removeEventListener('financas:unauthorized', forget);
  }, [reload]);

  const value = useMemo(
    () => ({
      people,
      categories,
      paymentMethods,
      activePeople: people.filter((p) => p.active),
      activeCategories: categories.filter((c) => c.active),
      activePaymentMethods: paymentMethods.filter((pm) => pm.active),
      loading,
      error,
      reload,
    }),
    [people, categories, paymentMethods, loading, error, reload],
  );

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData() {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData precisa estar dentro de <AppDataProvider>');
  return ctx;
}
