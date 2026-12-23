import { createContext, useCallback, useContext, useRef, useState } from 'react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const timeoutRef = useRef(null);

  // `action` opcional: { label, onClick }, ex: "Desfazer". Com ação, o aviso
  // fica mais tempo na tela, pra dar tempo de tocar.
  const showToast = useCallback((message, type = 'success', action = null) => {
    clearTimeout(timeoutRef.current);
    setToast({ message, type, action });
    timeoutRef.current = setTimeout(() => setToast(null), action ? 7000 : type === 'error' ? 5000 : 3000);
  }, []);

  function runAction() {
    clearTimeout(timeoutRef.current);
    const { action } = toast;
    setToast(null);
    action.onClick();
  }

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="fixed inset-x-4 top-[calc(0.75rem+env(safe-area-inset-top))] z-50 flex justify-center pointer-events-none"
      >
        {toast && (
          <div
            className={`pointer-events-auto max-w-md flex items-center gap-3 rounded-2xl pl-4 py-2.5 text-sm font-medium text-white shadow-lg ${
              toast.action ? 'pr-2' : 'pr-4'
            } ${toast.type === 'error' ? 'bg-[#b52f2f]' : 'bg-[#0b7a4b]'}`}
          >
            <span className="min-w-0">{toast.message}</span>
            {toast.action && (
              <button type="button" onClick={runAction} className="shrink-0 rounded-xl bg-white/20 px-3 py-1.5 font-semibold">
                {toast.action.label}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast precisa estar dentro de <ToastProvider>');
  return ctx;
}
