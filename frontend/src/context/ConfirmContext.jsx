import { createContext, useCallback, useContext, useState } from 'react';
import Modal from '../components/Modal';

const ConfirmContext = createContext(null);

// Substitui o window.confirm: `await confirm({ title, message, options })`
// devolve o `value` da opção tocada, ou null se a pessoa desistir (Cancelar,
// X, Esc ou toque fora). Com mais de uma opção, cada botão diz exatamente o
// que vai acontecer.
export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        setRequest({ ...options, resolve });
      }),
    [],
  );

  function answer(value) {
    request.resolve(value);
    setRequest(null);
  }

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <Modal title={request.title} onClose={() => answer(null)} layer="top">
          {request.message && <p className="text-sm text-ink2 dark:text-ink2dk mb-4">{request.message}</p>}
          <div className="space-y-2">
            {request.options.map((o) => (
              <button
                key={String(o.value)}
                type="button"
                onClick={() => answer(o.value)}
                className={`w-full rounded-xl py-3 px-4 font-semibold ${
                  o.danger ? 'bg-critical text-white' : 'bg-blue-600 text-white'
                }`}
              >
                {o.label}
                {o.hint && <span className="block text-xs font-normal opacity-90">{o.hint}</span>}
              </button>
            ))}
            <button
              type="button"
              onClick={() => answer(null)}
              className="w-full rounded-xl border border-black/10 dark:border-white/15 py-3 font-medium"
            >
              Cancelar
            </button>
          </div>
        </Modal>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm precisa estar dentro de <ConfirmProvider>');
  return ctx;
}
